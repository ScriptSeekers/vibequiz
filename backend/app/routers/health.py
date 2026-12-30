from pathlib import Path
from fastapi import APIRouter
from app.config import settings
from app.services import data_db_service

router = APIRouter(tags=["Health"])


@router.get("/")
def root():
    return {
        "service": settings.APP_NAME,
        "version": settings.APP_VERSION,
        "database": settings.DATABASE_TYPE,
        "status": "ok",
        "docs": "/docs",
    }


@router.get("/health")
def health_check():
    db_file = Path(settings.SQLITE_DB_PATH)
    counts = data_db_service.get_database_counts()
    return {
        "status": "ok",
        "service": settings.APP_NAME,
        "version": settings.APP_VERSION,
        "environment": settings.ENVIRONMENT,
        "integrations": {
            "database": settings.DATABASE_TYPE,
            "databaseReady": db_file.exists(),
            "databaseFile": db_file.name,
            "counts": counts,
            "geminiConfigured": settings.is_gemini_configured,
            "geminiModel": settings.GEMINI_MODEL,
            "smtpConfigured": settings.is_smtp_configured,
        },
    }
