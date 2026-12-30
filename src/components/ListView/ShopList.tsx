import { Heart, MapPin, SearchX } from 'lucide-react';
import { CATEGORY_MAP, SHOP_TYPE_MAP, type UserShopState } from '../../types/shop';
import { formatDistance } from '../../utils/distance';
import type { ShopWithMeta } from '../../utils/filterShops';
import { getOpenStatusLabel } from '../../utils/openingHours';
import { CategoryIcon } from '../CategoryIcon';
import { ShopMedia } from '../ShopDetail/ShopImage';

interface ShopListProps {
  items: ShopWithMeta[];
  isLoading: boolean;
  error: string | null;
  hasGps: boolean;
  userShopStates: Record<string, UserShopState>;
  onSelectShop: (shopId: string) => void;
  onResetFilters: () => void;
  onRetryLoad: () => void;
}

export function ShopList({
  items,
  isLoading,
  error,
  hasGps,
  userShopStates,
  onSelectShop,
  onResetFilters,
  onRetryLoad,
}: ShopListProps) {
  if (isLoading) {
    return (
      <div className="scroll-panel" aria-label="Chargement des boutiques">
        <div className="shop-list">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div key={idx} className="skeleton-card" />
          ))}
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="scroll-panel">
        <div className="state-card" role="alert">
          <h2 className="state-card__title">Catalogue indisponible</h2>
          <p className="state-card__text">
            Impossible de charger les boutiques ({error}). Vérifiez votre connexion et réessayez.
          </p>
          <button type="button" className="btn-primary" onClick={onRetryLoad}>
            Réessayer
          </button>
        </div>
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="scroll-panel">
        <div className="state-card">
          <SearchX size={28} style={{ color: 'var(--color-muted)' }} aria-hidden="true" />
          <h2 className="state-card__title">Aucune boutique trouvée</h2>
          <p className="state-card__text">
            Essayez d&apos;élargir votre recherche, de retirer certains filtres ou de réinitialiser les critères.
          </p>
          <button type="button" className="btn-primary" onClick={onResetFilters}>
            Réinitialiser les filtres
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="scroll-panel">
      <div className="list-header">
        <span className="eyebrow-tag">
          {items.length} {items.length <= 1 ? 'boutique' : 'boutiques'}
        </span>
        <span style={{ fontSize: 12, color: 'var(--color-muted)' }}>
          {hasGps ? 'Triées par distance GPS' : 'Tri alphabétique (sans GPS)'}
        </span>
      </div>

      <ul className="shop-list">
        {items.map(({ shop, distanceMeters, openStatus }) => {
          const primaryCategory = shop.categories[0] ?? 'general';
          const catMeta = CATEGORY_MAP[primaryCategory] ?? CATEGORY_MAP.general;
          const shopTypeLabel = SHOP_TYPE_MAP[shop.shopType]?.label ?? shop.shopType;
          const distanceLabel = formatDistance(distanceMeters);
          const isFav = Boolean(userShopStates[shop.id]?.isFavorite);
          const locationLine = [shop.address, shop.postalCode, shop.city].filter(Boolean).join(', ');

          return (
            <li key={shop.id}>
              <button
                type="button"
                className="shop-list-card"
                onClick={() => onSelectShop(shop.id)}
              >
                <div className="shop-list-card__media">
                  <ShopMedia
                    image={shop.images[0]}
                    primaryCategory={primaryCategory}
                    shopName={shop.name}
                    compact
                  />
                </div>

                <div className="shop-list-card__body">
                  <div>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                      }}
                    >
                      <span className="eyebrow-tag">{shopTypeLabel}</span>
                      {isFav && (
                        <Heart
                          size={14}
                          fill="var(--color-accent)"
                          color="var(--color-accent)"
                          aria-label="En favori"
                        />
                      )}
                    </div>

                    <h3 className="shop-list-card__title">{shop.name}</h3>

                    <div className="shop-list-card__address">
                      <MapPin
                        size={11}
                        style={{ display: 'inline', verticalAlign: '-1px', marginRight: 4 }}
                        aria-hidden="true"
                      />
                      {locationLine || `${shop.department}`}
                    </div>
                  </div>

                  <div className="shop-list-card__footer">
                    <span
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 5,
                        fontSize: 11,
                        fontWeight: 600,
                      }}
                    >
                      <span
                        className="category-tag__dot"
                        style={{ backgroundColor: catMeta.color }}
                        aria-hidden="true"
                      />
                      <CategoryIcon category={primaryCategory} size={12} />
                      <span>{catMeta.shortLabel}</span>
                    </span>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      {distanceLabel && (
                        <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--color-muted)' }}>
                          {distanceLabel}
                        </span>
                      )}
                      <span className={`status-badge status-badge--${openStatus}`}>
                        {getOpenStatusLabel(openStatus)}
                      </span>
                    </div>
                  </div>
                </div>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
