export type ArtSlot = 'banner' | 'cover' | 'logo'

export interface LibraryPrefs {
    favourites: string[]
    titles: Record<string, string>
    art: Record<string, Partial<Record<ArtSlot, string>>>
}

const KEY = 'rend.library:v1'
const ART_SLOTS: ArtSlot[] = ['banner', 'cover', 'logo']
const ART_FILENAME =
    /^[a-zA-Z0-9._-]+\.override\.(banner|cover|logo)\.(jpg|png|webp|gif|avif)$/
const MAX_TITLE = 120

function empty(): LibraryPrefs {
    return { favourites: [], titles: {}, art: {} }
}

function isArtFilename(name: string): boolean {
    return !name.includes('..') && ART_FILENAME.test(name)
}

export function loadPrefs(): LibraryPrefs {
    try {
        const raw = localStorage.getItem(KEY)
        if (!raw) return empty()
        const parsed: unknown = JSON.parse(raw)
        if (!parsed || typeof parsed !== 'object') return empty()
        const record = parsed as Partial<LibraryPrefs>

        const favourites = Array.isArray(record.favourites)
            ? Array.from(
                  new Set(
                      record.favourites.filter(
                          (id): id is string =>
                              typeof id === 'string' &&
                              id.length > 0 &&
                              id.length <= 200,
                      ),
                  ),
              )
            : []

        const titles: Record<string, string> = {}
        if (record.titles && typeof record.titles === 'object') {
            for (const [id, title] of Object.entries(record.titles)) {
                if (typeof title !== 'string') continue
                const next = title.trim()
                if (!next || id.length > 200) continue
                titles[id] = next.slice(0, MAX_TITLE)
            }
        }

        const art: LibraryPrefs['art'] = {}
        if (record.art && typeof record.art === 'object') {
            for (const [id, slots] of Object.entries(record.art)) {
                if (!slots || typeof slots !== 'object' || id.length > 200) {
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

        return { favourites, titles, art }
    } catch {
        return empty()
    }
}

function persist(prefs: LibraryPrefs): LibraryPrefs {
    try {
        localStorage.setItem(KEY, JSON.stringify(prefs))
    } catch {
        // Private mode, a full disk, or disabled storage should not break the UI.
    }
    return prefs
}

export function displayTitle(
    prefs: LibraryPrefs,
    game: { id: string; title: string },
): string {
    return prefs.titles[game.id] ?? game.title
}

export function toggleFavourite(prefs: LibraryPrefs, id: string): LibraryPrefs {
    const favourites = prefs.favourites.includes(id)
        ? prefs.favourites.filter((item) => item !== id)
        : [...prefs.favourites, id]
    return persist({ ...prefs, favourites })
}

// Empty or unchanged names drop the override. The scanner title is never written.
export function setDisplayTitle(
    prefs: LibraryPrefs,
    id: string,
    title: string,
    original: string,
): LibraryPrefs {
    const next = title.trim().slice(0, MAX_TITLE)
    const titles = { ...prefs.titles }
    if (!next || next === original) delete titles[id]
    else titles[id] = next
    return persist({ ...prefs, titles })
}

export function setArtOverride(
    prefs: LibraryPrefs,
    id: string,
    slot: ArtSlot,
    filename: string,
): LibraryPrefs {
    if (!isArtFilename(filename)) return prefs
    return persist({
        ...prefs,
        art: {
            ...prefs.art,
            [id]: { ...prefs.art[id], [slot]: filename },
        },
    })
}
