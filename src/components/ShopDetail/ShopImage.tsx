import { Camera } from 'lucide-react';
import { useEffect, useState } from 'react';
import { CATEGORY_MAP, type ImageType, type ProductCategory, type ShopImage as ShopImageType } from '../../types/shop';
import { resolveAssetUrl } from '../../utils/urls';
import { CategoryIcon } from '../CategoryIcon';

const IMAGE_TYPE_LABELS: Record<ImageType, string> = {
  exterior: 'Façade',
  interior: 'Intérieur',
  products: 'Rayons',
  logo: 'Logo',
  other: 'Photo',
};

const SOURCE_LABELS: Record<string, string> = {
  official_website: 'Site officiel',
  instagram: 'Instagram',
  local: 'Archive locale',
  curated_local: 'Archive locale',
  wikimedia_commons: 'Wikimedia Commons',
  other_verified: 'Source vérifiée',
};

export function formatImageProvenance(image: ShopImageType): string {
  const typeLabel = IMAGE_TYPE_LABELS[image.imageType] ?? 'Photo';
  const sourceLabel = SOURCE_LABELS[image.source] ?? image.source;
  if (image.publishedAt) {
    return `${typeLabel} · ${sourceLabel} (${image.publishedAt.slice(0, 10)})`;
  }
  return `${typeLabel} · ${sourceLabel}`;
}

interface ShopImageProps {
  image?: ShopImageType | null;
  primaryCategory: ProductCategory;
  shopName: string;
  showProvenance?: boolean;
  compact?: boolean;
}

export function ShopMedia({
  image,
  primaryCategory,
  shopName,
  showProvenance = false,
  compact = false,
}: ShopImageProps) {
  const [hasError, setHasError] = useState(false);
  const [isLoaded, setIsLoaded] = useState(false);

  useEffect(() => {
    setHasError(false);
    setIsLoaded(false);
  }, [image?.url]);

  const catMeta = CATEGORY_MAP[primaryCategory] ?? CATEGORY_MAP.general;
  const shouldRenderRemote = Boolean(image?.url && !hasError);

  return (
    <div
      className="shop-media"
      style={{
        backgroundColor: `${catMeta.color}1C`,
        color: catMeta.color,
      }}
    >
      <div className="shop-media__placeholder" aria-hidden={shouldRenderRemote && isLoaded}>
        <div className="shop-media__pattern" aria-hidden="true" />
        <div className="shop-media__placeholder-icon" style={{ color: catMeta.color }}>
          <CategoryIcon category={primaryCategory} size={compact ? 16 : 20} />
        </div>
        {!compact && (
          <span className="shop-media__placeholder-label">{catMeta.shortLabel}</span>
        )}
      </div>

      {shouldRenderRemote && image && (
        <img
          src={resolveAssetUrl(image.url)}
          alt={`${shopName} — ${IMAGE_TYPE_LABELS[image.imageType] ?? 'Photo'}`}
          className={`shop-media__img ${isLoaded ? 'shop-media__img--loaded' : ''}`}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onLoad={() => setIsLoaded(true)}
          onError={() => {
            setHasError(true);
            setIsLoaded(false);
          }}
        />
      )}

      {shouldRenderRemote && isLoaded && !showProvenance && (
        <span className="shop-media__photo-badge" aria-hidden="true" title="Photo disponible">
          <Camera size={11} />
        </span>
      )}

      {shouldRenderRemote && isLoaded && showProvenance && image && (
        <span className="shop-media__provenance">{formatImageProvenance(image)}</span>
      )}
    </div>
  );
}
