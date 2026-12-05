import '../index.css'

import Topbar from './Topbar'
import Sidebar from './Sidebar'

import { useEffect, type PropsWithChildren } from 'react'
import { startPlayTracker } from '../lib/games'

export default function Layout({ children }: PropsWithChildren) {
    useEffect(() => startPlayTracker(), [])

    return (
        <div className="flex flex-col h-screen">
            <Topbar />
            <div className="flex min-h-0 flex-1">
                <Sidebar />
                <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
            </div>
        </div>
    )
}
