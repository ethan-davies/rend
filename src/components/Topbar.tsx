import { getCurrentWindow } from '@tauri-apps/api/window'
import { useWindowState } from '../lib/window-state'
import Icon from './UI/Icon'

export default function Topbar() {
    const window = useWindowState(getCurrentWindow())

    return (
        <div
            data-tauri-drag-region
            className="w-full h-10 pl-3 flex items-center justify-between border-b border-rend-secondary"
        >
            <div className="flex items-center gap-2">
                <svg // TODO fix this and make it work in Icon.tsx
                    xmlns="http://www.w3.org/2000/svg"
                    viewBox="0 0 462.01 512"
                    className="size-4 fill-[#525252]"
                >
                    <defs></defs>
                    <g id="Logo">
                        <polygon points="163.62 240.81 393.58 512 229.97 512 0 240.81 163.62 240.81" />
                        <path
                            d="M289.4,0H25V.15l105.5,124.41H303.27c83.72,3.12,83.69,113.15,0,116.26H269.71L364,352C564.78,273.25,505.49,2.54,289.4,0Z"
                            transform="translate(-24.99)"
                        />
                    </g>
                </svg>
                <h1 className="text-[#525252] font-bold text-sm">
                    v1.0.0-alpha
                </h1>
            </div>

            <div className="flex items-center h-full">
                <div className="flex items-center justify-center h-full bg-transparent transition-colors px-4 hover:bg-rend-secondary">
                    <Icon
                        onClick={() => window.minimize()}
                        icon="minus"
                        size={16}
                        color="#fff"
                    />
                </div>

                <div className="flex items-center justify-center h-full bg-transparent transition-colors px-4 hover:bg-rend-secondary">
                    <Icon
                        onClick={() => window.toggleMaximize()}
                        icon="square"
                        size={16}
                        color="#fff"
                    />
                </div>

                <div className="flex items-center justify-center h-full bg-transparent transition-colors px-4 hover:bg-red-500">
                    <Icon
                        onClick={() => window.close()}
                        icon="x"
                        size={16}
                        color="#fff"
                    />
                </div>

            </div>
        </div>
    )
}
