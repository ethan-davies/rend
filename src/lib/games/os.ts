import { invoke } from '@tauri-apps/api/core'

export async function homedir(): Promise<string> {
    return invoke<string>('host_home')
}

export async function openDir(path: string): Promise<void> {
    await invoke('open_dir', { path })
}

const os = { homedir }
export default os
