import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_REGION_ID,
  detectRegionFromPosition,
  FALLBACK_REGIONS,
  normalizeRegionId,
  type RegionConfig,
  type RegionId,
  type RegionSelectionMode,
} from '../types/region';
import { getRegionIdFromUrl } from '../utils/urls';
import type { GeoPosition } from './useGeolocation';

const REGION_PREF_STORAGE_KEY = 'trouve_region_pref_v1';

interface RegionPreference {
  mode: RegionSelectionMode;
  regionId: RegionId;
}

function loadRawStoredPreference(): { mode: RegionSelectionMode; rawRegionId: string | null } {
  if (typeof window === 'undefined') return { mode: 'auto', rawRegionId: null };
  try {
    const raw = window.localStorage.getItem(REGION_PREF_STORAGE_KEY);
    if (!raw) return { mode: 'auto', rawRegionId: null };
    const parsed = JSON.parse(raw) as Partial<RegionPreference>;
    const mode: RegionSelectionMode =
      parsed.mode === 'manual' || parsed.mode === 'auto' ? parsed.mode : 'auto';
    const rawRegionId = typeof parsed.regionId === 'string' ? parsed.regionId : null;
    return { mode, rawRegionId };
  } catch {
    return { mode: 'auto', rawRegionId: null };
  }
}

function loadRegionPreference(regions: readonly RegionConfig[]): RegionPreference {
  const { mode, rawRegionId } = loadRawStoredPreference();
  const normalized = normalizeRegionId(rawRegionId, regions);
  const regionId = normalized ?? DEFAULT_REGION_ID;

  // Transparently migrate legacy stored IDs (e.g. 'idf' -> 'paris') without losing preferences
  if (normalized && rawRegionId && normalized !== rawRegionId) {
    saveRegionPreference({ mode, regionId });
  }

  return { mode, regionId };
}

function saveRegionPreference(pref: RegionPreference): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(REGION_PREF_STORAGE_KEY, JSON.stringify(pref));
  } catch {
    // Ignore storage errors (private browsing / quota exceeded)
  }
}

function getInitialRegionPreference(regions: readonly RegionConfig[]): RegionPreference {
  const urlRegionId = getRegionIdFromUrl(regions);
  if (urlRegionId) {
    return { mode: 'manual', regionId: urlRegionId };
  }
  return loadRegionPreference(regions);
}

export interface UseRegionResult {
  region: RegionConfig;
  regionId: RegionId;
  mode: RegionSelectionMode;
  autoDetectedNotice: string | null;
  outOfSupportedAreas: boolean;
  selectManualRegion: (regionId: RegionId) => void;
  enableAutoRegion: () => void;
  dismissAutoNotice: () => void;
  dismissOutOfAreaNotice: () => void;
}

export function useRegion(
  userPosition: GeoPosition | null,
  regions: readonly RegionConfig[] = FALLBACK_REGIONS
): UseRegionResult {
  const [pref, setPref] = useState<RegionPreference>(() => getInitialRegionPreference(regions));
  const [autoDetectedNotice, setAutoDetectedNotice] = useState<string | null>(null);
  const [outOfSupportedAreas, setOutOfSupportedAreas] = useState(false);
  const hasUserActionRef = useRef(false);

  const regionMap = useMemo(
    () =>
      Object.fromEntries(regions.map((r) => [r.id, r])) as Record<RegionId, RegionConfig>,
    [regions]
  );

  // If the live regions manifest introduces a city from ?region=<id> or stored preference
  // that was not in FALLBACK_REGIONS, resolve it once manifest finishes loading.
  useEffect(() => {
    if (hasUserActionRef.current) return;
    const urlRegionId = getRegionIdFromUrl(regions);
    if (urlRegionId && urlRegionId !== pref.regionId) {
      setPref({ mode: 'manual', regionId: urlRegionId });
      return;
    }
    const { mode, rawRegionId } = loadRawStoredPreference();
    const storedRegionId = normalizeRegionId(rawRegionId, regions);
    if (storedRegionId && storedRegionId !== pref.regionId && !getRegionIdFromUrl(regions)) {
      setPref({ mode, regionId: storedRegionId });
      if (rawRegionId && storedRegionId !== rawRegionId) {
        saveRegionPreference({ mode, regionId: storedRegionId });
      }
    }
  }, [regions, pref.regionId]);

  useEffect(() => {
    if (pref.mode !== 'auto' || !userPosition) return;

    const detected = detectRegionFromPosition(userPosition.lat, userPosition.lng, regions);
    if (detected === null) {
      setOutOfSupportedAreas(true);
      return;
    }

    setOutOfSupportedAreas(false);
    if (detected !== pref.regionId) {
      const nextPref: RegionPreference = { mode: 'auto', regionId: detected };
      setPref(nextPref);
      saveRegionPreference(nextPref);
      const detectedName = regionMap[detected]?.name ?? detected;
      setAutoDetectedNotice(`Zone détectée par GPS : ${detectedName}`);
    }
  }, [pref.mode, pref.regionId, userPosition, regions, regionMap]);

  const selectManualRegion = useCallback(
    (nextRegionId: RegionId) => {
      hasUserActionRef.current = true;
      const resolvedId = normalizeRegionId(nextRegionId, regions) ?? nextRegionId;
      const nextPref: RegionPreference = { mode: 'manual', regionId: resolvedId };
      setPref(nextPref);
      saveRegionPreference(nextPref);
      setAutoDetectedNotice(null);
      setOutOfSupportedAreas(false);
    },
    [regions]
  );

  const enableAutoRegion = useCallback(() => {
    hasUserActionRef.current = true;
    setPref((prev) => {
      const nextPref: RegionPreference = { mode: 'auto', regionId: prev.regionId };
      saveRegionPreference(nextPref);
      return nextPref;
    });
    setOutOfSupportedAreas(false);
  }, []);

  const dismissAutoNotice = useCallback(() => {
    setAutoDetectedNotice(null);
  }, []);

  const dismissOutOfAreaNotice = useCallback(() => {
    setOutOfSupportedAreas(false);
  }, []);

  const activeRegion =
    regionMap[pref.regionId] ??
    regionMap[DEFAULT_REGION_ID] ??
    regions[0] ??
    FALLBACK_REGIONS[0];

  return {
    region: activeRegion,
    regionId: activeRegion.id,
    mode: pref.mode,
    autoDetectedNotice,
    outOfSupportedAreas,
    selectManualRegion,
    enableAutoRegion,
    dismissAutoNotice,
    dismissOutOfAreaNotice,
  };
}
