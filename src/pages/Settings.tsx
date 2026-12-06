import { useEffect, useState, useSyncExternalStore } from 'react'
import { Link } from 'react-router-dom'
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from '../components/UI/AlertDialog'
import Button from '../components/UI/Button'
import { Checkbox } from '../components/UI/Checkbox'
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from '../components/UI/Dialog'
import { Input } from '../components/UI/Input'
import { Separator } from '../components/UI/Separator'
import {
    igdbConnect,
    igdbDisconnect,
    igdbStatus,
    openTwitchConsole,
    type IgdbStatus,
} from '../lib/igdb'
import {
    clearApiKey,
    connect,
    detectAccount,
    disconnect,
    ensureSteam,
    getLibrary,
    getSteamSnapshot,
    openSteamPage,
    retryOwned,
    setApiKey,
    setHideNonGames,
    subscribeSteam,
    type SteamAccount,
    type SteamConnection,
    type SteamError,
} from '../lib/games'

const ERROR_COPY: Record<SteamError, string> = {
    'no-steam': 'Steam was not found on this computer.',
    'no-key':
        "Rend saved the key, then couldn't read it back. Paste it and save again.",
    'bad-key':
        'Steam rejected that key. Copy the 32-character key from steamcommunity.com/dev/apikey and save it again.',
    'private-profile':
        'The key is saved. Set Game details to Public in your Steam privacy settings, then the games you own will show in the library.',
    network:
        'The key is saved. Steam could not be reached, so owned games are not in the library yet.',
}

export default function Settings() {
    const snap = useSyncExternalStore(subscribeSteam, getSteamSnapshot)
    const [manual, setManual] = useState('')
    const [key, setKey] = useState('')
    const [accountOpen, setAccountOpen] = useState(false)
    const [disconnectOpen, setDisconnectOpen] = useState(false)
    const [removeKeyOpen, setRemoveKeyOpen] = useState(false)
    const [busy, setBusy] = useState(false)
    const [formError, setFormError] = useState('')
    const [savedNote, setSavedNote] = useState('')

    useEffect(() => {
        void ensureSteam().catch(() => {
            setFormError("Couldn't read the saved Steam settings.")
        })
    }, [])

    async function run(task: () => Promise<unknown>) {
        setBusy(true)
        setFormError('')
        try {
            await task()
        } catch (error) {
            setFormError(
                error instanceof Error
                    ? error.message
                    : 'Something went wrong.',
            )
        } finally {
            setBusy(false)
        }
    }

    const account = snap.account
    const connection = snap.connection
    const reason = connection.status === 'error' ? connection.reason : null
    const needsKey =
        !snap.hasApiKey || reason === 'no-key' || reason === 'bad-key'
    const showKey = (!!account && needsKey) || !!snap.pendingVanity
    const keySaved = !!account && snap.hasApiKey && reason !== 'bad-key'

    return (
        <div className="mx-auto max-w-xl px-6 py-8">
            <h1 className="text-xl font-medium text-rend-primary">Settings</h1>

            <section className="mt-8">
                <h2 className="text-sm font-semibold text-rend-tertiary">
                    Steam
                </h2>

                {!snap.steamFound ? (
                    <p className="mt-3 text-sm text-rend-primary">
                        {ERROR_COPY['no-steam']} You can still enter an account
                        below. Installs stay disabled until Steam is installed.
                    </p>
                ) : null}

                {account ? (
                    <>
                        <div className="mt-4 rounded-lg bg-rend-card p-4">
                            <p className="text-lg font-semibold text-rend-primary">
                                {account.personaName || account.accountName}
                            </p>
                            {account.accountName &&
                            account.accountName !== account.personaName ? (
                                <p className="text-sm text-rend-tertiary">
                                    {account.accountName}
                                </p>
                            ) : null}
                        </div>
                        <div className="mt-3 flex gap-4">
                            <button
                                type="button"
                                className="text-sm font-semibold text-rend-tertiary hover:text-rend-primary"
                                onClick={() => setAccountOpen(true)}
                            >
                                Change account
                            </button>
                            <button
                                type="button"
                                className="text-sm font-semibold text-rend-tertiary hover:text-rend-primary"
                                onClick={() => setDisconnectOpen(true)}
                            >
                                Disconnect
                            </button>
                        </div>
                    </>
                ) : (
                    <AccountFields
                        className="mt-4"
                        manual={manual}
                        accounts={snap.accounts}
                        accountId={null}
                        busy={busy}
                        onManual={setManual}
                        onDetect={() => {
                            void run(async () => {
                                await detectAccount()
                            })
                        }}
                        onSave={() => {
                            void run(async () => {
                                await connect(manual)
                                setManual('')
                            })
                        }}
                        onPick={(steamId) => {
                            void run(() => connect(steamId))
                        }}
                    />
                )}
            </section>

            <Separator className="my-8" />

            <section>
                <h2 className="text-sm font-semibold text-rend-tertiary">
                    API key
                </h2>

                {!account && !snap.pendingVanity ? (
                    <div className="mt-3 flex flex-col items-start gap-3">
                        <p className="text-sm text-rend-tertiary">
                            {snap.hasApiKey
                                ? 'The API key is still saved. Connect an account to use it, or remove the key.'
                                : 'Connect a Steam account before adding an API key.'}
                        </p>
                        {snap.hasApiKey ? (
                            <Button
                                variant="secondary"
                                type="button"
                                disabled={busy}
                                onClick={() => setRemoveKeyOpen(true)}
                            >
                                Remove API key
                            </Button>
                        ) : null}
                    </div>
                ) : null}

                {showKey ? (
                    <form
                        className="mt-4 flex flex-col gap-3"
                        onSubmit={(event) => {
                            event.preventDefault()
                            void run(async () => {
                                setSavedNote('')
                                const next = await setApiKey(key)
                                const problem = keySaveProblem(next)
                                if (problem) {
                                    setFormError(problem)
                                    return
                                }
                                setKey('')
                                if (next.status !== 'connected') return
                                const entries = await getLibrary()
                                const owned = entries.filter(
                                    (entry) => entry.owned,
                                ).length
                                const missing = entries.filter(
                                    (entry) =>
                                        entry.owned &&
                                        entry.install.state === 'not-installed',
                                ).length
                                setSavedNote(
                                    missing > 0
                                        ? `Saved. Steam listed ${owned} owned games. ${missing} are not installed yet and show in the library under All and Not installed.`
                                        : `Saved. Steam listed ${owned} owned games, and all of them are already installed.`,
                                )
                            })
                        }}
                    >
                        <p className="text-sm text-rend-primary">
                            {snap.pendingVanity
                                ? `Add an API key to resolve ${snap.pendingVanity}. Installed games already show without one.`
                                : 'Installed games already show. An API key adds the games you own but have not installed. The key is free and stays in the system keychain.'}
                        </p>
                        {reason === 'bad-key' || reason === 'no-key' ? (
                            <p className="text-sm text-rend-primary">
                                {ERROR_COPY[reason]}
                            </p>
                        ) : null}
                        <Input
                            type="password"
                            autoComplete="off"
                            aria-label="Steam Web API key"
                            placeholder="API key"
                            value={key}
                            disabled={busy}
                            onChange={(event) => setKey(event.target.value)}
                        />
                        <div className="flex flex-wrap gap-2">
                            <Button
                                variant="primary"
                                type="submit"
                                disabled={busy || !key.trim()}
                            >
                                {busy ? 'Checking key…' : 'Save key'}
                            </Button>
                            <Button
                                variant="secondary"
                                type="button"
                                onClick={() => openSteamPage('apikey')}
                            >
                                Get a key
                            </Button>
                        </div>
                    </form>
                ) : null}

                {keySaved ? (
                    <div className="mt-4 flex flex-col gap-3">
                        <p className="text-sm text-rend-primary">
                            API key saved.
                        </p>
                        {savedNote ? (
                            <p className="text-sm text-rend-primary">
                                {savedNote}
                            </p>
                        ) : null}
                        {reason === 'private-profile' ? (
                            <div className="flex flex-col gap-3">
                                <p className="text-sm text-rend-primary">
                                    {ERROR_COPY['private-profile']}
                                </p>
                                <div className="flex flex-wrap gap-2">
                                    <Button
                                        variant="secondary"
                                        onClick={() => openSteamPage('privacy')}
                                    >
                                        Open privacy settings
                                    </Button>
                                    <Button
                                        variant="primary"
                                        disabled={busy}
                                        onClick={() => {
                                            void run(() => retryOwned())
                                        }}
                                    >
                                        Retry
                                    </Button>
                                </div>
                            </div>
                        ) : null}
                        {reason === 'network' ? (
                            <div className="flex flex-col gap-3">
                                <p className="text-sm text-rend-primary">
                                    {ERROR_COPY.network}
                                </p>
                                <Button
                                    variant="primary"
                                    disabled={busy}
                                    onClick={() => {
                                        void run(() => retryOwned())
                                    }}
                                >
                                    Retry
                                </Button>
                            </div>
                        ) : null}
                        <div className="flex flex-wrap gap-2">
                            {reason !== 'private-profile' &&
                            reason !== 'network' ? (
                                <Button
                                    variant="secondary"
                                    disabled={busy}
                                    onClick={() => {
                                        void run(() => retryOwned())
                                    }}
                                >
                                    Refresh
                                </Button>
                            ) : null}
                            <Button
                                variant="secondary"
                                type="button"
                                disabled={busy}
                                onClick={() => setRemoveKeyOpen(true)}
                            >
                                Remove API key
                            </Button>
                        </div>
                    </div>
                ) : null}

                {snap.offline ? (
                    <p className="mt-3 text-sm text-rend-tertiary">
                        Offline. Showing saved Steam games.
                    </p>
                ) : null}

                {formError ? (
                    <p className="mt-3 text-sm text-rend-primary">
                        {formError}
                    </p>
                ) : null}
            </section>

            <Separator className="my-8" />

            <section>
                <h2 className="text-sm font-semibold text-rend-tertiary">
                    Library
                </h2>
                <div className="mt-4 flex items-center gap-3">
                    <Checkbox
                        id="hide-non-games"
                        checked={snap.hideNonGames}
                        onCheckedChange={(checked) => {
                            void setHideNonGames(checked === true).catch(() => {
                                setFormError(
                                    "Couldn't save that Steam setting.",
                                )
                            })
                        }}
                    />
                    <label
                        htmlFor="hide-non-games"
                        className="text-sm text-rend-primary"
                    >
                        Hide tools, demos, and soundtracks
                    </label>
                </div>
                <p className="mt-6 text-sm text-rend-tertiary">
                    Owned games show in the{' '}
                    <Link to="/" className="text-rend-primary underline">
                        library
                    </Link>
                    .
                </p>
            </section>

            <Separator className="my-8" />

            <IgdbSection />

            <Dialog open={accountOpen} onOpenChange={setAccountOpen}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Change account</DialogTitle>
                        <DialogDescription>
                            Detect the account logged into Steam, or enter a
                            SteamID64 or profile URL.
                        </DialogDescription>
                    </DialogHeader>
                    <AccountFields
                        manual={manual}
                        accounts={snap.accounts}
                        accountId={account?.steamId ?? null}
                        busy={busy}
                        onManual={setManual}
                        onDetect={() => {
                            void run(async () => {
                                await detectAccount()
                                if (getSteamSnapshot().account) {
                                    setAccountOpen(false)
                                }
                            })
                        }}
                        onSave={() => {
                            void run(async () => {
                                await connect(manual)
                                setManual('')
                                setAccountOpen(false)
                            })
                        }}
                        onPick={(steamId) => {
                            void run(async () => {
                                await connect(steamId)
                                setAccountOpen(false)
                            })
                        }}
                    />
                    {formError ? (
                        <p className="text-sm text-rend-primary">{formError}</p>
                    ) : null}
                </DialogContent>
            </Dialog>

            <AlertDialog open={disconnectOpen} onOpenChange={setDisconnectOpen}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>Disconnect Steam?</AlertDialogTitle>
                        <AlertDialogDescription>
                            This removes the saved account and the owned-games
                            cache. The API key stays in the keychain until you
                            remove it.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel disabled={busy}>
                            Cancel
                        </AlertDialogCancel>
                        <AlertDialogAction
                            disabled={busy}
                            onClick={(event) => {
                                event.preventDefault()
                                void run(async () => {
                                    await disconnect(false)
                                    setDisconnectOpen(false)
                                    setSavedNote('')
                                })
                            }}
                        >
                            Disconnect
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>

            <AlertDialog open={removeKeyOpen} onOpenChange={setRemoveKeyOpen}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>Remove the API key?</AlertDialogTitle>
                        <AlertDialogDescription>
                            Games you own but have not installed will leave the
                            library. Installed games stay, and this Steam
                            account stays connected.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel disabled={busy}>
                            Cancel
                        </AlertDialogCancel>
                        <AlertDialogAction
                            disabled={busy}
                            onClick={(event) => {
                                event.preventDefault()
                                void run(async () => {
                                    await clearApiKey()
                                    setKey('')
                                    setSavedNote('')
                                    setRemoveKeyOpen(false)
                                })
                            }}
                        >
                            Remove key
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    )
}

function keySaveProblem(connection: SteamConnection): string | null {
    if (connection.status === 'connected' && connection.hasApiKey) return null
    if (connection.status === 'error') {
        if (
            connection.reason === 'private-profile' ||
            connection.reason === 'network'
        ) {
            return null
        }
        return ERROR_COPY[connection.reason]
    }
    return 'The key was not saved.'
}

function AccountFields({
    className,
    manual,
    accounts,
    accountId,
    busy,
    onManual,
    onDetect,
    onSave,
    onPick,
}: {
    className?: string
    manual: string
    accounts: SteamAccount[]
    accountId: string | null
    busy: boolean
    onManual: (value: string) => void
    onDetect: () => void
    onSave: () => void
    onPick: (steamId: string) => void
}) {
    return (
        <div className={className ?? 'flex flex-col gap-3'}>
            <div className="flex flex-col gap-3">
                {accounts.length > 1 && accountId ? (
                    <AccountPicker
                        accounts={accounts}
                        value={accountId}
                        disabled={busy}
                        onChange={onPick}
                    />
                ) : null}
                <form
                    className="flex gap-2"
                    onSubmit={(event) => {
                        event.preventDefault()
                        onSave()
                    }}
                >
                    <Input
                        aria-label="Steam account"
                        placeholder="SteamID64 or profile URL"
                        value={manual}
                        disabled={busy}
                        onChange={(event) => onManual(event.target.value)}
                    />
                    <Button
                        variant="secondary"
                        type="submit"
                        disabled={busy || !manual.trim()}
                    >
                        Save
                    </Button>
                </form>
                <p className="text-xs text-rend-tertiary">
                    A profile URL can be a SteamID64 link or a vanity link.
                    Vanity names need an API key.
                </p>
                <div className="flex justify-end">
                    <Button
                        variant="primary"
                        disabled={busy}
                        onClick={onDetect}
                    >
                        Detect my account
                    </Button>
                </div>
            </div>
        </div>
    )
}

function errorText(error: unknown): string {
    if (typeof error === 'string' && error) return error
    if (error instanceof Error && error.message) return error.message
    if (
        typeof error === 'object' &&
        error !== null &&
        'message' in error &&
        typeof error.message === 'string' &&
        error.message
    ) {
        return error.message
    }
    return 'Something went wrong.'
}

function IgdbSection() {
    const [status, setStatus] = useState<IgdbStatus>({
        state: 'disconnected',
        saved: false,
    })
    const [clientId, setClientId] = useState('')
    const [clientSecret, setClientSecret] = useState('')
    const [busy, setBusy] = useState<'connect' | 'disconnect' | null>(null)
    const [disconnectOpen, setDisconnectOpen] = useState(false)

    useEffect(() => {
        void igdbStatus()
            .then(setStatus)
            .catch(() => {
                setStatus({
                    state: 'error',
                    saved: false,
                    message: "Couldn't read the saved IGDB settings.",
                })
            })
    }, [])

    async function run(
        kind: 'connect' | 'disconnect',
        task: () => Promise<IgdbStatus | void>,
    ) {
        setBusy(kind)
        try {
            const next = await task()
            if (next) setStatus(next)
        } catch (error) {
            setStatus((current) => ({
                ...current,
                message: errorText(error),
            }))
        } finally {
            setBusy(null)
        }
    }

    const connected = status.state === 'connected'

    return (
        <section>
            <h2 className="text-sm font-semibold text-rend-tertiary">IGDB</h2>
            {connected ? (
                <div className="mt-4 flex flex-col gap-3">
                    <p className="text-sm text-rend-primary">
                        Connected to IGDB.
                    </p>
                    {status.message ? (
                        <p className="text-sm text-rend-primary">
                            {status.message}
                        </p>
                    ) : null}
                    <div className="flex flex-wrap gap-2">
                        <Button
                            variant="secondary"
                            type="button"
                            disabled={busy !== null}
                            onClick={() => setDisconnectOpen(true)}
                        >
                            Disconnect
                        </Button>
                    </div>
                </div>
            ) : (
                <form
                    className="mt-4 flex flex-col gap-3"
                    onSubmit={(event) => {
                        event.preventDefault()
                        void run('connect', async () => {
                            const next = await igdbConnect(
                                clientId,
                                clientSecret,
                            )
                            if (next.state === 'connected') {
                                setClientId('')
                                setClientSecret('')
                            }
                            return next
                        })
                    }}
                >
                    <p className="text-sm text-rend-primary">
                        Twitch client ID and client secret. Rend uses them to
                        read game metadata from IGDB. They stay in the system
                        keychain.
                    </p>
                    <p className="text-sm text-rend-primary">
                        Set the client type to Confidential. Public clients
                        cannot keep a client secret. IGDB does not use the
                        redirect, so set OAuth Redirect URLs to
                        http://localhost.
                    </p>
                    {status.message ? (
                        <p className="text-sm text-rend-primary">
                            {status.message}
                        </p>
                    ) : null}
                    <Input
                        aria-label="Twitch client ID"
                        autoComplete="off"
                        placeholder="Client ID"
                        value={clientId}
                        disabled={busy !== null}
                        onChange={(event) => setClientId(event.target.value)}
                    />
                    <Input
                        type="password"
                        aria-label="Twitch client secret"
                        autoComplete="off"
                        placeholder="Client secret"
                        value={clientSecret}
                        disabled={busy !== null}
                        onChange={(event) =>
                            setClientSecret(event.target.value)
                        }
                    />
                    <div className="flex flex-wrap gap-2">
                        <Button
                            variant="primary"
                            type="submit"
                            disabled={
                                busy !== null ||
                                !clientId.trim() ||
                                !clientSecret.trim()
                            }
                        >
                            {busy === 'connect' ? 'Connecting…' : 'Connect'}
                        </Button>
                        <Button
                            variant="secondary"
                            type="button"
                            disabled={busy !== null}
                            onClick={() => {
                                void openTwitchConsole().catch(() => {
                                    setStatus((current) => ({
                                        ...current,
                                        message:
                                            "Couldn't open the Twitch console.",
                                    }))
                                })
                            }}
                        >
                            Twitch console
                        </Button>
                        {status.saved ? (
                            <Button
                                variant="secondary"
                                type="button"
                                disabled={busy !== null}
                                onClick={() => setDisconnectOpen(true)}
                            >
                                Disconnect
                            </Button>
                        ) : null}
                    </div>
                </form>
            )}
            <AlertDialog open={disconnectOpen} onOpenChange={setDisconnectOpen}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>Disconnect IGDB?</AlertDialogTitle>
                        <AlertDialogDescription>
                            This removes the saved Twitch client ID and client
                            secret from the keychain.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel disabled={busy !== null}>
                            Cancel
                        </AlertDialogCancel>
                        <AlertDialogAction
                            disabled={busy !== null}
                            onClick={(event) => {
                                event.preventDefault()
                                void run('disconnect', async () => {
                                    const next = await igdbDisconnect()
                                    setDisconnectOpen(false)
                                    setClientId('')
                                    setClientSecret('')
                                    return next
                                })
                            }}
                        >
                            Disconnect
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </section>
    )
}

function AccountPicker({
    accounts,
    value,
    disabled,
    onChange,
}: {
    accounts: SteamAccount[]
    value: string
    disabled: boolean
    onChange: (steamId: string) => void
}) {
    return (
        <select
            className="h-9 rounded-md bg-rend-secondary px-3 text-sm font-semibold text-white"
            aria-label="Steam account"
            value={value}
            disabled={disabled}
            onChange={(event) => onChange(event.target.value)}
        >
            {accounts.map((account) => (
                <option key={account.steamId} value={account.steamId}>
                    {account.personaName || account.accountName}
                </option>
            ))}
        </select>
    )
}
