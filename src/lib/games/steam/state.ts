import type { SteamAccount, SteamConnection } from './types'

export interface SteamSnapshot {
    connection: SteamConnection
    account: SteamAccount | null
    accounts: SteamAccount[]
    hasApiKey: boolean
    offline: boolean
    hideNonGames: boolean
    steamFound: boolean
    ready: boolean
    pendingVanity: string | null
}

const initial: SteamSnapshot = {
    connection: { status: 'disconnected' },
    account: null,
    accounts: [],
    hasApiKey: false,
    offline: false,
    hideNonGames: true,
    steamFound: false,
    ready: false,
    pendingVanity: null,
}

let snapshot: SteamSnapshot = initial
const listeners = new Set<() => void>()

export function getSteamSnapshot(): SteamSnapshot {
    return snapshot
}

export function subscribeSteam(listener: () => void): () => void {
    listeners.add(listener)
    return () => {
        listeners.delete(listener)
    }
}

export function updateSteam(patch: Partial<SteamSnapshot>) {
    snapshot = { ...snapshot, ...patch }
    for (const listener of listeners) listener()
}
