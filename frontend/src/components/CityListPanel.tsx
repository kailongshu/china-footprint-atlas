import { useMemo, useState } from 'react'
import { Calendar, Image as ImageIcon, MapPin, Search, Sparkles, X } from 'lucide-react'
import type { CityVisit } from '../types'
import type { SearchableCity } from '../data/geo'
import { shortProvinceName } from '../data/geo'
import { formatVisitDate, resolveMediaUrl } from '../api/client'
import { getPhotosCoverFirst } from '../utils/photoHelpers'

interface CityListPanelProps {
  cities: SearchableCity[]
  visits: CityVisit[]
  selectedAdcode: string | null
  onSelectCity: (city: SearchableCity) => void
  onSelectVisit: (adcode: string) => void
}

export function CityListPanel({
  cities,
  visits,
  selectedAdcode,
  onSelectCity,
  onSelectVisit,
}: CityListPanelProps) {
  const [query, setQuery] = useState('')

  const visitedSet = useMemo(() => {
    const set = new Set<string>()
    visits.forEach((v) => {
      if (v.is_visited) set.add(v.adcode)
    })
    return set
  }, [visits])

  // Fuzzy search across all 371 cities (Chinese, fullName, province, full pinyin, pinyin initials)
  const searchResults = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return []
    const scored: { city: SearchableCity; score: number }[] = []
    for (const c of cities) {
      let score = 0
      if (c.name.toLowerCase() === q || c.fullName.toLowerCase() === q) score = 100
      else if (c.name.toLowerCase().startsWith(q)) score = 90
      else if (c.name.toLowerCase().includes(q) || c.fullName.toLowerCase().includes(q)) score = 80
      else if (c.pinyinInitials === q) score = 78
      else if (c.pinyinInitials.startsWith(q)) score = 72
      else if (c.pinyinFull.startsWith(q)) score = 68
      else if (c.pinyinFull.includes(q)) score = 55
      else if (c.province.toLowerCase().includes(q) || c.provincePinyin.includes(q)) score = 40

      if (score > 0) {
        if (visitedSet.has(c.adcode)) score += 5
        scored.push({ city: c, score })
      }
    }
    scored.sort((a, b) => b.score - a.score)
    return scored.slice(0, 18).map((s) => s.city)
  }, [query, cities, visitedSet])

  // Visited cities sorted newest first for memory browsing
  const visitedCities = useMemo(() => {
    return visits
      .filter((v) => v.is_visited)
      .sort((a, b) => {
        if (!a.visit_date && !b.visit_date) return a.city_name.localeCompare(b.city_name)
        if (!a.visit_date) return 1
        if (!b.visit_date) return -1
        return b.visit_date.localeCompare(a.visit_date)
      })
  }, [visits])

  return (
    <div className="h-full flex flex-col gap-3 min-h-0">
      {/* Search box */}
      <div className="relative shrink-0">
        <Search className="w-4 h-4 text-sky-400/75 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="搜索全国 371 城（支持汉字 / 拼音首字母）..."
          className="w-full pl-10 pr-9 py-2.5 rounded-xl bg-[#071324]/40 border border-sky-200/22 focus:border-sky-300/70 focus:outline-none text-sm text-sky-50 placeholder:text-sky-200/50 transition-colors"
        />
        {query && (
          <button
            onClick={() => setQuery('')}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-sky-300/60 hover:text-sky-100 hover:bg-sky-400/15"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Search dropdown list OR Visited city cards */}
      {query.trim() ? (
        <div className="flex-1 overflow-y-auto custom-scroll space-y-1.5 pr-1">
          <div className="flex items-center justify-between px-1 text-[11px] text-sky-300/65">
            <span>搜索结果</span>
            <span>找到 {searchResults.length} 座城市</span>
          </div>
          {searchResults.length === 0 ? (
            <div className="py-12 text-center text-xs text-sky-300/55">
              未匹配到「{query}」，试试城市简称或拼音首字母（如 cs / cd）
            </div>
          ) : (
            searchResults.map((city) => {
              const lit = visitedSet.has(city.adcode)
              return (
                <button
                  key={city.adcode}
                  onClick={() => {
                    onSelectCity(city)
                    setQuery('')
                  }}
                  className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl bg-[#081529]/38 hover:bg-sky-400/18 border border-sky-200/16 hover:border-sky-300/45 transition-all text-left group"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        lit
                          ? 'bg-cyan-300 shadow-[0_0_10px_#22d3ee]'
                          : 'bg-sky-400/35 group-hover:bg-sky-300'
                      }`}
                    />
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-sky-50 truncate">{city.name}</div>
                      <div className="text-[11px] text-sky-300/60 truncate">
                        {city.fullName !== city.name ? `${city.fullName} · ` : ''}
                        {shortProvinceName(city.province)}
                      </div>
                    </div>
                  </div>

                  <span
                    className={`shrink-0 px-2 py-0.5 rounded-full text-[10px] border ${
                      lit
                        ? 'bg-cyan-400/15 border-cyan-300/40 text-cyan-200'
                        : 'bg-sky-400/10 border-sky-400/20 text-sky-300/70'
                    }`}
                  >
                    {lit ? '已点亮' : '去点亮'}
                  </span>
                </button>
              )
            })
          )}
        </div>
      ) : (
        <div className="flex-1 flex flex-col min-h-0">
          <div className="flex items-center justify-between px-0.5 pb-2 shrink-0">
            <span className="text-xs font-medium text-sky-200/85 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-cyan-300" />
              已点亮城市
            </span>
            <span className="text-[11px] text-sky-300/60 font-mono">{visitedCities.length} 座</span>
          </div>

          <div className="flex-1 overflow-y-auto custom-scroll space-y-2.5 pr-1">
            {visitedCities.length === 0 ? (
              <div className="py-12 text-center space-y-2">
                <MapPin className="w-7 h-7 text-sky-400/40 mx-auto" />
                <p className="text-xs text-sky-300/60">点击地图任意蓝点或搜索城市，开启中国行记录</p>
              </div>
            ) : (
              visitedCities.map((visit) => {
                const isSelected = selectedAdcode === visit.adcode
                const photos = getPhotosCoverFirst(visit)
                const previewPhotos = photos.slice(0, 4)
                const extraCount = Math.max(0, photos.length - 4)

                return (
                  <button
                    key={visit.adcode}
                    onClick={() => onSelectVisit(visit.adcode)}
                    className={`w-full text-left rounded-2xl p-3 border transition-all group ${
                      isSelected
                        ? 'bg-sky-400/20 border-cyan-300/60 shadow-[0_0_20px_rgba(34,211,238,0.18)]'
                        : 'bg-[#081529]/36 border-sky-200/16 hover:bg-sky-400/14 hover:border-sky-300/40'
                    }`}
                  >
                    {/* Header */}
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="w-2 h-2 rounded-full bg-cyan-300 shadow-[0_0_8px_#22d3ee] shrink-0" />
                        <h3 className="text-sm font-semibold text-sky-50 truncate group-hover:text-cyan-200 transition-colors">
                          {visit.city_name}
                        </h3>
                        <span className="text-[11px] text-sky-300/55 shrink-0">
                          {shortProvinceName(visit.province_name)}
                        </span>
                      </div>

                      <span className="flex items-center gap-1 text-[11px] font-mono text-sky-300/75 shrink-0">
                        <Calendar className="w-3 h-3 text-sky-400/70" />
                        {formatVisitDate(visit.visit_date, visit.date_precision, '.')}
                      </span>
                    </div>

                    {/* Note snippet */}
                    {visit.note && (
                      <p className="mt-1.5 text-xs text-sky-200/70 line-clamp-2 leading-relaxed">
                        {visit.note}
                      </p>
                    )}

                    {/* Up to 4 rounded thumbnails with +N overlay */}
                    {previewPhotos.length > 0 && (
                      <div className="mt-2.5 grid grid-cols-4 gap-1.5">
                        {previewPhotos.map((photo, idx) => (
                          <div
                            key={photo.id}
                            className="relative aspect-square rounded-lg overflow-hidden bg-slate-900 border border-sky-400/15"
                          >
                            <img
                              src={resolveMediaUrl(photo.thumb_path || photo.file_path)}
                              alt={photo.caption || visit.city_name}
                              loading="lazy"
                              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                            />
                            {idx === 3 && extraCount > 0 && (
                              <div className="absolute inset-0 bg-[#07101d]/75 backdrop-blur-[2px] flex items-center justify-center text-xs font-semibold text-sky-100">
                                +{extraCount}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Blue tag capsules */}
                    {visit.tags.length > 0 && (
                      <div className="mt-2.5 flex flex-wrap gap-1.5">
                        {visit.tags.slice(0, 5).map((tag) => (
                          <span
                            key={tag}
                            className="px-2 py-0.5 rounded-full text-[10px] bg-sky-400/12 border border-sky-400/25 text-sky-200/90"
                          >
                            #{tag}
                          </span>
                        ))}
                        {photos.length === 0 && (
                          <span className="ml-auto flex items-center gap-1 text-[10px] text-sky-300/45">
                            <ImageIcon className="w-3 h-3" /> 0
                          </span>
                        )}
                      </div>
                    )}
                  </button>
                )
              })
            )}
          </div>
        </div>
      )}
    </div>
  )
}
