import type { Game } from './types'
import { getSteamGames } from './steam'
import { getEpicGames } from './epic'
import { getRiotGames } from './riot'
import { getCustomGames } from './custom'

export * from './types'
export { getSteamGames } from './steam'
export { getEpicGames } from './epic'
export { getRiotGames } from './riot'
export {
    getCustomGames,
    isDirectExecutable,
    removeCustomGame,
    saveCustomGame,
    type CustomGameDraft,
} from './custom'
export { launchGame } from './launch'
export {
    formatLastPlayed,
    formatPlaytime,
    getPlaySnapshot,
    localDayKey,
    markLaunched,
    closeGame,
    forgetPlay,
    playGame,
    setTrackedGames,
    startPlayTracker,
    subscribePlay,
    type PlaySnapshot,
    type PlayStat,
} from './play'
export { openDir } from './os'
export {
    getGameArt,
    getSteamArt,
    getSteamGridDbArt,
    getEpicArt,
    getRiotArt,
} from './art'
export {
    getCachedBanner,
    getCachedArt,
    getSavedArt,
    saveArtOverride,
    FALLBACK_BANNER,
} from './cache'
export {
    createCollection,
    deleteCollection,
    displayTitle,
    forgetGame,
    getPrefsSnapshot,
    loadPrefs,
    MAX_QUICK_LAUNCH,
    renameCollection,
    setArtOverride,
    setCollectionOpen,
    setDisplayTitle,
    subscribePrefs,
    toggleCollectionGame,
    toggleFavourite,
    toggleQuickLaunch,
    type ArtSlot,
    type Collection,
    type LibraryPrefs,
} from './prefs'
export {
    clearApiKey,
    connect,
    detectAccount,
    disconnect,
    getAccounts,
    ensureSteam,
    getLibrary,
    install,
    openSteamPage,
    refreshInstallProgress,
    retryOwned,
    setApiKey,
    setHideNonGames,
} from './steam/api'
export {
    getInstallToast,
    onInstallProgress,
    onSteamRescan,
    subscribeInstallToast,
} from './steam/install'
export { getSteamSnapshot, subscribeSteam } from './steam/state'
export type { SteamSnapshot } from './steam/state'
export type {
    SteamAccount,
    SteamConnection,
    SteamError,
    SteamInstallState,
    SteamLibraryEntry,
} from './steam/types'

// Scan every launcher and return one sorted list. A failing scanner never breaks the rest.
export async function getGames(): Promise<Game[]> {
    const results = await Promise.allSettled([
        getSteamGames(),
        getEpicGames(),
        getRiotGames(),
        getCustomGames(),
    ])
    const games = results.flatMap((result): Game[] =>
        result.status === 'fulfilled' ? result.value : [],
    )
    const seen = new Set<string>()
    return games
        .filter((game) => {
            if (seen.has(game.id)) return false
            seen.add(game.id)
            return true
        })
        .sort((a, b) => a.title.localeCompare(b.title))
}
