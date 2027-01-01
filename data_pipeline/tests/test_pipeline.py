"""Comprehensive unit tests for fetchers/filtering, normalization, categorization, deduplication, and overrides."""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from data_pipeline.build import DropGuardError, check_drop_guard
from data_pipeline.fetchers.ademe import _is_excluded_chain, fetch_ademe
from data_pipeline.fetchers.common import is_excluded_brand_or_noise
from data_pipeline.fetchers.enrich import (
    ENRICHMENT_CACHE_VERSION,
    enrich_shops,
    extract_image_from_html,
    extract_images_from_html,
    extract_instagram_from_html,
    is_expiring_instagram_cdn_url,
    is_valid_public_image_url,
    normalize_commons_title,
    parse_wikidata_p18_filename,
    parse_wikimedia_imageinfo_response,
    sort_shop_images,
)
from data_pipeline.fetchers.osm import (
    OVERPASS_MIRROR_URL,
    OVERPASS_URL,
    _fetch_live_osm,
    fetch_osm,
)
from data_pipeline.fetchers.refer import _is_retail_element
from data_pipeline.models import RawShopRecord, Shop, ShopCatalogue, ShopImage
from data_pipeline.regions import REGION_ORDER, get_region_config
from data_pipeline.transform.categories import (
    infer_shop_type,
    map_ademe_categories,
    map_osm_categories,
    map_osm_shop_type,
    map_paris_categories,
    map_paris_shop_type,
    map_refer_categories,
    map_refer_shop_type,
)
from data_pipeline.transform.deduplicate import (
    deduplicate_and_merge,
    haversine_meters,
    token_name_similarity,
)
from data_pipeline.transform.normalize import (
    derive_department,
    derive_subregion_and_country,
    normalize_instagram_url,
    normalize_phone,
    normalize_record,
    normalize_website_url,
)
from data_pipeline.transform.overrides import (
    apply_post_dedup_overrides,
    filter_excluded_raw_records,
    load_overrides_config,
)
from data_pipeline.transform.validate import validate_and_summarize


def _make_raw(
    source: str = "osm",
    source_id: str = "node/1",
    name: str = "Friperie Test",
    lat: float = 48.8573,
    lng: float = 2.3551,
    address: str | None = "61 Rue de la Verrerie",
    postal_code: str | None = "75004",
    city: str | None = "Paris",
    department: str | None = None,
    categories: list[str] | None = None,
    shop_type: str = "friperie",
    opening_hours: str | None = "Mo-Sa 11:00-20:00",
    phone: str | None = "+33 1 42 78 00 00",
    website: str | None = "https://example.org",
    instagram_url: str | None = None,
    description: str | None = "Une belle boutique",
    paternite: str | None = None,
    siret: str | None = None,
    contributor_ids: list[str] | None = None,
) -> RawShopRecord:
    return RawShopRecord(
        source=source,  # type: ignore[arg-type]
        source_id=source_id,
        name=name,
        description=description,
        latitude=lat,
        longitude=lng,
        address=address,
        postal_code=postal_code,
        city=city,
        department=department,
        categories=categories or ["clothing"],  # type: ignore[arg-type]
        shop_type=shop_type,  # type: ignore[arg-type]
        opening_hours=opening_hours,
        phone=phone,
        website=website,
        instagram_url=instagram_url,
        paternite=paternite,
        fetched_at="2026-12-30T11:30:00Z",
        siret=siret,
        contributor_ids=contributor_ids or [],
    )


# --- 1. Category & ShopType Mapping ---


def test_paris_boolean_columns_mapping():
    attrs = {
        "vetements_linge_maison": 1.0,
        "ameublement": 1.0,
        "articles_maison": 0.0,
        "livres_cd_dvd": 1.0,
        "telephone_smarphone": 1.0,
        "jouets_jeux_puericulture": 0.0,
        "velos_pieces_detachees": 1.0,
        "divers": 1.0,
        "type_de_structure": "Ressourcerie",
    }
    cats = map_paris_categories(attrs)
    assert set(cats) == {"clothing", "furniture", "books_media", "electronics", "sports_outdoor"}
    assert "general" not in cats  # removed when specific categories exist
    assert map_paris_shop_type(attrs, "La Petite Rockette") == "ressourcerie"


def test_osm_refer_ademe_mapping():
    assert map_osm_categories({"shop": "antiques"}, "Brocante du Marais") == ["antiques_vintage"]
    assert map_osm_shop_type({"shop": "charity"}, "Boutique Solidaire") == "charity_shop"
    assert map_osm_categories({"shop": "second_hand"}, "Boutique X") == ["general"]

    assert set(map_refer_categories(["Friperie", "Textile", "Livres / Culture"], "", "Chez Moi")) == {
        "clothing",
        "books_media",
    }
    assert map_refer_shop_type(["Emmaüs", "Boutique solidaire"], "Emmaüs Défi") == "emmaus"

    ademe_cats = map_ademe_categories(
        [{"action": "acheter", "sous_categories": ["vetement", "meuble", "smartphone_tablette_et_console"]}],
        "Ressourcerie Exemple",
        "",
    )
    assert set(ademe_cats) == {"clothing", "furniture", "electronics"}


# --- 2. Source Filtering ---


def test_refer_retail_filtering():
    assert _is_retail_element(["Boutique solidaire", "Collecte", "Textile"], "Emmaüs Alternatives") is True
    assert _is_retail_element(["Friperie", "Chaussures"], "Guerrisol") is True
    assert _is_retail_element(["Collecte", "Repair Café"], "Repair Café 18e") is False
    assert _is_retail_element(["Sensibilisation", "Prêt d'objets & services"], "La Resserre") is False
    assert _is_retail_element(["Ressourcerie (généraliste)", "Collecte"], "Lieu de collecte de X") is False


def test_ademe_chain_filtering():
    assert _is_excluded_chain("LA POSTE DE PARIS LOUVRE") is True
    assert _is_excluded_chain("FNAC Ternes") is True
    assert _is_excluded_chain("Decathlon Madeleine") is True
    assert _is_excluded_chain("Emmaüs Alternatives") is False
    assert _is_excluded_chain("Guerrisol Clichy") is False
    assert _is_excluded_chain("Easy Cash Créteil") is False


def test_ademe_and_osm_cached_filtering(tmp_path: Path):
    # Write tiny synthetic cache files to test fetcher filtering without network
    ademe_cache = tmp_path / "ademe.json"
    ademe_cache.write_text(
        json.dumps(
            {
                "fetched_at": "2026-12-30T11:30:00Z",
                "data": [
                    {
                        "identifiant": "keep-1",
                        "nom": "Emmaüs Défi",
                        "type_dacteur": "ess",
                        "_siret_infos.etatAdministratifEtablissement": "A",
                        "propositions_de_services": '[{"action": "acheter", "sous_categories": ["vetement"]}]',
                        "latitude": 48.89,
                        "longitude": 2.37,
                        "code_postal": "75019",
                        "paternite": "ADEME | Le REFER",
                    },
                    {
                        "identifiant": "drop-closed",
                        "nom": "Boutique Fermée",
                        "type_dacteur": "commerce",
                        "_siret_infos.etatAdministratifEtablissement": "F",
                        "propositions_de_services": '[{"action": "acheter", "sous_categories": ["vetement"]}]',
                        "latitude": 48.85,
                        "longitude": 2.35,
                    },
                    {
                        "identifiant": "drop-digital",
                        "nom": "Vinted FR",
                        "type_dacteur": "acteur_digital",
                        "propositions_de_services": '[{"action": "acheter", "sous_categories": ["vetement"]}]',
                        "latitude": 48.85,
                        "longitude": 2.35,
                    },
                    {
                        "identifiant": "drop-repair-only",
                        "nom": "Atelier Vélo",
                        "type_dacteur": "artisan",
                        "propositions_de_services": '[{"action": "reparer", "sous_categories": ["velo"]}]',
                        "latitude": 48.85,
                        "longitude": 2.35,
                    },
                ],
            }
        ),
        encoding="utf-8",
    )
    recs, _, raw_n = fetch_ademe(tmp_path, refresh=False)
    assert raw_n == 4
    assert len(recs) == 1
    assert recs[0].source_id == "keep-1"
    assert recs[0].paternite == "ADEME | Le REFER"

    osm_cache = tmp_path / "osm.json"
    osm_cache.write_text(
        json.dumps(
            {
                "fetched_at": "2026-12-30T11:30:00Z",
                "data": {
                    "elements": [
                        {
                            "type": "node",
                            "id": 100,
                            "lat": 48.857,
                            "lon": 2.355,
                            "tags": {
                                "name": "Free'P'Star",
                                "shop": "clothes",
                                "second_hand": "only",
                                "contact:instagram": "@freepstarparis",
                            },
                        },
                        {
                            "type": "node",
                            "id": 101,
                            "lat": 48.857,
                            "lon": 2.356,
                            "tags": {
                                "name": "Borne Le Relais",
                                "amenity": "recycling",
                                "second_hand": "yes",
                            },
                        },
                        {
                            "type": "node",
                            "id": 102,
                            "lat": 48.857,
                            "lon": 2.357,
                            "tags": {
                                "name": "Garage Auto",
                                "shop": "car",
                                "second_hand": "yes",
                            },
                        },
                    ]
                },
            }
        ),
        encoding="utf-8",
    )
    osm_recs, _, osm_raw = fetch_osm(tmp_path, refresh=False)
    assert osm_raw == 3
    assert len(osm_recs) == 1
    assert osm_recs[0].source_id == "node/100"


# --- 3. Normalization & Department Validation ---


def test_url_and_instagram_normalization():
    assert normalize_instagram_url("@freepstarparis") == "https://www.instagram.com/freepstarparis/"
    assert normalize_instagram_url("https://instagram.com/kilo.shop/?hl=fr") == "https://www.instagram.com/kilo.shop/"
    assert normalize_website_url("www.emmaus-alternatives.org") == ("https://www.emmaus-alternatives.org", None)
    assert normalize_website_url("https://www.instagram.com/mafripe/") == (
        None,
        "https://www.instagram.com/mafripe/",
    )


def test_department_derivation_and_bbox_rejection():
    # Out of IDF bbox
    out_bbox = normalize_record(_make_raw(lat=45.76, lng=4.83, postal_code="69001", city="Lyon"))
    assert out_bbox is None

    # Inside IDF bbox rectangle, but explicit non-IDF postal code (60 = Oise)
    out_dept = normalize_record(_make_raw(lat=49.20, lng=2.58, postal_code="60300", city="Senlis"))
    assert out_dept is None

    # Missing postal code in Paris -> exact polygon lookup -> "75"
    paris_no_cp = normalize_record(_make_raw(lat=48.8573, lng=2.3551, postal_code=None, city=None))
    assert paris_no_cp is not None
    assert paris_no_cp.department == "75"

    # Missing postal code in Montreuil -> exact polygon lookup -> "93"
    montreuil_no_cp = normalize_record(_make_raw(lat=48.8638, lng=2.4485, postal_code=None, city=None))
    assert montreuil_no_cp is not None
    assert montreuil_no_cp.department == "93"

    # Missing postal code in outside Oise (Senlis, inside bbox rectangle) -> dropped by GeoJSON polygon check!
    senlis_no_cp = normalize_record(_make_raw(lat=49.206, lng=2.586, postal_code=None, city=None))
    assert senlis_no_cp is None


def test_normalize_record_extracts_instagram_and_formats_phone():
    rec = normalize_record(
        _make_raw(
            website="instagram.com/monshop",
            phone="0143792526",
            description="<p>Boutique <b>solidaire</b></p>",
        )
    )
    assert rec is not None
    assert rec.website is None
    assert rec.instagram_url == "https://www.instagram.com/monshop/"
    assert rec.phone == "+33 1 43 79 25 26"
    assert rec.description == "Boutique solidaire"


# --- 4. Deduplication & Conflict Preservation ---


def test_dedup_merges_by_siret_and_preserves_conflicts():
    r_paris = normalize_record(
        _make_raw(
            source="paris_open_data",
            source_id="101",
            name="Ressourcerie La Petite Rockette",
            lat=48.8590,
            lng=2.3820,
            address="125 Rue du Chemin Vert",
            postal_code="75011",
            categories=["clothing", "furniture"],
            shop_type="ressourcerie",
            phone="0143790001",
            website="https://lapetiterockette.org",
            opening_hours="Tu-Sa 11:00-19:00",
            description="Description officielle Paris",
            siret="12345678901234",
        )
    )
    r_ademe = normalize_record(
        _make_raw(
            source="ademe",
            source_id="ademe-1",
            name="La Petite Rockette",
            lat=48.8594,  # ~45m away (>30m threshold!)
            lng=2.3821,
            address="125 rue du chemin vert",
            postal_code="75011",
            categories=["books_media"],
            shop_type="recyclerie",
            phone="0143799999",
            website="https://www.lapetiterockette.org/boutique",
            opening_hours="Mar-Sam 11h-19h",
            description="Description ADEME",
            paternite="ADEME | Ville de Paris",
            siret="12345678901234",
        )
    )
    assert r_paris and r_ademe
    shops, stats = deduplicate_and_merge([r_ademe, r_paris], build_date="2026-12-30")
    assert len(shops) == 1
    shop = shops[0]
    assert stats["mergedDuplicatesCount"] == 1
    assert set(shop.categories) == {"clothing", "furniture", "books_media"}
    # Priority: paris_open_data > ademe
    assert shop.description == "Description officielle Paris"
    assert shop.openingHours == "Tu-Sa 11:00-19:00"
    assert shop.shopType == "ressourcerie"
    assert shop.dataConfidence == "high"
    assert {ds.source for ds in shop.dataSources} == {"paris_open_data", "ademe"}
    # Conflicts preserved, never silently discarded
    assert shop.conflicts is not None
    conflict_fields = {c["field"] for c in shop.conflicts}
    assert {"phone", "website", "openingHours", "shopType", "coordinates"}.issubset(conflict_fields)


def test_dedup_does_not_merge_distant_same_siret_branches():
    b1 = normalize_record(
        _make_raw(
            source="osm",
            source_id="node/1",
            name="Guerrisol Barbès",
            lat=48.8838,
            lng=2.3496,
            postal_code="75018",
            siret="44066204700032",
        )
    )
    b2 = normalize_record(
        _make_raw(
            source="osm",
            source_id="node/2",
            name="Guerrisol Alésia",
            lat=48.8280,
            lng=2.3260,
            postal_code="75014",
            siret="44066204700032",
        )
    )
    assert b1 and b2
    shops, stats = deduplicate_and_merge([b1, b2], build_date="2026-12-30")
    assert len(shops) == 2
    assert stats["skippedDistantSiretCount"] == 1


def test_dedup_contributor_id_and_proximity_rules():
    r_refer = normalize_record(
        _make_raw(
            source="refer",
            source_id="1BD",
            name="Fripes Tease",
            lat=48.9360,
            lng=2.3570,
            address="48 Rue Auguste Poullain",
            postal_code="93200",
            city="Saint-Denis",
        )
    )
    r_ademe = normalize_record(
        _make_raw(
            source="ademe",
            source_id="ademe-99",
            name="Association Fripes Tease Boutique",
            lat=48.9362,
            lng=2.3572,
            address="48 rue A. Poullain",
            postal_code="93200",
            city="Saint-Denis",
            contributor_ids=["Le REFER:1BD", "1BD"],
        )
    )
    assert r_refer and r_ademe
    shops, stats = deduplicate_and_merge([r_refer, r_ademe], build_date="2026-12-30")
    assert len(shops) == 1
    assert stats["stageMatches"]["contributor_id"] == 1


def test_dedup_does_not_merge_distinct_adjacent_shops():
    s1 = normalize_record(
        _make_raw(
            source="osm",
            source_id="node/10",
            name="Free'P'Star Verrerie",
            lat=48.85730,
            lng=2.35510,
            address="61 Rue de la Verrerie",
        )
    )
    s2 = normalize_record(
        _make_raw(
            source="osm",
            source_id="node/11",
            name="Antiquités Le Grenier",
            lat=48.85735,
            lng=2.35515,
            address="61 Rue de la Verrerie",
        )
    )
    assert s1 and s2
    assert token_name_similarity(s1.name, s2.name) < 0.65
    shops, _ = deduplicate_and_merge([s1, s2], build_date="2026-12-30")
    assert len(shops) == 2


# --- 5. Overrides & Validation ---


def test_overrides_and_exclusions(tmp_path: Path):
    yaml_path = tmp_path / "overrides.yaml"
    yaml_path.write_text(
        """
exclude_ids:
  - "ademe:noise-1"
overrides:
  - match:
      source: osm
      source_id: "node/1"
    set:
      instagramUrl: "@freepstar_official"
      images:
        - url: "images/shops/freepstar.jpg"
          source: "curated_local"
          imageType: "exterior"
          publishedAt: "2026-12-01"
manual_shops:
  - id: "manual-75-test-boutique"
    name: "Boutique Curatée"
    description: "Ajout manuel"
    latitude: 48.855
    longitude: 2.355
    address: "10 Rue de Rivoli"
    postalCode: "75004"
    city: "Paris"
    department: "75"
    categories: ["clothing"]
    shopType: "friperie"
    openingHours: "Mo-Sa 11:00-19:00"
    phone: null
    website: null
    instagramUrl: null
""",
        encoding="utf-8",
    )
    cfg = load_overrides_config(yaml_path)

    raw_keep = normalize_record(_make_raw(source="osm", source_id="node/1", name="Free'P'Star"))
    raw_noise = normalize_record(_make_raw(source="ademe", source_id="noise-1", name="Noise Branch"))
    assert raw_keep and raw_noise

    kept, excluded_pre = filter_excluded_raw_records([raw_keep, raw_noise], cfg["exclude_ids"])
    assert excluded_pre == 1
    assert len(kept) == 1

    shops, dedup_stats = deduplicate_and_merge(kept, build_date="2026-12-30")
    final_shops, ovr_stats = apply_post_dedup_overrides(shops, cfg, build_date="2026-12-30")

    assert len(final_shops) == 2
    assert ovr_stats["overriddenShops"] == 1
    assert ovr_stats["addedManualShops"] == 1

    overridden = next(s for s in final_shops if s.name == "Free'P'Star")
    assert overridden.instagramUrl == "https://www.instagram.com/freepstar_official/"
    assert len(overridden.images) == 1
    assert any(ds.source == "manual_override" for ds in overridden.dataSources)

    validated, report = validate_and_summarize(
        final_shops,
        source_stats={},
        dedup_stats=dedup_stats,
        override_stats=ovr_stats,
        normalization_dropped={},
    )
    assert len(validated) == 2
    assert report["summary"]["validationErrorsCount"] == 0


def test_noise_exclusion_and_osm_tag_harvesting(tmp_path: Path):
    # Commercial chains & stamp/coin/auction noise
    assert is_excluded_brand_or_noise("Carrefour Occasion") is True
    assert is_excluded_brand_or_noise("Fnac", brand="Fnac") is True
    assert is_excluded_brand_or_noise("Éditions philatéliques de Paris") is True
    assert is_excluded_brand_or_noise("Comptoir Numismatique") is True
    assert is_excluded_brand_or_noise("Art auction") is True
    assert is_excluded_brand_or_noise("Hôtel des ventes Richelieu Drouot") is True
    assert is_excluded_brand_or_noise("Commissaire Priseur Osenat") is True
    assert is_excluded_brand_or_noise("La Salle des Ventes du Particulier") is True
    # Explicit second-hand / depot-vente / known chains are kept
    assert is_excluded_brand_or_noise("Salle Des Ventes Alesia", service_type="depot_vente") is False
    assert is_excluded_brand_or_noise("Gibert Joseph Paris") is False
    assert is_excluded_brand_or_noise("Book Off Bastille") is False
    assert is_excluded_brand_or_noise("Oxfam - La bouquinerie") is False

    osm_cache = tmp_path / "osm.json"
    osm_cache.write_text(
        json.dumps(
            {
                "fetched_at": "2026-12-30T11:30:00Z",
                "data": {
                    "elements": [
                        {
                            "type": "node",
                            "id": 201,
                            "lat": 48.857,
                            "lon": 2.355,
                            "tags": {
                                "name": "Ma Fripe",
                                "shop": "second_hand",
                                "contact:url": "https://mafripe.fr",
                                "social:instagram": "ma.fripe",
                                "wikimedia_commons": "File:MaFripe.jpg",
                                "wikidata": "Q999999",
                            },
                        },
                        {
                            "type": "node",
                            "id": 202,
                            "lat": 48.858,
                            "lon": 2.356,
                            "tags": {
                                "name": "Carrefour Occasion",
                                "shop": "second_hand",
                            },
                        },
                        {
                            "type": "node",
                            "id": 203,
                            "lat": 48.859,
                            "lon": 2.357,
                            "tags": {
                                "name": "Fnac",
                                "brand": "Fnac",
                                "shop": "books",
                                "second_hand": "yes",
                            },
                        },
                        {
                            "type": "node",
                            "id": 204,
                            "lat": 48.860,
                            "lon": 2.358,
                            "tags": {
                                "name": "Éditions philatéliques de Paris",
                                "shop": "second_hand",
                            },
                        },
                        {
                            "type": "node",
                            "id": 205,
                            "lat": 48.861,
                            "lon": 2.359,
                            "tags": {
                                "name": "Commissaire Priseur Osenat",
                                "shop": "antiques",
                            },
                        },
                    ]
                },
            }
        ),
        encoding="utf-8",
    )
    recs, _, raw_n = fetch_osm(tmp_path, refresh=False)
    assert raw_n == 5
    assert len(recs) == 1
    assert recs[0].source_id == "node/201"
    assert recs[0].website == "https://mafripe.fr"
    assert recs[0].instagram_url == "https://www.instagram.com/ma.fripe/"
    assert recs[0].raw_tags["wikimedia_commons"] == "File:MaFripe.jpg"
    assert recs[0].raw_tags["wikidata"] == "Q999999"


def test_html_instagram_and_og_image_extraction():
    html_sample = """
    <html>
      <head>
        <meta property="og:image" content="/assets/images/boutique-hero.jpg" />
        <meta name="twitter:image" content="https://example.org/fallback.png" />
      </head>
      <body>
        <a href="https://www.instagram.com/wix/">Wix</a>
        <a href="https://www.instagram.com/p/C9xyz123/">Post</a>
        <a href="https://www.instagram.com/reel/C9abc/">Reel</a>
        <a href="https://www.instagram.com/explore/">Explore</a>
        <a href="https://www.instagram.com/share?url=x">Share</a>
        <a href="https://www.instagram.com/shopify/">Shopify</a>
        <a href="https://www.instagram.com/la.friperie.du.marais/?hl=fr">Insta</a>
      </body>
    </html>
    """
    ig = extract_instagram_from_html(html_sample, shop_name="La Friperie du Marais")
    assert ig == "https://www.instagram.com/la.friperie.du.marais/"

    img = extract_image_from_html(html_sample, base_url="https://friperiedumarais.fr/accueil")
    assert img == "https://friperiedumarais.fr/assets/images/boutique-hero.jpg"

    # Reject bad/generic/non-https image URLs
    assert is_valid_public_image_url("data:image/png;base64,AAA") is False
    assert is_valid_public_image_url("http://example.org/photo.jpg") is False
    assert is_valid_public_image_url("https://example.org/logo.svg") is False
    assert is_valid_public_image_url("https://example.org/favicon.ico") is False
    assert is_valid_public_image_url("https://example.org/anim.gif") is False
    assert is_valid_public_image_url("https://example.org/pixel.png") is False
    assert is_valid_public_image_url("https://example.org/og_default_image.png") is False
    assert is_valid_public_image_url('https://example.org/\\"https:/cdn.example.org/a.jpg\\"') is False
    assert is_valid_public_image_url("https://example.org/boutique.webp") is True

    # Fallback skips SVG og:image and selects valid twitter:image
    html_svg_og = """
    <html><head>
      <meta property="og:image" content="https://example.org/brand.svg" />
      <meta name="twitter:image" content="/photos/storefront.jpg" />
    </head></html>
    """
    assert extract_image_from_html(html_svg_og, "https://example.org") == "https://example.org/photos/storefront.jpg"


def test_wikimedia_commons_and_wikidata_helpers():
    assert normalize_commons_title("File:Boutique_Paris.jpg") == "File:Boutique_Paris.jpg"
    assert normalize_commons_title("Fichier:Boutique_Paris.jpg") == "File:Boutique_Paris.jpg"
    assert (
        normalize_commons_title("https://commons.wikimedia.org/wiki/File:Boutique_Paris.jpg?uselang=fr")
        == "File:Boutique_Paris.jpg"
    )
    assert normalize_commons_title("https://example.org/photo.jpg") is None

    wd_payload = {
        "entities": {
            "Q171205": {
                "claims": {
                    "P18": [{"mainsnak": {"datavalue": {"value": "Example_Store.jpg"}}}]
                }
            }
        }
    }
    assert parse_wikidata_p18_filename(wd_payload, "Q171205") == "File:Example_Store.jpg"

    wm_payload = {
        "query": {
            "pages": {
                "12345": {
                    "imageinfo": [
                        {
                            "mime": "image/jpeg",
                            "url": "https://upload.wikimedia.org/wikipedia/commons/a/ab/Example_Store.jpg",
                            "thumburl": "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Example_Store.jpg/800px-Example_Store.jpg",
                        }
                    ]
                }
            }
        }
    }
    assert (
        parse_wikimedia_imageinfo_response(wm_payload)
        == "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Example_Store.jpg/800px-Example_Store.jpg"
    )


def test_enrich_shops_uses_cache_and_rejects_generic_banners(tmp_path: Path):
    # Pre-populate cache with 16 shops sharing a generic banner and 1 shop with a unique photo + Wikimedia
    shops = []
    websites_cache = {}
    for i in range(16):
        url = f"https://chain-{i}.example.fr/"
        raw = normalize_record(
            _make_raw(
                source="osm",
                source_id=f"node/{300+i}",
                name=f"Chain Shop {i}",
                lat=48.85 + i * 0.001,
                lng=2.35,
                website=url,
            )
        )
        assert raw is not None
        shops.extend(deduplicate_and_merge([raw], build_date="2026-12-30")[0])
        websites_cache[url] = {
            "status": "ok",
            "final_url": url,
            "og_image": "https://cdn.example.fr/generic-national-banner.jpg",
            "instagram_url": None,
            "fetched_at": "2026-12-30T12:00:00Z",
        }

    unique_url = "https://unique-fripe.fr/"
    raw_u = normalize_record(
        _make_raw(
            source="osm",
            source_id="node/999",
            name="Unique Fripe",
            lat=48.870,
            lng=2.360,
            website=unique_url,
        )
    )
    assert raw_u is not None
    shops.extend(deduplicate_and_merge([raw_u], build_date="2026-12-30")[0])
    websites_cache[unique_url] = {
        "status": "ok",
        "final_url": unique_url,
        "og_image": "https://unique-fripe.fr/storefront.jpg",
        "instagram_url": "https://www.instagram.com/uniquefripe/",
        "fetched_at": "2026-12-30T12:00:00Z",
    }

    cache_path = tmp_path / "enrichment_cache.json"
    cache_path.write_text(
        json.dumps(
            {
                "version": ENRICHMENT_CACHE_VERSION,
                "websites": websites_cache,
                "wikimedia": {
                    "commons:File:UniqueFripe.jpg": {
                        "url": "https://upload.wikimedia.org/wikipedia/commons/thumb/u/uq/UniqueFripe.jpg/800px-UniqueFripe.jpg",
                        "fetched_at": "2026-12-30T12:00:00Z",
                    }
                },
                "https_upgrades": {},
            }
        ),
        encoding="utf-8",
    )

    hints = {("osm", "node/999"): {"wikimedia_commons": "File:UniqueFripe.jpg"}}
    enriched, stats = enrich_shops(shops, cache_dir=tmp_path, image_hints_by_source=hints, refresh_enrichment=False)

    assert "https://cdn.example.fr/generic-national-banner.jpg" in stats["rejectedGenericBannerUrls"]
    chain_shop = next(s for s in enriched if s.name == "Chain Shop 0")
    assert chain_shop.images == []

    unique_shop = next(s for s in enriched if s.name == "Unique Fripe")
    assert unique_shop.instagramUrl == "https://www.instagram.com/uniquefripe/"
    assert [img.source for img in unique_shop.images] == ["wikimedia_commons", "official_website"]


def test_multi_image_extraction_filters_noise_and_keeps_gallery():
    html_sample = """
    <html>
      <head>
        <meta property="og:image" content="https://fripe-marais.fr/media/hero.jpg?width=1200" />
      </head>
      <body>
        <!-- Logos, payment badges, icons, partner logos, small thumbnails -> ALL REJECTED -->
        <img src="/assets/site-logo.png" class="custom-logo" alt="Logo boutique" />
        <img src="/assets/payment-visa-mastercard.png" alt="Visa Mastercard" />
        <img src="/assets/cb-paypal-stripe.png" alt="Paiement" />
        <img src="/wp-content/uploads/2025/01/rayon-150x150.jpg" alt="Petit thumb" />
        <img src="/wp-content/uploads/2025/01/thumb-100x100.png" alt="Thumb" />
        <img src="/wp-content/uploads/2025/01/photo-petite.jpg" width="200" height="300" alt="Too narrow" />
        <img src="/wp-content/uploads/2025/01/bandeau-bas.jpg" width="800" height="120" alt="Too short" />
        <img src="/assets/partenaire-ville-de-paris.png" alt="Partenaire Ville de Paris" />
        <img src="/assets/ademe-badge.png" alt="ADEME" />
        <img src="/assets/facebook-icon.png" alt="Facebook" />
        <img src="/assets/spinner.gif" alt="Loading" />
        <img src="data:image/png;base64,AAA" alt="Inline" />

        <!-- Duplicate of og:image with resize noise -> DEDUPED -->
        <img src="/media/hero.jpg?width=400" alt="Hero duplicate" />

        <!-- Valid storefront/gallery photos (including lazy-src, data-src, srcset, striped shirt!) -->
        <img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" data-lazy-src="/photos/vitrine-ext.jpg" alt="Vitrine" />
        <img data-src="/photos/interieur-rayons.jpg" alt="Rayons vêtements" />
        <img srcset="/photos/vestes-400.jpg 400w, /photos/vestes-1200.jpg 1200w" src="/photos/vestes-400.jpg" alt="Vestes" />
        <img src="/photos/striped-jacket.jpg" alt="Veste rayée vintage" />
        <img src="/photos/fifth-extra-ignored.jpg" alt="5th gallery photo capped at 4" />
      </body>
    </html>
    """
    og_img, gallery_imgs, ig_imgs = extract_images_from_html(html_sample, "https://fripe-marais.fr/")
    assert og_img == "https://fripe-marais.fr/media/hero.jpg?width=1200"
    assert ig_imgs == []
    assert gallery_imgs == [
        "https://fripe-marais.fr/photos/vitrine-ext.jpg",
        "https://fripe-marais.fr/photos/interieur-rayons.jpg",
        "https://fripe-marais.fr/photos/vestes-1200.jpg",
        "https://fripe-marais.fr/photos/striped-jacket.jpg",
    ]


def test_embedded_instagram_photo_extraction_and_expiring_cdn_skip(tmp_path: Path):
    html_sample = """
    <html>
      <head>
        <meta property="og:image" content="/assets/storefront.jpg" />
      </head>
      <body>
        <!-- Social icon inside profile link (NOT a /p/ or /reel/ link) -> REJECTED -->
        <a href="https://www.instagram.com/fripetest/"><img src="/icons/instagram.png" alt="Instagram" /></a>

        <!-- Expiring Meta signed scontent CDN URL -> MUST BE SKIPPED -->
        <a href="https://www.instagram.com/p/C9expiring/">
          <img src="https://scontent-cdg4-1.cdninstagram.com/v/t51.29350-15/999_n.jpg?stp=dst-jpg&oe=6789ABCD" />
        </a>

        <!-- Durable shop-hosted Smash Balloon / WP Instagram feed image -> KEPT -->
        <div id="sb_instagram" class="sbi">
          <a class="sbi_photo" href="https://www.instagram.com/p/C9durable1/">
            <img src="/wp-content/uploads/sb-instagram-feed-images/look1_n.jpg" alt="Look du jour" />
          </a>
        </div>

        <!-- Durable Behold CDN Instagram feed image -> KEPT -->
        <div class="behold-feed">
          <img src="https://behold.pictures/feed-123/look2.webp" alt="Nouveauté" />
        </div>

        <!-- Durable Shopify CDN inside <a href="...instagram.com/reel/..."> -> KEPT -->
        <a href="https://www.instagram.com/reel/C9reel1/">
          <img src="https://cdn.shopify.com/s/files/1/0001/look3.jpg?width=900" alt="Reel tenue" />
        </a>
      </body>
    </html>
    """
    assert is_expiring_instagram_cdn_url(
        "https://scontent-cdg4-1.cdninstagram.com/v/t51.29350-15/999_n.jpg?oe=6789ABCD"
    )
    assert not is_expiring_instagram_cdn_url(
        "https://fripetest.fr/wp-content/uploads/sb-instagram-feed-images/look1_n.jpg"
    )

    og_img, gallery_imgs, ig_imgs = extract_images_from_html(html_sample, "https://fripetest.fr/")
    assert og_img == "https://fripetest.fr/assets/storefront.jpg"
    assert gallery_imgs == []
    assert ig_imgs == [
        "https://fripetest.fr/wp-content/uploads/sb-instagram-feed-images/look1_n.jpg",
        "https://behold.pictures/feed-123/look2.webp",
        "https://cdn.shopify.com/s/files/1/0001/look3.jpg?width=900",
    ]

    # Verify enrich_shops tags embedded Instagram photos with source="instagram", imageType="products"
    raw = normalize_record(
        _make_raw(source="osm", source_id="node/888", name="Fripe Test", website="https://fripetest.fr/")
    )
    assert raw is not None
    shops, _ = deduplicate_and_merge([raw], build_date="2026-12-30")
    cache_path = tmp_path / "enrichment_cache.json"
    cache_path.write_text(
        json.dumps(
            {
                "version": ENRICHMENT_CACHE_VERSION,
                "websites": {
                    "https://fripetest.fr/": {
                        "status": "ok",
                        "final_url": "https://fripetest.fr/",
                        "og_image": og_img,
                        "gallery_images": gallery_imgs,
                        "instagram_images": ig_imgs,
                        "instagram_url": "https://www.instagram.com/fripetest/",
                        "fetched_at": "2026-12-30T12:00:00Z",
                    }
                },
                "wikimedia": {},
                "https_upgrades": {},
            }
        ),
        encoding="utf-8",
    )
    enriched, stats = enrich_shops(shops, cache_dir=tmp_path, refresh_enrichment=False)
    assert stats["addedInstagramImages"] == 3
    shop = enriched[0]
    assert [img.source for img in shop.images] == ["official_website", "instagram", "instagram", "instagram"]
    assert all(img.imageType == "products" for img in shop.images if img.source == "instagram")
    assert all(img.attribution == "Instagram via fripetest.fr" for img in shop.images if img.source == "instagram")


def test_sort_shop_images_canonical_ordering():
    web_img = ShopImage(
        url="https://example.fr/storefront.jpg",
        source="official_website",
        imageType="other",
        attribution="Site officiel — example.fr",
    )
    curated_img = ShopImage(
        url="images/shops/curated.jpg",
        source="curated_local",
        imageType="exterior",
    )
    ig_1 = ShopImage(
        url="https://example.fr/wp-content/uploads/sb-instagram-feed-images/ig1.jpg",
        source="instagram",
        imageType="products",
        attribution="Instagram via example.fr",
    )
    ig_2 = ShopImage(
        url="https://behold.pictures/ig2.jpg",
        source="instagram",
        imageType="products",
        attribution="Instagram via example.fr",
    )

    # When both website and instagram exist, non-instagram comes first regardless of input order
    ordered_mixed = sort_shop_images([ig_1, web_img, ig_2, curated_img])
    assert [img.source for img in ordered_mixed] == [
        "official_website",
        "curated_local",
        "instagram",
        "instagram",
    ]
    assert ordered_mixed[0] == web_img

    # When ONLY instagram photos exist, instagram_1 leads at index 0
    ordered_ig_only = sort_shop_images([ig_1, ig_2])
    assert [img.url for img in ordered_ig_only] == [ig_1.url, ig_2.url]


def test_generated_shops_json_matches_pydantic_schema():
    root = Path(__file__).resolve().parents[2]
    legacy_shops_path = root / "public" / "data" / "shops.json"
    assert not legacy_shops_path.exists(), "Obsolete public/data/shops.json must be removed"

    paris_path = root / "public" / "data" / "shops-paris.json"
    if not paris_path.exists():
        pytest.skip("public/data/shops-paris.json not generated yet")
    payload = json.loads(paris_path.read_text(encoding="utf-8"))
    catalogue = ShopCatalogue.model_validate(payload)
    assert catalogue.regionId == "paris"
    assert catalogue.regionName == "Paris et Île-de-France"
    assert catalogue.totalShops == len(catalogue.shops)
    assert catalogue.totalShops > 100
    assert all(s.id.startswith("idf-") for s in catalogue.shops)
    assert {s.department for s in catalogue.shops} == {"75", "77", "78", "91", "92", "93", "94", "95"}


# --- 6. Multi-Region (Geneva & Lausanne) ---


def test_swiss_and_french_border_subregion_and_phone_normalization():
    geneva = get_region_config("geneva")
    lausanne = get_region_config("lausanne")

    # Explicit postal codes
    assert derive_subregion_and_country("1205", None, None, 46.20, 6.14, region=geneva) == ("GE", "CH")
    assert derive_subregion_and_country("1290", None, None, 46.28, 6.16, region=geneva) == ("GE", "CH")
    assert derive_subregion_and_country("1260", None, None, 46.36, 6.20, region=geneva) == ("VD", "CH")
    assert derive_subregion_and_country("74100", None, None, 46.19, 6.23, region=geneva) == ("74", "FR")
    assert derive_subregion_and_country("01210", None, None, 46.25, 6.11, region=geneva) == ("01", "FR")
    assert derive_subregion_and_country("1003", None, None, 46.52, 6.63, region=lausanne) == ("VD", "CH")
    assert derive_subregion_and_country("1800", None, None, 46.46, 6.84, region=lausanne) == ("VD", "CH")
    # Non-VD/GE Swiss postal code (e.g. 1618 Châtel-Saint-Denis, Fribourg) is rejected
    assert derive_subregion_and_country("1618", "Châtel-Saint-Denis", None, 46.52, 6.90, region=lausanne) == (
        None,
        None,
    )
    # French 74 postal code is rejected in lausanne region
    assert derive_subregion_and_country("74500", "Évian-les-Bains", None, 46.40, 6.59, region=lausanne) == (
        None,
        None,
    )

    # Missing postal code -> city & border fallback
    rec_annemasse = normalize_record(
        _make_raw(
            source_id="node/ge-74",
            name="Brocante Annemasse",
            lat=46.195,
            lng=6.236,
            postal_code=None,
            city=None,
            phone="04 50 37 10 89",
        ),
        region=geneva,
    )
    assert rec_annemasse is not None
    assert rec_annemasse.department == "74"
    assert rec_annemasse.country == "FR"
    assert rec_annemasse.phone == "+33 4 50 37 10 89"

    rec_ge = normalize_record(
        _make_raw(
            source_id="node/ge-ch",
            name="Friperie Plainpalais",
            lat=46.198,
            lng=6.138,
            postal_code="1205",
            city="Genève",
            phone="022 329 52 52",
        ),
        region=geneva,
    )
    assert rec_ge is not None
    assert rec_ge.department == "GE"
    assert rec_ge.country == "CH"
    assert rec_ge.phone == "+41 22 329 52 52"
    assert normalize_phone("+41 (0)21 646 74 74", country="CH") == "+41 21 646 74 74"
    assert normalize_phone("0041213129616", country="CH") == "+41 21 312 96 16"
    assert normalize_phone("0143792526", country="FR") == "+33 1 43 79 25 26"


def test_swiss_charity_shop_type_inference():
    assert infer_shop_type("Armée du Salut Brocki") == "charity_shop"
    assert infer_shop_type("CSP Renfile") == "charity_shop"
    assert infer_shop_type("Boutique du CSP de Lausanne") == "charity_shop"
    assert infer_shop_type("Caritas") == "charity_shop"
    assert infer_shop_type("Boutique Caritas") == "charity_shop"
    assert infer_shop_type("Croix-Rouge") == "charity_shop"
    assert infer_shop_type("Vêt'Shop Leschot") == "friperie"
    assert infer_shop_type("La Freeperie") == "friperie"
    assert infer_shop_type("Emmaüs Carouge") == "emmaus"
    assert infer_shop_type("Ressourcerie Matériuum") == "ressourcerie"
    assert infer_shop_type("Brocante du Lac") == "vintage_shop"
    assert map_osm_shop_type({"shop": "second_hand"}, "Armée du Salut Brocki") == "charity_shop"
    assert map_osm_shop_type({"shop": "clothes"}, "Vêt'Shop Croix-Rouge") == "friperie"


def test_generated_geneva_and_lausanne_catalogues_match_pydantic_schema():
    root = Path(__file__).resolve().parents[2]
    geneva_path = root / "public" / "data" / "shops-geneva.json"
    lausanne_path = root / "public" / "data" / "shops-lausanne.json"
    if not geneva_path.exists() or not lausanne_path.exists():
        pytest.skip("Geneva/Lausanne datasets not generated yet")

    geneva_cfg = get_region_config("geneva")
    geneva_cat = ShopCatalogue.model_validate(json.loads(geneva_path.read_text(encoding="utf-8")))
    assert geneva_cat.regionId == "geneva"
    assert geneva_cat.totalShops == len(geneva_cat.shops)
    assert geneva_cat.totalShops > 20
    assert all(s.id.startswith("ge-") for s in geneva_cat.shops)
    assert all(s.department in geneva_cfg.allowed_subregions for s in geneva_cat.shops)
    assert all(geneva_cfg.contains(s.latitude, s.longitude) for s in geneva_cat.shops)
    assert {"GE", "01", "74"}.issubset({s.department for s in geneva_cat.shops})

    lausanne_cfg = get_region_config("lausanne")
    lausanne_cat = ShopCatalogue.model_validate(json.loads(lausanne_path.read_text(encoding="utf-8")))
    assert lausanne_cat.regionId == "lausanne"
    assert lausanne_cat.totalShops == len(lausanne_cat.shops)
    assert lausanne_cat.totalShops > 20
    assert all(s.id.startswith("vd-") for s in lausanne_cat.shops)
    assert {s.department for s in lausanne_cat.shops} == {"VD"}
    assert all(lausanne_cfg.contains(s.latitude, s.longitude) for s in lausanne_cat.shops)


# --- 7. Declarative Regions, Generic French Normalization, Drop-Guard & Overpass Retry ---


def test_declarative_regions_yaml_and_idf_alias():
    assert len(REGION_ORDER) == 15
    assert REGION_ORDER[0] == "paris"
    paris_cfg = get_region_config("paris")
    idf_cfg = get_region_config("idf")
    assert idf_cfg == paris_cfg
    assert paris_cfg.id_prefix == "idf"
    assert paris_cfg.output_relpath == "public/data/shops-paris.json"
    assert paris_cfg.sources == ("osm_idf", "paris_open_data", "refer", "ademe_idf")


def test_french_postal_department_extraction_and_border_exclusions():
    lyon = get_region_config("lyon")
    bordeaux = get_region_config("bordeaux")
    lille = get_region_config("lille")
    strasbourg = get_region_config("strasbourg")

    # Standard French postal code -> 2-digit department
    assert derive_subregion_and_country("69001", "Lyon", None, 45.768, 4.835, region=lyon) == ("69", "FR")
    assert derive_subregion_and_country("33000", "Bordeaux", None, 44.838, -0.579, region=bordeaux) == ("33", "FR")
    assert derive_subregion_and_country("59000", "Lille", None, 50.633, 3.060, region=lille) == ("59", "FR")

    # Missing postal code falls back to region default_department
    assert derive_subregion_and_country(None, None, None, 45.764, 4.836, region=lyon) == ("69", "FR")
    assert derive_subregion_and_country(None, None, None, 44.838, -0.579, region=bordeaux) == ("33", "FR")

    # Exclude foreign border records (German DE / 77xxx near Strasbourg, Belgian BE / 7xxx near Lille)
    assert derive_subregion_and_country("77694", "Kehl", None, 48.571, 7.813, region=strasbourg) == (None, None)
    assert derive_subregion_and_country(
        None, "Kehl", None, 48.571, 7.813, region=strasbourg, addr_country="DE"
    ) == (None, None)
    assert derive_subregion_and_country(
        None, None, None, 48.571, 7.813, region=strasbourg, phone_hint="+49 7851 12345"
    ) == (None, None)
    assert derive_subregion_and_country("7500", "Tournai", None, 50.606, 3.388, region=lille) == (None, None)
    assert derive_subregion_and_country(
        None, "Mouscron", None, 50.744, 3.214, region=lille, addr_country="BE"
    ) == (None, None)

    # Shop model accepts any valid French 2-char department (01-95, 2A, 2B) and rejects invalid ones
    valid_lyon_shop = Shop(
        id="lyon-69-test-123456",
        name="Friperie Lyon",
        latitude=45.764,
        longitude=4.836,
        department="69",
        country="FR",
        categories=["clothing"],
        shopType="friperie",
        googleMapsUrl="https://www.google.com/maps/search/?api=1&query=45.764000,4.836000",
        dataSources=[{"source": "osm", "sourceId": "node/1", "fetchedAt": "2026-12-30T12:00:00Z"}],
        lastUpdated="2026-12-30",
        dataConfidence="medium",
    )
    assert valid_lyon_shop.department == "69"

    with pytest.raises(Exception):
        Shop.model_validate({**valid_lyon_shop.model_dump(), "department": "99"})


def test_drop_guard_aborts_on_large_drop(tmp_path: Path):
    target = tmp_path / "shops-lyon.json"
    target.write_text(json.dumps({"totalShops": 100}), encoding="utf-8")

    # >= 75% is allowed
    check_drop_guard(target, 75, "lyon")
    check_drop_guard(target, 110, "lyon")

    # < 75% aborts with DropGuardError
    with pytest.raises(DropGuardError, match="drop-guard"):
        check_drop_guard(target, 74, "lyon")

    # Small previous catalogue (< 20) does not trigger abort
    small_target = tmp_path / "shops-small.json"
    small_target.write_text(json.dumps({"totalShops": 15}), encoding="utf-8")
    check_drop_guard(small_target, 5, "small")


def test_overpass_retry_backoff_and_mirror_fallback(monkeypatch: pytest.MonkeyPatch):
    import httpx
    import data_pipeline.fetchers.osm as osm_mod

    monkeypatch.setattr(osm_mod, "_last_overpass_request_ts", None)
    sleep_calls: list[float] = []
    monkeypatch.setattr(osm_mod.time, "sleep", lambda sec: sleep_calls.append(sec))

    calls: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(str(request.url))
        # Round 1: primary 429, mirror 504 -> triggers 4.0s backoff
        # Round 2: primary 504, mirror 200 -> succeeds on mirror!
        if len(calls) == 1:
            return httpx.Response(429, request=request)
        if len(calls) in (2, 3):
            return httpx.Response(504, request=request)
        return httpx.Response(200, json={"elements": [{"id": 1}]}, request=request)

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        data = _fetch_live_osm(client, query="[out:json];out;")

    assert data == {"elements": [{"id": 1}]}
    assert calls == [OVERPASS_URL, OVERPASS_MIRROR_URL, OVERPASS_URL, OVERPASS_MIRROR_URL]
    assert sleep_calls == [4.0]


def test_all_15_generated_regions_and_manifest_match_schema():
    root = Path(__file__).resolve().parents[2]
    manifest_path = root / "public" / "data" / "regions.json"
    if not manifest_path.exists():
        pytest.skip("public/data/regions.json not generated yet")

    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    assert manifest["schemaVersion"] == "1.0.0"
    assert manifest["defaultRegionId"] == "paris"
    assert len(manifest["regions"]) == len(REGION_ORDER) == 15

    for region_entry in manifest["regions"]:
        reg_id = region_entry["id"]
        cfg = get_region_config(reg_id)
        assert region_entry["name"] == cfg.name
        assert region_entry["shortName"] == cfg.short_name
        assert region_entry["dataFile"] == cfg.data_file
        assert region_entry["center"] == [cfg.center[0], cfg.center[1]]
        assert region_entry["defaultZoom"] == cfg.default_zoom

        shop_path = cfg.output_path(root)
        assert shop_path.exists(), f"Missing generated catalogue: {shop_path}"
        catalogue = ShopCatalogue.model_validate(json.loads(shop_path.read_text(encoding="utf-8")))
        assert catalogue.regionId == cfg.id
        assert catalogue.regionName == cfg.name
        assert catalogue.totalShops == len(catalogue.shops)
        assert catalogue.totalShops > 0
        assert region_entry.get("shopCount") == catalogue.totalShops
        assert all(s.id.startswith(f"{cfg.id_prefix}-") for s in catalogue.shops)
        assert all(s.department in cfg.allowed_subregions for s in catalogue.shops)
        assert all(cfg.contains(s.latitude, s.longitude) for s in catalogue.shops)
