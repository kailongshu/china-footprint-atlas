import os
from pathlib import Path
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")


def _resolve_path(raw: str) -> Path:
    p = Path(raw)
    return p if p.is_absolute() else (BASE_DIR / p).resolve()


class Settings:
    DATABASE_URL: str = os.getenv("DATABASE_URL", f"sqlite+aiosqlite:///{(BASE_DIR / 'data' / 'travel.db').as_posix()}")
    UPLOAD_DIR: Path = _resolve_path(os.getenv("UPLOAD_DIR", "./uploads"))
    ADMIN_PASSWORD: str = os.getenv("ADMIN_PASSWORD", "admin123")
    TOKEN_SECRET: str = os.getenv("TOKEN_SECRET", "china-travel-local-dev-secret-change-me")
    TOKEN_EXPIRE_HOURS: int = int(os.getenv("TOKEN_EXPIRE_HOURS", "168"))
    CORS_ORIGINS: list[str] = [
        origin.strip().rstrip("/")
        for origin in os.getenv(
            "CORS_ORIGINS",
            "http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173",
        ).split(",")
        if origin.strip()
    ]
    MAX_UPLOAD_SIZE_BYTES: int = int(os.getenv("MAX_UPLOAD_SIZE_MB", "15")) * 1024 * 1024
    MAX_UPLOAD_BATCH: int = int(os.getenv("MAX_UPLOAD_BATCH", "50"))


settings = Settings()

# Ensure storage directories exist
settings.UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
(settings.UPLOAD_DIR / "large").mkdir(parents=True, exist_ok=True)
(settings.UPLOAD_DIR / "thumb").mkdir(parents=True, exist_ok=True)

# Ensure SQLite data directory exists when using local sqlite file
if settings.DATABASE_URL.startswith("sqlite"):
    db_file_str = settings.DATABASE_URL.split("///", 1)[-1]
    if db_file_str and db_file_str != ":memory:":
        db_path = Path(db_file_str)
        if not db_path.is_absolute():
            db_path = (BASE_DIR / db_path).resolve()
        db_path.parent.mkdir(parents=True, exist_ok=True)
        settings.DATABASE_URL = f"sqlite+aiosqlite:///{db_path.as_posix()}"
