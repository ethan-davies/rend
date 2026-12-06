import { invoke } from '@tauri-apps/api/core'
import type { OwnedSteamGame, SteamConfig } from './types'

const STEAM_ID_BASE = 76561197960265728n

export function isSteamId64(value: string): boolean {
    if (!/^\d{17}$/.test(value)) return false
    try {
        return BigInt(value) >= STEAM_ID_BASE
    } catch {
        return false
    }
}

const EMPTY: SteamConfig = {
    steamId: null,
    source: null,
    accountName: '',
    personaName: '',
    hideNonGames: true,
}

export async function loadSteamConfig(): Promise<SteamConfig> {
    try {
        const body = await invoke<string>('steam_data_read', { name: 'config' })
        if (!body) return { ...EMPTY }
        return parseConfig(JSON.parse(body) as unknown)
    } catch {
        return { ...EMPTY }
    }
}

export async function saveSteamConfig(config: SteamConfig): Promise<void> {
    await invoke('steam_data_write', {
        name: 'config',
        body: JSON.stringify(config),
    })
}

const OWNED_CACHE_VERSION = 2

export { OWNED_CACHE_VERSION }

export interface OwnedCache {
    steamId: string
    fetchedAt: number
    games: OwnedSteamGame[]
    version: number
}

export async function loadOwnedCache(): Promise<OwnedCache | null> {
    try {
        const body = await invoke<string>('steam_data_read', { name: 'owned' })
        if (!body) return null
        return parseOwned(JSON.parse(body) as unknown)
    } catch {
        return null
    }
}

export async function saveOwnedCache(cache: OwnedCache): Promise<void> {
    await invoke('steam_data_write', {
        name: 'owned',
        body: JSON.stringify(cache),
    })
}

export async function clearOwnedCache(): Promise<void> {
    try {
        await invoke('steam_data_write', { name: 'owned', body: '' })
    } catch {
        // The next read treats a missing file as no cache.
    }
}

function parseConfig(value: unknown): SteamConfig {
    if (!value || typeof value !== 'object') return { ...EMPTY }
    const record = value as Record<string, unknown>
    const steamId =
        typeof record.steamId === 'string' && isSteamId64(record.steamId)
            ? record.steamId
            : null
    const source =
        record.source === 'auto' || record.source === 'manual'
            ? record.source
            : null
    const hideNonGames =
        typeof record.hideNonGames === 'boolean' ? record.hideNonGames : true
    if (!steamId || !source) {
        return { ...EMPTY, hideNonGames }
    }
    return {
        steamId,
        source,
        accountName: shortText(record.accountName),
        personaName: shortText(record.personaName),
        hideNonGames,
    }
}

function parseOwned(value: unknown): OwnedCache | null {
    if (!value || typeof value !== 'object') return null
    const record = value as Record<string, unknown>
    if (typeof record.steamId !== 'string' || !isSteamId64(record.steamId)) {
        return null
    }
    const fetchedAt = Number(record.fetchedAt)
    if (!Number.isFinite(fetchedAt) || fetchedAt <= 0) return null
    if (record.version !== OWNED_CACHE_VERSION) return null
    if (!Array.isArray(record.games)) return null
    const games: OwnedSteamGame[] = []
    for (const entry of record.games) {
        const game = coerceCachedGame(entry)
        if (game) games.push(game)
    }
    return {
        steamId: record.steamId,
        fetchedAt,
        games,
        version: OWNED_CACHE_VERSION,
    }
}

function coerceCachedGame(value: unknown): OwnedSteamGame | null {
    if (!value || typeof value !== 'object') return null
    const record = value as Record<string, unknown>
    const appId = Number(record.appId)
    if (!Number.isInteger(appId) || appId <= 0) return null
    const title =
        typeof record.title === 'string' ? record.title.slice(0, 300) : ''
    if (!title) return null
    const minutes = Number(record.playtimeMinutes)
    const playtimeMinutes =
        Number.isFinite(minutes) && minutes > 0 ? Math.floor(minutes) : 0
    const last = Number(record.lastPlayed)
    const lastPlayed =
        Number.isFinite(last) && last > 0 ? Math.floor(last) : undefined
    return { appId, title, playtimeMinutes, lastPlayed }
}

function shortText(value: unknown): string {
    if (typeof value !== 'string') return ''
    return value.trim().slice(0, 64)
}
