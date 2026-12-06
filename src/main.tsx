import React from 'react'
import ReactDOM from 'react-dom/client'

import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'

import Layout from './components/Layout'

import GamePage from './pages/Game'
import Library from './pages/Library'
import Settings from './pages/Settings'
import Statistics from './pages/Statistics'

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
    <React.StrictMode>
        <BrowserRouter>
            <Layout>
                <Routes>
                    <Route path="/" element={<Library />} />
                    <Route path="/game/:gameId" element={<GamePage />} />
                    <Route path="/statistics" element={<Statistics />} />
                    <Route path="/settings" element={<Settings />} />
                    <Route
                        path="/achievements"
                        element={<Navigate to="/statistics" replace />}
                    />
                </Routes>
            </Layout>
        </BrowserRouter>
    </React.StrictMode>,
)
