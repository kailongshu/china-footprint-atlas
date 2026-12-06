import json
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from ..auth import require_admin
from ..database import get_db
from ..images import delete_photo_files
from ..models import CityVisit, Photo
from ..schemas import PhotoOut, PhotoUpdate, PhotoWithCityOut, parse_tags_json

router = APIRouter(prefix="/api/photos", tags=["photos"])


@router.get("", response_model=list[PhotoWithCityOut])
async def list_all_photos(
    city_adcode: str | None = Query(default=None),
    db: AsyncSession = Depends(get_db),
):
    stmt = (
        select(Photo)
        .join(CityVisit, Photo.city_adcode == CityVisit.adcode)
        .options(selectinload(Photo.city_visit))
        .where(CityVisit.is_visited.is_(True))
    )
    if city_adcode:
        stmt = stmt.where(Photo.city_adcode == city_adcode)
    stmt = stmt.order_by(Photo.created_at.desc(), Photo.id.desc())

    photos = (await db.execute(stmt)).scalars().all()
    out: list[PhotoWithCityOut] = []
    for p in photos:
        visit = p.city_visit
        try:
            tags = json.loads(visit.tags_json or "[]")
            if not isinstance(tags, list):
                tags = []
        except Exception:
            tags = []
        out.append(
            PhotoWithCityOut(
                id=p.id,
                city_adcode=p.city_adcode,
                file_path=p.file_path,
                thumb_path=p.thumb_path,
                caption=p.caption or "",
                tags=parse_tags_json(getattr(p, "tags_json", "[]")),
                taken_at=p.taken_at,
                aspect_ratio=p.aspect_ratio,
                created_at=p.created_at,
                city_name=visit.city_name,
                province_name=visit.province_name,
                visit_date=visit.visit_date,
                date_precision=visit.date_precision or "month",
                city_note=visit.note or "",
                city_tags=tags,
            )
        )
    return out


@router.patch("/{photo_id}", response_model=PhotoOut)
async def update_photo(
    photo_id: int,
    payload: PhotoUpdate,
    _admin: str = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    photo = (await db.execute(select(Photo).where(Photo.id == photo_id))).scalar_one_or_none()
    if not photo:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="照片不存在")
    if payload.caption is not None:
        photo.caption = payload.caption.strip()
    if payload.tags is not None:
        photo.tags_json = json.dumps(payload.tags, ensure_ascii=False)
    if payload.taken_at is not None:
        photo.taken_at = payload.taken_at.strip() or None
    await db.commit()
    await db.refresh(photo)
    return PhotoOut.from_orm_photo(photo)


@router.delete("/{photo_id}", status_code=status.HTTP_200_OK)
async def delete_photo(
    photo_id: int,
    _admin: str = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    photo = (await db.execute(select(Photo).where(Photo.id == photo_id))).scalar_one_or_none()
    if not photo:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="照片不存在")
    visit = (
        await db.execute(
            select(CityVisit).options(selectinload(CityVisit.photos)).where(CityVisit.adcode == photo.city_adcode)
        )
    ).scalar_one_or_none()
    f_path, t_path = photo.file_path, photo.thumb_path
    await db.delete(photo)
    if visit and visit.cover_photo_id == photo_id:
        remaining = [p.id for p in (visit.photos or []) if p.id != photo_id]
        visit.cover_photo_id = remaining[0] if remaining else None
    await db.commit()
    delete_photo_files(f_path, t_path)
    return {"status": "deleted", "id": photo_id}
