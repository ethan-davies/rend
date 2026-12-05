import { promises as fs } from './fs'
import path from './path'
import type { EpicGame } from './types'
import { exists, isWindows } from './util'

const MANIFESTS = 'C:\\ProgramData\\Epic\\EpicGamesLauncher\\Data\\Manifests'

export async function getEpicGames(): Promise<EpicGame[]> {
    // Windows only. On Linux, read Heroic/Legendary's installed.json instead.
    if (!isWindows || !(await exists(MANIFESTS))) return []

    const games: EpicGame[] = []
    for (const file of (await fs.readdir(MANIFESTS)).filter((f) =>
        f.endsWith('.item'),
    )) {
        try {
            const item = JSON.parse(
                await fs.readFile(path.join(MANIFESTS, file), 'utf8'),
            )

            // Skip DLC, engine installs, unfinished installs, etc.
            const categories: string[] = item.AppCategories ?? []
            if (categories.length && !categories.includes('games')) continue
            if (item.bIsIncompleteInstall) continue
            if (!item.DisplayName || !item.AppName) continue

            games.push({
                id: `epic:${item.AppName}`,
                title: item.DisplayName,
                launcher: 'epic',
                appName: item.AppName,
                namespaceId: item.CatalogNamespace,
                catalogItemId: item.CatalogItemId,
                installPath: item.InstallLocation,
                executable: item.LaunchExecutable,
            })
        } catch {
            // skip bad manifest
        }
    }
    return games
}
