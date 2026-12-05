import { spawn } from './child_process'
import { promises as fs } from './fs'

export const isWindows = navigator.platform.startsWith('Win')
const isMac = navigator.platform.startsWith('Mac')

export async function exists(p: string): Promise<boolean> {
    try {
        await fs.access(p)
        return true
    } catch {
        return false
    }
}

// Open a URL with the OS's default handler (used for steam:// and epic URLs).
export function openUrl(url: string): void {
    if (isWindows) {
        spawn('cmd', ['/c', 'start', '', url], {
            detached: true,
            stdio: 'ignore',
        }).unref()
    } else if (isMac) {
        spawn('open', [url], { detached: true, stdio: 'ignore' }).unref()
    } else {
        spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref()
    }
}
