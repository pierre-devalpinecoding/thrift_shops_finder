import type {
  ProductCategory,
  Shop,
  ShopDepartment,
  ShopType,
  UserShopState,
} from '../types/shop';
import { calculateDistanceMeters } from './distance';
import { evaluateOpeningHours, type OpenStatus } from './openingHours';

export interface MapBounds {
  south: number;
  west: number;
  north: number;
  east: number;
}

export interface ShopFilterCriteria {
  query: string;
  categories: ProductCategory[];
  shopTypes: ShopType[];
  departments: ShopDepartment[];
  openNow: boolean;
  onlyFavorites: boolean;
  onlyVisited: boolean;
  maxDistanceKm: number | null;
  mapBounds: MapBounds | null;
}

export interface ShopWithMeta {
  shop: Shop;
  distanceMeters: number | null;
  openStatus: OpenStatus;
}

export interface FilterShopsOptions {
  userPosition: { lat: number; lng: number } | null;
  referencePosition?: { lat: number; lng: number } | null;
  userShopStates: Record<string, UserShopState>;
  now?: Date;
}

function normalizeSearchText(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/['’\-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function countActiveFilters(criteria: ShopFilterCriteria): number {
  let count = 0;
  count += criteria.categories.length;
  count += criteria.shopTypes.length;
  count += criteria.departments.length;
  if (criteria.openNow) count += 1;
  if (criteria.onlyFavorites) count += 1;
  if (criteria.onlyVisited) count += 1;
  if (criteria.maxDistanceKm !== null) count += 1;
  if (criteria.mapBounds !== null) count += 1;
  return count;
}

/**
 * Pure filter & sort pipeline used by useShopFilters and unit tests.
 */
export function filterShops(
  shops: readonly Shop[],
  criteria: ShopFilterCriteria,
  options: FilterShopsOptions
): ShopWithMeta[] {
  const normalizedQuery = normalizeSearchText(criteria.query);
  const categorySet = new Set(criteria.categories);
  const shopTypeSet = new Set(criteria.shopTypes);
  const departmentSet = new Set(criteria.departments);
  const now = options.now ?? new Date();
  const distanceOrigin = options.userPosition ?? options.referencePosition ?? null;

  const results: ShopWithMeta[] = [];

  for (const shop of shops) {
    if (categorySet.size > 0 && !shop.categories.some((c) => categorySet.has(c))) {
      continue;
    }

    if (shopTypeSet.size > 0 && !shopTypeSet.has(shop.shopType)) {
      continue;
    }

    if (departmentSet.size > 0 && !departmentSet.has(shop.department)) {
      continue;
    }

    if (criteria.mapBounds) {
      const { south, west, north, east } = criteria.mapBounds;
      if (
        shop.latitude < south ||
        shop.latitude > north ||
        shop.longitude < west ||
        shop.longitude > east
      ) {
        continue;
      }
    }

    const userState = options.userShopStates[shop.id];
    if (criteria.onlyFavorites && !userState?.isFavorite) {
      continue;
    }
    if (criteria.onlyVisited && !userState?.isVisited) {
      continue;
    }

    if (normalizedQuery) {
      const searchable = normalizeSearchText(
        [
          shop.name,
          shop.city ?? '',
          shop.postalCode ?? '',
          shop.address ?? '',
          shop.description ?? '',
        ].join(' ')
      );
      if (!searchable.includes(normalizedQuery)) {
        continue;
      }
    }

    const distanceMeters = distanceOrigin
      ? calculateDistanceMeters(
          distanceOrigin.lat,
          distanceOrigin.lng,
          shop.latitude,
          shop.longitude
        )
      : null;

    if (
      criteria.maxDistanceKm !== null &&
      options.userPosition !== null &&
      (distanceMeters === null || distanceMeters > criteria.maxDistanceKm * 1000)
    ) {
      continue;
    }

    const openStatus = evaluateOpeningHours(shop.openingHours, now);
    if (criteria.openNow && openStatus !== 'open') {
      continue;
    }

    results.push({ shop, distanceMeters, openStatus });
  }

  results.sort((a, b) => {
    if (a.distanceMeters !== null && b.distanceMeters !== null) {
      return a.distanceMeters - b.distanceMeters;
    }
    return a.shop.name.localeCompare(b.shop.name, 'fr', { sensitivity: 'base' });
  });

  return results;
}
