import type { CityVisit, Photo, PhotoWithCity } from '../types'
import {
  githubStore,
  resolveGithubMediaUrl,
  resolveGithubRepoConfig,
  verifyGithubToken,
  type UploadProgressCallback,
} from './githubStore'

export type StorageMode = 'backend' | 'github'
export type { UploadProgressCallback }

const BACKEND_TOKEN_KEY = 'china_travel_admin_token'
const GITHUB_TOKEN_KEY = 'china_travel_github_pat'

function detectStorageMode(): StorageMode {
  const explicit = (import.meta.env.VITE_STORAGE_MODE || '').trim().toLowerCase()
  if (explicit === 'github') return 'github'
  if (explicit === 'backend') return 'backend'

  if (import.meta.env.VITE_GITHUB_OWNER && import.meta.env.VITE_GITHUB_REPO) {
    return 'github'
  }
  if (typeof window !== 'undefined' && window.location.hostname.endsWith('.github.io')) {
    return 'github'
  }
  return 'backend'
}

export const STORAGE_MODE: StorageMode = detectStorageMode()
export const GITHUB_REPO_CONFIG = resolveGithubRepoConfig()

export const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL || 'http://127.0.0.1:8000'
).replace(/\/+$/, '')

export function resolveMediaUrl(relativePath: string | null | undefined): string {
  if (!relativePath) return ''
  if (/^(https?:|blob:|data:)/i.test(relativePath)) return relativePath
  if (STORAGE_MODE === 'github') {
    return resolveGithubMediaUrl(relativePath)
  }
  const normalized = relativePath.startsWith('/') ? relativePath : `/${relativePath}`
  return `${API_BASE_URL}${normalized}`
}

function tokenStorageKey(): string {
  return STORAGE_MODE === 'github' ? GITHUB_TOKEN_KEY : BACKEND_TOKEN_KEY
}

export function getStoredToken(): string | null {
  try {
    return localStorage.getItem(tokenStorageKey())
  } catch {
    return null
  }
}

export function setStoredToken(token: string | null): void {
  try {
    const key = tokenStorageKey()
    if (token) {
      localStorage.setItem(key, token)
    } else {
      localStorage.removeItem(key)
    }
  } catch {
    // Ignore storage errors in restricted contexts
  }
}

export class ApiError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

async function backendRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getStoredToken()
  const headers = new Headers(init.headers || {})

  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`)
  }
  if (!(init.body instanceof FormData) && init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }

  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers,
  })

  if (!res.ok) {
    let detail = `请求失败 (${res.status})`
    try {
      const errBody = await res.json()
      if (errBody?.detail) {
        detail = typeof errBody.detail === 'string' ? errBody.detail : JSON.stringify(errBody.detail)
      }
    } catch {
      // Keep default message
    }
    throw new ApiError(detail, res.status)
  }

  if (res.status === 204) {
    return undefined as T
  }
  return res.json() as Promise<T>
}

async function wrapGithub<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn()
  } catch (err: any) {
    if (err instanceof ApiError) throw err
    throw new ApiError(err?.message || 'GitHub 操作失败', err?.status || 500)
  }
}

export const api = {
  // Auth (Backend password OR GitHub Personal Access Token)
  async login(credential: string): Promise<{ token: string; expires_at?: number }> {
    if (STORAGE_MODE === 'github') {
      const cleanToken = credential.trim()
      const res = await verifyGithubToken(cleanToken)
      if (!res.authenticated) {
        throw new ApiError(res.error || 'GitHub Token 验证失败', 401)
      }
      return { token: cleanToken }
    }
    return backendRequest<{ token: string; expires_at: number }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ password: credential }),
    })
  },

  async verifyAuth(): Promise<{ authenticated: boolean }> {
    if (STORAGE_MODE === 'github') {
      const token = getStoredToken()
      if (!token) return { authenticated: false }
      const res = await verifyGithubToken(token)
      return { authenticated: res.authenticated }
    }
    return backendRequest<{ authenticated: boolean }>('/api/auth/verify')
  },

  // Visits
  getVisits(includeUnvisited = false): Promise<CityVisit[]> {
    if (STORAGE_MODE === 'github') {
      return wrapGithub(() => githubStore.getVisits(getStoredToken(), includeUnvisited))
    }
    const qs = includeUnvisited ? '?include_unvisited=true' : ''
    return backendRequest<CityVisit[]>(`/api/visits${qs}`)
  },

  getVisit(adcode: string): Promise<CityVisit> {
    if (STORAGE_MODE === 'github') {
      return wrapGithub(() => githubStore.getVisit(getStoredToken(), adcode))
    }
    return backendRequest<CityVisit>(`/api/visits/${encodeURIComponent(adcode)}`)
  },

  createOrLightVisit(payload: {
    adcode: string
    city_name: string
    province_name: string
    province_adcode: string
    lng: number
    lat: number
    visit_date?: string | null
    date_precision?: 'month' | 'day'
    sort_order?: number
    note?: string
    tags?: string[]
    is_visited?: boolean
  }): Promise<CityVisit> {
    if (STORAGE_MODE === 'github') {
      return wrapGithub(() => githubStore.createOrLightVisit(getStoredToken() || '', payload))
    }
    return backendRequest<CityVisit>('/api/visits', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },

  updateVisit(
    adcode: string,
    payload: Partial<{
      visit_date: string | null
      date_precision: 'month' | 'day'
      sort_order: number
      note: string
      tags: string[]
      cover_photo_id: number | null
      is_visited: boolean
    }>,
  ): Promise<CityVisit> {
    if (STORAGE_MODE === 'github') {
      return wrapGithub(() => githubStore.updateVisit(getStoredToken() || '', adcode, payload))
    }
    return backendRequest<CityVisit>(`/api/visits/${encodeURIComponent(adcode)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    })
  },

  deleteVisit(
    adcode: string,
    hard = false,
  ): Promise<{ status: string; adcode: string; hard: boolean }> {
    if (STORAGE_MODE === 'github') {
      return wrapGithub(() => githubStore.deleteVisit(getStoredToken() || '', adcode, hard))
    }
    const qs = hard ? '?hard=true' : ''
    return backendRequest<{ status: string; adcode: string; hard: boolean }>(
      `/api/visits/${encodeURIComponent(adcode)}${qs}`,
      { method: 'DELETE' },
    )
  },

  // Photos
  uploadPhotos(
    adcode: string,
    files: File[],
    options: {
      caption?: string
      tags?: string[]
      setAsCover?: boolean
      onProgress?: UploadProgressCallback
    } = {},
  ): Promise<Photo[]> {
    const { caption = '', tags = [], setAsCover = false, onProgress } = options
    if (STORAGE_MODE === 'github') {
      return wrapGithub(() =>
        githubStore.uploadPhotos(getStoredToken() || '', adcode, files, {
          caption,
          tags,
          setAsCover,
          onProgress,
        }),
      )
    }
    onProgress?.({
      stage: 'uploading',
      completed: 0,
      total: files.length,
      text: `正在上传并压缩 ${files.length} 张照片...`,
    })
    const form = new FormData()
    files.forEach((f) => form.append('files', f))
    if (caption) form.append('caption', caption)
    if (tags.length > 0) form.append('tags_json', JSON.stringify(tags))
    if (setAsCover) form.append('set_as_cover', 'true')
    return backendRequest<Photo[]>(`/api/visits/${encodeURIComponent(adcode)}/photos`, {
      method: 'POST',
      body: form,
    })
  },

  getAllPhotos(cityAdcode?: string): Promise<PhotoWithCity[]> {
    if (STORAGE_MODE === 'github') {
      return wrapGithub(() => githubStore.getAllPhotos(getStoredToken(), cityAdcode))
    }
    const qs = cityAdcode ? `?city_adcode=${encodeURIComponent(cityAdcode)}` : ''
    return backendRequest<PhotoWithCity[]>(`/api/photos${qs}`)
  },

  updatePhoto(
    photoId: number,
    payload: { caption?: string; tags?: string[]; taken_at?: string | null },
  ): Promise<Photo> {
    if (STORAGE_MODE === 'github') {
      return wrapGithub(() => githubStore.updatePhoto(getStoredToken() || '', photoId, payload))
    }
    return backendRequest<Photo>(`/api/photos/${photoId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    })
  },

  deletePhoto(photoId: number): Promise<{ status: string; id: number }> {
    if (STORAGE_MODE === 'github') {
      return wrapGithub(() => githubStore.deletePhoto(getStoredToken() || '', photoId))
    }
    return backendRequest<{ status: string; id: number }>(`/api/photos/${photoId}`, {
      method: 'DELETE',
    })
  },
}

export function formatVisitDate(
  visitDate: string | null | undefined,
  precision: 'month' | 'day' = 'month',
  separator: '.' | '-' | 'cn' = '.',
): string {
  if (!visitDate) return '未记日期'
  const parts = visitDate.split('-')
  if (parts.length < 2) return visitDate
  const [y, m, d] = parts
  if (separator === 'cn') {
    if (precision === 'day' && d) return `${y}年${Number(m)}月${Number(d)}日`
    return `${y}年${Number(m)}月`
  }
  if (precision === 'day' && d) return `${y}${separator}${m}${separator}${d}`
  return `${y}${separator}${m}`
}
