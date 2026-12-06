import json
import re
from datetime import datetime
from typing import Literal
from pydantic import BaseModel, Field, field_validator


ISO_DATE_RE = re.compile(r"^\d{4}-\d{2}(-\d{2})?$")


def normalize_visit_date(
    raw_date: str | None, precision: str = "month"
) -> tuple[str | None, str]:
    if not raw_date:
        return None, precision
    val = raw_date.strip()
    if not val:
        return None, precision
    if not ISO_DATE_RE.match(val):
        raise ValueError("visit_date must be YYYY-MM or YYYY-MM-DD")
    if len(val) == 7:
        return f"{val}-01", "month"
    return val, ("day" if precision == "day" else "month")


class LoginRequest(BaseModel):
    password: str = Field(..., min_length=1, max_length=128)


class LoginResponse(BaseModel):
    token: str
    expires_at: int


class AuthStatusResponse(BaseModel):
    authenticated: bool


def parse_tags_json(raw: str | None) -> list[str]:
    try:
        parsed = json.loads(raw or "[]")
        return [str(x) for x in parsed if str(x).strip()] if isinstance(parsed, list) else []
    except Exception:
        return []


def clean_tag_list(v) -> list[str]:
    if v is None:
        return []
    if isinstance(v, str):
        try:
            v = json.loads(v)
        except Exception:
            v = [v]
    cleaned = []
    seen = set()
    for item in v:
        t = str(item).strip().lstrip("#").strip()
        if t and t not in seen:
            seen.add(t)
            cleaned.append(t[:32])
    return cleaned[:20]


class PhotoOut(BaseModel):
    id: int
    city_adcode: str
    file_path: str
    thumb_path: str
    caption: str
    tags: list[str] = Field(default_factory=list)
    taken_at: str | None = None
    aspect_ratio: float
    created_at: datetime | None = None

    @classmethod
    def from_orm_photo(cls, p) -> "PhotoOut":
        return cls(
            id=p.id,
            city_adcode=p.city_adcode,
            file_path=p.file_path,
            thumb_path=p.thumb_path,
            caption=p.caption or "",
            tags=parse_tags_json(getattr(p, "tags_json", "[]")),
            taken_at=p.taken_at,
            aspect_ratio=p.aspect_ratio,
            created_at=p.created_at,
        )


class PhotoWithCityOut(PhotoOut):
    city_name: str
    province_name: str
    visit_date: str | None = None
    date_precision: str = "month"
    city_note: str = ""
    city_tags: list[str] = Field(default_factory=list)


class PhotoUpdate(BaseModel):
    caption: str | None = Field(default=None, max_length=500)
    tags: list[str] | None = None
    taken_at: str | None = Field(default=None, max_length=32)

    @field_validator("tags", mode="before")
    @classmethod
    def _clean_tags(cls, v):
        return None if v is None else clean_tag_list(v)


class CityVisitBase(BaseModel):
    city_name: str = Field(..., min_length=1, max_length=64)
    province_name: str = Field(..., min_length=1, max_length=64)
    province_adcode: str = Field(..., min_length=2, max_length=16)
    lng: float = Field(..., ge=-180, le=180)
    lat: float = Field(..., ge=-90, le=90)
    visit_date: str | None = None
    date_precision: Literal["month", "day"] = "month"
    sort_order: int = 0
    note: str = Field(default="", max_length=5000)
    tags: list[str] = Field(default_factory=list)
    is_visited: bool = True

    @field_validator("tags", mode="before")
    @classmethod
    def clean_tags(cls, v):
        if v is None:
            return []
        if isinstance(v, str):
            try:
                v = json.loads(v)
            except Exception:
                v = [v]
        cleaned = []
        seen = set()
        for item in v:
            t = str(item).strip().lstrip("#").strip()
            if t and t not in seen:
                seen.add(t)
                cleaned.append(t[:32])
        return cleaned[:20]


class CityVisitCreate(CityVisitBase):
    adcode: str = Field(..., min_length=2, max_length=16)


class CityVisitUpdate(BaseModel):
    city_name: str | None = Field(default=None, min_length=1, max_length=64)
    province_name: str | None = Field(default=None, min_length=1, max_length=64)
    province_adcode: str | None = Field(default=None, min_length=2, max_length=16)
    lng: float | None = Field(default=None, ge=-180, le=180)
    lat: float | None = Field(default=None, ge=-90, le=90)
    visit_date: str | None = None
    date_precision: Literal["month", "day"] | None = None
    sort_order: int | None = None
    note: str | None = Field(default=None, max_length=5000)
    tags: list[str] | None = None
    cover_photo_id: int | None = None
    is_visited: bool | None = None

    @field_validator("tags", mode="before")
    @classmethod
    def clean_tags(cls, v):
        if v is None:
            return None
        cleaned = []
        seen = set()
        for item in v:
            t = str(item).strip().lstrip("#").strip()
            if t and t not in seen:
                seen.add(t)
                cleaned.append(t[:32])
        return cleaned[:20]


class CityVisitOut(BaseModel):
    adcode: str
    city_name: str
    province_name: str
    province_adcode: str
    lng: float
    lat: float
    visit_date: str | None
    date_precision: str
    sort_order: int
    note: str
    tags: list[str]
    cover_photo_id: int | None = None
    is_visited: bool
    photos: list[PhotoOut] = Field(default_factory=list)
    created_at: datetime | None = None
    updated_at: datetime | None = None

    @classmethod
    def from_orm_visit(cls, obj) -> "CityVisitOut":
        return cls(
            adcode=obj.adcode,
            city_name=obj.city_name,
            province_name=obj.province_name,
            province_adcode=obj.province_adcode,
            lng=obj.lng,
            lat=obj.lat,
            visit_date=obj.visit_date,
            date_precision=obj.date_precision or "month",
            sort_order=obj.sort_order or 0,
            note=obj.note or "",
            tags=parse_tags_json(obj.tags_json),
            cover_photo_id=getattr(obj, "cover_photo_id", None),
            is_visited=bool(obj.is_visited),
            photos=[PhotoOut.from_orm_photo(p) for p in (obj.photos or [])],
            created_at=obj.created_at,
            updated_at=obj.updated_at,
        )
