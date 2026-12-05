import { useState, useEffect } from 'react'
import type { Window } from '@tauri-apps/api/window'
import { UnlistenFn } from '@tauri-apps/api/event'

export const useWindowState = (window: Window) => {
    const [isMaximized, setIsMaximized] = useState<boolean>(false)
    const [isMinimized, setIsMinimized] = useState<boolean>(false)
    const [isFocused, setIsFocused] = useState<boolean>(true)

    useEffect(() => {
        let unlistenResize: UnlistenFn
        let unlistenBlur: UnlistenFn
        let unlistenFocus: UnlistenFn

        const updateMaximizedState = async () => {
            const maximized = await window.isMaximized()
            setIsMaximized(maximized)
        }

        const updateMinimizedState = async () => {
            const minimized = await window.isMinimized()
            setIsMinimized(minimized)
        }

        const updateFocusState = async () => {
            const focused = await window.isFocused()
            setIsFocused(focused)
        }

        const listeners = async () => {
            updateMaximizedState()
            updateMinimizedState()
            updateFocusState()

            unlistenResize = await window.listen(
                'tauri://resize',
                updateMaximizedState,
            )
            unlistenBlur = await window.listen('tauri://blur', () =>
                setIsFocused(false),
            )
            unlistenFocus = await window.listen('tauri://focus', () =>
                setIsFocused(true),
            )
        }

        listeners()

        return () => {
            if (unlistenResize) unlistenResize()
            if (unlistenBlur) unlistenBlur()
            if (unlistenFocus) unlistenFocus()
        }
    }, [window])

    return {
        isMaximized,
        isMinimized,
        isFocused,
        toggleMaximize: () => window.toggleMaximize(),
        minimize: () => window.minimize(),
        restore: () => window.unminimize(),
        close: () => window.close(),
    }
}
