import { promises as fs } from '../fs'
import path from '../path'
import { findSteamRoot } from '../steam'
import { parseVdf } from '../vdf'
import { isSteamId64 } from './config'
import type { SteamAccount } from './types'

const VANITY = /^[A-Za-z0-9_-]{2,64}$/

export type ParsedSteamId =
    | { kind: 'id'; steamId: string }
    | { kind: 'vanity'; vanity: string }

export function parseSteamIdInput(input: string): ParsedSteamId | null {
    const trimmed = input.trim()
    if (!trimmed) return null
    if (isSteamId64(trimmed)) return { kind: 'id', steamId: trimmed }

    let url: URL
    try {
        url = new URL(trimmed.includes('://') ? trimmed : `https://${trimmed}`)
    } catch {
        return null
    }
    const host = url.hostname.toLowerCase()
    if (host !== 'steamcommunity.com' && host !== 'www.steamcommunity.com') {
        return null
    }
    const parts = url.pathname.split('/').filter(Boolean)
    if (parts[0] === 'profiles' && parts[1] && isSteamId64(parts[1])) {
        return { kind: 'id', steamId: parts[1] }
    }
    if (parts[0] === 'id' && parts[1] && VANITY.test(parts[1])) {
        return { kind: 'vanity', vanity: parts[1] }
    }
    return null
}

export function pickAccount(accounts: SteamAccount[]): SteamAccount | null {
    if (accounts.length === 0) return null
    return accounts.find((account) => account.mostRecent) ?? accounts[0]
}

export async function readSteamAccounts(): Promise<SteamAccount[]> {
    const root = await findSteamRoot()
    if (!root) return []
    let raw: string
    try {
        raw = await fs.readFile(
            path.join(root, 'config', 'loginusers.vdf'),
            'utf8',
        )
    } catch {
        return []
    }
    if (raw.charCodeAt(0) === 0xfeff) raw = raw.slice(1)

    const users = parseVdf(raw).users
    if (!users || typeof users !== 'object') return []

    const accounts: SteamAccount[] = []
    for (const [steamId, value] of Object.entries(users)) {
        if (!isSteamId64(steamId) || !value || typeof value !== 'object')
            continue
        const accountName =
            typeof value.AccountName === 'string' ? value.AccountName : ''
        const personaName =
            typeof value.PersonaName === 'string' && value.PersonaName.trim()
                ? value.PersonaName
                : accountName || steamId
        accounts.push({
            steamId,
            accountName,
            personaName,
            mostRecent: value.MostRecent === '1',
        })
    }
    accounts.sort((a, b) => a.personaName.localeCompare(b.personaName))
    return accounts
}
