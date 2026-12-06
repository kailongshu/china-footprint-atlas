import { useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import {
  ChevronLeft,
  ChevronRight,
  Filter,
  Loader2,
  Magnet,
  RefreshCw,
  Wind,
  X,
} from 'lucide-react'
import type { PhotoWithCity } from '../types'
import { api, formatVisitDate, resolveMediaUrl } from '../api/client'

interface GravityAlbumProps {
  onCountChange?: (count: number) => void
}

type ForceMode = 'gravity' | 'float'

interface CardBody {
  id: number
  photo: PhotoWithCity
  polaroid: boolean
  width: number
  height: number
  x: number
  y: number
  vx: number
  vy: number
  homeX: number
  homeY: number
  baseAngle: number
  angle: number
  scale: number
  driftPhase: number
  driftSpeed: number
}

const MAX_ACTIVE_CARDS = 60
const SAFE_TOP = 84
const SAFE_BOTTOM = 104
const SAFE_SIDE = 36

function seededRandom(seed: number): number {
  const x = Math.sin(seed * 9301 + 49297) * 233280
  return x - Math.floor(x)
}

/**
 * Generate evenly dispersed positions across viewport using golden-angle spiral + Poisson-like repulsion relaxation
 */
function generateDispersedBodies(
  photos: PhotoWithCity[],
  vw: number,
  vh: number,
): CardBody[] {
  const usableW = Math.max(320, vw - SAFE_SIDE * 2)
  const usableH = Math.max(260, vh - SAFE_TOP - SAFE_BOTTOM)
  const centerX = vw / 2
  const centerY = SAFE_TOP + usableH / 2
  const goldenAngle = Math.PI * (3 - Math.sqrt(5))

  const count = photos.length
  const bodies: CardBody[] = photos.map((photo, idx) => {
    const r1 = seededRandom(photo.id * 17 + 3)
    const r2 = seededRandom(photo.id * 31 + 11)
    const polaroid = idx % 2 === 0
    const ratio = Math.min(1.65, Math.max(0.68, photo.aspect_ratio || 1.25))
    const baseSize = count > 28 ? 148 : 178
    const imgW = ratio >= 1 ? baseSize : Math.round(baseSize * ratio)
    const imgH = ratio >= 1 ? Math.round(baseSize / ratio) : baseSize
    const width = polaroid ? imgW + 18 : imgW
    const height = polaroid ? imgH + 40 : imgH

    // Golden-angle spiral scaled to elliptical viewport coverage
    const frac = (idx + 0.5) / Math.max(count, 1)
    const rad = Math.sqrt(frac)
    const theta = idx * goldenAngle + r1 * 0.45
    const x = centerX + Math.cos(theta) * rad * (usableW * 0.46)
    const y = centerY + Math.sin(theta) * rad * (usableH * 0.44)

    const baseAngle = -12 + r2 * 24 // -12° to +12°
    return {
      id: photo.id,
      photo,
      polaroid,
      width,
      height,
      x,
      y,
      vx: (r1 - 0.5) * 0.5,
      vy: (r2 - 0.5) * 0.5,
      homeX: x,
      homeY: y,
      baseAngle,
      angle: baseAngle,
      scale: 1,
      driftPhase: r1 * Math.PI * 2,
      driftSpeed: 0.4 + r2 * 0.55,
    }
  })

  // Poisson-like relaxation iterations to prevent clumping in center
  for (let iter = 0; iter < 18; iter++) {
    for (let i = 0; i < bodies.length; i++) {
      const a = bodies[i]
      for (let j = i + 1; j < bodies.length; j++) {
        const b = bodies[j]
        const dx = b.x - a.x
        const dy = b.y - a.y
        const dist = Math.hypot(dx, dy) || 0.001
        const minDist = (Math.hypot(a.width, a.height) + Math.hypot(b.width, b.height)) * 0.36
        if (dist < minDist) {
          const push = ((minDist - dist) / minDist) * 14
          const nx = dx / dist
          const ny = dy / dist
          a.x -= nx * push
          a.y -= ny * push
          b.x += nx * push
          b.y += ny * push
        }
      }
      // Clamp within viewport safe area
      const halfW = a.width / 2
      const halfH = a.height / 2
      a.x = Math.min(vw - SAFE_SIDE - halfW, Math.max(SAFE_SIDE + halfW, a.x))
      a.y = Math.min(vh - SAFE_BOTTOM - halfH, Math.max(SAFE_TOP + halfH, a.y))
    }
  }

  bodies.forEach((b) => {
    b.homeX = b.x
    b.homeY = b.y
  })
  return bodies
}

export function GravityAlbum({ onCountChange }: GravityAlbumProps) {
  const [allPhotos, setAllPhotos] = useState<PhotoWithCity[]>([])
  const [loading, setLoading] = useState(true)
  const [mode, setMode] = useState<ForceMode>('float')
  const [cityFilter, setCityFilter] = useState<string>('ALL')
  const [tagFilter, setTagFilter] = useState<string>('ALL')
  const [batchSeed, setBatchSeed] = useState(0)
  const [focusedId, setFocusedId] = useState<number | null>(null)
  const [viewport, setViewport] = useState(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 1280,
    h: typeof window !== 'undefined' ? window.innerHeight : 800,
  }))

  const bodiesRef = useRef<CardBody[]>([])
  const cardElsRef = useRef<Map<number, HTMLDivElement>>(new Map())
  const pointerRef = useRef<{ x: number; y: number; active: boolean }>({
    x: viewport.w / 2,
    y: viewport.h / 2,
    active: false,
  })
  const modeRef = useRef<ForceMode>(mode)
  modeRef.current = mode
  const focusedIdRef = useRef<number | null>(focusedId)
  focusedIdRef.current = focusedId

  // Fetch all photos from backend
  useEffect(() => {
    let mounted = true
    setLoading(true)
    api
      .getAllPhotos()
      .then((list) => {
        if (!mounted) return
        setAllPhotos(list)
        onCountChange?.(list.length)
      })
      .finally(() => {
        if (mounted) setLoading(false)
      })
    return () => {
      mounted = false
    }
  }, [onCountChange])

  // Track viewport resize
  useEffect(() => {
    const onResize = () => setViewport({ w: window.innerWidth, h: window.innerHeight })
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  // Distinct cities available in album
  const cityOptions = useMemo(() => {
    const map = new Map<string, { adcode: string; name: string; count: number }>()
    for (const p of allPhotos) {
      const existing = map.get(p.city_adcode)
      if (existing) existing.count += 1
      else map.set(p.city_adcode, { adcode: p.city_adcode, name: p.city_name, count: 1 })
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count)
  }, [allPhotos])

  // Distinct photo category tags available across all photos
  const tagOptions = useMemo(() => {
    const map = new Map<string, number>()
    for (const p of allPhotos) {
      for (const t of p.tags || []) {
        map.set(t, (map.get(t) || 0) + 1)
      }
    }
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1])
  }, [allPhotos])

  // Filtered and capped active photos (max 60 for silky-smooth physics)
  const { visiblePhotos, hasMoreBatches } = useMemo(() => {
    const filtered = allPhotos.filter((p) => {
      if (cityFilter !== 'ALL' && p.city_adcode !== cityFilter) return false
      if (tagFilter !== 'ALL' && !(p.tags || []).includes(tagFilter)) return false
      return true
    })
    if (filtered.length <= MAX_ACTIVE_CARDS) {
      return { visiblePhotos: filtered, hasMoreBatches: false }
    }
    const shuffled = [...filtered].sort(
      (a, b) => seededRandom(a.id + batchSeed * 97) - seededRandom(b.id + batchSeed * 97),
    )
    return {
      visiblePhotos: shuffled.slice(0, MAX_ACTIVE_CARDS),
      hasMoreBatches: true,
    }
  }, [allPhotos, cityFilter, tagFilter, batchSeed])

  // Build initial physics bodies whenever visiblePhotos or viewport changes
  const initialBodies = useMemo(
    () => generateDispersedBodies(visiblePhotos, viewport.w, viewport.h),
    [visiblePhotos, viewport.w, viewport.h],
  )

  useEffect(() => {
    bodiesRef.current = initialBodies.map((b) => ({ ...b }))
    // Immediately apply initial transforms
    for (const b of bodiesRef.current) {
      const el = cardElsRef.current.get(b.id)
      if (el) {
        el.style.transform = `translate3d(${b.x - b.width / 2}px, ${b.y - b.height / 2}px, 0) rotate(${b.angle}deg) scale(${b.scale})`
      }
    }
  }, [initialBodies])

  // Keyboard navigation in focused view
  const focusedIndex = useMemo(
    () => (focusedId === null ? -1 : visiblePhotos.findIndex((p) => p.id === focusedId)),
    [focusedId, visiblePhotos],
  )
  const focusedPhoto = focusedIndex >= 0 ? visiblePhotos[focusedIndex] : null

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (focusedIdRef.current === null) return
      if (e.key === 'Escape') {
        setFocusedId(null)
      } else if (e.key === 'ArrowRight' && visiblePhotos.length > 1) {
        const idx = visiblePhotos.findIndex((p) => p.id === focusedIdRef.current)
        if (idx >= 0) setFocusedId(visiblePhotos[(idx + 1) % visiblePhotos.length].id)
      } else if (e.key === 'ArrowLeft' && visiblePhotos.length > 1) {
        const idx = visiblePhotos.findIndex((p) => p.id === focusedIdRef.current)
        if (idx >= 0)
          setFocusedId(visiblePhotos[(idx - 1 + visiblePhotos.length) % visiblePhotos.length].id)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [visiblePhotos])

  // Pure requestAnimationFrame physics loop modifying ONLY CSS translate3d / rotate / scale
  useEffect(() => {
    let rafId = 0
    let startTime = performance.now()

    const step = (now: number) => {
      const t = (now - startTime) * 0.001
      const bodies = bodiesRef.current
      const vw = window.innerWidth
      const vh = window.innerHeight
      const cx = vw / 2
      const cy = SAFE_TOP + (vh - SAFE_TOP - SAFE_BOTTOM) / 2 - 18
      const currentMode = modeRef.current
      const focusId = focusedIdRef.current
      const pointer = pointerRef.current

      for (let i = 0; i < bodies.length; i++) {
        const b = bodies[i]

        if (focusId !== null) {
          if (b.id === focusId) {
            // Smooth spring to viewport center & upright 0°
            const targetScale = Math.min(
              (vw * 0.72) / b.width,
              ((vh - 230) * 0.84) / b.height,
              2.65,
            )
            b.x += (cx - b.x) * 0.14
            b.y += (cy - b.y) * 0.14
            b.angle += (0 - b.angle) * 0.16
            b.scale += (Math.max(1.25, targetScale) - b.scale) * 0.14
            b.vx *= 0.5
            b.vy *= 0.5
          } else {
            // Gently disperse surrounding cards outward from center
            const dx = b.homeX - cx
            const dy = b.homeY - cy
            const dist = Math.hypot(dx, dy) || 1
            const pushDist = Math.max(vw, vh) * 0.24
            const targetX = b.homeX + (dx / dist) * pushDist
            const targetY = b.homeY + (dy / dist) * pushDist
            b.x += (targetX - b.x) * 0.09
            b.y += (targetY - b.y) * 0.09
            b.angle += (b.baseAngle - b.angle) * 0.09
            b.scale += (0.86 - b.scale) * 0.1
            b.vx *= 0.6
            b.vy *= 0.6
          }
        } else {
          // Normal interactive physics
          b.scale += (1 - b.scale) * 0.12
          b.angle += (b.baseAngle - b.angle) * 0.08

          if (currentMode === 'gravity') {
            const tx = pointer.active ? pointer.x : cx
            const ty = pointer.active ? pointer.y : cy
            const dx = tx - b.x
            const dy = ty - b.y
            const dist = Math.hypot(dx, dy) || 1

            // Gentle centripetal pull towards cursor (keeps slight breathing ring)
            const pull = Math.min(dist * 0.0022, 0.95)
            b.vx += (dx / dist) * pull
            b.vy += (dy / dist) * pull

            // Soft local pairwise repulsion to prevent complete pile-up
            for (let j = i + 1; j < bodies.length; j++) {
              const other = bodies[j]
              const rx = other.x - b.x
              const ry = other.y - b.y
              const rDistSq = rx * rx + ry * ry
              const minR = (b.width + other.width) * 0.44
              if (rDistSq > 0.01 && rDistSq < minR * minR) {
                const rDist = Math.sqrt(rDistSq)
                const rep = ((minR - rDist) / minR) * 0.52
                const nx = rx / rDist
                const ny = ry / rDist
                b.vx -= nx * rep
                b.vy -= ny * rep
                other.vx += nx * rep
                other.vy += ny * rep
              }
            }

            b.vx *= 0.9
            b.vy *= 0.9
          } else {
            // Free float: subtle Brownian harmonic drift + gentle cursor repulsion wave
            const driftX = Math.sin(t * b.driftSpeed + b.driftPhase) * 0.14
            const driftY = Math.cos(t * (b.driftSpeed * 0.85) + b.driftPhase * 1.3) * 0.14
            b.vx += driftX + (b.homeX - b.x) * 0.0012
            b.vy += driftY + (b.homeY - b.y) * 0.0012

            if (pointer.active) {
              const dx = b.x - pointer.x
              const dy = b.y - pointer.y
              const dist = Math.hypot(dx, dy)
              const repRadius = 210
              if (dist > 0.5 && dist < repRadius) {
                const force = ((repRadius - dist) / repRadius) * 1.45
                b.vx += (dx / dist) * force
                b.vy += (dy / dist) * force
              }
            }

            // Light overlap avoidance
            for (let j = i + 1; j < bodies.length; j++) {
              const other = bodies[j]
              const rx = other.x - b.x
              const ry = other.y - b.y
              const rDistSq = rx * rx + ry * ry
              const minR = (b.width + other.width) * 0.38
              if (rDistSq > 0.01 && rDistSq < minR * minR) {
                const rDist = Math.sqrt(rDistSq)
                const rep = ((minR - rDist) / minR) * 0.25
                const nx = rx / rDist
                const ny = ry / rDist
                b.vx -= nx * rep
                b.vy -= ny * rep
                other.vx += nx * rep
                other.vy += ny * rep
              }
            }

            b.vx *= 0.93
            b.vy *= 0.93
          }

          b.x += b.vx
          b.y += b.vy

          // Soft viewport boundary wall bounce so cards never drift off-screen
          const halfW = b.width / 2
          const halfH = b.height / 2
          const minX = SAFE_SIDE + halfW
          const maxX = vw - SAFE_SIDE - halfW
          const minY = SAFE_TOP + halfH
          const maxY = vh - SAFE_BOTTOM - halfH

          if (b.x < minX) {
            b.x = minX
            b.vx = Math.abs(b.vx) * 0.65
          } else if (b.x > maxX) {
            b.x = maxX
            b.vx = -Math.abs(b.vx) * 0.65
          }
          if (b.y < minY) {
            b.y = minY
            b.vy = Math.abs(b.vy) * 0.65
          } else if (b.y > maxY) {
            b.y = maxY
            b.vy = -Math.abs(b.vy) * 0.65
          }
        }

        const el = cardElsRef.current.get(b.id)
        if (el) {
          el.style.transform = `translate3d(${(b.x - b.width / 2).toFixed(2)}px, ${(
            b.y -
            b.height / 2
          ).toFixed(2)}px, 0) rotate(${b.angle.toFixed(2)}deg) scale(${b.scale.toFixed(3)})`
        }
      }

      rafId = window.requestAnimationFrame(step)
    }

    rafId = window.requestAnimationFrame(step)
    return () => window.cancelAnimationFrame(rafId)
  }, [])

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onPointerMove={(e) => {
        pointerRef.current = { x: e.clientX, y: e.clientY, active: true }
      }}
      onPointerLeave={() => {
        pointerRef.current.active = false
      }}
      onClick={() => {
        if (focusedId !== null) setFocusedId(null)
      }}
      className="fixed inset-0 z-30 bg-misty-canvas overflow-hidden select-none"
    >
      {/* Subtle decorative cosmic grid / atmospheric rings */}
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-25">
        <div className="w-[520px] h-[520px] rounded-full border border-sky-400/20" />
        <div className="absolute w-[840px] h-[840px] rounded-full border border-sky-400/10" />
      </div>

      {loading ? (
        <div className="w-full h-full flex flex-col items-center justify-center gap-3 text-sky-300/80">
          <Loader2 className="w-7 h-7 animate-spin text-cyan-300" />
          <span className="text-xs tracking-wider">正在凝聚旅行记忆星海...</span>
        </div>
      ) : visiblePhotos.length === 0 ? (
        <div className="w-full h-full flex items-center justify-center text-sm text-sky-300/65">
          还没有上传任何照片，先去地图点亮城市并上传旅行记忆吧
        </div>
      ) : (
        /* GPU-accelerated transform-only cards layer (no backdrop-blur on floating cards) */
        <div className="relative w-full h-full">
          {initialBodies.map((body) => {
            const isFocused = focusedId === body.id
            const someoneFocused = focusedId !== null
            const imgSrc = isFocused
              ? resolveMediaUrl(body.photo.file_path)
              : resolveMediaUrl(body.photo.thumb_path || body.photo.file_path)

            return (
              <div
                key={body.id}
                ref={(el) => {
                  if (el) cardElsRef.current.set(body.id, el)
                  else cardElsRef.current.delete(body.id)
                }}
                onClick={(e) => {
                  e.stopPropagation()
                  setFocusedId(isFocused ? null : body.id)
                }}
                style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  width: `${body.width}px`,
                  height: `${body.height}px`,
                  willChange: 'transform',
                  zIndex: isFocused ? 40 : 10,
                  transition: 'opacity 320ms ease, filter 320ms ease, box-shadow 320ms ease',
                  opacity: someoneFocused && !isFocused ? 0.34 : 1,
                  filter: someoneFocused && !isFocused ? 'brightness(0.62) blur(1.5px)' : 'none',
                }}
                className={`cursor-pointer ${
                  body.polaroid
                    ? `rounded-md p-2 pb-8 bg-[#eaf4ff] text-slate-800 ${
                        isFocused
                          ? 'ring-2 ring-cyan-300 shadow-[0_0_45px_rgba(34,211,238,0.65),0_22px_50px_rgba(2,10,24,0.85)]'
                          : 'shadow-[0_14px_34px_rgba(2,10,24,0.65)] hover:shadow-[0_0_24px_rgba(56,189,248,0.38)]'
                      }`
                    : `rounded-xl overflow-hidden bg-slate-900 border ${
                        isFocused
                          ? 'border-cyan-300 ring-2 ring-cyan-300/75 shadow-[0_0_45px_rgba(34,211,238,0.65),0_22px_50px_rgba(2,10,24,0.85)]'
                          : 'border-sky-300/25 shadow-[0_14px_34px_rgba(2,10,24,0.65)] hover:border-sky-300/60'
                      }`
                }`}
              >
                <div
                  className={`w-full h-full overflow-hidden ${
                    body.polaroid ? 'rounded-[3px] bg-slate-900' : ''
                  }`}
                >
                  <img
                    src={imgSrc}
                    alt={body.photo.caption || body.photo.city_name}
                    draggable={false}
                    className="w-full h-full object-cover pointer-events-none"
                  />
                </div>

                {body.polaroid && (
                  <div className="absolute inset-x-2 bottom-1.5 flex items-center justify-between text-[10px] text-slate-600 font-medium px-0.5">
                    <span className="truncate max-w-[65%]">{body.photo.city_name}</span>
                    <span className="font-mono text-[9px] text-slate-500">
                      {formatVisitDate(body.photo.visit_date, 'month', '.')}
                    </span>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      {/* Focused photo overlay controls & glass metadata card */}
      <AnimatePresence>
        {focusedPhoto && (
          <>
            {/* Close & prev/next controls */}
            <button
              onClick={(e) => {
                e.stopPropagation()
                setFocusedId(null)
              }}
              className="fixed top-20 right-6 z-50 p-2 rounded-full glass-panel text-sky-200 hover:text-white hover:border-cyan-300/60 transition-all"
              title="关闭预览 (ESC)"
            >
              <X className="w-4 h-4" />
            </button>

            {visiblePhotos.length > 1 && (
              <>
                <button
                  onClick={(e) => {
                    e.stopPropagation()
                    const prev =
                      visiblePhotos[(focusedIndex - 1 + visiblePhotos.length) % visiblePhotos.length]
                    setFocusedId(prev.id)
                  }}
                  className="fixed left-5 top-1/2 -translate-y-1/2 z-50 w-10 h-10 rounded-full glass-panel flex items-center justify-center text-sky-200 hover:text-white hover:border-cyan-300/60 transition-all"
                  title="上一张 (←)"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
                <button
                  onClick={(e) => {
                    e.stopPropagation()
                    const next = visiblePhotos[(focusedIndex + 1) % visiblePhotos.length]
                    setFocusedId(next.id)
                  }}
                  className="fixed right-5 top-1/2 -translate-y-1/2 z-50 w-10 h-10 rounded-full glass-panel flex items-center justify-center text-sky-200 hover:text-white hover:border-cyan-300/60 transition-all"
                  title="下一张 (→)"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
              </>
            )}

            {/* Deep-blue glass metadata bar below centered photo (outer flex centers reliably with Framer Motion y) */}
            <div className="fixed bottom-6 inset-x-0 z-50 flex justify-center pointer-events-none px-4">
              <motion.div
                key={focusedPhoto.id}
                initial={{ opacity: 0, y: 18 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 14 }}
                transition={{ duration: 0.22 }}
                onClick={(e) => e.stopPropagation()}
                className="pointer-events-auto w-[min(92vw,560px)] rounded-2xl glass-panel px-5 py-3.5 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-sm font-semibold text-sky-50">
                    <span className="w-2 h-2 rounded-full bg-cyan-300 shadow-[0_0_8px_#22d3ee]" />
                    <span>{focusedPhoto.city_name}</span>
                    <span className="text-sky-400/60">·</span>
                    <span className="text-xs font-mono text-sky-200/85 font-normal">
                      {formatVisitDate(focusedPhoto.visit_date, focusedPhoto.date_precision, 'cn')}
                    </span>
                  </div>
                  <span className="text-[11px] font-mono text-sky-300/55">
                    {focusedIndex + 1} / {visiblePhotos.length}
                  </span>
                </div>

                {(focusedPhoto.caption || focusedPhoto.city_note) && (
                  <p className="text-xs text-sky-100/85 leading-relaxed line-clamp-2">
                    {focusedPhoto.caption || focusedPhoto.city_note}
                  </p>
                )}

                {((focusedPhoto.tags && focusedPhoto.tags.length > 0) || focusedPhoto.city_tags.length > 0) && (
                  <div className="flex flex-wrap gap-1.5 pt-0.5">
                    {(focusedPhoto.tags || []).map((tag) => (
                      <span
                        key={`p-${tag}`}
                        className="px-2 py-0.5 rounded-full text-[10px] bg-cyan-400/20 border border-cyan-300/45 text-cyan-100"
                      >
                        #{tag}
                      </span>
                    ))}
                    {focusedPhoto.city_tags
                      .filter((t) => !(focusedPhoto.tags || []).includes(t))
                      .slice(0, 4)
                      .map((tag) => (
                        <span
                          key={`c-${tag}`}
                          className="px-2 py-0.5 rounded-full text-[10px] bg-sky-400/15 border border-sky-400/25 text-sky-200"
                        >
                          #{tag}
                        </span>
                      ))}
                  </div>
                )}
              </motion.div>
            </div>
          </>
        )}
      </AnimatePresence>

      {/* Bottom floating glass control capsule (outer flex centers cleanly without transform conflicts) */}
      <AnimatePresence>
        {focusedId === null && (
          <div className="fixed bottom-6 inset-x-0 z-30 flex justify-center pointer-events-none px-4">
            <motion.div
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 16 }}
              onClick={(e) => e.stopPropagation()}
              className="pointer-events-auto flex flex-wrap items-center justify-center gap-1.5 sm:gap-2 px-3 py-2 rounded-2xl sm:rounded-full glass-panel max-w-[94vw]"
            >
            {/* Mode 1: Gravity Attract */}
            <button
              onClick={() => setMode('gravity')}
              className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium transition-all ${
                mode === 'gravity'
                  ? 'bg-gradient-to-r from-sky-300 to-cyan-300 text-slate-950 shadow-glow-sky'
                  : 'text-sky-200/85 hover:text-sky-50 hover:bg-sky-400/15'
              }`}
            >
              <Magnet className="w-3.5 h-3.5" />
              <span>引力聚拢</span>
            </button>

            {/* Mode 2: Free Float */}
            <button
              onClick={() => setMode('float')}
              className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium transition-all ${
                mode === 'float'
                  ? 'bg-gradient-to-r from-sky-300 to-cyan-300 text-slate-950 shadow-glow-sky'
                  : 'text-sky-200/85 hover:text-sky-50 hover:bg-sky-400/15'
              }`}
            >
              <Wind className="w-3.5 h-3.5" />
              <span>自由漂浮</span>
            </button>

            <span className="w-px h-4 bg-sky-400/25 mx-0.5" />

            {/* Mode 3: Filter by city */}
            <div className="flex items-center gap-1.5 pl-1 pr-2">
              <Filter className="w-3.5 h-3.5 text-sky-400" />
              <select
                value={cityFilter}
                onChange={(e) => {
                  setCityFilter(e.target.value)
                  setFocusedId(null)
                }}
                className="bg-transparent text-xs text-sky-100 focus:outline-none cursor-pointer pr-1"
              >
                <option value="ALL" className="bg-[#0b1628] text-sky-100">
                  全部城市 ({allPhotos.length})
                </option>
                {cityOptions.map((c) => (
                  <option key={c.adcode} value={c.adcode} className="bg-[#0b1628] text-sky-100">
                    {c.name} ({c.count})
                  </option>
                ))}
              </select>
            </div>

            {/* Optional filter by photo category tag */}
            {tagOptions.length > 0 && (
              <select
                value={tagFilter}
                onChange={(e) => {
                  setTagFilter(e.target.value)
                  setFocusedId(null)
                }}
                className="bg-transparent text-xs text-cyan-200 focus:outline-none cursor-pointer pr-1 border-l border-sky-400/25 pl-2"
              >
                <option value="ALL" className="bg-[#0b1628] text-sky-100">
                  全部分类
                </option>
                {tagOptions.map(([t, count]) => (
                  <option key={t} value={t} className="bg-[#0b1628] text-sky-100">
                    #{t} ({count})
                  </option>
                ))}
              </select>
            )}

            {/* Shuffle next batch when >60 photos */}
            {hasMoreBatches && (
              <button
                onClick={() => setBatchSeed((s) => s + 1)}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-full text-xs bg-sky-400/15 hover:bg-sky-400/25 border border-sky-400/25 text-sky-100"
                title="随机切换下一批 60 张照片"
              >
                <RefreshCw className="w-3 h-3" />
                <span>换一批</span>
              </button>
            )}
          </motion.div>
          </div>
        )}
      </AnimatePresence>
    </motion.div>
  )
}
