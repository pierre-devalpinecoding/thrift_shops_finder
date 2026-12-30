import { useCallback, useEffect, useState } from 'react';
import {
  DEFAULT_REGION_ID,
  detectRegionFromPosition,
  isRegionId,
  REGION_MAP,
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

const DEFAULT_PREF: RegionPreference = {
  mode: 'auto',
  regionId: DEFAULT_REGION_ID,
};

function loadRegionPreference(): RegionPreference {
  if (typeof window === 'undefined') return DEFAULT_PREF;
  try {
    const raw = window.localStorage.getItem(REGION_PREF_STORAGE_KEY);
    if (!raw) return DEFAULT_PREF;
    const parsed = JSON.parse(raw) as Partial<RegionPreference>;
    const mode: RegionSelectionMode =
      parsed.mode === 'manual' || parsed.mode === 'auto' ? parsed.mode : 'auto';
    const regionId: RegionId = isRegionId(parsed.regionId)
      ? parsed.regionId
      : DEFAULT_REGION_ID;
    return { mode, regionId };
  } catch {
    return DEFAULT_PREF;
  }
}

function saveRegionPreference(pref: RegionPreference): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(REGION_PREF_STORAGE_KEY, JSON.stringify(pref));
  } catch {
    // Ignore storage errors (private browsing / quota exceeded)
  }
}

function getInitialRegionPreference(): RegionPreference {
  const urlRegionId = getRegionIdFromUrl();
  if (urlRegionId) {
    return { mode: 'manual', regionId: urlRegionId };
  }
  return loadRegionPreference();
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

export function useRegion(userPosition: GeoPosition | null): UseRegionResult {
  const [pref, setPref] = useState<RegionPreference>(getInitialRegionPreference);
  const [autoDetectedNotice, setAutoDetectedNotice] = useState<string | null>(null);
  const [outOfSupportedAreas, setOutOfSupportedAreas] = useState(false);

  useEffect(() => {
    if (pref.mode !== 'auto' || !userPosition) return;

    const detected = detectRegionFromPosition(userPosition.lat, userPosition.lng);
    if (detected === null) {
      setOutOfSupportedAreas(true);
      return;
    }

    setOutOfSupportedAreas(false);
    if (detected !== pref.regionId) {
      const nextPref: RegionPreference = { mode: 'auto', regionId: detected };
      setPref(nextPref);
      saveRegionPreference(nextPref);
      setAutoDetectedNotice(`Zone détectée par GPS : ${REGION_MAP[detected].name}`);
    }
  }, [pref.mode, pref.regionId, userPosition]);

  const selectManualRegion = useCallback((nextRegionId: RegionId) => {
    const nextPref: RegionPreference = { mode: 'manual', regionId: nextRegionId };
    setPref(nextPref);
    saveRegionPreference(nextPref);
    setAutoDetectedNotice(null);
    setOutOfSupportedAreas(false);
  }, []);

  const enableAutoRegion = useCallback(() => {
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

  return {
    region: REGION_MAP[pref.regionId],
    regionId: pref.regionId,
    mode: pref.mode,
    autoDetectedNotice,
    outOfSupportedAreas,
    selectManualRegion,
    enableAutoRegion,
    dismissAutoNotice,
    dismissOutOfAreaNotice,
  };
}
