import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import type { LayerSpecification } from 'maplibre-gl';
import { describe, expect, it } from 'vitest';
import {
  buildTrouveMapStyle,
  getMapGlyphsUrl,
  OPENFREEMAP_VECTOR_SOURCE_URL,
  TROUVE_MAP_FONTS,
  TROUVE_MAP_PALETTES,
  type MapTheme,
} from './mapStyles';

const TEST_GLYPHS_URL = 'https://trouve.example/fonts/{fontstack}/{range}.pbf';

function findLayer(layers: LayerSpecification[], id: string): LayerSpecification {
  const found = layers.find((layer) => layer.id === id);
  if (!found) {
    throw new Error(`Expected layer "${id}" to exist`);
  }
  return found;
}

describe('getMapGlyphsUrl', () => {
  it('preserves unencoded {fontstack} and {range} template placeholders', () => {
    const url = getMapGlyphsUrl();
    expect(url).toContain('fonts/{fontstack}/{range}.pbf');
    expect(url).not.toContain('%7Bfontstack%7D');
    expect(url).not.toContain('%7Brange%7D');
  });
});

describe('buildTrouveMapStyle', () => {
  const themes: MapTheme[] = ['light', 'dark'];

  it.each(themes)('produces a valid MapLibre v8 style for %s theme', (theme) => {
    const style = buildTrouveMapStyle(theme, TEST_GLYPHS_URL);

    expect(style.version).toBe(8);
    expect(style.glyphs).toBe(TEST_GLYPHS_URL);
    expect(style.sources.openmaptiles).toEqual({
      type: 'vector',
      url: OPENFREEMAP_VECTOR_SOURCE_URL,
    });

    const validationErrors = validateStyleMin(style);
    expect(validationErrors).toEqual([]);
  });

  it('applies exact Section 6 light and dark colour palettes', () => {
    const light = buildTrouveMapStyle('light', TEST_GLYPHS_URL);
    const dark = buildTrouveMapStyle('dark', TEST_GLYPHS_URL);

    expect(TROUVE_MAP_PALETTES.light).toEqual({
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
    });

    expect(TROUVE_MAP_PALETTES.dark).toEqual({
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
    });

    const cases: Array<[MapTheme, ReturnType<typeof buildTrouveMapStyle>]> = [
      ['light', light],
      ['dark', dark],
    ];

    for (const [theme, style] of cases) {
      const p = TROUVE_MAP_PALETTES[theme];
      expect(findLayer(style.layers, 'background').paint).toMatchObject({
        'background-color': p.background,
      });
      expect(findLayer(style.layers, 'building-fill').paint).toMatchObject({
        'fill-color': p.buildingFill,
      });
      expect(findLayer(style.layers, 'building-outline').paint).toMatchObject({
        'line-color': p.buildingOutline,
      });
      expect(findLayer(style.layers, 'landcover-grass').paint).toMatchObject({
        'fill-color': p.park,
      });
      expect(findLayer(style.layers, 'landcover-wood').paint).toMatchObject({
        'fill-color': p.forest,
      });
      expect(findLayer(style.layers, 'water-fill').paint).toMatchObject({
        'fill-color': p.waterFill,
      });
      expect(findLayer(style.layers, 'water-outline').paint).toMatchObject({
        'line-color': p.waterEdge,
      });
      expect(findLayer(style.layers, 'waterway-line').paint).toMatchObject({
        'line-color': p.waterEdge,
      });
      expect(findLayer(style.layers, 'road-minor').paint).toMatchObject({
        'line-color': p.minorStreet,
      });
      expect(findLayer(style.layers, 'road-secondary-tertiary').paint).toMatchObject({
        'line-color': p.secondaryRoad,
      });
      expect(findLayer(style.layers, 'road-primary-trunk').paint).toMatchObject({
        'line-color': p.mainRoad,
      });
      expect(findLayer(style.layers, 'road-motorway').paint).toMatchObject({
        'line-color': p.motorway,
      });
      expect(findLayer(style.layers, 'label-place-paris').paint).toMatchObject({
        'text-color': p.labelPrimary,
        'text-halo-color': p.halo,
        'text-halo-width': 1.4,
      });
      expect(findLayer(style.layers, 'label-neighbourhood').paint).toMatchObject({
        'text-color': p.labelSecondary,
        'text-halo-color': p.halo,
        'text-halo-width': 1.4,
      });
      expect(findLayer(style.layers, 'label-street-name').paint).toMatchObject({
        'text-color': p.labelMinor,
        'text-halo-color': p.halo,
        'text-halo-width': 1.4,
      });
    }
  });

  it('restricts fontstacks strictly to self-hosted Manrope/Newsreader fonts with proper editorial roles', () => {
    const allowedFonts = new Set<string>(TROUVE_MAP_FONTS);
    const style = buildTrouveMapStyle('light', TEST_GLYPHS_URL);
    const symbolLayers = style.layers.filter((layer) => layer.type === 'symbol');

    expect(symbolLayers.length).toBeGreaterThan(0);

    for (const layer of symbolLayers) {
      const textFont = layer.layout?.['text-font'];
      expect(Array.isArray(textFont)).toBe(true);
      const fonts = textFont as string[];
      for (const font of fonts) {
        expect(allowedFonts.has(font)).toBe(true);
      }

      if (fonts.includes('Newsreader-SemiBold')) {
        expect(layer.id).toBe('label-place-paris');
        expect(JSON.stringify(layer.filter)).toContain('"Paris"');
        expect(layer.layout?.['text-field']).toEqual(['upcase', ['get', 'name']]);
      } else if (fonts.includes('Newsreader-Italic')) {
        expect(['water_name', 'waterway']).toContain(
          'source-layer' in layer ? layer['source-layer'] : undefined
        );
      } else {
        expect(fonts.every((font) => font.startsWith('Manrope-'))).toBe(true);
      }
    }
  });

  it('enforces zoom hierarchy and excludes street names below z15 and general POIs', () => {
    const style = buildTrouveMapStyle('light', TEST_GLYPHS_URL);

    // No street names below z15
    const streetLabelLayers = style.layers.filter(
      (layer) => 'source-layer' in layer && layer['source-layer'] === 'transportation_name'
    );
    expect(streetLabelLayers.length).toBeGreaterThan(0);
    for (const layer of streetLabelLayers) {
      expect(layer.minzoom).toBeGreaterThanOrEqual(15);
    }

    // Buildings fade in from z14.5
    const buildingLayers = style.layers.filter(
      (layer) => 'source-layer' in layer && layer['source-layer'] === 'building'
    );
    expect(buildingLayers.length).toBe(2);
    for (const layer of buildingLayers) {
      expect(layer.minzoom).toBeGreaterThanOrEqual(14.5);
    }

    // Secondary/tertiary >= 11.5 and minor streets >= 13
    expect(findLayer(style.layers, 'road-secondary-tertiary').minzoom).toBe(11.5);
    expect(findLayer(style.layers, 'road-minor').minzoom).toBe(13);

    // No coloured transit/rail line layers
    const transportationLayers = style.layers.filter(
      (layer) => 'source-layer' in layer && layer['source-layer'] === 'transportation'
    );
    for (const layer of transportationLayers) {
      const filterJson = JSON.stringify('filter' in layer ? layer.filter : null);
      expect(filterJson).not.toContain('"rail"');
      expect(filterJson).not.toContain('"transit"');
    }

    // POIs strictly limited to transit stations (z15+) and major parks (no shops/restaurants)
    const poiLayers = style.layers.filter(
      (layer) => 'source-layer' in layer && layer['source-layer'] === 'poi'
    );
    expect(poiLayers.length).toBeGreaterThan(0);
    for (const layer of poiLayers) {
      const filterJson = JSON.stringify('filter' in layer ? layer.filter : null);
      const isTransitOnly =
        filterJson.includes('"railway"') &&
        filterJson.includes('"subway"') &&
        (layer.minzoom ?? 0) >= 15;
      const isParkOnly = filterJson.includes('"park"') && (layer.minzoom ?? 0) >= 12.5;
      expect(isTransitOnly || isParkOnly).toBe(true);
    }
  });
});
