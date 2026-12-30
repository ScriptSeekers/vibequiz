# Vibe Quiz — FastAPI + SQLite Backend (Render)

Production FastAPI backend for **Vibe Quiz**, using **SQLite** (built-in Python `sqlite3`, WAL mode) for:
- **User Authentication & Sessions** (salted PBKDF2-SHA256 password hashing, bearer tokens)
- **Email Verification & Reset OTP Codes** (persisted in SQLite `verification_codes` table + Gmail SMTP)
- **Quiz Library & Attempt Results Persistence** (`quizzes` & `quiz_results` tables)
- **AI Quiz Generation** via Google Gemini 2.5 Flash (`POST /api/generate-quiz`)
- **PDF Parsing** via `pypdf` (`POST /api/parse-pdf`)
- **Health Check** (`GET /health`)

## Local Development

```bash
cd backend
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

SQLite database is auto-created at `backend/data/vibequiz.db` on startup.

## Deploy to Render

1. Create a new **Web Service** on Render and connect your repo.
2. Set **Root Directory** to `backend`.
3. **Build Command**: `pip install -r requirements.txt`
4. **Start Command**: `uvicorn app.main:app --host 0.0.0.0 --port $PORT`
5. **Health Check Path**: `/health`
6. Add all variables from `.env.example` under **Environment**.
7. *(Important for persistent data on Render)*: On Render's free tier, the filesystem resets on redeploy/restart. To keep SQLite data permanently across redeploys, upgrade to a paid Render instance, mount a **Persistent Disk** at `/var/data`, and set `SQLITE_DB_PATH=/var/data/vibequiz.db`.
