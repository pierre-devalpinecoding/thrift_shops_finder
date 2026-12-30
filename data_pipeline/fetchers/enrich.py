"""Polite, cached async enrichment for public Wikimedia/Wikidata & official website metadata.

Strictly compliant:
- NEVER scrapes Instagram (only extracts public <a href="...instagram.com/..."> links and
  photos already published on each shop's own website).
- NEVER downloads or stores copyrighted images locally (only emits verified public HTTPS URLs).
- Respects robots.txt per domain, uses bounded concurrency, short timeouts, and persistent JSON caching.
"""

from __future__ import annotations

import asyncio
import json
import re
from collections import Counter
from html.parser import HTMLParser
from pathlib import Path
from typing import Any
from urllib.parse import parse_qsl, quote, urlencode, urljoin, urlparse
from urllib.robotparser import RobotFileParser

import httpx

from data_pipeline.fetchers.common import utc_now_iso
from data_pipeline.models import Shop, ShopImage
from data_pipeline.transform.normalize import (
    normalize_instagram_url,
    sort_shop_images,
    strip_accents,
)

ENRICH_USER_AGENT = "TrouveIdfPipeline/1.0 (+https://github.com/trouve-idf; public-metadata-enrichment)"
ENRICHMENT_CACHE_VERSION = 2
REQUEST_TIMEOUT = 5.5
ROBOTS_TIMEOUT = 3.0
MAX_CONCURRENCY = 20
MAX_SHOPS_PER_SHARED_IMAGE = 15
MAX_GALLERY_IMAGES_PER_SHOP = 4
MAX_INSTAGRAM_IMAGES_PER_SHOP = 6
MAX_TOTAL_IMAGES_PER_SHOP = 6
MIN_IMAGE_WIDTH = 280
MIN_IMAGE_HEIGHT = 200

SKIP_WEBSITE_DOMAINS: tuple[str, ...] = (
    "facebook.com",
    "fb.com",
    "instagram.com",
    "linkedin.com",
    "youtube.com",
    "youtu.be",
    "tiktok.com",
    "twitter.com",
    "x.com",
    "pinterest.com",
    "maps.google.com",
    "google.com",
    "goo.gl",
    "laposte.fr",
    "pagesjaunes.fr",
    "leboncoin.fr",
    "vinted.fr",
    "ebay.fr",
    "amazon.fr",
    "wikipedia.org",
    "wikidata.org",
    "openstreetmap.org",
)

BAD_IMAGE_EXT_RE = re.compile(r"\.(?:svg|ico|gif)(?:$|[?#])", re.IGNORECASE)
BAD_IMAGE_SUBSTRINGS: tuple[str, ...] = (
    "favicon",
    "logo-small",
    "sprite",
    "pixel",
    "spacer",
    "blank",
    "default-avatar",
    "gravatar",
    "doubleclick",
    "google-analytics",
    "facebook.com/tr",
    "maps.googleapis.com",
    "placeholder",
    "og_default",
    "og-default",
    "snippet-linklist",
)

_BAD_IMAGE_KEYWORDS: tuple[str, ...] = (
    "logos?",
    "icons?",
    "flags?",
    "visa",
    "mastercard",
    "paypal",
    "stripe",
    "badges?",
    "avatars?",
    "emojis?",
    "arrows?",
    "chevrons?",
    "carts?",
    "menus?",
    "search",
    "spinners?",
    "loaders?",
    "cookies?",
    "gdpr",
    "partners?",
    "partenaires?",
    "regions?",
    "mairies?",
    r"ville[-_\s]+de[-_\s]+paris",
    "ademe",
    "facebook",
    "twitter",
    "youtube",
    "tiktok",
    "pinterest",
    "linkedin",
    "whatsapp",
    "close",
)
_BAD_IMAGE_TOKEN_RE = re.compile(
    r"(?<![a-z])(?:" + "|".join(_BAD_IMAGE_KEYWORDS) + r")(?![a-z])",
    re.IGNORECASE,
)
_BAD_IMAGE_LITERAL_RE = re.compile(r"(?:^|[^a-z])cb-", re.IGNORECASE)
_SOCIAL_ICON_FILENAME_RE = re.compile(
    r"/(?:instagram|insta|ig)\.(?:png|jpe?g|webp|avif)$",
    re.IGNORECASE,
)

_WP_THUMB_RE = re.compile(
    r"-(\d+)x(\d+)(\.[a-z0-9]+)(?:$|[?#])",
    re.IGNORECASE,
)
_WP_DEDUP_SIZE_RE = re.compile(r"-(\d+)x(\d+)(?=\.[a-z0-9]+$)", re.IGNORECASE)

_RESIZE_QUERY_PARAMS = frozenset(
    {
        "w",
        "width",
        "h",
        "height",
        "resize",
        "fit",
        "crop",
        "quality",
        "q",
        "auto",
        "fm",
        "format",
        "dpr",
        "ssl",
        "zoom",
        "s",
        "sw",
        "sh",
    }
)

_IG_POST_HREF_RE = re.compile(r"instagram\.com/(?:p|reel|tv)/", re.IGNORECASE)
_IG_MARKER_RE = re.compile(
    r"sb[-_]instagram|sbi_photo|sbi_item|instagram[-_]feed|instafeed|elfsight|behold|snapwidget|wp-content/uploads/sb-instagram-feed-images|scontent",
    re.IGNORECASE,
)

_HTML_VOID_TAGS = frozenset(
    {
        "area",
        "base",
        "br",
        "col",
        "embed",
        "hr",
        "img",
        "input",
        "link",
        "meta",
        "param",
        "source",
        "track",
        "wbr",
    }
)

META_IMAGE_KEYS_ORDER: dict[str, int] = {
    "og:image:secure_url": 0,
    "og:image": 1,
    "og:image:url": 2,
    "twitter:image": 3,
    "twitter:image:src": 4,
}


def _split_camel_case(text: str) -> str:
    return re.sub(r"([a-z])([A-Z])", r"\1 \2", text)


def _parse_html_dim(val: str | None) -> int | None:
    if not val:
        return None
    s = val.strip().lower()
    if not s or s.endswith("%"):
        return None
    m = re.match(r"^(\d+)(?:px)?$", s)
    if not m:
        return None
    return int(m.group(1))


def _pick_best_from_srcset(srcset_val: str | None) -> tuple[str | None, bool]:
    """Return (highest_res_candidate_url, all_candidates_explicitly_too_small)."""
    if not srcset_val:
        return None, False
    # Split on comma+whitespace so commas inside CDN transforms (e.g. w_800,q_auto) stay intact
    chunks = [c.strip() for c in re.split(r",\s+", srcset_val.strip()) if c.strip()]
    if len(chunks) == 1 and re.search(r",\s*(?:https?://|/)", chunks[0]):
        chunks = [c.strip() for c in re.split(r",(?=\s*(?:https?://|/))", chunks[0]) if c.strip()]

    candidates: list[tuple[float, str, int | None]] = []
    for chunk in chunks:
        parts = chunk.rsplit(None, 1)
        url_part = parts[0].strip()
        low = url_part.lower()
        if not url_part or low.startswith(("data:", "blob:", "javascript:")) or BAD_IMAGE_EXT_RE.search(low):
            continue
        score = 500.0
        explicit_width: int | None = None
        if len(parts) == 2:
            m = re.match(r"^(\d+(?:\.\d+)?)([wx])$", parts[1].strip(), re.IGNORECASE)
            if m:
                num = float(m.group(1))
                unit = m.group(2).lower()
                if unit == "w":
                    score = num
                    explicit_width = int(num)
                else:
                    score = num * 1000.0
        candidates.append((score, url_part, explicit_width))

    if not candidates:
        return None, False

    width_only = [w for _, _, w in candidates if w is not None]
    if width_only and len(width_only) == len(candidates) and max(width_only) < MIN_IMAGE_WIDTH:
        return None, True

    candidates.sort(key=lambda item: item[0], reverse=True)
    return candidates[0][1], False


class _MetaAndLinkParser(HTMLParser):
    """Lightweight HTML parser extracting meta image tags, Instagram hrefs, and gallery/feed <img> tags."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.meta_images: list[tuple[int, str]] = []
        self.instagram_hrefs: list[str] = []
        self.img_candidates: list[dict[str, Any]] = []
        # Stack of (tag_name, is_ig_post_anchor, is_ig_widget_container, anchor_full_res)
        self._tag_stack: list[tuple[str, bool, bool, str]] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        tag_low = tag.lower()
        attr_map = {k.lower(): (v or "").strip() for k, v in attrs if k}

        is_ig_post_anchor = False
        anchor_full_res = ""
        if tag_low == "a":
            href = attr_map.get("href") or ""
            if "instagram.com" in href.lower():
                self.instagram_hrefs.append(href)
            if _IG_POST_HREF_RE.search(href):
                is_ig_post_anchor = True
            anchor_full_res = attr_map.get("data-full-res") or ""

        container_text = " ".join(
            part
            for part in (
                tag_low,
                attr_map.get("class") or "",
                attr_map.get("id") or "",
            )
            if part
        )
        is_ig_widget = bool(_IG_MARKER_RE.search(container_text))

        if tag_low not in _HTML_VOID_TAGS:
            self._tag_stack.append((tag_low, is_ig_post_anchor, is_ig_widget, anchor_full_res))

        if tag_low == "meta":
            key = (attr_map.get("property") or attr_map.get("name") or "").lower()
            content = attr_map.get("content") or ""
            if key in META_IMAGE_KEYS_ORDER and content:
                self.meta_images.append((META_IMAGE_KEYS_ORDER[key], content))
        elif tag_low == "img":
            best_data_srcset, small_data_srcset = _pick_best_from_srcset(
                attr_map.get("data-srcset") or attr_map.get("data-lazy-srcset")
            )
            best_srcset, small_srcset = _pick_best_from_srcset(attr_map.get("srcset"))

            in_ig_post_anchor = any(entry[1] for entry in self._tag_stack)
            in_ig_widget = any(entry[2] for entry in self._tag_stack)
            parent_full_res = next((entry[3] for entry in reversed(self._tag_stack) if entry[3]), "")

            img_marker_text = " ".join(
                part
                for part in (
                    attr_map.get("class") or "",
                    attr_map.get("id") or "",
                    attr_map.get("src") or "",
                    attr_map.get("data-src") or "",
                    attr_map.get("data-lazy-src") or "",
                    attr_map.get("data-full-res") or "",
                    parent_full_res,
                )
                if part
            )
            is_ig_embed = in_ig_post_anchor or in_ig_widget or bool(_IG_MARKER_RE.search(img_marker_text))

            raw_urls: list[str] = []
            for candidate in (
                best_data_srcset,
                best_srcset,
                attr_map.get("data-full-res"),
                parent_full_res if is_ig_embed else None,
                attr_map.get("data-lazy-src"),
                attr_map.get("data-src"),
                attr_map.get("src"),
            ):
                if candidate and candidate.strip():
                    raw_urls.append(candidate.strip())

            self.img_candidates.append(
                {
                    "urls": raw_urls,
                    "alt": attr_map.get("alt") or "",
                    "css_class": f"{attr_map.get('class') or ''} {attr_map.get('id') or ''}".strip(),
                    "width": attr_map.get("width"),
                    "height": attr_map.get("height"),
                    "all_srcset_too_small": (small_data_srcset and not best_data_srcset)
                    or (small_srcset and not best_srcset and not best_data_srcset),
                    "is_instagram_embed": is_ig_embed,
                }
            )

    def handle_endtag(self, tag: str) -> None:
        tag_low = tag.lower()
        if tag_low in _HTML_VOID_TAGS:
            return
        for idx in range(len(self._tag_stack) - 1, -1, -1):
            if self._tag_stack[idx][0] == tag_low:
                del self._tag_stack[idx:]
                break


def is_fetchable_website(url: str | None) -> bool:
    if not url or not url.startswith(("http://", "https://")):
        return False
    host = urlparse(url).netloc.lower().split(":")[0].removeprefix("www.")
    if not host or "." not in host:
        return False
    return not any(host == d or host.endswith(f".{d}") for d in SKIP_WEBSITE_DOMAINS)


def is_expiring_instagram_cdn_url(url: str) -> bool:
    """Return True for short-lived signed Meta/Instagram CDN URLs that expire within hours."""
    parsed = urlparse(url.strip())
    host = parsed.netloc.lower()
    query = parsed.query.lower()
    if "cdninstagram.com" in host or "fbcdn.net" in host:
        if "oe=" in query or "scontent" in host:
            return True
    return False


def is_valid_public_image_url(url: str | None, *, allow_http: bool = False) -> bool:
    """Validate that an image URL is public, non-data, non-SVG/ICO/GIF, and not expiring/tracker/favicon."""
    if not url:
        return False
    s = url.strip()
    if any(ch in s for ch in ('"', "'", "\\", "<", ">", "{", "}", "\n", "\r", "\t")):
        return False
    low = s.lower()
    if low.startswith(("data:", "blob:", "javascript:")):
        return False
    if allow_http:
        if not low.startswith(("https://", "http://")):
            return False
    elif not low.startswith("https://"):
        return False
    if BAD_IMAGE_EXT_RE.search(low):
        return False
    if any(bad in low for bad in BAD_IMAGE_SUBSTRINGS):
        return False
    if is_expiring_instagram_cdn_url(s):
        return False
    parsed = urlparse(s)
    if not parsed.netloc or "." not in parsed.netloc:
        return False
    return True


def _has_bad_image_markers(url: str, alt: str = "", css_class: str = "") -> bool:
    parsed = urlparse(url)
    path_text = _split_camel_case(parsed.path)
    if _SOCIAL_ICON_FILENAME_RE.search(parsed.path):
        return True
    for field in (path_text, _split_camel_case(alt), _split_camel_case(css_class)):
        if not field:
            continue
        if _BAD_IMAGE_TOKEN_RE.search(field) or _BAD_IMAGE_LITERAL_RE.search(field):
            return True
    return False


def _is_too_small_image(url: str, width_attr: str | None, height_attr: str | None) -> bool:
    w_attr = _parse_html_dim(width_attr)
    h_attr = _parse_html_dim(height_attr)
    if w_attr is not None and w_attr < MIN_IMAGE_WIDTH:
        return True
    if h_attr is not None and h_attr < MIN_IMAGE_HEIGHT:
        return True

    parsed = urlparse(url)
    m_wp = _WP_THUMB_RE.search(parsed.path)
    if m_wp:
        wp_w, wp_h = int(m_wp.group(1)), int(m_wp.group(2))
        if wp_w < MIN_IMAGE_WIDTH or wp_h < MIN_IMAGE_HEIGHT:
            return True

    for key, val in parse_qsl(parsed.query, keep_blank_values=False):
        k_low = key.lower()
        if k_low in {"w", "width"}:
            qv = _parse_html_dim(val)
            if qv is not None and qv < MIN_IMAGE_WIDTH:
                return True
        elif k_low in {"h", "height"}:
            qv = _parse_html_dim(val)
            if qv is not None and qv < MIN_IMAGE_HEIGHT:
                return True
    return False


def normalize_image_dedup_key(url: str) -> str:
    """Normalize an image URL for deduplication by stripping resize/quality query noise & WP size suffixes."""
    parsed = urlparse(url.strip())
    host = parsed.netloc.lower()
    path = parsed.path
    if "wixstatic.com" in host and "/v1/" in path:
        path = path.split("/v1/", 1)[0]
    path = _WP_DEDUP_SIZE_RE.sub("", path)
    kept_params = sorted(
        (k, v)
        for k, v in parse_qsl(parsed.query, keep_blank_values=False)
        if k.lower() not in _RESIZE_QUERY_PARAMS
    )
    query_str = urlencode(kept_params)
    return f"{host}{path}?{query_str}" if query_str else f"{host}{path}"


def extract_instagram_from_html(html_text: str, shop_name: str = "") -> str | None:
    """Extract an official Instagram profile URL from HTML <a> tags, filtering platform/post links."""
    parser = _MetaAndLinkParser()
    try:
        parser.feed(html_text)
        parser.close()
    except Exception:
        return None

    candidates: list[str] = []
    seen: set[str] = set()
    for href in parser.instagram_hrefs:
        norm = normalize_instagram_url(href)
        if norm and norm not in seen:
            seen.add(norm)
            candidates.append(norm)

    if not candidates:
        return None
    if len(candidates) == 1 or not shop_name:
        return candidates[0]

    # Prefer a handle sharing a meaningful word with the shop name
    name_tokens = [tok for tok in re.findall(r"[a-z0-9]{3,}", strip_accents(shop_name))]
    for cand in candidates:
        handle_part = cand.rstrip("/").rsplit("/", 1)[-1].lower()
        if any(tok in handle_part for tok in name_tokens):
            return cand
    return candidates[0]


def extract_images_from_html(html_text: str, base_url: str) -> tuple[str | None, list[str], list[str]]:
    """Extract (og_image, gallery_images, instagram_images) from shop HTML.

    - og_image: primary og:image / twitter:image URL (or None)
    - gallery_images: up to 4 additional high-quality storefront/gallery <img> URLs
    - instagram_images: up to 6 durable embedded Instagram feed <img> URLs
    """
    parser = _MetaAndLinkParser()
    try:
        parser.feed(html_text)
        parser.close()
    except Exception:
        return None, [], []

    seen_keys: set[str] = set()

    og_image: str | None = None
    if parser.meta_images:
        parser.meta_images.sort(key=lambda item: item[0])
        for _, raw_content in parser.meta_images:
            raw = raw_content.strip()
            if not raw or raw.lower().startswith(("data:", "blob:", "javascript:")):
                continue
            resolved = urljoin(base_url, raw)
            if is_valid_public_image_url(resolved, allow_http=True):
                og_image = resolved
                seen_keys.add(normalize_image_dedup_key(resolved))
                break

    gallery_images: list[str] = []
    instagram_images: list[str] = []

    for item in parser.img_candidates:
        if item["all_srcset_too_small"]:
            continue
        is_ig = bool(item["is_instagram_embed"])
        if is_ig and len(instagram_images) >= MAX_INSTAGRAM_IMAGES_PER_SHOP:
            continue
        if not is_ig and len(gallery_images) >= MAX_GALLERY_IMAGES_PER_SHOP:
            continue

        chosen_url: str | None = None
        for raw in item["urls"]:
            if not raw or raw.lower().startswith(("data:", "blob:", "javascript:")):
                continue
            resolved = urljoin(base_url, raw)
            if not is_valid_public_image_url(resolved, allow_http=True):
                continue
            if _is_too_small_image(resolved, item["width"], item["height"]):
                continue
            if _has_bad_image_markers(resolved, alt=item["alt"], css_class=item["css_class"]):
                continue
            chosen_url = resolved
            break

        if not chosen_url:
            continue

        dedup_key = normalize_image_dedup_key(chosen_url)
        if dedup_key in seen_keys:
            continue
        seen_keys.add(dedup_key)

        if is_ig:
            instagram_images.append(chosen_url)
        else:
            gallery_images.append(chosen_url)

    return og_image, gallery_images, instagram_images


def extract_image_from_html(html_text: str, base_url: str) -> str | None:
    """Extract and resolve og:image / twitter:image from HTML, rejecting bad/tracker URLs."""
    og_image, _, _ = extract_images_from_html(html_text, base_url)
    return og_image


def normalize_commons_title(raw: str | None) -> str | None:
    """Normalize an OSM wikimedia_commons or image tag into a Commons File:/Category: title."""
    if not raw or not isinstance(raw, str):
        return None
    s = raw.strip()
    if not s:
        return None
    if "commons.wikimedia.org/wiki/" in s:
        s = s.split("commons.wikimedia.org/wiki/", 1)[1].split("?", 1)[0].split("#", 1)[0]
    if s.lower().startswith("fichier:"):
        s = "File:" + s.split(":", 1)[1]
    if s.startswith(("File:", "Category:")):
        return s
    return None


def parse_wikidata_p18_filename(data: dict[str, Any], entity_id: str) -> str | None:
    """Extract the primary P18 Commons filename ('File:...') from a Wikidata wbgetentities payload."""
    entities = data.get("entities") if isinstance(data, dict) else None
    if not isinstance(entities, dict):
        return None
    entity = entities.get(entity_id)
    if not isinstance(entity, dict):
        return None
    claims = entity.get("claims")
    if not isinstance(claims, dict):
        return None
    p18 = claims.get("P18")
    if not isinstance(p18, list) or not p18:
        return None
    mainsnak = p18[0].get("mainsnak") if isinstance(p18[0], dict) else None
    datavalue = mainsnak.get("datavalue") if isinstance(mainsnak, dict) else None
    val = datavalue.get("value") if isinstance(datavalue, dict) else None
    if isinstance(val, str) and val.strip():
        clean = val.strip()
        return clean if clean.startswith("File:") else f"File:{clean}"
    return None


def parse_wikimedia_imageinfo_response(data: dict[str, Any]) -> str | None:
    """Extract an HTTPS width=800 thumbnail (or full) URL from a Wikimedia imageinfo response."""
    query = data.get("query") if isinstance(data, dict) else None
    if not isinstance(query, dict):
        return None
    pages = query.get("pages")
    if isinstance(pages, dict):
        page_iter = list(pages.values())
    elif isinstance(pages, list):
        page_iter = pages
    else:
        return None

    for page in page_iter:
        if not isinstance(page, dict):
            continue
        infos = page.get("imageinfo")
        if not isinstance(infos, list) or not infos:
            continue
        info = infos[0]
        if not isinstance(info, dict):
            continue
        mime = str(info.get("mime") or "").lower()
        if mime == "image/svg+xml":
            continue
        candidate = info.get("thumburl") or info.get("url")
        if isinstance(candidate, str) and is_valid_public_image_url(candidate, allow_http=False):
            return candidate
    return None


async def _check_robots_allowed(
    client: httpx.AsyncClient,
    url: str,
    robots_cache: dict[str, RobotFileParser | None],
    robots_locks: dict[str, asyncio.Lock],
) -> bool:
    parsed = urlparse(url)
    origin = f"{parsed.scheme}://{parsed.netloc}"
    lock = robots_locks.setdefault(origin, asyncio.Lock())
    async with lock:
        if origin not in robots_cache:
            rp = RobotFileParser()
            robots_url = f"{origin}/robots.txt"
            try:
                resp = await client.get(robots_url, timeout=ROBOTS_TIMEOUT)
                if resp.status_code == 200 and resp.text:
                    rp.parse(resp.text.splitlines())
                    robots_cache[origin] = rp
                else:
                    robots_cache[origin] = None
            except Exception:
                robots_cache[origin] = None
    cached_rp = robots_cache.get(origin)
    if cached_rp is None:
        return True
    try:
        return cached_rp.can_fetch("*", url) and cached_rp.can_fetch("TrouveIdfPipeline", url)
    except Exception:
        return True


async def _resolve_commons_file(
    client: httpx.AsyncClient,
    sem: asyncio.Semaphore,
    title: str,
) -> str | None:
    if title.startswith("Category:"):
        cat_url = (
            "https://commons.wikimedia.org/w/api.php"
            f"?action=query&list=categorymembers&cmtitle={quote(title)}&cmtype=file&cmlimit=1&format=json"
        )
        try:
            async with sem:
                resp = await client.get(cat_url)
            if resp.status_code != 200:
                return None
            members = (resp.json().get("query") or {}).get("categorymembers") or []
            if not members:
                return None
            title = str(members[0].get("title") or "")
            if not title.startswith("File:"):
                return None
        except Exception:
            return None

    api_url = (
        "https://commons.wikimedia.org/w/api.php"
        f"?action=query&titles={quote(title)}&prop=imageinfo&iiprop=url|mime&iiurlwidth=800&format=json"
    )
    try:
        async with sem:
            resp = await client.get(api_url)
        if resp.status_code != 200:
            return None
        return parse_wikimedia_imageinfo_response(resp.json())
    except Exception:
        return None


async def _resolve_wikidata_image(
    client: httpx.AsyncClient,
    sem: asyncio.Semaphore,
    entity_id: str,
) -> str | None:
    if not re.match(r"^Q\d+$", entity_id):
        return None
    api_url = (
        "https://www.wikidata.org/w/api.php"
        f"?action=wbgetentities&ids={entity_id}&props=claims&format=json"
    )
    try:
        async with sem:
            resp = await client.get(api_url)
        if resp.status_code != 200:
            return None
        file_title = parse_wikidata_p18_filename(resp.json(), entity_id)
        if not file_title:
            return None
        return await _resolve_commons_file(client, sem, file_title)
    except Exception:
        return None


async def _verify_https_image(
    client: httpx.AsyncClient,
    sem: asyncio.Semaphore,
    http_url: str,
) -> str | None:
    """Attempt upgrading an http:// image URL to https:// and verify it serves an image."""
    https_url = "https://" + http_url[len("http://") :]
    try:
        async with sem:
            resp = await client.head(https_url, timeout=4.0)
        if 200 <= resp.status_code < 400:
            ctype = (resp.headers.get("content-type") or "").lower()
            if not ctype or ctype.startswith("image/"):
                return https_url
    except Exception:
        return None
    return None


async def _fetch_website_metadata(
    client: httpx.AsyncClient,
    sem: asyncio.Semaphore,
    url: str,
    shop_name: str,
    robots_cache: dict[str, RobotFileParser | None],
    robots_locks: dict[str, asyncio.Lock],
) -> dict[str, Any]:
    allowed = await _check_robots_allowed(client, url, robots_cache, robots_locks)
    if not allowed:
        return {
            "status": "robots_blocked",
            "og_image": None,
            "gallery_images": [],
            "instagram_images": [],
            "instagram_url": None,
            "fetched_at": utc_now_iso(),
        }

    try:
        async with sem:
            resp = await client.get(url)
        if resp.status_code >= 400:
            return {
                "status": f"http_{resp.status_code}",
                "og_image": None,
                "gallery_images": [],
                "instagram_images": [],
                "instagram_url": None,
                "fetched_at": utc_now_iso(),
            }
        ctype = (resp.headers.get("content-type") or "").lower()
        if ctype and "html" not in ctype and "xhtml" not in ctype:
            return {
                "status": "non_html",
                "og_image": None,
                "gallery_images": [],
                "instagram_images": [],
                "instagram_url": None,
                "fetched_at": utc_now_iso(),
            }
        final_url = str(resp.url)
        html_text = resp.text[:500_000]
        og_image, gallery_images, instagram_images = extract_images_from_html(html_text, final_url)
        instagram_url = extract_instagram_from_html(html_text, shop_name=shop_name)
        return {
            "status": "ok",
            "final_url": final_url,
            "og_image": og_image,
            "gallery_images": gallery_images,
            "instagram_images": instagram_images,
            "instagram_url": instagram_url,
            "fetched_at": utc_now_iso(),
        }
    except Exception as exc:
        return {
            "status": f"error:{type(exc).__name__}",
            "og_image": None,
            "gallery_images": [],
            "instagram_images": [],
            "instagram_url": None,
            "fetched_at": utc_now_iso(),
        }


def _collect_shop_wikimedia_keys(
    shop: Shop,
    image_hints_by_source: dict[tuple[str, str], dict[str, str]],
) -> tuple[str | None, str | None]:
    """Return (commons_title, wikidata_id) from intermediate source hints for a shop."""
    commons_title: str | None = None
    wikidata_id: str | None = None
    for ds in shop.dataSources:
        hints = image_hints_by_source.get((ds.source, ds.sourceId))
        if not hints:
            continue
        if not commons_title:
            commons_title = normalize_commons_title(hints.get("wikimedia_commons")) or normalize_commons_title(
                hints.get("image")
            )
        if not wikidata_id and hints.get("wikidata"):
            wd = hints["wikidata"].strip()
            if re.match(r"^Q\d+$", wd):
                wikidata_id = wd
    return commons_title, wikidata_id


def _iter_entry_raw_images(entry: dict[str, Any]) -> list[str]:
    urls: list[str] = []
    og_img = entry.get("og_image")
    if isinstance(og_img, str) and og_img:
        urls.append(og_img)
    for key in ("gallery_images", "instagram_images"):
        vals = entry.get(key)
        if isinstance(vals, list):
            for u in vals:
                if isinstance(u, str) and u:
                    urls.append(u)
    return urls


def _resolve_https_image(raw_url: str | None, upgrade_cache: dict[str, str | None]) -> str | None:
    if not isinstance(raw_url, str) or not raw_url:
        return None
    if raw_url.startswith("https://") and is_valid_public_image_url(raw_url, allow_http=False):
        return raw_url
    if raw_url.startswith("http://"):
        upgraded = upgrade_cache.get(raw_url)
        if upgraded and is_valid_public_image_url(upgraded, allow_http=False):
            return upgraded
    return None


async def _run_enrichment_async(
    shops: list[Shop],
    image_hints_by_source: dict[tuple[str, str], dict[str, str]],
    cache_data: dict[str, Any],
    refresh_enrichment: bool,
) -> tuple[dict[str, Any], dict[str, str | None]]:
    website_cache: dict[str, dict[str, Any]] = cache_data.setdefault("websites", {})
    wikimedia_cache: dict[str, dict[str, Any]] = cache_data.setdefault("wikimedia", {})
    upgrade_cache: dict[str, str | None] = cache_data.setdefault("https_upgrades", {})

    sem = asyncio.Semaphore(MAX_CONCURRENCY)
    robots_cache: dict[str, RobotFileParser | None] = {}
    robots_locks: dict[str, asyncio.Lock] = {}

    limits = httpx.Limits(max_connections=30, max_keepalive_connections=15)
    headers = {"User-Agent": ENRICH_USER_AGENT, "Accept": "text/html,application/xhtml+xml,application/json;q=0.9"}

    async with httpx.AsyncClient(
        timeout=REQUEST_TIMEOUT,
        headers=headers,
        follow_redirects=True,
        limits=limits,
    ) as client:
        # 1. Queue unique Wikimedia Commons & Wikidata resolutions
        wm_tasks: dict[str, asyncio.Task[str | None]] = {}
        wd_tasks: dict[str, asyncio.Task[str | None]] = {}
        for shop in shops:
            commons_title, wikidata_id = _collect_shop_wikimedia_keys(shop, image_hints_by_source)
            if commons_title:
                key = f"commons:{commons_title}"
                if (refresh_enrichment or key not in wikimedia_cache) and key not in wm_tasks:
                    wm_tasks[key] = asyncio.create_task(_resolve_commons_file(client, sem, commons_title))
            if wikidata_id:
                key = f"wikidata:{wikidata_id}"
                if (refresh_enrichment or key not in wikimedia_cache) and key not in wd_tasks:
                    wd_tasks[key] = asyncio.create_task(_resolve_wikidata_image(client, sem, wikidata_id))

        # 2. Queue unique website fetches
        web_tasks: dict[str, asyncio.Task[dict[str, Any]]] = {}
        for shop in shops:
            if not is_fetchable_website(shop.website):
                continue
            assert shop.website is not None
            if (refresh_enrichment or shop.website not in website_cache) and shop.website not in web_tasks:
                web_tasks[shop.website] = asyncio.create_task(
                    _fetch_website_metadata(client, sem, shop.website, shop.name, robots_cache, robots_locks)
                )

        if wm_tasks:
            results = await asyncio.gather(*wm_tasks.values())
            for k, url in zip(wm_tasks.keys(), results):
                wikimedia_cache[k] = {"url": url, "fetched_at": utc_now_iso()}

        if wd_tasks:
            results = await asyncio.gather(*wd_tasks.values())
            for k, url in zip(wd_tasks.keys(), results):
                wikimedia_cache[k] = {"url": url, "fetched_at": utc_now_iso()}

        if web_tasks:
            results = await asyncio.gather(*web_tasks.values())
            for url, entry in zip(web_tasks.keys(), results):
                website_cache[url] = entry

        # 3. Verify HTTPS upgrade for any http:// image URLs (og:image, gallery, embedded instagram)
        upgrade_tasks: dict[str, asyncio.Task[str | None]] = {}
        for entry in website_cache.values():
            for raw_img in _iter_entry_raw_images(entry):
                if raw_img.startswith("http://"):
                    if (refresh_enrichment or raw_img not in upgrade_cache) and raw_img not in upgrade_tasks:
                        upgrade_tasks[raw_img] = asyncio.create_task(_verify_https_image(client, sem, raw_img))

        if upgrade_tasks:
            up_results = await asyncio.gather(*upgrade_tasks.values())
            for raw_http, upgraded in zip(upgrade_tasks.keys(), up_results):
                upgrade_cache[raw_http] = upgraded

    return cache_data, upgrade_cache


def enrich_shops(
    shops: list[Shop],
    cache_dir: Path,
    image_hints_by_source: dict[tuple[str, str], dict[str, str]] | None = None,
    refresh_enrichment: bool = False,
) -> tuple[list[Shop], dict[str, Any]]:
    """Enrich shops with Wikimedia Commons/Wikidata photos and multi-photo official website + Instagram metadata."""
    hints_map = image_hints_by_source or {}
    cache_path = cache_dir / "enrichment_cache.json"
    if not refresh_enrichment and cache_path.exists():
        try:
            cache_data = json.loads(cache_path.read_text(encoding="utf-8"))
            if not isinstance(cache_data, dict):
                cache_data = {}
        except Exception:
            cache_data = {}
    else:
        cache_data = {}

    if cache_data.get("version") != ENRICHMENT_CACHE_VERSION:
        # Bump schema version cleanly: re-scan websites for gallery & embedded Instagram photos
        cache_data["websites"] = {}
        cache_data["version"] = ENRICHMENT_CACHE_VERSION

    cache_data, upgrade_cache = asyncio.run(
        _run_enrichment_async(shops, hints_map, cache_data, refresh_enrichment=refresh_enrichment)
    )

    cache_path.parent.mkdir(parents=True, exist_ok=True)
    cache_path.write_text(
        json.dumps(cache_data, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )

    website_cache: dict[str, dict[str, Any]] = cache_data.get("websites", {})
    wikimedia_cache: dict[str, dict[str, Any]] = cache_data.get("wikimedia", {})

    # Pre-resolve candidate website & embedded Instagram images per shop to detect >15-shop generic images
    candidate_shop_media: dict[str, tuple[str, str | None, list[str], list[str]]] = {}
    img_shop_counts: Counter[str] = Counter()
    key_to_sample_url: dict[str, str] = {}

    for shop in shops:
        if not shop.website or shop.website not in website_cache:
            continue
        entry = website_cache[shop.website]
        final_url = str(entry.get("final_url") or shop.website)
        domain = urlparse(final_url).netloc.lower().removeprefix("www.")

        og_https = _resolve_https_image(entry.get("og_image"), upgrade_cache)
        gallery_https = [
            resolved
            for raw in (entry.get("gallery_images") or [])
            if (resolved := _resolve_https_image(raw, upgrade_cache)) is not None
        ][:MAX_GALLERY_IMAGES_PER_SHOP]
        ig_https = [
            resolved
            for raw in (entry.get("instagram_images") or [])
            if (resolved := _resolve_https_image(raw, upgrade_cache)) is not None
        ][:MAX_INSTAGRAM_IMAGES_PER_SHOP]

        candidate_shop_media[shop.id] = (domain, og_https, gallery_https, ig_https)

        shop_keys: set[str] = set()
        for url in ([og_https] if og_https else []) + gallery_https + ig_https:
            dkey = normalize_image_dedup_key(url)
            shop_keys.add(dkey)
            key_to_sample_url.setdefault(dkey, url)
        for dkey in shop_keys:
            img_shop_counts[dkey] += 1

    rejected_generic_keys = {
        dkey for dkey, cnt in img_shop_counts.items() if cnt > MAX_SHOPS_PER_SHARED_IMAGE
    }
    rejected_generic_urls = sorted({key_to_sample_url[k] for k in rejected_generic_keys if k in key_to_sample_url})

    enriched_shops: list[Shop] = []
    added_instagram_count = 0
    added_wikimedia_images = 0
    added_website_images = 0
    added_website_gallery_images = 0
    added_instagram_images = 0

    for shop in shops:
        new_images = list(shop.images)
        seen_keys = {normalize_image_dedup_key(img.url) for img in new_images}

        # Source 1: Wikimedia Commons / Wikidata
        commons_title, wikidata_id = _collect_shop_wikimedia_keys(shop, hints_map)
        for key in (
            f"commons:{commons_title}" if commons_title else None,
            f"wikidata:{wikidata_id}" if wikidata_id else None,
        ):
            if not key:
                continue
            wm_url = (wikimedia_cache.get(key) or {}).get("url")
            if isinstance(wm_url, str) and is_valid_public_image_url(wm_url):
                wm_dkey = normalize_image_dedup_key(wm_url)
                if wm_dkey not in seen_keys:
                    seen_keys.add(wm_dkey)
                    new_images.append(
                        ShopImage(
                            url=wm_url,
                            source="wikimedia_commons",
                            imageType="exterior",
                            attribution="Wikimedia Commons",
                        )
                    )
                    added_wikimedia_images += 1
                    break

        # Source 2: Official shop website og:image, gallery photos, embedded Instagram photos & profile link
        new_instagram = shop.instagramUrl
        if shop.website and shop.website in website_cache:
            entry = website_cache[shop.website]
            if not new_instagram and entry.get("instagram_url"):
                ig = normalize_instagram_url(str(entry["instagram_url"]))
                if ig:
                    new_instagram = ig
                    added_instagram_count += 1

            media = candidate_shop_media.get(shop.id)
            if media:
                domain, og_https, gallery_https, ig_https = media
                if og_https:
                    og_dkey = normalize_image_dedup_key(og_https)
                    if og_dkey not in rejected_generic_keys and og_dkey not in seen_keys:
                        seen_keys.add(og_dkey)
                        new_images.append(
                            ShopImage(
                                url=og_https,
                                source="official_website",
                                imageType="other",
                                attribution=f"Site officiel — {domain}",
                            )
                        )
                        added_website_images += 1

                for g_url in gallery_https:
                    g_dkey = normalize_image_dedup_key(g_url)
                    if g_dkey not in rejected_generic_keys and g_dkey not in seen_keys:
                        seen_keys.add(g_dkey)
                        new_images.append(
                            ShopImage(
                                url=g_url,
                                source="official_website",
                                imageType="other",
                                attribution=f"Site officiel — {domain}",
                            )
                        )
                        added_website_images += 1
                        added_website_gallery_images += 1

                for ig_url in ig_https:
                    ig_dkey = normalize_image_dedup_key(ig_url)
                    if ig_dkey not in rejected_generic_keys and ig_dkey not in seen_keys:
                        seen_keys.add(ig_dkey)
                        new_images.append(
                            ShopImage(
                                url=ig_url,
                                source="instagram",
                                imageType="products",
                                attribution=f"Instagram via {domain}",
                            )
                        )
                        added_instagram_images += 1

        # Enforce strict canonical ordering (non-Instagram first, Instagram after) and max 6 total images
        sorted_images = sort_shop_images(new_images)[:MAX_TOTAL_IMAGES_PER_SHOP]

        if sorted_images != shop.images or new_instagram != shop.instagramUrl:
            enriched_shops.append(
                shop.model_copy(update={"images": sorted_images, "instagramUrl": new_instagram})
            )
        else:
            enriched_shops.append(shop)

    stats = {
        "cacheVersion": ENRICHMENT_CACHE_VERSION,
        "uniqueWebsitesFetchedOrCached": len(website_cache),
        "websitesOk": sum(1 for e in website_cache.values() if e.get("status") == "ok"),
        "websitesRobotsBlocked": sum(1 for e in website_cache.values() if e.get("status") == "robots_blocked"),
        "websitesErrored": sum(
            1 for e in website_cache.values() if e.get("status") not in {"ok", "robots_blocked"}
        ),
        "addedInstagramFromWebsites": added_instagram_count,
        "addedWikimediaImages": added_wikimedia_images,
        "addedWebsiteImages": added_website_images,
        "addedWebsiteGalleryImages": added_website_gallery_images,
        "addedInstagramImages": added_instagram_images,
        "rejectedGenericBannerUrls": rejected_generic_urls,
    }
    return enriched_shops, stats
