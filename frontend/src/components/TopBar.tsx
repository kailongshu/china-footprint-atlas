import { ArrowLeft, Camera, Lock, MapPin, Sparkles, Unlock } from 'lucide-react'
import type { AppView } from '../types'

interface TopBarProps {
  view: AppView
  visitedCount: number
  photoCount: number
  isAdmin: boolean
  onBackToMap: () => void
  onOpenGravity: () => void
  onOpenAdminModal: () => void
}

export function TopBar({
  view,
  visitedCount,
  photoCount,
  isAdmin,
  onBackToMap,
  onOpenGravity,
  onOpenAdminModal,
}: TopBarProps) {
  return (
    <header className="fixed top-0 left-0 right-0 z-40 h-16 px-3 sm:px-6 flex items-center justify-between gap-2 bg-[#07101d]/42 backdrop-blur-[6px] border-b border-sky-200/15 will-change-transform">
      {/* Left: Brand or Back button */}
      <div className="flex items-center gap-2 sm:gap-3 min-w-0 shrink">
        {view === 'map' ? (
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <div className="relative w-8 h-8 sm:w-9 sm:h-9 shrink-0 rounded-xl bg-gradient-to-br from-sky-400/25 to-cyan-500/15 border border-sky-400/40 flex items-center justify-center animate-glow-sky">
              <MapPin className="w-4 h-4 sm:w-5 sm:h-5 text-sky-300" strokeWidth={2.2} />
            </div>
            <div className="min-w-0">
              <h1 className="text-sm sm:text-lg font-semibold tracking-wide text-sky-50 leading-tight whitespace-nowrap truncate">
                记录我的中国行
              </h1>
              <p className="hidden sm:block text-[11px] text-sky-300/65 tracking-widest uppercase whitespace-nowrap">
                China Footprint Atlas
              </p>
            </div>
          </div>
        ) : (
          <button
            onClick={onBackToMap}
            className="group flex items-center gap-1.5 sm:gap-2 px-3 sm:px-3.5 py-1.5 rounded-full glass-subtle hover:border-sky-300/50 hover:bg-sky-400/15 text-sky-100 text-xs sm:text-sm whitespace-nowrap transition-all"
          >
            <ArrowLeft className="w-4 h-4 text-sky-300 group-hover:-translate-x-0.5 transition-transform" />
            <span>返回地图</span>
          </button>
        )}
      </div>

      {/* Center title on sub-views */}
      {view === 'panorama' && (
        <div className="hidden md:flex items-center gap-2 text-sky-100 font-medium tracking-wide">
          <span className="w-2 h-2 rounded-full bg-cyan-400 shadow-[0_0_10px_#22d3ee]" />
          <span>我的旅行轨迹 · 图文全景</span>
        </div>
      )}
      {view === 'gravity' && (
        <div className="hidden md:flex items-center gap-2 text-sky-100 font-medium tracking-wide">
          <Sparkles className="w-4 h-4 text-cyan-300" />
          <span>
            引力相册 · <span className="text-sky-300">{photoCount}</span> 张记忆
          </span>
        </div>
      )}

      {/* Right: Gravity Album CTA + Stats + Admin Lock */}
      <div className="flex items-center gap-2 sm:gap-4 shrink-0">
        {view !== 'gravity' && (
          <button
            onClick={onOpenGravity}
            className="group relative flex items-center gap-1 sm:gap-1.5 px-3 sm:px-4 py-1.5 rounded-full text-xs sm:text-sm font-medium whitespace-nowrap text-slate-950 bg-gradient-to-r from-sky-300 via-cyan-300 to-sky-400 hover:brightness-110 shadow-glow-sky hover:shadow-glow-cyan transition-all active:scale-95"
          >
            <span className="text-xs">✦</span>
            <span>引力相册</span>
          </button>
        )}

        <div className="hidden sm:flex items-center gap-3 px-3.5 py-1.5 rounded-full glass-subtle text-xs text-sky-200/85">
          <span className="flex items-center gap-1.5">
            <MapPin className="w-3.5 h-3.5 text-sky-400" />
            已点亮 <strong className="text-sky-100 font-semibold">{visitedCount}</strong> 城
          </span>
          <span className="w-px h-3 bg-sky-400/25" />
          <span className="flex items-center gap-1.5">
            <Camera className="w-3.5 h-3.5 text-cyan-400" />
            珍藏 <strong className="text-sky-100 font-semibold">{photoCount}</strong> 图
          </span>
        </div>

        <button
          onClick={onOpenAdminModal}
          title={isAdmin ? '已解锁编辑模式（点击管理）' : '点击解锁管理员编辑模式'}
          className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-xs border transition-all ${
            isAdmin
              ? 'bg-sky-400/20 border-sky-300/50 text-sky-100 shadow-[0_0_12px_rgba(56,189,248,0.3)]'
              : 'glass-subtle border-sky-400/20 text-sky-300/75 hover:text-sky-100 hover:border-sky-300/45'
          }`}
        >
          {isAdmin ? (
            <>
              <Unlock className="w-3.5 h-3.5 text-cyan-300" />
              <span className="hidden md:inline">编辑中</span>
            </>
          ) : (
            <>
              <Lock className="w-3.5 h-3.5" />
              <span className="hidden md:inline">访客态</span>
            </>
          )}
        </button>
      </div>
    </header>
  )
}
