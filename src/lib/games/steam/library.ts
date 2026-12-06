import {
    isIgnoredSteamTitle,
    lookupSteamAppTypes,
    manifestToGame,
    type SteamAppManifest,
} from '../steam'
import type {
    OwnedSteamGame,
    SteamInstallState,
    SteamLibraryEntry,
} from './types'

export function mergeSteamLibrary(input: {
    manifests: SteamAppManifest[]
    owned: OwnedSteamGame[]
    hideNonGames: boolean
    types: Map<number, string> | null
    watches: ReadonlyMap<number, SteamInstallState>
}): SteamLibraryEntry[] {
    const manifests = new Map(
        input.manifests.map((manifest) => [manifest.appId, manifest]),
    )
    const owned = new Map(input.owned.map((game) => [game.appId, game]))
    const appIds = new Set<number>([...manifests.keys(), ...owned.keys()])
    const entries: SteamLibraryEntry[] = []

    for (const appId of appIds) {
        const manifest = manifests.get(appId)
        const fromApi = owned.get(appId)
        const title = manifest?.title || fromApi?.title || ''
        if (!title) continue
        if (input.hideNonGames && isNonGame(title, appId, input.types)) {
            continue
        }

        const watched = input.watches.get(appId)
        let install: SteamInstallState
        if (watched?.state === 'installing') {
            install = watched
        } else if (manifest?.fullyInstalled) {
            install = { state: 'installed', game: manifestToGame(manifest) }
        } else if (manifest) {
            install = {
                state: 'installing',
                progress: downloadProgress(manifest),
            }
        } else {
            install = { state: 'not-installed' }
        }

        entries.push({
            appId,
            title,
            playtimeMinutes: fromApi?.playtimeMinutes ?? 0,
            owned: !!fromApi,
            install,
        })
    }

    entries.sort((a, b) => a.title.localeCompare(b.title))
    return entries
}

export async function typesForHideFilter(
    hideNonGames: boolean,
    appIds: number[],
): Promise<Map<number, string> | null> {
    if (!hideNonGames || appIds.length === 0) return null
    return lookupSteamAppTypes(appIds)
}

function isNonGame(
    title: string,
    appId: number,
    types: Map<number, string> | null,
): boolean {
    if (isIgnoredSteamTitle(title)) return true
    if (!types) return false
    const kind = types.get(appId)
    if (!kind) return false
    return kind.toLowerCase() !== 'game'
}

function downloadProgress(manifest: SteamAppManifest): number {
    if (manifest.bytesToDownload <= 0) return 0
    return Math.min(
        1,
        Math.max(0, manifest.bytesDownloaded / manifest.bytesToDownload),
    )
}
