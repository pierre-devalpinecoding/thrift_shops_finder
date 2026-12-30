import { Globe, Heart, Instagram, Navigation, X } from 'lucide-react';
import { CATEGORY_MAP, SHOP_TYPE_MAP, type UserShopState } from '../../types/shop';
import { formatDistance } from '../../utils/distance';
import type { ShopWithMeta } from '../../utils/filterShops';
import { getDefaultShopImage } from '../../utils/images';
import { getOpenStatusLabel } from '../../utils/openingHours';
import { buildGoogleMapsUrl } from '../../utils/urls';
import { CategoryIcon } from '../CategoryIcon';
import { ShopMedia } from './ShopImage';

interface ShopPreviewCardProps {
  item: ShopWithMeta;
  userState?: UserShopState;
  onToggleFavorite: (shopId: string) => void;
  onOpenDetail: () => void;
  onClose: () => void;
}

export function ShopPreviewCard({
  item,
  userState,
  onToggleFavorite,
  onOpenDetail,
  onClose,
}: ShopPreviewCardProps) {
  const { shop, distanceMeters, openStatus } = item;
  const primaryCategory = shop.categories[0] ?? 'general';
  const catMeta = CATEGORY_MAP[primaryCategory] ?? CATEGORY_MAP.general;
  const shopTypeLabel = SHOP_TYPE_MAP[shop.shopType]?.label ?? shop.shopType;
  const distanceLabel = formatDistance(distanceMeters);
  const isFav = Boolean(userState?.isFavorite);

  return (
    <article className="shop-preview-card" aria-label={`Aperçu de ${shop.name}`}>
      <div className="shop-preview-card__top">
        <div className="shop-preview-card__thumb">
          <ShopMedia
            image={getDefaultShopImage(shop.images)}
            primaryCategory={primaryCategory}
            shopName={shop.name}
            compact
          />
        </div>

        <div className="shop-preview-card__body">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
            <span className="eyebrow-tag">{shopTypeLabel}</span>
            <button
              type="button"
              className="shop-preview-card__close"
              onClick={onClose}
              aria-label="Fermer l'aperçu"
            >
              <X size={18} aria-hidden="true" />
            </button>
          </div>

          <h2 className="shop-preview-card__title">{shop.name}</h2>

          <div className="shop-preview-card__meta">
            <span className={`status-badge status-badge--${openStatus}`}>
              {getOpenStatusLabel(openStatus)}
            </span>
            {distanceLabel && <span>· {distanceLabel}</span>}
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <span
                className="category-tag__dot"
                style={{ backgroundColor: catMeta.color }}
                aria-hidden="true"
              />
              <CategoryIcon category={primaryCategory} size={12} />
              <span>{catMeta.shortLabel}</span>
            </span>
          </div>
        </div>
      </div>

      <div className="shop-preview-card__actions">
        <button
          type="button"
          className="btn-primary"
          style={{ flex: 1, minHeight: 44, minWidth: 112 }}
          onClick={onOpenDetail}
        >
          Voir la fiche
        </button>

        <a
          href={buildGoogleMapsUrl(shop)}
          target="_blank"
          rel="noopener noreferrer"
          className="btn-secondary"
          style={{ minHeight: 44 }}
          aria-label={`Itinéraire vers ${shop.name}`}
        >
          <Navigation size={15} aria-hidden="true" />
          <span>Itinéraire</span>
        </a>

        {shop.website && (
          <a
            href={shop.website}
            target="_blank"
            rel="noopener noreferrer"
            className="icon-btn"
            style={{ width: 44, height: 44 }}
            aria-label={`Site web de ${shop.name}`}
          >
            <Globe size={18} aria-hidden="true" />
          </a>
        )}

        {shop.instagramUrl && (
          <a
            href={shop.instagramUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="icon-btn"
            style={{ width: 44, height: 44 }}
            aria-label={`Instagram de ${shop.name}`}
          >
            <Instagram size={18} aria-hidden="true" />
          </a>
        )}

        <button
          type="button"
          className={`icon-btn ${isFav ? 'icon-btn--active' : ''}`}
          style={{ width: 44, height: 44 }}
          onClick={() => onToggleFavorite(shop.id)}
          aria-pressed={isFav}
          aria-label={isFav ? 'Retirer des favoris' : 'Ajouter aux favoris'}
        >
          <Heart size={18} fill={isFav ? 'currentColor' : 'none'} aria-hidden="true" />
        </button>
      </div>
    </article>
  );
}
