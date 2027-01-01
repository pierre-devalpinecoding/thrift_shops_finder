"""OpenStreetMap Overpass API fetcher for TROUVÉ second-hand shops."""

from __future__ import annotations

import re
import time
from pathlib import Path
from typing import Any

import httpx

from data_pipeline.fetchers.common import (
    has_known_second_hand_chain,
    is_excluded_brand_or_noise,
    load_or_fetch_json,
)
from data_pipeline.models import RawShopRecord, ShopImage
from data_pipeline.transform.categories import map_osm_categories, map_osm_shop_type
from data_pipeline.transform.normalize import normalize_instagram_url

OVERPASS_URL = "https://overpass-api.de/api/interpreter"
OVERPASS_MIRROR_URL = "https://overpass.kumi.systems/api/interpreter"
OVERPASS_RETRY_DELAYS: tuple[float, ...] = (4.0, 8.0, 16.0)
OVERPASS_RETRYABLE_STATUS_CODES = frozenset({429, 502, 503, 504})
OVERPASS_MIN_INTERVAL_SECONDS = 2.5
_last_overpass_request_ts: float | None = None
OVERPASS_IDF_QUERY = """[out:json][timeout:60];
area["ISO3166-2"="FR-IDF"]->.idf;
(
  nwr["shop"~"^(second_hand|charity|antiques)$"](area.idf);
  nwr["second_hand"~"^(only|yes)$"](area.idf);
);
out center tags;
"""

# Shop/amenity values that are clearly non-retail, collection bins, or services rather than shops
EXCLUDED_AMENITIES = {
    "recycling",
    "waste_disposal",
    "waste_basket",
    "give_box",
    "library",
    "public_bookcase",
    "parcel_locker",
    "vending_machine",
    "post_office",
}
EXCLUDED_SHOPS = {
    "no",
    "vacant",
    "laundry",
    "dry_cleaning",
    "tailor",
    "shoe_repair",
    "repair",
    "car_repair",
    "motorcycle_repair",
    "bicycle_repair",
    "copyshop",
    "locksmith",
    "hairdresser",
    "beauty",
    "supermarket",
    "convenience",
    "department_store",
    "mall",
    "car",
    "motorcycle",
    "car_parts",
    "tyres",
    "caravan",
    "truck",
    "boat",
    "weapons",
    "bakery",
    "tool_hire",
    "garden_centre",
    "telecommunication",
    "gift",
    "pet",
    "rental",
    "tobacco",
    "alcohol",
}
EXCLUDED_OSM_BRANDS = ("save", "save/psm", "point service mobiles")
IMAGE_EXT_RE = re.compile(r"\.(?:jpe?g|png|webp|avif)(?:\?.*)?$", re.IGNORECASE)


def build_bbox_overpass_query(bbox: tuple[float, float, float, float]) -> str:
    south, west, north, east = bbox
    bbox_str = f"{south},{west},{north},{east}"
    return (
        "[out:json][timeout:60];\n"
        "(\n"
        f'  nwr["shop"~"^(second_hand|charity|antiques)$"]({bbox_str});\n'
        f'  nwr["second_hand"~"^(only|yes)$"]({bbox_str});\n'
        f'  nwr["shop"]["name"~"brocki|brockenstube|brocante|friperie|emma[uü]s|caritas|arm[eé]e du salut|renfile|ressourcerie|d[eé]p[oô]t[- ]vente|seconde main|second[- ]hand|v[eê]t[\' ]?shop",i]({bbox_str});\n'
        ");\n"
        "out center tags;\n"
    )


def _post_overpass(client: httpx.Client, url: str, query: str) -> dict[str, Any]:
    global _last_overpass_request_ts
    _last_overpass_request_ts = time.monotonic()
    resp = client.post(
        url,
        data={"data": query},
        headers={"Accept": "application/json"},
    )
    resp.raise_for_status()
    return resp.json()


def _is_retryable_overpass_error(exc: Exception) -> bool:
    if isinstance(exc, (httpx.TimeoutException, httpx.TransportError)):
        return True
    if isinstance(exc, httpx.HTTPStatusError):
        return exc.response.status_code in OVERPASS_RETRYABLE_STATUS_CODES
    return False


def _fetch_live_osm(client: httpx.Client, query: str = OVERPASS_IDF_QUERY) -> dict[str, Any]:
    global _last_overpass_request_ts
    if _last_overpass_request_ts is not None:
        elapsed = time.monotonic() - _last_overpass_request_ts
        if elapsed < OVERPASS_MIN_INTERVAL_SECONDS:
            time.sleep(OVERPASS_MIN_INTERVAL_SECONDS - elapsed)

    last_exc: Exception | None = None
    max_attempts = len(OVERPASS_RETRY_DELAYS) + 1

    for attempt in range(max_attempts):
        for endpoint in (OVERPASS_URL, OVERPASS_MIRROR_URL):
            try:
                return _post_overpass(client, endpoint, query)
            except Exception as exc:
                last_exc = exc
                if not _is_retryable_overpass_error(exc):
                    raise
                # Primary returned 429/504/timeout -> fall back to mirror immediately before sleeping
                continue

        if attempt < len(OVERPASS_RETRY_DELAYS):
            time.sleep(OVERPASS_RETRY_DELAYS[attempt])

    assert last_exc is not None
    raise last_exc


def _extract_valid_image(tags: dict[str, Any]) -> list[ShopImage]:
    images: list[ShopImage] = []
    for key, source_name in (("image", "osm_tag"), ("wikimedia_commons", "wikimedia_commons")):
        val = tags.get(key)
        if not isinstance(val, str):
            continue
        url = val.strip()
        if not url.startswith("https://"):
            continue
        if "upload.wikimedia.org/" in url or IMAGE_EXT_RE.search(url):
            images.append(
                ShopImage(
                    url=url,
                    source=source_name,
                    imageType="exterior",
                    attribution="© OpenStreetMap contributors",
                )
            )
            break
    return images


def _build_address(tags: dict[str, Any]) -> str | None:
    housenumber = (tags.get("addr:housenumber") or "").strip()
    street = (tags.get("addr:street") or "").strip()
    if housenumber and street:
        return f"{housenumber} {street}"
    if street:
        return street
    full = (tags.get("addr:full") or "").strip()
    return full or None


def fetch_osm(
    cache_dir: Path,
    refresh: bool = False,
    *,
    region_id: str = "paris",
    bbox: tuple[float, float, float, float] | None = None,
) -> tuple[list[RawShopRecord], str, int]:
    """Fetch and filter OSM Overpass elements into RawShopRecords.

    Uses FR-IDF area query when region_id in {"idf", "paris"} and bbox is None (backwards-compatible),
    or a bounding-box Overpass query cached per region when bbox is provided.
    Returns (records, fetched_at, raw_count).
    """
    if bbox is not None:
        cache_path = cache_dir / f"osm_{region_id}.json"
        query = build_bbox_overpass_query(bbox)
    else:
        cache_path = cache_dir / "osm.json"
        query = OVERPASS_IDF_QUERY

    payload, fetched_at = load_or_fetch_json(
        cache_path,
        lambda client: _fetch_live_osm(client, query=query),
        refresh=refresh,
        timeout=90.0,
    )
    elements = payload.get("elements", []) if isinstance(payload, dict) else []

    records: list[RawShopRecord] = []
    for el in elements:
        tags: dict[str, Any] = el.get("tags") or {}
        if not tags:
            continue

        # Exclude non-retail amenities (e.g. recycling bins, give boxes, libraries)
        amenity = str(tags.get("amenity") or "").strip().lower()
        if amenity in EXCLUDED_AMENITIES:
            continue
        if tags.get("recycling_type") or any(k.startswith("recycling:") for k in tags):
            if not tags.get("shop"):
                continue
        if tags.get("disused:shop") or tags.get("abandoned:shop") or tags.get("was:shop"):
            if not tags.get("shop"):
                continue

        name = (tags.get("name") or tags.get("brand") or tags.get("operator") or "").strip()
        if not name:
            continue

        shop_tag = str(tags.get("shop") or "").strip().lower()
        second_hand_tag = str(tags.get("second_hand") or "").strip().lower()
        if second_hand_tag == "no":
            continue
        if str(tags.get("fair_trade") or "").strip().lower() == "only" and second_hand_tag not in {"only", "yes"}:
            continue
        if len(shop_tag) > 40:
            continue
        if shop_tag in EXCLUDED_SHOPS:
            # Allow large charity department/gift stores (e.g., Renfile / Brocki / La Recyclerie - Caritas / Brocante)
            low_name = name.lower()
            if not (
                shop_tag in {"department_store", "gift"}
                and (
                    has_known_second_hand_chain(name)
                    or second_hand_tag == "only"
                    or "brocante" in low_name
                    or "recyclerie" in low_name
                )
            ):
                continue
        if not shop_tag and second_hand_tag not in {"only", "yes"}:
            continue
        # If no shop= tag at all (only second_hand=yes on e.g. craft/repair), require shop tag
        if not shop_tag:
            continue

        lat = el.get("lat")
        lng = el.get("lon")
        if lat is None or lng is None:
            center = el.get("center") or {}
            lat = center.get("lat")
            lng = center.get("lon")
        if lat is None or lng is None:
            continue

        description = tags.get("description:fr") or tags.get("description")
        alt_name = tags.get("alt_name")
        desc_ctx = " ".join(x for x in (description, alt_name) if isinstance(x, str) and x.strip()) or None
        if name.lower() in EXCLUDED_OSM_BRANDS or is_excluded_brand_or_noise(
            name,
            brand=tags.get("brand") or tags.get("operator"),
            description=desc_ctx,
        ):
            continue

        el_type = el.get("type", "node")
        el_id = el.get("id")
        source_id = f"{el_type}/{el_id}"

        phone = tags.get("contact:phone") or tags.get("phone") or tags.get("contact:mobile")
        website = (
            tags.get("contact:website")
            or tags.get("website")
            or tags.get("contact:url")
            or tags.get("url")
        )
        raw_instagram = (
            tags.get("contact:instagram")
            or tags.get("instagram")
            or tags.get("social:instagram")
        )
        instagram = (
            normalize_instagram_url(str(raw_instagram), allow_bare_dotted=True)
            if raw_instagram
            else None
        )
        opening_hours = tags.get("opening_hours")
        postal_code = tags.get("addr:postcode")
        city = tags.get("addr:city")

        records.append(
            RawShopRecord(
                source="osm",
                source_id=source_id,
                name=name,
                description=description,
                latitude=float(lat),
                longitude=float(lng),
                address=_build_address(tags),
                postal_code=str(postal_code).strip() if postal_code else None,
                city=str(city).strip() if city else None,
                categories=map_osm_categories(tags, name),
                shop_type=map_osm_shop_type(tags, name),
                opening_hours=str(opening_hours).strip() if opening_hours else None,
                phone=str(phone).strip() if phone else None,
                website=str(website).strip() if website else None,
                instagram_url=instagram,
                images=_extract_valid_image(tags),
                source_url=f"https://www.openstreetmap.org/{source_id}",
                fetched_at=fetched_at,
                last_verified=(tags.get("check_date") or "")[:10] or None,
                siret=(str(tags.get("ref:FR:SIRET")).strip() if tags.get("ref:FR:SIRET") else None),
                raw_tags=tags,
            )
        )

    return records, fetched_at, len(elements)
