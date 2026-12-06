import { useMemo } from 'react'
import { GalleryHorizontalEnd, GitCommitHorizontal, Route } from 'lucide-react'
import type { CityVisit } from '../types'
import { formatVisitDate } from '../api/client'

interface TrajectoryCardProps {
  visits: CityVisit[]
  showLinearTrack: boolean
  selectedAdcode: string | null
  onToggleLinearTrack: () => void
  onOpenPanorama: () => void
  onSelectVisit: (adcode: string) => void
}

const COLS_PER_ROW = 3

export function TrajectoryCard({
  visits,
  showLinearTrack,
  selectedAdcode,
  onToggleLinearTrack,
  onOpenPanorama,
  onSelectVisit,
}: TrajectoryCardProps) {
  const { dated, undated } = useMemo(() => {
    const active = visits.filter((v) => v.is_visited)
    const withDate = active
      .filter((v) => Boolean(v.visit_date))
      .sort((a, b) => {
        const cmp = (a.visit_date || '').localeCompare(b.visit_date || '')
        if (cmp !== 0) return cmp
        return (a.sort_order || 0) - (b.sort_order || 0)
      })
    const withoutDate = active.filter((v) => !v.visit_date)
    return { dated: withDate, undated: withoutDate }
  }, [visits])

  // Build snake (S-shaped) rows: even rows L->R, odd rows R->L
  const snakeRows = useMemo(() => {
    const rows: { rowIndex: number; reversed: boolean; items: CityVisit[] }[] = []
    for (let i = 0; i < dated.length; i += COLS_PER_ROW) {
      const rowIndex = Math.floor(i / COLS_PER_ROW)
      rows.push({
        rowIndex,
        reversed: rowIndex % 2 === 1,
        items: dated.slice(i, i + COLS_PER_ROW),
      })
    }
    return rows
  }, [dated])

  return (
    <section className="glass-panel rounded-2xl p-4 flex flex-col gap-3 min-h-0 flex-1 overflow-hidden">
      {/* Header */}
      <div className="flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2">
          <Route className="w-4 h-4 text-cyan-400" />
          <h2 className="text-sm font-semibold text-sky-50 tracking-wide">我的旅行轨迹</h2>
        </div>
        <span className="text-[11px] text-sky-300/60 font-mono">{dated.length} 站</span>
      </div>

      {/* Dual mode buttons */}
      <div className="grid grid-cols-2 gap-2 shrink-0">
        <button
          onClick={onToggleLinearTrack}
          className={`flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-xl text-xs font-medium border transition-all ${
            showLinearTrack
              ? 'bg-sky-400/25 border-sky-300/60 text-sky-50 shadow-[0_0_16px_rgba(56,189,248,0.3)]'
              : 'bg-[#071324]/38 border-sky-200/20 text-sky-200/85 hover:border-sky-300/45 hover:text-sky-50'
          }`}
        >
          <GitCommitHorizontal className="w-3.5 h-3.5 text-cyan-300" />
          <span>线性轨迹</span>
          <span
            className={`w-1.5 h-1.5 rounded-full ${
              showLinearTrack ? 'bg-cyan-300 shadow-[0_0_8px_#22d3ee]' : 'bg-sky-400/30'
            }`}
          />
        </button>

        <button
          onClick={onOpenPanorama}
          className="flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-xl text-xs font-medium border bg-gradient-to-r from-sky-500/20 to-cyan-500/20 border-sky-400/35 text-sky-100 hover:border-cyan-300/70 hover:from-sky-500/30 hover:to-cyan-500/30 transition-all"
        >
          <GalleryHorizontalEnd className="w-3.5 h-3.5 text-sky-300" />
          <span>图文轨迹</span>
        </button>
      </div>

      {/* Compact S-shaped snake timeline */}
      <div className="flex-1 overflow-y-auto custom-scroll pr-1 pt-1">
        {dated.length === 0 ? (
          <div className="py-8 text-center text-xs text-sky-300/55">
            为点亮城市设置到访时间后，将自动串联专属旅行轨迹
          </div>
        ) : (
          <div className="space-y-0 pb-2">
            {snakeRows.map((row, idx) => {
              const hasNextRow = idx < snakeRows.length - 1
              return (
                <div key={row.rowIndex} className="relative">
                  {/* Horizontal track bar spanning strictly between occupied columns */}
                  <div className="relative px-2 py-2.5">
                    {row.items.length > 1 && (() => {
                      const firstCol = row.reversed ? COLS_PER_ROW - row.items.length : 0
                      const lastCol = row.reversed ? COLS_PER_ROW - 1 : row.items.length - 1
                      const leftPct = ((firstCol + 0.5) / COLS_PER_ROW) * 100
                      const rightPct = ((COLS_PER_ROW - 0.5 - lastCol) / COLS_PER_ROW) * 100
                      return (
                        <div
                          className="absolute top-[22px] h-[2px] bg-gradient-to-r from-sky-400/40 via-cyan-300/70 to-sky-400/40 pointer-events-none"
                          style={{
                            left: `calc(${leftPct}% + 4px)`,
                            right: `calc(${rightPct}% + 4px)`,
                            boxShadow: '0 0 8px rgba(56, 189, 248, 0.45)',
                          }}
                        />
                      )
                    })()}

                    <div
                      className={`grid grid-cols-3 gap-1.5 relative z-10 ${
                        row.reversed ? 'direction-rtl' : ''
                      }`}
                    >
                      {(row.reversed
                        ? [...Array(COLS_PER_ROW - row.items.length).fill(null), ...[...row.items].reverse()]
                        : [...row.items, ...Array(COLS_PER_ROW - row.items.length).fill(null)]
                      ).map((visit: CityVisit | null, colIdx) => {
                        if (!visit) {
                          return <div key={`empty-${row.rowIndex}-${colIdx}`} />
                        }
                        const isSelected = selectedAdcode === visit.adcode
                        const orderNum =
                          row.rowIndex * COLS_PER_ROW +
                          (row.reversed
                            ? row.items.length - 1 - (colIdx - (COLS_PER_ROW - row.items.length))
                            : colIdx) +
                          1
                        return (
                          <button
                            key={visit.adcode}
                            onClick={() => onSelectVisit(visit.adcode)}
                            className="group flex flex-col items-center text-center focus:outline-none"
                          >
                            <div
                              className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-mono border transition-all ${
                                isSelected
                                  ? 'bg-cyan-300 text-slate-950 border-sky-100 scale-110 shadow-[0_0_14px_rgba(34,211,238,0.95)] font-bold'
                                  : 'bg-[#0b1b32] text-sky-200 border-sky-400/55 group-hover:border-cyan-300 group-hover:bg-sky-400/25 group-hover:scale-105'
                              }`}
                            >
                              {orderNum}
                            </div>
                            <span
                              className={`mt-1.5 text-xs font-medium truncate max-w-[78px] transition-colors ${
                                isSelected ? 'text-cyan-200' : 'text-sky-100 group-hover:text-cyan-200'
                              }`}
                            >
                              {visit.city_name}
                            </span>
                            <span className="text-[10px] font-mono text-sky-300/60">
                              {formatVisitDate(visit.visit_date, 'month', '.')}
                            </span>
                          </button>
                        )
                      })}
                    </div>
                  </div>

                  {/* S-curve connector down to next row (on right for even row, on left for odd row) */}
                  {hasNextRow && (
                    <div
                      className={`h-5 flex items-center ${
                        row.reversed ? 'justify-start pl-7' : 'justify-end pr-7'
                      }`}
                    >
                      <div className="w-[2px] h-full bg-gradient-to-b from-cyan-300/65 to-sky-400/40 shadow-[0_0_8px_rgba(56,189,248,0.5)] relative">
                        <div
                          className={`absolute top-1/2 -translate-y-1/2 w-1.5 h-1.5 rounded-full bg-cyan-300/80 ${
                            row.reversed ? '-left-[2px]' : '-left-[2px]'
                          }`}
                        />
                      </div>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}

        {undated.length > 0 && (
          <div className="mt-3 pt-2.5 border-t border-sky-400/15">
            <div className="text-[11px] text-sky-300/60 mb-1.5">未记日期（不连入轨迹线）</div>
            <div className="flex flex-wrap gap-1.5">
              {undated.map((v) => (
                <button
                  key={v.adcode}
                  onClick={() => onSelectVisit(v.adcode)}
                  className="px-2 py-0.5 rounded-full text-[11px] bg-sky-400/10 border border-sky-400/20 text-sky-200 hover:border-sky-300/50"
                >
                  {v.city_name}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  )
}
