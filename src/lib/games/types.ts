export type Launcher = 'epic' | 'steam' | 'riot'

export interface BaseGame {
    // Globally unique: `${launcher}:${platformId}`
    id: string
    title: string
    launcher: Launcher
    installPath?: string
}

export interface EpicGame extends BaseGame {
    launcher: 'epic'
    appName: string
    namespaceId: string
    catalogItemId: string
    executable?: string
    // Not available locally; fill in from an API later if you want it.
    hasCloudSaves?: boolean
}

export interface SteamGame extends BaseGame {
    launcher: 'steam'
    appId: number
    // Not available locally; fill in from the Steam Web API later.
    workshopEnabled?: boolean
    protonCompatible?: boolean
}

export interface RiotGame extends BaseGame {
    launcher: 'riot'
    riotClientProductId: string // e.g. "valorant", "league_of_legends"
    patchline: string // e.g. "live"
    vanguardRequired: boolean
}

export type Game = EpicGame | SteamGame | RiotGame

export function gameRoute(id: string): string {
    return `/game/${encodeURIComponent(id)}`
}

export interface GameArt {
    header?: string // ~460x215 banner
    cover?: string // 600x900 portrait
    hero?: string // wide background
    logo?: string
}
