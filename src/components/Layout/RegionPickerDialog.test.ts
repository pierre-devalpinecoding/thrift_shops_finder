import { describe, expect, it } from 'vitest';
import { FALLBACK_REGIONS } from '../../types/region';
import { filterRegionsByQuery, groupRegionsByCountry } from './RegionPickerDialog';

describe('filterRegionsByQuery', () => {
  it('filters cities accent-insensitively by name, shortName, or countryLabel', () => {
    expect(filterRegionsByQuery(FALLBACK_REGIONS, 'geneve').map((r) => r.id)).toEqual(['geneva']);
    expect(filterRegionsByQuery(FALLBACK_REGIONS, 'Île-de-France').map((r) => r.id)).toEqual(['paris']);
    expect(filterRegionsByQuery(FALLBACK_REGIONS, 'suisse').map((r) => r.id)).toEqual([
      'geneva',
      'lausanne',
    ]);
    expect(filterRegionsByQuery(FALLBACK_REGIONS, "cote d'azur").map((r) => r.id)).toEqual(['nice']);
    expect(filterRegionsByQuery(FALLBACK_REGIONS, '   ')).toHaveLength(FALLBACK_REGIONS.length);
  });
});

describe('groupRegionsByCountry', () => {
  it('groups regions cleanly under France and Suisse', () => {
    const groups = groupRegionsByCountry(FALLBACK_REGIONS);
    expect(groups.map((g) => g.label)).toEqual(['France', 'Suisse']);
    expect(groups[0].regions).toHaveLength(13);
    expect(groups[1].regions.map((r) => r.id)).toEqual(['geneva', 'lausanne']);
  });
});
