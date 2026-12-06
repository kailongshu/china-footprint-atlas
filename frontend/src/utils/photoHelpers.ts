import type { CityVisit, Photo } from '../types'

export const PRESET_PHOTO_TAGS = [
  '风景',
  '美食',
  '夜景',
  '建筑',
  '人文',
  '街拍',
  '自然',
  '日落',
] as const

export function getCoverPhoto(visit: Pick<CityVisit, 'cover_photo_id' | 'photos'> | null | undefined): Photo | null {
  const photos = visit?.photos || []
  if (photos.length === 0) return null
  if (visit?.cover_photo_id != null) {
    const exact = photos.find((p) => p.id === visit.cover_photo_id)
    if (exact) return exact
  }
  return photos[0]
}

export function getPhotosCoverFirst(
  visit: Pick<CityVisit, 'cover_photo_id' | 'photos'> | null | undefined,
): Photo[] {
  const photos = visit?.photos || []
  if (photos.length <= 1) return photos
  const cover = getCoverPhoto(visit)
  if (!cover) return photos
  return [cover, ...photos.filter((p) => p.id !== cover.id)]
}
