"""Vercel serverless entry point for the backend (Vercel project root: backend/).

backend/vercel.json builds this file with @vercel/python and sends every
request to it. It only re-exports the FastAPI app from app/main.py.

Not used locally: run `python -m uvicorn app.main:app` as usual.
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from app.main import app  # noqa: E402,F401
