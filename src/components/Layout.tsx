import '../index.css'

import Topbar from './Topbar'
import Sidebar from './Sidebar'

import { useEffect, useSyncExternalStore, type PropsWithChildren } from 'react'
import {
    getInstallToast,
    startPlayTracker,
    subscribeInstallToast,
} from '../lib/games'

function allowsNativeMenu(target: EventTarget | null): boolean {
    if (!(target instanceof Element)) return false
    return Boolean(target.closest('input, textarea, [contenteditable="true"]'))
}

export default function Layout({ children }: PropsWithChildren) {
    const toast = useSyncExternalStore(subscribeInstallToast, getInstallToast)
    useEffect(() => startPlayTracker(), [])
    useEffect(() => {
        const blockNativeMenu = (event: MouseEvent) => {
            if (allowsNativeMenu(event.target)) return
            event.preventDefault()
        }
        document.addEventListener('contextmenu', blockNativeMenu, true)
        return () =>
            document.removeEventListener('contextmenu', blockNativeMenu, true)
    }, [])

    return (
        <div className="flex flex-col h-screen">
            <Topbar />
            <div className="flex min-h-0 flex-1">
                <Sidebar />
                <div className="min-h-0 flex-1 overflow-y-auto [overflow-anchor:none]">
                    {children}
                </div>
            </div>
            {toast ? (
                <div className="pointer-events-none fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-md bg-rend-primary px-4 py-2 text-sm font-semibold text-rend-background">
                    {toast.message}
                </div>
            ) : null}
        </div>
    )
}
