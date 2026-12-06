import { invoke } from '@tauri-apps/api/core'
import { findSteamRoot, listSteamManifests } from '../steam'
import { openUrl } from '../util'
import { parseSteamIdInput, pickAccount, readSteamAccounts } from './accounts'
import {
    clearOwnedCache,
    loadOwnedCache,
    loadSteamConfig,
    OWNED_CACHE_VERSION,
    saveOwnedCache,
    saveSteamConfig,
    type OwnedCache,
} from './config'
import { installSteamGame, watchedInstalls } from './install'
import { mergeSteamLibrary, typesForHideFilter } from './library'
import { getSteamSnapshot, updateSteam } from './state'
import type {
    SteamAccount,
    SteamConfig,
    SteamConnection,
    SteamIdSource,
    SteamLibraryEntry,
} from './types'
import { fetchOwnedGames, resolveVanityUrl, SteamRequestError } from './webapi'

const TTL_MS = 60 * 60 * 1000
const THROTTLE_MS = 3 * 60 * 1000

const API_KEY_PAGE = 'https://steamcommunity.com/dev/apikey'
const PRIVACY_PAGE = 'https://steamcommunity.com/my/edit/settings'

let restoring: Promise<void> | null = null
let lastFetchAttempt = 0
let memoryOwned: OwnedCache | null = null

export async function ensureSteam(): Promise<void> {
    restoring ??= restore().catch((error: unknown) => {
        restoring = null
        throw error
    })
    return restoring
}

export async function getAccounts(): Promise<SteamAccount[]> {
    await ensureSteam()
    const accounts = await readSteamAccounts()
    updateSteam({ accounts, steamFound: !!(await findSteamRoot()) })
    return accounts
}

export async function detectAccount(): Promise<SteamConnection> {
    await ensureSteam()
    const [accounts, root] = await Promise.all([
        readSteamAccounts(),
        findSteamRoot(),
    ])
    updateSteam({ accounts, steamFound: !!root })
    if (!root) {
        const current = getSteamSnapshot()
        if (current.account && (await loadSteamConfig()).source === 'manual') {
            const connection: SteamConnection = {
                status: 'connected',
                account: current.account,
                hasApiKey: current.hasApiKey,
            }
            updateSteam({ connection })
            return connection
        }
        const connection: SteamConnection = {
            status: 'error',
            reason: 'no-steam',
        }
        updateSteam({ connection })
        return connection
    }
    const picked = pickAccount(accounts)
    if (!picked) {
        const connection: SteamConnection = { status: 'disconnected' }
        updateSteam({ connection, account: null })
        return connection
    }
    return persistAccount(picked, 'auto')
}

export async function connect(steamIdOrUrl: string): Promise<SteamConnection> {
    await ensureSteam()
    const parsed = parseSteamIdInput(steamIdOrUrl)
    if (!parsed) {
        throw new Error(
            'Enter a SteamID64 or a steamcommunity.com profile URL.',
        )
    }
    const accounts = await readSteamAccounts()
    updateSteam({ accounts })

    if (parsed.kind === 'vanity') {
        if (!getSteamSnapshot().hasApiKey) {
            const connection: SteamConnection = {
                status: 'error',
                reason: 'no-key',
            }
            updateSteam({ connection, pendingVanity: parsed.vanity })
            return connection
        }
        let steamId: string | null
        try {
            steamId = await resolveVanityUrl(parsed.vanity)
        } catch (error) {
            return failRequest(error)
        }
        if (!steamId) {
            throw new Error('No Steam account uses that profile name.')
        }
        const known = accounts.find((account) => account.steamId === steamId)
        updateSteam({ pendingVanity: null })
        return persistAccount(
            known ?? {
                steamId,
                accountName: parsed.vanity,
                personaName: parsed.vanity,
                mostRecent: false,
            },
            'manual',
        )
    }

    const known = accounts.find((account) => account.steamId === parsed.steamId)
    // A profile URL is a typed id. A bare id that Steam has logged in locally
    // is the detected account, so logout can replace it on the next launch.
    const source: SteamIdSource =
        known && !steamIdOrUrl.includes('/') ? 'auto' : 'manual'
    return persistAccount(
        known ?? {
            steamId: parsed.steamId,
            accountName: '',
            personaName: parsed.steamId,
            mostRecent: false,
        },
        source,
    )
}

export async function setApiKey(key: string): Promise<SteamConnection> {
    await ensureSteam()
    const trimmed = normalizeSteamApiKey(key)
    if (!trimmed) {
        throw new Error(
            'That is not a Steam Web API key. Copy the 32-character key from steamcommunity.com/dev/apikey.',
        )
    }
    try {
        await invoke('steam_set_key', { key: trimmed })
    } catch {
        throw new Error("Couldn't save the key in the system keychain.")
    }

    const pending = getSteamSnapshot().pendingVanity
    if (pending && !getSteamSnapshot().account) {
        try {
            const steamId = await resolveVanityUrl(pending)
            if (!steamId) {
                throw new Error('No Steam account uses that profile name.')
            }
            const accounts = getSteamSnapshot().accounts
            const known = accounts.find(
                (account) => account.steamId === steamId,
            )
            updateSteam({ pendingVanity: null })
            return persistAccount(
                known ?? {
                    steamId,
                    accountName: pending,
                    personaName: pending,
                    mostRecent: false,
                },
                'manual',
            )
        } catch (error) {
            if (error instanceof SteamRequestError) return failRequest(error)
            throw error
        }
    }

    if (!getSteamSnapshot().account) {
        const connection: SteamConnection = {
            status: 'error',
            reason: 'no-key',
        }
        updateSteam({ connection, hasApiKey: true })
        return connection
    }
    return refreshOwned(true)
}

export async function disconnect(clearKey: boolean): Promise<void> {
    await ensureSteam()
    const hideNonGames = getSteamSnapshot().hideNonGames
    await saveSteamConfig({
        steamId: null,
        source: null,
        accountName: '',
        personaName: '',
        hideNonGames,
    })
    await clearOwnedCache()
    memoryOwned = null
    lastFetchAttempt = 0
    if (clearKey) {
        try {
            await invoke('steam_clear_key')
        } catch {
            // Already gone.
        }
    }
    const hasApiKey = clearKey ? false : await readHasKey()
    updateSteam({
        connection: { status: 'disconnected' },
        account: null,
        hasApiKey,
        offline: false,
        pendingVanity: null,
    })
}

export async function clearApiKey(): Promise<void> {
    await ensureSteam()
    try {
        await invoke('steam_clear_key')
    } catch {
        // Already gone.
    }
    await clearOwnedCache()
    memoryOwned = null
    lastFetchAttempt = 0
    const account = getSteamSnapshot().account
    updateSteam({
        connection: account
            ? { status: 'connected', account, hasApiKey: false }
            : { status: 'disconnected' },
        hasApiKey: false,
        offline: false,
    })
}

export async function setHideNonGames(hideNonGames: boolean): Promise<void> {
    await ensureSteam()
    const config = await loadSteamConfig()
    await saveSteamConfig({ ...config, hideNonGames })
    updateSteam({ hideNonGames })
}

export async function getLibrary(opts?: {
    refresh?: boolean
}): Promise<SteamLibraryEntry[]> {
    await ensureSteam()
    await syncOwned(opts?.refresh ?? false)
    return buildLibrary()
}

export async function refreshInstallProgress(): Promise<SteamLibraryEntry[]> {
    await ensureSteam()
    return buildLibrary()
}

export async function install(appId: number): Promise<void> {
    await ensureSteam()
    await installSteamGame(appId)
}

export function openSteamPage(page: 'apikey' | 'privacy') {
    openUrl(page === 'apikey' ? API_KEY_PAGE : PRIVACY_PAGE)
}

async function restore(): Promise<void> {
    const [config, accounts, root, hasApiKey] = await Promise.all([
        loadSteamConfig(),
        readSteamAccounts(),
        findSteamRoot(),
        readHasKey(),
    ])
    const next = await reconcile(config, accounts)
    const account = accountFrom(next, accounts)
    const connection: SteamConnection = account
        ? { status: 'connected', account, hasApiKey }
        : root
          ? { status: 'disconnected' }
          : { status: 'error', reason: 'no-steam' }
    updateSteam({
        connection,
        account,
        accounts,
        hasApiKey,
        hideNonGames: next.hideNonGames,
        steamFound: !!root,
        offline: false,
        ready: true,
        pendingVanity: null,
    })
}

async function reconcile(
    config: SteamConfig,
    accounts: SteamAccount[],
): Promise<SteamConfig> {
    if (!config.steamId || config.source !== 'auto') return config
    const still = accounts.find((account) => account.steamId === config.steamId)
    if (still) {
        if (
            still.accountName === config.accountName &&
            still.personaName === config.personaName
        ) {
            return config
        }
        const next = {
            ...config,
            accountName: still.accountName,
            personaName: still.personaName,
        }
        await saveSteamConfig(next)
        return next
    }
    const picked = pickAccount(accounts)
    if (!picked) {
        const next: SteamConfig = {
            ...config,
            steamId: null,
            source: null,
            accountName: '',
            personaName: '',
        }
        await saveSteamConfig(next)
        return next
    }
    const next: SteamConfig = {
        ...config,
        steamId: picked.steamId,
        source: 'auto',
        accountName: picked.accountName,
        personaName: picked.personaName,
    }
    await saveSteamConfig(next)
    return next
}

async function persistAccount(
    account: SteamAccount,
    source: SteamIdSource,
): Promise<SteamConnection> {
    const config = await loadSteamConfig()
    await saveSteamConfig({
        ...config,
        steamId: account.steamId,
        source,
        accountName: account.accountName,
        personaName: account.personaName,
    })
    const hasApiKey = await readHasKey()
    const connection: SteamConnection = {
        status: 'connected',
        account,
        hasApiKey,
    }
    updateSteam({
        connection,
        account,
        hasApiKey,
        steamFound: !!(await findSteamRoot()),
    })
    if (hasApiKey) return refreshOwned(true)
    return connection
}

async function syncOwned(refresh: boolean): Promise<void> {
    const snap = getSteamSnapshot()
    if (!snap.account || !snap.hasApiKey) {
        updateSteam({ offline: false })
        return
    }
    const steamId = snap.account.steamId
    if (!memoryOwned || memoryOwned.steamId !== steamId) {
        const stored = await loadOwnedCache()
        memoryOwned = stored && stored.steamId === steamId ? stored : null
    }
    const now = Date.now()
    const fresh = !!memoryOwned && now - memoryOwned.fetchedAt < TTL_MS
    const throttled = now - lastFetchAttempt < THROTTLE_MS
    if (!refresh && fresh && throttled) {
        updateSteam({ offline: false })
        return
    }
    if (!refresh && throttled && memoryOwned) return

    lastFetchAttempt = now
    try {
        const games = await fetchOwnedGames(steamId)
        memoryOwned = {
            steamId,
            fetchedAt: Date.now(),
            games,
            version: OWNED_CACHE_VERSION,
        }
        await saveOwnedCache(memoryOwned)
        const account = getSteamSnapshot().account
        if (!account) return
        updateSteam({
            connection: { status: 'connected', account, hasApiKey: true },
            hasApiKey: true,
            offline: false,
        })
    } catch (error) {
        await applyOwnedFailure(error, steamId, false)
    }
}

async function refreshOwned(validate: boolean): Promise<SteamConnection> {
    const account = getSteamSnapshot().account
    if (!account) {
        const connection: SteamConnection = {
            status: 'error',
            reason: 'no-key',
        }
        updateSteam({ connection })
        return connection
    }
    if (!validate && !getSteamSnapshot().hasApiKey) {
        const connection: SteamConnection = {
            status: 'connected',
            account,
            hasApiKey: false,
        }
        updateSteam({ connection })
        return connection
    }
    lastFetchAttempt = Date.now()
    try {
        const games = await fetchOwnedGames(account.steamId)
        memoryOwned = {
            steamId: account.steamId,
            fetchedAt: Date.now(),
            games,
            version: OWNED_CACHE_VERSION,
        }
        await saveOwnedCache(memoryOwned)
        const connection: SteamConnection = {
            status: 'connected',
            account,
            hasApiKey: true,
        }
        updateSteam({ connection, hasApiKey: true, offline: false })
        return connection
    } catch (error) {
        return applyOwnedFailure(error, account.steamId, validate)
    }
}

async function applyOwnedFailure(
    error: unknown,
    steamId: string,
    validate = false,
): Promise<SteamConnection> {
    const account = getSteamSnapshot().account
    const reason = error instanceof SteamRequestError ? error.reason : 'network'
    if (reason === 'bad-key') {
        try {
            await invoke('steam_clear_key')
        } catch {
            // Already gone.
        }
        memoryOwned = null
        const connection: SteamConnection = {
            status: 'error',
            reason: 'bad-key',
        }
        updateSteam({ connection, hasApiKey: false, offline: false })
        return connection
    }
    if (reason === 'private-profile') {
        const connection: SteamConnection = {
            status: 'error',
            reason: 'private-profile',
        }
        updateSteam({ connection, hasApiKey: true, offline: false })
        return connection
    }
    if (reason === 'no-key') {
        const connection: SteamConnection = {
            status: 'error',
            reason: 'no-key',
        }
        updateSteam({ connection, hasApiKey: false, offline: false })
        return connection
    }
    if (memoryOwned && memoryOwned.steamId === steamId && !validate) {
        const connection: SteamConnection = account
            ? { status: 'connected', account, hasApiKey: true }
            : { status: 'error', reason: 'network' }
        updateSteam({
            connection,
            hasApiKey: true,
            offline: connection.status === 'connected',
        })
        return connection
    }
    if (memoryOwned && memoryOwned.steamId === steamId && account) {
        const connection: SteamConnection = {
            status: 'connected',
            account,
            hasApiKey: true,
        }
        updateSteam({ connection, hasApiKey: true, offline: true })
        return connection
    }
    const connection: SteamConnection = { status: 'error', reason: 'network' }
    updateSteam({ connection, hasApiKey: true, offline: false })
    return connection
}

function failRequest(error: unknown): Promise<SteamConnection> {
    const account = getSteamSnapshot().account
    return applyOwnedFailure(error, account?.steamId ?? '', true)
}

async function buildLibrary(): Promise<SteamLibraryEntry[]> {
    const snap = getSteamSnapshot()
    const owned =
        memoryOwned &&
        snap.account &&
        memoryOwned.steamId === snap.account.steamId
            ? memoryOwned.games
            : []
    const manifests = await listSteamManifests()
    const appIds = [
        ...new Set([
            ...manifests.map((manifest) => manifest.appId),
            ...owned.map((game) => game.appId),
        ]),
    ]
    const types = await typesForHideFilter(snap.hideNonGames, appIds)
    return mergeSteamLibrary({
        manifests,
        owned,
        hideNonGames: snap.hideNonGames,
        types,
        watches: watchedInstalls(),
    })
}

async function readHasKey(): Promise<boolean> {
    try {
        return await invoke<boolean>('steam_has_key')
    } catch {
        return false
    }
}

function normalizeSteamApiKey(raw: string): string | null {
    const withoutHidden = raw.replace(/[\u200B-\u200D\uFEFF]/g, '')
    const compact = withoutHidden.replace(/\s+/g, '')
    if (/^[0-9a-fA-F]{32}$/.test(compact)) return compact
    const tokens = [
        ...withoutHidden.matchAll(
            /(?:^|[^0-9a-fA-F])([0-9a-fA-F]{32})(?![0-9a-fA-F])/g,
        ),
    ].map((match) => match[1])
    const unique = [...new Set(tokens)]
    return unique.length === 1 ? unique[0] : null
}

function accountFrom(
    config: SteamConfig,
    accounts: SteamAccount[],
): SteamAccount | null {
    if (!config.steamId) return null
    const known = accounts.find((account) => account.steamId === config.steamId)
    if (known) return known
    return {
        steamId: config.steamId,
        accountName: config.accountName,
        personaName: config.personaName || config.steamId,
        mostRecent: false,
    }
}

export async function retryOwned(): Promise<SteamConnection> {
    await ensureSteam()
    const pending = getSteamSnapshot().pendingVanity
    if (
        pending &&
        !getSteamSnapshot().account &&
        getSteamSnapshot().hasApiKey
    ) {
        return setApiKeyRetryVanity(pending)
    }
    return refreshOwned(false)
}

async function setApiKeyRetryVanity(pending: string): Promise<SteamConnection> {
    try {
        const steamId = await resolveVanityUrl(pending)
        if (!steamId) {
            throw new Error('No Steam account uses that profile name.')
        }
        const known = getSteamSnapshot().accounts.find(
            (account) => account.steamId === steamId,
        )
        return persistAccount(
            known ?? {
                steamId,
                accountName: pending,
                personaName: pending,
                mostRecent: false,
            },
            'manual',
        )
    } catch (error) {
        if (error instanceof SteamRequestError) return failRequest(error)
        throw error
    }
}
