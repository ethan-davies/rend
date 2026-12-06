import { invoke } from '@tauri-apps/api/core'
import { spawn } from './child_process'
import type { Game } from './types'
import { openUrl } from './util'
import { getRiotClientPath } from './riot'

export interface LaunchedProcess {
    pid: number
    exe: string
}

export async function launchGame(game: Game): Promise<LaunchedProcess | null> {
    switch (game.launcher) {
        case 'steam':
            openUrl(`steam://rungameid/${game.appId}`)
            return null

        case 'epic': {
            // Launcher expects namespace:catalogItemId:appName, URL-encoded.
            const ref = encodeURIComponent(
                `${game.namespaceId}:${game.catalogItemId}:${game.appName}`,
            )
            openUrl(
                `com.epicgames.launcher://apps/${ref}?action=launch&silent=true`,
            )
            return null
        }

        case 'riot': {
            const client = await getRiotClientPath()
            if (!client) throw new Error('Riot Client not found')
            spawn(
                client,
                [
                    `--launch-product=${game.riotClientProductId}`,
                    `--launch-patchline=${game.patchline}`,
                ],
                { detached: true, stdio: 'ignore' },
            ).unref()
            return null
        }

        case 'custom':
            return spawnCustom(game.targetPath, game.command, game.cwd ?? '')
    }
}

async function spawnCustom(
    target: string,
    command: string,
    cwd: string,
): Promise<LaunchedProcess> {
    const spawned = await invoke<unknown>('spawn_game', {
        target,
        command,
        cwd,
    })
    if (!spawned || typeof spawned !== 'object') {
        throw new Error('Could not start the game.')
    }
    const record = spawned as { pid?: unknown; exe?: unknown }
    if (
        typeof record.pid !== 'number' ||
        !Number.isFinite(record.pid) ||
        record.pid <= 0 ||
        typeof record.exe !== 'string' ||
        !record.exe
    ) {
        throw new Error('Could not start the game.')
    }
    return { pid: Math.floor(record.pid), exe: record.exe }
}
