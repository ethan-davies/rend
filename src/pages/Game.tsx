import {
    useEffect,
    useRef,
    useState,
    useSyncExternalStore,
    type ReactNode,
} from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import AddGameDialog from '../components/AddGameDialog'
import Button from '../components/UI/Button'
import Icon from '../components/UI/Icon'
import { Skeleton } from '../components/UI/Skeleton'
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
    displayTitle,
    getGames,
    getLibrary,
    getSavedArt,
    getSteamSnapshot,
    install,
    loadPrefs,
    onInstallProgress,
    playGame,
    removeCustomGame,
    setDisplayTitle,
    subscribeSteam,
    type Game,
    type Launcher,
    type SteamLibraryEntry,
} from '../lib/games'
import {
    igdbImage,
    igdbLookup,
    openHttps,
    type IgdbGame,
    type IgdbNamed,
} from '../lib/igdb'

const LAUNCHER_LABEL: Record<Launcher, string> = {
    steam: 'Steam',
    epic: 'Epic Games',
    riot: 'Riot Games',
    custom: 'Custom',
}

type MediaSlide =
    | { kind: 'video'; videoId: string; name: string; poster: string }
    | { kind: 'image'; src: string }

type GameAction = 'play' | 'install' | 'installing'

export default function GamePage() {
    const navigate = useNavigate()
    const params = useParams()
    const gameId = params.gameId ?? ''
    const [game, setGame] = useState<Game | null>(null)
    const [metadata, setMetadata] = useState<IgdbGame | null>(null)
    const [missing, setMissing] = useState(false)
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState('')
    const [action, setAction] = useState<GameAction>('play')
    const [progress, setProgress] = useState(0)
    const [actionError, setActionError] = useState('')
    const [savedCover, setSavedCover] = useState<string | null>(null)
    const [editing, setEditing] = useState(false)
    const [confirmRemove, setConfirmRemove] = useState(false)
    const [loadedId, setLoadedId] = useState(gameId)
    const steam = useSyncExternalStore(subscribeSteam, getSteamSnapshot)
    if (loadedId !== gameId) {
        setLoadedId(gameId)
        setGame(null)
        setMetadata(null)
        setMissing(false)
        setLoading(true)
        setError('')
        setAction('play')
        setProgress(0)
        setActionError('')
        setSavedCover(null)
        setEditing(false)
        setConfirmRemove(false)
    }

    useEffect(() => {
        let cancelled = false
        setLoading(true)
        setError('')
        setMetadata(null)
        setMissing(false)
        setGame(null)
        void (async () => {
            try {
                const list = await getGames()
                if (cancelled) return
                let found = list.find((entry) => entry.id === gameId) ?? null
                let nextAction: GameAction =
                    found && !found.installPath && found.launcher === 'steam'
                        ? 'install'
                        : 'play'
                let nextProgress = 0
                if (!found) {
                    const owned = await ownedSteamGame(gameId)
                    if (cancelled) return
                    if (!owned) {
                        setMissing(true)
                        return
                    }
                    found = owned.game
                    nextAction = owned.action
                    nextProgress = owned.progress
                }
                setGame(found)
                setAction(nextAction)
                setProgress(nextProgress)
                const next = await igdbLookup({
                    title: found.title,
                    steamAppId:
                        found.launcher === 'steam' ? found.appId : undefined,
                })
                if (!cancelled) setMetadata(next)
            } catch (caught) {
                if (!cancelled) setError(messageOf(caught))
            } finally {
                if (!cancelled) setLoading(false)
            }
        })()
        return () => {
            cancelled = true
        }
    }, [gameId])

    useEffect(() => {
        if (!game || game.launcher !== 'steam') return
        const appId = game.appId
        return onInstallProgress((id, state) => {
            if (id !== appId) return
            if (state.state === 'installing') {
                setAction('installing')
                setProgress(state.progress)
                return
            }
            if (state.state === 'installed') {
                setGame(state.game)
                setAction('play')
                setProgress(0)
                return
            }
            setAction('install')
            setProgress(0)
        })
    }, [game])

    useEffect(() => {
        if (!game) return
        let cancelled = false
        void getSavedArt(game.id, 'cover').then((url) => {
            if (!cancelled) setSavedCover(url ?? null)
        })
        return () => {
            cancelled = true
        }
    }, [game])

    const title = game ? displayTitle(loadPrefs(), game) : 'Game'
    const cover = savedCover ?? igdbImage(metadata?.cover?.url, 'cover')
    const slides = metadata ? mediaSlides(metadata) : []
    const cells = metadata ? factCells(metadata) : []
    const hasStage = slides.length > 0 || loading

    return (
        <div className="px-6 py-8" aria-busy={loading}>
            <Link
                to="/"
                className="inline-flex items-center gap-1 text-sm font-semibold text-rend-tertiary hover:text-rend-primary"
            >
                <Icon
                    icon="chevron"
                    size={14}
                    color="currentColor"
                    className="rotate-90"
                />
                Library
            </Link>

            {missing ? (
                <p className="mt-8 text-sm text-rend-primary">
                    That game is not in the library.
                </p>
            ) : null}

            {loading && !game && !missing ? (
                <>
                    <p className="sr-only">Loading game</p>
                    <PageSkeleton />
                </>
            ) : null}

            {game ? (
                <>
                    <header className="mt-6">
                        <p className="text-sm font-semibold text-rend-tertiary">
                            {LAUNCHER_LABEL[game.launcher]}
                            {metadata?.version_title
                                ? ` · ${metadata.version_title}`
                                : ''}
                        </p>
                        <h1 className="mt-1 text-3xl font-semibold text-rend-primary">
                            {metadata?.name || title}
                        </h1>
                        {metadata && metadata.name !== title ? (
                            <p className="mt-1 text-sm text-rend-tertiary">
                                {title}
                            </p>
                        ) : null}
                    </header>
                    <div
                        className={
                            hasStage
                                ? 'mt-6 flex flex-col lg:flow-root'
                                : 'mt-6'
                        }
                    >
                        <div
                            className={
                                hasStage
                                    ? 'order-2 mt-8 lg:float-right lg:mt-0 lg:mb-6 lg:ml-8 lg:w-72'
                                    : 'w-full max-w-72'
                            }
                        >
                            <GameCard
                                metadata={metadata}
                                cover={cover}
                                loading={loading}
                                action={action}
                                progress={progress}
                                actionError={actionError}
                                installDisabled={!steam.steamFound}
                                onPlay={() => {
                                    setActionError('')
                                    void playGame(game).catch((caught) => {
                                        setActionError(messageOf(caught))
                                    })
                                }}
                                onInstall={() => {
                                    if (game.launcher !== 'steam') return
                                    setActionError('')
                                    void install(game.appId).catch((caught) => {
                                        setActionError(messageOf(caught))
                                    })
                                }}
                            />
                            {game.launcher === 'custom' ? (
                                <div className="mt-3 flex gap-2">
                                    <Button
                                        variant="secondary"
                                        onClick={() => setEditing(true)}
                                    >
                                        Edit
                                    </Button>
                                    <Button
                                        variant="secondary"
                                        onClick={() => setConfirmRemove(true)}
                                    >
                                        Remove
                                    </Button>
                                </div>
                            ) : null}
                        </div>
                        {hasStage ? (
                            <div className="order-1 min-w-0 overflow-hidden">
                                {slides.length ? (
                                    <Gallery
                                        key={metadata?.id}
                                        items={slides}
                                    />
                                ) : (
                                    <GallerySkeleton />
                                )}
                            </div>
                        ) : null}
                        {loading ? (
                            <DescriptionSkeleton />
                        ) : metadata?.summary ? (
                            <section className="order-3 mt-6">
                                <h2 className="text-sm font-semibold text-rend-tertiary">
                                    Description
                                </h2>
                                <p className="mt-3 text-sm leading-7 text-rend-primary">
                                    {metadata.summary}
                                </p>
                            </section>
                        ) : null}
                    </div>
                </>
            ) : null}

            {game?.launcher === 'custom' ? (
                <AddGameDialog
                    open={editing}
                    game={game}
                    onOpenChange={setEditing}
                    onSaved={(saved) => {
                        setDisplayTitle(saved.id, saved.title, game.title)
                        setGame(saved)
                    }}
                />
            ) : null}
            <AlertDialog open={confirmRemove} onOpenChange={setConfirmRemove}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>Remove game</AlertDialogTitle>
                        <AlertDialogDescription>
                            Remove {title} from your library? This does not
                            delete the file.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                            onClick={() => {
                                if (game?.launcher !== 'custom') return
                                const id = game.id
                                void removeCustomGame(id)
                                    .then(() => {
                                        navigate('/')
                                    })
                                    .catch((caught) => {
                                        setActionError(messageOf(caught))
                                    })
                            }}
                        >
                            Remove
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
            <div className="clear-both">
                {error ? (
                    <p className="mt-6 text-sm text-rend-primary">
                        {error}{' '}
                        {error.includes('Settings') ? (
                            <Link to="/settings" className="underline">
                                Open settings
                            </Link>
                        ) : null}
                    </p>
                ) : null}

                {!loading && game && !metadata && !error ? (
                    <p className="mt-6 text-sm text-rend-primary">
                        IGDB has no entry for this game.
                    </p>
                ) : null}

                {loading && game ? (
                    <FactsSkeleton />
                ) : cells.length ? (
                    <dl className="mt-8 grid grid-cols-2 gap-x-8 gap-y-5 md:grid-cols-3 xl:grid-cols-4">
                        {cells.map((cell) => (
                            <div key={cell.label}>
                                <dt className="text-xs font-semibold text-rend-tertiary">
                                    {cell.label}
                                </dt>
                                <dd className="mt-1 text-sm text-rend-primary">
                                    {cell.value}
                                </dd>
                            </div>
                        ))}
                    </dl>
                ) : null}

                {metadata ? (
                    <div className="mt-10">
                        <WebsiteRow
                            game={metadata}
                            igdbUrl={httpsUrl(metadata.url)}
                        />
                    </div>
                ) : null}
            </div>
        </div>
    )
}

function GameCard({
    metadata,
    cover,
    loading,
    action,
    progress,
    actionError,
    installDisabled,
    onPlay,
    onInstall,
}: {
    metadata: IgdbGame | null
    cover: string | null
    loading: boolean
    action: GameAction
    progress: number
    actionError: string
    installDisabled: boolean
    onPlay: () => void
    onInstall: () => void
}) {
    const released = releaseLabel(metadata)
    const ratingRows = scores(metadata)
    const showPlay = action === 'play'
    const label =
        action === 'installing'
            ? progress > 0
                ? `Installing ${Math.round(progress * 100)}%`
                : 'Installing'
            : action === 'install'
              ? 'Install'
              : 'Play'
    return (
        <div>
            {loading ? (
                <Skeleton className="aspect-[3/4] w-full rounded-lg!" />
            ) : cover ? (
                <Cover src={cover} />
            ) : null}
            {showPlay || action === 'install' || action === 'installing' ? (
                <button
                    type="button"
                    className="mt-4 w-full rounded-md bg-rend-primary px-6 py-2 text-sm font-bold text-rend-background disabled:opacity-60"
                    disabled={
                        action === 'installing' ||
                        (action === 'install' && installDisabled)
                    }
                    onClick={action === 'install' ? onInstall : onPlay}
                >
                    {label}
                </button>
            ) : null}
            {actionError ? (
                <p className="mt-3 text-sm text-rend-primary">{actionError}</p>
            ) : null}
            {loading ? (
                <div className="mt-4 flex gap-6" aria-hidden>
                    <Skeleton className="h-10 w-16" />
                    <Skeleton className="h-10 w-16" />
                    <Skeleton className="h-10 w-16" />
                </div>
            ) : released || ratingRows.length > 0 ? (
                <dl className="mt-4 flex flex-wrap gap-6">
                    {released ? (
                        <div>
                            <dt className="text-xs font-semibold text-rend-tertiary">
                                Released
                            </dt>
                            <dd className="text-sm font-semibold text-rend-primary">
                                {released}
                            </dd>
                        </div>
                    ) : null}
                    {ratingRows.map((score) => (
                        <div key={score.label}>
                            <dt className="text-xs font-semibold text-rend-tertiary">
                                {score.label}
                            </dt>
                            <dd className="text-sm font-semibold text-rend-primary">
                                {score.value}
                            </dd>
                        </div>
                    ))}
                </dl>
            ) : null}
        </div>
    )
}

function PageSkeleton() {
    return (
        <div className="mt-6" aria-hidden>
            <Skeleton className="h-4 w-24" />
            <Skeleton className="mt-2 h-9 w-72 max-w-full" />
            <div className="mt-6 flex flex-col lg:flow-root">
                <div className="order-2 mt-8 lg:float-right lg:mt-0 lg:mb-6 lg:ml-8 lg:w-72">
                    <Skeleton className="aspect-[3/4] w-full rounded-lg!" />
                    <Skeleton className="mt-4 h-9 w-full rounded-md!" />
                    <div className="mt-4 flex gap-6">
                        <Skeleton className="h-10 w-16" />
                        <Skeleton className="h-10 w-16" />
                        <Skeleton className="h-10 w-16" />
                    </div>
                </div>
                <GallerySkeleton />
                <DescriptionSkeleton />
            </div>
            <FactsSkeleton />
        </div>
    )
}

function GallerySkeleton() {
    return (
        <div className="order-1 min-w-0" aria-hidden>
            <Skeleton className="aspect-video w-full rounded-lg!" />
            <div className="mt-3 flex gap-2">
                {Array.from({ length: 5 }, (_, index) => (
                    <Skeleton
                        key={index}
                        className="h-16 w-28 shrink-0 rounded-md!"
                    />
                ))}
            </div>
        </div>
    )
}

function DescriptionSkeleton() {
    return (
        <div className="order-3 mt-6 space-y-2" aria-hidden>
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-4/5" />
        </div>
    )
}

function FactsSkeleton() {
    return (
        <div
            className="mt-8 grid grid-cols-2 gap-x-8 gap-y-5 md:grid-cols-3 xl:grid-cols-4"
            aria-hidden
        >
            {Array.from({ length: 8 }, (_, index) => (
                <div key={index} className="space-y-2">
                    <Skeleton className="h-3 w-16" />
                    <Skeleton className="h-4 w-28 max-w-full" />
                </div>
            ))}
        </div>
    )
}

function Gallery({ items }: { items: MediaSlide[] }) {
    const [index, setIndex] = useState(0)
    const [direction, setDirection] = useState<'next' | 'prev'>('next')
    const [outgoing, setOutgoing] = useState<MediaSlide | null>(null)
    const [hidden, setHidden] = useState<string[]>([])
    const [paused, setPaused] = useState(false)
    const [playingVideo, setPlayingVideo] = useState(false)
    const stripRef = useRef<HTMLDivElement>(null)
    const reduceMotion =
        typeof window !== 'undefined' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const slides = items.filter(
        (slide) => slide.kind === 'video' || !hidden.includes(slide.src),
    )
    const safeIndex = slides.length ? index % slides.length : 0
    const current = slides[safeIndex]

    useEffect(() => {
        if (paused || playingVideo || reduceMotion || slides.length < 2) return
        const from = slides[safeIndex]
        const count = slides.length
        const timer = window.setTimeout(() => {
            if (from) setOutgoing(from)
            setDirection('next')
            setIndex((value) => (value + 1) % count)
        }, 4500)
        return () => window.clearTimeout(timer)
    }, [paused, playingVideo, reduceMotion, safeIndex, slides.length])

    useEffect(() => {
        const strip = stripRef.current
        const thumb = strip?.children[safeIndex] as HTMLElement | undefined
        if (!strip || !thumb) return
        const stripRect = strip.getBoundingClientRect()
        const thumbRect = thumb.getBoundingClientRect()
        const pad = 6
        const leftOverflow = stripRect.left + pad - thumbRect.left
        const rightOverflow = thumbRect.right - (stripRect.right - pad)
        const delta =
            leftOverflow > 1
                ? -leftOverflow
                : rightOverflow > 1
                  ? rightOverflow
                  : 0
        if (delta === 0) return
        strip.scrollBy({
            left: delta,
            behavior: reduceMotion ? 'auto' : 'smooth',
        })
    }, [safeIndex, reduceMotion])

    if (!current) return null

    function show(next: number, way: 'next' | 'prev') {
        if (!slides.length) return
        const target = (next + slides.length) % slides.length
        if (target === safeIndex) return
        setPlayingVideo(false)
        if (!reduceMotion) setOutgoing(slides[safeIndex] ?? null)
        setDirection(way)
        setIndex(target)
    }

    const motion =
        !outgoing || reduceMotion
            ? ''
            : direction === 'next'
              ? 'animate-slide-next'
              : 'animate-slide-prev'
    const leave =
        direction === 'next'
            ? 'animate-slide-out-next'
            : 'animate-slide-out-prev'
    const slideKey =
        current.kind === 'video' ? `video-${current.videoId}` : current.src

    return (
        <section aria-label="Screenshots and artwork">
            <div className="relative aspect-video overflow-hidden rounded-lg bg-rend-secondary">
                {outgoing ? (
                    <div
                        key={
                            outgoing.kind === 'video'
                                ? `out-${outgoing.videoId}`
                                : `out-${outgoing.src}`
                        }
                        className={`pointer-events-none absolute inset-0 ${leave}`}
                        onAnimationEnd={(event) => {
                            if (event.target !== event.currentTarget) return
                            setOutgoing((current) =>
                                current === outgoing ? null : current,
                            )
                        }}
                    >
                        <SlideFace slide={outgoing} playing={false} />
                    </div>
                ) : null}
                <div key={slideKey} className={`absolute inset-0 ${motion}`}>
                    <SlideFace
                        slide={current}
                        playing={playingVideo}
                        onPlay={() => setPlayingVideo(true)}
                        onImageError={() => {
                            if (current.kind !== 'image') return
                            setHidden((currentHidden) =>
                                currentHidden.includes(current.src)
                                    ? currentHidden
                                    : [...currentHidden, current.src],
                            )
                            setOutgoing(null)
                            setIndex(0)
                        }}
                    />
                </div>
                {slides.length > 1 ? (
                    <>
                        <GalleryButton
                            label="Previous image"
                            className="left-3 z-10"
                            onClick={() => show(safeIndex - 1, 'prev')}
                        >
                            <Icon
                                icon="chevron"
                                size={18}
                                className="rotate-90"
                            />
                        </GalleryButton>
                        <GalleryButton
                            label="Next image"
                            className="right-3 z-10"
                            onClick={() => show(safeIndex + 1, 'next')}
                        >
                            <Icon
                                icon="chevron"
                                size={18}
                                className="-rotate-90"
                            />
                        </GalleryButton>
                        <p className="absolute right-3 bottom-3 z-10 rounded-full bg-black/70 px-2.5 py-1 text-xs font-semibold text-white">
                            {safeIndex + 1} / {slides.length}
                        </p>
                    </>
                ) : null}
            </div>
            {slides.length > 1 ? (
                <div
                    ref={stripRef}
                    className="mt-3 flex gap-2 overflow-x-auto px-1 pb-1"
                    onMouseEnter={() => setPaused(true)}
                    onMouseLeave={() => setPaused(false)}
                >
                    {slides.map((slide, slideIndex) => (
                        <button
                            key={
                                slide.kind === 'video'
                                    ? `video-${slide.videoId}`
                                    : slide.src
                            }
                            type="button"
                            aria-label={
                                slide.kind === 'video'
                                    ? slide.name
                                    : `Show image ${slideIndex + 1}`
                            }
                            aria-current={slideIndex === safeIndex}
                            className={`relative h-16 w-28 shrink-0 overflow-hidden rounded-md bg-rend-secondary ${
                                slideIndex === safeIndex
                                    ? 'outline outline-2 outline-white'
                                    : 'opacity-70 hover:opacity-100'
                            }`}
                            onClick={() =>
                                show(
                                    slideIndex,
                                    slideIndex > safeIndex ? 'next' : 'prev',
                                )
                            }
                        >
                            <img
                                src={
                                    slide.kind === 'video'
                                        ? slide.poster
                                        : slide.src
                                }
                                alt=""
                                className="h-full w-full object-cover"
                            />
                            {slide.kind === 'video' ? (
                                <span className="absolute inset-0 flex items-center justify-center">
                                    <span className="flex size-6 items-center justify-center rounded-full bg-black/70 text-white">
                                        <Icon icon="play" size={12} />
                                    </span>
                                </span>
                            ) : null}
                        </button>
                    ))}
                </div>
            ) : null}
        </section>
    )
}

function SlideFace({
    slide,
    playing,
    onPlay,
    onImageError,
}: {
    slide: MediaSlide
    playing: boolean
    onPlay?: () => void
    onImageError?: () => void
}) {
    if (slide.kind === 'video' && playing) {
        return (
            <iframe
                src={`https://www.youtube-nocookie.com/embed/${slide.videoId}?autoplay=1`}
                title={slide.name}
                className="size-full"
                allow="autoplay; encrypted-media; picture-in-picture"
                allowFullScreen
            />
        )
    }
    if (slide.kind === 'video') {
        return (
            <button
                type="button"
                className="relative size-full"
                aria-label={`Play ${slide.name}`}
                onClick={onPlay}
            >
                <img
                    src={slide.poster}
                    alt=""
                    className="size-full object-cover"
                />
                <span className="absolute inset-0 flex items-center justify-center">
                    <span className="flex size-16 items-center justify-center rounded-full bg-black/70 text-white">
                        <Icon icon="play" size={28} />
                    </span>
                </span>
            </button>
        )
    }
    return (
        <img
            src={slide.src}
            alt=""
            className="size-full object-cover"
            onError={onImageError}
        />
    )
}

function GalleryButton({
    label,
    className,
    onClick,
    children,
}: {
    label: string
    className: string
    onClick: () => void
    children: ReactNode
}) {
    return (
        <button
            type="button"
            aria-label={label}
            className={`absolute top-1/2 flex size-9 -translate-y-1/2 items-center justify-center rounded-full bg-black/70 text-white ${className}`}
            onClick={onClick}
        >
            {children}
        </button>
    )
}

function WebsiteRow({
    game,
    igdbUrl,
}: {
    game: IgdbGame
    igdbUrl: string | null
}) {
    const links = websiteLinks(game)
    if (!links.length && !igdbUrl) return null
    return (
        <div className="flex flex-wrap gap-2">
            {igdbUrl ? (
                <SiteButton
                    label="IGDB"
                    onClick={() => {
                        void openHttps(igdbUrl).catch(() => {})
                    }}
                >
                    <span className="text-[10px] font-bold tracking-wide">
                        IGDB
                    </span>
                </SiteButton>
            ) : null}
            {links.map((link) => (
                <SiteButton
                    key={link.url}
                    label={link.label}
                    onClick={() => {
                        void openHttps(link.url).catch(() => {})
                    }}
                >
                    <SiteIcon kind={link.kind} />
                </SiteButton>
            ))}
        </div>
    )
}

function SiteButton({
    label,
    onClick,
    children,
}: {
    label: string
    onClick: () => void
    children: ReactNode
}) {
    return (
        <button
            type="button"
            aria-label={label}
            title={label}
            className="flex size-10 items-center justify-center rounded-full bg-rend-secondary text-rend-primary hover:bg-neutral-700"
            onClick={onClick}
        >
            {children}
        </button>
    )
}

type SiteKind =
    | 'discord'
    | 'twitter'
    | 'youtube'
    | 'instagram'
    | 'twitch'
    | 'reddit'
    | 'facebook'
    | 'bluesky'
    | 'steam'
    | 'xbox'
    | 'playstation'
    | 'wiki'
    | 'official'
    | 'link'

function SiteIcon({ kind }: { kind: SiteKind }) {
    const path = SITE_PATHS[kind]
    return (
        <svg viewBox="0 0 24 24" className="size-5" aria-hidden>
            <path fill="currentColor" d={path} />
        </svg>
    )
}

const SITE_PATHS: Record<SiteKind, string> = {
    discord:
        'M20.32 4.37a19.8 19.8 0 0 0-4.89-1.52.07.07 0 0 0-.08.04c-.21.37-.44.86-.6 1.25a18.3 18.3 0 0 0-5.5 0 12.6 12.6 0 0 0-.61-1.25.08.08 0 0 0-.08-.04A19.7 19.7 0 0 0 3.68 4.37a.07.07 0 0 0-.03.03C.53 9.05-.32 13.58.1 18.06c0 .02.01.04.03.05a19.9 19.9 0 0 0 6 3.03.08.08 0 0 0 .08-.03c.46-.63.87-1.3 1.22-2 .02-.05 0-.1-.05-.11a13.1 13.1 0 0 1-1.87-.9.08.08 0 0 1-.01-.12c.12-.09.25-.19.37-.29.02-.02.05-.02.08-.01 3.93 1.79 8.18 1.79 12.06 0 .02-.01.06-.01.08.01.12.1.25.19.37.29a.08.08 0 0 1 0 .12 12.3 12.3 0 0 1-1.87.9.08.08 0 0 0-.04.1c.36.7.77 1.36 1.23 2a.08.08 0 0 0 .08.03 19.8 19.8 0 0 0 6-3.03.08.08 0 0 0 .03-.05c.5-5.18-.84-9.67-3.55-13.66a.06.06 0 0 0-.03-.03M8.02 15.33c-1.18 0-2.16-1.08-2.16-2.42 0-1.33.96-2.42 2.16-2.42 1.21 0 2.18 1.1 2.16 2.42 0 1.34-.96 2.42-2.16 2.42m7.97 0c-1.18 0-2.16-1.08-2.16-2.42 0-1.33.95-2.42 2.16-2.42 1.21 0 2.18 1.1 2.16 2.42 0 1.34-.95 2.42-2.16 2.42',
    twitter:
        'M18.24 2.25h3.31l-7.23 8.26 8.5 11.24h-6.66l-4.71-6.23-5.4 6.23H2.74l7.73-8.84L1.25 2.25h6.83l4.25 5.62zm-1.16 17.52h1.83L7.08 4.13H5.12z',
    youtube:
        'M23.5 6.19a3 3 0 0 0-2.12-2.14C19.5 3.55 12 3.55 12 3.55s-7.5 0-9.38.5A3 3 0 0 0 .5 6.19C0 8.07 0 12 0 12s0 3.93.5 5.81a3 3 0 0 0 2.12 2.14c1.87.5 9.38.5 9.38.5s7.5 0 9.38-.5a3 3 0 0 0 2.12-2.14C24 15.93 24 12 24 12s0-3.93-.5-5.81M9.55 15.57V8.43L15.82 12z',
    instagram:
        'M12 2.16c3.2 0 3.58.01 4.85.07 3.25.15 4.77 1.69 4.92 4.92.06 1.27.07 1.65.07 4.85s-.01 3.58-.07 4.85c-.15 3.23-1.66 4.77-4.92 4.92-1.27.06-1.64.07-4.85.07s-3.58-.01-4.85-.07c-3.26-.15-4.77-1.7-4.92-4.92C2.17 15.58 2.16 15.2 2.16 12s.01-3.58.07-4.85C2.38 3.92 3.9 2.38 7.15 2.23 8.42 2.17 8.8 2.16 12 2.16M12 0C8.74 0 8.33.01 7.05.07 2.7.27.27 2.69.07 7.05.01 8.33 0 8.74 0 12s.01 3.67.07 4.95c.2 4.36 2.62 6.78 6.98 6.98C8.33 23.99 8.74 24 12 24s3.67-.01 4.95-.07c4.35-.2 6.78-2.62 6.98-6.98.06-1.28.07-1.69.07-4.95s-.01-3.67-.07-4.95c-.2-4.36-2.62-6.78-6.98-6.98C15.67.01 15.26 0 12 0m0 5.84A6.16 6.16 0 1 0 18.16 12 6.16 6.16 0 0 0 12 5.84M12 16a4 4 0 1 1 4-4 4 4 0 0 1-4 4m6.41-11.85a1.44 1.44 0 1 0 1.44 1.44 1.44 1.44 0 0 0-1.44-1.44',
    twitch: 'M11.57 5.15h1.67v5.98h-1.67zm4.64 0H18v5.98h-1.79zM6.01 0 1.35 4.64v14.72h4.98V24l4.64-4.64h3.72L22.65 12V0zm14.96 11.17-3.12 3.12h-3.72l-3.25 3.25v-3.25H6.33V1.67h14.64z',
    reddit: 'M14.5 14.26a1.1 1.1 0 0 1-.86.4 1.14 1.14 0 0 1-.87-.4 1 1 0 0 0-.77-.36 1 1 0 0 0-.77.36 1.14 1.14 0 0 1-.87.4 1.1 1.1 0 0 1-.86-.4.5.5 0 0 0-.7.7 2.1 2.1 0 0 0 1.56.7 2.1 2.1 0 0 0 1.57-.7.5.5 0 0 0 0-.7.5.5 0 0 0-.7 0 .1.1 0 0 1 .07.03.1.1 0 0 0 .07-.03.5.5 0 0 0 0-.7.5.5 0 0 0-.7 0m-3.2-2.4a1.2 1.2 0 1 0-1.2-1.2 1.2 1.2 0 0 0 1.2 1.2m6.4 0a1.2 1.2 0 1 0-1.2-1.2 1.2 1.2 0 0 0 1.2 1.2M24 12A12 12 0 1 1 12 0a12 12 0 0 1 12 12m-4.08-1.12a2.1 2.1 0 0 0-1.78-1.05 2.1 2.1 0 0 0-1.43.56 10.4 10.4 0 0 0-5.4-1.67l.92-4.34 3 .64a1.5 1.5 0 1 0 .15-.73l-3.36-.71a.37.37 0 0 0-.43.27l-1.04 4.86a10.5 10.5 0 0 0-5.5 1.68 2.1 2.1 0 0 0-1.43-.56 2.12 2.12 0 0 0-.75 4.1 3.7 3.7 0 0 0-.05.64c0 3.4 3.96 6.16 8.84 6.16s8.84-2.76 8.84-6.16a3.7 3.7 0 0 0-.05-.64 2.12 2.12 0 0 0 1.34-3.05',
    facebook:
        'M24 12.07C24 5.4 18.63 0 12 0S0 5.4 0 12.07C0 18.1 4.39 23.09 10.13 24v-8.44H7.08v-3.49h3.05V9.41c0-3.02 1.79-4.7 4.53-4.7 1.31 0 2.68.24 2.68.24v2.96h-1.51c-1.49 0-1.96.93-1.96 1.89v2.27h3.33l-.53 3.49h-2.8V24C19.62 23.09 24 18.1 24 12.07',
    bluesky:
        'M12 11.39c-1.1-2.14-4.1-6.12-6.88-8.07C2.88 1.74 1.88 2.1 1.2 2.62.1 3.47 0 4.67 0 5.6c0 .93.5 7.62 1.12 8.73.8 1.43 3.7 1.9 6.35.74-3.85.56-4.85 2.54-2.73 4.5 4.03 3.72 5.52-.93 6.26-2.12.12-.2.17-.3.18-.3s.06.1.18.3c.74 1.19 2.23 5.84 6.26 2.12 2.12-1.96 1.12-3.94-2.73-4.5 2.65 1.16 5.55.69 6.35-.74C23.5 13.22 24 6.53 24 5.6c0-.93-.1-2.13-1.2-2.98-.68-.52-1.68-.88-3.92.7-2.78 1.95-5.78 5.93-6.88 8.07',
    steam: 'M11.979 0C5.678 0 .511 4.86.022 11.037l6.432 2.658c.545-.371 1.203-.59 1.912-.59.063 0 .125.004.188.006l2.861-4.142V8.91c0-2.495 2.028-4.524 4.524-4.524 2.494 0 4.524 2.029 4.524 4.524s-2.03 4.525-4.524 4.525h-.105l-4.076 2.911c0 .052.004.105.004.159 0 1.875-1.515 3.396-3.39 3.396-1.635 0-3.016-1.173-3.331-2.727L.436 15.27C1.862 20.307 6.486 24 11.979 24c6.627 0 11.999-5.373 11.999-12S18.606 0 11.979 0zM7.54 18.21l-1.473-.61c.262.543.714.999 1.314 1.25 1.297.539 2.793-.076 3.332-1.375.263-.63.264-1.319.005-1.949s-.75-1.121-1.377-1.383c-.624-.26-1.29-.249-1.878-.03l1.523.63c.956.4 1.409 1.5 1.009 2.455-.397.957-1.497 1.41-2.455 1.012zm11.415-9.299c0-1.662-1.353-3.015-3.015-3.015-1.665 0-3.015 1.353-3.015 3.015 0 1.665 1.35 3.015 3.015 3.015 1.663 0 3.015-1.35 3.015-3.015zm-5.273-.005c0-1.252 1.013-2.266 2.265-2.266 1.249 0 2.266 1.014 2.266 2.266 0 1.251-1.017 2.265-2.266 2.265-1.252 0-2.265-1.014-2.265-2.265z',
    xbox: 'M4.102 21.033A11.947 11.947 0 0 0 12 24a11.96 11.96 0 0 0 7.902-2.967c1.877-1.912-4.316-8.709-7.902-11.417-3.582 2.708-9.779 9.505-7.898 11.417zm11.16-14.406c2.5 2.961 7.484 10.313 6.076 12.912A11.942 11.942 0 0 0 24 12.004a11.95 11.95 0 0 0-4.256-9.149 9.36 9.36 0 0 1-4.482 3.772zm-6.523 0c-1.369-1.292-3.092-2.598-4.485-3.77A11.947 11.947 0 0 0 0 12.004c0 2.911 1.045 5.59 2.77 7.693 1.408-2.598 3.576-9.95 6.07-12.91zM12 3.735c-1.358 0-2.682.124-3.894.348-1.312 1.094-2.91 2.697-4.12 4.19C6.426 6.038 9.15 4.5 12 4.5s5.574 1.538 8.014 3.773c-1.21-1.493-2.808-3.096-4.12-4.19A13.7 13.7 0 0 0 12 3.735z',
    playstation:
        'M8.98 2.16v17.4l3.2.9V3.05zm5.04 6.3v10.7l7.4 2.1V13.2c0-.3-.2-.5-.4-.6l-7-2.1zm-5.2 12.2-7.3-2.1V8.4l7.3 2.1z',
    wiki: 'M6 2h9l5 5v15a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2m8 1.5V8h4.5zM8 12h8v2H8zm0 4h8v2H8z',
    official:
        'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20m7.9 9h-3.2a15.7 15.7 0 0 0-1.2-5 8 8 0 0 1 4.4 5M12 4c.7 1 1.6 2.8 2.1 5H9.9C10.4 6.8 11.3 5 12 4M4.1 13h3.2a15.7 15.7 0 0 0 1.2 5 8 8 0 0 1-4.4-5m3.2-2H4.1a8 8 0 0 1 4.4-5 15.7 15.7 0 0 0-1.2 5M12 20c-.7-1-1.6-2.8-2.1-5h4.2c-.5 2.2-1.4 4-2.1 5m2.5-7h-5a13.6 13.6 0 0 1 0-2h5a13.6 13.6 0 0 1 0 2m.8 5a15.7 15.7 0 0 0 1.2-5h3.2a8 8 0 0 1-4.4 5',
    link: 'M14 3h7v7h-2V6.4l-9.3 9.3-1.4-1.4L17.6 5H14zm-2 0H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7h-2v7H5V5h7z',
}

function websiteLinks(
    game: IgdbGame,
): { kind: SiteKind; url: string; label: string }[] {
    const seen = new Set<string>()
    const links: { kind: SiteKind; url: string; label: string }[] = []
    for (const site of game.websites ?? []) {
        const url = httpsUrl(site.url)
        if (!url) continue
        const label = site.type?.type || 'Website'
        const kind = siteKind(label)
        const social =
            kind === 'discord' ||
            kind === 'twitter' ||
            kind === 'youtube' ||
            kind === 'instagram' ||
            kind === 'twitch' ||
            kind === 'reddit' ||
            kind === 'facebook' ||
            kind === 'bluesky'
        const key = social ? kind : url
        if (seen.has(key)) continue
        seen.add(key)
        links.push({ kind, url, label })
    }
    return links
}

function siteKind(type: string): SiteKind {
    const value = type.toLowerCase()
    if (value.includes('discord')) return 'discord'
    if (value.includes('twitter') || value === 'x') return 'twitter'
    if (value.includes('youtube')) return 'youtube'
    if (value.includes('instagram')) return 'instagram'
    if (value.includes('twitch')) return 'twitch'
    if (value.includes('reddit') || value.includes('subreddit')) return 'reddit'
    if (value.includes('facebook')) return 'facebook'
    if (value.includes('bluesky')) return 'bluesky'
    if (value.includes('steam')) return 'steam'
    if (value.includes('xbox')) return 'xbox'
    if (value.includes('playstation')) return 'playstation'
    if (value.includes('wiki')) return 'wiki'
    if (value.includes('official')) return 'official'
    return 'link'
}

function factCells(game: IgdbGame): { label: string; value: string }[] {
    const cells = [
        ['Developers', companies(game, 'developer').join(', ')],
        ['Publishers', companies(game, 'publisher').join(', ')],
        ['Genres', names(game.genres).join(', ')],
        ['Themes', names(game.themes).join(', ')],
        ['Modes', names(game.game_modes).join(', ')],
        ['Perspectives', names(game.player_perspectives).join(', ')],
        ['Platforms', platformLabels(game).join(', ')],
        ['Series', series(game).join(', ')],
        ['Engines', names(game.game_engines).join(', ')],
        ['Age ratings', ageLabels(game).join(', ')],
    ]
    return cells
        .filter(([, value]) => value)
        .map(([label, value]) => ({ label, value }))
}

function Cover({ src, className }: { src: string; className?: string }) {
    const [hidden, setHidden] = useState(false)
    if (hidden) return null
    return (
        <img
            src={src}
            alt=""
            className={
                className ??
                'aspect-[3/4] w-full rounded-lg bg-rend-secondary object-cover'
            }
            onError={() => setHidden(true)}
        />
    )
}

async function ownedSteamGame(gameId: string): Promise<{
    game: Game
    action: GameAction
    progress: number
} | null> {
    if (!gameId.startsWith('steam:')) return null
    const appId = Number(gameId.slice('steam:'.length))
    if (!Number.isInteger(appId) || appId <= 0) return null
    const library = await getLibrary()
    const entry = library.find((item) => item.appId === appId)
    if (!entry) return null
    return libraryGame(entry)
}

function libraryGame(entry: SteamLibraryEntry): {
    game: Game
    action: GameAction
    progress: number
} {
    if (entry.install.state === 'installed') {
        return { game: entry.install.game, action: 'play', progress: 0 }
    }
    const game: Game = {
        id: `steam:${entry.appId}`,
        title: entry.title,
        launcher: 'steam',
        appId: entry.appId,
    }
    if (entry.install.state === 'installing') {
        return { game, action: 'installing', progress: entry.install.progress }
    }
    return { game, action: 'install', progress: 0 }
}

function mediaSlides(game: IgdbGame): MediaSlide[] {
    const slides: MediaSlide[] = []
    const video = trailerVideo(game)
    if (video) slides.push(video)
    const seen = new Set<string>()
    for (const src of [
        ...images(game.screenshots, 'screenshot'),
        ...images(game.artworks, 'artwork'),
    ]) {
        if (seen.has(src)) continue
        seen.add(src)
        slides.push({ kind: 'image', src })
    }
    return slides
}

function trailerVideo(game: IgdbGame): MediaSlide | null {
    const videos = game.videos ?? []
    const match =
        videos.find(
            (video) => video.video_id && /trailer/i.test(video.name ?? ''),
        ) ?? videos.find((video) => video.video_id)
    const videoId = match?.video_id
    if (!videoId || !/^[\w-]{6,20}$/.test(videoId)) return null
    return {
        kind: 'video',
        videoId,
        name: match?.name || 'Trailer',
        poster: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    }
}

function names(items: IgdbNamed[] | undefined): string[] {
    if (!Array.isArray(items)) return []
    return items.map((item) => item.name).filter((name) => !!name)
}

function companies(game: IgdbGame, flag: 'developer' | 'publisher'): string[] {
    if (!Array.isArray(game.involved_companies)) return []
    return game.involved_companies
        .filter((company) => company[flag])
        .map((company) => company.company?.name)
        .filter((name): name is string => !!name)
}

function platformLabels(game: IgdbGame): string[] {
    if (!Array.isArray(game.platforms)) return []
    return game.platforms.map((platform) => {
        if (platform.abbreviation && platform.abbreviation !== platform.name) {
            return `${platform.name} (${platform.abbreviation})`
        }
        return platform.name
    })
}

function series(game: IgdbGame): string[] {
    const items = [
        game.franchise?.name,
        ...names(game.collections),
        ...names(game.franchises),
    ].filter((name): name is string => !!name)
    return [...new Set(items)]
}

function releaseLabel(game: IgdbGame | null): string | null {
    if (!game) return null
    const human = game.release_dates?.find((date) => date.human)?.human
    if (human) return human
    return unixDate(game.first_release_date)
}

function ageLabels(game: IgdbGame): string[] {
    if (!Array.isArray(game.age_ratings)) return []
    return game.age_ratings
        .map((rating) =>
            [rating.organization?.name, rating.rating_category?.rating]
                .filter(Boolean)
                .join(' '),
        )
        .filter((label) => !!label)
}

function images(
    items: ({ url?: string } | undefined)[] | undefined,
    size: 'screenshot' | 'artwork',
): string[] {
    if (!Array.isArray(items)) return []
    return items
        .map((item) => igdbImage(item?.url, size))
        .filter((url): url is string => !!url)
}

function scores(game: IgdbGame | null): { label: string; value: string }[] {
    if (!game) return []
    const rows: { label: string; value: string | null }[] = [
        { label: 'IGDB rating', value: score(game.rating, game.rating_count) },
        {
            label: 'Critic rating',
            value: score(game.aggregated_rating, game.aggregated_rating_count),
        },
    ]
    return rows.filter(
        (row): row is { label: string; value: string } => row.value != null,
    )
}

function score(value?: number, count?: number): string | null {
    if (value == null || Number.isNaN(value)) return null
    const shown = Math.round(value * 10) / 10
    return count != null ? `${shown} (${count})` : String(shown)
}

function httpsUrl(url?: string): string | null {
    if (!url) return null
    const absolute = url.startsWith('//') ? `https:${url}` : url
    return absolute.startsWith('https://') ? absolute : null
}

function unixDate(secs?: number): string | null {
    if (secs == null) return null
    const date = new Date(secs * 1000)
    if (Number.isNaN(date.getTime())) return null
    return date.toLocaleDateString(undefined, {
        dateStyle: 'medium',
        timeZone: 'UTC',
    })
}

function messageOf(error: unknown): string {
    if (typeof error === 'string' && error) return error
    if (error instanceof Error && error.message) return error.message
    if (
        typeof error === 'object' &&
        error !== null &&
        'message' in error &&
        typeof error.message === 'string' &&
        error.message
    ) {
        return error.message
    }
    return 'Something went wrong.'
}
