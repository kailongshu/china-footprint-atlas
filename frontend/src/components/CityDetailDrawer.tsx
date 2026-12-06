import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import {
  ArrowLeft,
  Calendar,
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Image as ImageIcon,
  ImagePlus,
  Loader2,
  Lock,
  MapPin,
  Plus,
  Save,
  Sparkles,
  Star,
  Tag,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import type { CityVisit, Photo } from '../types'
import type { SearchableCity } from '../data/geo'
import { api, ApiError, formatVisitDate, resolveMediaUrl } from '../api/client'
import { PRESET_PHOTO_TAGS } from '../utils/photoHelpers'

interface CityDetailDrawerProps {
  city: SearchableCity
  visit: CityVisit | null
  isAdmin: boolean
  onBack: () => void
  onRequireLogin: () => void
  onVisitChanged: () => Promise<void>
}

interface QueuedFile {
  key: string
  file: File
  previewUrl: string
}

const IMAGE_EXT_RE = /\.(jpe?g|png|webp|gif|heic|heif|bmp|avif)$/i

function isImageFile(f: File): boolean {
  return f.type.startsWith('image/') || IMAGE_EXT_RE.test(f.name) || !f.type
}

export function CityDetailDrawer({
  city,
  visit,
  isAdmin,
  onBack,
  onRequireLogin,
  onVisitChanged,
}: CityDetailDrawerProps) {
  const [datePrecision, setDatePrecision] = useState<'month' | 'day'>('month')
  const [dateInput, setDateInput] = useState('')
  const [note, setNote] = useState('')
  const [tags, setTags] = useState<string[]>([])
  const [tagDraft, setTagDraft] = useState('')
  const [photos, setPhotos] = useState<Photo[]>([])
  const [coverPhotoId, setCoverPhotoId] = useState<number | null>(null)
  const [isVisited, setIsVisited] = useState(false)

  // Batch upload queue + preset photo tags
  const [queuedFiles, setQueuedFiles] = useState<QueuedFile[]>([])
  const [batchTags, setBatchTags] = useState<string[]>([])
  const [batchTagDraft, setBatchTagDraft] = useState('')

  // Photo category filter + per-photo editing
  const [activePhotoTag, setActivePhotoTag] = useState<string>('ALL')
  const [editingPhotoId, setEditingPhotoId] = useState<number | null>(null)
  const [captionDraft, setCaptionDraft] = useState('')
  const [photoTagsDraft, setPhotoTagsDraft] = useState<string[]>([])
  const [photoTagInput, setPhotoTagInput] = useState('')

  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [uploadProgress, setUploadProgress] = useState<{ pct: number; text: string } | null>(null)
  const [dragActive, setDragActive] = useState(false)
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)
  const [confirmHardDelete, setConfirmHardDelete] = useState(false)
  const [lightboxPhotoId, setLightboxPhotoId] = useState<number | null>(null)

  const coverInputRef = useRef<HTMLInputElement | null>(null)

  // Cleanup queued preview URLs on unmount or city switch
  const clearQueue = () => {
    setQueuedFiles((prev) => {
      prev.forEach((item) => URL.revokeObjectURL(item.previewUrl))
      return []
    })
  }

  useEffect(() => {
    let cancelled = false
    setFeedback(null)
    setConfirmHardDelete(false)
    setEditingPhotoId(null)
    setLightboxPhotoId(null)
    setActivePhotoTag('ALL')
    setBatchTags([])
    setBatchTagDraft('')
    clearQueue()

    function applyVisit(v: CityVisit | null) {
      if (!v) {
        setIsVisited(false)
        setDatePrecision('month')
        setDateInput('')
        setNote('')
        setTags([])
        setPhotos([])
        setCoverPhotoId(null)
        return
      }
      setIsVisited(Boolean(v.is_visited))
      const prec = v.date_precision === 'day' ? 'day' : 'month'
      setDatePrecision(prec)
      if (v.visit_date) {
        setDateInput(prec === 'month' ? v.visit_date.slice(0, 7) : v.visit_date.slice(0, 10))
      } else {
        setDateInput('')
      }
      setNote(v.note || '')
      setTags(v.tags || [])
      setPhotos((v.photos || []).map((p) => ({ ...p, tags: p.tags || [] })))
      setCoverPhotoId(v.cover_photo_id ?? null)
    }

    if (visit) {
      applyVisit(visit)
    } else {
      applyVisit(null)
      api
        .getVisit(city.adcode)
        .then((existing) => {
          if (!cancelled) applyVisit(existing)
        })
        .catch(() => {
          // 404 expected for never-visited city
        })
    }

    return () => {
      cancelled = true
    }
  }, [city.adcode, visit])

  // Separate top cover photo and below "other photos"
  const coverPhoto = useMemo(() => {
    if (photos.length === 0) return null
    if (coverPhotoId != null) {
      const match = photos.find((p) => p.id === coverPhotoId)
      if (match) return match
    }
    return photos[0]
  }, [photos, coverPhotoId])

  const otherPhotos = useMemo(() => {
    if (!coverPhoto) return photos
    return photos.filter((p) => p.id !== coverPhoto.id)
  }, [photos, coverPhoto])

  // Compute dynamic category counts from otherPhotos (and show untagged count if mixed)
  const photoTagStats = useMemo(() => {
    const counts = new Map<string, number>()
    let untagged = 0
    for (const p of otherPhotos) {
      const pTags = p.tags || []
      if (pTags.length === 0) {
        untagged += 1
      } else {
        for (const t of pTags) {
          counts.set(t, (counts.get(t) || 0) + 1)
        }
      }
    }
    const items = Array.from(counts.entries()).sort((a, b) => b[1] - a[1])
    return { items, untagged }
  }, [otherPhotos])

  const filteredOtherPhotos = useMemo(() => {
    if (activePhotoTag === 'ALL') return otherPhotos
    if (activePhotoTag === '__UNTAGGED__') {
      return otherPhotos.filter((p) => !p.tags || p.tags.length === 0)
    }
    return otherPhotos.filter((p) => (p.tags || []).includes(activePhotoTag))
  }, [otherPhotos, activePhotoTag])

  // Lightbox ordered list: cover first, then filtered other photos
  const lightboxList = useMemo(() => {
    const list: Photo[] = []
    if (coverPhoto) list.push(coverPhoto)
    for (const p of filteredOtherPhotos) {
      if (!coverPhoto || p.id !== coverPhoto.id) list.push(p)
    }
    return list
  }, [coverPhoto, filteredOtherPhotos])

  const lightboxIndex = useMemo(
    () => (lightboxPhotoId === null ? -1 : lightboxList.findIndex((p) => p.id === lightboxPhotoId)),
    [lightboxPhotoId, lightboxList],
  )
  const lightboxPhoto = lightboxIndex >= 0 ? lightboxList[lightboxIndex] : null

  useEffect(() => {
    if (lightboxPhotoId === null) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxPhotoId(null)
      if (e.key === 'ArrowRight' && lightboxList.length > 1) {
        const nextIdx = (lightboxIndex + 1) % lightboxList.length
        setLightboxPhotoId(lightboxList[nextIdx].id)
      }
      if (e.key === 'ArrowLeft' && lightboxList.length > 1) {
        const prevIdx = (lightboxIndex - 1 + lightboxList.length) % lightboxList.length
        setLightboxPhotoId(lightboxList[prevIdx].id)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [lightboxPhotoId, lightboxIndex, lightboxList])

  function showToast(type: 'ok' | 'err', text: string) {
    setFeedback({ type, text })
    window.setTimeout(() => {
      setFeedback((cur) => (cur?.text === text ? null : cur))
    }, 3400)
  }

  function handlePrecisionSwitch(next: 'month' | 'day') {
    setDatePrecision(next)
    if (!dateInput) return
    if (next === 'month' && dateInput.length >= 7) {
      setDateInput(dateInput.slice(0, 7))
    } else if (next === 'day' && dateInput.length === 7) {
      setDateInput(`${dateInput}-01`)
    }
  }

  async function ensureCityLighted(): Promise<void> {
    if (isVisited) return
    const now = new Date()
    const fallbackMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
    await api.createOrLightVisit({
      adcode: city.adcode,
      city_name: city.name,
      province_name: city.province,
      province_adcode: city.provinceAdcode,
      lng: city.lng,
      lat: city.lat,
      visit_date: dateInput || fallbackMonth,
      date_precision: dateInput ? datePrecision : 'month',
      note,
      tags,
      is_visited: true,
    })
    setIsVisited(true)
    if (!dateInput) setDateInput(fallbackMonth)
  }

  async function handleToggleLight() {
    if (!isAdmin) {
      onRequireLogin()
      return
    }
    setSaving(true)
    try {
      if (!isVisited) {
        const now = new Date()
        const fallbackMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
        const targetDate = dateInput || fallbackMonth
        const created = await api.createOrLightVisit({
          adcode: city.adcode,
          city_name: city.name,
          province_name: city.province,
          province_adcode: city.provinceAdcode,
          lng: city.lng,
          lat: city.lat,
          visit_date: targetDate,
          date_precision: dateInput ? datePrecision : 'month',
          note,
          tags,
          is_visited: true,
        })
        setIsVisited(true)
        if (!dateInput && created.visit_date) {
          setDateInput(created.visit_date.slice(0, 7))
          setDatePrecision('month')
        }
        setPhotos((created.photos || []).map((p) => ({ ...p, tags: p.tags || [] })))
        setCoverPhotoId(created.cover_photo_id ?? null)
        await onVisitChanged()
        showToast('ok', `已点亮 ${city.name}`)
      } else {
        await api.deleteVisit(city.adcode, false)
        setIsVisited(false)
        await onVisitChanged()
        showToast('ok', '已取消点亮（游记与照片已安全保留，再次点亮即可恢复）')
      }
    } catch (err) {
      showToast('err', err instanceof ApiError ? err.message : '操作失败')
    } finally {
      setSaving(false)
    }
  }

  async function handleSaveDetails() {
    if (!isAdmin) {
      onRequireLogin()
      return
    }
    setSaving(true)
    try {
      const normalizedDate = dateInput.trim() || null
      if (!isVisited) {
        await api.createOrLightVisit({
          adcode: city.adcode,
          city_name: city.name,
          province_name: city.province,
          province_adcode: city.provinceAdcode,
          lng: city.lng,
          lat: city.lat,
          visit_date: normalizedDate,
          date_precision: datePrecision,
          note,
          tags,
          is_visited: true,
        })
        setIsVisited(true)
      } else {
        await api.updateVisit(city.adcode, {
          visit_date: normalizedDate,
          date_precision: datePrecision,
          note,
          tags,
          cover_photo_id: coverPhotoId,
          is_visited: true,
        })
      }
      await onVisitChanged()
      showToast('ok', '城市记忆已保存')
    } catch (err) {
      showToast('err', err instanceof ApiError ? err.message : '保存失败')
    } finally {
      setSaving(false)
    }
  }

  async function handleHardDelete() {
    if (!isAdmin) return
    setSaving(true)
    try {
      await api.deleteVisit(city.adcode, true)
      setIsVisited(false)
      setDateInput('')
      setNote('')
      setTags([])
      setPhotos([])
      setCoverPhotoId(null)
      setConfirmHardDelete(false)
      await onVisitChanged()
      showToast('ok', '已永久清除该城市的记录与照片')
    } catch (err) {
      showToast('err', err instanceof ApiError ? err.message : '清除失败')
    } finally {
      setSaving(false)
    }
  }

  function handleAddCityTag(raw?: string) {
    const val = (raw ?? tagDraft).trim().replace(/^#+/, '').trim()
    if (!val) return
    if (!tags.includes(val) && tags.length < 20) {
      setTags([...tags, val])
    }
    setTagDraft('')
  }

  function toggleBatchTag(t: string) {
    setBatchTags((prev) => (prev.includes(t) ? prev.filter((x) => x !== t) : [...prev, t]))
  }

  function addCustomBatchTag() {
    const val = batchTagDraft.trim().replace(/^#+/, '').trim()
    if (!val) return
    if (!batchTags.includes(val) && batchTags.length < 12) {
      setBatchTags([...batchTags, val])
    }
    setBatchTagDraft('')
  }

  // Enqueue files for batch upload (supports appending multiple selections before uploading!)
  function enqueueFiles(fileList: FileList | File[]) {
    if (!isAdmin) {
      onRequireLogin()
      return
    }
    const valid = Array.from(fileList).filter(isImageFile)
    if (valid.length === 0) {
      showToast('err', '请选择图片文件（JPG / PNG / WebP / HEIC）')
      return
    }
    setQueuedFiles((prev) => {
      const remainingSlots = Math.max(0, 50 - prev.length)
      const accepted = valid.slice(0, remainingSlots)
      if (valid.length > remainingSlots) {
        showToast('err', '单批最多支持 50 张，已自动截取前 50 张')
      }
      const added: QueuedFile[] = accepted.map((file, idx) => ({
        key: `${Date.now()}-${idx}-${file.name}-${file.size}`,
        file,
        previewUrl: URL.createObjectURL(file),
      }))
      return [...prev, ...added]
    })
  }

  function removeQueuedItem(key: string) {
    setQueuedFiles((prev) => {
      const target = prev.find((x) => x.key === key)
      if (target) URL.revokeObjectURL(target.previewUrl)
      return prev.filter((x) => x.key !== key)
    })
  }

  // Upload entire queued batch in one high-speed atomic commit
  async function handleStartBatchUpload() {
    if (!isAdmin) {
      onRequireLogin()
      return
    }
    if (queuedFiles.length === 0) return
    setUploading(true)
    setUploadProgress({ pct: 5, text: `准备批量处理 ${queuedFiles.length} 张照片...` })
    try {
      await ensureCityLighted()
      const files = queuedFiles.map((q) => q.file)
      const created = await api.uploadPhotos(city.adcode, files, {
        tags: batchTags,
        setAsCover: false,
        onProgress: (p) => {
          const stageBase = p.stage === 'compressing' ? 5 : p.stage === 'uploading' ? 40 : 92
          const stageSpan = p.stage === 'compressing' ? 35 : p.stage === 'uploading' ? 50 : 8
          const ratio = p.total > 0 ? p.completed / p.total : 1
          const pct = Math.min(99, Math.round(stageBase + ratio * stageSpan))
          setUploadProgress({ pct, text: p.text })
        },
      })
      const normalized = created.map((p) => ({ ...p, tags: p.tags || [] }))
      setPhotos((prev) => {
        const next = [...prev, ...normalized]
        if (coverPhotoId == null && prev.length === 0 && normalized.length > 0) {
          setCoverPhotoId(normalized[0].id)
        }
        return next
      })
      clearQueue()
      await onVisitChanged()
      showToast(
        'ok',
        `已高速批量上传 ${created.length} 张照片${batchTags.length ? `（分类：${batchTags.map((t) => `#${t}`).join(' ')}）` : ''}`,
      )
    } catch (err) {
      showToast('err', err instanceof ApiError ? err.message : '批量上传失败')
    } finally {
      setUploading(false)
      setUploadProgress(null)
    }
  }

  // Direct cover upload (1 click -> uploads photo & immediately sets it as city hero cover)
  async function handleDirectCoverUpload(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return
    if (!isAdmin) {
      onRequireLogin()
      return
    }
    const file = Array.from(fileList).find(isImageFile)
    if (!file) {
      showToast('err', '请选择有效的图片作为城市封面')
      return
    }
    setUploading(true)
    setUploadProgress({ pct: 15, text: '正在压缩并上传城市封面...' })
    try {
      await ensureCityLighted()
      const created = await api.uploadPhotos(city.adcode, [file], {
        tags: ['封面'],
        setAsCover: true,
        onProgress: (p) => {
          const pct = p.stage === 'compressing' ? 35 : p.stage === 'uploading' ? 75 : 95
          setUploadProgress({ pct, text: p.text })
        },
      })
      if (created.length > 0) {
        const newCover = { ...created[0], tags: created[0].tags || [] }
        setPhotos((prev) => [...prev, newCover])
        setCoverPhotoId(newCover.id)
        await onVisitChanged()
        showToast('ok', `已更新 ${city.name} 城市封面`)
      }
    } catch (err) {
      showToast('err', err instanceof ApiError ? err.message : '封面上传失败')
    } finally {
      setUploading(false)
      setUploadProgress(null)
    }
  }

  async function handleSetAsCover(photoId: number) {
    if (!isAdmin) {
      onRequireLogin()
      return
    }
    setSaving(true)
    try {
      await api.updateVisit(city.adcode, { cover_photo_id: photoId })
      setCoverPhotoId(photoId)
      await onVisitChanged()
      showToast('ok', '已设为本城封面，原封面已移至下方照片墙')
    } catch (err) {
      showToast('err', err instanceof ApiError ? err.message : '设置封面失败')
    } finally {
      setSaving(false)
    }
  }

  function startEditPhoto(photo: Photo) {
    setEditingPhotoId(photo.id)
    setCaptionDraft(photo.caption || '')
    setPhotoTagsDraft([...(photo.tags || [])])
    setPhotoTagInput('')
  }

  function togglePhotoDraftTag(t: string) {
    setPhotoTagsDraft((prev) => (prev.includes(t) ? prev.filter((x) => x !== t) : [...prev, t]))
  }

  function addCustomPhotoDraftTag() {
    const val = photoTagInput.trim().replace(/^#+/, '').trim()
    if (!val) return
    if (!photoTagsDraft.includes(val) && photoTagsDraft.length < 12) {
      setPhotoTagsDraft([...photoTagsDraft, val])
    }
    setPhotoTagInput('')
  }

  async function handleSavePhotoMeta(photoId: number) {
    setSaving(true)
    try {
      const updated = await api.updatePhoto(photoId, {
        caption: captionDraft,
        tags: photoTagsDraft,
      })
      setPhotos((prev) =>
        prev.map((p) => (p.id === photoId ? { ...updated, tags: updated.tags || [] } : p)),
      )
      setEditingPhotoId(null)
      await onVisitChanged()
      showToast('ok', '照片配文与分类标签已更新')
    } catch (err) {
      showToast('err', err instanceof ApiError ? err.message : '更新照片信息失败')
    } finally {
      setSaving(false)
    }
  }

  async function handleDeletePhoto(photoId: number) {
    try {
      await api.deletePhoto(photoId)
      setPhotos((prev) => {
        const next = prev.filter((p) => p.id !== photoId)
        if (coverPhotoId === photoId) {
          setCoverPhotoId(next.length > 0 ? next[0].id : null)
        }
        return next
      })
      if (editingPhotoId === photoId) setEditingPhotoId(null)
      await onVisitChanged()
      showToast('ok', '照片已删除')
    } catch (err) {
      showToast('err', err instanceof ApiError ? err.message : '删除失败')
    }
  }

  function onDrop(e: DragEvent<HTMLElement>) {
    e.preventDefault()
    setDragActive(false)
    if (e.dataTransfer.files?.length) {
      enqueueFiles(e.dataTransfer.files)
    }
  }

  return (
    <div className="h-full flex flex-col min-h-0">
      {/* Hidden native input for single cover upload */}
      <input
        ref={coverInputRef}
        type="file"
        accept="image/*"
        className="sr-only"
        onChange={(e) => {
          void handleDirectCoverUpload(e.target.files)
          e.target.value = ''
        }}
      />

      {/* Drawer top bar */}
      <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-sky-200/15 shrink-0">
        <button
          onClick={onBack}
          className="flex items-center gap-1.5 text-xs text-sky-200 hover:text-white transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>返回列表</span>
        </button>

        <span className="text-[11px] font-mono text-sky-300/60">
          {city.lng.toFixed(2)}°E, {city.lat.toFixed(2)}°N
        </span>
      </div>

      {/* Scrollable body */}
      <div className="flex-1 overflow-y-auto custom-scroll py-3 pr-1 space-y-4">
        {/* ================= 1. TOP CITY COVER HERO ================= */}
        <div className="relative rounded-2xl overflow-hidden border border-sky-200/25 bg-[#071324]/60 shadow-[0_8px_24px_rgba(2,10,24,0.4)]">
          <div className="relative aspect-[16/10] w-full overflow-hidden">
            {coverPhoto ? (
              <img
                src={resolveMediaUrl(coverPhoto.file_path)}
                alt={coverPhoto.caption || `${city.name}封面`}
                onClick={() => setLightboxPhotoId(coverPhoto.id)}
                className="w-full h-full object-cover cursor-pointer hover:scale-[1.03] transition-transform duration-500"
              />
            ) : (
              <div className="w-full h-full bg-gradient-to-br from-[#0c203c] via-[#0a182d] to-[#07101d] flex flex-col items-center justify-center gap-2 text-sky-300/60">
                <ImageIcon className="w-7 h-7 text-sky-400/50" />
                {isAdmin ? (
                  <button
                    type="button"
                    disabled={uploading}
                    onClick={() => coverInputRef.current?.click()}
                    className="px-3 py-1 rounded-full text-[11px] bg-sky-400/20 hover:bg-sky-400/30 border border-sky-300/40 text-sky-100 transition-colors"
                  >
                    + 上传城市封面图
                  </button>
                ) : (
                  <span className="text-[11px]">暂未设置城市封面</span>
                )}
              </div>
            )}

            {/* Subtle top/bottom vignette for legible overlay */}
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#050e1c]/90 via-[#050e1c]/20 to-[#050e1c]/35" />

            {/* Top-left cover badge */}
            <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5">
              {coverPhoto && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium bg-[#061122]/70 border border-cyan-300/45 text-cyan-200 backdrop-blur-sm">
                  <Star className="w-2.5 h-2.5 fill-cyan-300 text-cyan-300" />
                  封面
                </span>
              )}
              {photos.length > 0 && (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-[#061122]/65 border border-sky-200/20 text-sky-100/90 backdrop-blur-sm">
                  共 {photos.length} 图
                </span>
              )}
            </div>

            {/* Top-right action buttons */}
            <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5">
              {isAdmin && (
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => coverInputRef.current?.click()}
                  title="直接上传一张新图作为封面"
                  className="flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-medium bg-[#061122]/75 hover:bg-sky-400/30 border border-sky-200/35 text-sky-50 backdrop-blur-sm transition-colors"
                >
                  <Camera className="w-3 h-3 text-cyan-300" />
                  <span>{coverPhoto ? '换封面' : '传封面'}</span>
                </button>
              )}

              {isAdmin ? (
                <button
                  type="button"
                  onClick={handleToggleLight}
                  disabled={saving}
                  className={`flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-medium border backdrop-blur-sm transition-all ${
                    isVisited
                      ? 'bg-cyan-400/25 border-cyan-300/60 text-cyan-50 hover:bg-sky-400/25'
                      : 'bg-gradient-to-r from-sky-300 to-cyan-300 border-transparent text-slate-950 shadow-glow-sky'
                  }`}
                >
                  <Sparkles className="w-3 h-3" />
                  <span>{isVisited ? '已点亮' : '点亮'}</span>
                </button>
              ) : (
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[10px] border backdrop-blur-sm ${
                    isVisited
                      ? 'bg-cyan-400/20 border-cyan-300/45 text-cyan-100'
                      : 'bg-[#061122]/70 border-sky-200/20 text-sky-300/75'
                  }`}
                >
                  {isVisited ? '✦ 已点亮' : '未点亮'}
                </span>
              )}
            </div>

            {/* Bottom overlay: city title + province + visit date */}
            <div className="pointer-events-none absolute inset-x-3 bottom-2.5 flex items-end justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <MapPin
                    className={`w-4 h-4 shrink-0 ${isVisited ? 'text-cyan-300' : 'text-sky-300/60'}`}
                  />
                  <h3 className="text-lg font-bold text-white tracking-wide drop-shadow truncate">
                    {city.name}
                  </h3>
                </div>
                <p className="text-[11px] text-sky-200/80 truncate">
                  {city.province}
                  {city.fullName !== city.name ? ` · ${city.fullName}` : ''}
                </p>
              </div>

              {isVisited && (
                <span className="shrink-0 flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono bg-[#061122]/65 border border-sky-200/20 text-sky-100">
                  <Calendar className="w-2.5 h-2.5 text-cyan-300" />
                  {formatVisitDate(visit?.visit_date || (dateInput || null), datePrecision, '.')}
                </span>
              )}
            </div>
          </div>

          {/* Optional cover caption & quick edit bar */}
          {coverPhoto && (coverPhoto.caption || (coverPhoto.tags && coverPhoto.tags.length > 0) || isAdmin) && (
            <div className="px-3 py-2 bg-[#071324]/55 border-t border-sky-200/12 flex items-center justify-between gap-2 text-[11px]">
              <div className="min-w-0 flex items-center gap-1.5 flex-wrap">
                {coverPhoto.caption && (
                  <span className="text-sky-100/90 truncate max-w-[180px]">{coverPhoto.caption}</span>
                )}
                {(coverPhoto.tags || []).map((t) => (
                  <span
                    key={t}
                    className="px-1.5 py-0.5 rounded-full text-[10px] bg-sky-400/15 border border-sky-300/25 text-sky-200"
                  >
                    #{t}
                  </span>
                ))}
                {!coverPhoto.caption && !(coverPhoto.tags && coverPhoto.tags.length) && isAdmin && (
                  <span className="text-sky-300/50">城市封面图</span>
                )}
              </div>
              {isAdmin && (
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => startEditPhoto(coverPhoto)}
                    className="text-cyan-300/90 hover:text-cyan-200"
                  >
                    编辑
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeletePhoto(coverPhoto.id)}
                    className="text-rose-300/80 hover:text-rose-200"
                  >
                    删除
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Inline editor when editing the cover photo itself */}
          {isAdmin && coverPhoto && editingPhotoId === coverPhoto.id && (
            <div className="p-3 bg-[#071324]/80 border-t border-cyan-300/25 space-y-2.5">
              <input
                type="text"
                autoFocus
                value={captionDraft}
                onChange={(e) => setCaptionDraft(e.target.value)}
                placeholder="编辑封面照片配文..."
                className="w-full px-2.5 py-1.5 rounded-lg bg-[#0b1b32] border border-sky-300/35 text-xs text-sky-50 focus:outline-none"
              />
              <div className="flex flex-wrap gap-1">
                {PRESET_PHOTO_TAGS.map((t) => {
                  const on = photoTagsDraft.includes(t)
                  return (
                    <button
                      key={t}
                      type="button"
                      onClick={() => togglePhotoDraftTag(t)}
                      className={`px-2 py-0.5 rounded-full text-[10px] border transition-colors ${
                        on
                          ? 'bg-cyan-400/25 border-cyan-300/70 text-cyan-100'
                          : 'bg-sky-400/10 border-sky-300/20 text-sky-200/75 hover:border-sky-300/45'
                      }`}
                    >
                      #{t}
                    </button>
                  )
                })}
              </div>
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={photoTagInput}
                  onChange={(e) => setPhotoTagInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      addCustomPhotoDraftTag()
                    }
                  }}
                  placeholder="自定义照片标签..."
                  className="flex-1 min-w-0 px-2 py-1 rounded-lg bg-[#0b1b32] border border-sky-300/25 text-[11px] text-sky-50 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={addCustomPhotoDraftTag}
                  className="px-2 py-1 rounded-lg bg-sky-400/20 text-[11px] text-sky-100"
                >
                  加标签
                </button>
              </div>
              {photoTagsDraft.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {photoTagsDraft.map((t) => (
                    <span
                      key={t}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] bg-cyan-400/20 border border-cyan-300/45 text-cyan-100"
                    >
                      #{t}
                      <button type="button" onClick={() => togglePhotoDraftTag(t)}>
                        <X className="w-2.5 h-2.5" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingPhotoId(null)}
                  className="px-2.5 py-1 rounded-lg text-[11px] text-sky-300 hover:bg-sky-400/10"
                >
                  取消
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSavePhotoMeta(coverPhoto.id)}
                  className="px-3 py-1 rounded-lg text-[11px] font-medium bg-cyan-300 text-slate-950"
                >
                  保存封面信息
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Upload progress bar */}
        {uploading && uploadProgress && (
          <div className="rounded-xl bg-[#071324]/70 border border-cyan-300/35 p-3 space-y-2">
            <div className="flex items-center justify-between text-xs text-cyan-100">
              <span className="flex items-center gap-1.5 truncate">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-300 shrink-0" />
                <span className="truncate">{uploadProgress.text}</span>
              </span>
              <span className="font-mono text-[11px] text-cyan-300 shrink-0">
                {uploadProgress.pct}%
              </span>
            </div>
            <div className="h-1.5 rounded-full bg-sky-950 overflow-hidden">
              <div
                style={{ width: `${uploadProgress.pct}%` }}
                className="h-full rounded-full bg-gradient-to-r from-sky-400 to-cyan-300 transition-all duration-200"
              />
            </div>
          </div>
        )}

        {/* Inline feedback banner */}
        {feedback && (
          <div
            className={`px-3 py-2 rounded-xl text-xs border ${
              feedback.type === 'ok'
                ? 'bg-cyan-400/15 border-cyan-300/40 text-cyan-100'
                : 'bg-rose-500/15 border-rose-400/35 text-rose-200'
            }`}
          >
            {feedback.text}
          </div>
        )}

        {/* ================= 2. CITY NOTE & METADATA ================= */}
        {!isAdmin ? (
          !isVisited ? (
            <div className="rounded-2xl bg-[#071324]/45 border border-sky-200/18 p-4 text-center space-y-2.5">
              <p className="text-xs text-sky-200/80 leading-relaxed">
                这座城市尚未留下足迹。解锁编辑模式后即可上传封面、批量传照片并分类管理。
              </p>
              <button
                onClick={onRequireLogin}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs bg-sky-400/20 hover:bg-sky-400/30 border border-sky-300/35 text-sky-50 transition-colors"
              >
                <Lock className="w-3.5 h-3.5 text-sky-300" />
                解锁编辑模式
              </button>
            </div>
          ) : (
            <div className="space-y-2.5">
              {note && (
                <div className="rounded-xl bg-[#071324]/38 border border-sky-200/18 p-3 text-xs leading-6 text-sky-50/95 whitespace-pre-wrap">
                  {note}
                </div>
              )}
              {tags.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {tags.map((t) => (
                    <span
                      key={t}
                      className="px-2.5 py-0.5 rounded-full text-[11px] bg-sky-400/15 border border-sky-300/25 text-sky-100"
                    >
                      #{t}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )
        ) : (
          /* Admin city metadata form */
          <div className="space-y-3 rounded-2xl bg-[#071324]/32 border border-sky-200/16 p-3">
            {/* Visit Date with month/day toggle */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs text-sky-100/90 flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-sky-400" />
                  到访时间
                </label>
                <div className="flex items-center gap-1 text-[10px]">
                  <button
                    type="button"
                    onClick={() => handlePrecisionSwitch('month')}
                    className={`px-2 py-0.5 rounded ${
                      datePrecision === 'month'
                        ? 'bg-sky-400/25 text-sky-100'
                        : 'text-sky-300/65 hover:text-sky-100'
                    }`}
                  >
                    年月
                  </button>
                  <button
                    type="button"
                    onClick={() => handlePrecisionSwitch('day')}
                    className={`px-2 py-0.5 rounded ${
                      datePrecision === 'day'
                        ? 'bg-sky-400/25 text-sky-100'
                        : 'text-sky-300/65 hover:text-sky-100'
                    }`}
                  >
                    具体日期
                  </button>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type={datePrecision === 'month' ? 'month' : 'date'}
                  value={dateInput}
                  onChange={(e) => setDateInput(e.target.value)}
                  className="flex-1 px-3 py-1.5 rounded-xl bg-[#071324]/50 border border-sky-200/22 focus:border-sky-300/70 focus:outline-none text-xs text-sky-50"
                />
                {dateInput && (
                  <button
                    type="button"
                    onClick={() => setDateInput('')}
                    title="清空日期"
                    className="p-1.5 rounded-xl bg-[#071324]/50 border border-sky-200/20 text-sky-300/70 hover:text-sky-100"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Travel note */}
            <div className="space-y-1">
              <label className="text-xs text-sky-100/90">城市游记</label>
              <textarea
                rows={3}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="写下这座城市的风、光影、偶遇与味道..."
                className="w-full px-3 py-2 rounded-xl bg-[#071324]/50 border border-sky-200/22 focus:border-sky-300/70 focus:outline-none text-xs leading-relaxed text-sky-50 placeholder:text-sky-200/45 resize-none"
              />
            </div>

            {/* City tags */}
            <div className="space-y-1.5">
              <label className="text-xs text-sky-100/90">城市标签</label>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={tagDraft}
                  onChange={(e) => setTagDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      handleAddCityTag()
                    }
                  }}
                  placeholder="输入城市标签回车，如 橘子洲"
                  className="flex-1 px-3 py-1.5 rounded-xl bg-[#071324]/50 border border-sky-200/22 focus:border-sky-300/70 focus:outline-none text-xs text-sky-50 placeholder:text-sky-200/45"
                />
                <button
                  type="button"
                  onClick={() => handleAddCityTag()}
                  className="px-2.5 py-1.5 rounded-xl bg-sky-400/20 hover:bg-sky-400/30 border border-sky-300/35 text-sky-100 text-xs flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                  添加
                </button>
              </div>
              {tags.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {tags.map((t) => (
                    <span
                      key={t}
                      className="inline-flex items-center gap-1 pl-2 pr-1.5 py-0.5 rounded-full text-[11px] bg-sky-400/15 border border-sky-300/30 text-sky-100"
                    >
                      #{t}
                      <button
                        type="button"
                        onClick={() => setTags(tags.filter((x) => x !== t))}
                        className="p-0.5 rounded-full hover:bg-sky-300/25 text-sky-300"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={handleSaveDetails}
              disabled={saving}
              className="w-full py-2 rounded-xl text-xs font-semibold text-slate-950 bg-gradient-to-r from-sky-300 to-cyan-300 hover:brightness-110 disabled:opacity-50 flex items-center justify-center gap-1.5 shadow-glow-sky transition-all"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              <span>{isVisited ? '保存游记与标签' : '保存并点亮该城市'}</span>
            </button>
          </div>
        )}

        {/* ================= 3. BATCH UPLOAD WORKBENCH (ADMIN) ================= */}
        {isAdmin && (
          <div className="space-y-2.5 rounded-2xl bg-[#071324]/38 border border-sky-200/20 p-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-sky-50 flex items-center gap-1.5">
                <Upload className="w-3.5 h-3.5 text-cyan-300" />
                批量上传照片
              </span>
              <span className="text-[10px] text-sky-300/65">单批最多 50 张 · 并发提速</span>
            </div>

            {/* Native <label> triggers (avoid display:none + accept="image/*" single-select bug on Android browsers) */}
            <div className="grid grid-cols-2 gap-2">
              <label
                className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-sky-400/18 hover:bg-sky-400/28 border border-sky-300/35 text-xs font-medium text-sky-50 transition-all active:scale-95 ${
                  uploading ? 'opacity-50 pointer-events-none' : 'cursor-pointer'
                }`}
              >
                <input
                  type="file"
                  multiple
                  disabled={uploading}
                  accept="image/jpeg,image/png,image/webp,image/heic,image/heif,image/gif,.jpg,.jpeg,.png,.webp,.heic"
                  className="sr-only"
                  onChange={(e) => {
                    if (e.target.files?.length) {
                      enqueueFiles(e.target.files)
                      e.target.value = ''
                    }
                  }}
                />
                <ImagePlus className="w-4 h-4 text-cyan-300 shrink-0" />
                <span>{queuedFiles.length > 0 ? '继续多选照片' : '相册批量多选'}</span>
              </label>

              <label
                className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-cyan-400/18 hover:bg-cyan-400/28 border border-cyan-300/35 text-xs font-medium text-sky-50 transition-all active:scale-95 ${
                  uploading ? 'opacity-50 pointer-events-none' : 'cursor-pointer'
                }`}
              >
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  disabled={uploading}
                  className="sr-only"
                  onChange={(e) => {
                    if (e.target.files?.length) {
                      enqueueFiles(e.target.files)
                      e.target.value = ''
                    }
                  }}
                />
                <Camera className="w-4 h-4 text-sky-200 shrink-0" />
                <span>拍照加入</span>
              </label>
            </div>

            {/* Universal Android fallback: unrestricted multiple file picker guarantees multi-select on all mobile browsers */}
            <label
              className={`block w-full text-center py-1.5 px-2.5 rounded-xl bg-[#071324]/45 hover:bg-sky-400/15 border border-sky-200/20 text-[11px] text-cyan-200/90 transition-colors ${
                uploading ? 'opacity-50 pointer-events-none' : 'cursor-pointer'
              }`}
            >
              <input
                type="file"
                multiple
                disabled={uploading}
                className="sr-only"
                onChange={(e) => {
                  if (e.target.files?.length) {
                    enqueueFiles(e.target.files)
                    e.target.value = ''
                  }
                }}
              />
              手机相册只能单选？点此「系统文件多选」（支持长按一次勾多张）
            </label>

            {queuedFiles.length === 0 ? (
              <label
                onDragOver={(e) => {
                  e.preventDefault()
                  setDragActive(true)
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={onDrop}
                className={`block cursor-pointer rounded-xl border border-dashed p-3 text-center transition-all ${
                  dragActive
                    ? 'border-cyan-300 bg-cyan-400/18'
                    : 'border-sky-200/28 bg-[#071324]/30 hover:border-sky-300/60 hover:bg-sky-400/10'
                }`}
              >
                <input
                  type="file"
                  multiple
                  disabled={uploading}
                  className="sr-only"
                  onChange={(e) => {
                    if (e.target.files?.length) {
                      enqueueFiles(e.target.files)
                      e.target.value = ''
                    }
                  }}
                />
                <p className="text-[11px] text-sky-200/80">
                  电脑可直接一次拖入几十张照片，先选分类标签再一键批量上传
                </p>
              </label>
            ) : (
              /* Queued batch preview + unified category tagging + one-click upload */
              <div
                onDragOver={(e) => {
                  e.preventDefault()
                  setDragActive(true)
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={onDrop}
                className={`space-y-2.5 rounded-xl border p-2.5 transition-all ${
                  dragActive
                    ? 'border-cyan-300 bg-cyan-400/15'
                    : 'border-cyan-300/30 bg-[#071324]/55'
                }`}
              >
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-cyan-200 font-medium">
                    待上传队列（已选 {queuedFiles.length} 张）
                  </span>
                  <button
                    type="button"
                    disabled={uploading}
                    onClick={clearQueue}
                    className="text-sky-300/70 hover:text-rose-200"
                  >
                    清空队列
                  </button>
                </div>

                {/* Queue thumbnail strip */}
                <div className="grid grid-cols-5 gap-1.5 max-h-36 overflow-y-auto custom-scroll pr-0.5">
                  {queuedFiles.map((item) => (
                    <div
                      key={item.key}
                      className="relative aspect-square rounded-lg overflow-hidden bg-slate-900 border border-sky-300/25 group"
                    >
                      <img
                        src={item.previewUrl}
                        alt={item.file.name}
                        className="w-full h-full object-cover"
                      />
                      <button
                        type="button"
                        disabled={uploading}
                        onClick={() => removeQueuedItem(item.key)}
                        className="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-[#050c18]/80 text-sky-100 hover:bg-rose-500 flex items-center justify-center"
                        title="移出队列"
                      >
                        <X className="w-2.5 h-2.5" />
                      </button>
                    </div>
                  ))}
                </div>

                {/* Preset category tags for this entire batch */}
                <div className="space-y-1.5 pt-1 border-t border-sky-200/12">
                  <div className="text-[11px] text-sky-200/80 flex items-center gap-1">
                    <Tag className="w-3 h-3 text-cyan-300" />
                    <span>给这批照片统一打分类标签（可选）：</span>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {PRESET_PHOTO_TAGS.map((t) => {
                      const active = batchTags.includes(t)
                      return (
                        <button
                          key={t}
                          type="button"
                          onClick={() => toggleBatchTag(t)}
                          className={`px-2 py-0.5 rounded-full text-[10px] border transition-colors ${
                            active
                              ? 'bg-cyan-400/25 border-cyan-300/70 text-cyan-100'
                              : 'bg-sky-400/10 border-sky-300/20 text-sky-200/80 hover:border-sky-300/50'
                          }`}
                        >
                          #{t}
                        </button>
                      )
                    })}
                  </div>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={batchTagDraft}
                      onChange={(e) => setBatchTagDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault()
                          addCustomBatchTag()
                        }
                      }}
                      placeholder="自定义分类标签，回车添加..."
                      className="flex-1 min-w-0 px-2.5 py-1 rounded-lg bg-[#071324]/70 border border-sky-200/22 text-[11px] text-sky-50 placeholder:text-sky-300/40 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={addCustomBatchTag}
                      className="px-2.5 py-1 rounded-lg bg-sky-400/20 text-[11px] text-sky-100 hover:bg-sky-400/30"
                    >
                      添加
                    </button>
                  </div>
                  {batchTags.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {batchTags.map((t) => (
                        <span
                          key={t}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] bg-cyan-400/20 border border-cyan-300/50 text-cyan-100"
                        >
                          #{t}
                          <button type="button" onClick={() => toggleBatchTag(t)}>
                            <X className="w-2.5 h-2.5" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => void handleStartBatchUpload()}
                  className="w-full py-2.5 rounded-xl text-xs font-semibold text-slate-950 bg-gradient-to-r from-sky-300 via-cyan-300 to-sky-400 hover:brightness-110 disabled:opacity-50 flex items-center justify-center gap-1.5 shadow-glow-sky transition-all"
                >
                  {uploading ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Upload className="w-4 h-4" />
                  )}
                  <span>
                    {uploading ? '正在高速批量上传...' : `一键批量上传全部 ${queuedFiles.length} 张照片`}
                  </span>
                </button>
              </div>
            )}
          </div>
        )}

        {/* ================= 4. OTHER PHOTOS GALLERY + TAG CATEGORY FILTERS ================= */}
        {(otherPhotos.length > 0 || (isVisited && photos.length > 0)) && (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-sky-100 flex items-center gap-1.5">
                <ImageIcon className="w-3.5 h-3.5 text-cyan-300" />
                更多照片 ({otherPhotos.length})
              </span>
              {otherPhotos.length === 0 && coverPhoto && (
                <span className="text-[10px] text-sky-300/60">当前仅 1 张封面图</span>
              )}
            </div>

            {/* Category tag filter bar */}
            {otherPhotos.length > 0 && (photoTagStats.items.length > 0 || photoTagStats.untagged > 0) && (
              <div className="flex items-center gap-1.5 overflow-x-auto custom-scroll pb-1">
                <button
                  type="button"
                  onClick={() => setActivePhotoTag('ALL')}
                  className={`shrink-0 px-2.5 py-1 rounded-full text-[11px] border transition-all ${
                    activePhotoTag === 'ALL'
                      ? 'bg-gradient-to-r from-sky-300 to-cyan-300 text-slate-950 border-transparent font-medium'
                      : 'bg-[#071324]/45 border-sky-200/20 text-sky-200/85 hover:border-sky-300/50'
                  }`}
                >
                  全部 ({otherPhotos.length})
                </button>
                {photoTagStats.items.map(([t, count]) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setActivePhotoTag(t)}
                    className={`shrink-0 px-2.5 py-1 rounded-full text-[11px] border transition-all ${
                      activePhotoTag === t
                        ? 'bg-gradient-to-r from-sky-300 to-cyan-300 text-slate-950 border-transparent font-medium'
                        : 'bg-[#071324]/45 border-sky-200/20 text-sky-200/85 hover:border-sky-300/50'
                    }`}
                  >
                    #{t} ({count})
                  </button>
                ))}
                {photoTagStats.items.length > 0 && photoTagStats.untagged > 0 && (
                  <button
                    type="button"
                    onClick={() => setActivePhotoTag('__UNTAGGED__')}
                    className={`shrink-0 px-2.5 py-1 rounded-full text-[11px] border transition-all ${
                      activePhotoTag === '__UNTAGGED__'
                        ? 'bg-gradient-to-r from-sky-300 to-cyan-300 text-slate-950 border-transparent font-medium'
                        : 'bg-[#071324]/45 border-sky-200/20 text-sky-300/75 hover:border-sky-300/50'
                    }`}
                  >
                    未分类 ({photoTagStats.untagged})
                  </button>
                )}
              </div>
            )}

            {/* Filtered photo cards */}
            {filteredOtherPhotos.length > 0 && (
              <div className={isAdmin ? 'space-y-2' : 'grid grid-cols-2 gap-2'}>
                {filteredOtherPhotos.map((photo) =>
                  !isAdmin ? (
                    <button
                      key={photo.id}
                      type="button"
                      onClick={() => setLightboxPhotoId(photo.id)}
                      className="group relative rounded-xl overflow-hidden bg-slate-900 border border-sky-200/20 text-left flex flex-col"
                    >
                      <div className="relative aspect-[4/3] w-full overflow-hidden">
                        <img
                          src={resolveMediaUrl(photo.thumb_path || photo.file_path)}
                          alt={photo.caption || city.name}
                          loading="lazy"
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        />
                        {photo.tags && photo.tags.length > 0 && (
                          <div className="absolute top-1.5 left-1.5 flex flex-wrap gap-1 max-w-[90%]">
                            {photo.tags.slice(0, 2).map((t) => (
                              <span
                                key={t}
                                className="px-1.5 py-0.5 rounded-full text-[9px] bg-[#061122]/75 border border-sky-300/35 text-sky-100 backdrop-blur-sm"
                              >
                                #{t}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                      {photo.caption && (
                        <div className="px-2 py-1.5 bg-[#071324]/70 text-[10px] text-sky-100/90 truncate">
                          {photo.caption}
                        </div>
                      )}
                    </button>
                  ) : (
                    <div
                      key={photo.id}
                      className="rounded-xl bg-[#071324]/42 border border-sky-200/18 p-2 space-y-2"
                    >
                      <div className="flex gap-2.5">
                        <button
                          type="button"
                          onClick={() => setLightboxPhotoId(photo.id)}
                          className="w-16 h-16 rounded-lg overflow-hidden shrink-0 bg-slate-900 border border-sky-200/20"
                        >
                          <img
                            src={resolveMediaUrl(photo.thumb_path || photo.file_path)}
                            alt={photo.caption || city.name}
                            loading="lazy"
                            className="w-full h-full object-cover hover:scale-105 transition-transform"
                          />
                        </button>

                        <div className="flex-1 min-w-0 flex flex-col justify-between">
                          <div className="space-y-1">
                            <button
                              type="button"
                              onClick={() => startEditPhoto(photo)}
                              className="w-full text-left text-xs text-sky-100/95 hover:text-cyan-200 truncate"
                              title="点击编辑配文和分类标签"
                            >
                              {photo.caption || (
                                <span className="text-sky-300/45">点击添加配文或标签...</span>
                              )}
                            </button>

                            <div className="flex flex-wrap gap-1">
                              {(photo.tags || []).map((t) => (
                                <span
                                  key={t}
                                  className="px-1.5 py-0.5 rounded-full text-[10px] bg-sky-400/15 border border-sky-300/25 text-sky-200"
                                >
                                  #{t}
                                </span>
                              ))}
                              {(!photo.tags || photo.tags.length === 0) && (
                                <button
                                  type="button"
                                  onClick={() => startEditPhoto(photo)}
                                  className="px-1.5 py-0.5 rounded-full text-[10px] border border-dashed border-sky-300/30 text-sky-300/60 hover:text-cyan-200 hover:border-cyan-300/50"
                                >
                                  + 加分类标签
                                </button>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center justify-between pt-1 text-[10px]">
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() => void handleSetAsCover(photo.id)}
                              className="inline-flex items-center gap-1 text-cyan-300/90 hover:text-cyan-100"
                              title="将这张图设为本城顶部封面"
                            >
                              <Star className="w-3 h-3" />
                              设为封面
                            </button>
                            <div className="flex items-center gap-2.5">
                              <button
                                type="button"
                                onClick={() => startEditPhoto(photo)}
                                className="text-sky-200/80 hover:text-sky-50"
                              >
                                编辑
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDeletePhoto(photo.id)}
                                className="inline-flex items-center gap-0.5 text-rose-300/80 hover:text-rose-200"
                              >
                                <Trash2 className="w-3 h-3" />
                                删除
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* Inline caption + tags editor for this photo */}
                      {editingPhotoId === photo.id && (
                        <div className="pt-2 border-t border-sky-200/15 space-y-2">
                          <input
                            type="text"
                            autoFocus
                            value={captionDraft}
                            onChange={(e) => setCaptionDraft(e.target.value)}
                            placeholder="写一句照片配文..."
                            className="w-full px-2.5 py-1.5 rounded-lg bg-[#0b1b32] border border-sky-300/35 text-xs text-sky-50 focus:outline-none"
                          />
                          <div className="flex flex-wrap gap-1">
                            {PRESET_PHOTO_TAGS.map((t) => {
                              const on = photoTagsDraft.includes(t)
                              return (
                                <button
                                  key={t}
                                  type="button"
                                  onClick={() => togglePhotoDraftTag(t)}
                                  className={`px-2 py-0.5 rounded-full text-[10px] border transition-colors ${
                                    on
                                      ? 'bg-cyan-400/25 border-cyan-300/70 text-cyan-100'
                                      : 'bg-sky-400/10 border-sky-300/20 text-sky-200/75 hover:border-sky-300/45'
                                  }`}
                                >
                                  #{t}
                                </button>
                              )
                            })}
                          </div>
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              value={photoTagInput}
                              onChange={(e) => setPhotoTagInput(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault()
                                  addCustomPhotoDraftTag()
                                }
                              }}
                              placeholder="自定义分类标签..."
                              className="flex-1 min-w-0 px-2 py-1 rounded-lg bg-[#0b1b32] border border-sky-300/25 text-[11px] text-sky-50 focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={addCustomPhotoDraftTag}
                              className="px-2 py-1 rounded-lg bg-sky-400/20 text-[11px] text-sky-100"
                            >
                              添加
                            </button>
                          </div>
                          {photoTagsDraft.length > 0 && (
                            <div className="flex flex-wrap gap-1">
                              {photoTagsDraft.map((t) => (
                                <span
                                  key={t}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] bg-cyan-400/20 border border-cyan-300/45 text-cyan-100"
                                >
                                  #{t}
                                  <button type="button" onClick={() => togglePhotoDraftTag(t)}>
                                    <X className="w-2.5 h-2.5" />
                                  </button>
                                </span>
                              ))}
                            </div>
                          )}
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setEditingPhotoId(null)}
                              className="px-2.5 py-1 rounded-lg text-[11px] text-sky-300 hover:bg-sky-400/10"
                            >
                              取消
                            </button>
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() => void handleSavePhotoMeta(photo.id)}
                              className="inline-flex items-center gap-1 px-3 py-1 rounded-lg text-[11px] font-medium bg-cyan-300 text-slate-950"
                            >
                              <Check className="w-3 h-3" />
                              保存
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  ),
                )}
              </div>
            )}
          </div>
        )}

        {/* Visitor login prompt */}
        {!isAdmin && isVisited && (
          <div className="pt-2 border-t border-sky-200/12 text-center">
            <button
              onClick={onRequireLogin}
              className="inline-flex items-center gap-1.5 text-[11px] text-sky-200/70 hover:text-sky-50 transition-colors"
            >
              <Lock className="w-3 h-3" />
              当前为访客只读模式 · 点击解锁编辑与上传
            </button>
          </div>
        )}

        {/* Danger zone: permanent wipe */}
        {isAdmin && (isVisited || photos.length > 0 || note) && (
          <div className="pt-2 border-t border-sky-200/15">
            {!confirmHardDelete ? (
              <button
                type="button"
                onClick={() => setConfirmHardDelete(true)}
                className="text-[11px] text-rose-300/70 hover:text-rose-200 transition-colors"
              >
                彻底清空此城记录与全部照片...
              </button>
            ) : (
              <div className="p-3 rounded-xl bg-rose-500/12 border border-rose-400/35 space-y-2">
                <p className="text-[11px] text-rose-100">
                  确定永久删除 {city.name} 的游记及 {photos.length} 张照片文件吗？此操作不可恢复。
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={handleHardDelete}
                    disabled={saving}
                    className="px-3 py-1 rounded-lg text-xs bg-rose-500/35 hover:bg-rose-500/50 border border-rose-400/45 text-rose-50"
                  >
                    确认永久删除
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmHardDelete(false)}
                    className="px-3 py-1 rounded-lg text-xs bg-sky-400/15 text-sky-100 hover:bg-sky-400/25"
                  >
                    取消
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Lightbox modal */}
      <AnimatePresence>
        {lightboxPhoto && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setLightboxPhotoId(null)}
            className="fixed inset-0 z-50 bg-[#040a14]/90 backdrop-blur-md flex items-center justify-center p-4 sm:p-6"
          >
            <button
              onClick={() => setLightboxPhotoId(null)}
              className="fixed top-5 right-5 p-2 rounded-full glass-subtle text-sky-200 hover:text-white"
            >
              <X className="w-5 h-5" />
            </button>

            {lightboxList.length > 1 && (
              <>
                <button
                  onClick={(e) => {
                    e.stopPropagation()
                    const prev = lightboxList[(lightboxIndex - 1 + lightboxList.length) % lightboxList.length]
                    setLightboxPhotoId(prev.id)
                  }}
                  className="fixed left-3 sm:left-5 p-2.5 rounded-full glass-subtle text-sky-200 hover:text-white"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
                <button
                  onClick={(e) => {
                    e.stopPropagation()
                    const next = lightboxList[(lightboxIndex + 1) % lightboxList.length]
                    setLightboxPhotoId(next.id)
                  }}
                  className="fixed right-3 sm:right-5 p-2.5 rounded-full glass-subtle text-sky-200 hover:text-white"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
              </>
            )}

            <motion.div
              key={lightboxPhoto.id}
              initial={{ scale: 0.94, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.94, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="max-w-4xl max-h-[85vh] flex flex-col items-center gap-3"
            >
              <img
                src={resolveMediaUrl(lightboxPhoto.file_path)}
                alt={lightboxPhoto.caption || city.name}
                className="max-h-[72vh] max-w-full rounded-2xl border border-sky-300/40 shadow-[0_0_40px_rgba(34,211,238,0.28)] object-contain"
              />
              <div className="px-4 py-2 rounded-2xl glass-panel text-xs text-sky-100 flex flex-wrap items-center justify-center gap-2">
                <span className="font-semibold text-cyan-200">{city.name}</span>
                {coverPhoto?.id === lightboxPhoto.id && (
                  <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-cyan-400/20 border border-cyan-300/45 text-cyan-200">
                    封面
                  </span>
                )}
                {lightboxPhoto.caption && (
                  <>
                    <span className="text-sky-400/40">·</span>
                    <span>{lightboxPhoto.caption}</span>
                  </>
                )}
                {(lightboxPhoto.tags || []).map((t) => (
                  <span
                    key={t}
                    className="px-2 py-0.5 rounded-full text-[10px] bg-sky-400/15 border border-sky-300/30 text-sky-200"
                  >
                    #{t}
                  </span>
                ))}
                <span className="text-sky-300/55 font-mono">
                  {lightboxIndex + 1}/{lightboxList.length}
                </span>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
