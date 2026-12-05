import { invoke } from '@tauri-apps/api/core'
import { execFile } from './child_process'
import { promises as fs } from './fs'
import os from './os'
import path from './path'
import type { SteamGame } from './types'
import { exists, isWindows } from './util'
import { parseVdf } from './vdf'

async function findSteamRoot(): Promise<string | null> {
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

export async function getSteamGames(): Promise<SteamGame[]> {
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

    const games: SteamGame[] = []
    const seen = new Set<number>()
    for (const lib of libraries.values()) {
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
                const state = parseVdf(raw).AppState
                if (!state || typeof state !== 'object') continue

                const appId = Number(state.appid)
                const name = String(state.name ?? '')
                if (
                    !appId ||
                    seen.has(appId) ||
                    !name ||
                    IGNORED.some((re) => re.test(name))
                )
                    continue

                // StateFlags bit 4 = fully installed.
                if (!(Number(state.StateFlags ?? 0) & 4)) continue
                seen.add(appId)

                const installdir = String(state.installdir ?? '').trim()
                const safeDir =
                    installdir &&
                    installdir !== '.' &&
                    installdir !== '..' &&
                    !installdir.includes('/') &&
                    !installdir.includes('\\')
                        ? installdir
                        : ''

                games.push({
                    id: `steam:${appId}`,
                    title: name,
                    launcher: 'steam',
                    appId,
                    installPath: safeDir
                        ? path.join(steamapps, 'common', safeDir)
                        : undefined,
                    protonCompatible: isWindows ? undefined : true,
                })
            } catch {
                // skip unreadable manifest
            }
        }
    }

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
