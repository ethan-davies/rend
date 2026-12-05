import { spawn } from './child_process'
import type { Game } from './types'
import { openUrl } from './util'
import { getRiotClientPath } from './riot'

export async function launchGame(game: Game): Promise<void> {
    switch (game.launcher) {
        case 'steam':
            openUrl(`steam://rungameid/${game.appId}`)
            return

        case 'epic': {
            // Launcher expects namespace:catalogItemId:appName, URL-encoded.
            const ref = encodeURIComponent(
                `${game.namespaceId}:${game.catalogItemId}:${game.appName}`,
            )
            openUrl(
                `com.epicgames.launcher://apps/${ref}?action=launch&silent=true`,
            )
            return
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
            return
        }
    }
}
