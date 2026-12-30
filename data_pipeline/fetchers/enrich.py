"""Polite, cached async enrichment for public Wikimedia/Wikidata & official website metadata.

Strictly compliant:
- NEVER scrapes Instagram (only extracts public <a href="...instagram.com/..."> links from shop websites).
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
from urllib.parse import quote, urljoin, urlparse
from urllib.robotparser import RobotFileParser

import httpx

from data_pipeline.fetchers.common import utc_now_iso
from data_pipeline.models import Shop, ShopImage
from data_pipeline.transform.normalize import normalize_instagram_url, strip_accents

ENRICH_USER_AGENT = "TrouveIdfPipeline/1.0 (+https://github.com/trouve-idf; public-metadata-enrichment)"
REQUEST_TIMEOUT = 5.5
ROBOTS_TIMEOUT = 3.0
MAX_CONCURRENCY = 20
MAX_SHOPS_PER_SHARED_IMAGE = 15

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

META_IMAGE_KEYS_ORDER: dict[str, int] = {
    "og:image:secure_url": 0,
    "og:image": 1,
    "og:image:url": 2,
    "twitter:image": 3,
    "twitter:image:src": 4,
}


class _MetaAndLinkParser(HTMLParser):
    """Lightweight HTML parser extracting meta image tags and Instagram anchor hrefs."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.meta_images: list[tuple[int, str]] = []
        self.instagram_hrefs: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        tag_low = tag.lower()
        attr_map = {k.lower(): (v or "").strip() for k, v in attrs if k}
        if tag_low == "meta":
            key = (attr_map.get("property") or attr_map.get("name") or "").lower()
            content = attr_map.get("content") or ""
            if key in META_IMAGE_KEYS_ORDER and content:
                self.meta_images.append((META_IMAGE_KEYS_ORDER[key], content))
        elif tag_low == "a":
            href = attr_map.get("href") or ""
            if "instagram.com" in href.lower():
                self.instagram_hrefs.append(href)


def is_fetchable_website(url: str | None) -> bool:
    if not url or not url.startswith(("http://", "https://")):
        return False
    host = urlparse(url).netloc.lower().split(":")[0].removeprefix("www.")
    if not host or "." not in host:
        return False
    return not any(host == d or host.endswith(f".{d}") for d in SKIP_WEBSITE_DOMAINS)


def is_valid_public_image_url(url: str | None, *, allow_http: bool = False) -> bool:
    """Validate that an image URL is public, non-data, non-SVG/ICO/GIF, and not a tracker/favicon."""
    if not url:
        return False
    s = url.strip()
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
    parsed = urlparse(s)
    if not parsed.netloc or "." not in parsed.netloc:
        return False
    return True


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


def extract_image_from_html(html_text: str, base_url: str) -> str | None:
    """Extract and resolve og:image / twitter:image from HTML, rejecting bad/tracker URLs."""
    parser = _MetaAndLinkParser()
    try:
        parser.feed(html_text)
        parser.close()
    except Exception:
        return None

    if not parser.meta_images:
        return None

    parser.meta_images.sort(key=lambda item: item[0])
    for _, raw_content in parser.meta_images:
        raw = raw_content.strip()
        if not raw or raw.lower().startswith(("data:", "blob:", "javascript:")):
            continue
        resolved = urljoin(base_url, raw)
        if is_valid_public_image_url(resolved, allow_http=True):
            return resolved
    return None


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
        return {"status": "robots_blocked", "og_image": None, "instagram_url": None, "fetched_at": utc_now_iso()}

    try:
        async with sem:
            resp = await client.get(url)
        if resp.status_code >= 400:
            return {
                "status": f"http_{resp.status_code}",
                "og_image": None,
                "instagram_url": None,
                "fetched_at": utc_now_iso(),
            }
        ctype = (resp.headers.get("content-type") or "").lower()
        if ctype and "html" not in ctype and "xhtml" not in ctype:
            return {
                "status": "non_html",
                "og_image": None,
                "instagram_url": None,
                "fetched_at": utc_now_iso(),
            }
        final_url = str(resp.url)
        html_text = resp.text[:500_000]
        og_image = extract_image_from_html(html_text, final_url)
        instagram_url = extract_instagram_from_html(html_text, shop_name=shop_name)
        return {
            "status": "ok",
            "final_url": final_url,
            "og_image": og_image,
            "instagram_url": instagram_url,
            "fetched_at": utc_now_iso(),
        }
    except Exception as exc:
        return {
            "status": f"error:{type(exc).__name__}",
            "og_image": None,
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

        # 3. Verify HTTPS upgrade for any http:// og:image URLs
        upgrade_tasks: dict[str, asyncio.Task[str | None]] = {}
        for entry in website_cache.values():
            og_img = entry.get("og_image")
            if isinstance(og_img, str) and og_img.startswith("http://"):
                if (refresh_enrichment or og_img not in upgrade_cache) and og_img not in upgrade_tasks:
                    upgrade_tasks[og_img] = asyncio.create_task(_verify_https_image(client, sem, og_img))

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
    """Enrich shops with Wikimedia Commons/Wikidata photos and official website og:image + Instagram."""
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

    # Pre-resolve candidate website og:image per shop to detect >15-shop generic banners
    candidate_web_images: dict[str, tuple[str, str]] = {}
    img_shop_counts: Counter[str] = Counter()

    for shop in shops:
        if not shop.website or shop.website not in website_cache:
            continue
        entry = website_cache[shop.website]
        raw_img = entry.get("og_image")
        if not isinstance(raw_img, str) or not raw_img:
            continue
        final_img: str | None = None
        if raw_img.startswith("https://") and is_valid_public_image_url(raw_img, allow_http=False):
            final_img = raw_img
        elif raw_img.startswith("http://"):
            upgraded = upgrade_cache.get(raw_img)
            if upgraded and is_valid_public_image_url(upgraded, allow_http=False):
                final_img = upgraded
        if final_img:
            final_url = str(entry.get("final_url") or shop.website)
            domain = urlparse(final_url).netloc.lower().removeprefix("www.")
            candidate_web_images[shop.id] = (final_img, domain)
            img_shop_counts[final_img] += 1

    rejected_generic_urls = {
        url for url, cnt in img_shop_counts.items() if cnt > MAX_SHOPS_PER_SHARED_IMAGE
    }

    enriched_shops: list[Shop] = []
    added_instagram_count = 0
    added_wikimedia_images = 0
    added_website_images = 0

    for shop in shops:
        new_images = list(shop.images)
        seen_urls = {img.url for img in new_images}

        # Source 1: Wikimedia Commons / Wikidata
        commons_title, wikidata_id = _collect_shop_wikimedia_keys(shop, hints_map)
        for key in (
            f"commons:{commons_title}" if commons_title else None,
            f"wikidata:{wikidata_id}" if wikidata_id else None,
        ):
            if not key:
                continue
            wm_url = (wikimedia_cache.get(key) or {}).get("url")
            if isinstance(wm_url, str) and wm_url not in seen_urls and is_valid_public_image_url(wm_url):
                seen_urls.add(wm_url)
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

        # Source 2: Official shop website og:image & Instagram
        new_instagram = shop.instagramUrl
        if shop.website and shop.website in website_cache:
            entry = website_cache[shop.website]
            if not new_instagram and entry.get("instagram_url"):
                ig = normalize_instagram_url(str(entry["instagram_url"]))
                if ig:
                    new_instagram = ig
                    added_instagram_count += 1

            cand = candidate_web_images.get(shop.id)
            if cand:
                img_url, domain = cand
                if img_url not in rejected_generic_urls and img_url not in seen_urls:
                    seen_urls.add(img_url)
                    new_images.append(
                        ShopImage(
                            url=img_url,
                            source="official_website",
                            imageType="other",
                            attribution=f"Site officiel — {domain}",
                        )
                    )
                    added_website_images += 1

        if new_images != shop.images or new_instagram != shop.instagramUrl:
            enriched_shops.append(
                shop.model_copy(update={"images": new_images, "instagramUrl": new_instagram})
            )
        else:
            enriched_shops.append(shop)

    stats = {
        "uniqueWebsitesFetchedOrCached": len(website_cache),
        "websitesOk": sum(1 for e in website_cache.values() if e.get("status") == "ok"),
        "websitesRobotsBlocked": sum(1 for e in website_cache.values() if e.get("status") == "robots_blocked"),
        "websitesErrored": sum(
            1 for e in website_cache.values() if e.get("status") not in {"ok", "robots_blocked"}
        ),
        "addedInstagramFromWebsites": added_instagram_count,
        "addedWikimediaImages": added_wikimedia_images,
        "addedWebsiteImages": added_website_images,
        "rejectedGenericBannerUrls": sorted(rejected_generic_urls),
    }
    return enriched_shops, stats
