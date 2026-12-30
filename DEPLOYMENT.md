# Vibe Quiz — Deployment Guide (Vercel Frontend + Render FastAPI/SQLite Backend)

This project uses a **SQLite** database embedded inside the FastAPI backend—no Supabase required!

- **`frontend/`** — Next.js 16 App Router (deploy to **Vercel**)
- **`backend/`** — FastAPI + SQLite Python service (deploy to **Render**)

---

## 1. Deploy Backend on Render (`backend/`)

1. Push this repo to GitHub (`.env`, `.env.local`, and `*.db` files are safely gitignored).
2. In [Render Dashboard](https://dashboard.render.com), click **New → Blueprint** (uses `render.yaml`) **OR** **New → Web Service**:
   - **Root Directory**: `backend`
   - **Runtime**: `Python 3`
   - **Build Command**: `pip install -r requirements.txt`
   - **Start Command**: `uvicorn app.main:app --host 0.0.0.0 --port $PORT`
   - **Health Check Path**: `/health`
3. Add these **Environment Variables** in Render:

| Key | Value |
| --- | --- |
| `PYTHON_VERSION` | `3.11.11` |
| `ENVIRONMENT` | `production` |
| `FRONTEND_URL` | `https://vibequiz-sooty.vercel.app` |
| `CORS_ORIGINS` | `https://vibequiz-sooty.vercel.app,http://localhost:3000` |
| `SQLITE_DB_PATH` | `data/vibequiz.db` *(or `/var/data/vibequiz.db` with a Render Disk)* |
| `SESSION_TTL_DAYS` | `30` |
| `GEMINI_API_KEY` | Same as `backend/.env` |
| `GEMINI_MODEL` | `gemini-2.5-flash` |
| `SMTP_HOST` | `smtp.gmail.com` |
| `SMTP_PORT` | `587` |
| `SMTP_USER` | Same as `backend/.env` |
| `SMTP_PASSWORD` | Same as `backend/.env` |
| `SMTP_FROM` | Same as `backend/.env` |

> **Render Persistent Data Warning:** Render's **free tier** uses an ephemeral filesystem, so the SQLite `.db` file is wiped whenever the service restarts or redeploys. For permanent production data, mount a **Render Persistent Disk** at `/var/data` (available on Starter+ plans) and set `SQLITE_DB_PATH=/var/data/vibequiz.db`.

4. Once deployed, verify:
   - `GET https://<your-render-url>/health` returns `"database": "sqlite"`, `"databaseReady": true`, `"geminiConfigured": true`, and `"smtpConfigured": true`.

---

## 2. Deploy Frontend on Vercel (`frontend/`)

1. In [Vercel Dashboard](https://vercel.com/new), import your GitHub repository.
2. Under **Root Directory**, select **`frontend`**.
3. Framework preset auto-detects **Next.js**.
4. Add these **Environment Variables** in Vercel:

| Key | Value |
| --- | --- |
| `NEXT_PUBLIC_APP_URL` | `https://vibequiz-sooty.vercel.app` (or your Vercel domain) |
| `NEXT_PUBLIC_API_URL` | `https://<your-render-backend-url>` *(no trailing slash)* |

> No Supabase keys, Gemini keys, or SMTP passwords are needed on Vercel when using the Render FastAPI + SQLite backend!

5. Click **Deploy**. After deployment, if your Vercel domain changes, update `FRONTEND_URL` and `CORS_ORIGINS` on Render.

---

## 3. Run Locally (Both Apps Together)

### Terminal 1 — Backend (SQLite + FastAPI)
```powershell
cd d:\vibequiz\backend
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

### Terminal 2 — Frontend (Next.js)
```powershell
cd d:\vibequiz\frontend
npm install
npm run dev
```

Frontend runs at `http://localhost:3000`, Backend runs at `http://localhost:8000` (Swagger docs at `http://localhost:8000/docs`).
SQLite database file is created automatically at `d:\vibequiz\backend\data\vibequiz.db`.
