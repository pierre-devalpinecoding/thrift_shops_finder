"""CLI entrypoint for building TROUVÉ multi-region second-hand shops catalogues."""

from __future__ import annotations

import argparse
import json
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
from data_pipeline.regions import REGION_ORDER, RegionConfig, get_region_config
from data_pipeline.transform.deduplicate import deduplicate_and_merge
from data_pipeline.transform.normalize import normalize_record, sort_shop_images
from data_pipeline.transform.overrides import (
    apply_post_dedup_overrides,
    filter_excluded_raw_records,
    load_overrides_config,
)
from data_pipeline.transform.validate import validate_and_summarize

DEFAULT_REPO_ROOT = Path(__file__).resolve().parent.parent


def _fetch_region_sources(
    region: RegionConfig,
    cache_dir: Path,
    refresh: bool,
) -> list[tuple[str, str, str, str, list[RawShopRecord], str, int]]:
    if region.id == "idf":
        osm_recs, osm_ts, osm_raw = fetch_osm(cache_dir, refresh=refresh)
        paris_recs, paris_ts, paris_raw = fetch_paris_open_data(cache_dir, refresh=refresh)
        refer_recs, refer_ts, refer_raw = fetch_refer(cache_dir, refresh=refresh)
        ademe_recs, ademe_ts, ademe_raw = fetch_ademe(cache_dir, refresh=refresh)
        return [
            (
                "osm",
                "OpenStreetMap",
                "ODbL 1.0",
                "© OpenStreetMap contributors",
                osm_recs,
                osm_ts,
                osm_raw,
            ),
            (
                "paris_open_data",
                "Ville de Paris Open Data",
                "Licence Ouverte v2.0",
                "Ville de Paris — DAE",
                paris_recs,
                paris_ts,
                paris_raw,
            ),
            (
                "refer",
                "REFER",
                "ODbL 1.0",
                "REFER — Réseau francilien du réemploi",
                refer_recs,
                refer_ts,
                refer_raw,
            ),
            (
                "ademe",
                "ADEME Que faire de mes objets et déchets",
                "Licence Ouverte v2.0",
                "ADEME & contributeurs (paternité par fiche)",
                ademe_recs,
                ademe_ts,
                ademe_raw,
            ),
        ]

    if region.id == "geneva":
        osm_recs, osm_ts, osm_raw = fetch_osm(
            cache_dir,
            refresh=refresh,
            region_id="geneva",
            bbox=region.bbox,
        )
        ademe_recs, ademe_ts, ademe_raw = fetch_ademe(
            cache_dir,
            refresh=refresh,
            region_id="geneva",
            bbox=region.bbox,
        )
        return [
            (
                "osm",
                "OpenStreetMap",
                "ODbL 1.0",
                "© OpenStreetMap contributors",
                osm_recs,
                osm_ts,
                osm_raw,
            ),
            (
                "ademe",
                "ADEME Que faire de mes objets et déchets",
                "Licence Ouverte v2.0",
                "ADEME & contributeurs (paternité par fiche)",
                ademe_recs,
                ademe_ts,
                ademe_raw,
            ),
        ]

    if region.id == "lausanne":
        osm_recs, osm_ts, osm_raw = fetch_osm(
            cache_dir,
            refresh=refresh,
            region_id="lausanne",
            bbox=region.bbox,
        )
        return [
            (
                "osm",
                "OpenStreetMap",
                "ODbL 1.0",
                "© OpenStreetMap contributors",
                osm_recs,
                osm_ts,
                osm_raw,
            ),
        ]

    raise ValueError(f"Unsupported region: {region.id}")


def run_pipeline(
    repo_root: Path = DEFAULT_REPO_ROOT,
    region_id: str = "idf",
    refresh: bool = False,
    refresh_enrichment: bool = False,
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

    # 1. Fetch from region sources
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
        choices=[*REGION_ORDER, "all"],
        default="idf",
        help="Target region to build (idf, geneva, lausanne, or all). Default: idf.",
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
    args = parser.parse_args()

    target_regions = list(REGION_ORDER) if args.region == "all" else [args.region]
    for reg_id in target_regions:
        region = get_region_config(reg_id)
        catalogue, report = run_pipeline(
            region_id=reg_id,
            refresh=args.refresh,
            refresh_enrichment=args.refresh_enrichment,
        )
        _print_summary(region, catalogue, report)


if __name__ == "__main__":
    main()
