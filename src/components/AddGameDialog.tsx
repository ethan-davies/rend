import { useEffect, useId, useRef, useState, type ChangeEvent } from 'react'
import { open } from '@tauri-apps/plugin-dialog'
import Button from './UI/Button'
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from './UI/Dialog'
import { Input } from './UI/Input'
import {
    isDirectExecutable,
    saveArtOverride,
    saveCustomGame,
    setArtOverride,
    type ArtSlot,
    type CustomGame,
} from '../lib/games'

const MAX_TITLE = 120

type Props = {
    open: boolean
    game: CustomGame | null
    onOpenChange: (open: boolean) => void
    onSaved: (game: CustomGame) => void
}

export default function AddGameDialog({
    open: isOpen,
    game,
    onOpenChange,
    onSaved,
}: Props) {
    const titleId = useId()
    const fileId = useId()
    const commandId = useId()
    const cwdId = useId()
    const bannerRef = useRef<HTMLInputElement>(null)
    const coverRef = useRef<HTMLInputElement>(null)
    const [title, setTitle] = useState('')
    const [targetPath, setTargetPath] = useState('')
    const [command, setCommand] = useState('')
    const [cwd, setCwd] = useState('')
    const [bannerFile, setBannerFile] = useState<File | null>(null)
    const [coverFile, setCoverFile] = useState<File | null>(null)
    const [savedId, setSavedId] = useState('')
    const [error, setError] = useState('')
    const [saving, setSaving] = useState(false)

    // Opening the dialog reloads the form. A later save of the same game does not.
    useEffect(() => {
        if (!isOpen) return
        setTitle(game?.title ?? '')
        setTargetPath(game?.targetPath ?? '')
        setCommand(game?.command ?? '')
        setCwd(game?.cwd ?? '')
        setBannerFile(null)
        setCoverFile(null)
        setSavedId(game?.id ?? '')
        setError('')
        setSaving(false)
    }, [isOpen, game?.id])

    async function browseFile() {
        setError('')
        try {
            const selected = await open({
                title: 'Choose a game',
                multiple: false,
                filters: [
                    { name: 'All files', extensions: ['*'] },
                    { name: 'Programs', extensions: ['exe'] },
                ],
            })
            if (typeof selected !== 'string' || !selected) return
            setTargetPath(selected)
            setTitle((current) => current.trim() || fileStem(selected))
        } catch {
            setError('Could not open the file picker.')
        }
    }

    async function browseFolder() {
        setError('')
        try {
            const selected = await open({
                title: 'Working directory',
                directory: true,
                multiple: false,
            })
            if (typeof selected !== 'string' || !selected) return
            setCwd(selected)
        } catch {
            setError('Could not open the folder picker.')
        }
    }

    function onImage(slot: ArtSlot, event: ChangeEvent<HTMLInputElement>) {
        const file = event.target.files?.[0] ?? null
        event.target.value = ''
        if (slot === 'banner') setBannerFile(file)
        else setCoverFile(file)
        setError('')
    }

    async function onSubmit() {
        setSaving(true)
        setError('')
        try {
            const saved = await saveCustomGame({
                id: savedId || undefined,
                title,
                targetPath,
                command,
                cwd,
            })
            setSavedId(saved.id)
            try {
                if (bannerFile) {
                    const art = await saveArtOverride(
                        saved.id,
                        'banner',
                        bannerFile,
                    )
                    setArtOverride(saved.id, 'banner', art.filename)
                }
                if (coverFile) {
                    const art = await saveArtOverride(
                        saved.id,
                        'cover',
                        coverFile,
                    )
                    setArtOverride(saved.id, 'cover', art.filename)
                }
            } catch (caught) {
                onSaved(saved)
                setError(messageOf(caught))
                setSaving(false)
                return
            }
            onSaved(saved)
            onOpenChange(false)
        } catch (caught) {
            setError(messageOf(caught))
            setSaving(false)
        }
    }

    const needsCommand =
        targetPath.trim().length > 0 && !isDirectExecutable(targetPath)
    const editing = Boolean(game || savedId)

    return (
        <Dialog open={isOpen} onOpenChange={onOpenChange}>
            <DialogContent className="max-h-[85vh] overflow-y-auto">
                <DialogHeader>
                    <DialogTitle>
                        {editing ? 'Edit game' : 'Add game'}
                    </DialogTitle>
                    <DialogDescription>
                        Launch an .exe, a ROM, or any other file.
                    </DialogDescription>
                </DialogHeader>
                <form
                    className="flex flex-col gap-4"
                    onSubmit={(event) => {
                        event.preventDefault()
                        void onSubmit()
                    }}
                >
                    <div className="flex flex-col gap-1.5">
                        <label
                            htmlFor={titleId}
                            className="text-xs font-semibold text-rend-tertiary"
                        >
                            Name
                        </label>
                        <Input
                            id={titleId}
                            value={title}
                            maxLength={MAX_TITLE}
                            autoFocus
                            placeholder="Game name"
                            onChange={(event) => setTitle(event.target.value)}
                        />
                    </div>
                    <div className="flex flex-col gap-1.5">
                        <label
                            htmlFor={fileId}
                            className="text-xs font-semibold text-rend-tertiary"
                        >
                            File
                        </label>
                        <div className="flex items-center gap-2">
                            <Input
                                id={fileId}
                                value={targetPath}
                                placeholder="Path to an .exe or ROM"
                                onChange={(event) =>
                                    setTargetPath(event.target.value)
                                }
                            />
                            <Button
                                type="button"
                                variant="secondary"
                                className="shrink-0"
                                onClick={() => {
                                    void browseFile()
                                }}
                            >
                                Browse
                            </Button>
                        </div>
                    </div>
                    <div className="flex flex-col gap-1.5">
                        <label
                            htmlFor={commandId}
                            className="text-xs font-semibold text-rend-tertiary"
                        >
                            Launch command
                        </label>
                        <textarea
                            id={commandId}
                            value={command}
                            maxLength={2000}
                            rows={3}
                            placeholder={
                                '"C:\\Emulators\\retroarch.exe" -L "C:\\cores\\snes9x.dll" "{file}"'
                            }
                            className="w-full rounded-md bg-rend-secondary px-3 py-2 text-sm font-semibold text-white placeholder:text-[#757575] focus-visible:outline-none"
                            onChange={(event) => setCommand(event.target.value)}
                        />
                        <p className="text-xs text-rend-tertiary">
                            {needsCommand
                                ? 'This file needs a launch command. '
                                : 'Leave this empty to launch an .exe directly. '}
                            {'{file}'} is replaced with the file path.
                        </p>
                    </div>
                    <div className="flex flex-col gap-1.5">
                        <label
                            htmlFor={cwdId}
                            className="text-xs font-semibold text-rend-tertiary"
                        >
                            Working directory
                        </label>
                        <div className="flex items-center gap-2">
                            <Input
                                id={cwdId}
                                value={cwd}
                                placeholder="Defaults to the program's folder"
                                onChange={(event) => setCwd(event.target.value)}
                            />
                            <Button
                                type="button"
                                variant="secondary"
                                className="shrink-0"
                                onClick={() => {
                                    void browseFolder()
                                }}
                            >
                                Browse
                            </Button>
                        </div>
                    </div>
                    <div className="flex flex-col gap-1.5">
                        <p className="text-xs font-semibold text-rend-tertiary">
                            Art
                        </p>
                        <div className="flex flex-wrap gap-2">
                            <Button
                                type="button"
                                variant="secondary"
                                onClick={() => bannerRef.current?.click()}
                            >
                                {bannerFile ? bannerFile.name : 'Choose banner'}
                            </Button>
                            <Button
                                type="button"
                                variant="secondary"
                                onClick={() => coverRef.current?.click()}
                            >
                                {coverFile ? coverFile.name : 'Choose cover'}
                            </Button>
                        </div>
                    </div>
                    {error ? (
                        <p className="text-sm text-rend-primary">{error}</p>
                    ) : null}
                    <DialogFooter>
                        <Button
                            type="button"
                            variant="secondary"
                            disabled={saving}
                            onClick={() => onOpenChange(false)}
                        >
                            Cancel
                        </Button>
                        <Button
                            type="submit"
                            variant="primary"
                            disabled={
                                saving || !title.trim() || !targetPath.trim()
                            }
                            className="disabled:opacity-50"
                        >
                            Save
                        </Button>
                    </DialogFooter>
                </form>
                <input
                    ref={bannerRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif,image/avif,.png,.jpg,.jpeg,.webp,.gif,.avif"
                    className="pointer-events-none fixed h-px w-px opacity-0"
                    tabIndex={-1}
                    aria-hidden="true"
                    onChange={(event) => onImage('banner', event)}
                />
                <input
                    ref={coverRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif,image/avif,.png,.jpg,.jpeg,.webp,.gif,.avif"
                    className="pointer-events-none fixed h-px w-px opacity-0"
                    tabIndex={-1}
                    aria-hidden="true"
                    onChange={(event) => onImage('cover', event)}
                />
            </DialogContent>
        </Dialog>
    )
}

function fileStem(path: string): string {
    const base = path.split(/[/\\]/).pop()?.trim() ?? ''
    const dot = base.lastIndexOf('.')
    const stem = dot > 0 ? base.slice(0, dot) : base
    return stem.slice(0, MAX_TITLE)
}

function messageOf(error: unknown): string {
    if (typeof error === 'string' && error) return error
    if (error instanceof Error && error.message) return error.message
    return 'Could not save that game.'
}
