export type ArtSlot = 'banner' | 'cover' | 'logo'

export interface Collection {
    id: string
    name: string
    gameIds: string[]
    open: boolean
}

export interface LibraryPrefs {
    favourites: string[]
    titles: Record<string, string>
    art: Record<string, Partial<Record<ArtSlot, string>>>
    collections: Collection[]
    quickLaunch: string[]
}

const KEY = 'rend.library:v1'
const ART_SLOTS: ArtSlot[] = ['banner', 'cover', 'logo']
const ART_FILENAME =
    /^[a-zA-Z0-9._-]+\.override\.(banner|cover|logo)\.(jpg|png|webp|gif|avif)$/
const MAX_TITLE = 120
const MAX_ID = 200
const MAX_COLLECTION_ID = 80
export const MAX_QUICK_LAUNCH = 5

const listeners = new Set<() => void>()

function empty(): LibraryPrefs {
    return {
        favourites: [],
        titles: {},
        art: {},
        collections: [],
        quickLaunch: [],
    }
}

function isArtFilename(name: string): boolean {
    return !name.includes('..') && ART_FILENAME.test(name)
}

function isGameId(id: unknown): id is string {
    return typeof id === 'string' && id.length > 0 && id.length <= MAX_ID
}

function loadCollections(value: unknown): Collection[] {
    if (!Array.isArray(value)) return []
    const seen = new Set<string>()
    const collections: Collection[] = []
    for (const item of value) {
        if (!item || typeof item !== 'object') continue
        const record = item as Partial<Collection>
        if (
            typeof record.id !== 'string' ||
            record.id.length === 0 ||
            record.id.length > MAX_COLLECTION_ID ||
            seen.has(record.id)
        ) {
            continue
        }
        if (typeof record.name !== 'string') continue
        const name = record.name.trim().slice(0, MAX_TITLE)
        if (!name) continue
        seen.add(record.id)
        const gameIds = Array.isArray(record.gameIds)
            ? Array.from(new Set(record.gameIds.filter(isGameId)))
            : []
        collections.push({
            id: record.id,
            name,
            gameIds,
            open: record.open !== false,
        })
    }
    return collections
}

function loadQuickLaunch(value: unknown): string[] {
    if (!Array.isArray(value)) return []
    const ids: string[] = []
    const seen = new Set<string>()
    for (const id of value) {
        if (!isGameId(id) || seen.has(id)) continue
        seen.add(id)
        ids.push(id)
        if (ids.length >= MAX_QUICK_LAUNCH) break
    }
    return ids
}

function readStored(): LibraryPrefs {
    try {
        const raw = localStorage.getItem(KEY)
        if (!raw) return empty()
        const parsed: unknown = JSON.parse(raw)
        if (!parsed || typeof parsed !== 'object') return empty()
        const record = parsed as Partial<LibraryPrefs>

        const favourites = Array.isArray(record.favourites)
            ? Array.from(new Set(record.favourites.filter(isGameId)))
            : []

        const titles: Record<string, string> = {}
        if (record.titles && typeof record.titles === 'object') {
            for (const [id, title] of Object.entries(record.titles)) {
                if (typeof title !== 'string') continue
                const next = title.trim()
                if (!next || id.length > MAX_ID) continue
                titles[id] = next.slice(0, MAX_TITLE)
            }
        }

        const art: LibraryPrefs['art'] = {}
        if (record.art && typeof record.art === 'object') {
            for (const [id, slots] of Object.entries(record.art)) {
                if (!slots || typeof slots !== 'object' || id.length > MAX_ID) {
                    continue
                }
                const kept: Partial<Record<ArtSlot, string>> = {}
                for (const slot of ART_SLOTS) {
                    const filename = (slots as Record<string, unknown>)[slot]
                    if (
                        typeof filename === 'string' &&
                        isArtFilename(filename)
                    ) {
                        kept[slot] = filename
                    }
                }
                if (Object.keys(kept).length > 0) art[id] = kept
            }
        }

        return {
            favourites,
            titles,
            art,
            collections: loadCollections(record.collections),
            quickLaunch: loadQuickLaunch(record.quickLaunch),
        }
    } catch {
        return empty()
    }
}

let snapshot = readStored()

export function loadPrefs(): LibraryPrefs {
    return snapshot
}

export function getPrefsSnapshot(): LibraryPrefs {
    return snapshot
}

export function subscribePrefs(listener: () => void): () => void {
    listeners.add(listener)
    return () => {
        listeners.delete(listener)
    }
}

function commit(prefs: LibraryPrefs): LibraryPrefs {
    snapshot = prefs
    try {
        localStorage.setItem(KEY, JSON.stringify(prefs))
    } catch {
        // Private mode, a full disk, or disabled storage should not break the UI.
    }
    for (const listener of listeners) listener()
    return snapshot
}

export function displayTitle(
    prefs: LibraryPrefs,
    game: { id: string; title: string },
): string {
    return prefs.titles[game.id] ?? game.title
}

export function toggleFavourite(id: string): LibraryPrefs {
    const favourites = snapshot.favourites.includes(id)
        ? snapshot.favourites.filter((item) => item !== id)
        : [...snapshot.favourites, id]
    return commit({ ...snapshot, favourites })
}

// Empty or unchanged names drop the override. The scanner title is never written.
export function setDisplayTitle(
    id: string,
    title: string,
    original: string,
): LibraryPrefs {
    const next = title.trim().slice(0, MAX_TITLE)
    const titles = { ...snapshot.titles }
    if (!next || next === original) delete titles[id]
    else titles[id] = next
    return commit({ ...snapshot, titles })
}

export function setArtOverride(
    id: string,
    slot: ArtSlot,
    filename: string,
): LibraryPrefs {
    if (!isArtFilename(filename)) return snapshot
    return commit({
        ...snapshot,
        art: {
            ...snapshot.art,
            [id]: { ...snapshot.art[id], [slot]: filename },
        },
    })
}

export function createCollection(name: string, gameId?: string): string | null {
    const next = name.trim().slice(0, MAX_TITLE)
    if (!next) return null
    const id = crypto.randomUUID()
    const gameIds = gameId && isGameId(gameId) ? [gameId] : []
    commit({
        ...snapshot,
        collections: [
            ...snapshot.collections,
            { id, name: next, gameIds, open: true },
        ],
    })
    return id
}

export function renameCollection(id: string, name: string): LibraryPrefs {
    const next = name.trim().slice(0, MAX_TITLE)
    if (!next) return snapshot
    return commit({
        ...snapshot,
        collections: snapshot.collections.map((collection) =>
            collection.id === id ? { ...collection, name: next } : collection,
        ),
    })
}

export function deleteCollection(id: string): LibraryPrefs {
    return commit({
        ...snapshot,
        collections: snapshot.collections.filter(
            (collection) => collection.id !== id,
        ),
    })
}

export function toggleCollectionGame(
    collectionId: string,
    gameId: string,
): LibraryPrefs {
    return commit({
        ...snapshot,
        collections: snapshot.collections.map((collection) => {
            if (collection.id !== collectionId) return collection
            const gameIds = collection.gameIds.includes(gameId)
                ? collection.gameIds.filter((item) => item !== gameId)
                : [...collection.gameIds, gameId]
            return { ...collection, gameIds }
        }),
    })
}

export function setCollectionOpen(id: string, open: boolean): LibraryPrefs {
    return commit({
        ...snapshot,
        collections: snapshot.collections.map((collection) =>
            collection.id === id ? { ...collection, open } : collection,
        ),
    })
}

export function forgetGame(id: string): LibraryPrefs {
    if (!isGameId(id)) return snapshot
    const titles = { ...snapshot.titles }
    delete titles[id]
    const art = { ...snapshot.art }
    delete art[id]
    return commit({
        favourites: snapshot.favourites.filter((item) => item !== id),
        titles,
        art,
        collections: snapshot.collections.map((collection) => ({
            ...collection,
            gameIds: collection.gameIds.filter((item) => item !== id),
        })),
        quickLaunch: snapshot.quickLaunch.filter((item) => item !== id),
    })
}

export function toggleQuickLaunch(id: string): LibraryPrefs {
    if (!isGameId(id)) return snapshot
    if (snapshot.quickLaunch.includes(id)) {
        return commit({
            ...snapshot,
            quickLaunch: snapshot.quickLaunch.filter((item) => item !== id),
        })
    }
    if (snapshot.quickLaunch.length >= MAX_QUICK_LAUNCH) return snapshot
    return commit({
        ...snapshot,
        quickLaunch: [...snapshot.quickLaunch, id],
    })
}
