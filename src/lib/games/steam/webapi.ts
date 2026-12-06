import { invoke } from '@tauri-apps/api/core'
import type { OwnedSteamGame } from './types'

const OWNED = 'IPlayerService/GetOwnedGames/v1'
const VANITY = 'ISteamUser/ResolveVanityURL/v1'

interface SteamWebBody {
    status: number
    body: string
}

export type SteamRequestReason =
    | 'no-key'
    | 'bad-key'
    | 'private-profile'
    | 'network'

export class SteamRequestError extends Error {
    readonly reason: SteamRequestReason

    constructor(reason: SteamRequestReason) {
        super(reason)
        this.reason = reason
    }
}

export async function fetchOwnedGames(
    steamId: string,
): Promise<OwnedSteamGame[]> {
    const response = await steamGet(OWNED, {
        steamid: steamId,
        include_appinfo: '1',
        include_played_free_games: '1',
        include_all_free_games: '1',
        include_free_sub: '1',
        skip_unvetted_apps: '0',
    })
    const payload = readResponseObject(response)
    if (!payload || !Object.prototype.hasOwnProperty.call(payload, 'games')) {
        throw new SteamRequestError('private-profile')
    }
    if (!Array.isArray(payload.games)) {
        throw new SteamRequestError('private-profile')
    }
    const games: OwnedSteamGame[] = []
    for (const entry of payload.games) {
        const game = coerceOwnedGame(entry)
        if (game) games.push(game)
    }
    return games
}

export async function resolveVanityUrl(vanity: string): Promise<string | null> {
    const response = await steamGet(VANITY, { vanityurl: vanity })
    const payload = readResponseObject(response)
    if (!payload || payload.success !== 1) return null
    return typeof payload.steamid === 'string' ? payload.steamid : null
}

async function steamGet(
    endpoint: string,
    query: Record<string, string>,
): Promise<SteamWebBody> {
    let response: SteamWebBody
    try {
        response = await invoke<SteamWebBody>('steam_web_get', {
            endpoint,
            query,
        })
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        if (message.includes('no-key')) throw new SteamRequestError('no-key')
        throw new SteamRequestError('network')
    }
    if (response.status === 401 || response.status === 403) {
        throw new SteamRequestError('bad-key')
    }
    if (response.status < 200 || response.status >= 300) {
        throw new SteamRequestError('network')
    }
    return response
}

function readResponseObject(
    response: SteamWebBody,
): Record<string, unknown> | null {
    let parsed: unknown
    try {
        parsed = JSON.parse(response.body)
    } catch {
        throw new SteamRequestError('network')
    }
    if (!parsed || typeof parsed !== 'object') {
        throw new SteamRequestError('network')
    }
    const envelope = (parsed as Record<string, unknown>).response
    if (!envelope || typeof envelope !== 'object' || Array.isArray(envelope)) {
        throw new SteamRequestError('private-profile')
    }
    return envelope as Record<string, unknown>
}

function coerceOwnedGame(value: unknown): OwnedSteamGame | null {
    if (!value || typeof value !== 'object') return null
    const record = value as Record<string, unknown>
    const appId = Number(record.appid)
    if (!Number.isInteger(appId) || appId <= 0 || appId > 0xffffffff)
        return null
    if (typeof record.name !== 'string') return null
    const title = record.name.trim().slice(0, 300)
    if (!title) return null
    const minutes = Number(record.playtime_forever)
    const playtimeMinutes =
        Number.isFinite(minutes) && minutes > 0 ? Math.floor(minutes) : 0
    const last = Number(record.rtime_last_played)
    const lastPlayed =
        Number.isFinite(last) && last > 0 ? Math.floor(last) : undefined
    return { appId, title, playtimeMinutes, lastPlayed }
}
