import os
from contextlib import asynccontextmanager
import uvicorn
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import settings
from app.database import init_db
from app.routers import auth, health, quiz, results


@asynccontextmanager
async def lifespan(_app: FastAPI):
    # Initialize SQLite tables & indexes on startup
    init_db()
    yield


app = FastAPI(
    title=settings.APP_NAME,
    description="Production FastAPI backend for Vibe Quiz with SQLite persistence, Gemini 2.5 Flash quiz generation, PDF parsing, and Gmail SMTP verification.",
    version=settings.APP_VERSION,
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_origin_regex=r"https://vibequiz(?:-[a-z0-9-]+)?\.vercel\.app",
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["*"],
)

app.include_router(health.router)
app.include_router(auth.router)
app.include_router(quiz.router)
app.include_router(results.router)


if __name__ == "__main__":
    init_db()
    port = int(os.getenv("PORT", "8000"))
    uvicorn.run("app.main:app", host="0.0.0.0", port=port, reload=settings.ENVIRONMENT != "production")
