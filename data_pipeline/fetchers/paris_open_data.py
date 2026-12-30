"""Ville de Paris Open Data (DAE Recycleries & Ressourceries) fetcher."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import httpx

from data_pipeline.fetchers.common import load_or_fetch_json
from data_pipeline.models import RawShopRecord
from data_pipeline.transform.categories import map_paris_categories, map_paris_shop_type

PARIS_API_URL = (
    "https://capgeo2.paris.fr/opendata/rest/services/DAE/"
    "DAE_Recycleries_ressourceries/MapServer/0/query"
    "?where=type_service+LIKE+%27%25Acheter%25%27&outFields=*&outSR=4326&f=json"
)


def _fetch_live_paris(client: httpx.Client) -> dict[str, Any]:
    resp = client.get(PARIS_API_URL)
    resp.raise_for_status()
    return resp.json()


def _clean_str(val: Any) -> str | None:
    if val is None:
        return None
    s = str(val).strip()
    return s if s and s.lower() not in {"null", "none", "n/a", "nc"} else None


def fetch_paris_open_data(cache_dir: Path, refresh: bool = False) -> tuple[list[RawShopRecord], str, int]:
    """Fetch Ville de Paris retail ressourceries/recycleries."""
    cache_path = cache_dir / "paris_open_data.json"
    payload, fetched_at = load_or_fetch_json(cache_path, _fetch_live_paris, refresh=refresh)
    features = payload.get("features", []) if isinstance(payload, dict) else []

    records: list[RawShopRecord] = []
    for feat in features:
        attrs: dict[str, Any] = feat.get("attributes") or {}
        geom: dict[str, Any] = feat.get("geometry") or {}

        lat = geom.get("y")
        lng = geom.get("x")
        if lat is None or lng is None:
            continue

        # Ensure type_service actually includes buying
        type_service = str(attrs.get("type_service") or "")
        if "acheter" not in type_service.lower():
            continue

        name = _clean_str(attrs.get("nom_structure") or attrs.get("nom") or attrs.get("enseigne"))
        if not name:
            continue

        obj_id = attrs.get("objectid") or attrs.get("OBJECTID") or attrs.get("id")
        source_id = str(obj_id) if obj_id is not None else name.lower().replace(" ", "-")

        postal_raw = attrs.get("code_postal") or attrs.get("cp")
        postal_code = str(int(postal_raw)) if isinstance(postal_raw, (int, float)) else _clean_str(postal_raw)
        if postal_code and len(postal_code) == 4:
            postal_code = "0" + postal_code

        siret_raw = attrs.get("siret")
        siret = None
        if siret_raw is not None:
            s_clean = "".join(ch for ch in str(siret_raw) if ch.isdigit())
            if len(s_clean) == 14:
                siret = s_clean

        address_1 = _clean_str(attrs.get("adresse") or attrs.get("adresse_complete"))
        address_2 = _clean_str(attrs.get("adresse_2"))
        address = f"{address_1}, {address_2}" if address_1 and address_2 else (address_1 or address_2)
        city = _clean_str(attrs.get("ville") or attrs.get("commune")) or "Paris"
        hours = _clean_str(attrs.get("horaires_ouvertures") or attrs.get("horaires"))
        website = _clean_str(attrs.get("site_internet") or attrs.get("site_web"))
        phone = _clean_str(attrs.get("telephone") or attrs.get("tel"))
        description = _clean_str(attrs.get("commentaires") or attrs.get("description") or attrs.get("precisions"))

        records.append(
            RawShopRecord(
                source="paris_open_data",
                source_id=source_id,
                name=name,
                description=description,
                latitude=float(lat),
                longitude=float(lng),
                address=address,
                postal_code=postal_code,
                city=city,
                department="75",
                categories=map_paris_categories(attrs),
                shop_type=map_paris_shop_type(attrs, name),
                opening_hours=hours,
                phone=phone,
                website=website,
                fetched_at=fetched_at,
                siret=siret,
                raw_tags=attrs,
            )
        )

    return records, fetched_at, len(features)
