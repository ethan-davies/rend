import { invoke } from '@tauri-apps/api/core'
import { findSteamManifest, findSteamRoot, manifestToGame } from '../steam'
import { isWindows, openUrl } from '../util'
import { getSteamSnapshot } from './state'
import type { SteamInstallState } from './types'

const POLL_MS = 2_000
const TIMEOUT_MS = 2 * 60 * 1000
const STEAM_ID_BASE = 76561197960265728n

interface Watch {
    startedAt: number
    timer: ReturnType<typeof setInterval>
    progress: number
}

const watches = new Map<number, Watch>()
const listeners = new Set<(appId: number, state: SteamInstallState) => void>()
const rescanListeners = new Set<() => void>()

interface Toast {
    message: string
}

let toast: Toast | null = null
let toastTimer: ReturnType<typeof setTimeout> | null = null
const toastListeners = new Set<() => void>()

export function watchedInstalls(): ReadonlyMap<number, SteamInstallState> {
    const states = new Map<number, SteamInstallState>()
    for (const [appId, watch] of watches) {
        states.set(appId, { state: 'installing', progress: watch.progress })
    }
    return states
}

export function onInstallProgress(
    listener: (appId: number, state: SteamInstallState) => void,
): () => void {
    listeners.add(listener)
    return () => {
        listeners.delete(listener)
    }
}

export function onSteamRescan(listener: () => void): () => void {
    rescanListeners.add(listener)
    return () => {
        rescanListeners.delete(listener)
    }
}

export function getInstallToast(): Toast | null {
    return toast
}

export function subscribeInstallToast(listener: () => void): () => void {
    toastListeners.add(listener)
    return () => {
        toastListeners.delete(listener)
    }
}

export async function installSteamGame(appId: number): Promise<void> {
    if (!Number.isInteger(appId) || appId <= 0 || appId > 0xffffffff) {
        throw new Error('Invalid game.')
    }
    const root = await findSteamRoot()
    if (!root) throw new Error('Steam was not found on this computer.')

    const selected = getSteamSnapshot().account?.steamId
    if (selected && isWindows) {
        const mismatch = await accountMismatch(selected)
        if (mismatch) {
            const proceed = window.confirm(
                'Steam is signed in to a different account. The install will use that account. Continue?',
            )
            if (!proceed) return
        }
    }

    openUrl(`steam://install/${appId}`)
    startWatch(appId)
}

async function accountMismatch(selected: string): Promise<boolean> {
    try {
        const active = await invoke<number | null>('steam_active_user')
        if (typeof active !== 'number' || active <= 0) return false
        const signedIn = (STEAM_ID_BASE + BigInt(active)).toString()
        return signedIn !== selected
    } catch {
        return false
    }
}

function startWatch(appId: number) {
    const existing = watches.get(appId)
    if (existing) clearInterval(existing.timer)
    const startedAt = Date.now()
    const timer = setInterval(() => {
        void pollWatch(appId, startedAt)
    }, POLL_MS)
    watches.set(appId, { startedAt, timer, progress: 0 })
    emit(appId, { state: 'installing', progress: 0 })
    void pollWatch(appId, startedAt)
}

async function pollWatch(appId: number, startedAt: number) {
    const watch = watches.get(appId)
    if (!watch || watch.startedAt !== startedAt) return

    const manifest = await findSteamManifest(appId)
    if (!watchStillCurrent(appId, startedAt)) return

    if (manifest?.fullyInstalled) {
        stopWatch(appId)
        const game = manifestToGame(manifest)
        emit(appId, { state: 'installed', game })
        showToast(`${game.title} installed`)
        for (const listener of rescanListeners) listener()
        return
    }

    if (manifest) {
        const progress = manifest.bytesToDownload
            ? Math.min(
                  1,
                  Math.max(
                      0,
                      manifest.bytesDownloaded / manifest.bytesToDownload,
                  ),
              )
            : 0
        watch.progress = progress
        emit(appId, { state: 'installing', progress })
        return
    }

    if (Date.now() - startedAt >= TIMEOUT_MS) {
        stopWatch(appId)
        emit(appId, { state: 'not-installed' })
    }
}

function watchStillCurrent(appId: number, startedAt: number): boolean {
    return watches.get(appId)?.startedAt === startedAt
}

function stopWatch(appId: number) {
    const watch = watches.get(appId)
    if (!watch) return
    clearInterval(watch.timer)
    watches.delete(appId)
}

function emit(appId: number, state: SteamInstallState) {
    for (const listener of listeners) listener(appId, state)
}

function showToast(message: string) {
    toast = { message }
    if (toastTimer) clearTimeout(toastTimer)
    toastTimer = setTimeout(() => {
        toast = null
        toastTimer = null
        for (const listener of toastListeners) listener()
    }, 4_000)
    for (const listener of toastListeners) listener()
}
