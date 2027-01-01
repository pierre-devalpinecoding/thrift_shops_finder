"""CLI entrypoint for building TROUVÉ multi-region second-hand shops catalogues."""

from __future__ import annotations

import argparse
import json
import sys
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from data_pipeline.fetchers.ademe import fetch_ademe
from data_pipeline.fetchers.common import utc_now_iso
from data_pipeline.fetchers.enrich import enrich_shops
from data_pipeline.fetchers.osm import fetch_osm
from data_pipeline.fetchers.paris_open_data import fetch_paris_open_data
from data_pipeline.fetchers.refer import fetch_refer
from data_pipeline.models import CatalogueSourceMeta, RawShopRecord, ShopCatalogue
from data_pipeline.regions import (
    DEFAULT_REGION_ID,
    REGION_ALIASES,
    REGION_ORDER,
    REGIONS,
    RegionConfig,
    get_region_config,
)
from data_pipeline.transform.deduplicate import deduplicate_and_merge
from data_pipeline.transform.normalize import normalize_record, sort_shop_images
from data_pipeline.transform.overrides import (
    apply_post_dedup_overrides,
    filter_excluded_raw_records,
    load_overrides_config,
)
from data_pipeline.transform.validate import validate_and_summarize

DEFAULT_REPO_ROOT = Path(__file__).resolve().parent.parent


class DropGuardError(RuntimeError):
    """Raised when a new build drops >25% of shops compared to an existing catalogue."""


def check_drop_guard(output_json_path: Path, new_count: int, region_id: str) -> None:
    """Abort before overwriting an existing catalogue if shop count dropped by >25%."""
    if not output_json_path.exists():
        return
    try:
        previous_payload = json.loads(output_json_path.read_text(encoding="utf-8"))
    except Exception:
        return
    previous = int(previous_payload.get("totalShops") or 0)
    if previous >= 20 and new_count < previous * 0.75:
        pct_drop = round((1.0 - new_count / previous) * 100, 1)
        raise DropGuardError(
            f"[drop-guard] Aborting overwrite of {output_json_path.name} for region '{region_id}': "
            f"new count {new_count} is {pct_drop}% below previous {previous} (minimum allowed: 75%)."
        )


def _fetch_single_source(
    source_key: str,
    region: RegionConfig,
    cache_dir: Path,
    refresh: bool,
) -> tuple[str, str, str, str, list[RawShopRecord], str, int]:
    if source_key == "osm_idf":
        recs, ts, raw_count = fetch_osm(cache_dir, refresh=refresh, region_id=region.id, bbox=None)
        return (
            "osm",
            "OpenStreetMap",
            "ODbL 1.0",
            "© OpenStreetMap contributors",
            recs,
            ts,
            raw_count,
        )
    if source_key == "osm_bbox":
        recs, ts, raw_count = fetch_osm(
            cache_dir,
            refresh=refresh,
            region_id=region.id,
            bbox=region.bbox,
        )
        return (
            "osm",
            "OpenStreetMap",
            "ODbL 1.0",
            "© OpenStreetMap contributors",
            recs,
            ts,
            raw_count,
        )
    if source_key == "paris_open_data":
        recs, ts, raw_count = fetch_paris_open_data(cache_dir, refresh=refresh)
        return (
            "paris_open_data",
            "Ville de Paris Open Data",
            "Licence Ouverte v2.0",
            "Ville de Paris — DAE",
            recs,
            ts,
            raw_count,
        )
    if source_key == "refer":
        recs, ts, raw_count = fetch_refer(cache_dir, refresh=refresh)
        return (
            "refer",
            "REFER",
            "ODbL 1.0",
            "REFER — Réseau francilien du réemploi",
            recs,
            ts,
            raw_count,
        )
    if source_key == "ademe_idf":
        recs, ts, raw_count = fetch_ademe(cache_dir, refresh=refresh, region_id=region.id, bbox=None)
        return (
            "ademe",
            "ADEME Que faire de mes objets et déchets",
            "Licence Ouverte v2.0",
            "ADEME & contributeurs (paternité par fiche)",
            recs,
            ts,
            raw_count,
        )
    if source_key == "ademe_bbox":
        recs, ts, raw_count = fetch_ademe(
            cache_dir,
            refresh=refresh,
            region_id=region.id,
            bbox=region.bbox,
        )
        return (
            "ademe",
            "ADEME Que faire de mes objets et déchets",
            "Licence Ouverte v2.0",
            "ADEME & contributeurs (paternité par fiche)",
            recs,
            ts,
            raw_count,
        )
    raise ValueError(f"Unsupported source '{source_key}' configured for region '{region.id}'")


def _fetch_region_sources(
    region: RegionConfig,
    cache_dir: Path,
    refresh: bool,
) -> list[tuple[str, str, str, str, list[RawShopRecord], str, int]]:
    return [
        _fetch_single_source(source_key, region, cache_dir, refresh=refresh)
        for source_key in region.sources
    ]


def write_regions_manifest(
    repo_root: Path = DEFAULT_REPO_ROOT,
    generated_at: str | None = None,
) -> dict[str, Any]:
    """Emit public/data/regions.json from regions.yaml and existing public/data/shops-*.json files."""
    manifest_regions: list[dict[str, Any]] = []
    for reg_id in REGION_ORDER:
        region = REGIONS[reg_id]
        output_path = region.output_path(repo_root)
        shop_count: int | None = None
        if output_path.exists():
            try:
                payload = json.loads(output_path.read_text(encoding="utf-8"))
                total = payload.get("totalShops")
                if isinstance(total, int):
                    shop_count = total
            except Exception:
                shop_count = None
        manifest_regions.append(region.to_manifest_entry(shop_count=shop_count))

    manifest = {
        "schemaVersion": "1.0.0",
        "generatedAt": generated_at or utc_now_iso(),
        "defaultRegionId": DEFAULT_REGION_ID,
        "regions": manifest_regions,
    }
    manifest_path = repo_root / "public" / "data" / "regions.json"
    manifest_path.parent.mkdir(parents=True, exist_ok=True)
    manifest_path.write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    return manifest


def run_pipeline(
    repo_root: Path = DEFAULT_REPO_ROOT,
    region_id: str = DEFAULT_REGION_ID,
    refresh: bool = False,
    refresh_enrichment: bool = False,
    drop_guard: bool = False,
) -> tuple[ShopCatalogue, dict[str, Any]]:
    region = get_region_config(region_id)
    pipeline_dir = repo_root / "data_pipeline"
    cache_dir = pipeline_dir / "cache"
    overrides_path = region.overrides_path(repo_root)
    output_json_path = region.output_path(repo_root)
    report_path = region.report_path(repo_root)

    now_utc = datetime.now(timezone.utc)
    build_date = now_utc.strftime("%Y-%m-%d")
    catalogue_version = f"{now_utc.strftime('%Y.%m.%d')}-1"
    generated_at = utc_now_iso()

    # 1. Fetch from declaratively configured region sources
    raw_by_source = _fetch_region_sources(region, cache_dir, refresh=refresh)

    # 2. Load manual overrides & apply pre-dedup source exclusions
    overrides_cfg = load_overrides_config(overrides_path)
    exclude_ids = overrides_cfg["exclude_ids"]

    all_normalized: list[RawShopRecord] = []
    source_stats: dict[str, dict[str, Any]] = {}
    dropped_counts: dict[str, int] = defaultdict(int)
    catalogue_sources: list[CatalogueSourceMeta] = []

    for src_id, src_name, src_license, src_attr, recs, fetched_at, raw_count in raw_by_source:
        kept_recs, excluded_pre = filter_excluded_raw_records(recs, exclude_ids)
        norm_recs: list[RawShopRecord] = []
        dropped = 0
        for rec in kept_recs:
            normed = normalize_record(rec, region=region)
            if normed is None:
                dropped += 1
            else:
                norm_recs.append(normed)
        dropped_counts[src_id] = dropped
        all_normalized.extend(norm_recs)

        source_stats[src_id] = {
            "rawFetched": raw_count,
            "afterSourceFilter": len(recs),
            "excludedByOverrides": excluded_pre,
            "droppedOutOfRegionOrInvalid": dropped,
            "normalizedCount": len(norm_recs),
            "fetchedAt": fetched_at,
        }
        catalogue_sources.append(
            CatalogueSourceMeta(
                id=src_id,
                name=src_name,
                license=src_license,
                attribution=src_attr,
                recordCount=len(norm_recs),
                fetchedAt=fetched_at,
            )
        )

    # 3. Deduplicate & merge across sources
    merged_shops, dedup_stats = deduplicate_and_merge(
        all_normalized,
        build_date=build_date,
        region=region,
    )

    # 4. Apply post-dedup overrides & manual additions
    final_shops, override_stats = apply_post_dedup_overrides(
        merged_shops,
        overrides_cfg,
        build_date=build_date,
    )
    final_shops = [
        s.model_copy(update={"images": sort_shop_images(s.images)}) if s.images else s
        for s in final_shops
    ]

    # 4b. Collect intermediate image hints from raw_tags & enrich with public photos / Instagram
    image_hints_by_source: dict[tuple[str, str], dict[str, str]] = {}
    for rec in all_normalized:
        hints: dict[str, str] = {}
        for tag_key in ("image", "wikimedia_commons", "wikidata"):
            val = rec.raw_tags.get(tag_key)
            if isinstance(val, str) and val.strip():
                hints[tag_key] = val.strip()
        if hints:
            image_hints_by_source[(rec.source, rec.source_id)] = hints

    enriched_shops, enrichment_stats = enrich_shops(
        final_shops,
        cache_dir=cache_dir,
        image_hints_by_source=image_hints_by_source,
        refresh_enrichment=refresh_enrichment,
    )
    enriched_shops = [
        s.model_copy(update={"images": sort_shop_images(s.images)}) if s.images else s
        for s in enriched_shops
    ]

    # 5. Validate & generate audit report
    valid_shops, report = validate_and_summarize(
        enriched_shops,
        source_stats=source_stats,
        dedup_stats=dedup_stats,
        override_stats=override_stats,
        normalization_dropped=dict(dropped_counts),
        enrichment_stats=enrichment_stats,
        region=region,
    )

    if drop_guard:
        check_drop_guard(output_json_path, len(valid_shops), region.id)

    catalogue = ShopCatalogue(
        schemaVersion="1.0.0",
        catalogueVersion=catalogue_version,
        regionId=region.id,
        regionName=region.name,
        generatedAt=generated_at,
        totalShops=len(valid_shops),
        sources=catalogue_sources,
        shops=valid_shops,
    )

    # Serialize ShopCatalogue cleanly (omit optional `conflicts`/`country` when None)
    output_json_path.parent.mkdir(parents=True, exist_ok=True)
    payload = catalogue.model_dump(mode="json")
    for shop_dict in payload["shops"]:
        if shop_dict.get("conflicts") is None:
            shop_dict.pop("conflicts", None)
        if shop_dict.get("country") is None:
            shop_dict.pop("country", None)

    output_json_path.write_text(
        json.dumps(payload, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )

    if region.id == "paris":
        legacy_shops_path = repo_root / "public" / "data" / "shops.json"
        if legacy_shops_path.exists():
            legacy_shops_path.unlink()

    report_path.parent.mkdir(parents=True, exist_ok=True)
    report_path.write_text(
        json.dumps(report, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )

    return catalogue, report


def _print_summary(region: RegionConfig, catalogue: ShopCatalogue, report: dict[str, Any]) -> None:
    comp = report["completeness"]
    print(f"[{region.id}] Generated {region.output_relpath}: {catalogue.totalShops} shops")
    print(f"[{region.id}] Subregions: {report['distributions']['byDepartment']}")
    print(f"[{region.id}] Merged duplicates: {report['deduplication']['mergedDuplicatesCount']}")
    print(f"[{region.id}] Shops with conflicts: {report['conflictsSummary']['shopsWithConflicts']}")
    print(
        f"[{region.id}] Enrichment: website={comp['withWebsite']} ({comp['withWebsitePct']}%), "
        f"instagram={comp['withInstagramUrl']} ({comp['withInstagramUrlPct']}%), "
        f"images={comp['withImages']} ({comp['withImagesPct']}%), "
        f"bySource={comp['imagesBySource']}"
    )


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Build TROUVÉ second-hand shops catalogues by region."
    )
    parser.add_argument(
        "--region",
        choices=[*REGION_ORDER, *sorted(REGION_ALIASES.keys()), "all"],
        default=DEFAULT_REGION_ID,
        help="Target region to build (e.g. paris, lyon, geneva, all; 'idf' aliases 'paris'). Default: paris.",
    )
    parser.add_argument(
        "--refresh",
        action="store_true",
        help="Bypass local cache and fetch live data from region APIs.",
    )
    parser.add_argument(
        "--refresh-enrichment",
        action="store_true",
        help="Bypass enrichment cache and re-fetch public website & Wikimedia metadata.",
    )
    parser.add_argument(
        "--drop-guard",
        action="store_true",
        help="Abort overwriting an existing catalogue if totalShops drops by >25%% (when previous >= 20).",
    )
    args = parser.parse_args()

    target_regions = list(REGION_ORDER) if args.region == "all" else [args.region]
    try:
        for reg_id in target_regions:
            region = get_region_config(reg_id)
            catalogue, report = run_pipeline(
                region_id=region.id,
                refresh=args.refresh,
                refresh_enrichment=args.refresh_enrichment,
                drop_guard=args.drop_guard,
            )
            _print_summary(region, catalogue, report)
        manifest = write_regions_manifest(repo_root=DEFAULT_REPO_ROOT)
        built_count = sum(1 for r in manifest["regions"] if "shopCount" in r)
        print(f"[manifest] Emitted public/data/regions.json ({built_count}/{len(manifest['regions'])} regions populated)")
    except DropGuardError as exc:
        print(str(exc), file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
