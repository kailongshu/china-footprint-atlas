from datetime import datetime, timezone
from sqlalchemy import Boolean, DateTime, Float, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .database import Base


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


class CityVisit(Base):
    __tablename__ = "city_visits"

    adcode: Mapped[str] = mapped_column(String(16), primary_key=True)
    city_name: Mapped[str] = mapped_column(String(64), nullable=False)
    province_name: Mapped[str] = mapped_column(String(64), nullable=False)
    province_adcode: Mapped[str] = mapped_column(String(16), nullable=False, index=True)
    lng: Mapped[float] = mapped_column(Float, nullable=False)
    lat: Mapped[float] = mapped_column(Float, nullable=False)

    # ISO string YYYY-MM-DD (when precision == 'month', stored as YYYY-MM-01)
    visit_date: Mapped[str | None] = mapped_column(String(16), nullable=True, index=True)
    date_precision: Mapped[str] = mapped_column(String(16), nullable=False, default="month")
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)

    note: Mapped[str] = mapped_column(Text, nullable=False, default="")
    tags_json: Mapped[str] = mapped_column(Text, nullable=False, default="[]")
    cover_photo_id: Mapped[int | None] = mapped_column(Integer, nullable=True, default=None)
    is_visited: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, index=True)

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, onupdate=_utcnow)

    photos: Mapped[list["Photo"]] = relationship(
        "Photo",
        back_populates="city_visit",
        cascade="all, delete-orphan",
        order_by="Photo.id.asc()",
    )


class Photo(Base):
    __tablename__ = "photos"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    city_adcode: Mapped[str] = mapped_column(
        String(16),
        ForeignKey("city_visits.adcode", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    # Relative paths e.g. /uploads/large/<uuid>.webp and /uploads/thumb/<uuid>.webp
    file_path: Mapped[str] = mapped_column(String(255), nullable=False)
    thumb_path: Mapped[str] = mapped_column(String(255), nullable=False)
    caption: Mapped[str] = mapped_column(String(500), nullable=False, default="")
    tags_json: Mapped[str] = mapped_column(Text, nullable=False, default="[]")
    taken_at: Mapped[str | None] = mapped_column(String(32), nullable=True)
    aspect_ratio: Mapped[float] = mapped_column(Float, nullable=False, default=1.3333)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)

    city_visit: Mapped["CityVisit"] = relationship("CityVisit", back_populates="photos")
