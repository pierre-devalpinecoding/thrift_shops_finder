"""REFER (Réseau francilien du réemploi) Gogocarto API fetcher."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import httpx

from data_pipeline.fetchers.common import load_or_fetch_json
from data_pipeline.models import RawShopRecord
from data_pipeline.transform.categories import map_refer_categories, map_refer_shop_type

REFER_API_URL = "https://reemploi-idf.gogocarto.fr/api/elements.json"

# Categories confirming visitors can buy second-hand goods on site
RETAIL_CATEGORIES = {
    "boutique solidaire",
    "friperie",
    "emmaüs",
    "emmaus",
    "vestiaire solidaire",
    "ressourcerie (généraliste)",
    "ressourcerie",
    "recyclerie (spécialisée)",
    "recyclerie",
    "boutique",
    "magasin",
    "dépôt-vente",
    "depot-vente",
}

# Strongly explicit retail tags (bypass collection-name check)
EXPLICIT_SHOP_TAGS = {
    "boutique solidaire",
    "friperie",
    "vestiaire solidaire",
}

# Purely non-retail activity categories (excluded unless element ALSO has a retail category)
NON_RETAIL_ONLY_CATEGORIES = {
    "collecte",
    "point de collecte",
    "repair café",
    "repair cafe",
    "bricothèque",
    "bricotheque",
    "prêt d'objets & services",
    "pret d'objets & services",
    "prêt d'objets",
    "fablab",
    "atelier d'auto-réparation",
    "atelier d'auto-reparation",
    "atelier vélo",
    "atelier velo",
    "atelier de réemploi",
    "atelier partagé",
    "réparation",
    "reparation",
    "compostage",
}


def _fetch_live_refer(client: httpx.Client) -> Any:
    resp = client.get(REFER_API_URL)
    resp.raise_for_status()
    return resp.json()


def _extract_category_labels(el: dict[str, Any]) -> list[str]:
    labels: list[str] = []
    cats = el.get("categories") or []
    if isinstance(cats, list):
        for c in cats:
            if isinstance(c, str):
                labels.append(c.strip())
            elif isinstance(c, dict):
                name = c.get("name") or c.get("label")
                if name:
                    labels.append(str(name).strip())
    return labels


def _is_retail_element(cat_labels: list[str], name: str) -> bool:
    lowered = {c.lower() for c in cat_labels}
    if not lowered:
        return False
    has_explicit_shop = any(any(tag in cat for tag in EXPLICIT_SHOP_TAGS) for cat in lowered)
    has_retail = any(any(rk in cat for rk in RETAIL_CATEGORIES) for cat in lowered)
    if not has_retail:
        return False
    name_low = name.lower()
    if not has_explicit_shop and ("lieu de collecte" in name_low or name_low.endswith("- collecte") or "point de collecte" in name_low):
        return False
    return True


def _clean_str(val: Any) -> str | None:
    if val is None:
        return None
    s = str(val).strip()
    return s if s and s.lower() not in {"null", "none"} else None


def _format_refer_hours(el: dict[str, Any]) -> str | None:
    oh = el.get("openHours") or el.get("openingHours") or el.get("horaires")
    if isinstance(oh, str):
        return _clean_str(oh)
    if isinstance(oh, dict):
        # Gogocarto openHours can be dict of day -> ranges or {"Mo": "10:00-18:00"}
        parts = [f"{k}: {v}" for k, v in oh.items() if v]
        return "; ".join(parts) if parts else None
    return None


def fetch_refer(cache_dir: Path, refresh: bool = False) -> tuple[list[RawShopRecord], str, int]:
    """Fetch and filter REFER Gogocarto elements to retail second-hand locations."""
    cache_path = cache_dir / "refer.json"
    payload, fetched_at = load_or_fetch_json(cache_path, _fetch_live_refer, refresh=refresh)

    if isinstance(payload, dict):
        elements = payload.get("data") or payload.get("elements") or []
    elif isinstance(payload, list):
        elements = payload
    else:
        elements = []

    records: list[RawShopRecord] = []
    for el in elements:
        if not isinstance(el, dict):
            continue

        name = _clean_str(el.get("name") or el.get("title"))
        if not name:
            continue

        cat_labels = _extract_category_labels(el)
        if not _is_retail_element(cat_labels, name):
            continue

        geo = el.get("geo") or {}
        lat = el.get("latitude") or geo.get("latitude") or geo.get("lat")
        lng = el.get("longitude") or geo.get("longitude") or geo.get("lng") or geo.get("lon")
        if lat is None or lng is None:
            continue

        addr_obj = el.get("address") if isinstance(el.get("address"), dict) else {}
        address = _clean_str(
            addr_obj.get("streetAddress")
            or (el.get("address") if isinstance(el.get("address"), str) else None)
        )
        postal_code = _clean_str(addr_obj.get("postalCode") or el.get("postalCode"))
        city = _clean_str(addr_obj.get("addressLocality") or el.get("city"))

        website = _clean_str(
            el.get("site_internet")
            or el.get("Site_internet")
            or el.get("Site_Internet")
            or el.get("website")
            or el.get("url")
        )
        phone = _clean_str(el.get("telephone") or el.get("phone"))
        description = _clean_str(el.get("description") or el.get("descriptionMore"))
        source_id = str(el.get("id") or el.get("sourceKey") or name)
        updated_raw = _clean_str(el.get("updatedAt"))
        last_verified = updated_raw[:10] if updated_raw and len(updated_raw) >= 10 else None

        records.append(
            RawShopRecord(
                source="refer",
                source_id=source_id,
                name=name,
                description=description,
                latitude=float(lat),
                longitude=float(lng),
                address=address,
                postal_code=postal_code,
                city=city,
                categories=map_refer_categories(cat_labels, description or "", name),
                shop_type=map_refer_shop_type(cat_labels, name),
                opening_hours=_format_refer_hours(el),
                phone=phone,
                website=website,
                source_url=f"https://reemploi-idf.gogocarto.fr/map#/fiche/{source_id}",
                fetched_at=fetched_at,
                last_verified=last_verified,
                raw_tags={"categories": cat_labels, "sourceKey": el.get("sourceKey")},
            )
        )

    return records, fetched_at, len(elements)
