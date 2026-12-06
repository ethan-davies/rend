import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import {
    Bar,
    BarChart,
    CartesianGrid,
    Pie,
    PieChart,
    XAxis,
    YAxis,
} from 'recharts'
import {
    ChartContainer,
    ChartTooltip,
    ChartTooltipContent,
    type ChartConfig,
} from '../components/UI/Chart'
import {
    displayTitle,
    formatLastPlayed,
    formatPlaytime,
    getGames,
    getPlaySnapshot,
    loadPrefs,
    localDayKey,
    subscribePlay,
    type Game,
    type Launcher,
} from '../lib/games'

const LAUNCHER_LABEL: Record<Launcher, string> = {
    steam: 'Steam',
    epic: 'Epic Games',
    riot: 'Riot Games',
    custom: 'Custom',
}

const LAUNCHERS: Launcher[] = ['steam', 'epic', 'riot', 'custom']
const DAY_COUNT = 30

const LAUNCHER_SWATCH: Record<Launcher, string> = {
    steam: 'var(--color-chart-1)',
    epic: 'var(--color-chart-2)',
    riot: 'var(--color-chart-3)',
    custom: 'var(--color-chart-4)',
}

const playtimeConfig = {
    hours: {
        label: 'Playtime',
        color: 'var(--color-chart-1)',
    },
} satisfies ChartConfig

const mostPlayedConfig = {
    hours: {
        label: 'Playtime',
        color: 'var(--color-chart-1)',
    },
} satisfies ChartConfig

const launcherConfig = {
    hours: {
        label: 'Playtime',
    },
    steam: {
        label: 'Steam',
        color: 'var(--color-chart-1)',
    },
    epic: {
        label: 'Epic Games',
        color: 'var(--color-chart-2)',
    },
    riot: {
        label: 'Riot Games',
        color: 'var(--color-chart-3)',
    },
    custom: {
        label: 'Custom',
        color: 'var(--color-chart-4)',
    },
} satisfies ChartConfig

type PlayRow = {
    game: Game
    title: string
    seconds: number
    lastPlayed: number
}

export default function Statistics() {
    const [games, setGames] = useState<Game[]>([])
    const [loading, setLoading] = useState(true)
    const [now, setNow] = useState(() => Date.now())
    const play = useSyncExternalStore(subscribePlay, getPlaySnapshot)
    const prefs = loadPrefs()

    useEffect(() => {
        let cancelled = false
        getGames()
            .then((list) => {
                if (!cancelled) setGames(list)
            })
            .finally(() => {
                if (!cancelled) setLoading(false)
            })
        return () => {
            cancelled = true
        }
    }, [])

    useEffect(() => {
        const id = setInterval(() => setNow(Date.now()), 30_000)
        return () => clearInterval(id)
    }, [])

    const rows = useMemo<PlayRow[]>(
        () =>
            games.map((game) => ({
                game,
                title: displayTitle(prefs, game),
                seconds: play.stats[game.id]?.seconds ?? 0,
                lastPlayed: play.stats[game.id]?.lastPlayed ?? 0,
            })),
        [games, play.stats, prefs],
    )

    const mostPlayed = rows
        .filter((row) => row.seconds > 0)
        .sort((a, b) => b.seconds - a.seconds)
    const recent = rows
        .filter((row) => row.lastPlayed > 0)
        .sort((a, b) => b.lastPlayed - a.lastPlayed)
    const daily = useMemo(
        () => dailyPlaytime(play.stats, now),
        [play.stats, now],
    )
    const hasDailyPlay = daily.some((point) => point.seconds > 0)

    const mostPlayedChart = mostPlayed.slice(0, 8).map((row) => ({
        id: row.game.id,
        title: row.title,
        hours: row.seconds / 3600,
        seconds: row.seconds,
    }))
    const titleById = new Map(
        mostPlayedChart.map((entry) => [entry.id, entry.title]),
    )

    const byLauncher = LAUNCHERS.map((launcher) => {
        const matching = rows.filter((row) => row.game.launcher === launcher)
        return {
            launcher,
            count: matching.length,
            seconds: matching.reduce((sum, row) => sum + row.seconds, 0),
        }
    })
    const launcherChart = byLauncher
        .filter((entry) => entry.seconds > 0)
        .map((entry) => ({
            launcher: entry.launcher,
            hours: entry.seconds / 3600,
            seconds: entry.seconds,
            fill: `var(--color-${entry.launcher})`,
        }))

    return (
        <div className="px-6 py-6">
            <h1 className="text-xl font-medium text-rend-primary">
                Statistics
            </h1>

            {loading ? (
                <p
                    className="mt-6 text-sm text-rend-tertiary"
                    aria-live="polite"
                >
                    Looking through your launchers…
                </p>
            ) : (
                <>
                    <section className="mt-6 rounded-lg bg-rend-card p-5">
                        <h2 className="text-sm font-semibold text-rend-tertiary">
                            Playtime
                        </h2>
                        {hasDailyPlay ? (
                            <ChartContainer
                                config={playtimeConfig}
                                className="mt-2 aspect-auto h-56 w-full"
                            >
                                <BarChart
                                    accessibilityLayer
                                    data={daily}
                                    margin={{
                                        left: 0,
                                        right: 12,
                                        top: 8,
                                        bottom: 0,
                                    }}
                                >
                                    <CartesianGrid
                                        vertical={false}
                                        strokeDasharray="3 3"
                                    />
                                    <XAxis
                                        dataKey="day"
                                        tickLine={false}
                                        axisLine={false}
                                        minTickGap={28}
                                        tickFormatter={formatDayTick}
                                    />
                                    <YAxis
                                        tickLine={false}
                                        axisLine={false}
                                        width={40}
                                        tickCount={4}
                                        tickFormatter={formatAxisHours}
                                    />
                                    <ChartTooltip
                                        cursor={false}
                                        content={
                                            <ChartTooltipContent
                                                hideLabel
                                                formatter={(
                                                    _value,
                                                    _name,
                                                    item,
                                                ) => {
                                                    const row =
                                                        item.payload as {
                                                            day?: string
                                                            seconds?: number
                                                        }
                                                    return (
                                                        <PlaytimeTip
                                                            label={
                                                                row.day
                                                                    ? formatDayLabel(
                                                                          row.day,
                                                                      )
                                                                    : ''
                                                            }
                                                            seconds={
                                                                row.seconds ?? 0
                                                            }
                                                        />
                                                    )
                                                }}
                                            />
                                        }
                                    />
                                    <Bar
                                        dataKey="hours"
                                        fill="var(--color-hours)"
                                        radius={[4, 4, 0, 0]}
                                        maxBarSize={18}
                                    />
                                </BarChart>
                            </ChartContainer>
                        ) : (
                            <p className="mt-4 text-sm text-rend-tertiary">
                                Play a game to start collecting time.
                            </p>
                        )}
                    </section>

                    <div className="mt-4 grid items-start gap-4 lg:grid-cols-5">
                        <section className="min-w-0 rounded-lg bg-rend-card p-5 lg:col-span-3">
                            <h2 className="text-sm font-semibold text-rend-tertiary">
                                Most played
                            </h2>
                            {mostPlayedChart.length === 0 ? (
                                <p className="mt-4 text-sm text-rend-tertiary">
                                    Play a game to start collecting time.
                                </p>
                            ) : (
                                <ChartContainer
                                    config={mostPlayedConfig}
                                    className="mt-2 aspect-auto w-full"
                                    style={{
                                        height: Math.max(
                                            200,
                                            mostPlayedChart.length * 48 + 28,
                                        ),
                                    }}
                                >
                                    <BarChart
                                        accessibilityLayer
                                        data={mostPlayedChart}
                                        layout="vertical"
                                        margin={{
                                            left: 0,
                                            right: 12,
                                            top: 8,
                                            bottom: 0,
                                        }}
                                    >
                                        <CartesianGrid
                                            horizontal={false}
                                            strokeDasharray="3 3"
                                        />
                                        <XAxis
                                            type="number"
                                            dataKey="hours"
                                            tickLine={false}
                                            axisLine={false}
                                            tickCount={4}
                                            tickFormatter={formatAxisHours}
                                        />
                                        <YAxis
                                            type="category"
                                            dataKey="id"
                                            tickLine={false}
                                            axisLine={false}
                                            tickMargin={8}
                                            width={132}
                                            tickFormatter={(id: string) =>
                                                shorten(titleById.get(id) ?? id)
                                            }
                                        />
                                        <ChartTooltip
                                            cursor={false}
                                            content={
                                                <ChartTooltipContent
                                                    hideLabel
                                                    formatter={(
                                                        _value,
                                                        _name,
                                                        item,
                                                    ) => {
                                                        const row =
                                                            item.payload as {
                                                                title?: string
                                                                seconds?: number
                                                            }
                                                        return (
                                                            <PlaytimeTip
                                                                label={
                                                                    row.title ??
                                                                    ''
                                                                }
                                                                seconds={
                                                                    row.seconds ??
                                                                    0
                                                                }
                                                            />
                                                        )
                                                    }}
                                                />
                                            }
                                        />
                                        <Bar
                                            dataKey="hours"
                                            fill="var(--color-hours)"
                                            radius={[0, 4, 4, 0]}
                                            maxBarSize={18}
                                        />
                                    </BarChart>
                                </ChartContainer>
                            )}
                        </section>

                        <section className="min-w-0 rounded-lg bg-rend-card p-5 lg:col-span-2">
                            <h2 className="text-sm font-semibold text-rend-tertiary">
                                Recently played
                            </h2>
                            {recent.length === 0 ? (
                                <p className="mt-4 text-sm text-rend-tertiary">
                                    Nothing played yet.
                                </p>
                            ) : (
                                <div className="mt-2">
                                    {recent.slice(0, 6).map((row) => (
                                        <div
                                            key={row.game.id}
                                            className="flex items-center justify-between gap-4 border-b border-white/10 py-3 last:border-b-0"
                                        >
                                            <div className="min-w-0">
                                                <p className="truncate font-medium text-rend-primary">
                                                    {row.title}
                                                </p>
                                                <p className="text-xs text-rend-tertiary">
                                                    {
                                                        LAUNCHER_LABEL[
                                                            row.game.launcher
                                                        ]
                                                    }
                                                </p>
                                            </div>
                                            <span className="shrink-0 text-sm text-rend-tertiary">
                                                {formatLastPlayed(
                                                    row.lastPlayed,
                                                    play.runningIds.includes(
                                                        row.game.id,
                                                    ),
                                                    now,
                                                )}
                                            </span>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </section>
                    </div>

                    <section className="mt-4 rounded-lg bg-rend-card p-5">
                        <h2 className="text-sm font-semibold text-rend-tertiary">
                            Launchers
                        </h2>
                        <div className="mt-4 flex flex-col gap-4 lg:flex-row lg:items-center lg:gap-8">
                            {launcherChart.length === 0 ? (
                                <p className="text-sm text-rend-tertiary">
                                    No playtime yet.
                                </p>
                            ) : (
                                <div className="mx-auto w-full max-w-64 shrink-0">
                                    <ChartContainer
                                        config={launcherConfig}
                                        className="mx-auto aspect-square h-56"
                                    >
                                        <PieChart>
                                            <ChartTooltip
                                                cursor={false}
                                                content={
                                                    <ChartTooltipContent
                                                        hideLabel
                                                        nameKey="launcher"
                                                        formatter={(
                                                            _value,
                                                            _name,
                                                            item,
                                                        ) => {
                                                            const row =
                                                                item.payload as {
                                                                    launcher?: Launcher
                                                                    seconds?: number
                                                                }
                                                            const launcher =
                                                                row.launcher
                                                            return (
                                                                <PlaytimeTip
                                                                    label={
                                                                        launcher
                                                                            ? LAUNCHER_LABEL[
                                                                                  launcher
                                                                              ]
                                                                            : ''
                                                                    }
                                                                    seconds={
                                                                        row.seconds ??
                                                                        0
                                                                    }
                                                                />
                                                            )
                                                        }}
                                                    />
                                                }
                                            />
                                            <Pie
                                                data={launcherChart}
                                                dataKey="hours"
                                                nameKey="launcher"
                                                innerRadius={58}
                                                outerRadius={84}
                                                stroke="#242424"
                                                strokeWidth={3}
                                                paddingAngle={
                                                    launcherChart.length > 1
                                                        ? 2
                                                        : 0
                                                }
                                            />
                                        </PieChart>
                                    </ChartContainer>
                                </div>
                            )}
                            <ul className="w-full min-w-0 flex-1">
                                {byLauncher.map((entry) => (
                                    <li
                                        key={entry.launcher}
                                        className="flex items-center justify-between gap-4 border-b border-white/10 py-3 last:border-b-0"
                                    >
                                        <div className="flex min-w-0 items-center gap-3">
                                            <span
                                                className="size-2.5 shrink-0 rounded-[2px]"
                                                style={{
                                                    backgroundColor:
                                                        LAUNCHER_SWATCH[
                                                            entry.launcher
                                                        ],
                                                }}
                                            />
                                            <div className="min-w-0">
                                                <p className="truncate font-medium text-rend-primary">
                                                    {
                                                        LAUNCHER_LABEL[
                                                            entry.launcher
                                                        ]
                                                    }
                                                </p>
                                                <p className="text-xs text-rend-tertiary">
                                                    {entry.count}{' '}
                                                    {entry.count === 1
                                                        ? 'game'
                                                        : 'games'}
                                                </p>
                                            </div>
                                        </div>
                                        <span className="shrink-0 text-sm text-rend-tertiary">
                                            {formatPlaytime(entry.seconds)}
                                        </span>
                                    </li>
                                ))}
                            </ul>
                        </div>
                    </section>
                </>
            )}
        </div>
    )
}

function PlaytimeTip({ label, seconds }: { label: string; seconds: number }) {
    return (
        <div className="flex w-full items-center justify-between gap-4">
            <span className="text-rend-tertiary">{label}</span>
            <span className="font-medium text-rend-primary">
                {formatPlaytime(seconds)}
            </span>
        </div>
    )
}

function shorten(title: string, max = 18): string {
    if (title.length <= max) return title
    return `${title.slice(0, max - 1)}…`
}

function dailyPlaytime(
    stats: Record<string, { days?: Record<string, number> }>,
    now: number,
) {
    const totals = new Map<string, number>()
    for (const stat of Object.values(stats)) {
        if (!stat.days) continue
        for (const [day, seconds] of Object.entries(stat.days)) {
            totals.set(day, (totals.get(day) ?? 0) + seconds)
        }
    }

    const start = new Date(now)
    start.setHours(0, 0, 0, 0)
    start.setDate(start.getDate() - (DAY_COUNT - 1))
    const points: { day: string; seconds: number; hours: number }[] = []
    for (let i = 0; i < DAY_COUNT; i += 1) {
        const day = localDayKey(start.getTime())
        const seconds = totals.get(day) ?? 0
        points.push({ day, seconds, hours: seconds / 3600 })
        start.setDate(start.getDate() + 1)
    }
    return points
}

function dayDate(day: string): Date {
    const [year, month, date] = day.split('-').map(Number)
    return new Date(year, (month ?? 1) - 1, date ?? 1)
}

function formatDayTick(day: string): string {
    return dayDate(day).toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
    })
}

function formatDayLabel(day: string): string {
    return dayDate(day).toLocaleDateString(undefined, {
        month: 'long',
        day: 'numeric',
    })
}

function formatAxisHours(hours: number): string {
    if (!Number.isFinite(hours) || hours <= 0) return '0'
    if (hours < 1) return `${Math.max(1, Math.round(hours * 60))}m`
    const rounded = Math.round(hours * 10) / 10
    return Number.isInteger(rounded) ? `${rounded}h` : `${rounded}h`
}
