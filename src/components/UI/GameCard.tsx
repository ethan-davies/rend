import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
    FALLBACK_BANNER,
    gameRoute,
    playGame,
    type ArtSlot,
    type Game,
    type Launcher,
} from '../../lib/games'
import GameMenu, { type CollectionChoice } from './GameMenu'
import Icon from './Icon'

const LAUNCHER_LABEL: Record<Launcher, string> = {
    steam: 'Steam',
    epic: 'Epic Games',
    riot: 'Riot Games',
    custom: 'Custom',
}

type Props = {
    game: Game
    banner: string
    title: string
    favourite: boolean
    playing: boolean
    layout?: 'grid' | 'list'
    lastPlayed?: string
    playtime?: string
    mode?: 'play' | 'install' | 'installing'
    progress?: number
    showMenu?: boolean
    installDisabled?: boolean
    installOpensDetails?: boolean
    onInstall?: () => void
    collections?: CollectionChoice[]
    inQuickLaunch?: boolean
    quickLaunchFull?: boolean
    onToggleFavourite: () => void
    onToggleQuickLaunch?: () => void
    onToggleCollection?: (id: string) => void
    onCreateCollection?: () => void
    onRename: (title: string) => void
    onArtOverride: (slot: ArtSlot, filename: string, url: string) => void
    onEdit?: () => void
    onRemove?: () => void
    onPlayError?: (message: string) => void
}

export default function GameCard({
    game,
    banner,
    title,
    favourite,
    playing,
    layout = 'grid',
    lastPlayed = 'Never',
    playtime = '0 minutes',
    mode = 'play',
    progress = 0,
    showMenu = true,
    installDisabled = false,
    installOpensDetails = false,
    onInstall,
    collections = [],
    inQuickLaunch = false,
    quickLaunchFull = false,
    onToggleFavourite,
    onToggleQuickLaunch,
    onToggleCollection,
    onCreateCollection,
    onRename,
    onArtOverride,
    onEdit,
    onRemove,
    onPlayError,
}: Props) {
    const [broken, setBroken] = useState(false)

    useEffect(() => {
        setBroken(false)
    }, [banner])

    const art = (
        <img
            className="aspect-[460/215] w-full rounded-lg bg-rend-secondary object-cover"
            src={broken ? FALLBACK_BANNER : banner}
            alt=""
            onError={() => setBroken(true)}
        />
    )
    const percent = Math.round(Math.min(1, Math.max(0, progress)) * 100)
    const artwork =
        mode === 'installing' ? (
            <div className="relative">
                {art}
                <span className="absolute top-2 left-2 rounded-full bg-black/75 px-2.5 py-1 text-xs font-semibold text-white">
                    Installing
                </span>
                <div
                    className="absolute inset-x-2 bottom-2 h-1.5 overflow-hidden rounded-full bg-black/60"
                    role="progressbar"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={percent}
                    aria-label={`Installing ${title}`}
                >
                    <div
                        className="h-full bg-white"
                        style={{ width: `${percent}%` }}
                    />
                </div>
            </div>
        ) : playing ? (
            <div className="relative">
                {art}
                <span className="absolute top-2 left-2 flex items-center gap-1.5 rounded-full bg-black/75 px-2.5 py-1 text-xs font-semibold text-white">
                    <span
                        className="size-1.5 rounded-full bg-white"
                        aria-hidden
                    />
                    Playing
                </span>
            </div>
        ) : (
            <button
                type="button"
                aria-label={
                    mode === 'install'
                        ? installOpensDetails
                            ? `View ${title}`
                            : `Install ${title}`
                        : `Play ${title}`
                }
                disabled={
                    mode === 'install' &&
                    installDisabled &&
                    !installOpensDetails
                }
                onClick={() => {
                    if (mode === 'install') {
                        onInstall?.()
                        return
                    }
                    onPlayError?.('')
                    void playGame(game).catch((caught) => {
                        onPlayError?.(playError(caught))
                    })
                }}
                className="group/image relative block w-full cursor-pointer rounded-lg border-0 bg-transparent p-0 disabled:cursor-default disabled:opacity-60"
            >
                {art}
                <span className="pointer-events-none absolute inset-0 rounded-lg bg-black/50 opacity-0 transition-opacity duration-300 group-hover:opacity-100 group-focus-visible/image:opacity-100 group-disabled/image:hidden" />
                <span className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-0 transition-opacity duration-300 group-hover:opacity-100 group-focus-visible/image:opacity-100 group-disabled/image:hidden">
                    {mode === 'install' ? (
                        <span className="text-sm font-bold text-white">
                            {installOpensDetails ? 'Click to view' : 'Install'}
                        </span>
                    ) : (
                        <Icon icon="play" size={32} color="#ffffff" />
                    )}
                </span>
            </button>
        )
    const menu = (
        <GameMenu
            game={game}
            title={title}
            favourite={favourite}
            collections={collections}
            inQuickLaunch={inQuickLaunch}
            quickLaunchFull={quickLaunchFull}
            onToggleFavourite={onToggleFavourite}
            onToggleQuickLaunch={onToggleQuickLaunch ?? (() => {})}
            onToggleCollection={onToggleCollection ?? (() => {})}
            onCreateCollection={onCreateCollection ?? (() => {})}
            onRename={onRename}
            onArtOverride={onArtOverride}
            onEdit={onEdit}
            onRemove={onRemove}
        />
    )
    const name = (
        <div className="min-w-0">
            <Link
                to={gameRoute(game.id)}
                className="block truncate font-semibold text-rend-primary hover:underline"
            >
                {title}
            </Link>
            <p className="text-xs text-rend-tertiary">
                {LAUNCHER_LABEL[game.launcher]}
            </p>
        </div>
    )

    if (layout === 'list') {
        return (
            <div className="group flex items-center gap-4 rounded-lg bg-[#1a1a1a] p-2 transition-colors hover:bg-[#2e2e2e]">
                <div className="w-44 shrink-0">{artwork}</div>
                <div className="min-w-0 flex-1">{name}</div>
                <div className="w-28 shrink-0">
                    <p className="text-xs text-rend-tertiary">Last played</p>
                    <p className="text-sm font-medium text-rend-primary">
                        {lastPlayed}
                    </p>
                </div>
                <div className="w-24 shrink-0">
                    <p className="text-xs text-rend-tertiary">Playtime</p>
                    <p className="text-sm font-medium text-rend-primary">
                        {playtime}
                    </p>
                </div>
                {showMenu ? menu : null}
            </div>
        )
    }

    return (
        <div className="group rounded-lg p-2 transition-colors hover:bg-rend-secondary">
            {artwork}
            <div className="mt-2 flex items-center justify-between gap-2 px-1">
                {name}
                {showMenu ? menu : null}
            </div>
        </div>
    )
}

function playError(caught: unknown): string {
    if (typeof caught === 'string' && caught) return caught
    if (caught instanceof Error && caught.message) return caught.message
    return 'Could not start the game.'
}
