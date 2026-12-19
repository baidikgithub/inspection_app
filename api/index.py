"""Vercel serverless entry point for the FastAPI backend.

Vercel sends every /api/* request here (see vercel.json). The real app lives
in backend/app and is mounted under /api, so /api/sync reaches the backend's
/sync route. Locally, nothing changes: run the backend with uvicorn as usual.
"""

import sys
from pathlib import Path

from fastapi import FastAPI

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "backend"))

# Reuse the app that app.main already builds at import time. Calling create_app()
# again would open a second connection pool and run database setup twice on
# every cold start.
from app.main import app as backend_app  # noqa: E402

app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
app.mount("/api", backend_app)
