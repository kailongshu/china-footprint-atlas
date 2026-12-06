import io
import uuid
from pathlib import Path
from PIL import Image, ImageOps, UnidentifiedImageError
from fastapi import HTTPException, UploadFile, status

from .config import settings

LARGE_MAX_EDGE = 1600
THUMB_MAX_EDGE = 480


def _extract_taken_at(img: Image.Image) -> str | None:
    try:
        exif = img.getexif()
        if not exif:
            return None
        # 36867 = DateTimeOriginal, 306 = DateTime
        raw = exif.get(36867) or exif.get(306)
        if not raw:
            return None
        # Convert EXIF 'YYYY:MM:DD HH:MM:SS' -> 'YYYY-MM-DD'
        text = str(raw).strip()
        if len(text) >= 10:
            return text[:10].replace(":", "-")
    except Exception:
        pass
    return None


def _save_resized_webp(img: Image.Image, max_edge: int, dest: Path, quality: int) -> tuple[int, int]:
    copy = img.copy()
    copy.thumbnail((max_edge, max_edge), Image.Resampling.LANCZOS)
    if copy.mode not in ("RGB", "RGBA"):
        copy = copy.convert("RGB")
    copy.save(dest, format="WEBP", quality=quality, method=6)
    return copy.size


async def process_and_save_upload(upload: UploadFile) -> dict:
    content = await upload.read()
    if not content:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"文件 {upload.filename or ''} 为空",
        )
    if len(content) > settings.MAX_UPLOAD_SIZE_BYTES:
        mb = settings.MAX_UPLOAD_SIZE_BYTES // (1024 * 1024)
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"单张图片不能超过 {mb}MB",
        )

    try:
        with Image.open(io.BytesIO(content)) as raw_img:
            taken_at = _extract_taken_at(raw_img)
            # Critical: respect smartphone EXIF orientation so portrait photos stay upright
            img = ImageOps.exif_transpose(raw_img)
            if img.mode in ("P", "LA", "RGBA"):
                # Flatten alpha onto deep slate background or keep RGBA for webp
                img = img.convert("RGBA")
            elif img.mode != "RGB":
                img = img.convert("RGB")

            file_id = uuid.uuid4().hex
            large_name = f"{file_id}.webp"
            thumb_name = f"{file_id}.webp"

            large_dest = settings.UPLOAD_DIR / "large" / large_name
            thumb_dest = settings.UPLOAD_DIR / "thumb" / thumb_name

            width, height = _save_resized_webp(img, LARGE_MAX_EDGE, large_dest, quality=84)
            _save_resized_webp(img, THUMB_MAX_EDGE, thumb_dest, quality=78)
            aspect_ratio = round(width / max(height, 1), 4)
    except UnidentifiedImageError:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"不支持的图片格式: {upload.filename or 'unknown'}",
        )
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"图片处理失败: {exc}",
        )

    return {
        "file_path": f"/uploads/large/{large_name}",
        "thumb_path": f"/uploads/thumb/{thumb_name}",
        "aspect_ratio": aspect_ratio,
        "taken_at": taken_at,
    }


def delete_photo_files(file_path: str | None, thumb_path: str | None) -> None:
    upload_root = settings.UPLOAD_DIR.resolve()
    for rel in (file_path, thumb_path):
        if not rel or not rel.startswith("/uploads/"):
            continue
        sub = rel.removeprefix("/uploads/").lstrip("/")
        candidate = (upload_root / sub).resolve()
        # Prevent path traversal outside uploads dir
        try:
            candidate.relative_to(upload_root)
        except ValueError:
            continue
        if candidate.is_file():
            try:
                candidate.unlink()
            except OSError:
                pass
