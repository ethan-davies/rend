import {
    useEffect,
    useId,
    useRef,
    useState,
    type ChangeEvent,
    type FormEvent,
    type KeyboardEvent as ReactKeyboardEvent,
} from 'react'
import { useNavigate } from 'react-router-dom'
import {
    gameRoute,
    openDir,
    saveArtOverride,
    type ArtSlot,
    type Game,
} from '../../lib/games'
import {
    DropdownMenu,
    DropdownMenuCheckboxItem,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuSub,
    DropdownMenuSubContent,
    DropdownMenuSubTrigger,
    DropdownMenuTrigger,
} from './DropdownMenu'
import Icon, { type Icon as IconName } from './Icon'

const MAX_TITLE = 120

export type CollectionChoice = {
    id: string
    name: string
    checked: boolean
}

type Props = {
    game: Game
    title: string
    favourite: boolean
    collections: CollectionChoice[]
    inQuickLaunch: boolean
    quickLaunchFull: boolean
    onToggleFavourite: () => void
    onToggleQuickLaunch: () => void
    onToggleCollection: (id: string) => void
    onCreateCollection: () => void
    onRename: (title: string) => void
    onArtOverride: (slot: ArtSlot, filename: string, url: string) => void
    onEdit?: () => void
    onRemove?: () => void
}

export default function GameMenu({
    game,
    title,
    favourite,
    collections,
    inQuickLaunch,
    quickLaunchFull,
    onToggleFavourite,
    onToggleQuickLaunch,
    onToggleCollection,
    onCreateCollection,
    onRename,
    onArtOverride,
    onEdit,
    onRemove,
}: Props) {
    const navigate = useNavigate()
    const menuId = useId()
    const inputRef = useRef<HTMLInputElement>(null)
    const slotRef = useRef<ArtSlot>('banner')
    const [open, setOpen] = useState(false)
    const [renaming, setRenaming] = useState(false)
    const [draft, setDraft] = useState(title)
    const [copied, setCopied] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const canUsePath = Boolean(game.installPath)

    useEffect(() => {
        if (!copied) return
        const id = window.setTimeout(() => setOpen(false), 700)
        return () => window.clearTimeout(id)
    }, [copied])

    function onOpenChange(next: boolean) {
        setOpen(next)
        if (next) return
        setRenaming(false)
        setCopied(false)
        setError(null)
    }

    function pickArt(slot: ArtSlot) {
        slotRef.current = slot
        setError(null)
        inputRef.current?.click()
    }

    async function onFile(event: ChangeEvent<HTMLInputElement>) {
        const file = event.target.files?.[0]
        event.target.value = ''
        if (!file) return
        try {
            const saved = await saveArtOverride(game.id, slotRef.current, file)
            onArtOverride(slotRef.current, saved.filename, saved.url)
            setOpen(false)
        } catch (caught) {
            setError(
                caught instanceof Error
                    ? caught.message
                    : 'Could not save that image.',
            )
            setOpen(true)
        }
    }

    async function openFolder() {
        if (!game.installPath) return
        try {
            await openDir(game.installPath)
            setOpen(false)
        } catch {
            setError('Could not open that folder.')
        }
    }

    async function copyPath() {
        if (!game.installPath) return
        try {
            await navigator.clipboard.writeText(game.installPath)
            setCopied(true)
            setError(null)
        } catch {
            setError('Could not copy that path.')
        }
    }

    function saveName(event: FormEvent) {
        event.preventDefault()
        onRename(draft)
        setOpen(false)
    }

    function onRenameKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
        if (event.key !== 'Escape') return
        event.preventDefault()
        event.stopPropagation()
        setRenaming(false)
    }

    return (
        <>
            <DropdownMenu open={open} onOpenChange={onOpenChange}>
                <DropdownMenuTrigger
                    aria-label={`Actions for ${title}`}
                    className="shrink-0 rounded-md p-1 text-rend-tertiary outline-none focus-visible:bg-white/10 data-[state=open]:bg-white/10 data-[state=open]:text-white"
                >
                    <Icon icon="h-dots" size={16} color="currentColor" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-64">
                    {renaming ? (
                        <form className="p-1.5" onSubmit={saveName}>
                            <label
                                htmlFor={`${menuId}-name`}
                                className="px-1 text-xs text-rend-tertiary"
                            >
                                Display name
                            </label>
                            <input
                                id={`${menuId}-name`}
                                value={draft}
                                maxLength={MAX_TITLE}
                                autoFocus
                                onChange={(event) =>
                                    setDraft(event.target.value)
                                }
                                onKeyDown={onRenameKeyDown}
                                className="mt-1.5 h-8 w-full rounded-md bg-rend-background px-2 text-sm text-white outline-none"
                            />
                            <div className="mt-2 flex justify-end gap-1.5">
                                <button
                                    type="button"
                                    onClick={() => setRenaming(false)}
                                    className="rounded-md px-2 py-1 text-xs text-rend-tertiary transition-colors hover:bg-white/10 hover:text-white"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    className="rounded-md bg-white px-2 py-1 text-xs font-semibold text-rend-background"
                                >
                                    Save
                                </button>
                            </div>
                        </form>
                    ) : (
                        <>
                            <DropdownMenuItem
                                onSelect={() => navigate(gameRoute(game.id))}
                            >
                                <ItemIcon icon="info" />
                                View details
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                                disabled={!canUsePath}
                                onSelect={(event) => {
                                    event.preventDefault()
                                    void openFolder()
                                }}
                            >
                                <ItemIcon icon="folder-open" />
                                Open install folder
                            </DropdownMenuItem>
                            <DropdownMenuItem
                                disabled={!canUsePath || copied}
                                onSelect={(event) => {
                                    event.preventDefault()
                                    void copyPath()
                                }}
                            >
                                <ItemIcon icon={copied ? 'check' : 'copy'} />
                                {copied ? 'Copied' : 'Copy install path'}
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem onSelect={onToggleFavourite}>
                                <ItemIcon icon="star" />
                                {favourite ? 'Unfavourite' : 'Favourite'}
                            </DropdownMenuItem>
                            <DropdownMenuItem
                                disabled={!inQuickLaunch && quickLaunchFull}
                                onSelect={onToggleQuickLaunch}
                            >
                                <ItemIcon icon="play" />
                                {inQuickLaunch
                                    ? 'Remove from quick launch'
                                    : quickLaunchFull
                                      ? 'Quick launch is full'
                                      : 'Add to quick launch'}
                            </DropdownMenuItem>
                            <DropdownMenuSub>
                                <DropdownMenuSubTrigger>
                                    <ItemIcon icon="books" />
                                    Add to collection
                                </DropdownMenuSubTrigger>
                                <DropdownMenuSubContent className="max-h-64 w-56 overflow-y-auto">
                                    {collections.length === 0 ? (
                                        <DropdownMenuItem disabled>
                                            No collections yet
                                        </DropdownMenuItem>
                                    ) : (
                                        collections.map((collection) => (
                                            <DropdownMenuCheckboxItem
                                                key={collection.id}
                                                checked={collection.checked}
                                                className="overflow-hidden"
                                                onSelect={(event) => {
                                                    event.preventDefault()
                                                    onToggleCollection(
                                                        collection.id,
                                                    )
                                                }}
                                            >
                                                <span className="truncate">
                                                    {collection.name}
                                                </span>
                                            </DropdownMenuCheckboxItem>
                                        ))
                                    )}
                                    <DropdownMenuSeparator />
                                    <DropdownMenuItem
                                        onSelect={onCreateCollection}
                                    >
                                        <ItemIcon icon="plus" />
                                        New collection
                                    </DropdownMenuItem>
                                </DropdownMenuSubContent>
                            </DropdownMenuSub>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem onSelect={() => pickArt('cover')}>
                                <ItemIcon icon="image" />
                                Change cover
                            </DropdownMenuItem>
                            <DropdownMenuItem
                                onSelect={() => pickArt('banner')}
                            >
                                <ItemIcon icon="panorama" />
                                Change banner
                            </DropdownMenuItem>
                            <DropdownMenuItem onSelect={() => pickArt('logo')}>
                                <ItemIcon icon="text-aa" />
                                Change logo
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                                onSelect={(event) => {
                                    event.preventDefault()
                                    setDraft(title)
                                    setError(null)
                                    setRenaming(true)
                                }}
                            >
                                <ItemIcon icon="pencil" />
                                Rename
                            </DropdownMenuItem>
                            {game.launcher === 'custom' &&
                            onEdit &&
                            onRemove ? (
                                <>
                                    <DropdownMenuSeparator />
                                    <DropdownMenuItem
                                        onSelect={() => {
                                            window.setTimeout(() => onEdit(), 0)
                                        }}
                                    >
                                        <ItemIcon icon="pencil" />
                                        Edit
                                    </DropdownMenuItem>
                                    <DropdownMenuItem
                                        onSelect={() => {
                                            window.setTimeout(
                                                () => onRemove(),
                                                0,
                                            )
                                        }}
                                    >
                                        <ItemIcon icon="close" />
                                        Remove from library
                                    </DropdownMenuItem>
                                </>
                            ) : null}
                            {error ? (
                                <p className="px-2 py-1.5 text-xs text-rend-tertiary">
                                    {error}
                                </p>
                            ) : null}
                        </>
                    )}
                </DropdownMenuContent>
            </DropdownMenu>
            <input
                ref={inputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif,image/avif,.png,.jpg,.jpeg,.webp,.gif,.avif"
                className="pointer-events-none fixed h-px w-px opacity-0"
                tabIndex={-1}
                aria-hidden="true"
                onChange={(event) => {
                    void onFile(event)
                }}
            />
        </>
    )
}

function ItemIcon({ icon }: { icon: IconName }) {
    return <Icon icon={icon} size={16} color="currentColor" aria-hidden />
}
