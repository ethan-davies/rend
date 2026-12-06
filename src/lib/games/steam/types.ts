import type { SteamGame } from '../types'

export interface SteamAccount {
    steamId: string
    accountName: string
    personaName: string
    mostRecent: boolean
}

export interface OwnedSteamGame {
    appId: number
    title: string
    playtimeMinutes: number
    lastPlayed?: number
}

export type SteamConnection =
    | { status: 'disconnected' }
    | { status: 'connected'; account: SteamAccount; hasApiKey: boolean }
    | { status: 'error'; reason: SteamError }

export type SteamError =
    | 'no-steam'
    | 'no-key'
    | 'bad-key'
    | 'private-profile'
    | 'network'

export type SteamInstallState =
    | { state: 'installed'; game: SteamGame }
    | { state: 'not-installed' }
    | { state: 'installing'; progress: number }

export interface SteamLibraryEntry {
    appId: number
    title: string
    playtimeMinutes: number
    /** True when the Steam Web API listed this app. Playtime is the API value. */
    owned: boolean
    install: SteamInstallState
}

export type SteamIdSource = 'auto' | 'manual'

export interface SteamConfig {
    steamId: string | null
    source: SteamIdSource | null
    accountName: string
    personaName: string
    hideNonGames: boolean
}
