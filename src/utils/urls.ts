import {
  FALLBACK_REGIONS,
  normalizeRegionId,
  type RegionConfig,
  type RegionId,
} from '../types/region';
import type { Shop } from '../types/shop';

const BASE = import.meta.env.BASE_URL ?? '/';

function ensureTrailingSlash(base: string): string {
  return base.endsWith('/') ? base : `${base}/`;
}

export function getRegionsManifestUrl(): string {
  return `${ensureTrailingSlash(BASE)}data/regions.json`;
}

export function getCatalogueUrl(region: Pick<RegionConfig, 'dataFile'>): string {
  const cleanFile = region.dataFile.replace(/^\/+/, '');
  return `${ensureTrailingSlash(BASE)}${cleanFile}`;
}

export function resolveAssetUrl(path: string): string {
  if (!path) return path;
  if (/^(https?:|data:|blob:)/i.test(path)) {
    return path;
  }
  const cleanPath = path.replace(/^\/+/, '');
  return `${ensureTrailingSlash(BASE)}${cleanPath}`;
}

export function buildGoogleMapsUrl(
  shop: Pick<Shop, 'googleMapsUrl' | 'latitude' | 'longitude' | 'name' | 'address' | 'city'>
): string {
  if (shop.googleMapsUrl) {
    return shop.googleMapsUrl;
  }
  const query =
    shop.address && shop.city
      ? encodeURIComponent(`${shop.name}, ${shop.address}, ${shop.city}`)
      : `${shop.latitude},${shop.longitude}`;
  return `https://www.google.com/maps/search/?api=1&query=${query}`;
}

export function buildAppleMapsUrl(
  shop: Pick<Shop, 'latitude' | 'longitude' | 'name'>
): string {
  const label = encodeURIComponent(shop.name);
  return `https://maps.apple.com/?ll=${shop.latitude},${shop.longitude}&q=${label}`;
}

export function formatTelHref(phone: string): string {
  const cleaned = phone.replace(/[^\d+]/g, '');
  return `tel:${cleaned}`;
}

export function getRegionIdFromUrl(
  regions: readonly RegionConfig[] = FALLBACK_REGIONS
): RegionId | null {
  if (typeof window === 'undefined') return null;
  const raw = new URLSearchParams(window.location.search).get('region');
  return normalizeRegionId(raw, regions);
}

export function getShopIdFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  const raw = new URLSearchParams(window.location.search).get('shop');
  const trimmed = raw?.trim();
  return trimmed ? trimmed : null;
}

export function buildShopShareUrl(shopId: string, regionId: RegionId): string {
  const query = `?region=${encodeURIComponent(regionId)}&shop=${encodeURIComponent(shopId)}`;
  if (typeof window === 'undefined') {
    return query;
  }
  return `${window.location.origin}${window.location.pathname}${query}`;
}

export function syncShopIdToUrl(shopId: string | null, regionId?: RegionId): void {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  const currentShop = url.searchParams.get('shop');
  const currentRegion = url.searchParams.get('region');
  let changed = false;

  if (shopId) {
    if (currentShop !== shopId) {
      url.searchParams.set('shop', shopId);
      changed = true;
    }
    if (regionId && currentRegion !== regionId) {
      url.searchParams.set('region', regionId);
      changed = true;
    }
  } else {
    if (currentShop !== null) {
      url.searchParams.delete('shop');
      changed = true;
    }
    if (regionId && currentRegion !== null && currentRegion !== regionId) {
      url.searchParams.set('region', regionId);
      changed = true;
    }
  }

  if (!changed) return;
  window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
}
