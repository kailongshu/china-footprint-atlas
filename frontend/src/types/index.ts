export interface CityMeta {
  adcode: string
  name: string
  fullName: string
  province: string
  provinceAdcode: string
  lng: number
  lat: number
}

export interface Photo {
  id: number
  city_adcode: string
  file_path: string
  thumb_path: string
  caption: string
  tags?: string[]
  taken_at: string | null
  aspect_ratio: number
  created_at?: string | null
}

export interface PhotoWithCity extends Photo {
  city_name: string
  province_name: string
  visit_date: string | null
  date_precision: 'month' | 'day'
  city_note: string
  city_tags: string[]
}

export interface CityVisit {
  adcode: string
  city_name: string
  province_name: string
  province_adcode: string
  lng: number
  lat: number
  visit_date: string | null
  date_precision: 'month' | 'day'
  sort_order: number
  note: string
  tags: string[]
  cover_photo_id?: number | null
  is_visited: boolean
  photos: Photo[]
  created_at?: string | null
  updated_at?: string | null
}

export type AppView = 'map' | 'panorama' | 'gravity'
export type StatsTab = 'city' | 'province'
