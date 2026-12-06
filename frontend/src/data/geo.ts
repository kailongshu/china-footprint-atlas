import { pinyin } from 'pinyin-pro'
import type { CityMeta } from '../types'

export interface SearchableCity extends CityMeta {
  pinyinFull: string
  pinyinInitials: string
  provincePinyin: string
}

let cachedChinaGeo: any | null = null
let cachedCities: SearchableCity[] | null = null

export async function loadChinaGeoJson(): Promise<any> {
  if (cachedChinaGeo) return cachedChinaGeo
  const url = `${import.meta.env.BASE_URL}geo/china.json`
  const res = await fetch(url)
  if (!res.ok) {
    throw new Error(`无法加载中国地图 GeoJSON (${res.status})`)
  }
  cachedChinaGeo = await res.json()
  return cachedChinaGeo
}

export async function loadCities(): Promise<SearchableCity[]> {
  if (cachedCities) return cachedCities
  const url = `${import.meta.env.BASE_URL}geo/cities.json`
  const res = await fetch(url)
  if (!res.ok) {
    throw new Error(`无法加载全国城市坐标数据 (${res.status})`)
  }
  const raw: CityMeta[] = await res.json()
  cachedCities = raw.map((c) => {
    const full = pinyin(c.name, { toneType: 'none', type: 'array' }).join('').toLowerCase()
    const initials = pinyin(c.name, { pattern: 'first', toneType: 'none', type: 'array' })
      .join('')
      .toLowerCase()
    const provPy = pinyin(c.province, { toneType: 'none', type: 'array' }).join('').toLowerCase()
    return {
      ...c,
      pinyinFull: full,
      pinyinInitials: initials,
      provincePinyin: provPy,
    }
  })
  return cachedCities
}

export function shortProvinceName(province: string): string {
  return province
    .replace('维吾尔自治区', '')
    .replace('回族自治区', '')
    .replace('壮族自治区', '')
    .replace('自治区', '')
    .replace('特别行政区', '')
    .replace('省', '')
    .replace('市', '')
}
