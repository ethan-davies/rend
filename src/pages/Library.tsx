import {
    useEffect,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
    useSyncExternalStore,
    type ReactNode,
} from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useVirtualizer } from '@tanstack/react-virtual'
import AddGameDialog from '../components/AddGameDialog'
import GameCard from '../components/UI/GameCard'
import Icon from '../components/UI/Icon'
import { Input } from '../components/UI/Input'
import { Skeleton } from '../components/UI/Skeleton'
import Button from '../components/UI/Button'
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from '../components/UI/AlertDialog'
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '../components/UI/Dialog'
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '../components/UI/DropdownMenu'
import { igdbStatus } from '../lib/igdb'
import {
    FALLBACK_BANNER,
    createCollection,
    deleteCollection,
    displayTitle,
    removeCustomGame,
    formatLastPlayed,
    formatPlaytime,
    gameRoute,
    getCachedBanner,
    getGames,
    getLibrary,
    getPlaySnapshot,
    getPrefsSnapshot,
    getSteamArt,
    getSteamSnapshot,
    install,
    loadPrefs,
    closeGame,
    onInstallProgress,
    onSteamRescan,
    openSteamPage,
    playGame,
    refreshInstallProgress,
    renameCollection,
    setArtOverride,
    setCollectionOpen,
    setDisplayTitle,
    setTrackedGames,
    subscribePlay,
    subscribePrefs,
    subscribeSteam,
    toggleCollectionGame,
    toggleFavourite,
    toggleQuickLaunch,
    MAX_QUICK_LAUNCH,
    type ArtSlot,
    type Collection,
    type CustomGame,
    type Game,
    type SteamGame,
    type SteamLibraryEntry,
} from '../lib/games'

const FAVOURITES_OPEN_KEY = 'rend.library.favouritesOpen'
const VIEW_KEY = 'rend.library.view'
const FILTER_KEY = 'rend.library.installFilter'
const SKELETON_COUNT = 6

type LibraryView = 'grid' | 'list'
type InstallFilter = 'all' | 'installed' | 'not-installed'
type CardMode = 'play' | 'install' | 'installing'

type RowCard = {
    key: string
    game: Game
    title: string
    bannerMode: 'cache' | 'cdn'
    mode: CardMode
    progress: number
    showMenu: boolean
    favourite: boolean
    lastPlayed: string
    playtime: string
    playing: boolean
}

const FILTERS: { id: InstallFilter; label: string }[] = [
    { id: 'all', label: 'All' },
    { id: 'installed', label: 'Installed' },
    { id: 'not-installed', label: 'Not installed' },
]

function readView(): LibraryView {
    try {
        return localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'grid'
    } catch {
        return 'grid'
    }
}

function readFavouritesOpen(): boolean {
    try {
        return localStorage.getItem(FAVOURITES_OPEN_KEY) !== '0'
    } catch {
        return true
    }
}

function readFilter(): InstallFilter {
    try {
        const stored = localStorage.getItem(FILTER_KEY)
        if (
            stored === 'all' ||
            stored === 'installed' ||
            stored === 'not-installed'
        ) {
            return stored
        }
        return 'installed'
    } catch {
        return 'installed'
    }
}

function matchesQuery(
    prefs: ReturnType<typeof loadPrefs>,
    game: Game,
    query: string,
): boolean {
    const needle = query.trim().toLowerCase()
    if (!needle) return true
    const shown = displayTitle(prefs, game).toLowerCase()
    return shown.includes(needle) || game.title.toLowerCase().includes(needle)
}

export default function Library() {
    const navigate = useNavigate()
    const [games, setGames] = useState<Game[]>([])
    const [entries, setEntries] = useState<SteamLibraryEntry[]>([])
    const [banners, setBanners] = useState<Record<string, string>>({})
    const prefs = useSyncExternalStore(subscribePrefs, getPrefsSnapshot)
    const [nameDialog, setNameDialog] = useState<
        | { mode: 'create'; gameId?: string }
        | { mode: 'rename'; id: string; name: string }
        | null
    >(null)
    const [deleteTarget, setDeleteTarget] = useState<Collection | null>(null)
    const [loading, setLoading] = useState(true)
    const [query, setQuery] = useState('')
    const [favouritesOpen, setFavouritesOpen] = useState(readFavouritesOpen)
    const [view, setView] = useState<LibraryView>(readView)
    const [filter, setFilter] = useState<InstallFilter>(readFilter)
    const [heroBroken, setHeroBroken] = useState(false)
    const [actionError, setActionError] = useState('')
    const [libraryVersion, setLibraryVersion] = useState(0)
    const [editorOpen, setEditorOpen] = useState(false)
    const [editorGame, setEditorGame] = useState<CustomGame | null>(null)
    const [removeTarget, setRemoveTarget] = useState<CustomGame | null>(null)
    const [igdbConnected, setIgdbConnected] = useState(false)
    const [now, setNow] = useState(() => Date.now())
    const play = useSyncExternalStore(subscribePlay, getPlaySnapshot)
    const steam = useSyncExternalStore(subscribeSteam, getSteamSnapshot)

    const steamLoadKey = [
        steam.hideNonGames,
        steam.hasApiKey,
        steam.account?.steamId ?? '',
        steam.connection.status,
        steam.connection.status === 'error' ? steam.connection.reason : '',
    ].join(':')

    useEffect(() => {
        let cancelled = false
        void igdbStatus()
            .then((status) => {
                if (!cancelled) setIgdbConnected(status.state === 'connected')
            })
            .catch(() => {
                if (!cancelled) setIgdbConnected(false)
            })
        return () => {
            cancelled = true
        }
    }, [])

    useEffect(() => {
        let cancelled = false
        void Promise.all([getGames(), getLibrary()])
            .then(([list, steamList]) => {
                if (cancelled) return
                setGames(list)
                setEntries(steamList)
            })
            .catch(() => {})
            .finally(() => {
                if (!cancelled) setLoading(false)
            })
        return () => {
            cancelled = true
        }
    }, [steamLoadKey, libraryVersion])

    useEffect(() => {
        if (loading) return
        setTrackedGames(games)
    }, [games, loading])

    useEffect(() => {
        return onInstallProgress((appId, state) => {
            setEntries((current) =>
                current.map((entry) =>
                    entry.appId === appId
                        ? { ...entry, install: state }
                        : entry,
                ),
            )
            if (state.state !== 'installed') return
            void getGames().then(setGames)
        })
    }, [])

    useEffect(() => {
        return onSteamRescan(() => {
            void getGames().then(setGames)
            void refreshInstallProgress().then(setEntries)
        })
    }, [])

    const installing = entries.some(
        (entry) => entry.install.state === 'installing',
    )
    useEffect(() => {
        if (!installing) return
        const id = window.setInterval(() => {
            void refreshInstallProgress().then(setEntries)
        }, 2_000)
        return () => window.clearInterval(id)
    }, [installing])

    useEffect(() => {
        const id = setInterval(() => setNow(Date.now()), 30_000)
        return () => clearInterval(id)
    }, [])

    const favouriteIds = useMemo(
        () => new Set(prefs.favourites),
        [prefs.favourites],
    )
    const entryByApp = useMemo(
        () => new Map(entries.map((entry) => [entry.appId, entry])),
        [entries],
    )

    const cards = useMemo(() => {
        const seen = new Set<number>()
        const list: RowCard[] = []
        const pushGame = (game: Game, showMenu: boolean) => {
            const entry =
                game.launcher === 'steam'
                    ? entryByApp.get(game.appId)
                    : undefined
            if (game.launcher === 'steam') seen.add(game.appId)
            const mode: CardMode =
                entry?.install.state === 'installing'
                    ? 'installing'
                    : entry?.install.state === 'not-installed'
                      ? 'install'
                      : 'play'
            if (filter === 'installed' && mode !== 'play') return
            if (filter === 'not-installed' && mode === 'play') return
            if (!matchesQuery(prefs, game, query)) return
            list.push(
                toCard(
                    game,
                    entry,
                    mode,
                    showMenu && mode === 'play',
                    prefs,
                    favouriteIds,
                    play,
                    now,
                ),
            )
        }

        for (const game of games) {
            if (filter === 'not-installed' && game.launcher !== 'steam')
                continue
            pushGame(game, true)
        }
        for (const entry of entries) {
            if (seen.has(entry.appId)) continue
            pushGame(gameFromEntry(entry), false)
        }
        list.sort((a, b) => a.title.localeCompare(b.title))
        return list
    }, [
        games,
        entries,
        entryByApp,
        filter,
        prefs,
        query,
        favouriteIds,
        play,
        now,
    ])

    const favouriteGames = useMemo(() => {
        if (filter === 'not-installed') return []
        const byId = new Map(games.map((game) => [game.id, game]))
        const list: Game[] = []
        for (const id of prefs.favourites) {
            const game = byId.get(id)
            if (game && matchesQuery(prefs, game, query)) list.push(game)
        }
        return list
    }, [games, prefs, query, filter])

    const visibleCollections = useMemo(() => {
        if (filter === 'not-installed') return []
        const byId = new Map(games.map((game) => [game.id, game]))
        const sections: { collection: Collection; games: Game[] }[] = []
        for (const collection of prefs.collections) {
            const grouped: Game[] = []
            for (const id of collection.gameIds) {
                const game = byId.get(id)
                if (game && matchesQuery(prefs, game, query)) grouped.push(game)
            }
            if (query.trim() && grouped.length === 0) continue
            sections.push({ collection, games: grouped })
        }
        return sections
    }, [filter, games, prefs, query])

    const featured = useMemo(() => {
        let best: Game | null = null
        let bestAt = -1
        for (const game of games) {
            const stat = play.stats[game.id]
            if (!stat || stat.lastPlayed <= bestAt) continue
            best = game
            bestAt = stat.lastPlayed
        }
        return best
    }, [games, play.stats])

    const featuredStat = featured ? play.stats[featured.id] : undefined
    const featuredEntry =
        featured?.launcher === 'steam'
            ? entryByApp.get(featured.appId)
            : undefined

    useEffect(() => {
        if (!featured) return
        let cancelled = false
        void getCachedBanner(featured).then((src) => {
            if (cancelled || src === FALLBACK_BANNER) return
            setBanners((current) =>
                current[featured.id] === src
                    ? current
                    : { ...current, [featured.id]: src },
            )
        })
        return () => {
            cancelled = true
        }
    }, [featured])

    const banner = featured
        ? (banners[featured.id] ?? FALLBACK_BANNER)
        : FALLBACK_BANNER
    const showTitle = !!featured && (heroBroken || banner === FALLBACK_BANNER)
    const running = featured ? play.runningIds.includes(featured.id) : false
    const launching = !!featured && play.launchingId === featured.id && !running

    useEffect(() => {
        setHeroBroken(false)
    }, [banner, featured?.id])

    const chooseView = (next: LibraryView) => {
        setView(next)
        try {
            localStorage.setItem(VIEW_KEY, next)
        } catch {
            // The choice still applies until the page is closed.
        }
    }

    const chooseFilter = (next: InstallFilter) => {
        setFilter(next)
        try {
            localStorage.setItem(FILTER_KEY, next)
        } catch {
            // The choice still applies until the page is closed.
        }
    }

    const renderCard = (item: RowCard) => (
        <LibraryCard
            key={item.key}
            item={item}
            layout={view}
            installDisabled={!steam.steamFound}
            installOpensDetails={igdbConnected}
            onInstall={() => {
                const game = item.game
                if (game.launcher !== 'steam') return
                setActionError('')
                void (async () => {
                    try {
                        const status = await igdbStatus()
                        if (status.state === 'connected') {
                            navigate(gameRoute(game.id))
                            return
                        }
                    } catch {
                        // IGDB status is unavailable, so install from the library.
                    }
                    try {
                        await install(game.appId)
                    } catch (error: unknown) {
                        setActionError(
                            error instanceof Error
                                ? error.message
                                : 'Could not start the install.',
                        )
                    }
                })()
            }}
            collections={prefs.collections.map((collection) => ({
                id: collection.id,
                name: collection.name,
                checked: collection.gameIds.includes(item.game.id),
            }))}
            inQuickLaunch={prefs.quickLaunch.includes(item.game.id)}
            quickLaunchFull={prefs.quickLaunch.length >= MAX_QUICK_LAUNCH}
            onToggleFavourite={() => toggleFavourite(item.game.id)}
            onToggleQuickLaunch={() => toggleQuickLaunch(item.game.id)}
            onToggleCollection={(id) => toggleCollectionGame(id, item.game.id)}
            onCreateCollection={() => {
                // Let the game menu release its pointer lock before the dialog opens.
                window.setTimeout(() => {
                    setNameDialog({ mode: 'create', gameId: item.game.id })
                }, 0)
            }}
            onRename={(title) =>
                setDisplayTitle(item.game.id, title, item.game.title)
            }
            onArtOverride={(slot: ArtSlot, filename: string, url: string) => {
                setArtOverride(item.game.id, slot, filename)
                if (slot !== 'banner') return
                setBanners((current) => ({
                    ...current,
                    [item.game.id]: url,
                }))
            }}
            onEdit={() => {
                if (item.game.launcher !== 'custom') return
                setEditorGame(item.game)
                setEditorOpen(true)
            }}
            onRemove={() => {
                if (item.game.launcher !== 'custom') return
                setRemoveTarget(item.game)
            }}
            onPlayError={setActionError}
        />
    )

    const viewToggle = (
        <div className="flex rounded-md bg-rend-secondary p-1">
            <ViewButton
                icon="grid"
                label="Grid view"
                pressed={view === 'grid'}
                onClick={() => chooseView('grid')}
            />
            <ViewButton
                icon="list"
                label="List view"
                pressed={view === 'list'}
                onClick={() => chooseView('list')}
            />
        </div>
    )

    return (
        <div aria-busy={loading}>
            {loading ? (
                <HeroSkeleton />
            ) : (
                <div className="relative h-72 w-full">
                    <img
                        className="h-full w-full object-cover brightness-75 filter"
                        src={heroBroken ? FALLBACK_BANNER : banner}
                        alt=""
                        onError={() => setHeroBroken(true)}
                    />

                    <div className="pointer-events-none absolute bottom-0 left-0 h-2/3 w-full bg-gradient-to-b from-transparent to-rend-background"></div>

                    {featured && featuredStat ? (
                        <div className="absolute bottom-0 left-0 mb-6 ml-6 flex flex-col gap-4">
                            {showTitle ? (
                                <h2 className="text-2xl font-semibold text-rend-primary">
                                    {displayTitle(prefs, featured)}
                                </h2>
                            ) : null}
                            <div className="flex gap-8">
                                <button
                                    type="button"
                                    className="flex cursor-pointer items-center gap-2 rounded-md bg-rend-primary px-8 transition duration-200 enabled:hover:brightness-90 enabled:active:brightness-75 disabled:cursor-default"
                                    disabled={launching}
                                    onClick={() => {
                                        const action = running
                                            ? closeGame(featured)
                                            : playGame(featured)
                                        setActionError('')
                                        void action.catch((caught) => {
                                            setActionError(playError(caught))
                                        })
                                    }}
                                >
                                    {running ? (
                                        <Icon
                                            icon="close"
                                            size={16}
                                            color="#161616"
                                            strokeWidth={48}
                                        />
                                    ) : launching ? null : (
                                        <Icon
                                            icon="play"
                                            size={16}
                                            color="#161616"
                                        />
                                    )}
                                    <span className="font-bold text-rend-background">
                                        {running
                                            ? 'Close'
                                            : launching
                                              ? 'Launching...'
                                              : 'Play'}
                                    </span>
                                </button>
                                <div>
                                    <h3 className="text-sm font-semibold text-[#BBBBBB]">
                                        Last Played
                                    </h3>
                                    <span className="font-semibold text-rend-primary">
                                        {formatLastPlayed(
                                            featuredStat.lastPlayed,
                                            running,
                                            now,
                                        )}
                                    </span>
                                </div>
                                <div>
                                    <h3 className="text-sm font-semibold text-[#BBBBBB]">
                                        Playtime
                                    </h3>
                                    <span className="font-semibold text-rend-primary">
                                        {featuredEntry?.owned
                                            ? formatPlaytime(
                                                  featuredEntry.playtimeMinutes *
                                                      60,
                                              )
                                            : formatPlaytime(
                                                  featuredStat.seconds,
                                              )}
                                    </span>
                                </div>
                                <Link
                                    to={gameRoute(featured.id)}
                                    className="flex items-center gap-1 self-center text-sm font-semibold text-[#BBBBBB] transition-colors hover:text-rend-primary"
                                >
                                    Details
                                    <Icon
                                        icon="chevron"
                                        size={14}
                                        color="currentColor"
                                        className="-rotate-90"
                                    />
                                </Link>
                            </div>
                        </div>
                    ) : null}
                </div>
            )}

            <div className="mt-4 flex w-full flex-wrap items-center justify-between gap-3 px-6">
                <div className="flex flex-wrap items-center gap-3">
                    <div className="flex rounded-md bg-rend-secondary p-1">
                        {FILTERS.map((item) => (
                            <button
                                key={item.id}
                                type="button"
                                aria-pressed={filter === item.id}
                                onClick={() => chooseFilter(item.id)}
                                className={`rounded px-2.5 py-1 text-xs font-semibold ${
                                    filter === item.id
                                        ? 'bg-rend-background text-rend-primary'
                                        : 'text-rend-tertiary hover:text-rend-primary'
                                }`}
                            >
                                {item.label}
                            </button>
                        ))}
                    </div>
                    {viewToggle}
                    <AddGameButton
                        onClick={() => {
                            setEditorGame(null)
                            setEditorOpen(true)
                        }}
                    />
                </div>
                <Input
                    icon="search"
                    className="max-w-56"
                    placeholder="Search"
                    aria-label="Search"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                />
            </div>

            {favouriteGames.length > 0 ? (
                <section className="mt-8 px-6">
                    <button
                        type="button"
                        className="flex items-center gap-2 border-0 bg-transparent p-0 text-xl font-medium text-rend-primary"
                        aria-expanded={favouritesOpen}
                        onClick={() => {
                            setFavouritesOpen((open) => {
                                const next = !open
                                try {
                                    localStorage.setItem(
                                        FAVOURITES_OPEN_KEY,
                                        next ? '1' : '0',
                                    )
                                } catch {
                                    // The section still toggles for this visit.
                                }
                                return next
                            })
                        }}
                    >
                        <Icon
                            icon="chevron"
                            size={16}
                            aria-hidden
                            className={
                                favouritesOpen
                                    ? 'transition-transform'
                                    : '-rotate-90 transition-transform'
                            }
                        />
                        Favourites
                    </button>
                    {favouritesOpen ? (
                        <div
                            className={`mt-6 ${view === 'grid' ? 'grid grid-cols-3 gap-6' : 'flex flex-col gap-2'}`}
                        >
                            {favouriteGames.map((game) =>
                                renderCard(
                                    toCard(
                                        game,
                                        game.launcher === 'steam'
                                            ? entryByApp.get(game.appId)
                                            : undefined,
                                        'play',
                                        true,
                                        prefs,
                                        favouriteIds,
                                        play,
                                        now,
                                    ),
                                ),
                            )}
                        </div>
                    ) : null}
                </section>
            ) : null}

            {visibleCollections.map(({ collection, games: grouped }) => (
                <section key={collection.id} className="mt-8 px-6">
                    <div className="flex items-center gap-1">
                        <button
                            type="button"
                            className="flex min-w-0 items-center gap-2 border-0 bg-transparent p-0 text-left text-xl font-medium text-rend-primary"
                            aria-expanded={collection.open}
                            onClick={() =>
                                setCollectionOpen(
                                    collection.id,
                                    !collection.open,
                                )
                            }
                        >
                            <Icon
                                icon="chevron"
                                size={16}
                                aria-hidden
                                className={
                                    collection.open
                                        ? 'shrink-0 transition-transform'
                                        : 'shrink-0 -rotate-90 transition-transform'
                                }
                            />
                            <span className="truncate">{collection.name}</span>
                        </button>
                        <DropdownMenu>
                            <DropdownMenuTrigger
                                aria-label={`Actions for ${collection.name}`}
                                className="rounded-md p-1 text-rend-tertiary outline-none transition-colors hover:bg-white/10 hover:text-white focus-visible:bg-white/10 data-[state=open]:bg-white/10 data-[state=open]:text-white"
                            >
                                <Icon
                                    icon="h-dots"
                                    size={16}
                                    color="currentColor"
                                />
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="start" className="w-40">
                                <DropdownMenuItem
                                    onSelect={() => {
                                        const target = collection
                                        window.setTimeout(() => {
                                            setNameDialog({
                                                mode: 'rename',
                                                id: target.id,
                                                name: target.name,
                                            })
                                        }, 0)
                                    }}
                                >
                                    Rename
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                    onSelect={() => {
                                        const target = collection
                                        window.setTimeout(() => {
                                            setDeleteTarget(target)
                                        }, 0)
                                    }}
                                >
                                    Delete
                                </DropdownMenuItem>
                            </DropdownMenuContent>
                        </DropdownMenu>
                    </div>
                    {collection.open ? (
                        grouped.length > 0 ? (
                            <div
                                className={`mt-6 ${view === 'grid' ? 'grid grid-cols-3 gap-6' : 'flex flex-col gap-2'}`}
                            >
                                {grouped.map((game) =>
                                    renderCard(
                                        toCard(
                                            game,
                                            game.launcher === 'steam'
                                                ? entryByApp.get(game.appId)
                                                : undefined,
                                            'play',
                                            true,
                                            prefs,
                                            favouriteIds,
                                            play,
                                            now,
                                        ),
                                    ),
                                )}
                            </div>
                        ) : (
                            <p className="mt-4 text-sm text-rend-tertiary">
                                No games in this collection.
                            </p>
                        )
                    ) : null}
                </section>
            ))}

            <div className="mt-8 px-6">
                <h1 className="text-xl font-medium text-rend-primary">
                    Your Library
                </h1>
            </div>

            <SteamNotice
                onRetry={() => {
                    void getLibrary({ refresh: true }).then(setEntries)
                }}
            />
            {actionError ? (
                <p className="mt-4 px-6 text-sm text-rend-primary">
                    {actionError}
                </p>
            ) : null}

            {loading ? (
                <>
                    <p className="sr-only" aria-live="polite">
                        Looking through your launchers…
                    </p>
                    <LibrarySkeleton view={view} />
                </>
            ) : null}

            {!loading && cards.length === 0 ? (
                <div className="mt-6 px-6">
                    <p className="text-sm text-rend-tertiary">
                        {emptyCopy(
                            filter,
                            query,
                            games.length,
                            steam.hasApiKey,
                        )}
                    </p>
                    {!query.trim() &&
                    filter !== 'not-installed' &&
                    games.length === 0 ? (
                        <AddGameButton
                            className="mt-4"
                            onClick={() => {
                                setEditorGame(null)
                                setEditorOpen(true)
                            }}
                        />
                    ) : null}
                </div>
            ) : null}

            {cards.length > 0 ? (
                <VirtualGameList
                    items={cards}
                    view={view}
                    renderItem={renderCard}
                />
            ) : null}

            <AddGameDialog
                open={editorOpen}
                game={editorGame}
                onOpenChange={(open) => {
                    if (!open) {
                        setEditorOpen(false)
                        setEditorGame(null)
                    }
                }}
                onSaved={(saved) => {
                    setDisplayTitle(
                        saved.id,
                        saved.title,
                        editorGame?.title ?? saved.title,
                    )
                    setLibraryVersion((version) => version + 1)
                }}
            />
            <AlertDialog
                open={removeTarget !== null}
                onOpenChange={(open) => {
                    if (!open) setRemoveTarget(null)
                }}
            >
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>Remove game</AlertDialogTitle>
                        <AlertDialogDescription>
                            Remove {removeTarget?.title ?? 'this game'} from
                            your library? This does not delete the file.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                            onClick={() => {
                                if (!removeTarget) return
                                const id = removeTarget.id
                                setRemoveTarget(null)
                                void removeCustomGame(id)
                                    .then(() => {
                                        setLibraryVersion(
                                            (version) => version + 1,
                                        )
                                    })
                                    .catch((caught) => {
                                        setActionError(playError(caught))
                                    })
                            }}
                        >
                            Remove
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
            <CollectionNameDialog
                dialog={nameDialog}
                onOpenChange={(open) => {
                    if (!open) setNameDialog(null)
                }}
                onSubmit={(name) => {
                    if (!nameDialog) return
                    if (nameDialog.mode === 'create') {
                        if (!createCollection(name, nameDialog.gameId)) return
                    } else {
                        renameCollection(nameDialog.id, name)
                    }
                    setNameDialog(null)
                }}
            />
            <AlertDialog
                open={deleteTarget !== null}
                onOpenChange={(open) => {
                    if (!open) setDeleteTarget(null)
                }}
            >
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>
                            Delete {deleteTarget?.name}?
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                            Games stay in your library. This only removes the
                            collection.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                            onClick={() => {
                                if (!deleteTarget) return
                                deleteCollection(deleteTarget.id)
                                setDeleteTarget(null)
                            }}
                        >
                            Delete
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    )
}

function emptyCopy(
    filter: InstallFilter,
    query: string,
    installedCount: number,
    hasApiKey: boolean,
): ReactNode {
    if (query.trim()) return 'No games match your search.'
    if (filter === 'not-installed') {
        if (!hasApiKey) {
            return (
                <>
                    Add a Steam API key in{' '}
                    <Link
                        to="/settings"
                        className="text-rend-primary underline"
                    >
                        Settings
                    </Link>{' '}
                    to see games you own but have not installed.
                </>
            )
        }
        return 'No Steam games left to install.'
    }
    if (installedCount === 0) return 'No games installed.'
    return 'No games match your search.'
}

function SteamNotice({ onRetry }: { onRetry: () => void }) {
    const steam = useSyncExternalStore(subscribeSteam, getSteamSnapshot)
    if (steam.offline) {
        return (
            <p className="mt-4 px-6 text-sm text-rend-tertiary">
                Offline. Showing saved Steam games.
            </p>
        )
    }
    if (steam.connection.status !== 'error') return null
    if (steam.connection.reason === 'private-profile') {
        return (
            <div className="mx-6 mt-4 flex flex-wrap items-center gap-3 rounded-md bg-rend-secondary px-4 py-3">
                <p className="text-sm text-rend-primary">
                    Set Game details to Public in your Steam privacy settings.
                </p>
                <Button
                    variant="secondary"
                    onClick={() => openSteamPage('privacy')}
                >
                    Open settings
                </Button>
                <Button variant="primary" onClick={onRetry}>
                    Retry
                </Button>
            </div>
        )
    }
    if (steam.connection.reason === 'network') {
        return (
            <div className="mx-6 mt-4 flex flex-wrap items-center gap-3">
                <p className="text-sm text-rend-tertiary">
                    Couldn't reach Steam. Installed games are still shown.
                </p>
                <Button variant="secondary" onClick={onRetry}>
                    Retry
                </Button>
            </div>
        )
    }
    if (steam.connection.reason === 'bad-key') {
        return (
            <p className="mt-4 px-6 text-sm text-rend-tertiary">
                Steam rejected that key, so games you own are not listed. Update
                it in{' '}
                <Link to="/settings" className="text-rend-primary underline">
                    Settings
                </Link>
                .
            </p>
        )
    }
    return null
}

function gameFromEntry(entry: SteamLibraryEntry): SteamGame {
    if (entry.install.state === 'installed') return entry.install.game
    return {
        id: `steam:${entry.appId}`,
        title: entry.title,
        launcher: 'steam',
        appId: entry.appId,
    }
}

function toCard(
    game: Game,
    entry: SteamLibraryEntry | undefined,
    mode: CardMode,
    showMenu: boolean,
    prefs: ReturnType<typeof loadPrefs>,
    favouriteIds: Set<string>,
    play: ReturnType<typeof getPlaySnapshot>,
    now: number,
): RowCard {
    const stat = play.stats[game.id]
    const playing = play.runningIds.includes(game.id)
    return {
        key: game.id,
        game,
        title: displayTitle(prefs, game),
        bannerMode: mode === 'play' ? 'cache' : 'cdn',
        mode,
        progress:
            entry?.install.state === 'installing' ? entry.install.progress : 0,
        showMenu,
        favourite: favouriteIds.has(game.id),
        lastPlayed:
            mode === 'installing'
                ? 'Installing'
                : mode === 'install'
                  ? 'Not installed'
                  : stat
                    ? formatLastPlayed(stat.lastPlayed, playing, now)
                    : 'Never',
        playtime:
            game.launcher === 'steam' && entry?.owned
                ? formatPlaytime(entry.playtimeMinutes * 60)
                : formatPlaytime(stat?.seconds ?? 0),
        playing,
    }
}

function LibraryCard({
    item,
    layout,
    installDisabled,
    installOpensDetails,
    onInstall,
    collections,
    inQuickLaunch,
    quickLaunchFull,
    onToggleFavourite,
    onToggleQuickLaunch,
    onToggleCollection,
    onCreateCollection,
    onRename,
    onArtOverride,
    onEdit,
    onRemove,
    onPlayError,
}: {
    item: RowCard
    layout: LibraryView
    installDisabled: boolean
    installOpensDetails: boolean
    onInstall: () => void
    collections: { id: string; name: string; checked: boolean }[]
    inQuickLaunch: boolean
    quickLaunchFull: boolean
    onToggleFavourite: () => void
    onToggleQuickLaunch: () => void
    onToggleCollection: (id: string) => void
    onCreateCollection: () => void
    onRename: (title: string) => void
    onArtOverride: (slot: ArtSlot, filename: string, url: string) => void
    onEdit: () => void
    onRemove: () => void
    onPlayError: (message: string) => void
}) {
    const [banner, setBanner] = useState(FALLBACK_BANNER)

    useEffect(() => {
        let cancelled = false
        if (item.bannerMode === 'cdn' && item.game.launcher === 'steam') {
            setBanner(getSteamArt(item.game.appId).header ?? FALLBACK_BANNER)
            return () => {
                cancelled = true
            }
        }
        void getCachedBanner(item.game).then((src) => {
            if (!cancelled) setBanner(src)
        })
        return () => {
            cancelled = true
        }
    }, [item.bannerMode, item.game])

    return (
        <GameCard
            game={item.game}
            banner={banner}
            title={item.title}
            playing={item.playing}
            layout={layout}
            lastPlayed={item.lastPlayed}
            playtime={item.playtime}
            favourite={item.favourite}
            mode={item.mode}
            progress={item.progress}
            showMenu={item.showMenu}
            installDisabled={installDisabled}
            installOpensDetails={installOpensDetails}
            onInstall={onInstall}
            collections={collections}
            inQuickLaunch={inQuickLaunch}
            quickLaunchFull={quickLaunchFull}
            onToggleFavourite={onToggleFavourite}
            onToggleQuickLaunch={onToggleQuickLaunch}
            onToggleCollection={onToggleCollection}
            onCreateCollection={onCreateCollection}
            onRename={onRename}
            onArtOverride={onArtOverride}
            onEdit={onEdit}
            onRemove={onRemove}
            onPlayError={onPlayError}
        />
    )
}

function playError(caught: unknown): string {
    if (typeof caught === 'string' && caught) return caught
    if (caught instanceof Error && caught.message) return caught.message
    return 'Could not start the game.'
}

function VirtualGameList({
    items,
    view,
    renderItem,
}: {
    items: RowCard[]
    view: LibraryView
    renderItem: (item: RowCard) => ReactNode
}) {
    const anchorRef = useRef<HTMLDivElement>(null)
    const marginRef = useRef<number | null>(null)
    const [scrollEl, setScrollEl] = useState<HTMLElement | null>(null)
    const [scrollMargin, setScrollMargin] = useState(0)
    const columns = view === 'grid' ? 3 : 1
    const rowCount = Math.ceil(items.length / columns)

    useLayoutEffect(() => {
        setScrollEl(findScrollParent(anchorRef.current))
    }, [])

    const measureMargin = () => {
        const node = anchorRef.current
        if (!node || !scrollEl) return
        const next = Math.round(
            node.getBoundingClientRect().top -
                scrollEl.getBoundingClientRect().top +
                scrollEl.scrollTop,
        )
        const prev = marginRef.current
        if (prev === null) {
            marginRef.current = next
        } else if (Math.abs(next - prev) >= 2) {
            // Content above the list changed height. Move scroll with it
            // before paint so the games on screen stay put.
            scrollEl.scrollTop += next - prev
            marginRef.current = next
        }
        const settled = marginRef.current ?? next
        setScrollMargin((current) => (current === settled ? current : settled))
    }
    const measureRef = useRef(measureMargin)
    measureRef.current = measureMargin

    useLayoutEffect(() => {
        measureRef.current()
    })

    useLayoutEffect(() => {
        if (!scrollEl) return
        const observer = new ResizeObserver(() => measureRef.current())
        const root = scrollEl.firstElementChild
        if (root) observer.observe(root)
        return () => observer.disconnect()
    }, [scrollEl])

    const virtualizer = useVirtualizer({
        count: rowCount,
        getScrollElement: () => scrollEl,
        estimateSize: () => (view === 'grid' ? 260 : 92),
        overscan: 4,
        scrollMargin,
    })

    return (
        <div ref={anchorRef} className="mt-6 px-6 pb-6">
            <div
                className="relative w-full"
                style={{ height: virtualizer.getTotalSize() }}
            >
                {virtualizer.getVirtualItems().map((virtualRow) => {
                    const start = virtualRow.index * columns
                    const rowItems = items.slice(start, start + columns)
                    return (
                        <div
                            key={virtualRow.key}
                            data-index={virtualRow.index}
                            ref={virtualizer.measureElement}
                            className={
                                view === 'grid'
                                    ? 'absolute top-0 left-0 grid w-full grid-cols-3 gap-6 pb-6'
                                    : 'absolute top-0 left-0 flex w-full flex-col gap-2 pb-2'
                            }
                            style={{
                                transform: `translateY(${virtualRow.start - scrollMargin}px)`,
                            }}
                        >
                            {rowItems.map((item) => renderItem(item))}
                        </div>
                    )
                })}
            </div>
        </div>
    )
}

function findScrollParent(node: HTMLElement | null): HTMLElement | null {
    let current = node?.parentElement ?? null
    while (current) {
        const overflow = getComputedStyle(current).overflowY
        if (overflow === 'auto' || overflow === 'scroll') return current
        current = current.parentElement
    }
    return null
}

function HeroSkeleton() {
    return (
        <div className="relative h-72 w-full" aria-hidden>
            <Skeleton className="h-full w-full rounded-none!" />
            <div className="pointer-events-none absolute bottom-0 left-0 h-2/3 w-full bg-gradient-to-b from-transparent to-rend-background" />
        </div>
    )
}

function LibrarySkeleton({ view }: { view: LibraryView }) {
    return (
        <div
            className={`mt-6 px-6 pb-6 ${view === 'grid' ? 'grid grid-cols-3 gap-6' : 'flex flex-col gap-2'}`}
            aria-hidden
        >
            {Array.from({ length: SKELETON_COUNT }, (_, index) =>
                view === 'grid' ? (
                    <GridCardSkeleton key={index} />
                ) : (
                    <ListRowSkeleton key={index} />
                ),
            )}
        </div>
    )
}

function GridCardSkeleton() {
    return (
        <div className="rounded-lg p-2">
            <Skeleton className="aspect-[460/215] w-full rounded-lg!" />
            <div className="mt-2 flex items-center justify-between gap-2 px-1">
                <div className="min-w-0 flex-1 space-y-2">
                    <Skeleton className="h-4 w-3/5" />
                    <Skeleton className="h-3 w-1/4" />
                </div>
                <Skeleton className="size-6 shrink-0" />
            </div>
        </div>
    )
}

function ListRowSkeleton() {
    return (
        <div className="flex items-center gap-4 rounded-lg bg-[#1a1a1a] p-2">
            <Skeleton className="aspect-[460/215] w-44 shrink-0 rounded-lg!" />
            <div className="min-w-0 flex-1 space-y-2">
                <Skeleton className="h-4 w-48 max-w-full" />
                <Skeleton className="h-3 w-20" />
            </div>
            <div className="w-28 shrink-0 space-y-2">
                <Skeleton className="h-3 w-16" />
                <Skeleton className="h-4 w-20" />
            </div>
            <div className="w-24 shrink-0 space-y-2">
                <Skeleton className="h-3 w-14" />
                <Skeleton className="h-4 w-16" />
            </div>
            <Skeleton className="size-6 shrink-0" />
        </div>
    )
}

function CollectionNameDialog({
    dialog,
    onOpenChange,
    onSubmit,
}: {
    dialog:
        | { mode: 'create'; gameId?: string }
        | { mode: 'rename'; id: string; name: string }
        | null
    onOpenChange: (open: boolean) => void
    onSubmit: (name: string) => void
}) {
    const [draft, setDraft] = useState('')

    useEffect(() => {
        if (!dialog) return
        setDraft(dialog.mode === 'rename' ? dialog.name : '')
    }, [dialog])

    return (
        <Dialog open={dialog !== null} onOpenChange={onOpenChange}>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>
                        {dialog?.mode === 'rename'
                            ? 'Rename collection'
                            : 'New collection'}
                    </DialogTitle>
                    <DialogDescription>
                        {dialog?.mode === 'rename'
                            ? 'This name is only shown in your library.'
                            : 'Group games into a section on your library.'}
                    </DialogDescription>
                </DialogHeader>
                <form
                    onSubmit={(event) => {
                        event.preventDefault()
                        onSubmit(draft)
                    }}
                >
                    <Input
                        value={draft}
                        maxLength={120}
                        autoFocus
                        aria-label="Collection name"
                        placeholder="Collection name"
                        onChange={(event) => setDraft(event.target.value)}
                    />
                    <DialogFooter className="mt-4">
                        <Button
                            type="button"
                            variant="secondary"
                            onClick={() => onOpenChange(false)}
                        >
                            Cancel
                        </Button>
                        <Button
                            type="submit"
                            variant="primary"
                            disabled={!draft.trim()}
                            className="disabled:opacity-50"
                        >
                            Save
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    )
}

function AddGameButton({
    className,
    onClick,
}: {
    className?: string
    onClick: () => void
}) {
    return (
        <div
            className={`flex rounded-md bg-rend-secondary p-1 ${className ?? ''}`}
        >
            <button
                type="button"
                aria-label="Add game"
                onClick={onClick}
                className="rounded p-1.5 opacity-60 hover:opacity-100"
            >
                <Icon icon="plus" size={16} />
            </button>
        </div>
    )
}

function ViewButton({
    icon,
    label,
    pressed,
    onClick,
}: {
    icon: 'grid' | 'list'
    label: string
    pressed: boolean
    onClick: () => void
}) {
    return (
        <button
            type="button"
            aria-label={label}
            aria-pressed={pressed}
            onClick={onClick}
            className={`rounded p-1.5 ${pressed ? 'bg-rend-background' : 'opacity-60 hover:opacity-100'}`}
        >
            <Icon icon={icon} size={16} />
        </button>
    )
}
