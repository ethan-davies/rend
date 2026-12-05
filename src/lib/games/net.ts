import { invoke } from '@tauri-apps/api/core'

// Download an allowlisted HTTPS URL from the Rust side.
export async function httpGet(url: string): Promise<Uint8Array> {
    const bytes = await invoke<number[]>('http_get', { url })
    return Uint8Array.from(bytes)
}

export async function httpText(url: string): Promise<string> {
    return new TextDecoder().decode(await httpGet(url))
}
