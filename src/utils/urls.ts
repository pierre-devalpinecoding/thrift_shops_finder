import type { Shop } from '../types/shop';

const BASE = import.meta.env.BASE_URL ?? '/';

function ensureTrailingSlash(base: string): string {
  return base.endsWith('/') ? base : `${base}/`;
}

export function getCatalogueUrl(): string {
  return `${ensureTrailingSlash(BASE)}data/shops.json`;
}

export function resolveAssetUrl(path: string): string {
  if (!path) return path;
  if (/^(https?:|data:|blob:)/i.test(path)) {
    return path;
  }
  const cleanPath = path.replace(/^\/+/, '');
  return `${ensureTrailingSlash(BASE)}${cleanPath}`;
}

export function buildGoogleMapsUrl(shop: Pick<Shop, 'googleMapsUrl' | 'latitude' | 'longitude' | 'name' | 'address' | 'city'>): string {
  if (shop.googleMapsUrl) {
    return shop.googleMapsUrl;
  }
  const query = shop.address && shop.city
    ? encodeURIComponent(`${shop.name}, ${shop.address}, ${shop.city}`)
    : `${shop.latitude},${shop.longitude}`;
  return `https://www.google.com/maps/search/?api=1&query=${query}`;
}

export function buildAppleMapsUrl(shop: Pick<Shop, 'latitude' | 'longitude' | 'name'>): string {
  const label = encodeURIComponent(shop.name);
  return `https://maps.apple.com/?ll=${shop.latitude},${shop.longitude}&q=${label}`;
}

export function formatTelHref(phone: string): string {
  const cleaned = phone.replace(/[^\d+]/g, '');
  return `tel:${cleaned}`;
}
