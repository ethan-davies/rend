import { invoke } from '@tauri-apps/api/core'

const TWITCH_CONSOLE = 'https://dev.twitch.tv/console/apps'

export type IgdbStatus = {
    state: 'disconnected' | 'connected' | 'error'
    saved: boolean
    message?: string
}

export function igdbStatus(): Promise<IgdbStatus> {
    return invoke<IgdbStatus>('igdb_status')
}

export function igdbConnect(
    clientId: string,
    clientSecret: string,
): Promise<IgdbStatus> {
    return invoke<IgdbStatus>('igdb_connect', { clientId, clientSecret })
}

export function igdbDisconnect(): Promise<IgdbStatus> {
    return invoke<IgdbStatus>('igdb_disconnect')
}

export function openTwitchConsole(): Promise<void> {
    return invoke('open_url', { url: TWITCH_CONSOLE })
}

export function openHttps(url: string): Promise<void> {
    return invoke('open_https', { url })
}

// IGDB omits a field when it has no value. Expanded records always include id
// plus the fields the query asked for. This matches the raw console payload.
export type IgdbId = {
    id: number
}

export type IgdbNamed = IgdbId & {
    name: string
}

export type IgdbGame = IgdbId & {
    name: string
    slug?: string
    url?: string
    summary?: string
    storyline?: string
    first_release_date?: number
    created_at?: number
    updated_at?: number
    category?: number
    status?: number
    game_type?: IgdbId & { type?: string }
    game_status?: IgdbId & { status?: string }
    version_title?: string
    rating?: number
    rating_count?: number
    aggregated_rating?: number
    aggregated_rating_count?: number
    total_rating?: number
    total_rating_count?: number
    hypes?: number
    follows?: number
    cover?: IgdbId & { url?: string }
    artworks?: (IgdbId & { url?: string })[]
    screenshots?: (IgdbId & { url?: string })[]
    videos?: (IgdbId & { name?: string; video_id?: string })[]
    genres?: IgdbNamed[]
    themes?: IgdbNamed[]
    keywords?: IgdbNamed[]
    game_modes?: IgdbNamed[]
    player_perspectives?: IgdbNamed[]
    game_engines?: IgdbNamed[]
    collections?: IgdbNamed[]
    franchise?: IgdbNamed
    franchises?: IgdbNamed[]
    platforms?: (IgdbNamed & { abbreviation?: string })[]
    release_dates?: (IgdbId & {
        date?: number
        human?: string
        region?: number
        platform?: IgdbNamed
        release_region?: IgdbId & { region?: string }
    })[]
    involved_companies?: (IgdbId & {
        developer?: boolean
        publisher?: boolean
        porting?: boolean
        supporting?: boolean
        company?: IgdbNamed
    })[]
    websites?: (IgdbId & {
        url?: string
        category?: number
        type?: IgdbId & { type?: string }
    })[]
    alternative_names?: (IgdbId & { name?: string; comment?: string })[]
    age_ratings?: (IgdbId & {
        category?: number
        rating?: number
        synopsis?: string
        organization?: IgdbNamed
        rating_category?: IgdbId & { rating?: string }
        rating_cover_url?: string
    })[]
    multiplayer_modes?: (IgdbId & {
        campaigncoop?: boolean
        dropin?: boolean
        lancoop?: boolean
        offlinecoop?: boolean
        offlinecoopmax?: number
        offlinemax?: number
        onlinecoop?: boolean
        onlinecoopmax?: number
        onlinemax?: number
        splitscreen?: boolean
        splitscreenonline?: boolean
        platform?: IgdbNamed
    })[]
    language_supports?: (IgdbId & {
        language?: IgdbNamed
        language_support_type?: IgdbNamed
    })[]
    external_games?: (IgdbId & {
        category?: number
        uid?: string
        url?: string
        name?: string
        external_game_source?: IgdbNamed
    })[]
    similar_games?: IgdbNamed[]
    dlcs?: IgdbNamed[]
    expansions?: IgdbNamed[]
    standalone_expansions?: IgdbNamed[]
    bundles?: IgdbNamed[]
    remakes?: IgdbNamed[]
    remasters?: IgdbNamed[]
    ports?: IgdbNamed[]
    expanded_games?: IgdbNamed[]
    forks?: IgdbNamed[]
    parent_game?: IgdbNamed
    version_parent?: IgdbNamed
}

export function isIgdbGame(value: unknown): value is IgdbGame {
    if (!value || typeof value !== 'object') return false
    const game = value as { id?: unknown; name?: unknown }
    return typeof game.id === 'number' && typeof game.name === 'string'
}

export async function igdbLookup(query: {
    title: string
    steamAppId?: number
}): Promise<IgdbGame | null> {
    const result = await invoke<unknown>('igdb_lookup_game', {
        title: query.title,
        steamAppId: query.steamAppId,
    })
    if (result == null) return null
    if (!isIgdbGame(result)) {
        throw new Error('IGDB returned an unexpected response.')
    }
    return result
}

export function igdbImage(
    url: string | undefined,
    size: 'cover' | 'screenshot' | 'artwork',
): string | null {
    if (!url) return null
    const absolute = url.startsWith('//') ? `https:${url}` : url
    if (!absolute.startsWith('https://')) return null
    const token =
        size === 'cover'
            ? 't_cover_big'
            : size === 'artwork'
              ? 't_1080p'
              : 't_screenshot_huge'
    return absolute.replace('/t_thumb/', `/${token}/`)
}
