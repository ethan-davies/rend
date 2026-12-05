import {
    useEffect,
    useMemo,
    useRef,
    useState,
    useSyncExternalStore,
} from 'react'
import GameCard from '../components/UI/GameCard'
import Icon from '../components/UI/Icon'
import { Input } from '../components/UI/Input'
import { Skeleton } from '../components/UI/Skeleton'
import {
    FALLBACK_BANNER,
    displayTitle,
    formatLastPlayed,
    formatPlaytime,
    getCachedBanner,
    getGames,
    getPlaySnapshot,
    loadPrefs,
    closeGame,
    playGame,
    setArtOverride,
    setDisplayTitle,
    setTrackedGames,
    subscribePlay,
    toggleFavourite,
    type ArtSlot,
    type Game,
} from '../lib/games'

const FAVOURITES_OPEN_KEY = 'rend.library.favouritesOpen'
const VIEW_KEY = 'rend.library.view'
const SKELETON_COUNT = 6

type LibraryView = 'grid' | 'list'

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
    const [games, setGames] = useState<Game[]>([])
    const [banners, setBanners] = useState<Record<string, string>>({})
    const [prefs, setPrefs] = useState(loadPrefs)
    const [loading, setLoading] = useState(true)
    const [query, setQuery] = useState('')
    const [favouritesOpen, setFavouritesOpen] = useState(readFavouritesOpen)
    const [view, setView] = useState<LibraryView>(readView)
    const [heroBroken, setHeroBroken] = useState(false)
    const [now, setNow] = useState(() => Date.now())
    const play = useSyncExternalStore(subscribePlay, getPlaySnapshot)
    const bannerLocks = useRef(new Set<string>())

    useEffect(() => {
        let cancelled = false
        getGames()
            .then((list) => {
                if (cancelled) return
                setGames(list)
                setLoading(false)
                void Promise.all(
                    list.map(async (game) => {
                        const src = await getCachedBanner(game)
                        if (cancelled || src === FALLBACK_BANNER) return
                        setBanners((current) => {
                            if (bannerLocks.current.has(game.id)) return current
                            return current[game.id] === src
                                ? current
                                : { ...current, [game.id]: src }
                        })
                    }),
                )
            })
            .catch(() => {
                if (!cancelled) setLoading(false)
            })
        return () => {
            cancelled = true
        }
    }, [])

    useEffect(() => {
        if (loading) return
        setTrackedGames(games)
    }, [games, loading])

    useEffect(() => {
        const id = setInterval(() => setNow(Date.now()), 30_000)
        return () => clearInterval(id)
    }, [])

    const favouriteIds = useMemo(
        () => new Set(prefs.favourites),
        [prefs.favourites],
    )

    const visible = useMemo(
        () => games.filter((game) => matchesQuery(prefs, game, query)),
        [games, prefs, query],
    )

    const favouriteGames = useMemo(() => {
        const byId = new Map(games.map((game) => [game.id, game]))
        const list: Game[] = []
        for (const id of prefs.favourites) {
            const game = byId.get(id)
            if (game && matchesQuery(prefs, game, query)) list.push(game)
        }
        return list
    }, [games, prefs, query])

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
    const banner = featured
        ? (banners[featured.id] ?? FALLBACK_BANNER)
        : FALLBACK_BANNER
    const showTitle = !!featured && (heroBroken || banner === FALLBACK_BANNER)
    const running = featured ? play.runningIds.includes(featured.id) : false
    const launching = !!featured && play.launchingId === featured.id && !running

    useEffect(() => {
        setHeroBroken(false)
    }, [banner, featured?.id])

    const cards = (list: Game[]) =>
        list.map((game) => (
            <GameCard
                key={game.id}
                game={game}
                banner={banners[game.id] ?? FALLBACK_BANNER}
                title={displayTitle(prefs, game)}
                playing={play.runningIds.includes(game.id)}
                layout={view}
                lastPlayed={
                    play.stats[game.id]
                        ? formatLastPlayed(
                              play.stats[game.id].lastPlayed,
                              play.runningIds.includes(game.id),
                              now,
                          )
                        : 'Never'
                }
                playtime={formatPlaytime(play.stats[game.id]?.seconds ?? 0)}
                favourite={favouriteIds.has(game.id)}
                onToggleFavourite={() =>
                    setPrefs((current) => toggleFavourite(current, game.id))
                }
                onRename={(title) =>
                    setPrefs((current) =>
                        setDisplayTitle(current, game.id, title, game.title),
                    )
                }
                onArtOverride={(
                    slot: ArtSlot,
                    filename: string,
                    url: string,
                ) => {
                    setPrefs((current) =>
                        setArtOverride(current, game.id, slot, filename),
                    )
                    if (slot !== 'banner') return
                    bannerLocks.current.add(game.id)
                    setBanners((current) => ({
                        ...current,
                        [game.id]: url,
                    }))
                }}
            />
        ))

    const chooseView = (next: LibraryView) => {
        setView(next)
        try {
            localStorage.setItem(VIEW_KEY, next)
        } catch {
            // The choice still applies until the page is closed.
        }
    }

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
                                        void action.catch(() => {})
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
                                        {formatPlaytime(featuredStat.seconds)}
                                    </span>
                                </div>
                            </div>
                        </div>
                    ) : null}
                </div>
            )}

            {favouriteGames.length > 0 ? (
                <section className="mt-4 px-6">
                    <div className="flex items-center justify-between gap-4">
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
                        {viewToggle}
                    </div>
                    {favouritesOpen ? (
                        <div
                            className={`mt-6 ${view === 'grid' ? 'grid grid-cols-3 gap-6' : 'flex flex-col gap-2'}`}
                        >
                            {cards(favouriteGames)}
                        </div>
                    ) : null}
                </section>
            ) : null}

            <div
                className={`${favouriteGames.length > 0 ? 'mt-8' : 'mt-4'} flex w-full items-center justify-between px-6`}
            >
                <h1 className="text-xl font-medium text-rend-primary">
                    Your Library
                </h1>
                <div className="flex items-center gap-3">
                    {favouriteGames.length === 0 ? viewToggle : null}
                    <Input
                        icon="search"
                        className="max-w-56"
                        placeholder="Search"
                        aria-label="Search"
                        value={query}
                        onChange={(event) => setQuery(event.target.value)}
                    />
                </div>
            </div>

            {loading ? (
                <>
                    <p className="sr-only" aria-live="polite">
                        Looking through your launchers…
                    </p>
                    <LibrarySkeleton view={view} />
                </>
            ) : null}

            {!loading && visible.length === 0 ? (
                <p className="mt-6 px-6 text-sm text-rend-tertiary">
                    {games.length === 0
                        ? 'No games installed.'
                        : 'No games match your search.'}
                </p>
            ) : null}

            {visible.length > 0 ? (
                <div
                    className={`mt-6 px-6 pb-6 ${view === 'grid' ? 'grid grid-cols-3 gap-6' : 'flex flex-col gap-2'}`}
                >
                    {cards(visible)}
                </div>
            ) : null}
        </div>
    )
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
