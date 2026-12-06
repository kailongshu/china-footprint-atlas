import { memo, useEffect, useMemo, useRef, useState } from 'react'
import * as echarts from 'echarts'
import { LocateFixed, Minus, Plus } from 'lucide-react'
import type { CityVisit, StatsTab } from '../types'
import type { SearchableCity } from '../data/geo'
import { formatVisitDate } from '../api/client'

interface ChinaMapProps {
  geoJson: any | null
  cities: SearchableCity[]
  visits: CityVisit[]
  statsTab: StatsTab
  showLinearTrack: boolean
  selectedAdcode: string | null
  focusRequest: { adcode: string; seq: number } | null
  isActive?: boolean
  leftPanelOpen?: boolean
  rightPanelOpen?: boolean
  onSelectCity: (city: SearchableCity) => void
}

const CHINA_MAIN_MAP_NAME = 'china_main_provinces_v1'
const CHINA_FULL_MAP_NAME = 'china_full_with_nanhai_v1'
const DEFAULT_CENTER: [number, number] = [104.2, 35.8]
const DEFAULT_ZOOM = 1.18
const NANHAI_BOUNDING_COORDS: [[number, number], [number, number]] = [
  [105.0, 3.0],
  [122.4, 23.8],
]

export const ChinaMap = memo(function ChinaMap({
  geoJson,
  cities,
  visits,
  statsTab,
  showLinearTrack,
  selectedAdcode,
  focusRequest,
  isActive = true,
  leftPanelOpen = true,
  rightPanelOpen = true,
  onSelectCity,
}: ChinaMapProps) {
  const mainContainerRef = useRef<HTMLDivElement | null>(null)
  const nanhaiContainerRef = useRef<HTMLDivElement | null>(null)
  const mainChartRef = useRef<echarts.ECharts | null>(null)
  const nanhaiChartRef = useRef<echarts.ECharts | null>(null)
  const [mapReady, setMapReady] = useState(false)

  const cityByAdcode = useMemo(() => {
    const map = new Map<string, SearchableCity>()
    cities.forEach((c) => map.set(c.adcode, c))
    return map
  }, [cities])

  const visitByAdcode = useMemo(() => {
    const map = new Map<string, CityVisit>()
    visits.forEach((v) => {
      if (v.is_visited) map.set(v.adcode, v)
    })
    return map
  }, [visits])

  // Province name lookup keyed by official province adcode from china.json
  const provinceNameByAdcode = useMemo(() => {
    const map = new Map<string, string>()
    if (geoJson?.features) {
      for (const feat of geoJson.features) {
        const adcode = String(feat?.properties?.adcode || '')
        const name = String(feat?.properties?.name || '')
        if (adcode && name && adcode !== '100000_JD') {
          map.set(adcode, name)
        }
      }
    }
    return map
  }, [geoJson])

  const visitedProvinceNames = useMemo(() => {
    const names = new Set<string>()
    visits.forEach((v) => {
      if (!v.is_visited) return
      const mapped = provinceNameByAdcode.get(v.province_adcode)
      if (mapped) names.add(mapped)
      else if (v.province_name) names.add(v.province_name)
    })
    return names
  }, [visits, provinceNameByAdcode])

  // Ordered dated visits for linear trajectory animation
  const orderedTrackVisits = useMemo(() => {
    return visits
      .filter((v) => v.is_visited && Boolean(v.visit_date))
      .sort((a, b) => {
        const cmp = (a.visit_date || '').localeCompare(b.visit_date || '')
        if (cmp !== 0) return cmp
        return (a.sort_order || 0) - (b.sort_order || 0)
      })
  }, [visits])

  // Register main (34 provinces naturally centered) and full (with South China Sea nine-dash line) maps
  useEffect(() => {
    if (!geoJson || !mainContainerRef.current) return

    if (!echarts.getMap(CHINA_FULL_MAP_NAME)) {
      echarts.registerMap(CHINA_FULL_MAP_NAME, geoJson)
    }
    if (!echarts.getMap(CHINA_MAIN_MAP_NAME)) {
      const mainGeo = {
        ...geoJson,
        features: (geoJson.features || []).filter(
          (f: any) => String(f?.properties?.adcode) !== '100000_JD',
        ),
      }
      echarts.registerMap(CHINA_MAIN_MAP_NAME, mainGeo)
    }

    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const mainChart = echarts.init(mainContainerRef.current, undefined, {
      renderer: 'canvas',
      devicePixelRatio: dpr,
    })
    mainChartRef.current = mainChart

    let nanhaiChart: echarts.ECharts | null = null
    if (nanhaiContainerRef.current) {
      nanhaiChart = echarts.init(nanhaiContainerRef.current, undefined, {
        renderer: 'canvas',
        devicePixelRatio: dpr,
      })
      nanhaiChartRef.current = nanhaiChart
    }

    setMapReady(true)

    const onResize = () => {
      mainChart.resize()
      nanhaiChart?.resize()
    }
    window.addEventListener('resize', onResize)

    return () => {
      window.removeEventListener('resize', onResize)
      mainChart.dispose()
      nanhaiChart?.dispose()
      mainChartRef.current = null
      nanhaiChartRef.current = null
      setMapReady(false)
    }
  }, [geoJson])

  // Ensure crisp resize whenever returning from fullscreen sub-views
  useEffect(() => {
    if (!isActive || !mapReady) return
    const timer = window.setTimeout(() => {
      mainChartRef.current?.resize()
      nanhaiChartRef.current?.resize()
    }, 50)
    return () => window.clearTimeout(timer)
  }, [isActive, mapReady])

  // Bind click handler using latest refs
  const onSelectCityRef = useRef(onSelectCity)
  onSelectCityRef.current = onSelectCity

  useEffect(() => {
    const chart = mainChartRef.current
    if (!chart || !mapReady) return

    const handleClick = (params: any) => {
      const adcode = params?.data?.adcode
      if (adcode) {
        const found = cityByAdcode.get(String(adcode))
        if (found) {
          onSelectCityRef.current(found)
        }
      }
    }

    chart.on('click', handleClick)
    return () => {
      chart.off('click', handleClick)
    }
  }, [cityByAdcode, mapReady])

  // Update ECharts options whenever state/data changes
  useEffect(() => {
    const mainChart = mainChartRef.current
    if (!mainChart || !mapReady) return

    const unvisitedPoints: any[] = []
    const visitedPoints: any[] = []

    for (const c of cities) {
      const v = visitByAdcode.get(c.adcode)
      if (v) {
        visitedPoints.push({
          name: c.name,
          adcode: c.adcode,
          province: c.province,
          visitDate: formatVisitDate(v.visit_date, v.date_precision),
          photoCount: v.photos?.length || 0,
          value: [c.lng, c.lat, 1],
        })
      } else {
        unvisitedPoints.push({
          name: c.name,
          adcode: c.adcode,
          province: c.province,
          value: [c.lng, c.lat, 0],
        })
      }
    }

    const selectedCity = selectedAdcode ? cityByAdcode.get(selectedAdcode) : null
    const selectedPoint = selectedCity
      ? [
          {
            name: selectedCity.name,
            adcode: selectedCity.adcode,
            value: [selectedCity.lng, selectedCity.lat],
          },
        ]
      : []

    // Province highlight regions
    const regions: any[] = [
      {
        name: '南海诸岛',
        silent: true,
        itemStyle: {
          areaColor: 'transparent',
          borderColor: 'rgba(100, 180, 255, 0.48)',
          borderWidth: 1.2,
        },
        emphasis: { disabled: true },
      },
    ]

    if (statsTab === 'province') {
      visitedProvinceNames.forEach((provName) => {
        regions.push({
          name: provName,
          itemStyle: {
            areaColor: 'rgba(56, 189, 248, 0.24)',
            borderColor: 'rgba(125, 211, 252, 0.72)',
            borderWidth: 1.3,
            shadowColor: 'rgba(56, 189, 248, 0.35)',
            shadowBlur: 12,
          },
          emphasis: {
            itemStyle: {
              areaColor: 'rgba(56, 189, 248, 0.34)',
              borderColor: 'rgba(186, 230, 253, 0.9)',
            },
          },
        })
      })
    }

    // Build trajectory line pairs
    const trackLines: any[] = []
    if (showLinearTrack && orderedTrackVisits.length >= 2) {
      for (let i = 0; i < orderedTrackVisits.length - 1; i++) {
        const from = orderedTrackVisits[i]
        const to = orderedTrackVisits[i + 1]
        trackLines.push({
          fromName: from.city_name,
          toName: to.city_name,
          coords: [
            [from.lng, from.lat],
            [to.lng, to.lat],
          ],
        })
      }
    }

    // Preserve current user pan/zoom if already initialized
    const currentOpt: any = mainChart.getOption()
    const currentGeo = currentOpt?.geo?.[0]
    const activeCenter = currentGeo?.center || DEFAULT_CENTER
    const activeZoom = currentGeo?.zoom || DEFAULT_ZOOM

    const option: echarts.EChartsOption = {
      backgroundColor: 'transparent',
      tooltip: {
        trigger: 'item',
        confine: true,
        backgroundColor: 'rgba(8, 19, 36, 0.92)',
        borderColor: 'rgba(56, 189, 248, 0.42)',
        borderWidth: 1,
        padding: [8, 12],
        textStyle: {
          color: '#e0f2fe',
          fontSize: 12,
        },
        formatter: (params: any) => {
          if (params.seriesType === 'lines') {
            return `<div style="display:flex;align-items:center;gap:6px;">
              <span style="color:#38bdf8;">✦</span>
              <span>${params.data.fromName} → ${params.data.toName}</span>
            </div>`
          }
          if (params.seriesName === '已点亮城市') {
            const d = params.data
            return `<div>
              <div style="font-weight:600;color:#bae6fd;font-size:13px;margin-bottom:2px;">
                ${d.name} <span style="font-weight:400;font-size:11px;color:#7dd3fc;">· 已点亮</span>
              </div>
              <div style="font-size:11px;color:#94a3b8;">${d.province} · ${d.visitDate} · ${d.photoCount} 张照片</div>
            </div>`
          }
          if (params.seriesName === '未点亮城市') {
            const d = params.data
            return `<div>
              <div style="font-weight:500;color:#e2e8f0;">${d.name}</div>
              <div style="font-size:11px;color:#64748b;">${d.province} · 点击查看或点亮</div>
            </div>`
          }
          return ''
        },
      },
      geo: {
        map: CHINA_MAIN_MAP_NAME,
        roam: true,
        center: activeCenter,
        zoom: activeZoom,
        layoutCenter: ['50%', '52%'],
        layoutSize: '92%',
        scaleLimit: { min: 0.75, max: 7.5 },
        itemStyle: {
          areaColor: 'rgba(8, 18, 34, 0.34)',
          borderColor: 'rgba(196, 232, 255, 0.42)',
          borderWidth: 1,
        },
        emphasis: {
          label: { show: false },
          itemStyle: {
            areaColor: 'rgba(20, 48, 84, 0.46)',
            borderColor: 'rgba(186, 230, 253, 0.72)',
          },
        },
        select: { disabled: true },
        regions,
      },
      series: [
        // 1. Linear trajectory luminous stream (grouped into single animated zlevel=1)
        {
          name: '旅行轨迹',
          type: 'lines',
          coordinateSystem: 'geo',
          zlevel: 1,
          silent: false,
          effect: {
            show: true,
            period: 4.5,
            trailLength: 0.4,
            color: '#e0f2fe',
            symbol: 'circle',
            symbolSize: 5,
          },
          lineStyle: {
            color: new echarts.graphic.LinearGradient(0, 0, 1, 0, [
              { offset: 0, color: 'rgba(56, 189, 248, 0.4)' },
              { offset: 0.5, color: 'rgba(34, 211, 238, 0.9)' },
              { offset: 1, color: 'rgba(186, 230, 253, 0.95)' },
            ]),
            width: 2,
            opacity: 0.85,
            curveness: 0.18,
          },
          data: trackLines,
        },
        // 2. Unvisited cities (static dots share base zlevel=0 to minimize Canvas layers)
        {
          name: '未点亮城市',
          type: 'scatter',
          coordinateSystem: 'geo',
          zlevel: 0,
          symbol: 'circle',
          symbolSize: 4,
          large: false,
          itemStyle: {
            color: 'rgba(186, 230, 253, 0.65)',
            borderColor: 'rgba(224, 242, 254, 0.35)',
            borderWidth: 0.5,
          },
          emphasis: {
            scale: 2.8,
            itemStyle: {
              color: '#7dd3fc',
            },
          },
          data: unvisitedPoints,
        },
        // 3. Visited cities (breathing cyan-blue effectScatter on animated zlevel=1)
        {
          name: '已点亮城市',
          type: 'effectScatter',
          coordinateSystem: 'geo',
          zlevel: 1,
          showEffectOn: 'render',
          rippleEffect: {
            brushType: 'stroke',
            scale: 3.2,
            period: 4.8,
            number: 2,
          },
          symbol: 'circle',
          symbolSize: 12,
          itemStyle: {
            color: '#22d3ee',
            borderColor: '#e0f2fe',
            borderWidth: 1.5,
            shadowBlur: 12,
            shadowColor: 'rgba(34, 211, 238, 0.85)',
          },
          label: {
            show: true,
            position: 'top',
            distance: 7,
            formatter: '{b}',
            color: '#e0f2fe',
            fontSize: 11,
            fontWeight: 500,
            textShadowColor: 'rgba(4, 12, 24, 0.95)',
            textShadowBlur: 4,
          },
          emphasis: {
            scale: 1.25,
          },
          data: visitedPoints,
        },
        // 4. Focused/selected city halo ring (shares zlevel=1)
        {
          name: '当前聚焦',
          type: 'effectScatter',
          coordinateSystem: 'geo',
          zlevel: 1,
          silent: true,
          rippleEffect: {
            brushType: 'stroke',
            scale: 4,
            period: 2.8,
            number: 2,
          },
          symbol: 'circle',
          symbolSize: 14,
          itemStyle: {
            color: 'rgba(186, 230, 253, 0.25)',
            borderColor: '#e0f2fe',
            borderWidth: 2,
          },
          data: selectedPoint,
        },
      ],
    }

    mainChart.setOption(option, { notMerge: false })

    // Sync South China Sea inset map
    const nanhaiChart = nanhaiChartRef.current
    if (nanhaiChart) {
      nanhaiChart.setOption({
        backgroundColor: 'transparent',
        geo: {
          map: CHINA_FULL_MAP_NAME,
          roam: false,
          silent: true,
          boundingCoords: NANHAI_BOUNDING_COORDS,
          layoutCenter: ['50%', '50%'],
          layoutSize: '98%',
          itemStyle: {
            areaColor: 'rgba(8, 18, 34, 0.38)',
            borderColor: 'rgba(196, 232, 255, 0.42)',
            borderWidth: 0.9,
          },
          regions,
        },
        series: [
          {
            type: 'scatter',
            coordinateSystem: 'geo',
            silent: true,
            symbolSize: 5,
            itemStyle: {
              color: '#22d3ee',
              shadowBlur: 8,
              shadowColor: '#22d3ee',
            },
            data: visitedPoints.filter(
              (p) => p.value[0] >= 105 && p.value[0] <= 122.4 && p.value[1] >= 3 && p.value[1] <= 23.8,
            ),
          },
        ],
      })
    }
  }, [cities, visitByAdcode, statsTab, visitedProvinceNames, showLinearTrack, orderedTrackVisits, selectedAdcode, cityByAdcode, mapReady])

  // Smoothly focus camera when search/list/timeline triggers focusRequest
  useEffect(() => {
    if (!focusRequest || !mainChartRef.current || !mapReady) return
    const city = cityByAdcode.get(focusRequest.adcode)
    if (!city) return
    mainChartRef.current.setOption({
      geo: {
        center: [city.lng, city.lat],
        zoom: 2.4,
      },
    })
  }, [focusRequest, cityByAdcode, mapReady])

  function handleResetView() {
    if (!mainChartRef.current) return
    mainChartRef.current.setOption({
      geo: {
        center: DEFAULT_CENTER,
        zoom: DEFAULT_ZOOM,
      },
    })
  }

  function handleZoom(delta: number) {
    const chart = mainChartRef.current
    if (!chart) return
    const opt: any = chart.getOption()
    const currentZoom = opt?.geo?.[0]?.zoom || DEFAULT_ZOOM
    const nextZoom = Math.min(7.5, Math.max(0.75, currentZoom * delta))
    chart.setOption({ geo: { zoom: nextZoom } })
  }

  return (
    <div className="relative w-full h-full overflow-hidden">
      {/* Main full-bleed ECharts map */}
      <div ref={mainContainerRef} className="w-full h-full" />

      {/* Bottom-left minimal legend (pure GPU translate3d transition — zero layout reflow) */}
      <div
        className={`pointer-events-none hidden sm:flex fixed left-4 bottom-5 z-20 flex-wrap items-center gap-3.5 px-3.5 py-2 rounded-full glass-subtle text-xs text-sky-200/85 transition-transform duration-200 ease-out will-change-transform ${
          leftPanelOpen ? 'lg:translate-x-[316px]' : 'translate-x-0'
        }`}
      >
        <span className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-sky-400/55 ring-2 ring-sky-400/15" />
          未点亮城市
        </span>
        <span className="flex items-center gap-2">
          <span className="w-2.5 h-2.5 rounded-full bg-cyan-300 shadow-[0_0_10px_#22d3ee] ring-2 ring-sky-200/70" />
          已点亮城市
        </span>
        {showLinearTrack && (
          <span className="flex items-center gap-2">
            <span className="w-4 h-0.5 rounded-full bg-gradient-to-r from-sky-400 to-cyan-200 shadow-[0_0_8px_#38bdf8]" />
            旅行轨迹
          </span>
        )}
      </div>

      {/* Bottom-right map controls + standard South China Sea inset (pure GPU translate3d) */}
      <div
        className={`fixed right-4 bottom-20 sm:bottom-5 z-20 flex items-end gap-3 transition-transform duration-200 ease-out will-change-transform ${
          rightPanelOpen ? 'sm:-translate-x-[356px]' : 'translate-x-0'
        }`}
      >
        {/* Zoom & reset controls */}
        <div className="flex flex-col gap-1.5">
          <button
            onClick={() => handleZoom(1.35)}
            title="放大地图"
            className="w-8 h-8 rounded-lg glass-subtle hover:border-sky-300/50 hover:bg-sky-400/15 flex items-center justify-center text-sky-200 transition-colors"
          >
            <Plus className="w-4 h-4" />
          </button>
          <button
            onClick={() => handleZoom(0.74)}
            title="缩小地图"
            className="w-8 h-8 rounded-lg glass-subtle hover:border-sky-300/50 hover:bg-sky-400/15 flex items-center justify-center text-sky-200 transition-colors"
          >
            <Minus className="w-4 h-4" />
          </button>
          <button
            onClick={handleResetView}
            title="复位全国视角"
            className="w-8 h-8 rounded-lg glass-subtle hover:border-sky-300/50 hover:bg-sky-400/15 flex items-center justify-center text-sky-200 transition-colors"
          >
            <LocateFixed className="w-4 h-4" />
          </button>
        </div>

        {/* Standard South China Sea inset box */}
        <div className="hidden sm:block w-[86px] h-[112px] rounded-xl glass-subtle overflow-hidden relative select-none">
          <div ref={nanhaiContainerRef} className="w-full h-full pointer-events-none" />
          <span className="absolute bottom-1 left-0 right-0 text-center text-[10px] tracking-wider text-sky-300/75 pointer-events-none">
            南海诸岛
          </span>
        </div>
      </div>
    </div>
  )
})
