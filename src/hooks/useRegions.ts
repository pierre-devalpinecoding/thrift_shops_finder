import { useEffect, useMemo, useState } from 'react';
import {
  FALLBACK_REGIONS,
  type RegionConfig,
  type RegionId,
  type RegionsManifest,
} from '../types/region';
import { getRegionsManifestUrl } from '../utils/urls';

export interface UseRegionsResult {
  regions: readonly RegionConfig[];
  regionMap: Record<RegionId, RegionConfig>;
}

function isValidRegionEntry(entry: unknown): entry is RegionConfig {
  if (!entry || typeof entry !== 'object') return false;
  const r = entry as Partial<RegionConfig>;
  return (
    typeof r.id === 'string' &&
    r.id.length > 0 &&
    typeof r.name === 'string' &&
    typeof r.shortName === 'string' &&
    typeof r.dataFile === 'string' &&
    Array.isArray(r.center) &&
    r.center.length === 2 &&
    typeof r.center[0] === 'number' &&
    typeof r.center[1] === 'number' &&
    typeof r.defaultZoom === 'number' &&
    Boolean(r.bounds) &&
    typeof r.bounds?.south === 'number' &&
    typeof r.bounds?.north === 'number' &&
    typeof r.bounds?.west === 'number' &&
    typeof r.bounds?.east === 'number'
  );
}

/**
 * Loads the live regions manifest (`data/regions.json`) in the background
 * while immediately seeding from `FALLBACK_REGIONS` so there is zero blank flash.
 */
export function useRegions(): UseRegionsResult {
  const [regions, setRegions] = useState<readonly RegionConfig[]>(FALLBACK_REGIONS);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    async function loadManifest() {
      try {
        const res = await fetch(getRegionsManifestUrl(), { signal: controller.signal });
        if (!res.ok) return;
        const data = (await res.json()) as Partial<RegionsManifest>;
        if (!data || !Array.isArray(data.regions) || data.regions.length === 0) {
          return;
        }
        const validRegions = data.regions.filter(isValidRegionEntry);
        if (active && validRegions.length > 0) {
          setRegions(validRegions);
        }
      } catch {
        // Silently keep FALLBACK_REGIONS when offline or manifest is unavailable
      }
    }

    loadManifest();
    return () => {
      active = false;
      controller.abort();
    };
  }, []);

  const regionMap = useMemo(
    () =>
      Object.fromEntries(regions.map((region) => [region.id, region])) as Record<
        RegionId,
        RegionConfig
      >,
    [regions]
  );

  return { regions, regionMap };
}
