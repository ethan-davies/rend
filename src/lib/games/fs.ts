import { invoke } from '@tauri-apps/api/core'

export const promises = {
    async readFile(path: string, _encoding?: string): Promise<string> {
        return invoke<string>('read_text', { path })
    },
    async readdir(path: string): Promise<string[]> {
        return invoke<string[]>('read_dir', { path })
    },
    async access(path: string): Promise<void> {
        const ok = await invoke<boolean>('path_exists', { path })
        if (!ok) throw new Error(`ENOENT: ${path}`)
    },
}
