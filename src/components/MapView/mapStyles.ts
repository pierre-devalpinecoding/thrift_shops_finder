import type { LayerSpecification, StyleSpecification } from 'maplibre-gl';

export type MapTheme = 'light' | 'dark';

export interface MapPalette {
  background: string;
  buildingFill: string;
  buildingOutline: string;
  park: string;
  forest: string;
  waterFill: string;
  waterEdge: string;
  minorStreet: string;
  secondaryRoad: string;
  mainRoad: string;
  motorway: string;
  labelPrimary: string;
  labelSecondary: string;
  labelMinor: string;
  halo: string;
}

export const OPENFREEMAP_VECTOR_SOURCE_URL = 'https://tiles.openfreemap.org/planet';

export const TROUVE_MAP_FONTS = [
  'Manrope-Regular',
  'Manrope-Medium',
  'Manrope-SemiBold',
  'Newsreader-SemiBold',
  'Newsreader-Italic',
] as const;

export const TROUVE_MAP_PALETTES: Record<MapTheme, MapPalette> = {
  light: {
    background: '#F5F1E8',
    buildingFill: '#E9E3D8',
    buildingOutline: '#E1DBD0',
    park: '#DCE3D3',
    forest: '#CFD9C6',
    waterFill: '#DCE5E7',
    waterEdge: '#C8D6D9',
    minorStreet: '#DEDAD1',
    secondaryRoad: '#D1CCC1',
    mainRoad: '#B9B2A5',
    motorway: '#A79E91',
    labelPrimary: '#383630',
    labelSecondary: '#77736B',
    labelMinor: '#928C81',
    halo: '#F5F1E8',
  },
  dark: {
    background: '#24231F',
    buildingFill: '#302E29',
    buildingOutline: '#383630',
    park: '#354034',
    forest: '#303A2E',
    waterFill: '#303E42',
    waterEdge: '#3B4C51',
    minorStreet: '#383630',
    secondaryRoad: '#49453F',
    mainRoad: '#565149',
    motorway: '#655F55',
    labelPrimary: '#D8D2C7',
    labelSecondary: '#B3ADA2',
    labelMinor: '#928C81',
    halo: '#24231F',
  },
};

/**
 * Builds the self-hosted SDF glyph template URL without percent-encoding
 * the MapLibre `{fontstack}` and `{range}` placeholders.
 */
export function getMapGlyphsUrl(): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const base = import.meta.env.BASE_URL || '/';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  return `${origin}${normalizedBase}fonts/{fontstack}/{range}.pbf`;
}

/**
 * Builds the TROUVÉ editorial MapLibre GL v8 style specification for the given
 * theme using OpenFreeMap vector tiles and self-hosted Manrope/Newsreader glyphs.
 */
export function buildTrouveMapStyle(
  theme: MapTheme,
  glyphsUrl: string = getMapGlyphsUrl()
): StyleSpecification {
  const palette = TROUVE_MAP_PALETTES[theme];

  const layers: LayerSpecification[] = [
    {
      id: 'background',
      type: 'background',
      paint: {
        'background-color': palette.background,
      },
    },
    {
      id: 'landcover-grass',
      type: 'fill',
      source: 'openmaptiles',
      'source-layer': 'landcover',
      filter: [
        'all',
        ['match', ['geometry-type'], ['Polygon', 'MultiPolygon'], true, false],
        ['==', ['get', 'class'], 'grass'],
      ],
      paint: {
        'fill-color': palette.park,
        'fill-opacity': ['interpolate', ['linear'], ['zoom'], 9, 0.75, 12, 1],
      },
    },
    {
      id: 'landcover-wood',
      type: 'fill',
      source: 'openmaptiles',
      'source-layer': 'landcover',
      filter: [
        'all',
        ['match', ['geometry-type'], ['Polygon', 'MultiPolygon'], true, false],
        ['==', ['get', 'class'], 'wood'],
      ],
      paint: {
        'fill-color': palette.forest,
        'fill-opacity': ['interpolate', ['linear'], ['zoom'], 9, 0.75, 12, 1],
      },
    },
    {
      id: 'landuse-park',
      type: 'fill',
      source: 'openmaptiles',
      'source-layer': 'landuse',
      filter: [
        'all',
        ['match', ['geometry-type'], ['Polygon', 'MultiPolygon'], true, false],
        [
          'match',
          ['get', 'class'],
          ['park', 'cemetery', 'recreation_ground', 'village_green'],
          true,
          false,
        ],
      ],
      paint: {
        'fill-color': palette.park,
      },
    },
    {
      id: 'park-fill',
      type: 'fill',
      source: 'openmaptiles',
      'source-layer': 'park',
      filter: [
        'all',
        ['match', ['geometry-type'], ['Polygon', 'MultiPolygon'], true, false],
        [
          'match',
          ['get', 'class'],
          ['national_park', 'nature_reserve', 'public_park', 'park'],
          true,
          false,
        ],
      ],
      paint: {
        'fill-color': palette.park,
      },
    },
    {
      id: 'water-fill',
      type: 'fill',
      source: 'openmaptiles',
      'source-layer': 'water',
      filter: [
        'all',
        ['match', ['geometry-type'], ['Polygon', 'MultiPolygon'], true, false],
        ['!=', ['get', 'brunnel'], 'tunnel'],
        ['!=', ['get', 'intermittent'], 1],
      ],
      paint: {
        'fill-color': palette.waterFill,
      },
    },
    {
      id: 'water-outline',
      type: 'line',
      source: 'openmaptiles',
      'source-layer': 'water',
      filter: [
        'all',
        ['match', ['geometry-type'], ['Polygon', 'MultiPolygon'], true, false],
        ['!=', ['get', 'brunnel'], 'tunnel'],
        ['!=', ['get', 'intermittent'], 1],
      ],
      paint: {
        'line-color': palette.waterEdge,
        'line-width': ['interpolate', ['linear'], ['zoom'], 9, 0.5, 14, 1, 17, 1.4],
      },
    },
    {
      id: 'waterway-line',
      type: 'line',
      source: 'openmaptiles',
      'source-layer': 'waterway',
      filter: [
        'all',
        ['match', ['geometry-type'], ['LineString', 'MultiLineString'], true, false],
        ['!=', ['get', 'brunnel'], 'tunnel'],
        ['!=', ['get', 'intermittent'], 1],
      ],
      layout: {
        'line-cap': 'round',
        'line-join': 'round',
      },
      paint: {
        'line-color': palette.waterEdge,
        'line-width': ['interpolate', ['exponential', 1.4], ['zoom'], 9, 0.8, 13, 1.8, 16, 3.2],
      },
    },
    {
      id: 'boundary-admin',
      type: 'line',
      source: 'openmaptiles',
      'source-layer': 'boundary',
      filter: [
        'all',
        ['>=', ['get', 'admin_level'], 6],
        ['<=', ['get', 'admin_level'], 8],
        ['!=', ['get', 'maritime'], 1],
        ['!=', ['get', 'disputed'], 1],
      ],
      layout: {
        'line-cap': 'round',
        'line-join': 'round',
      },
      paint: {
        'line-color': palette.minorStreet,
        'line-width': ['interpolate', ['linear'], ['zoom'], 9, 0.6, 13, 1],
        'line-dasharray': [3, 3],
        'line-opacity': 0.7,
      },
    },
    {
      id: 'building-fill',
      type: 'fill',
      source: 'openmaptiles',
      'source-layer': 'building',
      minzoom: 14.5,
      paint: {
        'fill-color': palette.buildingFill,
        'fill-opacity': ['interpolate', ['linear'], ['zoom'], 14.5, 0, 15.5, 1],
      },
    },
    {
      id: 'building-outline',
      type: 'line',
      source: 'openmaptiles',
      'source-layer': 'building',
      minzoom: 14.5,
      paint: {
        'line-color': palette.buildingOutline,
        'line-width': 0.6,
        'line-opacity': ['interpolate', ['linear'], ['zoom'], 14.5, 0, 15.5, 0.5],
      },
    },
    {
      id: 'road-minor',
      type: 'line',
      source: 'openmaptiles',
      'source-layer': 'transportation',
      minzoom: 13,
      filter: [
        'all',
        ['match', ['geometry-type'], ['LineString', 'MultiLineString'], true, false],
        ['match', ['get', 'class'], ['minor', 'service'], true, false],
      ],
      layout: {
        'line-cap': 'round',
        'line-join': 'round',
      },
      paint: {
        'line-color': palette.minorStreet,
        'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 13, 0.7, 15, 2.4, 18, 6.5],
        'line-opacity': ['interpolate', ['linear'], ['zoom'], 13, 0.4, 13.8, 1],
      },
    },
    {
      id: 'road-pedestrian',
      type: 'line',
      source: 'openmaptiles',
      'source-layer': 'transportation',
      minzoom: 14,
      filter: [
        'all',
        ['match', ['geometry-type'], ['LineString', 'MultiLineString'], true, false],
        ['==', ['get', 'class'], 'path'],
        ['==', ['get', 'subclass'], 'pedestrian'],
      ],
      layout: {
        'line-cap': 'round',
        'line-join': 'round',
      },
      paint: {
        'line-color': palette.minorStreet,
        'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 14, 0.8, 16, 2.8, 18, 5.5],
        'line-opacity': ['interpolate', ['linear'], ['zoom'], 14, 0.4, 14.8, 0.9],
      },
    },
    {
      id: 'road-secondary-tertiary',
      type: 'line',
      source: 'openmaptiles',
      'source-layer': 'transportation',
      minzoom: 11.5,
      filter: [
        'all',
        ['match', ['geometry-type'], ['LineString', 'MultiLineString'], true, false],
        ['match', ['get', 'class'], ['secondary', 'tertiary'], true, false],
      ],
      layout: {
        'line-cap': 'round',
        'line-join': 'round',
      },
      paint: {
        'line-color': palette.secondaryRoad,
        'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 11.5, 0.7, 14, 2.2, 17, 7],
        'line-opacity': ['interpolate', ['linear'], ['zoom'], 11.5, 0, 12.2, 1],
      },
    },
    {
      id: 'road-primary-trunk',
      type: 'line',
      source: 'openmaptiles',
      'source-layer': 'transportation',
      filter: [
        'all',
        ['match', ['geometry-type'], ['LineString', 'MultiLineString'], true, false],
        ['match', ['get', 'class'], ['primary', 'trunk'], true, false],
      ],
      layout: {
        'line-cap': 'round',
        'line-join': 'round',
      },
      paint: {
        'line-color': palette.mainRoad,
        'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 9, 0.8, 12, 2.0, 15, 4.5, 18, 10],
      },
    },
    {
      id: 'road-motorway',
      type: 'line',
      source: 'openmaptiles',
      'source-layer': 'transportation',
      filter: [
        'all',
        ['match', ['geometry-type'], ['LineString', 'MultiLineString'], true, false],
        ['==', ['get', 'class'], 'motorway'],
      ],
      layout: {
        'line-cap': 'round',
        'line-join': 'round',
      },
      paint: {
        'line-color': palette.motorway,
        'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 9, 1.2, 12, 2.6, 15, 5.5, 18, 12],
      },
    },
    {
      id: 'label-street-name',
      type: 'symbol',
      source: 'openmaptiles',
      'source-layer': 'transportation_name',
      minzoom: 15,
      filter: [
        'all',
        ['has', 'name'],
        [
          'any',
          [
            'match',
            ['get', 'class'],
            ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor', 'service'],
            true,
            false,
          ],
          ['==', ['get', 'subclass'], 'pedestrian'],
        ],
      ],
      layout: {
        'text-field': ['coalesce', ['get', 'name'], ''],
        'text-font': ['Manrope-Regular'],
        'symbol-placement': 'line',
        'symbol-spacing': 380,
        'text-size': ['interpolate', ['linear'], ['zoom'], 15, 10.5, 17, 11.5],
        'text-max-angle': 30,
        'text-padding': 8,
      },
      paint: {
        'text-color': palette.labelMinor,
        'text-halo-color': palette.halo,
        'text-halo-width': 1.4,
        'text-opacity': ['interpolate', ['linear'], ['zoom'], 15, 0.85, 17, 0.72],
      },
    },
    {
      id: 'label-waterway',
      type: 'symbol',
      source: 'openmaptiles',
      'source-layer': 'waterway',
      minzoom: 10,
      filter: [
        'all',
        ['match', ['get', 'class'], ['river', 'canal'], true, false],
        ['has', 'name'],
      ],
      layout: {
        'text-field': ['coalesce', ['get', 'name'], ''],
        'text-font': ['Newsreader-Italic'],
        'symbol-placement': 'line',
        'symbol-spacing': 350,
        'text-size': ['interpolate', ['linear'], ['zoom'], 10, 11, 14, 13],
        'text-letter-spacing': 0.08,
        'text-padding': 8,
      },
      paint: {
        'text-color': palette.labelMinor,
        'text-halo-color': palette.halo,
        'text-halo-width': 1.4,
      },
    },
    {
      id: 'label-water-name',
      type: 'symbol',
      source: 'openmaptiles',
      'source-layer': 'water_name',
      minzoom: 9,
      filter: ['has', 'name'],
      layout: {
        'text-field': ['coalesce', ['get', 'name'], ''],
        'text-font': ['Newsreader-Italic'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 9, 11.5, 13, 13],
        'text-letter-spacing': 0.08,
        'text-max-width': 8,
        'text-padding': 8,
      },
      paint: {
        'text-color': palette.labelMinor,
        'text-halo-color': palette.halo,
        'text-halo-width': 1.4,
      },
    },
    {
      id: 'label-park',
      type: 'symbol',
      source: 'openmaptiles',
      'source-layer': 'park',
      minzoom: 12.5,
      filter: [
        'all',
        ['match', ['geometry-type'], ['Point', 'MultiPoint'], true, false],
        [
          'match',
          ['get', 'class'],
          ['national_park', 'nature_reserve', 'public_park', 'park'],
          true,
          false,
        ],
        ['has', 'name'],
      ],
      layout: {
        'text-field': ['coalesce', ['get', 'name'], ''],
        'text-font': ['Manrope-Medium'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 12.5, 10.5, 15, 12],
        'text-max-width': 8,
        'text-padding': 10,
      },
      paint: {
        'text-color': palette.labelSecondary,
        'text-halo-color': palette.halo,
        'text-halo-width': 1.4,
      },
    },
    {
      id: 'label-park-poi',
      type: 'symbol',
      source: 'openmaptiles',
      'source-layer': 'poi',
      minzoom: 13,
      maxzoom: 17,
      filter: [
        'all',
        ['==', ['get', 'class'], 'park'],
        ['<=', ['get', 'rank'], 8],
        ['has', 'name'],
      ],
      layout: {
        'text-field': ['coalesce', ['get', 'name'], ''],
        'text-font': ['Manrope-Medium'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 13, 10.5, 15.5, 11.5],
        'text-max-width': 8,
        'text-padding': 12,
        'text-optional': true,
      },
      paint: {
        'text-color': palette.labelSecondary,
        'text-halo-color': palette.halo,
        'text-halo-width': 1.4,
        'text-opacity': ['interpolate', ['linear'], ['zoom'], 13, 0.85, 16, 0.75, 17, 0],
      },
    },
    {
      id: 'label-transit-station',
      type: 'symbol',
      source: 'openmaptiles',
      'source-layer': 'poi',
      minzoom: 15,
      filter: [
        'all',
        ['==', ['get', 'class'], 'railway'],
        ['in', ['get', 'subclass'], ['literal', ['subway', 'station', 'halt', 'tram_stop']]],
        ['has', 'name'],
      ],
      layout: {
        'text-field': [
          'case',
          ['==', ['get', 'subclass'], 'subway'],
          ['concat', 'M ', ['get', 'name']],
          ['get', 'name'],
        ],
        'text-font': ['Manrope-SemiBold'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 15, 10.5, 17, 11.5],
        'text-max-width': 9,
        'text-padding': 10,
        'text-optional': true,
      },
      paint: {
        'text-color': palette.labelSecondary,
        'text-halo-color': palette.halo,
        'text-halo-width': 1.4,
        'text-opacity': ['interpolate', ['linear'], ['zoom'], 15, 0.9, 17, 0.78],
      },
    },
    {
      id: 'label-neighbourhood',
      type: 'symbol',
      source: 'openmaptiles',
      'source-layer': 'place',
      minzoom: 12,
      maxzoom: 16.5,
      filter: [
        'all',
        ['match', ['get', 'class'], ['suburb', 'quarter', 'neighbourhood'], true, false],
        ['has', 'name'],
      ],
      layout: {
        'text-field': ['coalesce', ['get', 'name'], ''],
        'text-font': ['Manrope-Medium'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 12, 11, 14, 12.5, 16, 13],
        'text-max-width': 9,
        'text-padding': 10,
        'symbol-sort-key': ['coalesce', ['get', 'rank'], 20],
      },
      paint: {
        'text-color': palette.labelSecondary,
        'text-halo-color': palette.halo,
        'text-halo-width': 1.4,
        'text-opacity': ['interpolate', ['linear'], ['zoom'], 12, 0.85, 15.5, 0.9, 16.5, 0],
      },
    },
    {
      id: 'label-place-town',
      type: 'symbol',
      source: 'openmaptiles',
      'source-layer': 'place',
      minzoom: 9,
      maxzoom: 15.5,
      filter: [
        'all',
        ['match', ['get', 'class'], ['town', 'village'], true, false],
        ['has', 'name'],
      ],
      layout: {
        'text-field': ['coalesce', ['get', 'name'], ''],
        'text-font': ['Manrope-Medium'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 9, 11, 12, 12.5, 15, 13.5],
        'text-max-width': 9,
        'text-padding': 8,
        'symbol-sort-key': ['coalesce', ['get', 'rank'], 10],
      },
      paint: {
        'text-color': palette.labelPrimary,
        'text-halo-color': palette.halo,
        'text-halo-width': 1.4,
      },
    },
    {
      id: 'label-place-city',
      type: 'symbol',
      source: 'openmaptiles',
      'source-layer': 'place',
      minzoom: 8,
      maxzoom: 15,
      filter: [
        'all',
        ['==', ['get', 'class'], 'city'],
        ['!=', ['get', 'name'], 'Paris'],
        ['has', 'name'],
      ],
      layout: {
        'text-field': ['coalesce', ['get', 'name'], ''],
        'text-font': ['Manrope-SemiBold'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 8, 12.5, 11, 14.5, 14, 15.5],
        'text-max-width': 9,
        'text-padding': 10,
        'symbol-sort-key': ['coalesce', ['get', 'rank'], 5],
      },
      paint: {
        'text-color': palette.labelPrimary,
        'text-halo-color': palette.halo,
        'text-halo-width': 1.4,
      },
    },
    {
      id: 'label-place-paris',
      type: 'symbol',
      source: 'openmaptiles',
      'source-layer': 'place',
      minzoom: 8,
      maxzoom: 14.5,
      filter: [
        'all',
        ['==', ['get', 'class'], 'city'],
        ['==', ['get', 'name'], 'Paris'],
      ],
      layout: {
        'text-field': ['upcase', ['get', 'name']],
        'text-font': ['Newsreader-SemiBold'],
        'text-letter-spacing': 0.16,
        'text-size': ['interpolate', ['linear'], ['zoom'], 8, 15, 11, 18, 14, 20],
        'text-padding': 12,
      },
      paint: {
        'text-color': palette.labelPrimary,
        'text-halo-color': palette.halo,
        'text-halo-width': 1.4,
        'text-opacity': ['interpolate', ['linear'], ['zoom'], 8, 1, 13.5, 0.9, 14.5, 0],
      },
    },
  ];

  return {
    version: 8,
    name: `TROUVÉ (${theme})`,
    sources: {
      openmaptiles: {
        type: 'vector',
        url: OPENFREEMAP_VECTOR_SOURCE_URL,
      },
    },
    glyphs: glyphsUrl,
    layers,
  };
}
