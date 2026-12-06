import { useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Calendar, Camera, ChevronLeft, ChevronRight, MapPin, Star, X } from 'lucide-react'
import type { CityVisit, Photo } from '../types'
import { formatVisitDate, resolveMediaUrl } from '../api/client'
import { shortProvinceName } from '../data/geo'
import { getCoverPhoto } from '../utils/photoHelpers'

interface PanoramaTimelineProps {
  visits: CityVisit[]
  onLocateOnMap: (adcode: string) => void
}

function CoverHeroThumb({
  visit,
  onPhotoClick,
}: {
  visit: CityVisit
  onPhotoClick: (photo: Photo) => void
}) {
  const cover = getCoverPhoto(visit)
  const total = visit.photos?.length || 0
  if (!cover) return null

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation()
        onPhotoClick(cover)
      }}
      className="relative block w-full h-[142px] rounded-xl overflow-hidden border border-sky-200/25 bg-slate-900 group/img"
    >
      <img
        src={resolveMediaUrl(cover.thumb_path || cover.file_path)}
        alt={cover.caption || `${visit.city_name}封面`}
        loading="lazy"
        className="absolute inset-0 w-full h-full object-cover group-hover/img:scale-105 transition-transform duration-500"
      />
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#050e1c]/70 via-transparent to-transparent" />
      <div className="pointer-events-none absolute top-2 left-2 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] bg-[#061122]/70 border border-cyan-300/40 text-cyan-200 backdrop-blur-sm">
        <Star className="w-2.5 h-2.5 fill-cyan-300 text-cyan-300" />
        封面
      </div>
      <div className="pointer-events-none absolute bottom-2 right-2 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono bg-[#061122]/70 border border-sky-200/25 text-sky-100 backdrop-blur-sm">
        <Camera className="w-2.5 h-2.5 text-cyan-300" />
        {total} 张
      </div>
    </button>
  )
}

export function PanoramaTimeline({ visits, onLocateOnMap }: PanoramaTimelineProps) {
  const scrollerRef = useRef<HTMLDivElement | null>(null)
  const [selectedYear, setSelectedYear] = useState<string>('ALL')
  const [previewPhoto, setPreviewPhoto] = useState<{ photo: Photo; cityName: string } | null>(null)

  const sortedVisits = useMemo(() => {
    return visits
      .filter((v) => v.is_visited)
      .sort((a, b) => {
        if (!a.visit_date && !b.visit_date) return a.city_name.localeCompare(b.city_name)
        if (!a.visit_date) return 1
        if (!b.visit_date) return -1
        const cmp = a.visit_date.localeCompare(b.visit_date)
        return cmp !== 0 ? cmp : (a.sort_order || 0) - (b.sort_order || 0)
      })
  }, [visits])

  // Dynamically extract available years from actual data
  const years = useMemo(() => {
    const set = new Set<string>()
    sortedVisits.forEach((v) => {
      if (v.visit_date && v.visit_date.length >= 4) {
        set.add(v.visit_date.slice(0, 4))
      }
    })
    return Array.from(set).sort()
  }, [sortedVisits])

  const filteredVisits = useMemo(() => {
    if (selectedYear === 'ALL') return sortedVisits
    return sortedVisits.filter((v) => v.visit_date?.startsWith(selectedYear))
  }, [sortedVisits, selectedYear])

  // Convert vertical mouse wheel to horizontal scroll while preserving native touchpad horizontal swipe
  useEffect(() => {
    const el = scrollerRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        e.preventDefault()
        el.scrollLeft += e.deltaY * 1.15
      }
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  // Close photo modal on ESC
  useEffect(() => {
    if (!previewPhoto) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPreviewPhoto(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [previewPhoto])

  function scrollByStep(delta: number) {
    scrollerRef.current?.scrollBy({ left: delta, behavior: 'smooth' })
  }

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-30 pt-16 bg-misty-canvas overflow-hidden select-none"
    >
      {/* Main horizontal scrolling stage */}
      <div
        ref={scrollerRef}
        className="w-full h-full overflow-x-auto overflow-y-hidden custom-scroll flex items-center"
      >
        {filteredVisits.length === 0 ? (
          <div className="w-full text-center text-sm text-sky-300/65">
            该筛选年份下暂无旅行记录
          </div>
        ) : (
          <div className="relative flex items-center px-20 sm:px-28 min-w-max h-[640px]">
            {/* Central luminous sky-blue horizontal timeline axis */}
            <div
              className="absolute left-12 right-12 top-1/2 -translate-y-1/2 h-[2px] bg-gradient-to-r from-transparent via-sky-400/80 to-transparent"
              style={{
                boxShadow: '0 0 18px rgba(56, 189, 248, 0.75), 0 0 36px rgba(34, 211, 238, 0.4)',
              }}
            />

            {/* Alternating above / below timeline cards */}
            <div className="flex items-center gap-6 sm:gap-10">
              {filteredVisits.map((visit, index) => {
                const isTop = index % 2 === 0
                return (
                  <motion.div
                    key={visit.adcode}
                    initial={{ opacity: 0, y: isTop ? -18 : 18 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: Math.min(index * 0.05, 0.4), duration: 0.35 }}
                    className="relative w-[300px] sm:w-[330px] h-[590px] flex flex-col items-center justify-center shrink-0"
                  >
                    {/* Center timeline node */}
                    <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-20 flex flex-col items-center">
                      <div className="w-4 h-4 rounded-full bg-cyan-300 border-2 border-sky-50 shadow-[0_0_16px_rgba(34,211,238,0.95)]" />
                      <span
                        className={`absolute whitespace-nowrap text-[11px] font-mono text-sky-200/85 px-2 py-0.5 rounded-full bg-[#071324]/85 border border-sky-400/30 ${
                          isTop ? 'top-6' : 'bottom-6'
                        }`}
                      >
                        {formatVisitDate(visit.visit_date, visit.date_precision, '.')}
                      </span>
                    </div>

                    {/* Vertical glowing connector stem */}
                    <div
                      className={`absolute left-1/2 -translate-x-1/2 w-[1.5px] h-8 bg-gradient-to-b ${
                        isTop
                          ? 'bottom-1/2 from-sky-300/30 to-cyan-300/90'
                          : 'top-1/2 from-cyan-300/90 to-sky-300/30'
                      }`}
                    />

                    {/* Memory glass card (above or below axis) */}
                    <div
                      onClick={() => onLocateOnMap(visit.adcode)}
                      className={`absolute left-0 right-0 cursor-pointer glass-panel rounded-2xl p-4 hover:border-cyan-300/60 hover:shadow-[0_0_28px_rgba(56,189,248,0.22)] transition-all group ${
                        isTop ? 'bottom-[calc(50%+30px)]' : 'top-[calc(50%+30px)]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-2.5">
                        <div className="flex items-center gap-2 min-w-0">
                          <MapPin className="w-4 h-4 text-cyan-300 shrink-0" />
                          <h3 className="text-base font-bold text-sky-50 truncate group-hover:text-cyan-200 transition-colors">
                            {visit.city_name}
                          </h3>
                          <span className="text-[11px] text-sky-300/60 shrink-0">
                            {shortProvinceName(visit.province_name)}
                          </span>
                        </div>
                        <span className="flex items-center gap-1 text-[11px] font-mono text-sky-300/75 shrink-0">
                          <Calendar className="w-3 h-3 text-sky-400" />
                          {formatVisitDate(visit.visit_date, visit.date_precision, '.')}
                        </span>
                      </div>

                      <CoverHeroThumb
                        visit={visit}
                        onPhotoClick={(photo) => setPreviewPhoto({ photo, cityName: visit.city_name })}
                      />

                      {visit.note && (
                        <p className="mt-2.5 text-xs text-sky-100/80 leading-relaxed line-clamp-2">
                          {visit.note}
                        </p>
                      )}

                      {visit.tags.length > 0 && (
                        <div className="mt-2.5 flex flex-wrap gap-1.5">
                          {visit.tags.slice(0, 4).map((tag) => (
                            <span
                              key={tag}
                              className="px-2 py-0.5 rounded-full text-[10px] bg-sky-400/12 border border-sky-400/25 text-sky-200"
                            >
                              #{tag}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </motion.div>
                )
              })}
            </div>
          </div>
        )}
      </div>

      {/* Floating bottom year filter capsule + clean left/right scroll buttons (never overlaps axis dates) */}
      <div className="fixed bottom-6 inset-x-0 z-30 flex items-center justify-center gap-2.5 pointer-events-none px-4">
        <button
          onClick={() => scrollByStep(-420)}
          title="向左漫游"
          className="pointer-events-auto hidden sm:flex w-9 h-9 rounded-full glass-panel hover:border-sky-300/60 hover:bg-sky-400/20 items-center justify-center text-sky-200 transition-all"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>

        <div className="pointer-events-auto flex items-center gap-1.5 px-2.5 py-1.5 rounded-full glass-panel">
          <button
            onClick={() => setSelectedYear('ALL')}
            className={`px-3.5 py-1 rounded-full text-xs font-medium transition-all ${
              selectedYear === 'ALL'
                ? 'bg-gradient-to-r from-sky-300 to-cyan-300 text-slate-950 shadow-glow-sky'
                : 'text-sky-200/80 hover:text-sky-50 hover:bg-sky-400/15'
            }`}
          >
            全部
          </button>
          {years.map((year) => (
            <button
              key={year}
              onClick={() => setSelectedYear(year)}
              className={`px-3.5 py-1 rounded-full text-xs font-mono font-medium transition-all ${
                selectedYear === year
                  ? 'bg-gradient-to-r from-sky-300 to-cyan-300 text-slate-950 shadow-glow-sky'
                  : 'text-sky-200/80 hover:text-sky-50 hover:bg-sky-400/15'
              }`}
            >
              {year}
            </button>
          ))}
        </div>

        <button
          onClick={() => scrollByStep(420)}
          title="向右漫游"
          className="pointer-events-auto hidden sm:flex w-9 h-9 rounded-full glass-panel hover:border-sky-300/60 hover:bg-sky-400/20 items-center justify-center text-sky-200 transition-all"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>

      {/* Hint text */}
      <div className="hidden md:block fixed bottom-7 right-6 z-20 text-[11px] text-sky-300/50">
        滚轮横向漫游 · 点击卡片返回地图定位
      </div>

      {/* Single photo lightbox */}
      <AnimatePresence>
        {previewPhoto && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setPreviewPhoto(null)}
            className="fixed inset-0 z-50 bg-[#040a14]/90 backdrop-blur-md flex items-center justify-center p-6"
          >
            <button
              onClick={() => setPreviewPhoto(null)}
              className="fixed top-5 right-5 p-2 rounded-full glass-subtle text-sky-200 hover:text-white"
            >
              <X className="w-5 h-5" />
            </button>
            <motion.div
              initial={{ scale: 0.94, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.94, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="max-w-4xl max-h-[85vh] flex flex-col items-center gap-3"
            >
              <img
                src={resolveMediaUrl(previewPhoto.photo.file_path)}
                alt={previewPhoto.photo.caption || previewPhoto.cityName}
                className="max-h-[75vh] max-w-full rounded-2xl border border-sky-300/45 shadow-[0_0_40px_rgba(34,211,238,0.28)] object-contain"
              />
              <div className="px-4 py-1.5 rounded-full glass-panel text-xs text-sky-100">
                <span className="font-semibold text-cyan-200">{previewPhoto.cityName}</span>
                {previewPhoto.photo.caption && (
                  <span className="text-sky-200/85"> · {previewPhoto.photo.caption}</span>
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  )
}
