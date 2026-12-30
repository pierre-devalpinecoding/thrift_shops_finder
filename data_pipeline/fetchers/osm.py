"""OpenStreetMap Overpass API fetcher for Île-de-France second-hand shops."""

from __future__ import annotations

import re
from pathlib import Path
from typing import Any

import httpx

from data_pipeline.fetchers.common import is_excluded_brand_or_noise, load_or_fetch_json
from data_pipeline.models import RawShopRecord, ShopImage
from data_pipeline.transform.categories import map_osm_categories, map_osm_shop_type
from data_pipeline.transform.normalize import normalize_instagram_url

OVERPASS_URL = "https://overpass-api.de/api/interpreter"
OVERPASS_QUERY = """[out:json][timeout:60];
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
    "tobacco",
    "alcohol",
}
EXCLUDED_OSM_BRANDS = ("save", "save/psm", "point service mobiles")
IMAGE_EXT_RE = re.compile(r"\.(?:jpe?g|png|webp|avif)(?:\?.*)?$", re.IGNORECASE)


def _fetch_live_osm(client: httpx.Client) -> dict[str, Any]:
    resp = client.post(
        OVERPASS_URL,
        data={"data": OVERPASS_QUERY},
        headers={"Accept": "application/json"},
    )
    resp.raise_for_status()
    return resp.json()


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


def fetch_osm(cache_dir: Path, refresh: bool = False) -> tuple[list[RawShopRecord], str, int]:
    """Fetch and filter OSM Overpass elements into RawShopRecords.

    Returns (records, fetched_at, raw_count).
    """
    cache_path = cache_dir / "osm.json"
    payload, fetched_at = load_or_fetch_json(cache_path, _fetch_live_osm, refresh=refresh, timeout=90.0)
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

        shop_tag = str(tags.get("shop") or "").strip().lower()
        if shop_tag in EXCLUDED_SHOPS or len(shop_tag) > 40:
            continue
        if not shop_tag and str(tags.get("second_hand") or "").strip().lower() not in {"only", "yes"}:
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

        name = (tags.get("name") or tags.get("brand") or tags.get("operator") or "").strip()
        if not name:
            continue
        description = tags.get("description:fr") or tags.get("description")
        if name.lower() in EXCLUDED_OSM_BRANDS or is_excluded_brand_or_noise(
            name,
            brand=tags.get("brand") or tags.get("operator"),
            description=description if isinstance(description, str) else None,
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
