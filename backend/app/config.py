import os
from pathlib import Path
from typing import List
from dotenv import load_dotenv

# Load backend/.env when running locally (Render injects env vars natively)
_BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(_BASE_DIR / ".env")


def _parse_origins(raw: str) -> List[str]:
    origins = [item.strip().rstrip("/") for item in raw.split(",") if item.strip()]
    defaults = [
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "https://vibequiz-sooty.vercel.app",
        "https://vibequiz-smoky.vercel.app",
        "https://vibequiz.vercel.app",
        "https://vibequiz.app",
    ]
    merged: List[str] = []
    for origin in defaults + origins:
        if origin and origin not in merged:
            merged.append(origin)
    return merged


def _resolve_sqlite_path() -> str:
    configured = os.getenv("SQLITE_DB_PATH", "").strip()
    if configured:
        p = Path(configured)
        if not p.is_absolute():
            p = (_BASE_DIR / p).resolve()
        return str(p)
    return str((_BASE_DIR / "data" / "vibequiz.db").resolve())


class Settings:
    APP_NAME: str = "Vibe Quiz API"
    APP_VERSION: str = "2.1.0"

    # Environment & CORS
    ENVIRONMENT: str = os.getenv("ENVIRONMENT", "production")
    FRONTEND_URL: str = os.getenv("FRONTEND_URL", os.getenv("NEXT_PUBLIC_APP_URL", "https://vibequiz-sooty.vercel.app"))
    CORS_ORIGINS: List[str] = _parse_origins(
        f"{os.getenv('CORS_ORIGINS', '')},{os.getenv('FRONTEND_URL', '')},{os.getenv('NEXT_PUBLIC_APP_URL', '')}"
    )

    # SQLite Database
    DATABASE_TYPE: str = "sqlite"
    SQLITE_DB_PATH: str = _resolve_sqlite_path()
    SESSION_TTL_DAYS: int = int(os.getenv("SESSION_TTL_DAYS", "30"))

    # Google Gemini AI
    GEMINI_API_KEY: str = os.getenv("GEMINI_API_KEY", "")
    GEMINI_MODEL: str = os.getenv("GEMINI_MODEL", "gemini-2.5-flash")

    # SMTP Email Service (Gmail App Password)
    SMTP_HOST: str = os.getenv("SMTP_HOST", "smtp.gmail.com")
    SMTP_PORT: int = int(os.getenv("SMTP_PORT", "587"))
    SMTP_USER: str = os.getenv("SMTP_USER", "")
    SMTP_PASSWORD: str = os.getenv("SMTP_PASSWORD", "")
    SMTP_FROM: str = os.getenv("SMTP_FROM", "")

    # Upload limits
    MAX_PDF_SIZE_BYTES: int = 25 * 1024 * 1024  # 25 MB

    @property
    def is_gemini_configured(self) -> bool:
        return bool(self.GEMINI_API_KEY and not self.GEMINI_API_KEY.startswith("your-"))

    @property
    def is_smtp_configured(self) -> bool:
        return bool(
            self.SMTP_USER
            and self.SMTP_PASSWORD
            and not self.SMTP_USER.startswith("your-")
            and not self.SMTP_PASSWORD.startswith("your-")
        )


settings = Settings()
