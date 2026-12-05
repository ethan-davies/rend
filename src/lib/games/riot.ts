import { promises as fs } from './fs'
import path from './path'
import type { RiotGame } from './types'
import { exists, isWindows } from './util'

const RIOT_DATA = 'C:\\ProgramData\\Riot Games'

const PRODUCTS: Record<string, { title: string; vanguard: boolean }> = {
    valorant: { title: 'VALORANT', vanguard: true },
    league_of_legends: { title: 'League of Legends', vanguard: true },
    bacon: { title: 'Legends of Runeterra', vanguard: false },
}

export async function getRiotClientPath(): Promise<string | null> {
    try {
        const raw = await fs.readFile(
            path.join(RIOT_DATA, 'RiotClientInstalls.json'),
            'utf8',
        )
        const json = JSON.parse(raw)
        const p: string | undefined = json.rc_default ?? json.rc_live
        return p && (await exists(p)) ? p : null
    } catch {
        return null
    }
}

export async function getRiotGames(): Promise<RiotGame[]> {
    if (!isWindows) return [] // Riot titles don't run on Linux (Vanguard)

    const metadata = path.join(RIOT_DATA, 'Metadata')
    if (!(await exists(metadata))) return []

    const games: RiotGame[] = []
    for (const dir of await fs.readdir(metadata)) {
        // Folders look like "valorant.live", "league_of_legends.live".
        const [product, patchline = 'live'] = dir.split('.')
        const info = PRODUCTS[product]
        if (!info) continue

        let installPath: string | undefined
        try {
            const yaml = await fs.readFile(
                path.join(metadata, dir, `${dir}.product_settings.yaml`),
                'utf8',
            )
            installPath = yaml.match(
                /product_install_full_path:\s*"?([^"\r\n]+)"?/,
            )?.[1]
        } catch {
            // no settings file => not installed
        }
        if (!installPath || !(await exists(installPath))) continue

        games.push({
            id: `riot:${product}`,
            title: info.title,
            launcher: 'riot',
            riotClientProductId: product,
            patchline,
            vanguardRequired: info.vanguard,
            installPath,
        })
    }
    return games
}
