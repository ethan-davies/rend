import { invoke } from '@tauri-apps/api/core'

const STEAM_REG_ARGS = [
    'query',
    'HKCU\\Software\\Valve\\Steam',
    '/v',
    'SteamPath',
]

// The only execFile call in the scanners is the SteamPath registry query.
export async function execFile(
    file: string,
    args: string[],
): Promise<{ stdout: string; stderr: string }> {
    const allowed =
        file === 'reg' &&
        args.length === STEAM_REG_ARGS.length &&
        args.every((arg, i) => arg === STEAM_REG_ARGS[i])
    if (!allowed) throw new Error('unsupported command')
    const stdout = await invoke<string>('reg_query')
    return { stdout, stderr: '' }
}

type SpawnOptions = {
    detached?: boolean
    stdio?: string
}

// Fire-and-forget process start. `cmd /c start` and `open`/`xdg-open` go
// through the URL allowlist; anything else is the Riot client launch.
export function spawn(
    command: string,
    args: string[] = [],
    _options?: SpawnOptions,
): { unref(): void } {
    const url =
        command === 'cmd' && args[0] === '/c' && args[1] === 'start'
            ? args[3]
            : command === 'open' || command === 'xdg-open'
              ? args[0]
              : undefined

    void (
        url
            ? invoke('open_url', { url })
            : invoke('spawn_detached', { command, args })
    ).catch(() => {
        // callers treat launch as fire-and-forget
    })

    return { unref() {} }
}
