"""Shared HTTP client and cache helpers for fetchers."""

from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable

import httpx

DEFAULT_USER_AGENT = "TrouveIdfPipeline/1.0 (+https://github.com/trouve-idf)"
DEFAULT_TIMEOUT = 60.0


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def load_or_fetch_json(
    cache_path: Path,
    fetcher: Callable[[httpx.Client], Any],
    refresh: bool = False,
    timeout: float = DEFAULT_TIMEOUT,
) -> tuple[Any, str]:
    """Load cached JSON payload if present and refresh=False; otherwise fetch live and cache it."""
    if not refresh and cache_path.exists():
        cached = json.loads(cache_path.read_text(encoding="utf-8"))
        if isinstance(cached, dict) and "fetched_at" in cached and "data" in cached:
            return cached["data"], str(cached["fetched_at"])
        return cached, utc_now_iso()

    cache_path.parent.mkdir(parents=True, exist_ok=True)
    headers = {"User-Agent": DEFAULT_USER_AGENT}
    with httpx.Client(timeout=timeout, headers=headers, follow_redirects=True) as client:
        data = fetcher(client)

    fetched_at = utc_now_iso()
    cache_path.write_text(
        json.dumps({"fetched_at": fetched_at, "data": data}, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    return data, fetched_at
