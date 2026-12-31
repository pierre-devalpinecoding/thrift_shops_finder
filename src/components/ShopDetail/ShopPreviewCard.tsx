import { X } from 'lucide-react';
import { getSubregionLabel } from '../../types/region';
import { CATEGORY_MAP, type UserShopState } from '../../types/shop';
import { formatDistance } from '../../utils/distance';
import type { ShopWithMeta } from '../../utils/filterShops';
import { formatShopAddress, formatShopName } from '../../utils/formatDisplay';
import { buildGoogleMapsUrl } from '../../utils/urls';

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
  const { shop, distanceMeters } = item;
  const displayName = formatShopName(shop.name);
  const displayAddress =
    formatShopAddress(shop.address, shop.postalCode, shop.city) ||
    getSubregionLabel(shop.department);
  const primaryCategory = shop.categories[0] ?? 'general';
  const catLabel = (CATEGORY_MAP[primaryCategory] ?? CATEGORY_MAP.general).shortLabel;
  const distanceLabel = formatDistance(distanceMeters);
  const isFav = Boolean(userState?.isFavorite);

  return (
    <article className="shop-preview-sheet" aria-label={`Aperçu de ${displayName}`}>
      <div className="shop-preview-sheet__header">
        <div className="shop-preview-sheet__line1">
          <h2 className="shop-preview-sheet__name">{displayName}</h2>
          {distanceLabel && (
            <span className="shop-preview-sheet__distance">{distanceLabel}</span>
          )}
        </div>
        <button
          type="button"
          className="shop-preview-sheet__close"
          onClick={onClose}
          aria-label="Fermer l'aperçu"
        >
          <X size={18} aria-hidden="true" />
        </button>
      </div>

      <div className="shop-preview-sheet__address">{displayAddress}</div>
      <div className="shop-preview-sheet__category">{catLabel}</div>

      <div className="shop-preview-sheet__actions">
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
          onClick={onOpenDetail}
        >
          Fiche
        </button>
      </div>
    </article>
  );
}
