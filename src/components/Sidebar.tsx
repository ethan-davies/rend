import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import classNames from 'classnames'
import Icon, { type Icon as IconName } from './UI/Icon'
import { Link, useLocation } from 'react-router-dom'
import {
    FALLBACK_BANNER,
    displayTitle,
    getCachedBanner,
    getGames,
    getPrefsSnapshot,
    playGame,
    subscribePrefs,
    type Game,
} from '../lib/games'

type LinkItem = {
    text: string
    icon: IconName
    path: string
}

const links: LinkItem[] = [
    {
        text: 'Library',
        icon: 'books',
        path: '/',
    },
    {
        text: 'Statistics',
        icon: 'chart',
        path: '/statistics',
    },
    {
        text: 'Settings',
        icon: 'gear',
        path: '/settings',
    },
]

export default function Sidebar() {
    const location = useLocation()
    const [activePath, setActivePath] = useState(location.pathname)
    const prefs = useSyncExternalStore(subscribePrefs, getPrefsSnapshot)
    const [games, setGames] = useState<Game[]>([])

    useEffect(() => {
        setActivePath(location.pathname)
    }, [location.pathname])

    useEffect(() => {
        let cancelled = false
        void getGames()
            .then((list) => {
                if (!cancelled) setGames(list)
            })
            .catch(() => {})
        return () => {
            cancelled = true
        }
    }, [prefs.quickLaunch])

    const quickLaunch = useMemo(() => {
        const byId = new Map(games.map((game) => [game.id, game]))
        const list: Game[] = []
        for (const id of prefs.quickLaunch) {
            const game = byId.get(id)
            if (game) list.push(game)
        }
        return list
    }, [games, prefs.quickLaunch])

    return (
        <div className="flex h-full w-[17.5rem] flex-col border-r border-rend-secondary px-4">
            <div className="mt-6 flex w-full shrink-0 flex-col gap-1">
                {links.map((link) => (
                    <NavItem
                        key={link.path}
                        {...link}
                        isActive={
                            link.path === '/'
                                ? activePath === '/' ||
                                  activePath.startsWith('/game/')
                                : link.path === activePath
                        }
                    />
                ))}
            </div>
            {quickLaunch.length > 0 ? (
                <div className="mt-8 flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto pb-4">
                    <p className="px-1 text-xs font-medium text-rend-tertiary">
                        Quick launch
                    </p>
                    {quickLaunch.map((game) => (
                        <QuickLaunchCard
                            key={game.id}
                            game={game}
                            title={displayTitle(prefs, game)}
                        />
                    ))}
                </div>
            ) : null}
        </div>
    )
}

function NavItem({
    icon,
    path,
    text,
    isActive,
}: LinkItem & { isActive: boolean }) {
    return (
        <div
            className={classNames(
                'flex h-12 w-full items-center rounded-md transition-colors duration-200',
                isActive ? 'bg-rend-secondary' : 'hover:bg-rend-secondary',
            )}
        >
            <Link
                to={path}
                className="group flex h-full w-full items-center gap-2 px-4"
            >
                <Icon
                    icon={icon}
                    size={20}
                    color="#ffffff"
                    className={classNames(
                        'transition-opacity duration-300',
                        isActive
                            ? 'opacity-100'
                            : 'opacity-60 group-hover:opacity-100',
                    )}
                />
                <span
                    className={classNames(
                        'text-sm font-medium text-rend-primary transition-opacity duration-300',
                        isActive
                            ? 'opacity-100'
                            : 'opacity-60 group-hover:opacity-100',
                    )}
                >
                    {text}
                </span>
            </Link>
        </div>
    )
}

function QuickLaunchCard({ game, title }: { game: Game; title: string }) {
    const [banner, setBanner] = useState(FALLBACK_BANNER)
    const [broken, setBroken] = useState(false)

    useEffect(() => {
        let cancelled = false
        setBroken(false)
        void getCachedBanner(game).then((src) => {
            if (!cancelled) setBanner(src)
        })
        return () => {
            cancelled = true
        }
    }, [game])

    return (
        <button
            type="button"
            className="group flex w-full items-center gap-3 rounded-lg bg-[#1a1a1a] p-2 text-left transition-colors hover:bg-[#2e2e2e]"
            onClick={() => {
                void playGame(game).catch(() => {})
            }}
        >
            <img
                className="size-14 shrink-0 rounded-lg bg-rend-secondary object-cover"
                src={broken ? FALLBACK_BANNER : banner}
                alt=""
                onError={() => setBroken(true)}
            />
            <span className="flex min-w-0 flex-1 flex-col justify-center">
                <span className="truncate text-sm font-semibold leading-4 text-rend-primary">
                    {title}
                </span>
                <span className="max-h-0 overflow-hidden text-xs leading-4 font-medium text-rend-tertiary opacity-0 transition-all duration-300 group-hover:mt-0.5 group-hover:max-h-4 group-hover:opacity-100 group-focus-visible:mt-0.5 group-focus-visible:max-h-4 group-focus-visible:opacity-100">
                    Click to launch
                </span>
            </span>
        </button>
    )
}
