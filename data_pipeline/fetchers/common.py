"""Shared HTTP client, cache helpers, and noise-filtering utilities for fetchers."""

from __future__ import annotations

import json
import re
import unicodedata
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable

import httpx

DEFAULT_USER_AGENT = "TrouveIdfPipeline/1.0 (+https://github.com/trouve-idf)"
DEFAULT_TIMEOUT = 60.0

# Explicit keep-list for true second-hand chains (overrides overly broad checks)
KNOWN_SECOND_HAND_CHAINS: tuple[str, ...] = (
    "emmaus",
    "emmaüs",
    "ding fring",
    "guerrisol",
    "kilo shop",
    "kilo-shop",
    "free'p'star",
    "freepstar",
    "easy cash",
    "easycash",
    "cash converters",
    "cash express",
    "gibert",
    "oxfam",
    "secours populaire",
    "croix-rouge",
    "croix rouge",
    "ressourcerie",
    "recyclerie",
    "boulinier",
    "book off",
    "bookoff",
    "episode",
    "épisode",
    "tilt vintage",
    "mad vintage",
    "label emmaus",
    "la croix rouge",
    "armée du salut",
    "armee du salut",
    "renfile",
    "brocki",
    "brockenstube",
    "caritas",
    "vet'shop",
    "vêt'shop",
    "vetshop",
    "terre des hommes",
    "hioba",
)

# Commercial / mainstream retail chains that are not true thrift/second-hand shops
EXCLUDED_COMMERCIAL_CHAINS: tuple[str, ...] = (
    "carrefour",
    "fnac",
    "darty",
    "boulanger",
    "decathlon",
    "décathlon",
    "ikea",
    "leroy merlin",
    "castorama",
    "micromania",
    "micromania-zing",
    "king jouet",
    "joueclub",
    "jouéclub",
    "picwictoys",
    "smyths toys",
    "oxybul",
    "kiabi",
    "orchestra",
    "vertbaudet",
    "save",
    "save/psm",
    "save corner",
    "point service mobiles",
)

# Explicit thrift/vintage/second-hand signals that exempt a specialist/auction name
EXPLICIT_THRIFT_INDICATORS: tuple[str, ...] = (
    "friperie",
    "ressourcerie",
    "recyclerie",
    "emmaus",
    "depot-vente",
    "depot vente",
    "depot_vente",
    "seconde main",
    "second-hand",
    "second hand",
    "thrift",
    "vintage",
    "brocante",
)

STAMP_COIN_RE = re.compile(r"\b(?:philateli\w*|numismat\w*)\b", re.IGNORECASE)
AUCTION_HOUSE_RE = re.compile(
    r"\b(?:auction\w*|salle\s+des\s+ventes|hotel\s+des\s+ventes|commissaire[- ]priseur\w*)\b",
    re.IGNORECASE,
)
PHONE_REPAIR_RE = re.compile(
    r"\b(?:phone\s+repair|mobile\s+repair|reparation\s+(?:de\s+)?(?:telephone|smartphone|mobile|ecran)s?|reparation\s+gsm)\b",
    re.IGNORECASE,
)


def _strip_accents_lower(text: str) -> str:
    return "".join(
        ch for ch in unicodedata.normalize("NFD", text.lower()) if unicodedata.category(ch) != "Mn"
    )


def has_known_second_hand_chain(name: str) -> bool:
    low = f" {name.lower()} "
    return any(chain in low for chain in KNOWN_SECOND_HAND_CHAINS)


def is_excluded_brand_or_noise(
    name: str,
    *,
    brand: str | None = None,
    description: str | None = None,
    service_type: str | None = None,
    extra_chains: tuple[str, ...] = (),
) -> bool:
    """Return True if a record is commercial non-thrift retail, stamp/coin dealer, or auction house."""
    if not name:
        return True
    norm_full = _strip_accents_lower(f"{name} {brand or ''} {description or ''}")
    if "epicerie caritas" in norm_full or "epicerie solidaire" in norm_full or "epicerie sociale" in norm_full:
        return True
    if re.search(r"\bepicerie\b", _strip_accents_lower(name)) and not any(
        ind in norm_full for ind in EXPLICIT_THRIFT_INDICATORS
    ):
        return True
    if has_known_second_hand_chain(name):
        return False

    combined_name = f"{name} {brand or ''}".strip()
    low_name = f" {combined_name.lower()} "
    if combined_name.lower() == "save" or combined_name.lower().startswith(("save ", "save/")):
        return True

    for chain in (*EXCLUDED_COMMERCIAL_CHAINS, "all for gsm", *extra_chains):
        c = chain.strip().lower()
        if c and re.search(rf"(?:^|\b|\s){re.escape(c)}(?:\b|\s|$)", low_name):
            return True

    # Pure stamp/coin dealers, auction houses, and phone repair shops (unless explicitly thrift/vintage/depot-vente)
    norm_name = _strip_accents_lower(combined_name)
    if (
        STAMP_COIN_RE.search(norm_name)
        or AUCTION_HOUSE_RE.search(norm_name)
        or PHONE_REPAIR_RE.search(norm_name)
    ):
        context = _strip_accents_lower(
            " ".join(x for x in (name, description or "", service_type or "") if x)
        )
        if not any(ind in context for ind in EXPLICIT_THRIFT_INDICATORS):
            return True

    return False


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
