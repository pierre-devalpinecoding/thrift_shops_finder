import { SearchX } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { getSubregionLabel } from '../../types/region';
import { CATEGORY_MAP, type UserShopState } from '../../types/shop';
import { formatDistance } from '../../utils/distance';
import type { ShopWithMeta } from '../../utils/filterShops';
import { formatShopAddress, formatShopName } from '../../utils/formatDisplay';
import { buildGoogleMapsUrl } from '../../utils/urls';

const CHUNK_SIZE = 40;
const COUNT_FORMATTER = new Intl.NumberFormat('fr-FR');

interface ShopListProps {
  items: ShopWithMeta[];
  isLoading: boolean;
  error: string | null;
  hasGps: boolean;
  selectedShopId: string | null;
  userShopStates: Record<string, UserShopState>;
  onSelectShop: (shopId: string) => void;
  onToggleFavorite: (shopId: string) => void;
  onOpenDetail: (shopId: string) => void;
  onResetFilters: () => void;
  onRetryLoad: () => void;
  constrainWidth?: boolean;
}

export function ShopList({
  items,
  isLoading,
  error,
  hasGps,
  selectedShopId,
  userShopStates,
  onSelectShop,
  onToggleFavorite,
  onOpenDetail,
  onResetFilters,
  onRetryLoad,
  constrainWidth = false,
}: ShopListProps) {
  const [visibleCount, setVisibleCount] = useState(CHUNK_SIZE);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const rowRefs = useRef<Map<string, HTMLElement>>(new Map());

  useEffect(() => {
    setVisibleCount(CHUNK_SIZE);
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
    }
  }, [items]);

  const selectedIndex = useMemo(() => {
    if (!selectedShopId) return -1;
    return items.findIndex((entry) => entry.shop.id === selectedShopId);
  }, [items, selectedShopId]);

  const isSelectedPromoted = selectedIndex >= visibleCount;

  const visibleItems = useMemo(() => {
    const slice = items.slice(0, visibleCount);
    if (isSelectedPromoted && items[selectedIndex]) {
      return [items[selectedIndex], ...slice];
    }
    return slice;
  }, [items, visibleCount, isSelectedPromoted, selectedIndex]);

  // Keep the selected row visible when selected from the map
  useEffect(() => {
    if (!selectedShopId) return;
    if (isSelectedPromoted) {
      if (scrollContainerRef.current) {
        scrollContainerRef.current.scrollTop = 0;
      }
      return;
    }
    const rowEl = rowRefs.current.get(selectedShopId);
    if (rowEl && typeof rowEl.scrollIntoView === 'function') {
      const reduced =
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      rowEl.scrollIntoView({
        block: 'nearest',
        behavior: reduced ? 'auto' : 'smooth',
      });
    }
  }, [selectedShopId, isSelectedPromoted]);

  const hasMore = visibleCount < items.length;

  useEffect(() => {
    if (!hasMore) return;
    const sentinel = sentinelRef.current;
    const root = scrollContainerRef.current;
    if (!sentinel || typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisibleCount((prev) => Math.min(items.length, prev + CHUNK_SIZE));
        }
      },
      {
        root,
        rootMargin: '240px',
      }
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasMore, items.length, visibleCount]);

  if (isLoading) {
    return (
      <div
        className={`scroll-panel scroll-panel--flush ${constrainWidth ? 'scroll-panel--constrained' : ''}`}
        aria-label="Chargement des boutiques"
      >
        <div className="shop-list-inner">
          <div className="list-header">
            <div className="skeleton-line skeleton-line--title" />
            <div className="skeleton-line skeleton-line--sub" />
          </div>
          <ul className="shop-list" aria-hidden="true">
            {Array.from({ length: 8 }).map((_, idx) => (
              <li key={idx} className="skeleton-row">
                <div className="skeleton-line skeleton-line--name" />
                <div className="skeleton-line skeleton-line--address" />
                <div className="skeleton-line skeleton-line--category" />
              </li>
            ))}
          </ul>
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
          <button type="button" className="btn-accent" onClick={onRetryLoad}>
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
          <SearchX size={26} style={{ color: 'var(--color-muted)' }} aria-hidden="true" />
          <h2 className="state-card__title">Aucune boutique trouvée</h2>
          <p className="state-card__text">
            Essayez d&apos;élargir votre recherche, de retirer certains filtres ou de réinitialiser les critères.
          </p>
          <button type="button" className="btn-accent" onClick={onResetFilters}>
            Réinitialiser les filtres
          </button>
        </div>
      </div>
    );
  }

  const remainingCount = Math.max(0, items.length - visibleItems.length);
  const formattedTotal = COUNT_FORMATTER.format(items.length);

  return (
    <div
      ref={scrollContainerRef}
      className={`scroll-panel scroll-panel--flush ${constrainWidth ? 'scroll-panel--constrained' : ''}`}
    >
      <div className="shop-list-inner">
        <div className="list-header">
          <h2 className="list-header__title">
            {formattedTotal} {items.length <= 1 ? 'boutique' : 'boutiques'}
          </h2>
          <p className="list-header__subtitle">
            {hasGps ? 'Les plus proches de vous' : 'Les plus proches du centre de la carte'}
          </p>
        </div>

        <ul className="shop-list">
          {visibleItems.map(({ shop, distanceMeters }) => {
            const isSelected = shop.id === selectedShopId;
            const displayName = formatShopName(shop.name);
            const displayAddress =
              formatShopAddress(shop.address, shop.postalCode, shop.city) ||
              getSubregionLabel(shop.department);
            const primaryCategory = shop.categories[0] ?? 'general';
            const catLabel = (CATEGORY_MAP[primaryCategory] ?? CATEGORY_MAP.general).shortLabel;
            const distanceLabel = formatDistance(distanceMeters);
            const isFav = Boolean(userShopStates[shop.id]?.isFavorite);

            return (
              <li
                key={shop.id}
                ref={(el) => {
                  if (el) {
                    rowRefs.current.set(shop.id, el);
                  } else {
                    rowRefs.current.delete(shop.id);
                  }
                }}
              >
                <article className={`shop-row ${isSelected ? 'shop-row--selected' : ''}`}>
                  <button
                    type="button"
                    className="shop-row__trigger"
                    aria-expanded={isSelected}
                    onClick={() => onSelectShop(shop.id)}
                  >
                    <div className="shop-row__line1">
                      <h3 className="shop-row__name">{displayName}</h3>
                      {distanceLabel && (
                        <span className="shop-row__distance">{distanceLabel}</span>
                      )}
                    </div>
                    <div className="shop-row__address">{displayAddress}</div>
                    <div className="shop-row__category">{catLabel}</div>
                  </button>

                  {isSelected && (
                    <div className="shop-row__actions" aria-label={`Actions pour ${displayName}`}>
                      <a
                        href={buildGoogleMapsUrl(shop)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="shop-row__btn-primary"
                        aria-label={`Itinéraire vers ${displayName}`}
                      >
                        Itinéraire
                      </a>

                      {shop.instagramUrl && (
                        <a
                          href={shop.instagramUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="shop-row__btn-link"
                          aria-label={`Instagram de ${displayName}`}
                        >
                          Instagram
                        </a>
                      )}

                      {shop.website && (
                        <a
                          href={shop.website}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="shop-row__btn-link"
                          aria-label={`Site web de ${displayName}`}
                        >
                          Site
                        </a>
                      )}

                      <button
                        type="button"
                        className="shop-row__btn-link"
                        aria-pressed={isFav}
                        onClick={() => onToggleFavorite(shop.id)}
                      >
                        {isFav ? 'Gardé' : 'Garder'}
                      </button>

                      <button
                        type="button"
                        className="shop-row__btn-link"
                        onClick={() => onOpenDetail(shop.id)}
                      >
                        Fiche
                      </button>
                    </div>
                  )}
                </article>
              </li>
            );
          })}
        </ul>

        {remainingCount > 0 && (
          <div className="shop-list__more-wrap">
            <div ref={sentinelRef} className="shop-list__sentinel" aria-hidden="true" />
            <button
              type="button"
              className="btn-secondary"
              style={{ width: '100%' }}
              onClick={() => setVisibleCount((prev) => Math.min(items.length, prev + CHUNK_SIZE))}
            >
              Afficher plus ({COUNT_FORMATTER.format(remainingCount)}{' '}
              {remainingCount === 1 ? 'restante' : 'restantes'})
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
