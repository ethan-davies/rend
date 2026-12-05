/// <reference types="vite/client" />

interface ImportMetaEnv {
    readonly VITE_IS_DEV: boolean
    readonly VITE_STEAMGRIDDB_KEY?: string
}

interface ImportMeta {
    readonly env: ImportMetaEnv
}
