import { useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Compass,
  GalleryHorizontalEnd,
  GitCommitHorizontal,
  Loader2,
  RefreshCw,
  Search,
  X,
} from 'lucide-react'
import type { AppView, CityVisit, StatsTab } from './types'
import { api, getStoredToken, setStoredToken, STORAGE_MODE } from './api/client'
import { loadChinaGeoJson, loadCities, type SearchableCity } from './data/geo'
import { TopBar } from './components/TopBar'
import { ChinaMap } from './components/ChinaMap'
import { StatsCard } from './components/StatsCard'
import { TrajectoryCard } from './components/TrajectoryCard'
import { CityListPanel } from './components/CityListPanel'
import { CityDetailDrawer } from './components/CityDetailDrawer'
import { PanoramaTimeline } from './components/PanoramaTimeline'
import { GravityAlbum } from './components/GravityAlbum'
import { AdminLoginModal } from './components/AdminLoginModal'

const TOTAL_PROVINCES = 34

export default function App() {
  const [view, setView] = useState<AppView>('map')
  const [statsTab, setStatsTab] = useState<StatsTab>('city')
  const [showLinearTrack, setShowLinearTrack] = useState<boolean>(true)

  const [geoJson, setGeoJson] = useState<any | null>(null)
  const [cities, setCities] = useState<SearchableCity[]>([])
  const [visits, setVisits] = useState<CityVisit[]>([])
  const [albumCountOverride, setAlbumCountOverride] = useState<number | null>(null)

  const [selectedAdcode, setSelectedAdcode] = useState<string | null>(null)
  const [focusRequest, setFocusRequest] = useState<{ adcode: string; seq: number } | null>(null)

  const [isAdmin, setIsAdmin] = useState<boolean>(false)
  const [adminModalOpen, setAdminModalOpen] = useState<boolean>(false)
  const [bootLoading, setBootLoading] = useState<boolean>(true)
  const [apiError, setApiError] = useState<string | null>(null)
  const [leftOpen, setLeftOpen] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true,
  )
  const [rightOpen, setRightOpen] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 640 : false,
  )

  const refreshVisits = useCallback(async () => {
    try {
      const list = await api.getVisits(false)
      setVisits(list)
      setAlbumCountOverride(null)
      setApiError(null)
    } catch {
      setApiError(
        STORAGE_MODE === 'github'
          ? '暂时无法读取 GitHub 仓库数据，请检查网络或稍后重试'
          : '后端 API 暂未连接，当前仅展示离线基础地图',
      )
    }
  }, [])

  // Initial boot: load local GeoJSON + 371 cities + visits + verify stored admin token
  useEffect(() => {
    let mounted = true
    async function boot() {
      setBootLoading(true)
      try {
        const [china, cityList] = await Promise.all([loadChinaGeoJson(), loadCities()])
        if (!mounted) return
        setGeoJson(china)
        setCities(cityList)
      } catch (err) {
        if (mounted) setApiError(err instanceof Error ? err.message : '加载地图数据失败')
      }

      await refreshVisits()

      if (getStoredToken()) {
        try {
          const auth = await api.verifyAuth()
          if (mounted) {
            setIsAdmin(auth.authenticated)
            if (!auth.authenticated) setStoredToken(null)
          }
        } catch {
          // Keep current state if backend unreachable
        }
      }

      if (mounted) setBootLoading(false)
    }
    void boot()
    return () => {
      mounted = false
    }
  }, [refreshVisits])

  const cityByAdcode = useMemo(() => {
    const map = new Map<string, SearchableCity>()
    cities.forEach((c) => map.set(c.adcode, c))
    return map
  }, [cities])

  const visitByAdcode = useMemo(() => {
    const map = new Map<string, CityVisit>()
    visits.forEach((v) => map.set(v.adcode, v))
    return map
  }, [visits])

  const visitedCount = useMemo(() => visits.filter((v) => v.is_visited).length, [visits])
  const totalPhotos = useMemo(() => {
    if (albumCountOverride !== null) return albumCountOverride
    return visits.reduce((acc, v) => acc + (v.is_visited ? v.photos?.length || 0 : 0), 0)
  }, [visits, albumCountOverride])

  const selectedCity = selectedAdcode ? cityByAdcode.get(selectedAdcode) || null : null
  const selectedVisit = selectedAdcode ? visitByAdcode.get(selectedAdcode) || null : null

  const toggleLeftPanel = useCallback(() => {
    setLeftOpen((prev) => {
      const next = !prev
      if (next && typeof window !== 'undefined' && window.innerWidth < 1024) {
        setRightOpen(false)
      }
      return next
    })
  }, [])

  const toggleRightPanel = useCallback(() => {
    setRightOpen((prev) => {
      const next = !prev
      if (next && typeof window !== 'undefined' && window.innerWidth < 1024) {
        setLeftOpen(false)
      }
      return next
    })
  }, [])

  const handleSelectCity = useCallback((city: SearchableCity, shouldFocus = true) => {
    setSelectedAdcode(city.adcode)
    setRightOpen(true)
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      setLeftOpen(false)
    }
    if (shouldFocus) {
      setFocusRequest((prev) => ({ adcode: city.adcode, seq: (prev?.seq || 0) + 1 }))
    }
  }, [])

  const handleSelectByAdcode = useCallback(
    (adcode: string) => {
      const city = cityByAdcode.get(adcode)
      if (city) {
        setView('map')
        handleSelectCity(city, true)
      }
    },
    [cityByAdcode, handleSelectCity],
  )

  const bgStyle = useMemo(() => {
    const bgUrl =
      typeof document !== 'undefined'
        ? new URL(`${import.meta.env.BASE_URL}bg/misurina-4k.webp`, document.baseURI).href
        : `${import.meta.env.BASE_URL}bg/misurina-4k.webp`
    return {
      '--app-bg-image': `url("${bgUrl}")`,
    } as CSSProperties
  }, [])

  const handleMapSelectCity = useCallback(
    (city: SearchableCity) => handleSelectCity(city, true),
    [handleSelectCity],
  )

  return (
    <div style={bgStyle} className="w-screen h-screen bg-misty-canvas relative overflow-hidden">
      {/* Persistent Top Navigation Bar */}
      <TopBar
        view={view}
        visitedCount={visitedCount}
        photoCount={totalPhotos}
        isAdmin={isAdmin}
        onBackToMap={() => setView('map')}
        onOpenGravity={() => setView('gravity')}
        onOpenAdminModal={() => setAdminModalOpen(true)}
      />

      {/* Main Map Workspace (never display:none so ECharts keeps exact viewport geometry) */}
      <main
        aria-hidden={view !== 'map'}
        className={`w-full h-full pt-16 relative ${
          view !== 'map' ? 'pointer-events-none' : ''
        }`}
      >
        {bootLoading ? (
          <div className="w-full h-full flex flex-col items-center justify-center gap-3 text-sky-300/80">
            <Loader2 className="w-8 h-8 animate-spin text-cyan-300" />
            <p className="text-xs tracking-wider">正在加载中国版图与 371 城坐标...</p>
          </div>
        ) : (
          <ChinaMap
            geoJson={geoJson}
            cities={cities}
            visits={visits}
            statsTab={statsTab}
            showLinearTrack={showLinearTrack}
            selectedAdcode={selectedAdcode}
            focusRequest={focusRequest}
            isActive={view === 'map'}
            leftPanelOpen={leftOpen}
            rightPanelOpen={rightOpen}
            onSelectCity={handleMapSelectCity}
          />
        )}

        {/* API offline notice banner */}
        {apiError && (
          <div className="fixed top-20 inset-x-0 z-30 flex justify-center pointer-events-none px-4">
            <div className="pointer-events-auto flex items-center gap-2 px-4 py-2 rounded-full glass-panel text-xs text-sky-200 border-sky-300/35">
              <AlertCircle className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
              <span>{apiError}</span>
              <button
                onClick={() => void refreshVisits()}
                className="ml-1 inline-flex items-center gap-1 text-cyan-300 hover:text-cyan-100 whitespace-nowrap"
              >
                <RefreshCw className="w-3 h-3" />
                重试
              </button>
            </div>
          </div>
        )}

        {/* Compact trajectory quick-actions on medium screens (sm..lg) when left panel is collapsed */}
        {!leftOpen && (
          <div className="hidden sm:flex lg:hidden fixed left-4 top-20 z-20 items-center gap-2">
            <button
              onClick={() => setShowLinearTrack((v) => !v)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs border backdrop-blur-md transition-all ${
                showLinearTrack
                  ? 'bg-sky-400/25 border-sky-300/60 text-sky-50'
                  : 'glass-subtle text-sky-300/80'
              }`}
            >
              <GitCommitHorizontal className="w-3.5 h-3.5 text-cyan-300" />
              <span>线性轨迹</span>
            </button>
            <button
              onClick={() => setView('panorama')}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs glass-subtle border-sky-400/35 text-sky-100 hover:border-cyan-300/60"
            >
              <GalleryHorizontalEnd className="w-3.5 h-3.5 text-sky-300" />
              <span>图文轨迹</span>
            </button>
          </div>
        )}

        {/* Mobile backdrop scrim when a drawer is open (tap outside to close) */}
        {view === 'map' && (leftOpen || rightOpen) && (
          <div
            onClick={() => {
              setLeftOpen(false)
              setRightOpen(false)
            }}
            className="sm:hidden fixed inset-0 top-16 z-20 bg-[#040a14]/40"
          />
        )}

        {/* Left Floating Column: Stats + Trajectory dual cards (pure valid GPU transform slide) */}
        <aside
          aria-hidden={!leftOpen}
          className={`flex fixed left-3 right-3 sm:right-auto sm:left-4 top-20 bottom-4 sm:bottom-5 sm:w-[304px] z-30 sm:z-20 flex-col gap-3 transition-transform duration-200 ease-out will-change-transform ${
            leftOpen ? 'translate-x-0 pointer-events-none' : '-translate-x-[120%] pointer-events-none'
          }`}
        >
          {/* Mobile clear close header */}
          <div
            className={`sm:hidden flex items-center justify-between px-3.5 py-2 rounded-xl glass-panel ${
              leftOpen ? 'pointer-events-auto' : 'pointer-events-none'
            }`}
          >
            <span className="text-xs font-medium text-sky-100">点亮统计与旅行轨迹</span>
            <button
              type="button"
              onClick={() => setLeftOpen(false)}
              className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-sky-400/15 border border-sky-300/30 text-[11px] text-sky-100"
            >
              <X className="w-3.5 h-3.5" />
              <span>收起</span>
            </button>
          </div>

          <div className={leftOpen ? 'pointer-events-auto' : 'pointer-events-none'}>
            <StatsCard
              totalCities={cities.length || 371}
              totalProvinces={TOTAL_PROVINCES}
              visits={visits}
              activeTab={statsTab}
              selectedAdcode={selectedAdcode}
              onTabChange={setStatsTab}
              onSelectVisit={handleSelectByAdcode}
            />
          </div>

          <div
            className={`${
              leftOpen ? 'pointer-events-auto' : 'pointer-events-none'
            } flex-1 min-h-0 flex flex-col`}
          >
            <TrajectoryCard
              visits={visits}
              showLinearTrack={showLinearTrack}
              selectedAdcode={selectedAdcode}
              onToggleLinearTrack={() => setShowLinearTrack((v) => !v)}
              onOpenPanorama={() => {
                setLeftOpen(false)
                setView('panorama')
              }}
              onSelectVisit={handleSelectByAdcode}
            />
          </div>
        </aside>

        {/* Left sidebar collapse/expand edge handle (desktop/tablet only; mobile uses bottom bar + close button) */}
        {view === 'map' && (
          <button
            type="button"
            onClick={toggleLeftPanel}
            aria-label={leftOpen ? '收起左侧统计与轨迹面板' : '展开左侧统计与轨迹面板'}
            title={leftOpen ? '收起左侧面板' : '展开左侧统计与轨迹'}
            className={`hidden sm:flex fixed left-0 top-1/2 -translate-y-1/2 z-20 h-16 w-6 rounded-r-xl glass-panel border-l-0 items-center justify-center text-sky-300/80 hover:text-cyan-200 hover:bg-sky-400/20 hover:border-cyan-300/50 transition-transform duration-200 ease-out will-change-transform ${
              leftOpen ? 'translate-x-[320px]' : 'translate-x-0'
            }`}
          >
            {leftOpen ? <ChevronLeft className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
          </button>
        )}

        {/* Right Floating Column: Search + Visited List OR City Detail/Edit Drawer (pure valid GPU transform slide) */}
        <aside
          aria-hidden={!rightOpen}
          className={`fixed left-3 right-3 sm:left-auto sm:right-4 top-20 bottom-4 sm:bottom-5 sm:w-[348px] z-30 sm:z-20 glass-panel rounded-2xl p-3.5 sm:p-4 flex flex-col overflow-hidden transition-transform duration-200 ease-out will-change-transform ${
            rightOpen
              ? 'translate-x-0 pointer-events-auto'
              : 'translate-x-[120%] pointer-events-none'
          }`}
        >
          {/* Mobile clear close header so user can always dismiss back to map in one tap */}
          <div className="sm:hidden flex items-center justify-between pb-2.5 mb-2.5 border-b border-sky-300/15 shrink-0">
            <span className="text-xs font-medium text-sky-100">
              {selectedCity ? `${selectedCity.name} · 城市记忆` : '城市搜索与足迹列表'}
            </span>
            <button
              type="button"
              onClick={() => setRightOpen(false)}
              className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-sky-400/15 border border-sky-300/30 text-[11px] text-sky-100 active:scale-95"
            >
              <X className="w-3.5 h-3.5" />
              <span>收起</span>
            </button>
          </div>

          <div className="flex-1 min-h-0">
            <AnimatePresence mode="wait" initial={false}>
              {selectedCity ? (
                <motion.div
                  key={`detail-${selectedCity.adcode}`}
                  initial={{ opacity: 0, x: 18 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: 18 }}
                  transition={{ duration: 0.2 }}
                  className="h-full"
                >
                  <CityDetailDrawer
                    city={selectedCity}
                    visit={selectedVisit}
                    isAdmin={isAdmin}
                    onBack={() => setSelectedAdcode(null)}
                    onRequireLogin={() => setAdminModalOpen(true)}
                    onVisitChanged={refreshVisits}
                  />
                </motion.div>
              ) : (
                <motion.div
                  key="city-list"
                  initial={{ opacity: 0, x: -12 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -12 }}
                  transition={{ duration: 0.2 }}
                  className="h-full"
                >
                  <CityListPanel
                    cities={cities}
                    visits={visits}
                    selectedAdcode={selectedAdcode}
                    onSelectCity={handleMapSelectCity}
                    onSelectVisit={handleSelectByAdcode}
                  />
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </aside>

        {/* Right sidebar collapse/expand edge handle (desktop/tablet only) */}
        {view === 'map' && (
          <button
            type="button"
            onClick={toggleRightPanel}
            aria-label={rightOpen ? '收起右侧城市面板' : '展开右侧城市面板'}
            title={rightOpen ? '收起右侧面板' : '展开城市搜索与列表'}
            className={`hidden sm:flex fixed right-0 top-1/2 -translate-y-1/2 z-20 h-16 w-6 rounded-l-xl glass-panel border-r-0 items-center justify-center text-sky-300/80 hover:text-cyan-200 hover:bg-sky-400/20 hover:border-cyan-300/50 transition-transform duration-200 ease-out will-change-transform ${
              rightOpen ? '-translate-x-[364px]' : 'translate-x-0'
            }`}
          >
            {rightOpen ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
          </button>
        )}

        {/* Mobile bottom thumb-friendly quick bar when both drawers are closed (single-line, zero wrap) */}
        {view === 'map' && !leftOpen && !rightOpen && (
          <div className="sm:hidden fixed bottom-5 inset-x-0 z-20 flex justify-center pointer-events-none px-3">
            <div className="pointer-events-auto flex items-center gap-1 px-2 py-1.5 rounded-full glass-panel">
              <button
                type="button"
                onClick={toggleLeftPanel}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-full text-xs whitespace-nowrap text-sky-100 hover:bg-sky-400/20 active:scale-95 transition-all"
              >
                <Compass className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
                <span>统计</span>
              </button>
              <span className="w-px h-3.5 bg-sky-300/20 shrink-0" />
              <button
                type="button"
                onClick={() => setView('panorama')}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-full text-xs whitespace-nowrap text-sky-100 hover:bg-sky-400/20 active:scale-95 transition-all"
              >
                <GalleryHorizontalEnd className="w-3.5 h-3.5 text-sky-300 shrink-0" />
                <span>全景</span>
              </button>
              <span className="w-px h-3.5 bg-sky-300/20 shrink-0" />
              <button
                type="button"
                onClick={toggleRightPanel}
                className="flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap text-slate-950 bg-gradient-to-r from-sky-300 to-cyan-300 shadow-glow-sky active:scale-95 transition-all"
              >
                <Search className="w-3.5 h-3.5 shrink-0" />
                <span>搜索 · 上传</span>
              </button>
            </div>
          </div>
        )}
      </main>

      {/* Fullscreen Views: Panorama Timeline & Gravity Album */}
      <AnimatePresence>
        {view === 'panorama' && (
          <PanoramaTimeline visits={visits} onLocateOnMap={handleSelectByAdcode} />
        )}
        {view === 'gravity' && (
          <GravityAlbum onCountChange={(count) => setAlbumCountOverride(count)} />
        )}
      </AnimatePresence>

      {/* Admin Login / Logout Modal */}
      <AdminLoginModal
        open={adminModalOpen}
        isAdmin={isAdmin}
        onClose={() => setAdminModalOpen(false)}
        onAuthChange={(authed) => {
          setIsAdmin(authed)
          void refreshVisits()
        }}
      />
    </div>
  )
}
