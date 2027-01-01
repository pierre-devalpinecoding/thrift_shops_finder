import { afterEach, describe, expect, it, vi } from 'vitest';
import { getRegionIdFromUrl, getRegionsManifestUrl } from './urls';

describe('getRegionsManifestUrl', () => {
  it('points to data/regions.json under BASE_URL', () => {
    expect(getRegionsManifestUrl()).toMatch(/\/data\/regions\.json$/);
  });
});

describe('getRegionIdFromUrl', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('normalizes legacy ?region=idf links to paris', () => {
    vi.stubGlobal('window', {
      location: { search: '?region=idf' },
    });
    expect(getRegionIdFromUrl()).toBe('paris');
  });

  it('resolves valid ?region=lyon and rejects unknown regions', () => {
    vi.stubGlobal('window', {
      location: { search: '?region=lyon' },
    });
    expect(getRegionIdFromUrl()).toBe('lyon');

    vi.stubGlobal('window', {
      location: { search: '?region=atlantis' },
    });
    expect(getRegionIdFromUrl()).toBeNull();
  });
});
