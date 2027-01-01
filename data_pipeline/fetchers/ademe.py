"""ADEME Data Fair API ('Que faire de mes objets et déchets') fetcher."""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

import httpx

from data_pipeline.fetchers.common import (
    KNOWN_SECOND_HAND_CHAINS,
    is_excluded_brand_or_noise,
    load_or_fetch_json,
)
from data_pipeline.models import RawShopRecord
from data_pipeline.transform.categories import map_ademe_categories, map_ademe_shop_type

ADEME_BASE_URL = "https://data.ademe.fr/data-fair/api/v1/datasets/wvw1zecq4f4gyvonve5j0hr7/lines"

EXCLUDED_ACTEUR_TYPES = {"acteur_digital", "decheterie", "pav_prive"}

# Non-second-hand-shop big-box, postal, telecom, or mainstream retail chains
EXCLUDED_CHAIN_KEYWORDS = (
    "la poste",
    "laposte",
    "orange",
    "sfr",
    "bouygues",
    "free center",
    "decathlon",
    "décathlon",
    "leroy merlin",
    "castorama",
    "bricorama",
    "bricoman",
    "brico depot",
    "brico dépôt",
    "carrefour",
    "auchan",
    "leclerc",
    "intermarche",
    "intermarché",
    "monoprix",
    "franprix",
    "ikea",
    "fnac",
    "darty",
    "boulanger",
    "cultura",
    "intersport",
    "micromania",
    "apple store",
    "ldlc",
    "conforama",
    "but ",
    "maisons du monde",
    "nature & decouvertes",
    "nature et decouvertes",
    "sephora",
    "nocibe",
    "nocibé",
    "marionnaud",
    "chronopost",
    "mondial relay",
    "relais colis",
    "pickme",
    "save/psm",
    "save corner",
    "recyclivre",
    "pressing",
    "cordonnerie",
)


def _fetch_live_ademe(
    client: httpx.Client,
    bbox: tuple[float, float, float, float] | None = None,
) -> list[dict[str, Any]]:
    results: list[dict[str, Any]] = []
    if bbox is not None:
        south, west, north, east = bbox
        params: dict[str, Any] | None = {
            "size": 1000,
            "bbox": f"{west},{south},{east},{north}",
            "q": "acheter",
        }
    else:
        params = {
            "size": 1000,
            "nom_region_eq": "Île-de-France",
            "q": "acheter",
        }
    url: str | None = ADEME_BASE_URL
    seen_urls: set[str] = set()

    while url:
        if url in seen_urls:
            break
        seen_urls.add(url)
        resp = client.get(url, params=params)
        resp.raise_for_status()
        data = resp.json()
        page_rows = data.get("results") or []
        results.extend(page_rows)
        next_url = data.get("next")
        if next_url and page_rows:
            url = next_url
            params = None  # preserve query params encoded in cursor URL
        else:
            url = None

    return results


def _parse_services(raw_services: Any) -> list[dict[str, Any]]:
    if isinstance(raw_services, list):
        return [s for s in raw_services if isinstance(s, dict)]
    if isinstance(raw_services, str) and raw_services.strip():
        try:
            parsed = json.loads(raw_services)
            if isinstance(parsed, list):
                return [s for s in parsed if isinstance(s, dict)]
        except json.JSONDecodeError:
            return []
    return []


def _parse_siret_infos(raw_siret_infos: Any) -> dict[str, Any]:
    if isinstance(raw_siret_infos, dict):
        return raw_siret_infos
    if isinstance(raw_siret_infos, str) and raw_siret_infos.strip():
        try:
            parsed = json.loads(raw_siret_infos)
            if isinstance(parsed, dict):
                return parsed
        except json.JSONDecodeError:
            return {}
    return {}


def _is_excluded_chain(
    name: str,
    *,
    description: str | None = None,
    service_type: str | None = None,
) -> bool:
    return is_excluded_brand_or_noise(
        name,
        description=description,
        service_type=service_type,
        extra_chains=EXCLUDED_CHAIN_KEYWORDS,
    )


def _extract_lat_lng(row: dict[str, Any]) -> tuple[float, float] | None:
    lat = row.get("latitude")
    lng = row.get("longitude")
    if lat is not None and lng is not None:
        try:
            return float(lat), float(lng)
        except (TypeError, ValueError):
            pass

    geopoint = row.get("_geopoint")
    if isinstance(geopoint, str) and "," in geopoint:
        parts = geopoint.split(",", 1)
        try:
            return float(parts[0].strip()), float(parts[1].strip())
        except ValueError:
            return None
    return None


def _clean_str(val: Any) -> str | None:
    if val is None:
        return None
    s = str(val).strip()
    return s if s and s.lower() not in {"null", "none", "nc"} else None


def fetch_ademe(
    cache_dir: Path,
    refresh: bool = False,
    *,
    region_id: str = "paris",
    bbox: tuple[float, float, float, float] | None = None,
) -> tuple[list[RawShopRecord], str, int]:
    """Fetch and filter ADEME retail actors (IDF or bbox region)."""
    cache_path = cache_dir / (
        "ademe.json" if bbox is None and region_id in {"idf", "paris"} else f"ademe_{region_id}.json"
    )
    rows, fetched_at = load_or_fetch_json(
        cache_path,
        lambda client: _fetch_live_ademe(client, bbox=bbox),
        refresh=refresh,
        timeout=90.0,
    )
    if not isinstance(rows, list):
        rows = []

    records: list[RawShopRecord] = []
    for row in rows:
        if not isinstance(row, dict):
            continue

        # 1. Exclude non-shop actor types
        type_dacteur = str(row.get("type_dacteur") or "").strip().lower()
        if type_dacteur in EXCLUDED_ACTEUR_TYPES:
            continue

        # 2. Exclude closed SIRET establishments
        etat = str(row.get("_siret_infos.etatAdministratifEtablissement") or "").strip().upper()
        if not etat:
            siret_infos = _parse_siret_infos(row.get("_siret_infos"))
            etat = str(siret_infos.get("etatAdministratifEtablissement") or "").strip().upper()
        if etat == "F":
            continue

        # 3. Require propositions_de_services with action == "acheter"
        services = _parse_services(row.get("propositions_de_services"))
        acheter_services = [s for s in services if str(s.get("action") or "").strip().lower() == "acheter"]
        if not acheter_services:
            continue

        # 4. Name, paternite & chain exclusion
        name = _clean_str(row.get("nom_commercial") or row.get("nom"))
        if not name:
            continue
        paternite = _clean_str(row.get("paternite"))
        if paternite and any(x in paternite.lower() for x in ("la poste", "acteurs digitaux", "recyclivre")):
            continue
        if name.lower() == "save" or name.lower().startswith(("save ", "save/")):
            continue
        description = _clean_str(row.get("description") or row.get("consignes_dacces"))
        service_type = _clean_str(row.get("type_de_services"))
        if _is_excluded_chain(name, description=description, service_type=service_type):
            continue

        coords = _extract_lat_lng(row)
        if not coords:
            continue
        lat, lng = coords

        source_id = str(row.get("identifiant") or row.get("identifiant_unique") or row.get("_id") or name)
        siret_raw = row.get("siret")
        siret = None
        if siret_raw:
            s_digits = "".join(ch for ch in str(siret_raw) if ch.isdigit())
            if len(s_digits) == 14:
                siret = s_digits

        # Extract contributor cross-reference IDs if present
        contrib_ids: list[str] = []
        raw_contrib = row.get("identifiants_des_contributeurs")
        parsed_contrib: Any = raw_contrib
        if isinstance(raw_contrib, str) and raw_contrib.strip():
            try:
                parsed_contrib = json.loads(raw_contrib)
            except json.JSONDecodeError:
                parsed_contrib = [x.strip() for x in re.split(r"[,;|]", raw_contrib) if x.strip()]
        if isinstance(parsed_contrib, list):
            for item in parsed_contrib:
                if isinstance(item, dict):
                    for k, v in item.items():
                        if v:
                            contrib_ids.append(f"{str(k).strip()}:{str(v).strip()}")
                            contrib_ids.append(str(v).strip())
                elif item:
                    contrib_ids.append(str(item).strip())
        elif isinstance(parsed_contrib, dict):
            for k, v in parsed_contrib.items():
                if v:
                    contrib_ids.append(f"{str(k).strip()}:{str(v).strip()}")
                    contrib_ids.append(str(v).strip())

        address = _clean_str(row.get("adresse"))
        postal_code = _clean_str(row.get("code_postal"))
        city = _clean_str(row.get("ville"))
        hours = _clean_str(row.get("horaires_description") or row.get("horaires_osm"))
        website = _clean_str(row.get("site_web") or row.get("url"))
        phone = _clean_str(row.get("telephone"))
        last_mod = _clean_str(row.get("date_de_derniere_modification"))
        last_verified = last_mod[:10] if last_mod and len(last_mod) >= 10 else None

        records.append(
            RawShopRecord(
                source="ademe",
                source_id=source_id,
                name=name,
                description=description,
                latitude=lat,
                longitude=lng,
                address=address,
                postal_code=postal_code,
                city=city,
                categories=map_ademe_categories(acheter_services, name, description or ""),
                shop_type=map_ademe_shop_type(row, name),
                opening_hours=hours,
                phone=phone,
                website=website,
                paternite=paternite,
                fetched_at=fetched_at,
                last_verified=last_verified,
                siret=siret,
                contributor_ids=contrib_ids,
                raw_tags={
                    "type_dacteur": type_dacteur,
                    "type_de_services": row.get("type_de_services"),
                    "sous_categories": [sc for srv in acheter_services for sc in (srv.get("sous_categories") or [])],
                    "paternite": paternite,
                    "identifiant_externe": row.get("identifiant_externe"),
                },
            )
        )

    return records, fetched_at, len(rows)
