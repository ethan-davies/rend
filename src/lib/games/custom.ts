import { invoke } from '@tauri-apps/api/core'
import { forgetPlay } from './play'
import { forgetGame } from './prefs'
import type { CustomGame } from './types'

const MAX_TITLE = 120
const MAX_COMMAND = 2000
const MAX_PATH = 4096
const MAX_GAMES = 500
const ID_RE =
    /^custom:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export interface CustomGameDraft {
    id?: string
    title: string
    targetPath: string
    command: string
    cwd: string
}

interface StoredCustomGame {
    id: string
    title: string
    targetPath: string
    command: string
    cwd: string
}

export function isDirectExecutable(path: string): boolean {
    return /\.exe$/i.test(path.trim())
}

export async function getCustomGames(): Promise<CustomGame[]> {
    return (await readRecords()).map(toGame)
}

export async function saveCustomGame(
    draft: CustomGameDraft,
): Promise<CustomGame> {
    const next = await validateDraft(draft)
    const games = await readRecords()
    const index = games.findIndex((game) => game.id === next.id)
    if (index === -1 && games.length >= MAX_GAMES) {
        throw new Error('The library already has too many added games.')
    }
    const updated =
        index === -1
            ? [...games, next]
            : games.map((game, i) => (i === index ? next : game))
    await writeRecords(updated)
    return toGame(next)
}

export async function removeCustomGame(id: string): Promise<void> {
    const games = await readRecords()
    await writeRecords(games.filter((game) => game.id !== id))
    forgetGame(id)
    forgetPlay(id)
}

async function validateDraft(
    draft: CustomGameDraft,
): Promise<StoredCustomGame> {
    const title = draft.title.trim()
    if (!title) throw new Error('Enter a name.')
    if (title.length > MAX_TITLE) throw new Error('That name is too long.')

    const targetPath = draft.targetPath.trim()
    if (!isUsablePath(targetPath)) throw new Error('Choose a file.')
    if ((await pathKind(targetPath)) !== 'file') {
        throw new Error('That file could not be found.')
    }

    const command = draft.command.trim()
    if (command.length > MAX_COMMAND) {
        throw new Error('That launch command is too long.')
    }
    if (/[\0\r\n]/.test(command)) {
        throw new Error('The launch command must be a single line.')
    }
    if (!command && !isDirectExecutable(targetPath)) {
        throw new Error('This file needs a launch command.')
    }

    const cwd = draft.cwd.trim()
    if (cwd) {
        if (!isUsablePath(cwd)) {
            throw new Error('The working directory could not be found.')
        }
        if ((await pathKind(cwd)) !== 'dir') {
            throw new Error('The working directory could not be found.')
        }
    }

    const id =
        draft.id && ID_RE.test(draft.id)
            ? draft.id
            : `custom:${crypto.randomUUID()}`
    return { id, title, targetPath, command, cwd }
}

function toGame(record: StoredCustomGame): CustomGame {
    return {
        id: record.id,
        title: record.title,
        launcher: 'custom',
        targetPath: record.targetPath,
        command: record.command,
        ...(record.cwd ? { cwd: record.cwd } : {}),
        installPath: parentDirectory(record.targetPath),
    }
}

function parentDirectory(path: string): string {
    const trimmed = path.trim().replace(/[\\/]+$/, '')
    const index = Math.max(trimmed.lastIndexOf('\\'), trimmed.lastIndexOf('/'))
    if (index < 0) return trimmed
    const parent = trimmed.slice(0, index)
    if (/^[A-Za-z]:$/.test(parent)) return `${parent}\\`
    if (!parent) return trimmed.slice(index, index + 1)
    return parent
}

function isUsablePath(path: string): boolean {
    if (!path || path.length > MAX_PATH) return false
    if ([...path].some((char) => char.charCodeAt(0) < 32)) return false
    if (path.split(/[\\/]/).some((segment) => segment === '..')) return false
    return (
        /^[A-Za-z]:[\\/]/.test(path) ||
        path.startsWith('\\\\') ||
        path.startsWith('/')
    )
}

async function pathKind(path: string): Promise<'file' | 'dir' | 'missing'> {
    const kind = await invoke<string>('path_kind', { path })
    if (kind === 'file' || kind === 'dir') return kind
    return 'missing'
}

async function readRecords(): Promise<StoredCustomGame[]> {
    let body = ''
    try {
        body = await invoke<string>('custom_games_read')
    } catch {
        throw new Error('Could not read your added games.')
    }
    if (!body.trim()) return []
    let parsed: unknown
    try {
        parsed = JSON.parse(body)
    } catch {
        throw new Error('Could not read your added games.')
    }
    return parseRecords(parsed)
}

async function writeRecords(games: StoredCustomGame[]): Promise<void> {
    try {
        await invoke('custom_games_write', {
            body: JSON.stringify({ games }),
        })
    } catch {
        throw new Error('Could not update your library.')
    }
}

function parseRecords(value: unknown): StoredCustomGame[] {
    if (!value || typeof value !== 'object') return []
    const list = (value as { games?: unknown }).games
    if (!Array.isArray(list)) return []
    const games: StoredCustomGame[] = []
    const seen = new Set<string>()
    for (const item of list) {
        const record = parseRecord(item)
        if (!record || seen.has(record.id)) continue
        seen.add(record.id)
        games.push(record)
        if (games.length >= MAX_GAMES) break
    }
    return games
}

function parseRecord(value: unknown): StoredCustomGame | null {
    if (!value || typeof value !== 'object') return null
    const record = value as Partial<StoredCustomGame>
    if (typeof record.id !== 'string' || !ID_RE.test(record.id)) return null
    if (typeof record.title !== 'string') return null
    const title = record.title.trim()
    if (!title || title.length > MAX_TITLE) return null
    if (
        typeof record.targetPath !== 'string' ||
        !isUsablePath(record.targetPath.trim())
    ) {
        return null
    }
    const command =
        typeof record.command === 'string' ? record.command.trim() : ''
    if (command.length > MAX_COMMAND || /[\0\r\n]/.test(command)) return null
    if (!command && !isDirectExecutable(record.targetPath)) return null
    const cwd = typeof record.cwd === 'string' ? record.cwd.trim() : ''
    if (cwd && !isUsablePath(cwd)) return null
    return {
        id: record.id,
        title,
        targetPath: record.targetPath.trim(),
        command,
        cwd,
    }
}
