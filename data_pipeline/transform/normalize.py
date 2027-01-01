"""Normalization helpers for coordinates, IDF departments, URLs, Instagram, phones, and text."""

from __future__ import annotations

import functools
import html
import json
import re
import unicodedata
from pathlib import Path
from typing import Any, Iterable

from data_pipeline.models import CountryCode, IdfDepartment, ProductCategory, RawShopRecord, ShopImage
from data_pipeline.regions import REGION_ORDER, RegionConfig, get_region_config

REFERENCE_GEOJSON_PATH = Path(__file__).resolve().parent.parent / "reference" / "idf_departments.geojson"

IDF_LAT_MIN = 48.10
IDF_LAT_MAX = 49.25
IDF_LNG_MIN = 1.40
IDF_LNG_MAX = 3.60

VALID_IDF_DEPARTMENTS: tuple[IdfDepartment, ...] = ("75", "77", "78", "91", "92", "93", "94", "95")

HTML_TAG_RE = re.compile(r"<[^>]+>")
WHITESPACE_RE = re.compile(r"\s+")
POSTAL_CODE_RE = re.compile(r"\b(75\d{3}|77\d{3}|78\d{3}|91\d{3}|92\d{3}|93\d{3}|94\d{3}|95\d{3})\b")
NON_IDF_POSTAL_RE = re.compile(r"^\d{5}$")
FR_BORDER_POSTAL_RE = re.compile(r"\b((?:01|74)\d{3})\b")
FR_ADDR_POSTAL_RE = re.compile(r"\b((?:0[1-9]|[1-8]\d|9[0-8])\d{3})\b")
FR_ANY_POSTAL_RE = re.compile(r"^(?:F-)?(\d{5})$", re.IGNORECASE)
CH_EXACT_POSTAL_RE = re.compile(r"^(?:CH-)?([1-9]\d{3})$", re.IGNORECASE)
CH_ADDR_POSTAL_RE = re.compile(r"(?:CH-)?\b([1-9]\d{3})\s+[A-Za-zÀ-ÖØ-öø-ÿ]")

# Known foreign border cities inside French border bboxes (Lille/BE, Strasbourg/DE, Nice/MC/IT)
FOREIGN_BORDER_CITIES: frozenset[str] = frozenset(
    {
        "kehl",
        "offenburg",
        "willstatt",
        "neuried",
        "rheinau",
        "appenweier",
        "tournai",
        "mouscron",
        "moeskroen",
        "menen",
        "menin",
        "kortrijk",
        "courtrai",
        "comines-warneton",
        "estaimpuis",
        "pecq",
        "rumes",
        "brunehaut",
        "antoing",
        "monaco",
        "monte-carlo",
        "beausoleil-monaco",
        "ventimiglia",
        "vintimille",
        "sanremo",
        "bordighera",
        "camporosso",
    }
)

# Multi-department French regional city hints when postal code is absent
FR_REGION_CITY_DEPT_HINT: dict[str, str] = {
    # Lyon (69, 01, 38)
    "lyon": "69",
    "villeurbanne": "69",
    "venissieux": "69",
    "caluire-et-cuire": "69",
    "vaulx-en-velin": "69",
    "bron": "69",
    "saint-priest": "69",
    "oullins": "69",
    "oullins-pierre-benite": "69",
    "tassin-la-demi-lune": "69",
    "ecully": "69",
    "decines-charpieu": "69",
    "meyzieu": "69",
    "saint-fons": "69",
    "francheville": "69",
    "givors": "69",
    "vienne": "38",
    "chasse-sur-rhone": "38",
    "villette-d'anthon": "38",
    "miribel": "01",
    "beynost": "01",
    "trevoux": "01",
    # Lille (59, 62)
    "lille": "59",
    "roubaix": "59",
    "tourcoing": "59",
    "villeneuve-d'ascq": "59",
    "marcq-en-baroeul": "59",
    "lambersart": "59",
    "la madeleine": "59",
    "loos": "59",
    "wattrelos": "59",
    "croix": "59",
    "wasquehal": "59",
    "mons-en-baroeul": "59",
    "halluin": "59",
    "armentieres": "59",
    "seclin": "59",
    "faches-thumesnil": "59",
    "ronchin": "59",
    "carvin": "62",
    "henin-beaumont": "62",
    "lens": "62",
    "oignies": "62",
    # Rouen (76, 27)
    "rouen": "76",
    "sotteville-les-rouen": "76",
    "saint-etienne-du-rouvray": "76",
    "mont-saint-aignan": "76",
    "bois-guillaume": "76",
    "le grand-quevilly": "76",
    "le petit-quevilly": "76",
    "bihorel": "76",
    "maromme": "76",
    "darnetal": "76",
    "elbeuf": "76",
    "barentin": "76",
    "pont-de-l'arche": "27",
    "val-de-reuil": "27",
    "louviers": "27",
}
INSTAGRAM_URL_RE = re.compile(
    r"(?:https?:)?(?://)?(?:www\.|m\.)?instagram\.com/([A-Za-z0-9._]+)(?:[/?#].*)?$",
    re.IGNORECASE,
)
INSTAGRAM_HANDLE_RE = re.compile(r"^@?([A-Za-z0-9._]{1,30})$")
INSTAGRAM_INVALID_HANDLES = frozenset(
    {
        "p",
        "reel",
        "reels",
        "explore",
        "stories",
        "accounts",
        "share",
        "tv",
        "direct",
        "about",
        "legal",
        "developer",
        "developers",
        "blog",
        "business",
        "nametag",
        "oauth",
        "graphql",
        "api",
        "instagram",
        "meta",
        "wix",
        "shopify",
        "squarespace",
        "wordpress",
        "wordpressdotcom",
        "elementor",
        "webflow",
        "google",
        "facebook",
        "youtube",
        "tiktok",
        "twitter",
        "linkedin",
        "pinterest",
        "helloasso",
        "canva",
        "jimdo",
        "weebly",
        "prestashop",
        "woocommerce",
        "linklist",
        "linklist.bio",
        "softr",
        "softr.io",
        "taplink",
        "carrd",
        "_u",
    }
)

# Approximate centroids for the 8 IDF departments used only as a fallback when postal code is missing
IDF_DEPT_CENTROIDS: dict[IdfDepartment, tuple[float, float]] = {
    "75": (48.8566, 2.3522),
    "77": (48.6000, 2.9500),
    "78": (48.8000, 1.9000),
    "91": (48.5300, 2.2500),
    "92": (48.8400, 2.2400),
    "93": (48.9100, 2.4800),
    "94": (48.7800, 2.4600),
    "95": (49.0500, 2.1500),
}

# Major IDF city -> department mapping for postal-less OSM/REFER records
CITY_DEPT_HINT: dict[str, IdfDepartment] = {
    "paris": "75",
    "meaux": "77",
    "melun": "77",
    "chelies": "77",
    "chelles": "77",
    "fontainebleau": "77",
    "pontault-combault": "77",
    "torcy": "77",
    "provins": "77",
    "lagny-sur-marne": "77",
    "versailles": "78",
    "saint-germain-en-laye": "78",
    "mantes-la-jolie": "78",
    "poissy": "78",
    "rambouillet": "78",
    "sartrouville": "78",
    "conflans-sainte-honorine": "78",
    "evry": "91",
    "evry-courcouronnes": "91",
    "massy": "91",
    "palaiseau": "91",
    "corbeil-essonnes": "91",
    "savigny-sur-orge": "91",
    "juvisy-sur-orge": "91",
    "nanterre": "92",
    "boulogne-billancourt": "92",
    "courbevoie": "92",
    "colombes": "92",
    "asnieres-sur-seine": "92",
    "levallois-perret": "92",
    "issy-les-moulineaux": "92",
    "montrouge": "92",
    "clichy": "92",
    "antony": "92",
    "clamart": "92",
    "bobigny": "93",
    "montreuil": "93",
    "saint-denis": "93",
    "aubervilliers": "93",
    "pantin": "93",
    "bagnolet": "93",
    "aulnay-sous-bois": "93",
    "bondy": "93",
    "saint-ouen": "93",
    "saint-ouen-sur-seine": "93",
    "noisy-le-grand": "93",
    "lilas": "93",
    "les lilas": "93",
    "creteil": "94",
    "vincennes": "94",
    "ivry-sur-seine": "94",
    "vitry-sur-seine": "94",
    "fontenay-sous-bois": "94",
    "maisons-alfort": "94",
    "champigny-sur-marne": "94",
    "gentilly": "94",
    "arcueil": "94",
    "villejuif": "94",
    "cergy": "95",
    "argenteuil": "95",
    "sarcelles": "95",
    "pontoise": "95",
    "enghien-les-bains": "95",
    "franconville": "95",
    "garges-les-gonesse": "95",
    "taverny": "95",
}

SWISS_FR_BORDER_CITY_SUBREGION: dict[str, tuple[str, CountryCode]] = {
    # Haute-Savoie (74)
    "annemasse": ("74", "FR"),
    "gaillard": ("74", "FR"),
    "ambilly": ("74", "FR"),
    "ville-la-grand": ("74", "FR"),
    "vetraz-monthoux": ("74", "FR"),
    "etrembieres": ("74", "FR"),
    "saint-julien-en-genevois": ("74", "FR"),
    "archamps": ("74", "FR"),
    "bossey": ("74", "FR"),
    "collonges-sous-saleve": ("74", "FR"),
    "neydens": ("74", "FR"),
    "cranves-sales": ("74", "FR"),
    "bonne": ("74", "FR"),
    "viry": ("74", "FR"),
    "valleiry": ("74", "FR"),
    "veigy-foncenex": ("74", "FR"),
    "thonon-les-bains": ("74", "FR"),
    "evian-les-bains": ("74", "FR"),
    "publier": ("74", "FR"),
    "neuvecelle": ("74", "FR"),
    "lugrin": ("74", "FR"),
    "meillerie": ("74", "FR"),
    "douvaine": ("74", "FR"),
    "sciez": ("74", "FR"),
    "bons-en-chablais": ("74", "FR"),
    "reignier-esery": ("74", "FR"),
    "monnetier-mornex": ("74", "FR"),
    "feigeres": ("74", "FR"),
    "presilly": ("74", "FR"),
    "machilly": ("74", "FR"),
    "loisin": ("74", "FR"),
    # Ain / Pays de Gex (01)
    "ferney-voltaire": ("01", "FR"),
    "gex": ("01", "FR"),
    "saint-genis-pouilly": ("01", "FR"),
    "ornex": ("01", "FR"),
    "prevessin-moens": ("01", "FR"),
    "divonne-les-bains": ("01", "FR"),
    "cessy": ("01", "FR"),
    "thoiry": ("01", "FR"),
    "segny": ("01", "FR"),
    "crozet": ("01", "FR"),
    "peron": ("01", "FR"),
    "saint-jean-de-gonville": ("01", "FR"),
    "challex": ("01", "FR"),
    "pougny": ("01", "FR"),
    "collonges": ("01", "FR"),
    "versonnex": ("01", "FR"),
    "sauverny": ("01", "FR"),
    "grilly": ("01", "FR"),
    "echenevex": ("01", "FR"),
    "sergy": ("01", "FR"),
    "vesancy": ("01", "FR"),
    # Genève (GE)
    "geneve": ("GE", "CH"),
    "geneva": ("GE", "CH"),
    "carouge": ("GE", "CH"),
    "carouge ge": ("GE", "CH"),
    "meyrin": ("GE", "CH"),
    "vernier": ("GE", "CH"),
    "lancy": ("GE", "CH"),
    "grand-lancy": ("GE", "CH"),
    "petit-lancy": ("GE", "CH"),
    "onex": ("GE", "CH"),
    "thonex": ("GE", "CH"),
    "chene-bourg": ("GE", "CH"),
    "chene-bougeries": ("GE", "CH"),
    "versoix": ("GE", "CH"),
    "plan-les-ouates": ("GE", "CH"),
    "bernex": ("GE", "CH"),
    "veyrier": ("GE", "CH"),
    "confignon": ("GE", "CH"),
    "satigny": ("GE", "CH"),
    "bellevue": ("GE", "CH"),
    "genthod": ("GE", "CH"),
    "pregny-chambesy": ("GE", "CH"),
    "chambesy": ("GE", "CH"),
    "collonge-bellerive": ("GE", "CH"),
    "vesenaz": ("GE", "CH"),
    "cologny": ("GE", "CH"),
    "vandoeuvres": ("GE", "CH"),
    "grand-saconnex": ("GE", "CH"),
    "le grand-saconnex": ("GE", "CH"),
    "acacias": ("GE", "CH"),
    "les acacias": ("GE", "CH"),
    "plainpalais": ("GE", "CH"),
    "eaux-vives": ("GE", "CH"),
    "hermance": ("GE", "CH"),
    "anieres": ("GE", "CH"),
    "corsier": ("GE", "CH"),
    "meinier": ("GE", "CH"),
    "puplinge": ("GE", "CH"),
    "presinge": ("GE", "CH"),
    "jussy": ("GE", "CH"),
    "choulex": ("GE", "CH"),
    "troinex": ("GE", "CH"),
    "bardonnex": ("GE", "CH"),
    "perly-certoux": ("GE", "CH"),
    "soral": ("GE", "CH"),
    "laconnex": ("GE", "CH"),
    "avully": ("GE", "CH"),
    "avusy": ("GE", "CH"),
    "chancy": ("GE", "CH"),
    "dardagny": ("GE", "CH"),
    "russin": ("GE", "CH"),
    "aire-la-ville": ("GE", "CH"),
    "cartigny": ("GE", "CH"),
    "celigny": ("GE", "CH"),
    "conches": ("GE", "CH"),
    "champel": ("GE", "CH"),
    "servette": ("GE", "CH"),
    "jonction": ("GE", "CH"),
    "paquis": ("GE", "CH"),
    "grottes": ("GE", "CH"),
    "chatelaine": ("GE", "CH"),
    "cointrin": ("GE", "CH"),
    # Vaud (VD)
    "lausanne": ("VD", "CH"),
    "renens": ("VD", "CH"),
    "renens vd": ("VD", "CH"),
    "morges": ("VD", "CH"),
    "pully": ("VD", "CH"),
    "prilly": ("VD", "CH"),
    "vevey": ("VD", "CH"),
    "montreux": ("VD", "CH"),
    "nyon": ("VD", "CH"),
    "gland": ("VD", "CH"),
    "crissier": ("VD", "CH"),
    "ecublens": ("VD", "CH"),
    "ecublens vd": ("VD", "CH"),
    "chavannes-pres-renens": ("VD", "CH"),
    "bussigny": ("VD", "CH"),
    "lutry": ("VD", "CH"),
    "paudex": ("VD", "CH"),
    "belmont-sur-lausanne": ("VD", "CH"),
    "epalinges": ("VD", "CH"),
    "le mont-sur-lausanne": ("VD", "CH"),
    "cully": ("VD", "CH"),
    "bourg-en-lavaux": ("VD", "CH"),
    "chexbres": ("VD", "CH"),
    "saint-sulpice": ("VD", "CH"),
    "saint-sulpice vd": ("VD", "CH"),
    "preverenges": ("VD", "CH"),
    "tolochenaz": ("VD", "CH"),
    "rolle": ("VD", "CH"),
    "aubonne": ("VD", "CH"),
    "allaman": ("VD", "CH"),
    "etoy": ("VD", "CH"),
    "coppet": ("VD", "CH"),
    "commugny": ("VD", "CH"),
    "founex": ("VD", "CH"),
    "mies": ("VD", "CH"),
    "tannay": ("VD", "CH"),
    "chavannes-de-bogis": ("VD", "CH"),
    "chavannes-des-bois": ("VD", "CH"),
    "prangins": ("VD", "CH"),
    "clarens": ("VD", "CH"),
    "la tour-de-peilz": ("VD", "CH"),
    "blonay": ("VD", "CH"),
    "blonay - saint-legier": ("VD", "CH"),
    "saint-legier-la chiesaz": ("VD", "CH"),
    "villeneuve": ("VD", "CH"),
    "villeneuve vd": ("VD", "CH"),
    "corsier-sur-vevey": ("VD", "CH"),
    "corseaux": ("VD", "CH"),
    "chardonne": ("VD", "CH"),
    "jongny": ("VD", "CH"),
    "cossonay": ("VD", "CH"),
    "echallens": ("VD", "CH"),
    "oron": ("VD", "CH"),
    "oron-la-ville": ("VD", "CH"),
    "palezieux": ("VD", "CH"),
    "savigny": ("VD", "CH"),
    "puidoux": ("VD", "CH"),
    "cugy": ("VD", "CH"),
    "romanel-sur-lausanne": ("VD", "CH"),
    "jouxtens-mezery": ("VD", "CH"),
    "lonay": ("VD", "CH"),
    "denges": ("VD", "CH"),
    "echandens": ("VD", "CH"),
    "saint-prex": ("VD", "CH"),
    "buchillon": ("VD", "CH"),
    "perroy": ("VD", "CH"),
    "fechy": ("VD", "CH"),
    "begnins": ("VD", "CH"),
}


def strip_accents(text: str) -> str:
    return "".join(
        ch for ch in unicodedata.normalize("NFD", text.lower()) if unicodedata.category(ch) != "Mn"
    )


def is_in_idf_bbox(lat: float | None, lng: float | None) -> bool:
    if lat is None or lng is None:
        return False
    return IDF_LAT_MIN <= lat <= IDF_LAT_MAX and IDF_LNG_MIN <= lng <= IDF_LNG_MAX


def clean_text(val: str | None) -> str | None:
    if not val:
        return None
    text = html.unescape(val)
    text = HTML_TAG_RE.sub(" ", text)
    text = WHITESPACE_RE.sub(" ", text).strip()
    return text or None


def normalize_postal_code(
    postal_code: str | None,
    address: str | None = None,
    region_id: str = "paris",
) -> str | None:
    if region_id in {"paris", "idf"}:
        for candidate in (postal_code, address):
            if not candidate:
                continue
            digits = candidate.strip()
            m = POSTAL_CODE_RE.search(digits)
            if m:
                return m.group(1)
            if NON_IDF_POSTAL_RE.match(digits):
                return digits
        return None

    if region_id in {"geneva", "lausanne"}:
        if postal_code:
            cleaned = postal_code.strip()
            m_fr = FR_ANY_POSTAL_RE.match(cleaned)
            if m_fr:
                return m_fr.group(1)
            m_ch = CH_EXACT_POSTAL_RE.match(cleaned)
            if m_ch:
                return m_ch.group(1)
            m_any = re.search(r"\b(\d{4,5})\b", cleaned)
            if m_any:
                return m_any.group(1)
        if address:
            m_fr_border = FR_BORDER_POSTAL_RE.search(address)
            if m_fr_border:
                return m_fr_border.group(1)
            m_ch_addr = CH_ADDR_POSTAL_RE.search(address)
            if m_ch_addr:
                return m_ch_addr.group(1)
        return None

    # Generic French region (5-digit French postal code, or 4-digit foreign postal code to detect/reject)
    if postal_code:
        cleaned = postal_code.strip()
        m_fr = FR_ANY_POSTAL_RE.match(cleaned)
        if m_fr:
            return m_fr.group(1)
        m_any = re.search(r"\b(\d{4,5})\b", cleaned)
        if m_any:
            return m_any.group(1)
    if address:
        m_fr_addr = FR_ADDR_POSTAL_RE.search(address)
        if m_fr_addr:
            return m_fr_addr.group(1)
    return None


def _point_in_ring(lng: float, lat: float, ring: list[list[float]]) -> bool:
    inside = False
    n = len(ring)
    if n < 3:
        return False
    j = n - 1
    for i in range(n):
        xi, yi = ring[i][0], ring[i][1]
        xj, yj = ring[j][0], ring[j][1]
        if ((yi > lat) != (yj > lat)) and (lng < (xj - xi) * (lat - yi) / ((yj - yi) or 1e-12) + xi):
            inside = not inside
        j = i
    return inside


def _point_in_geometry(lng: float, lat: float, geom: dict[str, Any]) -> bool:
    gtype = geom.get("type")
    coords = geom.get("coordinates") or []
    if gtype == "Polygon":
        if not coords:
            return False
        if not _point_in_ring(lng, lat, coords[0]):
            return False
        return not any(_point_in_ring(lng, lat, hole) for hole in coords[1:])
    if gtype == "MultiPolygon":
        for poly in coords:
            if poly and _point_in_ring(lng, lat, poly[0]):
                if not any(_point_in_ring(lng, lat, hole) for hole in poly[1:]):
                    return True
    return False


@functools.lru_cache(maxsize=1)
def _load_idf_polygons() -> list[tuple[IdfDepartment, dict[str, Any], tuple[float, float, float, float]]]:
    if not REFERENCE_GEOJSON_PATH.exists():
        return []
    data = json.loads(REFERENCE_GEOJSON_PATH.read_text(encoding="utf-8"))
    out: list[tuple[IdfDepartment, dict[str, Any], tuple[float, float, float, float]]] = []
    for feat in data.get("features") or []:
        code = str((feat.get("properties") or {}).get("code") or "")
        if code not in VALID_IDF_DEPARTMENTS:
            continue
        geom = feat.get("geometry") or {}
        # Compute fast bbox for pre-filtering
        pts: list[list[float]] = []
        if geom.get("type") == "Polygon":
            pts = [pt for ring in geom.get("coordinates", []) for pt in ring]
        elif geom.get("type") == "MultiPolygon":
            pts = [pt for poly in geom.get("coordinates", []) for ring in poly for pt in ring]
        if not pts:
            continue
        xs = [p[0] for p in pts]
        ys = [p[1] for p in pts]
        bbox = (min(xs), min(ys), max(xs), max(ys))
        out.append((code, geom, bbox))  # type: ignore[arg-type]
    return out


def reverse_lookup_idf_department(lat: float, lng: float) -> IdfDepartment | None:
    """Return exact IDF department via point-in-polygon against official GeoJSON boundaries."""
    polygons = _load_idf_polygons()
    if not polygons:
        return None
    for code, geom, (min_x, min_y, max_x, max_y) in polygons:
        if min_x <= lng <= max_x and min_y <= lat <= max_y:
            if _point_in_geometry(lng, lat, geom):
                return code
    return None


def _swiss_postal_to_subregion(code_int: int) -> tuple[str, CountryCode] | None:
    if (1200 <= code_int <= 1258) or (1281 <= code_int <= 1294):
        return ("GE", "CH")
    if (
        (1260 <= code_int <= 1280)
        or (1295 <= code_int <= 1299)
        or (1000 <= code_int <= 1199)
        or (1300 <= code_int <= 1499)
        or (1607 <= code_int <= 1610)
        or code_int in {1612, 1613}
        or (1800 <= code_int <= 1899)
    ):
        return ("VD", "CH")
    return None


def _geneva_coord_fallback(lat: float, lng: float, country_hint: str) -> tuple[str, CountryCode]:
    # Explicitly French (via addr:country or +33 phone prefix)
    if country_hint == "FR":
        if (lat >= 46.215 and lng <= 6.148) or (lat >= 46.14 and lng <= 5.99):
            return "01", "FR"
        return "74", "FR"
    if country_hint == "CH":
        if lat >= 46.305 and lng >= 6.175:
            return "VD", "CH"
        return "GE", "CH"

    # Terre Sainte (VD: Coppet / Tannay / Mies / Founex / Commugny)
    if lat >= 46.305 and lng >= 6.175:
        return "VD", "CH"
    # Pays de Gex (01: Ferney-Voltaire, Saint-Genis-Pouilly, Ornex, Gex, Divonne)
    if (lat >= 46.243 and lng <= 6.148) or (lat >= 46.14 and lat < 46.243 and lng <= 5.99):
        return "01", "FR"
    # Haute-Savoie (74: Annemasse, Gaillard, Cranves-Sales, Saint-Julien, Veigy/Douvaine)
    if (
        (lng >= 6.206 and lat <= 46.235)
        or (lng >= 6.255 and lat > 46.235)
        or (lat <= 46.148 and 6.03 <= lng <= 6.21)
        or lat <= 46.125
    ):
        return "74", "FR"
    return "GE", "CH"


def _derive_french_bbox_subregion(
    postal_code: str | None,
    city: str | None,
    explicit_dept: str | None,
    cfg: RegionConfig,
    addr_country: str | None,
    phone_hint: str | None,
) -> tuple[str, CountryCode] | tuple[None, None]:
    country_hint = (addr_country or "").strip().upper()
    if country_hint and country_hint not in {"FR", "FRANCE"}:
        return None, None

    if not country_hint and phone_hint:
        p_digits = re.sub(r"[^\d+]", "", phone_hint)
        if p_digits.startswith(("+49", "0049", "+32", "0032", "+39", "0039", "+41", "0041", "+34", "0034", "+377", "00377", "+352", "00352")):
            return None, None

    norm_city = strip_accents(city).strip() if city else ""
    if norm_city and norm_city in FOREIGN_BORDER_CITIES:
        return None, None

    if explicit_dept in cfg.allowed_subregions:
        return explicit_dept, "FR"

    if postal_code:
        cleaned = postal_code.strip()
        if len(cleaned) == 5 and cleaned.isdigit():
            prefix = cleaned[:2]
            if prefix in cfg.allowed_subregions:
                return prefix, "FR"
            return None, None
        # Non-5-digit postal code (e.g. Belgian 4-digit 7500, Swiss 1205) -> outside France
        return None, None

    if norm_city and norm_city in FR_REGION_CITY_DEPT_HINT:
        hinted = FR_REGION_CITY_DEPT_HINT[norm_city]
        if hinted in cfg.allowed_subregions:
            return hinted, "FR"

    if cfg.default_department in cfg.allowed_subregions:
        return cfg.default_department, "FR"
    return None, None


def derive_subregion_and_country(
    postal_code: str | None,
    city: str | None,
    explicit_dept: str | None,
    lat: float,
    lng: float,
    *,
    region: RegionConfig | None = None,
    addr_country: str | None = None,
    phone_hint: str | None = None,
) -> tuple[str, CountryCode] | tuple[None, None]:
    """Derive (department/canton, country) for the given region.

    Returns (None, None) when the record belongs outside the target region.
    """
    cfg = region or get_region_config("paris")
    if cfg.id in {"paris", "idf"}:
        dept = derive_department(postal_code, city, explicit_dept, lat, lng)
        return (dept, "FR") if dept is not None else (None, None)

    if cfg.country == "FR":
        return _derive_french_bbox_subregion(
            postal_code,
            city,
            explicit_dept,
            cfg,
            addr_country,
            phone_hint,
        )

    if explicit_dept in cfg.allowed_subregions:
        country: CountryCode = "FR" if explicit_dept in {"01", "74"} else "CH"
        return explicit_dept, country

    if postal_code:
        cleaned = postal_code.strip()
        if len(cleaned) == 5 and cleaned.isdigit():
            prefix = cleaned[:2]
            if prefix in {"01", "74"} and prefix in cfg.allowed_subregions:
                return prefix, "FR"
            return None, None
        if len(cleaned) == 4 and cleaned.isdigit():
            res = _swiss_postal_to_subregion(int(cleaned))
            if res is not None:
                sub, ctry = res
                return (sub, ctry) if sub in cfg.allowed_subregions else (None, None)
            # Explicit Swiss postal code outside GE/VD (e.g. Fribourg 1618/1623/1680)
            return None, None

    if city:
        norm_city = strip_accents(city).strip()
        if norm_city in SWISS_FR_BORDER_CITY_SUBREGION:
            sub, ctry = SWISS_FR_BORDER_CITY_SUBREGION[norm_city]
            return (sub, ctry) if sub in cfg.allowed_subregions else (None, None)

    country_hint = (addr_country or "").strip().upper()
    if not country_hint and phone_hint:
        p_digits = re.sub(r"[^\d+]", "", phone_hint)
        if p_digits.startswith(("+33", "0033")):
            country_hint = "FR"
        elif p_digits.startswith(("+41", "0041")):
            country_hint = "CH"

    # Coordinate fallback when postal code & city are absent
    if cfg.id == "lausanne":
        if country_hint == "FR":
            return None, None
        # South shore of Lake Geneva (Évian/Thonon/Meillerie in Haute-Savoie 74)
        if lat < 46.425 and lng < 6.80:
            return None, None
        return "VD", "CH"

    if cfg.id == "geneva":
        sub, ctry = _geneva_coord_fallback(lat, lng, country_hint)
        return (sub, ctry) if sub in cfg.allowed_subregions else (None, None)

    return None, None


def derive_department(
    postal_code: str | None,
    city: str | None,
    explicit_dept: str | None,
    lat: float,
    lng: float,
) -> IdfDepartment | None:
    """Derive IDF department (75..95) from postal code, polygon reverse-check, or city fallback.

    Returns None if the record clearly belongs to a non-IDF department.
    """
    if explicit_dept in VALID_IDF_DEPARTMENTS:
        return explicit_dept  # type: ignore[return-value]

    if postal_code:
        cleaned = postal_code.strip()
        if len(cleaned) == 5 and cleaned.isdigit():
            prefix = cleaned[:2]
            if prefix in VALID_IDF_DEPARTMENTS:
                return prefix  # type: ignore[return-value]
            # Explicit non-IDF postal code (e.g. 60xxx Oise, 28xxx Eure-et-Loir)
            return None

    # Exact point-in-polygon reverse check against IDF department boundaries
    polygons = _load_idf_polygons()
    if polygons:
        poly_dept = reverse_lookup_idf_department(lat, lng)
        if poly_dept is not None:
            return poly_dept
        # Outside all 8 IDF department polygons (unless city explicitly hints IDF due to tiny boundary simplification)
        if city:
            norm_city = strip_accents(city).strip()
            if norm_city in CITY_DEPT_HINT:
                return CITY_DEPT_HINT[norm_city]
        return None

    if city:
        norm_city = strip_accents(city).strip()
        if norm_city in CITY_DEPT_HINT:
            return CITY_DEPT_HINT[norm_city]
        if norm_city.startswith("paris"):
            return "75"

    # Fallback when GeoJSON is unavailable
    if not is_in_idf_bbox(lat, lng):
        return None
    if 48.815 <= lat <= 48.902 and 2.255 <= lng <= 2.418:
        return "75"

    best_dept: IdfDepartment = "75"
    best_dist = float("inf")
    for dept, (clat, clng) in IDF_DEPT_CENTROIDS.items():
        d = (lat - clat) ** 2 + (lng - clng) ** 2
        if d < best_dist:
            best_dist = d
            best_dept = dept
    return best_dept


def _is_valid_instagram_handle(handle: str) -> bool:
    low = handle.lower().strip(".")
    if not low or low in INSTAGRAM_INVALID_HANDLES:
        return False
    if low.endswith((".php", ".html", ".htm", ".js", ".css", ".png", ".jpg", ".jpeg", ".webp", ".svg")):
        return False
    return True


def normalize_instagram_url(raw: str | None, *, allow_bare_dotted: bool = False) -> str | None:
    if not raw:
        return None
    s = raw.strip()
    if not s:
        return None
    m = INSTAGRAM_URL_RE.match(s)
    if m:
        handle = m.group(1).strip("/")
        if _is_valid_instagram_handle(handle):
            return f"https://www.instagram.com/{handle}/"
        return None
    if "://" in s or "/" in s.lstrip("@"):
        return None
    m_handle = INSTAGRAM_HANDLE_RE.match(s)
    if m_handle:
        handle = m_handle.group(1).strip("/")
        if (s.startswith("@") or allow_bare_dotted or "." not in handle) and _is_valid_instagram_handle(handle):
            return f"https://www.instagram.com/{handle}/"
    return None


def normalize_website_url(raw: str | None) -> tuple[str | None, str | None]:
    """Normalize website URL; if the URL is an Instagram profile, return (None, instagram_url)."""
    if not raw:
        return None, None
    s = raw.strip().split()[0]
    if not s or "@" in s and "://" not in s and not s.startswith("http"):
        return None, None
    if s.startswith(("mailto:", "tel:", "javascript:")):
        return None, None
    if not s.startswith(("http://", "https://")):
        s = f"https://{s.lstrip('/')}"
    elif s.startswith("http://"):
        # Keep https if simple upgrade? Better to preserve http:// only if needed, or normalize?
        # Requirement: "Normalize URLs (add https:// if missing, extract Instagram handles/URLs into instagramUrl)"
        pass

    ig = normalize_instagram_url(s)
    if ig and "instagram.com" in s.lower():
        return None, ig

    if "." not in s.split("://", 1)[-1]:
        return None, None
    return s, None


def normalize_phone(raw: str | None, country: CountryCode | None = None) -> str | None:
    if not raw:
        return None
    s = raw.split(";")[0].split("/")[0].strip()
    digits = re.sub(r"[^\d+]", "", s)
    if len(digits) < 9:
        return None
    if digits.startswith("0033"):
        digits = "+33" + digits[4:]
    elif digits.startswith("0041"):
        digits = "+41" + digits[4:]
    if digits.startswith("+330") and len(digits) == 13:
        digits = "+33" + digits[4:]
    elif digits.startswith("+410") and len(digits) == 13:
        digits = "+41" + digits[4:]
    if digits.startswith("0") and len(digits) == 10:
        prefix = "+41" if country == "CH" else "+33"
        digits = prefix + digits[1:]
    if digits.startswith("+33") and len(digits) == 12:
        rest = digits[3:]
        return f"+33 {rest[0]} {rest[1:3]} {rest[3:5]} {rest[5:7]} {rest[7:9]}"
    if digits.startswith("+41") and len(digits) == 12:
        rest = digits[3:]
        return f"+41 {rest[0:2]} {rest[2:5]} {rest[5:7]} {rest[7:9]}"
    return s


def build_google_maps_url(lat: float, lng: float) -> str:
    return f"https://www.google.com/maps/search/?api=1&query={lat:.6f},{lng:.6f}"


def ensure_categories(cats: Iterable[ProductCategory]) -> list[ProductCategory]:
    unique = sorted(set(cats))
    if len(unique) > 1 and "general" in unique:
        unique.remove("general")
    return unique if unique else ["general"]


def sort_shop_images(images: list[ShopImage]) -> list[ShopImage]:
    """Order shop images canonically: non-Instagram sources first, Instagram photos after."""
    seen: set[str] = set()
    unique: list[ShopImage] = []
    for img in images:
        if img.url not in seen:
            seen.add(img.url)
            unique.append(img)
    return sorted(unique, key=lambda img: 1 if img.source == "instagram" else 0)


def normalize_record(
    rec: RawShopRecord,
    region: RegionConfig | None = None,
) -> RawShopRecord | None:
    """Validate bbox/subregion and normalize fields on a copy. Returns None if out of region."""
    cfg = region or get_region_config("paris")
    if not cfg.contains(rec.latitude, rec.longitude):
        return None
    assert rec.latitude is not None and rec.longitude is not None

    name = clean_text(rec.name)
    if not name:
        return None

    # Exclude foreign legal-form border records (Belgian ASBL/VZW/BVBA, German GmbH/e.V.) in French regions
    if cfg.country == "FR" and not rec.siret and not rec.postal_code:
        if re.search(r"\b(?:asbl|vzw|bvba|gmbh)\b|(?:\be\.v\.)", name, re.IGNORECASE):
            return None

    address = clean_text(rec.address)
    postal_code = normalize_postal_code(rec.postal_code, address, region_id=cfg.id)
    city = clean_text(rec.city)
    addr_country = rec.country or (
        str(rec.raw_tags.get("addr:country")).strip().upper()
        if rec.raw_tags.get("addr:country")
        else None
    )
    dept, country = derive_subregion_and_country(
        postal_code,
        city,
        rec.department,
        rec.latitude,
        rec.longitude,
        region=cfg,
        addr_country=addr_country,
        phone_hint=rec.phone,
    )
    if dept is None or country is None:
        return None

    website, ig_from_web = normalize_website_url(rec.website)
    instagram = normalize_instagram_url(rec.instagram_url) or ig_from_web
    phone = normalize_phone(rec.phone, country=country)
    description = clean_text(rec.description)
    opening_hours = clean_text(rec.opening_hours)
    categories = ensure_categories(rec.categories)

    return rec.model_copy(
        update={
            "name": name,
            "description": description,
            "address": address,
            "postal_code": postal_code,
            "city": city,
            "department": dept,
            "country": country,
            "categories": categories,
            "opening_hours": opening_hours,
            "phone": phone,
            "website": website,
            "instagram_url": instagram,
        }
    )
