import { Heart, List, Map as MapIcon, Search, Settings, SlidersHorizontal, X } from 'lucide-react';
import { CATEGORY_MAP, PRODUCT_CATEGORIES, type ProductCategory } from '../../types/shop';
import { CategoryIcon } from '../CategoryIcon';

export type AppTab = 'map' | 'list' | 'favorites' | 'settings';

interface TopBarProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  query: string;
  onQueryChange: (q: string) => void;
  selectedCategories: ProductCategory[];
  onToggleCategory: (category: ProductCategory) => void;
  activeFilterCount: number;
  onOpenFilters: () => void;
  favoritesCount: number;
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
  query,
  onQueryChange,
  selectedCategories,
  onToggleCategory,
  activeFilterCount,
  onOpenFilters,
  favoritesCount,
}: TopBarProps) {
  return (
    <header className="app-header">
      <div className="top-bar">
        <div className="brand-group">
          <h1 className="brand-wordmark">TROUVÉ</h1>
          <span className="brand-eyebrow">Paris &amp; Île-de-France</span>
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
              placeholder="Rechercher boutique, ville, 75011…"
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

      <div className="category-rail" role="group" aria-label="Filtrer par catégorie">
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
    </header>
  );
}
