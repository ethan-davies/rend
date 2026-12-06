import { convertFileSrc, invoke } from '@tauri-apps/api/core'
import { getGameArt } from './art'
import { httpGet } from './net'
import { loadPrefs, type ArtSlot } from './prefs'
import { exists } from './util'
import type { Game } from './types'

export const FALLBACK_BANNER = '/banner-fallback.svg'
export const MAX_ART_BYTES = 12 * 1024 * 1024

const inflight = new Map<string, Promise<string>>()

const IMAGE_EXT: Record<string, string> = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'image/gif': 'gif',
    'image/avif': 'avif',
}

function extensionFromUrl(url: string): string {
    const clean = url.split('?')[0].split('#')[0]
    const match = clean.match(/\.(jpe?g|png|webp|gif|avif)$/i)
    if (!match) return 'jpg'
    return match[1].toLowerCase() === 'jpeg' ? 'jpg' : match[1].toLowerCase()
}

function cacheFilename(id: string, ext: string): string {
    return `${sanitizedId(id)}.${ext}`
}

function sanitizedId(id: string): string {
    const cleaned = id.replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/\.{2,}/g, '.')
    return cleaned || 'game'
}

function overrideFilename(id: string, slot: ArtSlot, ext: string): string {
    return `${sanitizedId(id)}.override.${slot}.${ext}`
}

function extensionFromFile(file: File): string | null {
    const fromName = file.name.match(/\.(jpe?g|png|webp|gif|avif)$/i)
    if (fromName) {
        const ext = fromName[1].toLowerCase()
        return ext === 'jpeg' ? 'jpg' : ext
    }
    return IMAGE_EXT[file.type] ?? null
}

export async function getSavedArt(
    gameId: string,
    slot: ArtSlot,
): Promise<string | undefined> {
    const url = await readOverride(gameId, slot)
    return url ?? undefined
}

async function readOverride(
    gameId: string,
    slot: ArtSlot,
): Promise<string | null> {
    const filename = loadPrefs().art[gameId]?.[slot]
    if (!filename) return null
    try {
        const path = await invoke<string>('art_path', { filename })
        if (!(await exists(path))) return null
        return convertFileSrc(path)
    } catch {
        return null
    }
}

// Copy a picked image into the art cache. The caller records the filename.
export async function saveArtOverride(
    gameId: string,
    slot: ArtSlot,
    file: File,
): Promise<{ filename: string; url: string }> {
    if (file.size <= 0 || file.size > MAX_ART_BYTES) {
        throw new Error('Choose an image under 12 MB.')
    }
    const ext = extensionFromFile(file)
    if (!ext) {
        throw new Error('Choose a PNG, JPEG, WebP, GIF, or AVIF image.')
    }
    const filename = overrideFilename(gameId, slot, ext)
    const bytes = Array.from(new Uint8Array(await file.arrayBuffer()))
    try {
        const saved = await invoke<string>('write_art', { filename, bytes })
        return { filename, url: `${convertFileSrc(saved)}?v=${Date.now()}` }
    } catch {
        throw new Error('Could not save that image.')
    }
}

async function loadBanner(game: Game): Promise<string> {
    const key = import.meta.env.VITE_STEAMGRIDDB_KEY
    const art = await getGameArt(game, key || undefined)
    const url = art.header ?? art.hero ?? art.cover
    if (!url) return FALLBACK_BANNER

    const filename = cacheFilename(game.id, extensionFromUrl(url))
    try {
        const cached = await invoke<string>('art_path', { filename })
        if (await exists(cached)) return convertFileSrc(cached)

        const downloaded = await download(url)
        if (!downloaded) return FALLBACK_BANNER
        const bytes = Array.from(downloaded)
        const saved = await invoke<string>('write_art', { filename, bytes })
        return convertFileSrc(saved)
    } catch {
        return FALLBACK_BANNER
    }
}

async function download(url: string): Promise<Uint8Array | null> {
    try {
        const response = await fetch(url)
        if (response.ok) return new Uint8Array(await response.arrayBuffer())
        return null
    } catch {
        try {
            return await httpGet(url)
        } catch {
            return null
        }
    }
}

async function resolveBanner(game: Game): Promise<string> {
    const overridden = await readOverride(game.id, 'banner')
    if (overridden) return overridden
    return loadBanner(game)
}

// Local banner URL for a game. A saved override wins over the auto-fetched image.
export function getCachedBanner(game: Game): Promise<string> {
    const pending = inflight.get(game.id)
    if (pending) return pending

    const task = resolveBanner(game).finally(() => {
        inflight.delete(game.id)
    })
    inflight.set(game.id, task)
    return task
}

// Art for one slot. Banner downloads into the cache. Cover and logo return a
// saved override when one exists, otherwise the fetched remote URL.
export function getCachedArt(
    game: Game,
    slot: ArtSlot,
): Promise<string | undefined> {
    if (slot === 'banner') return getCachedBanner(game)
    return resolveRemoteSlot(game, slot)
}

async function resolveRemoteSlot(
    game: Game,
    slot: Exclude<ArtSlot, 'banner'>,
): Promise<string | undefined> {
    const overridden = await readOverride(game.id, slot)
    if (overridden) return overridden
    const key = import.meta.env.VITE_STEAMGRIDDB_KEY
    const art = await getGameArt(game, key || undefined)
    return slot === 'cover' ? art.cover : art.logo
}
