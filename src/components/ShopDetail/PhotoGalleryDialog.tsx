import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import type { ShopImage } from '../../types/shop';
import { formatShopName } from '../../utils/formatDisplay';
import { resolveAssetUrl } from '../../utils/urls';
import { ModalDialog } from '../ModalDialog';
import { formatImageProvenance } from './ShopImage';

interface PhotoGalleryDialogProps {
  open: boolean;
  onClose: () => void;
  shopName: string;
  images: ShopImage[];
  initialIndex?: number;
}

export function PhotoGalleryDialog({
  open,
  onClose,
  shopName,
  images,
  initialIndex = 0,
}: PhotoGalleryDialogProps) {
  const [index, setIndex] = useState(initialIndex);

  useEffect(() => {
    if (open) {
      setIndex(Math.min(initialIndex, Math.max(0, images.length - 1)));
    }
  }, [open, initialIndex, images.length]);

  if (images.length === 0) {
    return null;
  }

  const displayShopName = formatShopName(shopName);
  const current = images[index] ?? images[0];
  const hasMultiple = images.length > 1;

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      variant="fullscreen"
      ariaLabel={`Galerie photo de ${displayShopName}`}
    >
      <div className="gallery-dialog__layout">
        <header className="gallery-dialog__header">
          <div>
            <div className="eyebrow-tag" style={{ color: '#A8A297' }}>
              Galerie ({index + 1} / {images.length})
            </div>
            <div style={{ fontFamily: 'var(--font-display)', fontSize: 20, fontWeight: 600 }}>
              {displayShopName}
            </div>
          </div>

          <button
            type="button"
            className="icon-btn"
            style={{ background: '#383630', color: '#EDE8DD', borderColor: '#49453F' }}
            onClick={onClose}
            aria-label="Fermer la galerie"
          >
            <X size={20} aria-hidden="true" />
          </button>
        </header>

        <div className="gallery-dialog__stage">
          {hasMultiple && (
            <button
              type="button"
              className="icon-btn"
              style={{
                position: 'absolute',
                left: 12,
                background: 'rgba(36, 35, 31, 0.78)',
                color: '#EDE8DD',
                borderColor: 'rgba(237, 232, 221, 0.22)',
              }}
              onClick={() => setIndex((i) => (i - 1 + images.length) % images.length)}
              aria-label="Photo précédente"
            >
              <ChevronLeft size={22} aria-hidden="true" />
            </button>
          )}

          <img
            src={resolveAssetUrl(current.url)}
            alt={`${displayShopName} — ${formatImageProvenance(current)}`}
            className="gallery-dialog__img"
          />

          {hasMultiple && (
            <button
              type="button"
              className="icon-btn"
              style={{
                position: 'absolute',
                right: 12,
                background: 'rgba(36, 35, 31, 0.78)',
                color: '#EDE8DD',
                borderColor: 'rgba(237, 232, 221, 0.22)',
              }}
              onClick={() => setIndex((i) => (i + 1) % images.length)}
              aria-label="Photo suivante"
            >
              <ChevronRight size={22} aria-hidden="true" />
            </button>
          )}
        </div>

        <footer className="gallery-dialog__footer">
          <strong>{formatImageProvenance(current)}</strong>
          {current.attribution && <span>Crédit : {current.attribution}</span>}
          <span style={{ opacity: 0.78 }}>
            Photographie documentaire : ne garantit pas la disponibilité actuelle des articles en boutique.
          </span>
        </footer>
      </div>
    </ModalDialog>
  );
}
