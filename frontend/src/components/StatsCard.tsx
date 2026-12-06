import { useMemo } from 'react'
import { Compass, Layers, MapPin } from 'lucide-react'
import type { CityVisit, StatsTab } from '../types'
import { shortProvinceName } from '../data/geo'

interface StatsCardProps {
  totalCities: number
  totalProvinces: number
  visits: CityVisit[]
  activeTab: StatsTab
  selectedAdcode: string | null
  onTabChange: (tab: StatsTab) => void
  onSelectVisit: (adcode: string) => void
}

export function StatsCard({
  totalCities,
  totalProvinces,
  visits,
  activeTab,
  selectedAdcode,
  onTabChange,
  onSelectVisit,
}: StatsCardProps) {
  const visitedList = useMemo(() => visits.filter((v) => v.is_visited), [visits])

  const provinceGroups = useMemo(() => {
    const map = new Map<
      string,
      { provinceAdcode: string; provinceName: string; shortName: string; cities: CityVisit[] }
    >()
    for (const v of visitedList) {
      const key = v.province_adcode || v.province_name
      const entry = map.get(key) || {
        provinceAdcode: v.province_adcode,
        provinceName: v.province_name,
        shortName: shortProvinceName(v.province_name),
        cities: [],
      }
      entry.cities.push(v)
      map.set(key, entry)
    }
    return Array.from(map.values()).sort((a, b) => b.cities.length - a.cities.length)
  }, [visitedList])

  const cityPct = totalCities > 0 ? Math.min(100, (visitedList.length / totalCities) * 100) : 0
  const provPct = totalProvinces > 0 ? Math.min(100, (provinceGroups.length / totalProvinces) * 100) : 0

  return (
    <section className="glass-panel rounded-2xl p-4 flex flex-col gap-3.5">
      {/* Header + Segmented control */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Compass className="w-4 h-4 text-sky-400" />
          <h2 className="text-sm font-semibold text-sky-50 tracking-wide">点亮统计</h2>
        </div>

        <div className="flex items-center p-0.5 rounded-lg bg-[#071324]/40 border border-sky-200/20 text-[11px]">
          <button
            onClick={() => onTabChange('city')}
            className={`px-2.5 py-1 rounded-md transition-all ${
              activeTab === 'city'
                ? 'bg-sky-400/25 text-sky-100 shadow-[0_0_10px_rgba(56,189,248,0.28)] font-medium'
                : 'text-sky-300/65 hover:text-sky-100'
            }`}
          >
            城市视图
          </button>
          <button
            onClick={() => onTabChange('province')}
            className={`px-2.5 py-1 rounded-md transition-all ${
              activeTab === 'province'
                ? 'bg-sky-400/25 text-sky-100 shadow-[0_0_10px_rgba(56,189,248,0.28)] font-medium'
                : 'text-sky-300/65 hover:text-sky-100'
            }`}
          >
            省份视图
          </button>
        </div>
      </div>

      {activeTab === 'city' ? (
        <div className="space-y-3.5">
          <p className="text-xs leading-relaxed text-sky-200/80">
            足迹已覆盖全国{' '}
            <span className="text-cyan-300 font-semibold">{provPct.toFixed(1)}%</span> 的省级版图，点亮{' '}
            <span className="text-sky-100 font-semibold">{visitedList.length}</span> 座城市星火。
          </p>

          {/* City progress bar */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="text-sky-300/80 flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-sky-400" />
                城市进度
              </span>
              <span className="font-mono text-sky-100">
                {visitedList.length} <span className="text-sky-300/50">/ {totalCities}</span>
              </span>
            </div>
            <div className="h-2 rounded-full bg-sky-950/90 border border-sky-400/15 overflow-hidden">
              <div
                style={{ width: `${Math.max(cityPct, visitedList.length > 0 ? 2.5 : 0)}%` }}
                className="h-full rounded-full bg-gradient-to-r from-sky-500 via-sky-400 to-cyan-300 shadow-[0_0_12px_rgba(56,189,248,0.8)] transition-all duration-500"
              />
            </div>
          </div>

          {/* Province progress bar */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="text-sky-300/80 flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-cyan-400" />
                省份进度
              </span>
              <span className="font-mono text-sky-100">
                {provinceGroups.length} <span className="text-sky-300/50">/ {totalProvinces}</span>
              </span>
            </div>
            <div className="h-2 rounded-full bg-sky-950/90 border border-sky-400/15 overflow-hidden">
              <div
                style={{ width: `${Math.max(provPct, provinceGroups.length > 0 ? 4 : 0)}%` }}
                className="h-full rounded-full bg-gradient-to-r from-blue-500 via-sky-400 to-cyan-300 shadow-[0_0_12px_rgba(34,211,238,0.75)] transition-all duration-500"
              />
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-2.5 max-h-[210px] overflow-y-auto custom-scroll pr-1">
          {provinceGroups.length === 0 ? (
            <div className="py-6 text-center text-xs text-sky-300/55">
              还没有点亮任何省份，点击地图城市开始记录吧
            </div>
          ) : (
            provinceGroups.map((group) => (
              <div
                key={group.provinceAdcode || group.provinceName}
                className="rounded-xl bg-[#071324]/36 border border-sky-200/18 px-3 py-2 space-y-1.5"
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-sky-100">{group.shortName}</span>
                  <span className="text-[11px] text-sky-300/65">{group.cities.length} 城</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {group.cities.map((c) => {
                    const active = selectedAdcode === c.adcode
                    return (
                      <button
                        key={c.adcode}
                        onClick={() => onSelectVisit(c.adcode)}
                        className={`px-2 py-0.5 rounded-full text-[11px] border transition-all ${
                          active
                            ? 'bg-cyan-400/25 border-cyan-300/70 text-cyan-100 shadow-[0_0_10px_rgba(34,211,238,0.4)]'
                            : 'bg-sky-400/10 border-sky-400/20 text-sky-200 hover:bg-sky-400/20 hover:border-sky-300/45'
                        }`}
                      >
                        {c.city_name}
                      </button>
                    )
                  })}
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </section>
  )
}
