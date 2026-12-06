import { useState, useEffect } from 'react'
import classNames from 'classnames'
import Icon from './UI/Icon'
import { Link, useLocation } from 'react-router-dom'

type Link = {
    text: string
    icon: Icon
    path: string
}

const links: Link[] = [
    {
        text: 'Library',
        icon: 'books',
        path: '/',
    },
    {
        text: 'Statistics',
        icon: 'chart',
        path: '/statistics',
    },
    {
        text: 'Settings',
        icon: 'gear',
        path: '/settings',
    },
]

export default function Sidebar() {
    const location = useLocation()
    const [activePath, setActivePath] = useState(location.pathname)

    useEffect(() => {
        setActivePath(location.pathname)
    }, [location.pathname])

    return (
        <div className="h-full w-[17.5rem] border-r border-rend-secondary px-4">
            <div className="mt-6 flex w-full flex-col gap-1">
                {links.map((link) => (
                    <NavItem
                        key={link.path}
                        {...link}
                        isActive={
                            link.path === '/'
                                ? activePath === '/' ||
                                  activePath.startsWith('/game/')
                                : link.path === activePath
                        }
                    />
                ))}
            </div>
        </div>
    )
}

function NavItem({ icon, path, text, isActive }: Link & { isActive: boolean }) {
    return (
        <div
            className={classNames(
                'flex h-12 w-full items-center rounded-md transition-colors duration-200',
                isActive ? 'bg-rend-secondary' : 'hover:bg-rend-secondary',
            )}
        >
            <Link
                to={path}
                className="flex items-center gap-2 px-4 w-full h-full group"
            >
                <Icon
                    icon={icon}
                    size={20}
                    color="#ffffff"
                    className={classNames(
                        'transition-opacity duration-300',
                        isActive
                            ? 'opacity-100'
                            : 'opacity-60 group-hover:opacity-100',
                    )}
                />
                <span
                    className={classNames(
                        'text-rend-primary text-sm font-medium transition-opacity duration-300',
                        isActive
                            ? 'opacity-100'
                            : 'opacity-60 group-hover:opacity-100',
                    )}
                >
                    {text}
                </span>
            </Link>
        </div>
    )
}
