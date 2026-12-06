import json
from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from ..auth import require_admin
from ..config import settings
from ..database import get_db
from ..images import delete_photo_files, process_and_save_upload
from ..models import CityVisit, Photo
from ..schemas import (
    CityVisitCreate,
    CityVisitOut,
    CityVisitUpdate,
    PhotoOut,
    normalize_visit_date,
)

router = APIRouter(prefix="/api/visits", tags=["visits"])


@router.get("", response_model=list[CityVisitOut])
async def list_visits(
    include_unvisited: bool = Query(default=False),
    db: AsyncSession = Depends(get_db),
):
    stmt = select(CityVisit).options(selectinload(CityVisit.photos))
    if not include_unvisited:
        stmt = stmt.where(CityVisit.is_visited.is_(True))
    stmt = stmt.order_by(
        CityVisit.visit_date.is_(None),
        CityVisit.visit_date.asc(),
        CityVisit.sort_order.asc(),
        CityVisit.adcode.asc(),
    )
    result = await db.execute(stmt)
    visits = result.scalars().all()
    return [CityVisitOut.from_orm_visit(v) for v in visits]


@router.get("/{adcode}", response_model=CityVisitOut)
async def get_visit(adcode: str, db: AsyncSession = Depends(get_db)):
    stmt = (
        select(CityVisit)
        .options(selectinload(CityVisit.photos))
        .where(CityVisit.adcode == adcode)
    )
    result = await db.execute(stmt)
    visit = result.scalar_one_or_none()
    if not visit:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="未找到该城市记录")
    return CityVisitOut.from_orm_visit(visit)


@router.post("", response_model=CityVisitOut, status_code=status.HTTP_201_CREATED)
async def create_or_light_visit(
    payload: CityVisitCreate,
    _admin: str = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    try:
        norm_date, norm_precision = normalize_visit_date(payload.visit_date, payload.date_precision)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc))

    stmt = (
        select(CityVisit)
        .options(selectinload(CityVisit.photos))
        .where(CityVisit.adcode == payload.adcode)
    )
    existing = (await db.execute(stmt)).scalar_one_or_none()

    if existing:
        existing.city_name = payload.city_name
        existing.province_name = payload.province_name
        existing.province_adcode = payload.province_adcode
        existing.lng = payload.lng
        existing.lat = payload.lat
        if payload.visit_date is not None:
            existing.visit_date = norm_date
            existing.date_precision = norm_precision
        existing.sort_order = payload.sort_order
        if payload.note:
            existing.note = payload.note
        if payload.tags:
            existing.tags_json = json.dumps(payload.tags, ensure_ascii=False)
        existing.is_visited = payload.is_visited
        await db.commit()
        await db.refresh(existing)
        return CityVisitOut.from_orm_visit(existing)

    visit = CityVisit(
        adcode=payload.adcode,
        city_name=payload.city_name,
        province_name=payload.province_name,
        province_adcode=payload.province_adcode,
        lng=payload.lng,
        lat=payload.lat,
        visit_date=norm_date,
        date_precision=norm_precision,
        sort_order=payload.sort_order,
        note=payload.note,
        tags_json=json.dumps(payload.tags, ensure_ascii=False),
        is_visited=payload.is_visited,
    )
    db.add(visit)
    await db.commit()

    refetched = (
        await db.execute(
            select(CityVisit)
            .options(selectinload(CityVisit.photos))
            .where(CityVisit.adcode == payload.adcode)
        )
    ).scalar_one()
    return CityVisitOut.from_orm_visit(refetched)


@router.put("/{adcode}", response_model=CityVisitOut)
async def update_visit(
    adcode: str,
    payload: CityVisitUpdate,
    _admin: str = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    stmt = (
        select(CityVisit)
        .options(selectinload(CityVisit.photos))
        .where(CityVisit.adcode == adcode)
    )
    visit = (await db.execute(stmt)).scalar_one_or_none()
    if not visit:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="该城市尚未创建记录")

    data = payload.model_dump(exclude_unset=True)
    if "visit_date" in data or "date_precision" in data:
        raw_date = data.get("visit_date", visit.visit_date)
        raw_prec = data.get("date_precision", visit.date_precision)
        try:
            norm_date, norm_prec = normalize_visit_date(raw_date, raw_prec or "month")
        except ValueError as exc:
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc))
        visit.visit_date = norm_date
        visit.date_precision = norm_prec

    for field in ("city_name", "province_name", "province_adcode", "lng", "lat", "sort_order", "note", "is_visited"):
        if field in data and data[field] is not None:
            setattr(visit, field, data[field])

    if "tags" in data and data["tags"] is not None:
        visit.tags_json = json.dumps(data["tags"], ensure_ascii=False)
    if "cover_photo_id" in data:
        visit.cover_photo_id = data["cover_photo_id"]

    await db.commit()
    refetched = (
        await db.execute(
            select(CityVisit)
            .options(selectinload(CityVisit.photos))
            .where(CityVisit.adcode == adcode)
        )
    ).scalar_one()
    return CityVisitOut.from_orm_visit(refetched)


@router.delete("/{adcode}", status_code=status.HTTP_200_OK)
async def unlight_or_delete_visit(
    adcode: str,
    hard: bool = Query(default=False, description="True to permanently delete visit and photos; False for soft unlight"),
    _admin: str = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    stmt = (
        select(CityVisit)
        .options(selectinload(CityVisit.photos))
        .where(CityVisit.adcode == adcode)
    )
    visit = (await db.execute(stmt)).scalar_one_or_none()
    if not visit:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="该城市记录不存在")

    if hard:
        files_to_remove = [(p.file_path, p.thumb_path) for p in visit.photos]
        await db.delete(visit)
        await db.commit()
        for f_path, t_path in files_to_remove:
            delete_photo_files(f_path, t_path)
        return {"status": "deleted", "adcode": adcode, "hard": True}

    # Soft unlight: preserve notes & photos so re-lighting restores memories safely
    visit.is_visited = False
    await db.commit()
    return {"status": "unlighted", "adcode": adcode, "hard": False}


@router.post("/{adcode}/photos", response_model=list[PhotoOut], status_code=status.HTTP_201_CREATED)
async def upload_city_photos(
    adcode: str,
    files: list[UploadFile] = File(...),
    caption: str = Form(default=""),
    tags_json: str = Form(default="[]"),
    set_as_cover: bool = Form(default=False),
    _admin: str = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    if not files:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="请至少选择一张照片")
    if len(files) > settings.MAX_UPLOAD_BATCH:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"单次最多上传 {settings.MAX_UPLOAD_BATCH} 张照片",
        )

    visit = (
        await db.execute(
            select(CityVisit).options(selectinload(CityVisit.photos)).where(CityVisit.adcode == adcode)
        )
    ).scalar_one_or_none()
    if not visit:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="请先点亮该城市后再上传照片",
        )

    from ..schemas import clean_tag_list
    cleaned_tags_str = json.dumps(clean_tag_list(tags_json), ensure_ascii=False)
    had_no_photos = len(visit.photos or []) == 0

    created_photos: list[Photo] = []
    saved_paths: list[tuple[str, str]] = []
    try:
        for upload in files:
            meta = await process_and_save_upload(upload)
            saved_paths.append((meta["file_path"], meta["thumb_path"]))
            photo = Photo(
                city_adcode=adcode,
                file_path=meta["file_path"],
                thumb_path=meta["thumb_path"],
                caption=caption.strip()[:500],
                tags_json=cleaned_tags_str,
                taken_at=meta["taken_at"],
                aspect_ratio=meta["aspect_ratio"],
            )
            db.add(photo)
            created_photos.append(photo)
        await db.flush()
        if created_photos and (set_as_cover or (visit.cover_photo_id is None and had_no_photos)):
            visit.cover_photo_id = created_photos[0].id
        await db.commit()
        for p in created_photos:
            await db.refresh(p)
    except Exception:
        await db.rollback()
        for f_path, t_path in saved_paths:
            delete_photo_files(f_path, t_path)
        raise

    return [PhotoOut.from_orm_photo(p) for p in created_photos]
