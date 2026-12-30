import { useEffect, useMemo, useState } from 'react';
import { FavoritesView } from './components/FavoritesView/FavoritesView';
import { FilterDialog } from './components/FilterBar/FilterDialog';
import { BottomNavigation } from './components/Layout/BottomNavigation';
import { TopBar, type AppTab } from './components/Layout/TopBar';
import { ShopList } from './components/ListView/ShopList';
import { MapView } from './components/MapView/MapView';
import { OnboardingDialog } from './components/Onboarding/OnboardingDialog';
import { SettingsView } from './components/SettingsView/SettingsView';
import { ShopDetailContent, ShopDetailSheet } from './components/ShopDetail/ShopDetailSheet';
import { ShopPreviewCard } from './components/ShopDetail/ShopPreviewCard';
import { StatusBanners } from './components/StatusBanner/StatusBanners';
import { useGeolocation } from './hooks/useGeolocation';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { useShopFilters } from './hooks/useShopFilters';
import { useShops } from './hooks/useShops';
import { useTheme } from './hooks/useTheme';
import { useUserShopState } from './hooks/useUserShopState';
import { calculateDistanceMeters } from './utils/distance';
import type { ShopWithMeta } from './utils/filterShops';
import { evaluateOpeningHours } from './utils/openingHours';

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
  const { catalogue, shops, isLoading, error, reload } = useShops();
  const { status: gpsStatus, position: userPosition, error: gpsError, requestLocation } = useGeolocation();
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

  const {
    criteria,
    activeFilterCount,
    filteredShops,
    setQuery,
    toggleCategory,
    toggleShopType,
    toggleDepartment,
    setOpenNow,
    setOnlyFavorites,
    setOnlyVisited,
    clearAll,
    clearFiltersOnly,
  } = useShopFilters(shops, userPosition, userShopStates);

  const isDesktop = useIsDesktopSplit();
  const [activeTab, setActiveTab] = useState<AppTab>('map');
  const [selectedShopId, setSelectedShopId] = useState<string | null>(null);
  const [detailSheetOpen, setDetailSheetOpen] = useState(false);
  const [filterDialogOpen, setFilterDialogOpen] = useState(false);
  const [gpsBannerDismissed, setGpsBannerDismissed] = useState(false);
  const [onboardingOpen, setOnboardingOpen] = useState<boolean>(() => !hasSeenOnboarding());

  const selectedItem: ShopWithMeta | null = useMemo(() => {
    if (!selectedShopId) return null;
    const inFiltered = filteredShops.find((item) => item.shop.id === selectedShopId);
    if (inFiltered) return inFiltered;
    const rawShop = shops.find((s) => s.id === selectedShopId);
    if (!rawShop) return null;
    return {
      shop: rawShop,
      distanceMeters: userPosition
        ? calculateDistanceMeters(
            userPosition.lat,
            userPosition.lng,
            rawShop.latitude,
            rawShop.longitude
          )
        : null,
      openStatus: evaluateOpeningHours(rawShop.openingHours),
    };
  }, [selectedShopId, filteredShops, shops, userPosition]);

  const handleSelectShopFromMap = (shopId: string) => {
    setSelectedShopId(shopId);
    if (!isDesktop) {
      // On mobile map, first tap opens preview card (unless already selected)
      setDetailSheetOpen(false);
    }
  };

  const handleSelectShopFromList = (shopId: string) => {
    setSelectedShopId(shopId);
    if (isDesktop) {
      setActiveTab('map');
    } else {
      setDetailSheetOpen(true);
    }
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

  return (
    <div className="app-shell">
      <TopBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        query={criteria.query}
        onQueryChange={setQuery}
        selectedCategories={criteria.categories}
        onToggleCategory={toggleCategory}
        activeFilterCount={activeFilterCount}
        onOpenFilters={() => setFilterDialogOpen(true)}
        favoritesCount={userStats.favoritesCount}
      />

      <StatusBanners
        isOnline={isOnline}
        gpsStatus={gpsStatus}
        gpsBannerDismissed={gpsBannerDismissed}
        onDismissGpsBanner={() => setGpsBannerDismissed(true)}
        onOpenSettings={() => setActiveTab('settings')}
      />

      <main className="app-main">
        {activeTab === 'map' && (
          <div className={isDesktop ? 'split-layout' : 'view-panel'}>
            <div className={isDesktop ? 'split-layout__map' : 'view-panel'}>
              <MapView
                items={filteredShops}
                selectedShopId={selectedShopId}
                onSelectShop={handleSelectShopFromMap}
                userPosition={userPosition}
                gpsStatus={gpsStatus}
                onRequestLocation={requestLocation}
                onSwitchToList={() => setActiveTab('list')}
                hideResultsDock={isDesktop || Boolean(selectedItem)}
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

            {isDesktop && (
              <aside className="split-layout__side" aria-label="Résultats et fiche boutique">
                {selectedItem ? (
                  <ShopDetailContent
                    item={selectedItem}
                    userState={userShopStates[selectedItem.shop.id]}
                    onToggleFavorite={toggleFavorite}
                    onToggleVisited={toggleVisited}
                    onNoteChange={setNote}
                    onClose={() => setSelectedShopId(null)}
                  />
                ) : (
                  <ShopList
                    items={filteredShops}
                    isLoading={isLoading}
                    error={error}
                    hasGps={Boolean(userPosition)}
                    userShopStates={userShopStates}
                    onSelectShop={(id) => setSelectedShopId(id)}
                    onResetFilters={clearAll}
                    onRetryLoad={reload}
                  />
                )}
              </aside>
            )}
          </div>
        )}

        {activeTab === 'list' && (
          <div className="view-panel">
            <ShopList
              items={filteredShops}
              isLoading={isLoading}
              error={error}
              hasGps={Boolean(userPosition)}
              userShopStates={userShopStates}
              onSelectShop={handleSelectShopFromList}
              onResetFilters={clearAll}
              onRetryLoad={reload}
            />
          </div>
        )}

        {activeTab === 'favorites' && (
          <div className="view-panel">
            <FavoritesView
              shops={shops}
              userShopStates={userShopStates}
              userPosition={userPosition}
              onSelectShop={handleSelectShopFromList}
              onToggleFavorite={toggleFavorite}
              onToggleVisited={toggleVisited}
              onExploreMap={() => setActiveTab('map')}
            />
          </div>
        )}

        {activeTab === 'settings' && (
          <div className="view-panel">
            <SettingsView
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

      {!isDesktop && selectedItem && (
        <ShopDetailSheet
          open={detailSheetOpen}
          onClose={() => setDetailSheetOpen(false)}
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
        resultCount={filteredShops.length}
        onToggleCategory={toggleCategory}
        onToggleShopType={toggleShopType}
        onToggleDepartment={toggleDepartment}
        onToggleOpenNow={setOpenNow}
        onToggleOnlyFavorites={setOnlyFavorites}
        onToggleOnlyVisited={setOnlyVisited}
        onClearAll={clearFiltersOnly}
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
