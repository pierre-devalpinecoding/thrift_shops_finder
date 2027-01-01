"""Catalogue validation and audit report generation."""

from __future__ import annotations

from collections import Counter
from typing import Any

from data_pipeline.models import Shop
from data_pipeline.regions import RegionConfig, get_region_config


def validate_and_summarize(
    shops: list[Shop],
    source_stats: dict[str, dict[str, Any]],
    dedup_stats: dict[str, Any],
    override_stats: dict[str, int],
    normalization_dropped: dict[str, int],
    enrichment_stats: dict[str, Any] | None = None,
    region: RegionConfig | None = None,
) -> tuple[list[Shop], dict[str, Any]]:
    """Validate final shops against region bbox and schema invariants; build validation report."""
    cfg = region or get_region_config("paris")
    valid_shops: list[Shop] = []
    validation_errors: list[dict[str, Any]] = []
    seen_ids: set[str] = set()

    for shop in shops:
        errors: list[str] = []
        if not cfg.contains(shop.latitude, shop.longitude):
            errors.append(f"coordinates_outside_{cfg.id}_bbox")
        if shop.department not in cfg.allowed_subregions:
            errors.append(f"invalid_department:{shop.department}")
        if not shop.categories:
            errors.append("empty_categories")
        if not shop.dataSources:
            errors.append("empty_dataSources")
        if shop.id in seen_ids:
            errors.append("duplicate_id")
        seen_ids.add(shop.id)

        if errors:
            validation_errors.append({"id": shop.id, "name": shop.name, "errors": errors})
            continue
        valid_shops.append(shop)

    by_dept = Counter(s.department for s in valid_shops)
    by_country = Counter(s.country for s in valid_shops if s.country)
    by_category = Counter(cat for s in valid_shops for cat in s.categories)
    by_shop_type = Counter(s.shopType for s in valid_shops)
    by_confidence = Counter(s.dataConfidence for s in valid_shops)
    by_source = Counter(ds.source for s in valid_shops for ds in s.dataSources)

    shops_with_website = sum(1 for s in valid_shops if s.website)
    shops_with_instagram = sum(1 for s in valid_shops if s.instagramUrl)
    shops_with_hours = sum(1 for s in valid_shops if s.openingHours)
    shops_with_phone = sum(1 for s in valid_shops if s.phone)
    shops_with_address = sum(1 for s in valid_shops if s.address)
    shops_with_images = sum(1 for s in valid_shops if s.images)
    shops_with_multi_images = sum(1 for s in valid_shops if len(s.images) >= 2)
    total_images = sum(len(s.images) for s in valid_shops)

    total = len(valid_shops) or 1
    images_by_source = Counter(img.source for s in valid_shops for img in s.images)
    shops_with_image_by_source = Counter(
        src for s in valid_shops for src in {img.source for img in s.images}
    )

    conflict_examples = [
        {
            "id": s.id,
            "name": s.name,
            "department": s.department,
            "conflicts": s.conflicts,
        }
        for s in valid_shops
        if s.conflicts
    ]

    report = {
        "summary": {
            "regionId": cfg.id,
            "regionName": cfg.name,
            "totalFinalShops": len(valid_shops),
            "validationErrorsCount": len(validation_errors),
            "departmentsCovered": sorted(by_dept.keys()),
            "missingDepartments": [d for d in cfg.allowed_subregions if d not in by_dept],
        },
        "sources": source_stats,
        "normalizationDropped": normalization_dropped,
        "deduplication": dedup_stats,
        "overrides": override_stats,
        "distributions": {
            "byDepartment": {d: by_dept.get(d, 0) for d in cfg.allowed_subregions},
            "byCountry": dict(sorted(by_country.items())),
            "byCategory": dict(sorted(by_category.items())),
            "byShopType": dict(sorted(by_shop_type.items())),
            "byConfidence": dict(sorted(by_confidence.items())),
            "dataSourceRefsCount": dict(sorted(by_source.items())),
        },
        "completeness": {
            "withAddress": shops_with_address,
            "withOpeningHours": shops_with_hours,
            "withPhone": shops_with_phone,
            "withWebsite": shops_with_website,
            "withWebsitePct": round(shops_with_website / total * 100, 1),
            "withInstagramUrl": shops_with_instagram,
            "withInstagramUrlPct": round(shops_with_instagram / total * 100, 1),
            "withImages": shops_with_images,
            "withImagesPct": round(shops_with_images / total * 100, 1),
            "withMultiImages": shops_with_multi_images,
            "totalImages": total_images,
            "imagesBySource": dict(sorted(images_by_source.items())),
            "shopsWithImageBySource": dict(sorted(shops_with_image_by_source.items())),
        },
        "enrichment": {
            "totalShops": len(valid_shops),
            "withWebsite": shops_with_website,
            "withWebsitePct": round(shops_with_website / total * 100, 1),
            "withInstagramUrl": shops_with_instagram,
            "withInstagramUrlPct": round(shops_with_instagram / total * 100, 1),
            "withImages": shops_with_images,
            "withImagesPct": round(shops_with_images / total * 100, 1),
            "withMultiImages": shops_with_multi_images,
            "totalImages": total_images,
            "imagesBySource": dict(sorted(images_by_source.items())),
            "shopsWithImageBySource": dict(sorted(shops_with_image_by_source.items())),
            "runStats": enrichment_stats or {},
        },
        "conflictsSummary": {
            "shopsWithConflicts": len(conflict_examples),
            "conflictFieldCounts": dedup_stats.get("conflictFieldCounts", {}),
            "sampleConflicts": conflict_examples[:30],
        },
        "validationErrors": validation_errors,
    }
    return valid_shops, report
