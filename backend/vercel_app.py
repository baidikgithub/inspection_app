"""Vercel serverless entry point for the FastAPI backend.

vercel.json builds this file with @vercel/python and routes every /api/*
request here. The real app is backend/app/main.py; this file only adapts the
URL: /api/sync on Vercel reaches the backend's /sync route.

Not used locally: run `python -m uvicorn app.main:app` as usual.
"""

import sys
from pathlib import Path

from fastapi import FastAPI

sys.path.insert(0, str(Path(__file__).resolve().parent))

# Reuse the app that app.main builds at import time (one connection pool, one
# round of database setup per cold start).
from app.main import app as backend_app  # noqa: E402

_prefixed = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
_prefixed.mount("/api", backend_app)


async def app(scope, receive, send):
    """ASGI entry: requests that arrive as /api/... go through the /api mount;
    anything else (for example lifespan events) goes straight to the backend."""
    path = scope.get("path", "")
    target = _prefixed if path == "/api" or path.startswith("/api/") else backend_app
    await target(scope, receive, send)
