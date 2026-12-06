import type { CityVisit, Photo, PhotoWithCity } from '../types'
import { processImagesConcurrently } from '../utils/imageProcessor'

export interface GithubRepoConfig {
  owner: string
  repo: string
  branch: string
  cdnBase: string
}

export type UploadProgressCallback = (info: {
  stage: 'compressing' | 'uploading' | 'committing'
  completed: number
  total: number
  text: string
}) => void

const VISITS_FILE_PATH = 'travel-data/visits.json'
const GITHUB_API_BASE = 'https://api.github.com'

// Local in-memory preview URL cache so newly uploaded photos render in 0ms before CDN propagation
const localPreviewCache = new Map<string, string>()

export function getCachedLocalPreview(path: string): string | undefined {
  const clean = path.replace(/^\/+/, '')
  return localPreviewCache.get(clean) || localPreviewCache.get(`/${clean}`)
}

export function resolveGithubRepoConfig(): GithubRepoConfig {
  let owner = (import.meta.env.VITE_GITHUB_OWNER || '').trim()
  let repo = (import.meta.env.VITE_GITHUB_REPO || '').trim()
  const branch = (import.meta.env.VITE_GITHUB_BRANCH || 'main').trim() || 'main'

  // Auto-detect owner & repo when hosted on *.github.io (portable across any fork/template)
  if (typeof window !== 'undefined' && (!owner || !repo)) {
    const host = window.location.hostname
    if (host.endsWith('.github.io')) {
      const detectedOwner = host.slice(0, -'.github.io'.length)
      if (!owner && detectedOwner) owner = detectedOwner
      if (!repo) {
        const rawBase = (import.meta.env.BASE_URL || '/').replace(/^\.?\/+|\/+$/g, '')
        const pathSeg = window.location.pathname.replace(/^\/+/, '').split('/')[0]
        repo = pathSeg || (rawBase && rawBase !== '.' ? rawBase : '') || `${detectedOwner}.github.io`
      }
    }
  }

  const customCdn = (import.meta.env.VITE_GITHUB_CDN_BASE || '').trim().replace(/\/+$/, '')
  const cdnBase =
    customCdn ||
    (owner && repo ? `https://raw.githubusercontent.com/${owner}/${repo}/${branch}` : '')

  return { owner, repo, branch, cdnBase }
}

export function resolveGithubMediaUrl(relativePath: string): string {
  const cached = getCachedLocalPreview(relativePath)
  if (cached) return cached
  const cfg = resolveGithubRepoConfig()
  const clean = relativePath.replace(/^\/+/, '')
  if (!cfg.cdnBase) return `${import.meta.env.BASE_URL}${clean}`
  return `${cfg.cdnBase}/${clean}`
}

function encodeUtf8Base64(text: string): string {
  const bytes = new TextEncoder().encode(text)
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return btoa(binary)
}

function normalizeDate(
  rawDate: string | null | undefined,
  precision: 'month' | 'day' = 'month',
): { visit_date: string | null; date_precision: 'month' | 'day' } {
  if (!rawDate || !rawDate.trim()) return { visit_date: null, date_precision: precision }
  const v = rawDate.trim()
  if (/^\d{4}-\d{2}$/.test(v)) return { visit_date: `${v}-01`, date_precision: 'month' }
  return { visit_date: v, date_precision: precision === 'day' ? 'day' : 'month' }
}

function cleanTags(tags: string[] | undefined): string[] {
  if (!tags) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of tags) {
    const t = String(raw).trim().replace(/^#+/, '').trim()
    if (t && !seen.has(t)) {
      seen.add(t)
      out.push(t.slice(0, 32))
    }
  }
  return out.slice(0, 20)
}

function normalizeVisits(list: CityVisit[]): CityVisit[] {
  return [...list]
    .map((v) => ({
      ...v,
      tags: Array.isArray(v.tags) ? v.tags : [],
      cover_photo_id: v.cover_photo_id ?? null,
      photos: (v.photos || []).map((p) => ({
        ...p,
        tags: Array.isArray(p.tags) ? p.tags : [],
      })),
    }))
    .sort((a, b) => {
      if (!a.visit_date && !b.visit_date) return a.adcode.localeCompare(b.adcode)
      if (!a.visit_date) return 1
      if (!b.visit_date) return -1
      const cmp = a.visit_date.localeCompare(b.visit_date)
      if (cmp !== 0) return cmp
      return (a.sort_order || 0) - (b.sort_order || 0)
    })
}

function sortVisits(list: CityVisit[]): CityVisit[] {
  return normalizeVisits(list)
}

async function ghFetch<T>(
  path: string,
  token: string,
  init: RequestInit = {},
  accept = 'application/vnd.github+json',
): Promise<T> {
  const headers = new Headers(init.headers || {})
  headers.set('Accept', accept)
  headers.set('X-GitHub-Api-Version', '2022-11-28')
  if (token) {
    headers.set('Authorization', `Bearer ${token}`)
  }
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }

  const res = await fetch(`${GITHUB_API_BASE}${path}`, {
    ...init,
    headers,
    cache: 'no-store',
  })

  if (!res.ok) {
    let msg = `GitHub API 错误 (${res.status})`
    try {
      const body = await res.json()
      if (body?.message) msg = `${body.message} (${res.status})`
    } catch {
      // ignore
    }
    const err = new Error(msg) as Error & { status?: number }
    err.status = res.status
    throw err
  }

  if (accept === 'application/vnd.github.raw+json') {
    return (await res.text()) as unknown as T
  }
  return (await res.json()) as T
}

function assertRepoConfigured(): GithubRepoConfig {
  const cfg = resolveGithubRepoConfig()
  if (!cfg.owner || !cfg.repo) {
    throw new Error(
      '未配置 GitHub 仓库信息，请在环境变量中设置 VITE_GITHUB_OWNER 与 VITE_GITHUB_REPO，或通过 GitHub Pages 访问',
    )
  }
  return cfg
}

export async function verifyGithubToken(token: string): Promise<{
  authenticated: boolean
  canPush: boolean
  repoFullName: string
  error?: string
}> {
  const cfg = resolveGithubRepoConfig()
  const fullName = cfg.owner && cfg.repo ? `${cfg.owner}/${cfg.repo}` : ''
  if (!token || !fullName) {
    return { authenticated: false, canPush: false, repoFullName: fullName }
  }
  try {
    const repoInfo = await ghFetch<{
      full_name: string
      permissions?: { push?: boolean; admin?: boolean; maintain?: boolean }
    }>(`/repos/${cfg.owner}/${cfg.repo}`, token)
    const canPush = Boolean(
      repoInfo.permissions?.push || repoInfo.permissions?.admin || repoInfo.permissions?.maintain,
    )
    if (!canPush) {
      return {
        authenticated: false,
        canPush: false,
        repoFullName: repoInfo.full_name,
        error: '该 Token 只有只读权限，请勾选此仓库的 Contents: Read and write 权限',
      }
    }
    return { authenticated: true, canPush: true, repoFullName: repoInfo.full_name }
  } catch (err: any) {
    const status = err?.status
    if (status === 401) {
      return { authenticated: false, canPush: false, repoFullName: fullName, error: 'GitHub Token 无效或已过期' }
    }
    if (status === 404) {
      return {
        authenticated: false,
        canPush: false,
        repoFullName: fullName,
        error: `找不到仓库 ${fullName}，或该 Token 未授权访问此仓库`,
      }
    }
    return {
      authenticated: false,
      canPush: false,
      repoFullName: fullName,
      error: err?.message || '验证 GitHub Token 失败',
    }
  }
}

export async function fetchGithubVisitsRaw(token: string | null): Promise<CityVisit[]> {
  const cfg = assertRepoConfigured()

  // Prefer live GitHub Contents API (0-delay latest state for both admin and visitors; falls back to raw CDN on rate-limit)
  try {
    const rawText = await ghFetch<string>(
      `/repos/${cfg.owner}/${cfg.repo}/contents/${VISITS_FILE_PATH}?ref=${encodeURIComponent(cfg.branch)}`,
      token || '',
      { method: 'GET' },
      'application/vnd.github.raw+json',
    )
    const parsed = JSON.parse(rawText || '[]')
    return Array.isArray(parsed) ? sortVisits(parsed) : []
  } catch (err: any) {
    if (err?.status === 404) return []
    // Fall through to public raw/CDN endpoint (e.g., if anonymous 60 req/hr limit is reached)
  }

  // Fallback: public raw/CDN endpoint (unlimited reads)
  const cacheBucket = Math.floor(Date.now() / 30000)
  const rawUrl = `${cfg.cdnBase}/${VISITS_FILE_PATH}?v=${cacheBucket}`
  const res = await fetch(rawUrl, { cache: 'no-store' })
  if (res.status === 404) return []
  if (!res.ok) {
    // Fallback to direct raw.githubusercontent.com if custom CDN fails
    const directUrl = `https://raw.githubusercontent.com/${cfg.owner}/${cfg.repo}/${cfg.branch}/${VISITS_FILE_PATH}?v=${cacheBucket}`
    if (directUrl !== rawUrl) {
      const fallbackRes = await fetch(directUrl, { cache: 'no-store' })
      if (fallbackRes.status === 404) return []
      if (fallbackRes.ok) {
        const parsed = await fallbackRes.json()
        return Array.isArray(parsed) ? sortVisits(parsed) : []
      }
    }
    throw new Error(`无法读取旅行足迹数据 (${res.status})`)
  }
  const parsed = await res.json()
  return Array.isArray(parsed) ? sortVisits(parsed) : []
}

interface PendingBlobItem {
  path: string
  base64Content: string
}

async function createBlobsConcurrently(
  cfg: GithubRepoConfig,
  token: string,
  items: PendingBlobItem[],
  concurrency = 4,
  onEachDone?: (done: number, total: number) => void,
): Promise<{ path: string; sha: string }[]> {
  const results: { path: string; sha: string }[] = new Array(items.length)
  let nextIdx = 0
  let doneCount = 0

  async function worker() {
    while (nextIdx < items.length) {
      const cur = nextIdx++
      const item = items[cur]
      const blob = await ghFetch<{ sha: string }>(
        `/repos/${cfg.owner}/${cfg.repo}/git/blobs`,
        token,
        {
          method: 'POST',
          body: JSON.stringify({
            content: item.base64Content,
            encoding: 'base64',
          }),
        },
      )
      results[cur] = { path: item.path, sha: blob.sha }
      doneCount += 1
      onEachDone?.(doneCount, items.length)
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, Math.max(items.length, 1)) }, () => worker())
  await Promise.all(workers)
  return results
}

/**
 * Atomic single-commit updater via GitHub Git Data API.
 * Uploads all photo blobs in parallel, writes updated travel-data/visits.json, and optionally deletes removed paths
 * in ONE clean commit with automatic conflict retry.
 */
async function commitVisitMutation<T>(
  token: string,
  commitMessage: string,
  mutate: (visits: CityVisit[]) => { nextVisits: CityVisit[]; result: T; deletePaths?: string[] },
  uploadedBlobs: { path: string; sha: string }[] = [],
): Promise<T> {
  if (!token) {
    throw new Error('请先点击右上角小锁，输入 GitHub Token 解锁编辑模式')
  }
  const cfg = assertRepoConfigured()

  for (let attempt = 0; attempt < 2; attempt++) {
    const currentVisits = await fetchGithubVisitsRaw(token)
    const { nextVisits, result, deletePaths = [] } = mutate(structuredClone(currentVisits))
    const sorted = sortVisits(nextVisits)
    const jsonBase64 = encodeUtf8Base64(`${JSON.stringify(sorted, null, 2)}\n`)

    // 1. Get branch HEAD commit & base tree
    const refData = await ghFetch<{ object: { sha: string } }>(
      `/repos/${cfg.owner}/${cfg.repo}/git/ref/heads/${encodeURIComponent(cfg.branch)}`,
      token,
    )
    const headCommitSha = refData.object.sha
    const commitData = await ghFetch<{ tree: { sha: string } }>(
      `/repos/${cfg.owner}/${cfg.repo}/git/commits/${headCommitSha}`,
      token,
    )
    const baseTreeSha = commitData.tree.sha

    // 2. Create blob for updated visits.json
    const jsonBlob = await ghFetch<{ sha: string }>(
      `/repos/${cfg.owner}/${cfg.repo}/git/blobs`,
      token,
      {
        method: 'POST',
        body: JSON.stringify({ content: jsonBase64, encoding: 'base64' }),
      },
    )

    // 3. Build tree entries (added blobs + updated JSON + optional deletions)
    const buildTreeEntries = (includeDeletions: boolean) => {
      const entries: Array<{ path: string; mode: '100644'; type: 'blob'; sha: string | null }> = [
        { path: VISITS_FILE_PATH, mode: '100644', type: 'blob', sha: jsonBlob.sha },
        ...uploadedBlobs.map((b) => ({
          path: b.path.replace(/^\/+/, ''),
          mode: '100644' as const,
          type: 'blob' as const,
          sha: b.sha,
        })),
      ]
      if (includeDeletions) {
        for (const p of deletePaths) {
          const clean = p.replace(/^\/+/, '')
          if (clean.startsWith('travel-data/media/')) {
            entries.push({ path: clean, mode: '100644', type: 'blob', sha: null })
          }
        }
      }
      return entries
    }

    let newTree: { sha: string }
    try {
      newTree = await ghFetch<{ sha: string }>(
        `/repos/${cfg.owner}/${cfg.repo}/git/trees`,
        token,
        {
          method: 'POST',
          body: JSON.stringify({
            base_tree: baseTreeSha,
            tree: buildTreeEntries(deletePaths.length > 0),
          }),
        },
      )
    } catch (err: any) {
      // If a deleted media file was already absent on GitHub, retry tree creation without deletions
      if (deletePaths.length > 0 && err?.status === 422) {
        newTree = await ghFetch<{ sha: string }>(
          `/repos/${cfg.owner}/${cfg.repo}/git/trees`,
          token,
          {
            method: 'POST',
            body: JSON.stringify({
              base_tree: baseTreeSha,
              tree: buildTreeEntries(false),
            }),
          },
        )
      } else {
        throw err
      }
    }

    // 4. Create commit
    const newCommit = await ghFetch<{ sha: string }>(
      `/repos/${cfg.owner}/${cfg.repo}/git/commits`,
      token,
      {
        method: 'POST',
        body: JSON.stringify({
          message: commitMessage,
          tree: newTree.sha,
          parents: [headCommitSha],
        }),
      },
    )

    // 5. Fast-forward branch ref (retry once on concurrent push conflict)
    try {
      await ghFetch(
        `/repos/${cfg.owner}/${cfg.repo}/git/refs/heads/${encodeURIComponent(cfg.branch)}`,
        token,
        {
          method: 'PATCH',
          body: JSON.stringify({ sha: newCommit.sha, force: false }),
        },
      )
      return result
    } catch (err: any) {
      if (attempt === 0 && (err?.status === 422 || err?.status === 409)) {
        continue
      }
      throw err
    }
  }

  throw new Error('同步到 GitHub 时发生并发冲突，请稍后重试')
}

export const githubStore = {
  async getVisits(token: string | null, includeUnvisited = false): Promise<CityVisit[]> {
    const all = await fetchGithubVisitsRaw(token)
    return includeUnvisited ? all : all.filter((v) => v.is_visited)
  },

  async getVisit(token: string | null, adcode: string): Promise<CityVisit> {
    const all = await fetchGithubVisitsRaw(token)
    const found = all.find((v) => v.adcode === adcode)
    if (!found) {
      const err = new Error('未找到该城市记录') as Error & { status?: number }
      err.status = 404
      throw err
    }
    return found
  },

  async createOrLightVisit(
    token: string,
    payload: {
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
    },
  ): Promise<CityVisit> {
    const nowIso = new Date().toISOString()
    return commitVisitMutation(token, `feat(travel): 点亮 ${payload.city_name}`, (visits) => {
      const idx = visits.findIndex((v) => v.adcode === payload.adcode)
      const norm = normalizeDate(payload.visit_date, payload.date_precision || 'month')
      const cleanedTags = cleanTags(payload.tags)

      if (idx >= 0) {
        const cur = visits[idx]
        const updated: CityVisit = {
          ...cur,
          city_name: payload.city_name,
          province_name: payload.province_name,
          province_adcode: payload.province_adcode,
          lng: payload.lng,
          lat: payload.lat,
          visit_date: payload.visit_date !== undefined ? norm.visit_date : cur.visit_date,
          date_precision:
            payload.visit_date !== undefined ? norm.date_precision : cur.date_precision,
          sort_order: payload.sort_order ?? cur.sort_order,
          note: payload.note ? payload.note : cur.note,
          tags: cleanedTags.length > 0 ? cleanedTags : cur.tags,
          is_visited: payload.is_visited ?? true,
          updated_at: nowIso,
        }
        visits[idx] = updated
        return { nextVisits: visits, result: updated }
      }

      const created: CityVisit = {
        adcode: payload.adcode,
        city_name: payload.city_name,
        province_name: payload.province_name,
        province_adcode: payload.province_adcode,
        lng: payload.lng,
        lat: payload.lat,
        visit_date: norm.visit_date,
        date_precision: norm.date_precision,
        sort_order: payload.sort_order ?? 0,
        note: payload.note || '',
        tags: cleanedTags,
        is_visited: payload.is_visited ?? true,
        photos: [],
        created_at: nowIso,
        updated_at: nowIso,
      }
      visits.push(created)
      return { nextVisits: visits, result: created }
    })
  },

  async updateVisit(
    token: string,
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
    const nowIso = new Date().toISOString()
    return commitVisitMutation(token, `chore(travel): 更新城市记忆 ${adcode}`, (visits) => {
      const idx = visits.findIndex((v) => v.adcode === adcode)
      if (idx < 0) throw new Error('该城市尚未创建记录')
      const cur = visits[idx]
      const rawDate = payload.visit_date !== undefined ? payload.visit_date : cur.visit_date
      const rawPrec = payload.date_precision !== undefined ? payload.date_precision : cur.date_precision
      const norm = normalizeDate(rawDate, rawPrec || 'month')

      const updated: CityVisit = {
        ...cur,
        visit_date: norm.visit_date,
        date_precision: norm.date_precision,
        sort_order: payload.sort_order ?? cur.sort_order,
        note: payload.note !== undefined ? payload.note : cur.note,
        tags: payload.tags !== undefined ? cleanTags(payload.tags) : cur.tags,
        cover_photo_id:
          payload.cover_photo_id !== undefined ? payload.cover_photo_id : (cur.cover_photo_id ?? null),
        is_visited: payload.is_visited !== undefined ? payload.is_visited : cur.is_visited,
        updated_at: nowIso,
      }
      visits[idx] = updated
      return { nextVisits: visits, result: updated }
    })
  },

  async deleteVisit(
    token: string,
    adcode: string,
    hard = false,
  ): Promise<{ status: string; adcode: string; hard: boolean }> {
    const nowIso = new Date().toISOString()
    const msg = hard ? `chore(travel): 永久清除城市记录 ${adcode}` : `chore(travel): 取消点亮 ${adcode}`
    return commitVisitMutation<{ status: string; adcode: string; hard: boolean }>(token, msg, (visits) => {
      const idx = visits.findIndex((v) => v.adcode === adcode)
      if (idx < 0) throw new Error('该城市记录不存在')

      if (hard) {
        const target = visits[idx]
        const deletePaths: string[] = []
        for (const p of target.photos || []) {
          if (p.file_path) deletePaths.push(p.file_path)
          if (p.thumb_path) deletePaths.push(p.thumb_path)
        }
        visits.splice(idx, 1)
        return {
          nextVisits: visits,
          deletePaths,
          result: { status: 'deleted', adcode, hard: true },
        }
      }

      visits[idx] = { ...visits[idx], is_visited: false, updated_at: nowIso }
      return {
        nextVisits: visits,
        result: { status: 'unlighted', adcode, hard: false },
      }
    })
  },

  async uploadPhotos(
    token: string,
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
    if (!token) throw new Error('请先解锁管理员模式再上传照片')
    if (files.length === 0) throw new Error('请至少选择一张照片')
    if (files.length > 50) throw new Error('单次最多批量上传 50 张照片')

    const cfg = assertRepoConfigured()
    onProgress?.({
      stage: 'compressing',
      completed: 0,
      total: files.length,
      text: `正在并发压缩 ${files.length} 张照片 (WebP)...`,
    })
    const processed = await processImagesConcurrently(files, 3, (done, total) => {
      onProgress?.({
        stage: 'compressing',
        completed: done,
        total,
        text: `正在压缩照片 (${done}/${total})...`,
      })
    })

    // Prepare dual-resolution blobs (large + thumb) for parallel GitHub upload
    const pendingBlobs: PendingBlobItem[] = []
    const nowMs = Date.now()
    const nowIso = new Date(nowMs).toISOString()
    const cleanedPhotoTags = cleanTags(tags)
    const newPhotos: Photo[] = []

    processed.forEach((img, idx) => {
      const largePath = `travel-data/media/large/${img.id}.${img.ext}`
      const thumbPath = `travel-data/media/thumb/${img.id}.${img.ext}`

      pendingBlobs.push({ path: largePath, base64Content: img.largeBase64 })
      pendingBlobs.push({ path: thumbPath, base64Content: img.thumbBase64 })

      // Register instant local preview so photos display in 0ms right after upload
      localPreviewCache.set(largePath, img.largeBlobUrl)
      localPreviewCache.set(thumbPath, img.thumbBlobUrl)

      newPhotos.push({
        id: nowMs * 100 + idx,
        city_adcode: adcode,
        file_path: largePath,
        thumb_path: thumbPath,
        caption: caption.trim().slice(0, 500),
        tags: cleanedPhotoTags,
        taken_at: img.takenAt,
        aspect_ratio: img.aspectRatio,
        created_at: nowIso,
      })
    })

    onProgress?.({
      stage: 'uploading',
      completed: 0,
      total: pendingBlobs.length,
      text: `正在高速并发上传 ${files.length} 张照片到 GitHub...`,
    })

    const uploadedBlobs = await createBlobsConcurrently(
      cfg,
      token,
      pendingBlobs,
      6,
      (done, total) => {
        onProgress?.({
          stage: 'uploading',
          completed: done,
          total,
          text: `正在同步到 GitHub (${Math.min(files.length, Math.ceil(done / 2))}/${files.length})...`,
        })
      },
    )

    onProgress?.({
      stage: 'committing',
      completed: pendingBlobs.length,
      total: pendingBlobs.length,
      text: '正在保存城市记忆与封面...',
    })

    return commitVisitMutation(
      token,
      `feat(travel): 城市 ${adcode} 批量上传 ${files.length} 张照片`,
      (visits) => {
        const idx = visits.findIndex((v) => v.adcode === adcode)
        if (idx < 0) throw new Error('请先点亮该城市后再上传照片')
        const cur = visits[idx]
        const nextCoverId = setAsCover
          ? newPhotos[0].id
          : cur.cover_photo_id ?? (cur.photos.length === 0 ? newPhotos[0].id : null)
        visits[idx] = {
          ...cur,
          cover_photo_id: nextCoverId,
          photos: [...(cur.photos || []), ...newPhotos],
          updated_at: nowIso,
        }
        return { nextVisits: visits, result: newPhotos }
      },
      uploadedBlobs,
    )
  },

  async getAllPhotos(token: string | null, cityAdcode?: string): Promise<PhotoWithCity[]> {
    const visits = await fetchGithubVisitsRaw(token)
    const out: PhotoWithCity[] = []
    for (const v of visits) {
      if (!v.is_visited) continue
      if (cityAdcode && v.adcode !== cityAdcode) continue
      for (const p of v.photos || []) {
        out.push({
          ...p,
          city_name: v.city_name,
          province_name: v.province_name,
          visit_date: v.visit_date,
          date_precision: v.date_precision || 'month',
          city_note: v.note || '',
          city_tags: v.tags || [],
        })
      }
    }
    return out.sort((a, b) => b.id - a.id)
  },

  async updatePhoto(
    token: string,
    photoId: number,
    payload: { caption?: string; tags?: string[]; taken_at?: string | null },
  ): Promise<Photo> {
    const nowIso = new Date().toISOString()
    return commitVisitMutation(token, `chore(travel): 更新照片信息 #${photoId}`, (visits) => {
      for (const v of visits) {
        const pIdx = (v.photos || []).findIndex((p) => p.id === photoId)
        if (pIdx >= 0) {
          const cur = v.photos[pIdx]
          const updated: Photo = {
            ...cur,
            caption: payload.caption !== undefined ? payload.caption.trim() : cur.caption,
            tags: payload.tags !== undefined ? cleanTags(payload.tags) : (cur.tags || []),
            taken_at: payload.taken_at !== undefined ? payload.taken_at : cur.taken_at,
          }
          v.photos[pIdx] = updated
          v.updated_at = nowIso
          return { nextVisits: visits, result: updated }
        }
      }
      throw new Error('照片不存在')
    })
  },

  async deletePhoto(token: string, photoId: number): Promise<{ status: string; id: number }> {
    const nowIso = new Date().toISOString()
    return commitVisitMutation(token, `chore(travel): 删除照片 #${photoId}`, (visits) => {
      for (const v of visits) {
        const pIdx = (v.photos || []).findIndex((p) => p.id === photoId)
        if (pIdx >= 0) {
          const [removed] = v.photos.splice(pIdx, 1)
          // If the cover photo was deleted, fall back cleanly to first remaining photo or null
          if (v.cover_photo_id === photoId) {
            v.cover_photo_id = v.photos.length > 0 ? v.photos[0].id : null
          }
          v.updated_at = nowIso
          const deletePaths: string[] = []
          if (removed.file_path) deletePaths.push(removed.file_path)
          if (removed.thumb_path) deletePaths.push(removed.thumb_path)
          return {
            nextVisits: visits,
            deletePaths,
            result: { status: 'deleted', id: photoId },
          }
        }
      }
      throw new Error('照片不存在')
    })
  },
}
