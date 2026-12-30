"""Compatibility ASGI entrypoint so both `uvicorn main:app` and `uvicorn app.main:app` work on Render."""

import os
import uvicorn
from app.database import init_db
from app.main import app

__all__ = ["app"]

if __name__ == "__main__":
    init_db()
    port = int(os.getenv("PORT", "8000"))
    uvicorn.run("app.main:app", host="0.0.0.0", port=port)
