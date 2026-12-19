"""Runtime settings, read from environment variables.

Chaos settings exist so that retry and idempotency behaviour can be shown
in a demo (and exercised in tests) without unplugging a network cable.
"""

import os
from dataclasses import dataclass, field
from pathlib import Path

from dotenv import load_dotenv

# Load backend/.env if present. Real environment variables take precedence.
load_dotenv(Path(__file__).resolve().parent.parent / ".env", override=False)


def _database_url() -> str:
    url = os.getenv("DATABASE_URL")
    if url:
        return url
    if os.getenv("VERCEL"):
        # Serverless file systems are read-only and short-lived: SQLite cannot work there.
        raise RuntimeError("DATABASE_URL is not set. Add it in Vercel > Project > Settings > Environment Variables.")
    return "sqlite:///./inspections.db"


_DEV_ORIGINS = "http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173"


def _cors_origins() -> list[str]:
    # Forgive common typos: spaces after commas and trailing slashes ("https://x.app/").
    raw = os.getenv("CORS_ORIGINS", _DEV_ORIGINS)
    return [o.strip().rstrip("/") for o in raw.split(",") if o.strip()]


def _float(name: str, default: float) -> float:
    return float(os.getenv(name, default))


@dataclass
class Settings:
    database_url: str = field(default_factory=lambda: _database_url())
    # Frontend origins allowed to call the API, comma-separated. In production set it to
    # the frontend's URL, e.g. CORS_ORIGINS=https://inspection-app.vercel.app
    cors_origins: list[str] = field(default_factory=lambda: _cors_origins())
    # Optional regex for extra origins, e.g. Vercel preview deployments:
    # CORS_ORIGIN_REGEX=https://inspection-app-.*\.vercel\.app
    cors_origin_regex: str | None = field(default_factory=lambda: os.getenv("CORS_ORIGIN_REGEX") or None)
    enable_debug_endpoints: bool = field(default_factory=lambda: os.getenv("ENABLE_DEBUG_ENDPOINTS", "1") == "1")

    # Chaos: probability that /sync fails BEFORE doing any work (simulated outage).
    chaos_fail_rate: float = field(default_factory=lambda: _float("CHAOS_FAIL_RATE", 0.0))
    # Chaos: probability that /sync commits the work but the response is "lost" (503).
    # The client must retry, and idempotency keys must stop the work from being applied twice.
    chaos_lose_response_rate: float = field(default_factory=lambda: _float("CHAOS_LOSE_RESPONSE_RATE", 0.0))
    # Chaos: artificial latency for every /sync call.
    chaos_delay_ms: int = field(default_factory=lambda: int(os.getenv("CHAOS_DELAY_MS", "0")))
