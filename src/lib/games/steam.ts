import { invoke } from '@tauri-apps/api/core'
import { execFile } from './child_process'
import { promises as fs } from './fs'
import os from './os'
import path from './path'
import type { SteamGame } from './types'
import { exists, isWindows } from './util'
import { parseVdf, type VdfValue } from './vdf'

export async function findSteamRoot(): Promise<string | null> {
    const candidates: string[] = []

    if (isWindows) {
        try {
            const { stdout } = await execFile('reg', [
                'query',
                'HKCU\\Software\\Valve\\Steam',
                '/v',
                'SteamPath',
            ])
            const match = stdout.match(/SteamPath\s+REG_SZ\s+(.+)/)
            if (match) candidates.push(path.normalize(match[1].trim()))
        } catch {
            // fall through to defaults
        }
        candidates.push(
            'C:\\Program Files (x86)\\Steam',
            'C:\\Program Files\\Steam',
        )
    } else {
        const home = await os.homedir()
        candidates.push(
            path.join(home, '.local/share/Steam'),
            path.join(home, '.steam/steam'),
            path.join(
                home,
                '.var/app/com.valvesoftware.Steam/.local/share/Steam',
            ), // Flatpak
            path.join(home, 'Library/Application Support/Steam'), // macOS
        )
    }

    for (const c of candidates) {
        if (await exists(path.join(c, 'steamapps'))) return c
    }
    return null
}

// Things Steam lists in the library that aren't games.
const IGNORED = [
    /^Steamworks Common Redistributables/i,
    /^Proton/i,
    /^Steam Linux Runtime/i,
]

export function isIgnoredSteamTitle(name: string): boolean {
    return IGNORED.some((re) => re.test(name))
}

export interface SteamAppManifest {
    appId: number
    title: string
    installPath?: string
    fullyInstalled: boolean
    bytesDownloaded: number
    bytesToDownload: number
}

export async function steamLibraryFolders(): Promise<string[]> {
    const root = await findSteamRoot()
    if (!root) return []

    // The same folder is often listed twice, once from the registry and once
    // in libraryfolders.vdf, with different slashes or letter casing.
    const libraries = new Map<string, string>()
    const addLibrary = (folder: string) => {
        const normalized = path.normalize(folder)
        const key = isWindows ? normalized.toLowerCase() : normalized
        if (!libraries.has(key)) libraries.set(key, normalized)
    }
    addLibrary(root)
    try {
        const raw = await fs.readFile(
            path.join(root, 'steamapps', 'libraryfolders.vdf'),
            'utf8',
        )
        const parsed = parseVdf(raw).libraryfolders
        if (parsed && typeof parsed === 'object') {
            for (const entry of Object.values(parsed)) {
                if (
                    typeof entry === 'object' &&
                    typeof entry.path === 'string'
                ) {
                    addLibrary(entry.path)
                }
            }
        }
    } catch {
        // only the default library then
    }
    return [...libraries.values()]
}

export async function findSteamManifest(
    appId: number,
): Promise<SteamAppManifest | null> {
    if (!Number.isInteger(appId) || appId <= 0) return null
    const folders = await steamLibraryFolders()
    const fileName = `appmanifest_${appId}.acf`
    let found: SteamAppManifest | null = null
    for (const folder of folders) {
        const steamapps = path.join(folder, 'steamapps')
        const file = path.join(steamapps, fileName)
        if (!(await exists(file))) continue
        try {
            const manifest = readManifest(
                await fs.readFile(file, 'utf8'),
                steamapps,
            )
            if (!manifest) continue
            if (!found || (!found.fullyInstalled && manifest.fullyInstalled)) {
                found = manifest
            }
        } catch {
            // The file can appear mid-write. The next poll reads it again.
        }
    }
    return found
}

export async function listSteamManifests(): Promise<SteamAppManifest[]> {
    const libraries = await steamLibraryFolders()
    const byId = new Map<number, SteamAppManifest>()

    for (const lib of libraries) {
        const steamapps = path.join(lib, 'steamapps')
        let files: string[]
        try {
            files = await fs.readdir(steamapps)
        } catch {
            continue
        }

        for (const file of files.filter((f) =>
            /^appmanifest_\d+\.acf$/.test(f),
        )) {
            try {
                const raw = await fs.readFile(
                    path.join(steamapps, file),
                    'utf8',
                )
                const manifest = readManifest(raw, steamapps)
                if (!manifest) continue
                const existing = byId.get(manifest.appId)
                if (
                    !existing ||
                    (!existing.fullyInstalled && manifest.fullyInstalled)
                ) {
                    byId.set(manifest.appId, manifest)
                }
            } catch {
                // skip unreadable manifest
            }
        }
    }

    return [...byId.values()]
}

function readManifest(raw: string, steamapps: string): SteamAppManifest | null {
    const state = parseVdf(raw).AppState
    if (!state || typeof state !== 'object') return null

    const appId = Number(state.appid)
    const title = String(state.name ?? '')
    if (!appId || !title) return null

    const installdir = String(state.installdir ?? '').trim()
    const safeDir =
        installdir &&
        installdir !== '.' &&
        installdir !== '..' &&
        !installdir.includes('/') &&
        !installdir.includes('\\')
            ? installdir
            : ''

    return {
        appId,
        title,
        installPath: safeDir
            ? path.join(steamapps, 'common', safeDir)
            : undefined,
        fullyInstalled: (Number(state.StateFlags ?? 0) & 4) !== 0,
        bytesDownloaded: bytesField(state, 'BytesDownloaded'),
        bytesToDownload: bytesField(state, 'BytesToDownload'),
    }
}

function bytesField(state: { [key: string]: VdfValue }, key: string): number {
    const value = Number(state[key] ?? 0)
    if (!Number.isFinite(value) || value <= 0) return 0
    return value
}

export function manifestToGame(manifest: SteamAppManifest): SteamGame {
    return {
        id: `steam:${manifest.appId}`,
        title: manifest.title,
        launcher: 'steam',
        appId: manifest.appId,
        installPath: manifest.installPath,
        protonCompatible: isWindows ? undefined : true,
    }
}

export async function getSteamGames(): Promise<SteamGame[]> {
    const root = await findSteamRoot()
    if (!root) return []

    const games = (await listSteamManifests())
        .filter(
            (manifest) =>
                manifest.fullyInstalled && !isIgnoredSteamTitle(manifest.title),
        )
        .map(manifestToGame)

    // Software, tools, and DLC stay out of the library. A missing or
    // unreadable cache keeps the installed list rather than hiding games.
    const types = await steamAppTypes(
        root,
        games.map((game) => game.appId),
    )
    if (!types) return games
    return games.filter((game) => {
        const kind = types.get(game.appId)
        return !kind || kind.toLowerCase() === 'game'
    })
}

export async function lookupSteamAppTypes(
    appIds: number[],
): Promise<Map<number, string> | null> {
    const root = await findSteamRoot()
    if (!root) return null
    return steamAppTypes(root, appIds)
}

async function steamAppTypes(
    root: string,
    appIds: number[],
): Promise<Map<number, string> | null> {
    if (appIds.length === 0) return new Map()
    const file = path.join(root, 'appcache', 'appinfo.vdf')
    if (!(await exists(file))) return null
    try {
        const raw = await invoke<Record<string, string>>('steam_app_types', {
            path: file,
            appIds,
        })
        const types = new Map<number, string>()
        for (const [id, kind] of Object.entries(raw)) {
            const appId = Number(id)
            if (!appId || typeof kind !== 'string') continue
            types.set(appId, kind)
        }
        return types
    } catch {
        return null
    }
}
