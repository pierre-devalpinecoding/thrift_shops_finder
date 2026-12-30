"""Manual overrides, exclusions, and curated shop additions loader."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import yaml

from data_pipeline.fetchers.common import utc_now_iso
from data_pipeline.models import DataSourceRef, RawShopRecord, Shop, ShopImage
from data_pipeline.transform.normalize import (
    build_google_maps_url,
    ensure_categories,
    normalize_instagram_url,
    normalize_website_url,
    sort_shop_images,
    strip_accents,
)


def load_overrides_config(path: Path) -> dict[str, Any]:
    if not path.exists():
        return {"exclude_ids": [], "overrides": [], "manual_shops": []}
    raw = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
    if not isinstance(raw, dict):
        return {"exclude_ids": [], "overrides": [], "manual_shops": []}
    return {
        "exclude_ids": [str(x).strip() for x in (raw.get("exclude_ids") or []) if x],
        "overrides": list(raw.get("overrides") or []),
        "manual_shops": list(raw.get("manual_shops") or []),
    }


def filter_excluded_raw_records(
    records: list[RawShopRecord],
    exclude_ids: list[str],
) -> tuple[list[RawShopRecord], int]:
    """Filter out raw records matching '<source>:<sourceId>' in exclude_ids."""
    if not exclude_ids:
        return records, 0
    exclude_set = set(exclude_ids)
    kept: list[RawShopRecord] = []
    excluded = 0
    for rec in records:
        key = f"{rec.source}:{rec.source_id}"
        if key in exclude_set:
            excluded += 1
            continue
        kept.append(rec)
    return kept, excluded


def _matches_override(shop: Shop, match: dict[str, Any]) -> bool:
    if not match:
        return False
    if "id" in match and match["id"] == shop.id:
        return True
    if "source" in match and "source_id" in match:
        target_src = str(match["source"]).strip()
        target_sid = str(match["source_id"]).strip()
        for ds in shop.dataSources:
            if ds.source == target_src and ds.sourceId == target_sid:
                return True
    if "name_contains" in match and match["name_contains"]:
        needle = strip_accents(str(match["name_contains"]))
        if needle in strip_accents(shop.name):
            return True
    return False


def apply_post_dedup_overrides(
    shops: list[Shop],
    config: dict[str, Any],
    build_date: str,
) -> tuple[list[Shop], dict[str, int]]:
    """Apply shop-id exclusions, field overrides, and manual_shops additions."""
    exclude_set = set(config.get("exclude_ids") or [])
    overrides = config.get("overrides") or []
    manual_shops_raw = config.get("manual_shops") or []
    now_iso = utc_now_iso()

    excluded_post = 0
    overridden_count = 0
    result: list[Shop] = []

    for shop in shops:
        if shop.id in exclude_set:
            excluded_post += 1
            continue

        updated = shop
        applied = False
        for rule in overrides:
            if not isinstance(rule, dict):
                continue
            match = rule.get("match") or {}
            updates = dict(rule.get("set") or {})
            if not updates or not _matches_override(updated, match):
                continue

            if "instagramUrl" in updates and updates["instagramUrl"]:
                ig = normalize_instagram_url(str(updates["instagramUrl"]))
                updates["instagramUrl"] = ig
            if "website" in updates and updates["website"]:
                web, ig_from_web = normalize_website_url(str(updates["website"]))
                updates["website"] = web
                if ig_from_web and not updates.get("instagramUrl"):
                    updates["instagramUrl"] = ig_from_web
            if "categories" in updates and updates["categories"]:
                updates["categories"] = ensure_categories(updates["categories"])
            if "images" in updates and isinstance(updates["images"], list):
                updates["images"] = sort_shop_images(
                    [
                        img if isinstance(img, ShopImage) else ShopImage.model_validate(img)
                        for img in updates["images"]
                    ]
                )

            updated = updated.model_copy(update=updates)
            if "latitude" in updates or "longitude" in updates:
                updated = updated.model_copy(
                    update={"googleMapsUrl": build_google_maps_url(updated.latitude, updated.longitude)}
                )
            applied = True

        if applied:
            overridden_count += 1
            if not any(ds.source == "manual_override" for ds in updated.dataSources):
                new_sources = list(updated.dataSources) + [
                    DataSourceRef(source="manual_override", sourceId=updated.id, fetchedAt=now_iso)
                ]
                updated = updated.model_copy(
                    update={
                        "dataSources": new_sources,
                        "lastVerified": build_date,
                        "dataConfidence": "high",
                    }
                )

        result.append(updated)

    added_manual = 0
    existing_ids = {s.id for s in result}
    for entry in manual_shops_raw:
        if not isinstance(entry, dict):
            continue
        item = dict(entry)
        lat = float(item["latitude"])
        lng = float(item["longitude"])
        item.setdefault("googleMapsUrl", build_google_maps_url(lat, lng))
        item.setdefault("images", [])
        item.setdefault(
            "dataSources",
            [{"source": "manual_override", "sourceId": item["id"], "fetchedAt": now_iso}],
        )
        item.setdefault("lastVerified", build_date)
        item.setdefault("lastUpdated", build_date)
        item.setdefault("dataConfidence", "high")
        manual_shop = Shop.model_validate(item)
        if manual_shop.images:
            manual_shop = manual_shop.model_copy(update={"images": sort_shop_images(manual_shop.images)})
        if manual_shop.id not in existing_ids:
            result.append(manual_shop)
            existing_ids.add(manual_shop.id)
            added_manual += 1

    return result, {
        "excludedPostDedup": excluded_post,
        "overriddenShops": overridden_count,
        "addedManualShops": added_manual,
    }
