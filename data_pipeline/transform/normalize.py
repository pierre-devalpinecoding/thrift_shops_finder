"""Normalization helpers for coordinates, IDF departments, URLs, Instagram, phones, and text."""

from __future__ import annotations

import functools
import html
import json
import re
import unicodedata
from pathlib import Path
from typing import Any, Iterable

from data_pipeline.models import IdfDepartment, ProductCategory, RawShopRecord, ShopImage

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


def normalize_postal_code(postal_code: str | None, address: str | None = None) -> str | None:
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


def normalize_phone(raw: str | None) -> str | None:
    if not raw:
        return None
    s = raw.split(";")[0].split("/")[0].strip()
    digits = re.sub(r"[^\d+]", "", s)
    if len(digits) < 9:
        return None
    if digits.startswith("0033"):
        digits = "+33" + digits[4:]
    if digits.startswith("0") and len(digits) == 10:
        digits = "+33" + digits[1:]
    if digits.startswith("+33") and len(digits) == 12:
        rest = digits[3:]
        return f"+33 {rest[0]} {rest[1:3]} {rest[3:5]} {rest[5:7]} {rest[7:9]}"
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


def normalize_record(rec: RawShopRecord) -> RawShopRecord | None:
    """Validate bbox/department and normalize fields in-place on a copy. Returns None if out of IDF."""
    if not is_in_idf_bbox(rec.latitude, rec.longitude):
        return None
    assert rec.latitude is not None and rec.longitude is not None

    name = clean_text(rec.name)
    if not name:
        return None

    address = clean_text(rec.address)
    postal_code = normalize_postal_code(rec.postal_code, address)
    city = clean_text(rec.city)
    dept = derive_department(postal_code, city, rec.department, rec.latitude, rec.longitude)
    if dept is None:
        return None

    website, ig_from_web = normalize_website_url(rec.website)
    instagram = normalize_instagram_url(rec.instagram_url) or ig_from_web
    phone = normalize_phone(rec.phone)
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
            "categories": categories,
            "opening_hours": opening_hours,
            "phone": phone,
            "website": website,
            "instagram_url": instagram,
        }
    )
