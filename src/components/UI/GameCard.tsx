import { useEffect, useState } from 'react'
import {
    FALLBACK_BANNER,
    playGame,
    type ArtSlot,
    type Game,
    type Launcher,
} from '../../lib/games'
import GameMenu from './GameMenu'
import Icon from './Icon'

const LAUNCHER_LABEL: Record<Launcher, string> = {
    steam: 'Steam',
    epic: 'Epic Games',
    riot: 'Riot Games',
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
    onToggleFavourite: () => void
    onRename: (title: string) => void
    onArtOverride: (slot: ArtSlot, filename: string, url: string) => void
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
    onToggleFavourite,
    onRename,
    onArtOverride,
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
    const artwork = playing ? (
        <div className="relative">
            {art}
            <span className="absolute top-2 left-2 flex items-center gap-1.5 rounded-full bg-black/75 px-2.5 py-1 text-xs font-semibold text-white">
                <span className="size-1.5 rounded-full bg-white" aria-hidden />
                Playing
            </span>
        </div>
    ) : (
        <button
            type="button"
            aria-label={`Play ${title}`}
            onClick={() => {
                void playGame(game).catch(() => {})
            }}
            className="group/image relative block w-full cursor-pointer rounded-lg border-0 bg-transparent p-0"
        >
            {art}
            <span className="pointer-events-none absolute inset-0 rounded-lg bg-black/50 opacity-0 transition-opacity duration-300 group-hover:opacity-100 group-focus-visible/image:opacity-100" />
            <span className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-0 transition-opacity duration-300 group-hover:opacity-100 group-focus-visible/image:opacity-100">
                <Icon icon="play" size={32} color="#ffffff" />
            </span>
        </button>
    )
    const menu = (
        <GameMenu
            game={game}
            title={title}
            favourite={favourite}
            onToggleFavourite={onToggleFavourite}
            onRename={onRename}
            onArtOverride={onArtOverride}
        />
    )
    const name = (
        <div className="min-w-0">
            <h2 className="truncate font-semibold text-rend-primary">{title}</h2>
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
                {menu}
            </div>
        )
    }

    return (
        <div className="group rounded-lg p-2 transition-colors hover:bg-rend-secondary">
            {artwork}
            <div className="mt-2 flex items-center justify-between gap-2 px-1">
                {name}
                {menu}
            </div>
        </div>
    )
}
