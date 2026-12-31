import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Clock,
  ExternalLink,
  Globe,
  Heart,
  Instagram,
  MapPin,
  Navigation,
  Phone,
  Share2,
  X,
} from 'lucide-react';
import { getSubregionLabel, type RegionId } from '../../types/region';
import {
  CATEGORY_MAP,
  SHOP_TYPE_MAP,
  type UserShopState,
} from '../../types/shop';
import { formatDistance } from '../../utils/distance';
import type { ShopWithMeta } from '../../utils/filterShops';
import { formatShopAddress, formatShopName } from '../../utils/formatDisplay';
import { orderShopImages } from '../../utils/images';
import { getOpenStatusLabel } from '../../utils/openingHours';
import {
  buildAppleMapsUrl,
  buildGoogleMapsUrl,
  buildShopShareUrl,
  formatTelHref,
} from '../../utils/urls';
import { CategoryIcon } from '../CategoryIcon';
import { ModalDialog } from '../ModalDialog';
import { PhotoGalleryDialog } from './PhotoGalleryDialog';
import { ShopDetailCarousel } from './ShopDetailCarousel';

interface ShopDetailProps {
  regionId: RegionId;
  item: ShopWithMeta;
  userState?: UserShopState;
  onToggleFavorite: (shopId: string) => void;
  onToggleVisited: (shopId: string) => void;
  onNoteChange: (shopId: string, note: string) => void;
  onClose?: () => void;
}

const SOURCE_DISPLAY: Record<string, string> = {
  osm: 'OpenStreetMap (ODbL)',
  paris_open_data: 'Ville de Paris (Licence Ouverte 2.0)',
  refer: 'REFER (ODbL)',
  ademe: 'ADEME (Licence Ouverte 2.0)',
  manual_override: 'Vérification éditoriale',
};

function legacyCopyText(text: string): boolean {
  if (typeof document === 'undefined') return false;
  const previousFocus = document.activeElement as HTMLElement | null;
  const field = document.createElement('textarea');
  field.value = text;
  field.setAttribute('readonly', '');
  field.style.cssText = 'position:fixed;inset-block-start:0;opacity:0';
  document.body.append(field);
  field.select();
  try {
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    field.remove();
    previousFocus?.focus?.({ preventScroll: true });
  }
}

export function ShopDetailContent({
  regionId,
  item,
  userState,
  onToggleFavorite,
  onToggleVisited,
  onNoteChange,
  onClose,
}: ShopDetailProps) {
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [galleryIndex, setGalleryIndex] = useState(0);
  const [shareState, setShareState] = useState<'idle' | 'copied' | 'error'>('idle');
  const shareTimerRef = useRef<number | null>(null);
  const noteInputId = useId();
  const titleId = useId();

  const { shop, distanceMeters, openStatus } = item;

  useEffect(() => {
    setGalleryOpen(false);
    setGalleryIndex(0);
    setShareState('idle');
    if (shareTimerRef.current !== null) {
      window.clearTimeout(shareTimerRef.current);
      shareTimerRef.current = null;
    }
  }, [shop.id]);

  useEffect(() => {
    return () => {
      if (shareTimerRef.current !== null) {
        window.clearTimeout(shareTimerRef.current);
      }
    };
  }, []);

  const scheduleShareReset = () => {
    if (shareTimerRef.current !== null) {
      window.clearTimeout(shareTimerRef.current);
    }
    shareTimerRef.current = window.setTimeout(() => {
      setShareState('idle');
      shareTimerRef.current = null;
    }, 2500);
  };

  const displayName = formatShopName(shop.name);

  const handleShare = async () => {
    const url = buildShopShareUrl(shop.id, regionId);
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: displayName,
          text: `${displayName} — Seconde main sur TROUVÉ`,
          url,
        });
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        // Fall through to clipboard copy if share fails for any other reason
      }
    }

    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
      } else if (!legacyCopyText(url)) {
        throw new Error('Clipboard unavailable');
      }
      setShareState('copied');
      scheduleShareReset();
    } catch {
      if (legacyCopyText(url)) {
        setShareState('copied');
      } else {
        setShareState('error');
      }
      scheduleShareReset();
    }
  };
  const primaryCategory = shop.categories[0] ?? 'general';
  const shopTypeLabel = SHOP_TYPE_MAP[shop.shopType]?.label ?? shop.shopType;
  const distanceLabel = formatDistance(distanceMeters);
  const isFav = Boolean(userState?.isFavorite);
  const isVisited = Boolean(userState?.isVisited);
  const deptName = getSubregionLabel(shop.department);
  const deptDisplay = deptName !== shop.department ? `${deptName} (${shop.department})` : deptName;

  const fullAddress = formatShopAddress(shop.address, shop.postalCode, shop.city);

  const orderedImages = useMemo(() => orderShopImages(shop.images), [shop.images]);
  const hasImages = orderedImages.length > 0;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <div className="shop-detail-sheet__handle-bar">
        <span className="eyebrow-tag">{shopTypeLabel} · {deptDisplay}</span>
        {onClose && (
          <button
            type="button"
            className="icon-btn"
            style={{ width: 44, height: 44, border: 'none', background: 'transparent' }}
            onClick={onClose}
            aria-label="Fermer la fiche boutique"
          >
            <X size={20} aria-hidden="true" />
          </button>
        )}
      </div>

      <div className="shop-detail-scroll">
        <ShopDetailCarousel
          shopId={shop.id}
          shopName={displayName}
          primaryCategory={primaryCategory}
          images={orderedImages}
          instagramUrl={shop.instagramUrl}
          onOpenGallery={(index) => {
            setGalleryIndex(index);
            setGalleryOpen(true);
          }}
        />

        <h2 id={titleId} className="shop-detail__title">
          {displayName}
        </h2>

        <div className="shop-detail__row">
          <span className={`status-badge status-badge--${openStatus}`}>
            <Clock size={12} aria-hidden="true" />
            <span>{getOpenStatusLabel(openStatus)}</span>
          </span>
          {distanceLabel && (
            <span className="eyebrow-tag" style={{ color: 'var(--color-ink)' }}>
              À {distanceLabel}
            </span>
          )}
          {isVisited && userState?.visitedAt && (
            <span className="status-badge status-badge--open">
              <CheckCircle2 size={12} aria-hidden="true" />
              <span>Visité le {userState.visitedAt}</span>
            </span>
          )}
        </div>

        <div className="shop-detail__tags" aria-label="Catégories de produits">
          {shop.categories.map((catId) => {
            const meta = CATEGORY_MAP[catId] ?? CATEGORY_MAP.general;
            return (
              <span key={catId} className="category-tag">
                <span
                  className="category-tag__dot"
                  style={{ backgroundColor: meta.color }}
                  aria-hidden="true"
                />
                <CategoryIcon category={catId} size={13} />
                <span>{meta.label}</span>
              </span>
            );
          })}
        </div>

        {shop.description && <p className="shop-detail__desc">{shop.description}</p>}

        <div className="shop-detail__cta-row">
          <a
            href={buildGoogleMapsUrl(shop)}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-accent shop-detail__cta-main"
          >
            <Navigation size={17} aria-hidden="true" />
            <span>Itinéraire</span>
          </a>

          <button
            type="button"
            className={`icon-btn ${isFav ? 'icon-btn--active' : ''}`}
            onClick={() => onToggleFavorite(shop.id)}
            aria-pressed={isFav}
            aria-label={isFav ? 'Retirer des favoris' : 'Enregistrer en favori'}
          >
            <Heart size={19} fill={isFav ? 'currentColor' : 'none'} aria-hidden="true" />
          </button>

          <button
            type="button"
            className={`icon-btn ${isVisited ? 'icon-btn--active' : ''}`}
            onClick={() => onToggleVisited(shop.id)}
            aria-pressed={isVisited}
            aria-label={isVisited ? 'Marquer comme non visité' : 'Marquer comme visité'}
          >
            <CheckCircle2 size={19} aria-hidden="true" />
          </button>
        </div>

        <div className="shop-detail__cta-row" style={{ marginBottom: 16 }}>
          <a
            href={buildAppleMapsUrl(shop)}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-secondary"
          >
            <ExternalLink size={14} aria-hidden="true" />
            <span>Plans Apple</span>
          </a>

          {shop.website && (
            <a
              href={shop.website}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-secondary"
            >
              <Globe size={14} aria-hidden="true" />
              <span>Site web</span>
            </a>
          )}

          {shop.instagramUrl && (
            <a
              href={shop.instagramUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-secondary"
            >
              <Instagram size={14} aria-hidden="true" />
              <span>Instagram</span>
            </a>
          )}

          <button
            type="button"
            className={`btn-secondary ${shareState === 'copied' ? 'btn-secondary--copied' : ''}`}
            onClick={handleShare}
          >
            {shareState === 'copied' ? (
              <Check size={14} aria-hidden="true" />
            ) : (
              <Share2 size={14} aria-hidden="true" />
            )}
            <span>
              {shareState === 'copied'
                ? 'Lien copié'
                : shareState === 'error'
                  ? 'Copie impossible'
                  : 'Partager'}
            </span>
          </button>
          <span className="visually-hidden" role="status">
            {shareState === 'copied'
              ? 'Lien de la boutique copié'
              : shareState === 'error'
                ? 'Impossible de copier le lien'
                : ''}
          </span>
        </div>

        <div className="shop-detail__meta-card">
          <div className="shop-detail__meta-item">
            <MapPin size={16} className="shop-detail__meta-icon" aria-hidden="true" />
            <div>
              <div className="shop-detail__meta-label">Adresse</div>
              <div>{fullAddress || 'Non renseigné'}</div>
              <div style={{ fontSize: 12, color: 'var(--color-muted)' }}>
                {deptDisplay}
              </div>
            </div>
          </div>

          <div className="shop-detail__meta-item">
            <Clock size={16} className="shop-detail__meta-icon" aria-hidden="true" />
            <div>
              <div className="shop-detail__meta-label">Horaires d&apos;ouverture</div>
              <div>{shop.openingHours ?? 'Non renseigné'}</div>
            </div>
          </div>

          <div className="shop-detail__meta-item">
            <Phone size={16} className="shop-detail__meta-icon" aria-hidden="true" />
            <div>
              <div className="shop-detail__meta-label">Téléphone</div>
              {shop.phone ? (
                <a href={formatTelHref(shop.phone)} style={{ textDecoration: 'underline' }}>
                  {shop.phone}
                </a>
              ) : (
                <span>Non renseigné</span>
              )}
            </div>
          </div>
        </div>

        <div className="shop-detail__note-box">
          <label htmlFor={noteInputId} className="shop-detail__meta-label">
            Note personnelle (enregistrée sur cet appareil)
          </label>
          <textarea
            id={noteInputId}
            className="shop-detail__textarea"
            value={userState?.note ?? ''}
            onChange={(e) => onNoteChange(shop.id, e.target.value)}
            placeholder="Ex. : beaux manteaux au sous-sol, arrivage le jeudi…"
          />
        </div>

        <footer className="shop-detail__provenance">
          <div>
            <strong>Sources :</strong>{' '}
            {shop.dataSources
              .map((src) => {
                const base = SOURCE_DISPLAY[src.source] ?? src.source;
                return src.paternite ? `${base} — ${src.paternite}` : base;
              })
              .join(' · ')}
          </div>
          <div>
            Dernière mise à jour : {shop.lastUpdated}
            {shop.lastVerified ? ` · Vérifié : ${shop.lastVerified}` : ''}
          </div>
        </footer>
      </div>

      {hasImages && (
        <PhotoGalleryDialog
          open={galleryOpen}
          onClose={() => setGalleryOpen(false)}
          shopName={displayName}
          images={orderedImages}
          initialIndex={galleryIndex}
        />
      )}
    </div>
  );
}

interface ShopDetailSheetProps extends ShopDetailProps {
  open: boolean;
  onClose: () => void;
}

export function ShopDetailSheet({
  open,
  onClose,
  ...rest
}: ShopDetailSheetProps) {
  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      variant="sheet"
      ariaLabel={`Détails de ${formatShopName(rest.item.shop.name)}`}
    >
      <div style={{ display: 'flex', flexDirection: 'column', maxHeight: '86dvh' }}>
        <ShopDetailContent {...rest} onClose={onClose} />
      </div>
    </ModalDialog>
  );
}
