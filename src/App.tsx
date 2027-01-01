import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FavoritesView } from './components/FavoritesView/FavoritesView';
import { FilterDialog } from './components/FilterBar/FilterDialog';
import { BottomNavigation } from './components/Layout/BottomNavigation';
import { RegionPickerDialog } from './components/Layout/RegionPickerDialog';
import { TopBar, type AppTab } from './components/Layout/TopBar';
import { ShopList } from './components/ListView/ShopList';
import { MapView } from './components/MapView/MapView';
import { OnboardingDialog } from './components/Onboarding/OnboardingDialog';
import { SettingsView } from './components/SettingsView/SettingsView';
import { ShopDetailSheet } from './components/ShopDetail/ShopDetailSheet';
import { ShopPreviewCard } from './components/ShopDetail/ShopPreviewCard';
import { StatusBanners } from './components/StatusBanner/StatusBanners';
import { useGeolocation } from './hooks/useGeolocation';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { useRegion } from './hooks/useRegion';
import { useRegions } from './hooks/useRegions';
import { useShopFilters } from './hooks/useShopFilters';
import { useShops } from './hooks/useShops';
import { useTheme } from './hooks/useTheme';
import { useUserShopState } from './hooks/useUserShopState';
import type { RegionId } from './types/region';
import { calculateDistanceMeters } from './utils/distance';
import type { ShopWithMeta } from './utils/filterShops';
import { evaluateOpeningHours } from './utils/openingHours';
import { getShopIdFromUrl, syncShopIdToUrl } from './utils/urls';

const ONBOARDING_STORAGE_KEY = 'trouve_onboarding_seen_v1';

function hasSeenOnboarding(): boolean {
  try {
    return window.localStorage.getItem(ONBOARDING_STORAGE_KEY) === '1';
  } catch {
    return true;
  }
}

function markOnboardingSeen(): void {
  try {
    window.localStorage.setItem(ONBOARDING_STORAGE_KEY, '1');
  } catch {
    // Ignore storage errors
  }
}

function useIsDesktopSplit(): boolean {
  const [matches, setMatches] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 768px)').matches : false
  );

  useEffect(() => {
    const media = window.matchMedia('(min-width: 768px)');
    const onChange = (event: MediaQueryListEvent) => setMatches(event.matches);
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);

  return matches;
}

export function App() {
  const { status: gpsStatus, position: userPosition, error: gpsError, requestLocation } = useGeolocation();
  const { regions } = useRegions();
  const {
    region,
    regionId,
    mode: regionMode,
    autoDetectedNotice,
    outOfSupportedAreas,
    selectManualRegion,
    enableAutoRegion,
    dismissAutoNotice,
    dismissOutOfAreaNotice,
  } = useRegion(userPosition, regions);
  const { catalogue, shops, isLoading, error, reload } = useShops(region);
  const isOnline = useOnlineStatus();
  const { preference: themePreference, systemPrefersDark, setPreference: setThemePreference } = useTheme();
  const {
    userShopStates,
    stats: userStats,
    storageWarning,
    toggleFavorite,
    toggleVisited,
    setNote,
    exportData,
    importData,
  } = useUserShopState();

  const [mapCenter, setMapCenter] = useState<{ lat: number; lng: number }>(() => ({
    lat: region.center[0],
    lng: region.center[1],
  }));
  const [mapZoom, setMapZoom] = useState<number>(region.defaultZoom);

  const handleMapCenterChange = useCallback(
    (center: { lat: number; lng: number }, zoom: number) => {
      setMapCenter(center);
      setMapZoom(zoom);
    },
    []
  );

  const {
    criteria,
    activeFilterCount,
    filteredShops,
    setQuery,
    toggleCategory,
    clearCategories,
    toggleShopType,
    toggleDepartment,
    setOpenNow,
    setOnlyFavorites,
    setOnlyVisited,
    setMaxDistanceKm,
    setMapBounds,
    clearAll,
    clearFiltersOnly,
    clearRegionScopedFilters,
  } = useShopFilters(shops, userPosition, userShopStates, mapCenter);

  const isDesktop = useIsDesktopSplit();
  const [activeTab, setActiveTab] = useState<AppTab>('map');
  const [selectedShopId, setSelectedShopId] = useState<string | null>(null);
  const [detailSheetOpen, setDetailSheetOpen] = useState(false);
  const [filterDialogOpen, setFilterDialogOpen] = useState(false);
  const [regionPickerOpen, setRegionPickerOpen] = useState(false);
  const [gpsBannerDismissed, setGpsBannerDismissed] = useState(false);
  const [onboardingOpen, setOnboardingOpen] = useState<boolean>(() => !hasSeenOnboarding());
  const [pendingRadiusKm, setPendingRadiusKm] = useState<number | null>(null);
  const [aroundMeHint, setAroundMeHint] = useState<string | null>(null);
  const [flyToUserTrigger, setFlyToUserTrigger] = useState(0);
  const initialDeepLinkRef = useRef<string | null>(getShopIdFromUrl());
  const [deepLinkResolved, setDeepLinkResolved] = useState(false);
  const prevRegionIdRef = useRef<RegionId>(regionId);

  const availableSubregions = useMemo(() => {
    const set = new Set<string>();
    for (const shop of shops) {
      const code = shop.department?.trim();
      if (code) {
        set.add(code);
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'fr', { numeric: true }));
  }, [shops]);

  // Clear region-scoped filters, mapCenter fallback, & active selection when region changes
  useEffect(() => {
    if (prevRegionIdRef.current === regionId) return;
    prevRegionIdRef.current = regionId;

    setMapCenter({ lat: region.center[0], lng: region.center[1] });
    setMapZoom(region.defaultZoom);

    const userFarFromRegion = userPosition
      ? calculateDistanceMeters(
          userPosition.lat,
          userPosition.lng,
          region.center[0],
          region.center[1]
        ) > 100_000
      : false;

    clearRegionScopedFilters(userFarFromRegion);
    setPendingRadiusKm(null);
    setAroundMeHint(null);

    if (deepLinkResolved || !initialDeepLinkRef.current) {
      setSelectedShopId(null);
      setDetailSheetOpen(false);
    }
  }, [regionId, region.center, region.defaultZoom, userPosition, clearRegionScopedFilters, deepLinkResolved]);

  // Resolve ?shop=<id> deep link once shops catalogue finishes loading
  useEffect(() => {
    if (isLoading || deepLinkResolved) return;
    const targetId = initialDeepLinkRef.current;
    initialDeepLinkRef.current = null;
    if (targetId && shops.some((s) => s.id === targetId)) {
      setSelectedShopId(targetId);
      setActiveTab('map');
      setDetailSheetOpen(true);
    }
    setDeepLinkResolved(true);
  }, [isLoading, shops, deepLinkResolved]);

  // Keep ?region=<id>&shop=<id> query parameters in sync with active selection
  useEffect(() => {
    if (!deepLinkResolved) return;
    syncShopIdToUrl(selectedShopId, regionId);
  }, [selectedShopId, regionId, deepLinkResolved]);

  // Complete queued "Autour de moi" activation as soon as GPS arrives (or show hint if denied)
  useEffect(() => {
    if (pendingRadiusKm === null) return;
    if (userPosition) {
      setMaxDistanceKm(pendingRadiusKm);
      setPendingRadiusKm(null);
      setAroundMeHint(null);
      setFlyToUserTrigger((n) => n + 1);
    } else if (gpsStatus === 'denied' || gpsStatus === 'unavailable' || gpsStatus === 'error') {
      setPendingRadiusKm(null);
      setAroundMeHint(
        'Position GPS indisponible ou refusée. Activez la localisation ou utilisez « Chercher dans cette zone » sur la carte.'
      );
    }
  }, [pendingRadiusKm, userPosition, gpsStatus, setMaxDistanceKm]);

  const selectedItem: ShopWithMeta | null = useMemo(() => {
    if (!selectedShopId) return null;
    const inFiltered = filteredShops.find((item) => item.shop.id === selectedShopId);
    if (inFiltered) return inFiltered;
    const rawShop = shops.find((s) => s.id === selectedShopId);
    if (!rawShop) return null;
    const origin = userPosition ?? mapCenter;
    return {
      shop: rawShop,
      distanceMeters: origin
        ? calculateDistanceMeters(origin.lat, origin.lng, rawShop.latitude, rawShop.longitude)
        : null,
      openStatus: evaluateOpeningHours(rawShop.openingHours),
    };
  }, [selectedShopId, filteredShops, shops, userPosition, mapCenter]);

  const handleSelectShopFromMap = (shopId: string) => {
    setSelectedShopId(shopId);
    if (!isDesktop) {
      setDetailSheetOpen(false);
    }
  };

  const handleOpenDetail = (shopId: string) => {
    setSelectedShopId(shopId);
    setDetailSheetOpen(true);
  };

  const handleEnableLocationFromOnboarding = () => {
    markOnboardingSeen();
    setOnboardingOpen(false);
    requestLocation();
  };

  const handleSkipOnboarding = () => {
    markOnboardingSeen();
    setOnboardingOpen(false);
  };

  const gpsBlockedHint =
    'Position GPS indisponible ou refusée. Activez la localisation ou utilisez « Chercher dans cette zone » sur la carte.';

  const handleToggleAroundMe = () => {
    setAroundMeHint(null);
    if (userPosition) {
      if (criteria.maxDistanceKm !== null) {
        setMaxDistanceKm(null);
      } else {
        setMaxDistanceKm(2);
        setFlyToUserTrigger((n) => n + 1);
      }
      return;
    }

    if (gpsStatus === 'denied' || gpsStatus === 'unavailable') {
      setAroundMeHint(gpsBlockedHint);
      return;
    }

    setPendingRadiusKm(2);
    requestLocation();
  };

  const handleSelectMaxDistanceKm = (km: number | null) => {
    setAroundMeHint(null);
    if (km === null) {
      setPendingRadiusKm(null);
      setMaxDistanceKm(null);
      return;
    }

    if (userPosition) {
      setMaxDistanceKm(km);
      setFlyToUserTrigger((n) => n + 1);
      return;
    }

    if (gpsStatus === 'denied' || gpsStatus === 'unavailable') {
      setAroundMeHint(gpsBlockedHint);
      return;
    }

    setPendingRadiusKm(km);
    requestLocation();
  };

  const handleEnableAutoRegion = () => {
    enableAutoRegion();
    if (gpsStatus !== 'granted') {
      requestLocation();
    }
  };

  const aroundMeActive = criteria.maxDistanceKm !== null && Boolean(userPosition);
  void mapZoom;

  return (
    <div className="app-shell">
      <TopBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        region={region}
        regionMode={regionMode}
        gpsStatus={gpsStatus}
        onOpenRegionPicker={() => setRegionPickerOpen(true)}
        query={criteria.query}
        onQueryChange={setQuery}
        selectedCategories={criteria.categories}
        onToggleCategory={toggleCategory}
        onClearCategories={clearCategories}
        activeFilterCount={activeFilterCount}
        onOpenFilters={() => setFilterDialogOpen(true)}
        favoritesCount={userStats.favoritesCount}
        aroundMeActive={aroundMeActive}
        maxDistanceKm={criteria.maxDistanceKm}
        aroundMePending={pendingRadiusKm !== null}
        aroundMeHint={aroundMeHint}
        onSelectMaxDistanceKm={handleSelectMaxDistanceKm}
        onDismissAroundMeHint={() => setAroundMeHint(null)}
      />

      <StatusBanners
        isOnline={isOnline}
        gpsStatus={gpsStatus}
        gpsBannerDismissed={gpsBannerDismissed}
        onDismissGpsBanner={() => setGpsBannerDismissed(true)}
        onOpenSettings={() => setActiveTab('settings')}
        regionName={region.name}
        autoDetectedNotice={autoDetectedNotice}
        onDismissAutoNotice={dismissAutoNotice}
        outOfSupportedAreas={outOfSupportedAreas}
        onDismissOutOfAreaNotice={dismissOutOfAreaNotice}
      />

      <main className="app-main">
        {activeTab === 'map' && (
          <div className={isDesktop ? 'split-layout' : 'view-panel'}>
            {isDesktop && (
              <aside className="split-layout__side" aria-label="Liste des boutiques">
                <ShopList
                  items={filteredShops}
                  isLoading={isLoading}
                  error={error}
                  hasGps={Boolean(userPosition)}
                  selectedShopId={selectedShopId}
                  userShopStates={userShopStates}
                  onSelectShop={(id) => setSelectedShopId(id)}
                  onToggleFavorite={toggleFavorite}
                  onOpenDetail={handleOpenDetail}
                  onResetFilters={clearAll}
                  onRetryLoad={reload}
                />
              </aside>
            )}

            <div className={isDesktop ? 'split-layout__map' : 'view-panel'}>
              <MapView
                region={region}
                items={filteredShops}
                selectedShopId={selectedShopId}
                onSelectShop={handleSelectShopFromMap}
                userPosition={userPosition}
                gpsStatus={gpsStatus}
                onRequestLocation={requestLocation}
                onSwitchToList={() => setActiveTab('list')}
                activeMapBounds={criteria.mapBounds}
                onSearchInBounds={setMapBounds}
                onClearMapBounds={() => setMapBounds(null)}
                flyToUserTrigger={flyToUserTrigger}
                hideResultsDock={isDesktop || Boolean(selectedItem)}
                onMapCenterChange={handleMapCenterChange}
              />

              {!isDesktop && selectedItem && !detailSheetOpen && (
                <ShopPreviewCard
                  item={selectedItem}
                  userState={userShopStates[selectedItem.shop.id]}
                  onToggleFavorite={toggleFavorite}
                  onOpenDetail={() => setDetailSheetOpen(true)}
                  onClose={() => setSelectedShopId(null)}
                />
              )}
            </div>
          </div>
        )}

        {activeTab === 'list' && (
          <div className="view-panel">
            <ShopList
              items={filteredShops}
              isLoading={isLoading}
              error={error}
              hasGps={Boolean(userPosition)}
              selectedShopId={selectedShopId}
              userShopStates={userShopStates}
              onSelectShop={(id) => setSelectedShopId(id)}
              onToggleFavorite={toggleFavorite}
              onOpenDetail={handleOpenDetail}
              onResetFilters={clearAll}
              onRetryLoad={reload}
              constrainWidth
            />
          </div>
        )}

        {activeTab === 'favorites' && (
          <div className="view-panel">
            <FavoritesView
              shops={shops}
              regionName={region.name}
              userShopStates={userShopStates}
              userPosition={userPosition}
              referencePosition={mapCenter}
              onSelectShop={handleOpenDetail}
              onToggleFavorite={toggleFavorite}
              onToggleVisited={toggleVisited}
              onExploreMap={() => setActiveTab('map')}
            />
          </div>
        )}

        {activeTab === 'settings' && (
          <div className="view-panel">
            <SettingsView
              region={region}
              regions={regions}
              regionMode={regionMode}
              outOfSupportedAreas={outOfSupportedAreas}
              onSelectManualRegion={selectManualRegion}
              onEnableAutoRegion={enableAutoRegion}
              onOpenRegionPicker={() => setRegionPickerOpen(true)}
              catalogue={catalogue}
              isOnline={isOnline}
              themePreference={themePreference}
              systemPrefersDark={systemPrefersDark}
              onChangeTheme={setThemePreference}
              gpsStatus={gpsStatus}
              gpsError={gpsError}
              onRequestLocation={requestLocation}
              userStats={userStats}
              storageWarning={storageWarning}
              onExportData={exportData}
              onImportData={importData}
            />
          </div>
        )}
      </main>

      <BottomNavigation
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        favoritesCount={userStats.favoritesCount}
      />

      {selectedItem && (
        <ShopDetailSheet
          open={detailSheetOpen}
          onClose={() => setDetailSheetOpen(false)}
          regionId={regionId}
          item={selectedItem}
          userState={userShopStates[selectedItem.shop.id]}
          onToggleFavorite={toggleFavorite}
          onToggleVisited={toggleVisited}
          onNoteChange={setNote}
        />
      )}

      <FilterDialog
        open={filterDialogOpen}
        onClose={() => setFilterDialogOpen(false)}
        criteria={criteria}
        hasGps={Boolean(userPosition)}
        aroundMeActive={aroundMeActive}
        aroundMePending={pendingRadiusKm !== null}
        resultCount={filteredShops.length}
        availableSubregions={availableSubregions}
        subregionLabel={region.subregionLabel}
        onToggleCategory={toggleCategory}
        onToggleShopType={toggleShopType}
        onToggleDepartment={toggleDepartment}
        onToggleOpenNow={setOpenNow}
        onToggleOnlyFavorites={setOnlyFavorites}
        onToggleOnlyVisited={setOnlyVisited}
        onToggleAroundMe={handleToggleAroundMe}
        onSelectMaxDistanceKm={handleSelectMaxDistanceKm}
        onClearAll={clearFiltersOnly}
      />

      <RegionPickerDialog
        open={regionPickerOpen}
        onClose={() => setRegionPickerOpen(false)}
        regions={regions}
        selectedRegionId={regionId}
        mode={regionMode}
        onSelectRegion={selectManualRegion}
        onEnableAutoRegion={handleEnableAutoRegion}
      />

      <OnboardingDialog
        open={onboardingOpen}
        onEnableLocation={handleEnableLocationFromOnboarding}
        onContinueWithoutLocation={handleSkipOnboarding}
      />
    </div>
  );
}

export default App;
