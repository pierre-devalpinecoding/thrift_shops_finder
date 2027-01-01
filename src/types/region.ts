export type RegionId = string;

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
  country?: 'FR' | 'CH' | string;
  countryLabel: string;
  dataFile: string;
  center: [number, number];
  defaultZoom: number;
  bounds: RegionBounds;
  timezone: string;
  subregionLabel: string;
  shopCount?: number;
}

export interface RegionsManifest {
  schemaVersion: '1.0.0';
  generatedAt: string;
  defaultRegionId: RegionId;
  regions: RegionConfig[];
}

export const DEFAULT_REGION_ID: RegionId = 'paris';

/** Backward-compatible aliases (e.g. legacy 'idf' -> 'paris'). */
const LEGACY_REGION_ALIASES: Record<string, RegionId> = {
  idf: 'paris',
};

export const FALLBACK_REGIONS: readonly RegionConfig[] = [
  {
    id: 'paris',
    name: 'Paris et Île-de-France',
    shortName: 'Paris',
    country: 'FR',
    countryLabel: 'France',
    dataFile: 'data/shops-paris.json',
    center: [48.8566, 2.3522],
    defaultZoom: 12,
    bounds: { south: 48.1, north: 49.25, west: 1.4, east: 3.6 },
    timezone: 'Europe/Paris',
    subregionLabel: 'Département',
  },
  {
    id: 'lyon',
    name: 'Lyon et Grand Lyon',
    shortName: 'Lyon',
    country: 'FR',
    countryLabel: 'France',
    dataFile: 'data/shops-lyon.json',
    center: [45.764, 4.8357],
    defaultZoom: 13,
    bounds: { south: 45.55, north: 45.95, west: 4.6, east: 5.15 },
    timezone: 'Europe/Paris',
    subregionLabel: 'Département',
  },
  {
    id: 'marseille',
    name: 'Marseille et Aix-en-Provence',
    shortName: 'Marseille',
    country: 'FR',
    countryLabel: 'France',
    dataFile: 'data/shops-marseille.json',
    center: [43.2965, 5.3698],
    defaultZoom: 12,
    bounds: { south: 43.16, north: 43.62, west: 5.15, east: 5.68 },
    timezone: 'Europe/Paris',
    subregionLabel: 'Département',
  },
  {
    id: 'bordeaux',
    name: 'Bordeaux Métropole',
    shortName: 'Bordeaux',
    country: 'FR',
    countryLabel: 'France',
    dataFile: 'data/shops-bordeaux.json',
    center: [44.8378, -0.5792],
    defaultZoom: 13,
    bounds: { south: 44.7, north: 44.98, west: -0.78, east: -0.38 },
    timezone: 'Europe/Paris',
    subregionLabel: 'Département',
  },
  {
    id: 'toulouse',
    name: 'Toulouse et alentours',
    shortName: 'Toulouse',
    country: 'FR',
    countryLabel: 'France',
    dataFile: 'data/shops-toulouse.json',
    center: [43.6047, 1.4442],
    defaultZoom: 13,
    bounds: { south: 43.46, north: 43.75, west: 1.24, east: 1.66 },
    timezone: 'Europe/Paris',
    subregionLabel: 'Département',
  },
  {
    id: 'lille',
    name: 'Lille Métropole',
    shortName: 'Lille',
    country: 'FR',
    countryLabel: 'France',
    dataFile: 'data/shops-lille.json',
    center: [50.6292, 3.0573],
    defaultZoom: 13,
    bounds: { south: 50.48, north: 50.79, west: 2.84, east: 3.28 },
    timezone: 'Europe/Paris',
    subregionLabel: 'Département',
  },
  {
    id: 'nantes',
    name: 'Nantes et alentours',
    shortName: 'Nantes',
    country: 'FR',
    countryLabel: 'France',
    dataFile: 'data/shops-nantes.json',
    center: [47.2184, -1.5536],
    defaultZoom: 13,
    bounds: { south: 47.08, north: 47.36, west: -1.78, east: -1.34 },
    timezone: 'Europe/Paris',
    subregionLabel: 'Département',
  },
  {
    id: 'strasbourg',
    name: 'Strasbourg et Eurométropole',
    shortName: 'Strasbourg',
    country: 'FR',
    countryLabel: 'France',
    dataFile: 'data/shops-strasbourg.json',
    center: [48.5734, 7.7521],
    defaultZoom: 13,
    bounds: { south: 48.45, north: 48.7, west: 7.55, east: 7.86 },
    timezone: 'Europe/Paris',
    subregionLabel: 'Département',
  },
  {
    id: 'montpellier',
    name: 'Montpellier et alentours',
    shortName: 'Montpellier',
    country: 'FR',
    countryLabel: 'France',
    dataFile: 'data/shops-montpellier.json',
    center: [43.6108, 3.8767],
    defaultZoom: 13,
    bounds: { south: 43.48, north: 43.74, west: 3.68, east: 4.08 },
    timezone: 'Europe/Paris',
    subregionLabel: 'Département',
  },
  {
    id: 'nice',
    name: 'Nice et Côte d’Azur',
    shortName: 'Nice',
    country: 'FR',
    countryLabel: 'France',
    dataFile: 'data/shops-nice.json',
    center: [43.7102, 7.262],
    defaultZoom: 12,
    bounds: { south: 43.52, north: 43.82, west: 6.95, east: 7.52 },
    timezone: 'Europe/Paris',
    subregionLabel: 'Département',
  },
  {
    id: 'rennes',
    name: 'Rennes et alentours',
    shortName: 'Rennes',
    country: 'FR',
    countryLabel: 'France',
    dataFile: 'data/shops-rennes.json',
    center: [48.1173, -1.6778],
    defaultZoom: 13,
    bounds: { south: 47.98, north: 48.24, west: -1.88, east: -1.48 },
    timezone: 'Europe/Paris',
    subregionLabel: 'Département',
  },
  {
    id: 'grenoble',
    name: 'Grenoble et alentours',
    shortName: 'Grenoble',
    country: 'FR',
    countryLabel: 'France',
    dataFile: 'data/shops-grenoble.json',
    center: [45.1885, 5.7245],
    defaultZoom: 13,
    bounds: { south: 45.05, north: 45.32, west: 5.55, east: 5.92 },
    timezone: 'Europe/Paris',
    subregionLabel: 'Département',
  },
  {
    id: 'rouen',
    name: 'Rouen et alentours',
    shortName: 'Rouen',
    country: 'FR',
    countryLabel: 'France',
    dataFile: 'data/shops-rouen.json',
    center: [49.4432, 1.0999],
    defaultZoom: 13,
    bounds: { south: 49.3, north: 49.58, west: 0.9, east: 1.3 },
    timezone: 'Europe/Paris',
    subregionLabel: 'Département',
  },
  {
    id: 'geneva',
    name: 'Genève et alentours',
    shortName: 'Genève',
    country: 'CH',
    countryLabel: 'Suisse / Grand Genève',
    dataFile: 'data/shops-geneva.json',
    center: [46.2044, 6.1432],
    defaultZoom: 13,
    bounds: { south: 46.08, north: 46.375, west: 5.95, east: 6.325 },
    timezone: 'Europe/Zurich',
    subregionLabel: 'Canton / Département',
  },
  {
    id: 'lausanne',
    name: 'Lausanne et Arc lémanique',
    shortName: 'Lausanne',
    country: 'CH',
    countryLabel: 'Suisse (Vaud)',
    dataFile: 'data/shops-lausanne.json',
    center: [46.5197, 6.6323],
    defaultZoom: 13,
    bounds: { south: 46.375, north: 46.72, west: 6.325, east: 6.96 },
    timezone: 'Europe/Zurich',
    subregionLabel: 'Canton',
  },
] as const;

/** Kept as backward-compatible alias for static imports & tests. */
export const REGIONS: readonly RegionConfig[] = FALLBACK_REGIONS;

export const REGION_MAP: Record<RegionId, RegionConfig> = Object.fromEntries(
  FALLBACK_REGIONS.map((region) => [region.id, region])
);

export function normalizeRegionId(
  value: string | null | undefined,
  regions: readonly RegionConfig[] = FALLBACK_REGIONS
): RegionId | null {
  if (!value) return null;
  const trimmed = value.trim().toLowerCase();
  const mapped = LEGACY_REGION_ALIASES[trimmed] ?? trimmed;
  return regions.some((r) => r.id === mapped) ? mapped : null;
}

export function isRegionId(
  value: string | null | undefined,
  regions: readonly RegionConfig[] = FALLBACK_REGIONS
): value is RegionId {
  return normalizeRegionId(value, regions) !== null;
}

export const SUBREGION_LABELS: Record<string, string> = {
  '01': 'Ain',
  '06': 'Alpes-Maritimes',
  '13': 'Bouches-du-Rhône',
  '27': 'Eure',
  '31': 'Haute-Garonne',
  '33': 'Gironde',
  '34': 'Hérault',
  '35': 'Ille-et-Vilaine',
  '38': 'Isère',
  '44': 'Loire-Atlantique',
  '59': 'Nord',
  '62': 'Pas-de-Calais',
  '67': 'Bas-Rhin',
  '69': 'Rhône',
  '74': 'Haute-Savoie',
  '75': 'Paris',
  '76': 'Seine-Maritime',
  '77': 'Seine-et-Marne',
  '78': 'Yvelines',
  '91': 'Essonne',
  '92': 'Hauts-de-Seine',
  '93': 'Seine-Saint-Denis',
  '94': 'Val-de-Marne',
  '95': "Val-d'Oise",
  GE: 'Genève',
  VD: 'Vaud',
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
 * 2. Nearest region center within 80 km.
 * 3. Returns null when outside all supported areas.
 */
export function detectRegionFromPosition(
  lat: number,
  lng: number,
  regions: readonly RegionConfig[] = FALLBACK_REGIONS
): RegionId | null {
  for (const region of regions) {
    const { south, north, west, east } = region.bounds;
    if (lat >= south && lat <= north && lng >= west && lng <= east) {
      return region.id;
    }
  }

  let closestId: RegionId | null = null;
  let closestKm = Infinity;
  for (const region of regions) {
    const km = haversineKm(lat, lng, region.center[0], region.center[1]);
    if (km < closestKm) {
      closestKm = km;
      closestId = region.id;
    }
  }

  return closestKm <= MAX_NEARBY_REGION_KM ? closestId : null;
}
