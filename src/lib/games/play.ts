import { invoke } from '@tauri-apps/api/core'
import { launchGame } from './launch'
import type { Game } from './types'

export interface PlayStat {
    lastPlayed: number
    seconds: number
    // Seconds credited on each local calendar day, keyed `YYYY-MM-DD`.
    days?: Record<string, number>
}

export interface PlaySnapshot {
    stats: Record<string, PlayStat>
    runningIds: readonly string[]
    launchingId: string | null
}

export type TrackedGame = {
    id: string
    installPath?: string
}

const KEY = 'rend.play:v1'
const LAUNCH_KEY = 'rend.custom-sessions:v1'
const POLL_MS = 5_000
const CAP_MS = 20_000
const MAX_SECONDS = 60 * 60 * 24 * 365 * 50
const MAX_ID = 200
const DAY_KEY = /^(\d{4})-(\d{2})-(\d{2})$/

// Local calendar day, so an evening session is not pushed onto the next UTC date.
export function localDayKey(now: number): string {
    const date = new Date(now)
    const month = String(date.getMonth() + 1).padStart(2, '0')
    const day = String(date.getDate()).padStart(2, '0')
    return `${date.getFullYear()}-${month}-${day}`
}

function isDayKey(key: string): boolean {
    const match = DAY_KEY.exec(key)
    if (!match) return false
    const year = Number(match[1])
    const month = Number(match[2])
    const day = Number(match[3])
    if (month < 1 || month > 12 || day < 1 || day > 31) return false
    const date = new Date(year, month - 1, day)
    return (
        date.getFullYear() === year &&
        date.getMonth() === month - 1 &&
        date.getDate() === day
    )
}

function loadDays(value: unknown): Record<string, number> | undefined {
    if (!value || typeof value !== 'object') return undefined
    const days: Record<string, number> = {}
    for (const [key, seconds] of Object.entries(value)) {
        if (!isDayKey(key)) continue
        if (typeof seconds !== 'number' || !Number.isFinite(seconds)) continue
        if (seconds <= 0 || seconds > MAX_SECONDS) continue
        days[key] = Math.floor(seconds)
    }
    return Object.keys(days).length > 0 ? days : undefined
}

function withDay(
    days: Record<string, number> | undefined,
    now: number,
    added: number,
): Record<string, number> {
    const key = localDayKey(now)
    return { ...days, [key]: (days?.[key] ?? 0) + added }
}

const listeners = new Set<() => void>()
const sessions = new Map<string, { lastCreditAt: number }>()

type LaunchSession = {
    gameId: string
    pid: number
    exe: string
}

let snapshot: PlaySnapshot = {
    stats: loadStats(),
    runningIds: [],
    launchingId: null,
}
let launchingUntil = 0
let tracked: TrackedGame[] = []
let timer: ReturnType<typeof setInterval> | null = null
let polling = false
let repoll = false

function loadStats(): Record<string, PlayStat> {
    try {
        const raw = localStorage.getItem(KEY)
        if (!raw) return {}
        const parsed: unknown = JSON.parse(raw)
        if (!parsed || typeof parsed !== 'object') return {}
        const games = (parsed as { games?: unknown }).games
        if (!games || typeof games !== 'object') return {}

        const stats: Record<string, PlayStat> = {}
        for (const [id, value] of Object.entries(games)) {
            if (!id || id.length > MAX_ID) continue
            if (!value || typeof value !== 'object') continue
            const record = value as {
                lastPlayed?: unknown
                seconds?: unknown
                days?: unknown
            }
            const { lastPlayed, seconds } = record
            if (
                typeof lastPlayed !== 'number' ||
                !Number.isFinite(lastPlayed)
            ) {
                continue
            }
            if (typeof seconds !== 'number' || !Number.isFinite(seconds))
                continue
            if (lastPlayed < 0 || seconds < 0 || seconds > MAX_SECONDS) continue
            const days = loadDays(record.days)
            stats[id] = {
                lastPlayed: Math.floor(lastPlayed),
                seconds: Math.floor(seconds),
                ...(days ? { days } : {}),
            }
        }
        return stats
    } catch {
        return {}
    }
}

function emit(next: PlaySnapshot, persist: boolean) {
    snapshot = next
    if (persist) {
        try {
            localStorage.setItem(KEY, JSON.stringify({ games: next.stats }))
        } catch {
            // Private mode or a full disk should not break the library.
        }
    }
    for (const listener of listeners) listener()
}

function sameIds(current: readonly string[], next: readonly string[]): boolean {
    if (current.length !== next.length) return false
    for (let i = 0; i < current.length; i += 1) {
        if (current[i] !== next[i]) return false
    }
    return true
}

export function getPlaySnapshot(): PlaySnapshot {
    return snapshot
}

export function subscribePlay(listener: () => void): () => void {
    listeners.add(listener)
    return () => {
        listeners.delete(listener)
    }
}

export function setTrackedGames(games: readonly TrackedGame[]) {
    tracked = games.map((game) => ({
        id: game.id,
        installPath: game.installPath,
    }))
    if (timer !== null) void poll()
}

// Record a Rend launch immediately, before the game process appears.
export function markLaunched(id: string) {
    if (!id || id.length > MAX_ID) return
    const current = snapshot.stats[id]
    emit(
        {
            stats: {
                ...snapshot.stats,
                [id]: {
                    lastPlayed: Date.now(),
                    seconds: current?.seconds ?? 0,
                    ...(current?.days ? { days: current.days } : {}),
                },
            },
            runningIds: snapshot.runningIds,
            launchingId: snapshot.launchingId,
        },
        true,
    )
}

const LAUNCHING_MS = 90_000

export async function playGame(game: Game): Promise<void> {
    launchingUntil = Date.now() + LAUNCHING_MS
    emit({ ...snapshot, launchingId: game.id }, false)
    try {
        const launched = await launchGame(game)
        if (launched) rememberLaunch(game.id, launched.pid, launched.exe)
        markLaunched(game.id)
    } catch (error) {
        if (snapshot.launchingId === game.id) {
            emit({ ...snapshot, launchingId: null }, false)
        }
        throw error
    }
}

const closedUntil = new Map<string, number>()

export function forgetPlay(id: string) {
    if (!id || id.length > MAX_ID) return
    sessions.delete(id)
    closedUntil.delete(id)
    dropLaunch(id)
    if (!snapshot.stats[id] && !snapshot.runningIds.includes(id)) return
    const stats = { ...snapshot.stats }
    delete stats[id]
    emit(
        {
            stats,
            runningIds: snapshot.runningIds.filter((item) => item !== id),
            launchingId:
                snapshot.launchingId === id ? null : snapshot.launchingId,
        },
        true,
    )
}

export async function closeGame(game: Game): Promise<void> {
    const root = game.installPath?.trim()
    const launch = findLaunch(game.id)
    if (!root && !launch) throw new Error('Game is not installed')
    let closedPid = false
    if (launch) {
        await invoke('close_pid', { pid: launch.pid, exe: launch.exe })
        dropLaunch(game.id)
        closedPid = true
    }
    if (root) {
        try {
            await invoke('close_install', { root })
        } catch (error) {
            // A drive-root folder is too broad to close. The spawned process
            // was already stopped above.
            if (!(closedPid && errorText(error) === 'invalid install'))
                throw error
        }
    }
    closedUntil.set(game.id, Date.now() + 4_000)
    sessions.delete(game.id)
    emit(
        {
            stats: snapshot.stats,
            runningIds: snapshot.runningIds.filter((id) => id !== game.id),
            launchingId: snapshot.launchingId,
        },
        false,
    )
    void poll()
}

export function formatLastPlayed(
    lastPlayed: number,
    running: boolean,
    now = Date.now(),
): string {
    if (running) return 'Now'
    const minutes = Math.floor(Math.max(0, now - lastPlayed) / 60_000)
    if (minutes < 1) return 'Just now'
    if (minutes < 60) {
        return minutes === 1 ? '1 minute ago' : `${minutes} minutes ago`
    }
    const hours = Math.floor(minutes / 60)
    if (hours < 24) {
        return hours === 1 ? '1 hour ago' : `${hours} hours ago`
    }
    const days = Math.floor(hours / 24)
    return days === 1 ? '1 day ago' : `${days} days ago`
}

export function formatPlaytime(seconds: number): string {
    const minutes = Math.floor(Math.max(0, seconds) / 60)
    if (minutes < 60) {
        return minutes === 1 ? '1 minute' : `${minutes} minutes`
    }
    const hours = Math.floor(minutes / 60)
    return hours === 1 ? '1 hour' : `${hours} hours`
}

export function startPlayTracker(): () => void {
    if (timer !== null) return () => {}
    const run = () => {
        void poll()
    }
    timer = setInterval(run, POLL_MS)
    run()
    return () => {
        if (timer !== null) clearInterval(timer)
        timer = null
    }
}

async function poll() {
    if (polling) {
        repoll = true
        return
    }
    polling = true
    try {
        do {
            repoll = false
            await pollOnce()
        } while (repoll)
    } finally {
        polling = false
    }
}

async function pollOnce() {
    const idsByRoot = new Map<string, string[]>()
    const roots: string[] = []
    for (const game of tracked) {
        const root = game.installPath?.trim()
        if (!root) continue
        const ids = idsByRoot.get(root)
        if (ids) {
            ids.push(game.id)
        } else {
            idsByRoot.set(root, [game.id])
            roots.push(root)
        }
    }

    let runningRoots: string[] = []
    if (roots.length > 0) {
        try {
            runningRoots = await invoke<string[]>('running_installs', { roots })
        } catch {
            runningRoots = []
        }
    }

    const now = Date.now()
    const running = new Set<string>()
    await collectLaunches(running, now)
    if (Array.isArray(runningRoots)) {
        for (const root of runningRoots) {
            if (typeof root !== 'string') continue
            const ids = idsByRoot.get(root)
            if (!ids) continue
            for (const id of ids) {
                if ((closedUntil.get(id) ?? 0) > now) continue
                running.add(id)
            }
        }
    }

    const runningIds = [...running].sort()
    let launchingId = snapshot.launchingId
    if (launchingId && (running.has(launchingId) || now > launchingUntil)) {
        launchingId = null
    }
    let stats = snapshot.stats
    let changed = false

    const write = (id: string, stat: PlayStat) => {
        if (!changed) {
            stats = { ...snapshot.stats }
            changed = true
        }
        stats[id] = stat
    }

    for (const id of runningIds) {
        const session = sessions.get(id)
        const current = (changed ? stats : snapshot.stats)[id]
        if (!session) {
            sessions.set(id, { lastCreditAt: now })
            write(id, {
                lastPlayed: now,
                seconds: current?.seconds ?? 0,
                ...(current?.days ? { days: current.days } : {}),
            })
            continue
        }

        const delta = Math.min(Math.max(0, now - session.lastCreditAt), CAP_MS)
        session.lastCreditAt = now
        const added = Math.round(delta / 1000)
        if (added <= 0) continue
        write(id, {
            lastPlayed: current?.lastPlayed ?? now,
            seconds: (current?.seconds ?? 0) + added,
            days: withDay(current?.days, now, added),
        })
    }

    for (const id of [...sessions.keys()]) {
        if (!running.has(id)) sessions.delete(id)
    }

    const runningChanged = !sameIds(snapshot.runningIds, runningIds)
    const launchingChanged = snapshot.launchingId !== launchingId
    if (!changed && !runningChanged && !launchingChanged) return

    emit(
        {
            stats,
            runningIds: runningChanged ? runningIds : snapshot.runningIds,
            launchingId,
        },
        changed,
    )
}

const MAX_LAUNCHES = 32

function loadLaunches(): LaunchSession[] {
    try {
        const raw = localStorage.getItem(LAUNCH_KEY)
        if (!raw) return []
        const parsed: unknown = JSON.parse(raw)
        if (!Array.isArray(parsed)) return []
        const launches: LaunchSession[] = []
        const seen = new Set<string>()
        for (const item of parsed) {
            if (!item || typeof item !== 'object') continue
            const record = item as Partial<LaunchSession>
            if (
                typeof record.gameId !== 'string' ||
                !record.gameId ||
                record.gameId.length > MAX_ID ||
                seen.has(record.gameId)
            ) {
                continue
            }
            if (
                typeof record.pid !== 'number' ||
                !Number.isInteger(record.pid) ||
                record.pid <= 0
            ) {
                continue
            }
            if (typeof record.exe !== 'string' || !record.exe) continue
            seen.add(record.gameId)
            launches.push({
                gameId: record.gameId,
                pid: record.pid,
                exe: record.exe,
            })
            if (launches.length >= MAX_LAUNCHES) break
        }
        return launches
    } catch {
        return []
    }
}

function saveLaunches(launches: LaunchSession[]) {
    try {
        localStorage.setItem(LAUNCH_KEY, JSON.stringify(launches))
    } catch {
        // A full disk should not stop playtime tracking.
    }
}

function rememberLaunch(gameId: string, pid: number, exe: string) {
    const launches = loadLaunches().filter((item) => item.gameId !== gameId)
    launches.push({ gameId, pid, exe })
    saveLaunches(launches.slice(-MAX_LAUNCHES))
}

function findLaunch(gameId: string): LaunchSession | undefined {
    return loadLaunches().find((item) => item.gameId === gameId)
}

function dropLaunch(gameId: string) {
    const launches = loadLaunches()
    if (!launches.some((item) => item.gameId === gameId)) return
    saveLaunches(launches.filter((item) => item.gameId !== gameId))
}

// Folder watches miss an emulator, which lives outside the ROM folder.
// The pid is only treated as this game while its executable still matches.
async function collectLaunches(running: Set<string>, now: number) {
    const launches = loadLaunches()
    if (launches.length === 0) return
    let alive: number[]
    try {
        alive = await invoke<number[]>('running_pids', {
            watched: launches.map((item) => ({ pid: item.pid, exe: item.exe })),
        })
    } catch {
        return
    }
    if (!Array.isArray(alive)) return
    const aliveIds = new Set(
        alive.filter((pid) => typeof pid === 'number' && Number.isInteger(pid)),
    )
    const next = launches.filter((item) => aliveIds.has(item.pid))
    if (next.length !== launches.length) saveLaunches(next)
    for (const item of next) {
        if ((closedUntil.get(item.gameId) ?? 0) > now) continue
        running.add(item.gameId)
    }
}

function errorText(error: unknown): string {
    if (typeof error === 'string') return error
    if (error instanceof Error) return error.message
    return ''
}
