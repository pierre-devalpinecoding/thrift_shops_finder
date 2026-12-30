import {
  ChevronDown,
  Heart,
  List,
  LocateFixed,
  Map as MapIcon,
  MapPin,
  Search,
  Settings,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type { GeolocationStatus } from '../../hooks/useGeolocation';
import {
  isRegionId,
  REGIONS,
  type RegionId,
  type RegionSelectionMode,
} from '../../types/region';
import { CATEGORY_MAP, PRODUCT_CATEGORIES, type ProductCategory } from '../../types/shop';
import { CategoryIcon } from '../CategoryIcon';

export type AppTab = 'map' | 'list' | 'favorites' | 'settings';

const RADIUS_OPTIONS: readonly number[] = [1, 2, 5, 10];

const SEARCH_PLACEHOLDER: Record<RegionId, string> = {
  idf: 'Rechercher boutique, ville, 75011…',
  geneva: 'Rechercher boutique, Carouge, 1205…',
  lausanne: 'Rechercher boutique, Lausanne, 1003…',
};

interface TopBarProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  regionId: RegionId;
  regionMode: RegionSelectionMode;
  gpsStatus: GeolocationStatus;
  onSelectRegion: (regionId: RegionId) => void;
  query: string;
  onQueryChange: (q: string) => void;
  selectedCategories: ProductCategory[];
  onToggleCategory: (category: ProductCategory) => void;
  activeFilterCount: number;
  onOpenFilters: () => void;
  favoritesCount: number;
  aroundMeActive: boolean;
  maxDistanceKm: number | null;
  aroundMePending: boolean;
  aroundMeHint: string | null;
  onToggleAroundMe: () => void;
  onSelectMaxDistanceKm: (km: number | null) => void;
  onDismissAroundMeHint: () => void;
}

const DESKTOP_NAV_ITEMS: { id: AppTab; label: string }[] = [
  { id: 'map', label: 'Carte' },
  { id: 'list', label: 'Liste' },
  { id: 'favorites', label: 'Favoris' },
  { id: 'settings', label: 'Réglages' },
];

function NavIcon({ tab }: { tab: AppTab }) {
  switch (tab) {
    case 'map':
      return <MapIcon size={16} aria-hidden="true" />;
    case 'list':
      return <List size={16} aria-hidden="true" />;
    case 'favorites':
      return <Heart size={16} aria-hidden="true" />;
    case 'settings':
      return <Settings size={16} aria-hidden="true" />;
  }
}

export function TopBar({
  activeTab,
  onSelectTab,
  regionId,
  regionMode,
  gpsStatus,
  onSelectRegion,
  query,
  onQueryChange,
  selectedCategories,
  onToggleCategory,
  activeFilterCount,
  onOpenFilters,
  favoritesCount,
  aroundMeActive,
  maxDistanceKm,
  aroundMePending,
  aroundMeHint,
  onToggleAroundMe,
  onSelectMaxDistanceKm,
  onDismissAroundMeHint,
}: TopBarProps) {
  return (
    <header className="app-header">
      <div className="top-bar">
        <div className="brand-group">
          <h1 className="brand-wordmark">TROUVÉ</h1>

          <div className="region-switcher">
            <div className="region-select-wrap">
              <MapPin size={13} className="region-select__icon" aria-hidden="true" />
              <select
                aria-label="Choisir la zone géographique"
                className="region-select"
                value={regionId}
                onChange={(e) => {
                  const next = e.target.value;
                  if (isRegionId(next)) {
                    onSelectRegion(next);
                  }
                }}
              >
                {REGIONS.map((region) => (
                  <option key={region.id} value={region.id}>
                    {region.name}
                  </option>
                ))}
              </select>
              <ChevronDown size={13} className="region-select__chevron" aria-hidden="true" />
            </div>

            {regionMode === 'auto' && gpsStatus === 'granted' && (
              <span className="region-gps-badge">
                <span className="visually-hidden">Détection automatique </span>GPS
              </span>
            )}
          </div>
        </div>

        <nav className="desktop-nav" aria-label="Navigation principale">
          {DESKTOP_NAV_ITEMS.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                className={`desktop-nav__btn ${isActive ? 'desktop-nav__btn--active' : ''}`}
                aria-current={isActive ? 'page' : undefined}
                onClick={() => onSelectTab(item.id)}
              >
                <NavIcon tab={item.id} />
                <span>
                  {item.label}
                  {item.id === 'favorites' && favoritesCount > 0 ? ` (${favoritesCount})` : ''}
                </span>
              </button>
            );
          })}
        </nav>

        <div className="search-filter-row">
          <div className="search-field">
            <label htmlFor="shop-search-input" className="visually-hidden">
              Rechercher une boutique, une ville ou un code postal
            </label>
            <span className="search-field__icon" aria-hidden="true">
              <Search size={16} />
            </span>
            <input
              id="shop-search-input"
              type="search"
              className="search-field__input"
              value={query}
              onChange={(e) => onQueryChange(e.target.value)}
              placeholder={SEARCH_PLACEHOLDER[regionId]}
              autoComplete="off"
            />
            {query && (
              <button
                type="button"
                className="search-field__clear"
                onClick={() => onQueryChange('')}
                aria-label="Effacer la recherche"
              >
                <X size={16} aria-hidden="true" />
              </button>
            )}
          </div>

          <button
            type="button"
            className={`filter-trigger-btn ${activeFilterCount > 0 ? 'filter-trigger-btn--active' : ''}`}
            onClick={onOpenFilters}
            aria-label={
              activeFilterCount > 0
                ? `Filtres (${activeFilterCount} actifs)`
                : 'Ouvrir les filtres'
            }
          >
            <SlidersHorizontal size={16} aria-hidden="true" />
            <span>Filtres</span>
            {activeFilterCount > 0 && (
              <span className="filter-trigger-btn__badge" aria-hidden="true">
                {activeFilterCount}
              </span>
            )}
          </button>
        </div>
      </div>

      <div className="category-rail" role="group" aria-label="Filtres rapides et catégories">
        <button
          type="button"
          className={`category-chip around-me-chip ${aroundMeActive ? 'around-me-chip--active' : ''}`}
          aria-pressed={aroundMeActive}
          onClick={onToggleAroundMe}
        >
          <LocateFixed size={14} aria-hidden="true" />
          <span>
            {aroundMePending
              ? 'Localisation…'
              : aroundMeActive && maxDistanceKm !== null
                ? `Autour de moi · ${maxDistanceKm} km`
                : 'Autour de moi'}
          </span>
        </button>

        <span className="category-rail__divider" aria-hidden="true" />

        {PRODUCT_CATEGORIES.map((cat) => {
          const isSelected = selectedCategories.includes(cat.id);
          const meta = CATEGORY_MAP[cat.id];
          return (
            <button
              key={cat.id}
              type="button"
              className={`category-chip ${isSelected ? 'category-chip--selected' : ''}`}
              aria-pressed={isSelected}
              onClick={() => onToggleCategory(cat.id)}
            >
              <span
                className="category-chip__dot"
                style={{ backgroundColor: meta.color }}
                aria-hidden="true"
              />
              <CategoryIcon category={cat.id} size={14} />
              <span>{cat.shortLabel}</span>
            </button>
          );
        })}
      </div>

      {aroundMeActive && (
        <div className="radius-bar" role="group" aria-label="Rayon autour de moi">
          <span className="eyebrow-tag" style={{ flexShrink: 0 }}>Rayon</span>
          {RADIUS_OPTIONS.map((km) => {
            const selected = maxDistanceKm === km;
            return (
              <button
                key={km}
                type="button"
                className={`radius-pill ${selected ? 'radius-pill--active' : ''}`}
                aria-pressed={selected}
                onClick={() => onSelectMaxDistanceKm(km)}
              >
                {km} km
              </button>
            );
          })}
          <button
            type="button"
            className={`radius-pill ${maxDistanceKm === null ? 'radius-pill--active' : ''}`}
            aria-pressed={maxDistanceKm === null}
            onClick={() => onSelectMaxDistanceKm(null)}
          >
            Tout
          </button>
        </div>
      )}

      {aroundMeHint && (
        <div className="around-me-hint" role="status">
          <span>{aroundMeHint}</span>
          <button
            type="button"
            className="status-banner__close"
            onClick={onDismissAroundMeHint}
            aria-label="Fermer l'indication de localisation"
          >
            <X size={15} aria-hidden="true" />
          </button>
        </div>
      )}
    </header>
  );
}
