/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_APP_TITLE: string
  readonly VITE_APP_HEADER: string
  readonly VITE_APP_DESCRIPTION: string
  readonly VITE_APP_FAVICON_URL: string
  readonly VITE_APP_APPLE_ICON_URL: string
  readonly VITE_APP_PWA_192_URL: string
  readonly VITE_APP_PWA_512_URL: string
  readonly VITE_GOOGLE_CLIENT_ID: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
