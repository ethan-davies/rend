import { httpText } from './net'
import type { EpicGame, Game, GameArt, RiotGame } from './types'

export function getSteamArt(appId: number): GameArt {
    const base = `https://cdn.cloudflare.steamstatic.com/steam/apps/${appId}`
    return {
        header: `${base}/header.jpg`,
        cover: `${base}/library_600x900.jpg`,
        hero: `${base}/library_hero.jpg`,
        logo: `${base}/logo.png`,
    }
}

// SteamGridDB lookup for any game, by title. Needs a free API key.
// https://www.steamgriddb.com/profile/preferences/api
export async function getSteamGridDbArt(
    title: string,
    apiKey: string,
): Promise<GameArt> {
    const headers = { Authorization: `Bearer ${apiKey}` }
    const api = 'https://www.steamgriddb.com/api/v2'

    const search = await fetch(
        `${api}/search/autocomplete/${encodeURIComponent(title)}`,
        { headers },
    )
    const id = (await search.json())?.data?.[0]?.id
    if (!id) return {}

    const first = async (
        kind: string,
        query = '',
    ): Promise<string | undefined> => {
        const res = await fetch(`${api}/${kind}/game/${id}${query}`, {
            headers,
        })
        return (await res.json())?.data?.[0]?.url
    }

    const [cover, header, hero, logo] = await Promise.all([
        first('grids', '?dimensions=600x900'),
        first('grids', '?dimensions=460x215,920x430'),
        first('heroes'),
        first('logos'),
    ])
    return { cover, header, hero, logo }
}

const EPIC_MAPPING =
    'https://store-content.ak.epicgames.com/api/content/productmapping'
const EPIC_PRODUCT =
    'https://store-content.ak.epicgames.com/api/en-US/content/products'

const RIOT_PAGES: Record<string, string> = {
    valorant: 'https://playvalorant.com/en-us/',
    league_of_legends: 'https://www.leagueoflegends.com/en-us/',
    bacon: 'https://playruneterra.com/en-us/',
}

interface EpicPage {
    _title?: string
    _slug?: string
    type?: string
    data?: {
        navTitle?: string
        hero?: { backgroundImageUrl?: string }
    }
}

let epicSlugs: Promise<Record<string, string>> | undefined
const epicProducts = new Map<string, Promise<EpicPage[]>>()

function epicSlugMap(): Promise<Record<string, string>> {
    epicSlugs ??= httpText(EPIC_MAPPING)
        .then((text) => {
            const parsed: unknown = JSON.parse(text)
            if (!parsed || typeof parsed !== 'object') return {}
            const slugs: Record<string, string> = {}
            for (const [namespace, slug] of Object.entries(parsed)) {
                if (typeof slug === 'string') slugs[namespace] = slug
            }
            return slugs
        })
        .catch(() => ({}))
    return epicSlugs
}

function epicPages(slug: string): Promise<EpicPage[]> {
    const pending = epicProducts.get(slug)
    if (pending) return pending
    const task = httpText(`${EPIC_PRODUCT}/${encodeURIComponent(slug)}`)
        .then((text) => {
            const parsed: unknown = JSON.parse(text)
            if (!parsed || typeof parsed !== 'object') return []
            const pages = (parsed as { pages?: unknown }).pages
            return Array.isArray(pages) ? (pages as EpicPage[]) : []
        })
        .catch(() => [])
    epicProducts.set(slug, task)
    return task
}

function epicBanner(pages: EpicPage[], title: string): string | undefined {
    const words = title
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((word) => word.length > 2)
    let best: { url: string; score: number } | undefined

    for (const page of pages) {
        const url = page.data?.hero?.backgroundImageUrl
        if (!url?.startsWith('https://')) continue
        const hay =
            `${page._title ?? ''} ${page._slug ?? ''} ${page.data?.navTitle ?? ''}`.toLowerCase()
        const matches = words.reduce(
            (count, word) => count + (hay.includes(word) ? 1 : 0),
            0,
        )
        const home =
            page.type === 'productHome' || page._slug === 'home' ? 0.1 : 0
        const score = matches + home
        if (!best || score > best.score) best = { url, score }
    }
    return best?.url
}

// Wide key art from Epic's public store pages.
export async function getEpicArt(game: EpicGame): Promise<GameArt> {
    const slug = (await epicSlugMap())[game.namespaceId]
    if (!slug) return {}
    const url = epicBanner(await epicPages(slug), game.title)
    return url ? { header: url, hero: url } : {}
}

function riotBanner(html: string): string | undefined {
    const found = html.match(
        /https:\/\/cmsassets\.rgpub\.io\/[^"'\\\s>]+\.(?:jpe?g|png|webp)/gi,
    )
    if (!found) return undefined

    let best: { url: string; area: number } | undefined
    for (const raw of found) {
        const url = raw.replace(/&amp;/g, '&').split('?')[0]
        const size = url.match(/(\d{3,5})x(\d{3,5})/)
        if (!size) continue
        const width = Number(size[1])
        const height = Number(size[2])
        if (width < 1000 || height < 400 || width < height) continue
        const area = width * height
        if (!best || area > best.area) best = { url, area }
    }
    return best?.url
}

// Landscape art from the public Riot game sites.
export async function getRiotArt(game: RiotGame): Promise<GameArt> {
    const page = RIOT_PAGES[game.riotClientProductId]
    if (!page) return {}
    try {
        const url = riotBanner(await httpText(page))
        return url ? { header: url, hero: url } : {}
    } catch {
        return {}
    }
}

export async function getGameArt(
    game: Game,
    steamGridDbKey?: string,
): Promise<GameArt> {
    if (game.launcher === 'steam') return getSteamArt(game.appId)
    if (game.launcher === 'custom') {
        if (!steamGridDbKey) return {}
        try {
            return await getSteamGridDbArt(game.title, steamGridDbKey)
        } catch {
            return {}
        }
    }

    const art =
        game.launcher === 'epic'
            ? await getEpicArt(game)
            : await getRiotArt(game)
    if (art.header || art.hero || art.cover) return art
    if (steamGridDbKey) return getSteamGridDbArt(game.title, steamGridDbKey)
    return {}
}
