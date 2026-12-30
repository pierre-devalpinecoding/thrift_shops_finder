export type RegionId = 'idf' | 'geneva' | 'lausanne';

export type RegionSelectionMode = 'auto' | 'manual';

export interface RegionBounds {
  south: number;
  north: number;
  west: number;
  east: number;
}

export interface RegionConfig {
  id: RegionId;
  name: string;
  shortName: string;
  countryLabel: string;
  dataFile: string;
  center: [number, number];
  defaultZoom: number;
  bounds: RegionBounds;
  timezone: string;
  subregionLabel: string;
}

export const DEFAULT_REGION_ID: RegionId = 'idf';

export const REGIONS: readonly RegionConfig[] = [
  {
    id: 'idf',
    name: 'Paris & Île-de-France',
    shortName: 'Paris & IDF',
    countryLabel: 'France',
    dataFile: 'data/shops.json',
    center: [48.8566, 2.3522],
    defaultZoom: 12,
    bounds: {
      south: 48.1,
      north: 49.25,
      west: 1.4,
      east: 3.6,
    },
    timezone: 'Europe/Paris',
    subregionLabel: 'Département',
  },
  {
    id: 'geneva',
    name: 'Genève & alentours',
    shortName: 'Genève',
    countryLabel: 'Suisse / Grand Genève',
    dataFile: 'data/shops-geneva.json',
    center: [46.2044, 6.1432],
    defaultZoom: 13,
    bounds: {
      south: 46.08,
      north: 46.375,
      west: 5.95,
      east: 6.325,
    },
    timezone: 'Europe/Zurich',
    subregionLabel: 'Canton / Département',
  },
  {
    id: 'lausanne',
    name: 'Lausanne & Arc lémanique',
    shortName: 'Lausanne',
    countryLabel: 'Suisse (Vaud)',
    dataFile: 'data/shops-lausanne.json',
    center: [46.5197, 6.6323],
    defaultZoom: 13,
    bounds: {
      south: 46.375,
      north: 46.72,
      west: 6.325,
      east: 6.96,
    },
    timezone: 'Europe/Zurich',
    subregionLabel: 'Canton',
  },
] as const;

export const REGION_MAP: Record<RegionId, RegionConfig> = Object.fromEntries(
  REGIONS.map((region) => [region.id, region])
) as Record<RegionId, RegionConfig>;

export function isRegionId(value: string | null | undefined): value is RegionId {
  return value === 'idf' || value === 'geneva' || value === 'lausanne';
}

export const SUBREGION_LABELS: Record<string, string> = {
  '75': 'Paris',
  '77': 'Seine-et-Marne',
  '78': 'Yvelines',
  '91': 'Essonne',
  '92': 'Hauts-de-Seine',
  '93': 'Seine-Saint-Denis',
  '94': 'Val-de-Marne',
  '95': "Val-d'Oise",
  GE: 'Genève',
  VD: 'Vaud',
  '01': 'Ain (Pays de Gex)',
  '74': 'Haute-Savoie (Grand Genève)',
};

export function getSubregionLabel(code: string): string {
  return SUBREGION_LABELS[code] ?? code;
}

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

const MAX_NEARBY_REGION_KM = 80;

/**
 * Determine which supported dataset best matches a GPS coordinate.
 * 1. Exact region bounding box match.
 * 2. Nearest region center within 80 km (for nearby border towns).
 * 3. Returns null when outside all supported areas.
 */
export function detectRegionFromPosition(lat: number, lng: number): RegionId | null {
  for (const region of REGIONS) {
    const { south, north, west, east } = region.bounds;
    if (lat >= south && lat <= north && lng >= west && lng <= east) {
      return region.id;
    }
  }

  let closestId: RegionId | null = null;
  let closestKm = Infinity;
  for (const region of REGIONS) {
    const km = haversineKm(lat, lng, region.center[0], region.center[1]);
    if (km < closestKm) {
      closestKm = km;
      closestId = region.id;
    }
  }

  return closestKm <= MAX_NEARBY_REGION_KM ? closestId : null;
}
