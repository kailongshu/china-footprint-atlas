/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_BASE_URL?: string
  readonly VITE_BASE_PATH?: string
  readonly VITE_STORAGE_MODE?: 'backend' | 'github' | ''
  readonly VITE_GITHUB_OWNER?: string
  readonly VITE_GITHUB_REPO?: string
  readonly VITE_GITHUB_BRANCH?: string
  readonly VITE_GITHUB_CDN_BASE?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
