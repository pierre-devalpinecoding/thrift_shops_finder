import type { ShopImage } from '../types/shop';

const RESERVED_INSTAGRAM_SEGMENTS = new Set([
  'p',
  'reel',
  'reels',
  'tv',
  'stories',
  'explore',
  'accounts',
  'direct',
  'about',
  'legal',
  'developer',
  'share',
]);

function isInstagramImage(image: ShopImage): boolean {
  return image.source.trim().toLowerCase() === 'instagram';
}

/**
 * Orders shop images so non-Instagram pictures (official website, local archives,
 * Wikimedia Commons, OSM, etc.) come first while preserving their relative order,
 * followed by Instagram pictures in their original order.
 */
export function orderShopImages(images: readonly ShopImage[]): ShopImage[] {
  if (!Array.isArray(images) || images.length === 0) {
    return [];
  }

  const primary: ShopImage[] = [];
  const instagram: ShopImage[] = [];

  for (const img of images) {
    if (!img || typeof img.url !== 'string' || img.url.trim().length === 0) {
      continue;
    }
    if (isInstagramImage(img)) {
      instagram.push(img);
    } else {
      primary.push(img);
    }
  }

  return [...primary, ...instagram];
}

/**
 * Returns the default thumbnail image for a shop (first non-Instagram image,
 * or the first Instagram image if no other images exist).
 */
export function getDefaultShopImage(images: readonly ShopImage[]): ShopImage | null {
  return orderShopImages(images)[0] ?? null;
}

/**
 * Extracts a normalized "@handle" from an Instagram profile URL, or returns null
 * if the URL is missing, invalid, or does not point to a profile.
 */
export function extractInstagramHandle(instagramUrl: string | null | undefined): string | null {
  if (!instagramUrl) return null;
  const trimmed = instagramUrl.trim();
  if (!trimmed) return null;

  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  if (host !== 'instagram.com' && !host.endsWith('.instagram.com')) {
    return null;
  }

  const segments = parsed.pathname
    .split('/')
    .map((segment) => segment.trim())
    .filter(Boolean);

  if (segments.length === 0) {
    return null;
  }

  const rawHandle = segments[0].replace(/^@+/, '');
  if (!rawHandle || RESERVED_INSTAGRAM_SEGMENTS.has(rawHandle.toLowerCase())) {
    return null;
  }

  return `@${rawHandle}`;
}
