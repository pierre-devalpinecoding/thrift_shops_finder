"""Multi-stage deterministic deduplication, merging, and conflict preservation."""

from __future__ import annotations

import hashlib
import math
import re
from collections import defaultdict
from difflib import SequenceMatcher
from typing import Any

from data_pipeline.models import (
    CountryCode,
    DataConfidence,
    DataSourceRef,
    ProductCategory,
    RawShopRecord,
    Shop,
    ShopDepartment,
    ShopImage,
    ShopType,
)
from data_pipeline.regions import RegionConfig, get_region_config
from data_pipeline.transform.normalize import build_google_maps_url, ensure_categories, strip_accents

SOURCE_PRIORITY: dict[str, int] = {
    "manual_override": 0,
    "paris_open_data": 1,
    "refer": 2,
    "osm": 3,
    "ademe": 4,
}

# Coordinates: OSM nodes are typically placed directly on building/entrance
COORD_PRIORITY: dict[str, int] = {
    "manual_override": 0,
    "osm": 1,
    "paris_open_data": 2,
    "refer": 3,
    "ademe": 4,
}

NAME_STOPWORDS = {
    "le",
    "la",
    "les",
    "l",
    "de",
    "du",
    "des",
    "d",
    "et",
    "a",
    "au",
    "aux",
    "en",
    "sur",
    "pour",
    "chez",
    "paris",
    "lyon",
    "marseille",
    "bordeaux",
    "toulouse",
    "lille",
    "nantes",
    "strasbourg",
    "montpellier",
    "nice",
    "rennes",
    "grenoble",
    "rouen",
    "geneve",
    "lausanne",
}

ADDR_ABBREV = {
    "r": "rue",
    "av": "avenue",
    "ave": "avenue",
    "bd": "boulevard",
    "blvd": "boulevard",
    "boul": "boulevard",
    "pl": "place",
    "imp": "impasse",
    "all": "allee",
    "sq": "square",
    "st": "saint",
    "ste": "sainte",
    "fg": "faubourg",
    "fbg": "faubourg",
    "rte": "route",
    "chem": "chemin",
    "pas": "passage",
}

STREET_NUM_RE = re.compile(r"^\s*(\d+)\b")
NON_ALNUM_RE = re.compile(r"[^a-z0-9\s]")
WHITESPACE_RE = re.compile(r"\s+")


def haversine_meters(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6_371_000.0
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlambda = math.radians(lng2 - lng1)
    a = math.sin(dphi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(dlambda / 2) ** 2
    return 2 * r * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def normalize_name_key(name: str) -> str:
    norm = strip_accents(name)
    norm = NON_ALNUM_RE.sub(" ", norm)
    norm = WHITESPACE_RE.sub(" ", norm).strip()
    return norm


def name_tokens(name: str) -> set[str]:
    norm = normalize_name_key(name)
    tokens = [t for t in norm.split() if t not in NAME_STOPWORDS and len(t) >= 2]
    if not tokens:
        tokens = [t for t in norm.split() if len(t) >= 1]
    return set(tokens)


def token_name_similarity(name_a: str, name_b: str) -> float:
    norm_a = normalize_name_key(name_a)
    norm_b = normalize_name_key(name_b)
    if norm_a == norm_b:
        return 1.0
    compact_a = norm_a.replace(" ", "")
    compact_b = norm_b.replace(" ", "")
    if compact_a and compact_a == compact_b:
        return 1.0

    toks_a = name_tokens(name_a)
    toks_b = name_tokens(name_b)
    if toks_a and toks_b:
        inter = len(toks_a & toks_b)
        dice = (2.0 * inter) / (len(toks_a) + len(toks_b))
        seq = SequenceMatcher(None, compact_a, compact_b).ratio()
        if seq >= 0.88:
            return max(dice, seq)
        return dice
    return SequenceMatcher(None, norm_a, norm_b).ratio()


def normalize_address_key(address: str | None) -> str:
    if not address:
        return ""
    norm = strip_accents(address)
    norm = NON_ALNUM_RE.sub(" ", norm)
    tokens = [ADDR_ABBREV.get(tok, tok) for tok in norm.split()]
    return " ".join(tokens).strip()


def extract_street_number(address: str | None) -> str | None:
    if not address:
        return None
    m = STREET_NUM_RE.match(address)
    return m.group(1) if m else None


class _UnionFind:
    def __init__(self, n: int) -> None:
        self.parent = list(range(n))
        self.rank = [0] * n

    def find(self, x: int) -> int:
        while self.parent[x] != x:
            self.parent[x] = self.parent[self.parent[x]]
            x = self.parent[x]
        return x

    def union(self, a: int, b: int) -> bool:
        ra, rb = self.find(a), self.find(b)
        if ra == rb:
            return False
        if self.rank[ra] < self.rank[rb]:
            ra, rb = rb, ra
        self.parent[rb] = ra
        if self.rank[ra] == self.rank[rb]:
            self.rank[ra] += 1
        return True


def _make_stable_id(
    id_prefix: str,
    dept: str,
    name: str,
    lat: float,
    lng: float,
    used_ids: set[str],
) -> str:
    norm = normalize_name_key(name)
    slug = re.sub(r"\s+", "-", norm).strip("-")[:28].strip("-") or "shop"
    digest_input = f"{dept}|{norm}|{lat:.3f}|{lng:.3f}"
    short_hash = hashlib.sha256(digest_input.encode("utf-8")).hexdigest()[:6]
    candidate = f"{id_prefix}-{dept}-{slug}-{short_hash}"
    if candidate not in used_ids:
        used_ids.add(candidate)
        return candidate
    idx = 2
    while f"{candidate}-{idx}" in used_ids:
        idx += 1
    final_id = f"{candidate}-{idx}"
    used_ids.add(final_id)
    return final_id


def _priority_sort_key(rec: RawShopRecord, priority_map: dict[str, int] = SOURCE_PRIORITY) -> tuple[int, int]:
    return (priority_map.get(rec.source, 99), -len(rec.description or ""))


SOCIAL_WEBSITE_HOSTS = ("facebook.com", "fb.com", "instagram.com", "linkedin.com", "youtube.com")


def _is_social_website(url: str | None) -> bool:
    if not url:
        return False
    low = url.lower()
    return any(f"//{h}" in low or f".{h}/" in low or low.endswith(f".{h}") for h in SOCIAL_WEBSITE_HOSTS)


def _pick_website(records: list[RawShopRecord]) -> str | None:
    candidates = [r for r in records if r.website]
    if not candidates:
        return None
    # Prefer non-social official websites, https://, and higher priority source
    candidates.sort(
        key=lambda r: (
            1 if _is_social_website(r.website) else 0,
            0 if (r.website or "").startswith("https://") else 1,
            SOURCE_PRIORITY.get(r.source, 99),
        )
    )
    return candidates[0].website


def _pick_instagram(records: list[RawShopRecord]) -> str | None:
    candidates = [r for r in records if r.instagram_url]
    if not candidates:
        return None
    candidates.sort(key=lambda r: SOURCE_PRIORITY.get(r.source, 99))
    return candidates[0].instagram_url


def _pick_shop_type(records: list[RawShopRecord]) -> ShopType:
    ordered = sorted(records, key=lambda r: SOURCE_PRIORITY.get(r.source, 99))
    specific = [r.shop_type for r in ordered if r.shop_type != "general_second_hand"]
    return specific[0] if specific else ordered[0].shop_type


def _detect_conflicts(
    records: list[RawShopRecord],
    selected_phone: str | None,
    selected_website: str | None,
    selected_ig: str | None,
    selected_hours: str | None,
    selected_shop_type: ShopType,
) -> list[dict[str, Any]]:
    conflicts: list[dict[str, Any]] = []
    if len(records) < 2:
        return conflicts

    # 1. Phone conflicts
    phones: list[tuple[str, str]] = []
    for r in records:
        if r.phone:
            phones.append((r.source, r.phone))
    if len({re.sub(r"\D", "", p) for _, p in phones}) > 1:
        conflicts.append(
            {
                "field": "phone",
                "selected": selected_phone,
                "values": [{"source": s, "value": v} for s, v in phones],
            }
        )

    # 2. Website conflicts (compare normalized host+path without scheme/trailing slash)
    def _norm_url_cmp(u: str) -> str:
        return re.sub(r"^https?://(www\.)?", "", u.lower()).rstrip("/")

    websites = [(r.source, r.website) for r in records if r.website]
    if len({_norm_url_cmp(w) for _, w in websites}) > 1:
        conflicts.append(
            {
                "field": "website",
                "selected": selected_website,
                "values": [{"source": s, "value": v} for s, v in websites],
            }
        )

    # 3. Instagram conflicts
    igs = [(r.source, r.instagram_url) for r in records if r.instagram_url]
    if len({u.lower().rstrip("/") for _, u in igs}) > 1:
        conflicts.append(
            {
                "field": "instagramUrl",
                "selected": selected_ig,
                "values": [{"source": s, "value": v} for s, v in igs],
            }
        )

    # 4. Opening hours conflicts
    hours = [(r.source, r.opening_hours) for r in records if r.opening_hours]
    if len({strip_accents(h).replace(" ", "") for _, h in hours}) > 1:
        conflicts.append(
            {
                "field": "openingHours",
                "selected": selected_hours,
                "values": [{"source": s, "value": v} for s, v in hours],
            }
        )

    # 5. ShopType conflicts (only when two sources assign distinct non-generic types)
    types = [(r.source, r.shop_type) for r in records if r.shop_type != "general_second_hand"]
    if len({t for _, t in types}) > 1:
        conflicts.append(
            {
                "field": "shopType",
                "selected": selected_shop_type,
                "values": [{"source": s, "value": v} for s, v in types],
            }
        )

    # 6. Coordinate delta > 30m
    max_delta = 0.0
    for i in range(len(records)):
        for j in range(i + 1, len(records)):
            ri, rj = records[i], records[j]
            assert ri.latitude is not None and ri.longitude is not None
            assert rj.latitude is not None and rj.longitude is not None
            d = haversine_meters(ri.latitude, ri.longitude, rj.latitude, rj.longitude)
            if d > max_delta:
                max_delta = d
    if max_delta > 30.0:
        conflicts.append(
            {
                "field": "coordinates",
                "maxDeltaMeters": round(max_delta, 1),
                "values": [
                    {"source": r.source, "latitude": r.latitude, "longitude": r.longitude}
                    for r in records
                ],
            }
        )

    return conflicts


def _compute_confidence(
    records: list[RawShopRecord],
    address: str | None,
    opening_hours: str | None,
) -> DataConfidence:
    distinct_sources = {r.source for r in records}
    if len(distinct_sources) >= 2:
        return "high"
    if records[0].source in {"manual_override", "paris_open_data", "refer", "osm"} and address and opening_hours:
        return "high"
    if address:
        return "medium"
    return "low"


def deduplicate_and_merge(
    records: list[RawShopRecord],
    build_date: str,
    region: RegionConfig | None = None,
) -> tuple[list[Shop], dict[str, Any]]:
    """Run 4-stage deduplication over normalized RawShopRecords and merge clusters into Shops.

    Returns (shops, dedup_stats).
    """
    cfg = region or get_region_config("paris")
    n = len(records)
    uf = _UnionFind(n)
    stage_matches = {"siret": 0, "contributor_id": 0, "name_address": 0, "geo_proximity": 0}
    skipped_distant_siret: list[dict[str, Any]] = []

    # Stage (a): Identical 14-digit SIRET (within 500m sanity radius)
    siret_groups: dict[str, list[int]] = defaultdict(list)
    for idx, rec in enumerate(records):
        if rec.siret:
            siret_groups[rec.siret].append(idx)
    for siret, idxs in siret_groups.items():
        if len(idxs) < 2:
            continue
        base = idxs[0]
        rb = records[base]
        for other in idxs[1:]:
            ro = records[other]
            assert rb.latitude is not None and rb.longitude is not None
            assert ro.latitude is not None and ro.longitude is not None
            dist = haversine_meters(rb.latitude, rb.longitude, ro.latitude, ro.longitude)
            if dist <= 500.0:
                if uf.union(base, other):
                    stage_matches["siret"] += 1
            else:
                skipped_distant_siret.append(
                    {"siret": siret, "a": f"{rb.source}:{rb.source_id}", "b": f"{ro.source}:{ro.source_id}", "distanceMeters": round(dist, 1)}
                )

    # Stage (b): Contributor cross-reference IDs
    source_key_to_idx: dict[str, int] = {}
    for idx, rec in enumerate(records):
        source_key_to_idx[f"{rec.source}:{rec.source_id}"] = idx
        source_key_to_idx[rec.source_id] = source_key_to_idx.get(rec.source_id, idx)

    for idx, rec in enumerate(records):
        for cid in rec.contributor_ids:
            # Check exact source:id or contributor mapped tokens like "Ville de Paris:<id>" / "Le REFER:<id>"
            candidates: list[int] = []
            if cid in source_key_to_idx:
                candidates.append(source_key_to_idx[cid])
            if ":" in cid:
                _, raw_id = cid.split(":", 1)
                if raw_id in source_key_to_idx:
                    candidates.append(source_key_to_idx[raw_id])
            for target_idx in candidates:
                if target_idx == idx:
                    continue
                rt = records[target_idx]
                assert rec.latitude is not None and rec.longitude is not None
                assert rt.latitude is not None and rt.longitude is not None
                if haversine_meters(rec.latitude, rec.longitude, rt.latitude, rt.longitude) <= 500.0:
                    if uf.union(idx, target_idx):
                        stage_matches["contributor_id"] += 1

    # Stage (c): Normalized name + normalized address / postalCode
    name_addr_groups: dict[tuple[str, str], list[int]] = defaultdict(list)
    for idx, rec in enumerate(records):
        n_key = normalize_name_key(rec.name)
        a_key = normalize_address_key(rec.address)
        if n_key and a_key:
            name_addr_groups[(n_key, a_key)].append(idx)
    for _, idxs in name_addr_groups.items():
        if len(idxs) < 2:
            continue
        for i in range(len(idxs)):
            for j in range(i + 1, len(idxs)):
                ri, rj = records[idxs[i]], records[idxs[j]]
                if ri.postal_code and rj.postal_code and ri.postal_code != rj.postal_code:
                    continue
                assert ri.latitude is not None and ri.longitude is not None
                assert rj.latitude is not None and rj.longitude is not None
                if haversine_meters(ri.latitude, ri.longitude, rj.latitude, rj.longitude) <= 500.0:
                    if uf.union(idxs[i], idxs[j]):
                        stage_matches["name_address"] += 1

    # Stage (d): Spatial grid bucketing (~0.001 deg ~ 111m lat / 73m lng in Paris)
    grid: dict[tuple[int, int], list[int]] = defaultdict(list)
    cell_size = 0.001
    for idx, rec in enumerate(records):
        assert rec.latitude is not None and rec.longitude is not None
        gx = int(math.floor(rec.latitude / cell_size))
        gy = int(math.floor(rec.longitude / cell_size))
        grid[(gx, gy)].append(idx)

    for (gx, gy), cell_idxs in grid.items():
        neighbors: list[int] = []
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                neighbors.extend(grid.get((gx + dx, gy + dy), ()))
        for idx_a in cell_idxs:
            ra = records[idx_a]
            assert ra.latitude is not None and ra.longitude is not None
            snum_a = extract_street_number(ra.address)
            for idx_b in neighbors:
                if idx_b <= idx_a:
                    continue
                if uf.find(idx_a) == uf.find(idx_b):
                    continue
                rb = records[idx_b]
                assert rb.latitude is not None and rb.longitude is not None
                dist = haversine_meters(ra.latitude, ra.longitude, rb.latitude, rb.longitude)
                if dist > 75.0:
                    continue

                sim = token_name_similarity(ra.name, rb.name)
                if sim >= 0.65:
                    if uf.union(idx_a, idx_b):
                        stage_matches["geo_proximity"] += 1
                    continue

                # Identical street number + proximity <= 50m (guard against merging distinct same-source stores)
                snum_b = extract_street_number(rb.address)
                if dist <= 50.0 and snum_a and snum_a == snum_b:
                    if ra.source != rb.source or sim >= 0.50:
                        if uf.union(idx_a, idx_b):
                            stage_matches["geo_proximity"] += 1

    # Collect clusters
    clusters: dict[int, list[RawShopRecord]] = defaultdict(list)
    for idx, rec in enumerate(records):
        clusters[uf.find(idx)].append(rec)

    used_ids: set[str] = set()
    shops: list[Shop] = []
    shops_with_conflicts = 0
    conflict_field_counts: dict[str, int] = defaultdict(int)

    # Sort clusters deterministically before assigning IDs
    sorted_clusters = sorted(
        clusters.values(),
        key=lambda grp: (grp[0].department or "ZZ", normalize_name_key(grp[0].name), grp[0].latitude or 0.0),
    )

    for group in sorted_clusters:
        ordered = sorted(group, key=lambda r: _priority_sort_key(r))
        coord_ordered = sorted(group, key=lambda r: _priority_sort_key(r, COORD_PRIORITY))

        primary = ordered[0]
        coord_primary = coord_ordered[0]
        assert coord_primary.latitude is not None and coord_primary.longitude is not None
        lat = round(coord_primary.latitude, 6)
        lng = round(coord_primary.longitude, 6)

        dept_source = primary if primary.postal_code else next((r for r in ordered if r.postal_code), primary)
        dept = dept_source.department
        assert dept in cfg.allowed_subregions
        country: CountryCode = dept_source.country or ("CH" if dept in {"GE", "VD"} else "FR")

        name = primary.name
        description = next((r.description for r in ordered if r.description), None)
        address = next((r.address for r in ordered if r.address), None)
        postal_code = next((r.postal_code for r in ordered if r.postal_code), None)
        city = next((r.city for r in ordered if r.city), None)
        opening_hours = next((r.opening_hours for r in ordered if r.opening_hours), None)
        phone = next((r.phone for r in ordered if r.phone), None)
        website = _pick_website(ordered)
        instagram_url = _pick_instagram(ordered)
        shop_type = _pick_shop_type(ordered)

        all_cats: list[ProductCategory] = []
        for r in ordered:
            all_cats.extend(r.categories)
        categories = ensure_categories(all_cats)

        # Images deduplicated by URL
        seen_img_urls: set[str] = set()
        images: list[ShopImage] = []
        for r in ordered:
            for img in r.images:
                if img.url not in seen_img_urls:
                    seen_img_urls.add(img.url)
                    images.append(img)

        # Data sources (deduplicated by source + sourceId)
        seen_sources: set[tuple[str, str]] = set()
        data_sources: list[DataSourceRef] = []
        for r in ordered:
            key = (r.source, r.source_id)
            if key in seen_sources:
                continue
            seen_sources.add(key)
            data_sources.append(
                DataSourceRef(
                    source=r.source,
                    sourceId=r.source_id,
                    paternite=r.paternite,
                    sourceUrl=r.source_url,
                    fetchedAt=r.fetched_at,
                )
            )

        verified_dates = [r.last_verified for r in ordered if r.last_verified]
        last_verified = max(verified_dates) if verified_dates else None

        conflicts = _detect_conflicts(ordered, phone, website, instagram_url, opening_hours, shop_type)
        if conflicts:
            shops_with_conflicts += 1
            for c in conflicts:
                conflict_field_counts[str(c["field"])] += 1

        confidence = _compute_confidence(ordered, address, opening_hours)
        shop_id = _make_stable_id(cfg.id_prefix, dept, name, lat, lng, used_ids)

        shops.append(
            Shop(
                id=shop_id,
                name=name,
                description=description,
                latitude=lat,
                longitude=lng,
                address=address,
                postalCode=postal_code,
                city=city,
                department=dept,  # type: ignore[arg-type]
                country=country,
                categories=categories,
                shopType=shop_type,
                openingHours=opening_hours,
                phone=phone,
                website=website,
                instagramUrl=instagram_url,
                googleMapsUrl=build_google_maps_url(lat, lng),
                images=images,
                dataSources=data_sources,
                lastVerified=last_verified,
                lastUpdated=build_date,
                dataConfidence=confidence,
                conflicts=conflicts or None,
            )
        )

    stats = {
        "inputNormalizedRecords": n,
        "outputDeduplicatedShops": len(shops),
        "mergedDuplicatesCount": n - len(shops),
        "stageMatches": stage_matches,
        "skippedDistantSiretCount": len(skipped_distant_siret),
        "skippedDistantSiretSample": skipped_distant_siret[:10],
        "shopsWithConflicts": shops_with_conflicts,
        "conflictFieldCounts": dict(conflict_field_counts),
    }
    return shops, stats
