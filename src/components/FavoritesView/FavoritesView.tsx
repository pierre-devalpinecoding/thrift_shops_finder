import { useMemo, useState } from 'react';
import { CheckCircle2, Globe, Heart, Instagram, MapPin } from 'lucide-react';
import { getSubregionLabel } from '../../types/region';
import { CATEGORY_MAP, SHOP_TYPE_MAP, type Shop, type UserShopState } from '../../types/shop';
import { calculateDistanceMeters, formatDistance } from '../../utils/distance';
import { getDefaultShopImage } from '../../utils/images';
import { CategoryIcon } from '../CategoryIcon';
import { ShopMedia } from '../ShopDetail/ShopImage';

interface FavoritesViewProps {
  shops: Shop[];
  regionName: string;
  userShopStates: Record<string, UserShopState>;
  userPosition: { lat: number; lng: number } | null;
  onSelectShop: (shopId: string) => void;
  onToggleFavorite: (shopId: string) => void;
  onToggleVisited: (shopId: string) => void;
  onExploreMap: () => void;
}

export function FavoritesView({
  shops,
  regionName,
  userShopStates,
  userPosition,
  onSelectShop,
  onToggleFavorite,
  onToggleVisited,
  onExploreMap,
}: FavoritesViewProps) {
  const [segment, setSegment] = useState<'favorites' | 'visited'>('favorites');

  const items = useMemo(() => {
    return shops
      .filter((shop) => {
        const state = userShopStates[shop.id];
        if (!state) return false;
        return segment === 'favorites' ? state.isFavorite : state.isVisited;
      })
      .map((shop) => ({
        shop,
        state: userShopStates[shop.id],
        distanceMeters: userPosition
          ? calculateDistanceMeters(
              userPosition.lat,
              userPosition.lng,
              shop.latitude,
              shop.longitude
            )
          : null,
      }))
      .sort((a, b) => {
        if (a.distanceMeters !== null && b.distanceMeters !== null) {
          return a.distanceMeters - b.distanceMeters;
        }
        return a.shop.name.localeCompare(b.shop.name, 'fr');
      });
  }, [shops, userShopStates, segment, userPosition]);

  const {
    activeFavCount,
    activeVisitedCount,
    otherFavCount,
    otherVisitedCount,
  } = useMemo(() => {
    let activeFav = 0;
    let activeVisited = 0;
    for (const shop of shops) {
      const state = userShopStates[shop.id];
      if (!state) continue;
      if (state.isFavorite) activeFav += 1;
      if (state.isVisited) activeVisited += 1;
    }

    let totalFav = 0;
    let totalVisited = 0;
    for (const state of Object.values(userShopStates)) {
      if (state.isFavorite) totalFav += 1;
      if (state.isVisited) totalVisited += 1;
    }

    return {
      activeFavCount: activeFav,
      activeVisitedCount: activeVisited,
      otherFavCount: shops.length > 0 ? Math.max(0, totalFav - activeFav) : 0,
      otherVisitedCount: shops.length > 0 ? Math.max(0, totalVisited - activeVisited) : 0,
    };
  }, [shops, userShopStates]);

  const otherSegmentCount = segment === 'favorites' ? otherFavCount : otherVisitedCount;
  const otherRegionMessage =
    otherSegmentCount > 0
      ? segment === 'favorites'
        ? `${otherSegmentCount} ${otherSegmentCount > 1 ? 'autres favoris enregistrés' : 'autre favori enregistré'} dans une autre zone — changez de zone en haut pour ${otherSegmentCount > 1 ? 'les' : 'le'} voir.`
        : `${otherSegmentCount} ${otherSegmentCount > 1 ? 'autres boutiques visitées enregistrées' : 'autre boutique visitée enregistrée'} dans une autre zone — changez de zone en haut pour ${otherSegmentCount > 1 ? 'les' : 'la'} voir.`
      : null;

  return (
    <div className="scroll-panel">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
        <div className="segmented-control" role="tablist" aria-label="Collections enregistrées">
          <button
            type="button"
            role="tab"
            aria-selected={segment === 'favorites'}
            className={`segmented-control__btn ${segment === 'favorites' ? 'segmented-control__btn--active' : ''}`}
            onClick={() => setSegment('favorites')}
          >
            Favoris ({activeFavCount})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={segment === 'visited'}
            className={`segmented-control__btn ${segment === 'visited' ? 'segmented-control__btn--active' : ''}`}
            onClick={() => setSegment('visited')}
          >
            Visités ({activeVisitedCount})
          </button>
        </div>

        <span className="eyebrow-tag">{regionName}</span>
      </div>

      {otherRegionMessage && (
        <div className="favorites-other-region-note" role="status">
          <MapPin size={15} aria-hidden="true" style={{ flexShrink: 0 }} />
          <span>{otherRegionMessage}</span>
        </div>
      )}

      {items.length === 0 ? (
        <div className="state-card">
          {segment === 'favorites' ? (
            <Heart size={28} style={{ color: 'var(--color-muted)' }} aria-hidden="true" />
          ) : (
            <CheckCircle2 size={28} style={{ color: 'var(--color-muted)' }} aria-hidden="true" />
          )}
          <h2 className="state-card__title">
            {segment === 'favorites'
              ? 'Aucun favori pour le moment'
              : 'Aucune boutique visitée'}
          </h2>
          <p className="state-card__text">
            {segment === 'favorites'
              ? `Touchez le cœur sur une fiche boutique de ${regionName} pour retrouver facilement vos adresses préférées ici.`
              : `Marquez les boutiques que vous avez déjà visitées dans ${regionName} pour suivre votre parcours de chine.`}
          </p>
          <button type="button" className="btn-primary" onClick={onExploreMap}>
            Explorer la carte
          </button>
        </div>
      ) : (
        <ul className="favorites-grid">
          {items.map(({ shop, state, distanceMeters }) => {
            const primaryCategory = shop.categories[0] ?? 'general';
            const catMeta = CATEGORY_MAP[primaryCategory] ?? CATEGORY_MAP.general;
            const shopTypeLabel = SHOP_TYPE_MAP[shop.shopType]?.label ?? shop.shopType;
            const distanceLabel = formatDistance(distanceMeters);
            const locationText = [shop.city, getSubregionLabel(shop.department)]
              .filter(Boolean)
              .join(' · ');

            return (
              <li key={shop.id} className="favorite-card">
                <div className="favorite-card__media">
                  <ShopMedia
                    image={getDefaultShopImage(shop.images)}
                    primaryCategory={primaryCategory}
                    shopName={shop.name}
                    compact
                  />
                  <div className="favorite-card__overlay-actions">
                    <button
                      type="button"
                      className="favorite-card__circle-btn"
                      onClick={() => onToggleVisited(shop.id)}
                      aria-pressed={state.isVisited}
                      aria-label={
                        state.isVisited
                          ? `Retirer ${shop.name} des visités`
                          : `Marquer ${shop.name} comme visité`
                      }
                    >
                      <span className="favorite-card__circle-inner">
                        <CheckCircle2
                          size={17}
                          color={state.isVisited ? '#1E5A36' : '#191916'}
                          aria-hidden="true"
                        />
                      </span>
                    </button>
                    <button
                      type="button"
                      className="favorite-card__circle-btn"
                      onClick={() => onToggleFavorite(shop.id)}
                      aria-pressed={state.isFavorite}
                      aria-label={
                        state.isFavorite
                          ? `Retirer ${shop.name} des favoris`
                          : `Ajouter ${shop.name} aux favoris`
                      }
                    >
                      <span className="favorite-card__circle-inner">
                        <Heart
                          size={17}
                          color={state.isFavorite ? '#D94A32' : '#191916'}
                          fill={state.isFavorite ? '#D94A32' : 'none'}
                          aria-hidden="true"
                        />
                      </span>
                    </button>
                  </div>
                </div>

                <button
                  type="button"
                  className="favorite-card__open-btn"
                  onClick={() => onSelectShop(shop.id)}
                >
                  <span className="eyebrow-tag">{shopTypeLabel}</span>
                  <h3 className="favorite-card__title">{shop.name}</h3>
                  <div style={{ fontSize: 11, color: 'var(--color-muted)' }}>
                    {locationText}
                    {distanceLabel ? ` · ${distanceLabel}` : ''}
                  </div>
                  <div
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                      fontSize: 11,
                      fontWeight: 600,
                      marginTop: 2,
                    }}
                  >
                    <span
                      className="category-tag__dot"
                      style={{ backgroundColor: catMeta.color }}
                      aria-hidden="true"
                    />
                    <CategoryIcon category={primaryCategory} size={11} />
                    <span>{catMeta.shortLabel}</span>
                  </div>
                  {state.note && state.note.trim() && (
                    <p className="favorite-card__note">« {state.note.trim()} »</p>
                  )}
                </button>

                {(shop.website || shop.instagramUrl) && (
                  <div className="favorite-card__links" aria-label={`Liens externes de ${shop.name}`}>
                    {shop.website && (
                      <a
                        href={shop.website}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="shop-tile-link"
                        aria-label={`Site web de ${shop.name}`}
                      >
                        <Globe size={12} aria-hidden="true" />
                        <span>Site</span>
                      </a>
                    )}
                    {shop.instagramUrl && (
                      <a
                        href={shop.instagramUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="shop-tile-link"
                        aria-label={`Instagram de ${shop.name}`}
                      >
                        <Instagram size={12} aria-hidden="true" />
                        <span>Instagram</span>
                      </a>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
