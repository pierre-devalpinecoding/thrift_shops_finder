import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, ExternalLink, Instagram } from 'lucide-react';
import { CATEGORY_MAP, type ProductCategory, type ShopImage } from '../../types/shop';
import { extractInstagramHandle, orderShopImages } from '../../utils/images';
import { resolveAssetUrl } from '../../utils/urls';
import { CategoryIcon } from '../CategoryIcon';
import { formatImageProvenance, ShopMedia } from './ShopImage';

interface ShopDetailCarouselProps {
  shopId: string;
  shopName: string;
  primaryCategory: ProductCategory;
  images: readonly ShopImage[];
  instagramUrl: string | null;
  onOpenGallery: (orderedImageIndex: number) => void;
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function ShopDetailCarousel({
  shopId,
  shopName,
  primaryCategory,
  images,
  instagramUrl,
  onOpenGallery,
}: ShopDetailCarouselProps) {
  const orderedImages = useMemo(() => orderShopImages(images), [images]);
  const [failedUrls, setFailedUrls] = useState<Set<string>>(() => new Set());
  const [loadedUrls, setLoadedUrls] = useState<Set<string>>(() => new Set());
  const [activeIndex, setActiveIndex] = useState(0);
  const [announcement, setAnnouncement] = useState('');

  const trackRef = useRef<HTMLDivElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const settleTimerRef = useRef<number | null>(null);
  const pendingTargetRef = useRef<number | null>(null);
  const hasInteractedRef = useRef(false);
  const lastAnnouncedRef = useRef<number>(0);

  const validImages = useMemo(
    () => orderedImages.filter((img) => !failedUrls.has(img.url)),
    [orderedImages, failedUrls]
  );

  const instagramHandle = useMemo(
    () => extractInstagramHandle(instagramUrl),
    [instagramUrl]
  );

  const hasInstagramSlide = validImages.length > 0 && Boolean(instagramUrl);
  const totalSlides = validImages.length + (hasInstagramSlide ? 1 : 0);
  const catMeta = CATEGORY_MAP[primaryCategory] ?? CATEGORY_MAP.general;

  // Reset carousel state whenever the viewed shop changes
  useEffect(() => {
    setFailedUrls(new Set());
    setLoadedUrls(new Set());
    setActiveIndex(0);
    setAnnouncement('');
    pendingTargetRef.current = null;
    hasInteractedRef.current = false;
    lastAnnouncedRef.current = 0;
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (settleTimerRef.current !== null) {
      window.clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }
    if (trackRef.current) {
      trackRef.current.scrollLeft = 0;
    }
  }, [shopId]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
      }
      if (settleTimerRef.current !== null) {
        window.clearTimeout(settleTimerRef.current);
      }
    };
  }, []);

  // Clamp activeIndex if runtime image errors reduce slide count
  useEffect(() => {
    if (totalSlides > 0 && activeIndex >= totalSlides) {
      setActiveIndex(totalSlides - 1);
    }
  }, [totalSlides, activeIndex]);

  const computeNearestIndex = useCallback((): number => {
    const track = trackRef.current;
    if (!track || totalSlides <= 1) return 0;
    const slideWidth = track.clientWidth;
    if (slideWidth <= 0) return 0;
    const raw = Math.round(track.scrollLeft / slideWidth);
    return Math.max(0, Math.min(totalSlides - 1, raw));
  }, [totalSlides]);

  const handleSettle = useCallback(() => {
    pendingTargetRef.current = null;
    const settled = computeNearestIndex();
    setActiveIndex(settled);
    if (hasInteractedRef.current && settled !== lastAnnouncedRef.current) {
      lastAnnouncedRef.current = settled;
      if (settled < validImages.length) {
        setAnnouncement(`Photo ${settled + 1} sur ${totalSlides}`);
      } else {
        setAnnouncement(`Instagram, diapositive ${settled + 1} sur ${totalSlides}`);
      }
    }
  }, [computeNearestIndex, totalSlides, validImages.length]);

  useEffect(() => {
    const track = trackRef.current;
    if (!track || totalSlides <= 1) return;

    const supportsScrollEnd = 'onscrollend' in track;
    if (!supportsScrollEnd) return;

    const onScrollEnd = () => {
      if (settleTimerRef.current !== null) {
        window.clearTimeout(settleTimerRef.current);
        settleTimerRef.current = null;
      }
      handleSettle();
    };

    track.addEventListener('scrollend', onScrollEnd);
    return () => track.removeEventListener('scrollend', onScrollEnd);
  }, [handleSettle, totalSlides]);

  const handleScroll = () => {
    const track = trackRef.current;
    if (!track || totalSlides <= 1) return;

    hasInteractedRef.current = true;

    if (rafRef.current === null) {
      rafRef.current = window.requestAnimationFrame(() => {
        rafRef.current = null;
        const currentTrack = trackRef.current;
        if (!currentTrack) return;
        const width = currentTrack.clientWidth;
        if (width <= 0) return;

        if (pendingTargetRef.current !== null) {
          const targetLeft = pendingTargetRef.current * width;
          if (Math.abs(currentTrack.scrollLeft - targetLeft) <= 2) {
            pendingTargetRef.current = null;
          } else {
            return;
          }
        }

        const nearest = computeNearestIndex();
        setActiveIndex((prev) => (prev === nearest ? prev : nearest));
      });
    }

    if (!('onscrollend' in track)) {
      if (settleTimerRef.current !== null) {
        window.clearTimeout(settleTimerRef.current);
      }
      settleTimerRef.current = window.setTimeout(() => {
        settleTimerRef.current = null;
        handleSettle();
      }, 130);
    }
  };

  const scrollToSlide = (targetIndex: number) => {
    const track = trackRef.current;
    if (!track || totalSlides <= 1) return;
    const clamped = Math.max(0, Math.min(totalSlides - 1, targetIndex));
    hasInteractedRef.current = true;
    pendingTargetRef.current = clamped;
    setActiveIndex(clamped);

    const width = track.clientWidth;
    if (width > 0) {
      track.scrollTo({
        left: clamped * width,
        behavior: prefersReducedMotion() ? 'auto' : 'smooth',
      });
    }
  };

  const markImageLoaded = (url: string) => {
    setLoadedUrls((prev) => {
      if (prev.has(url)) return prev;
      const next = new Set(prev);
      next.add(url);
      return next;
    });
  };

  const markImageFailed = (url: string) => {
    setFailedUrls((prev) => {
      if (prev.has(url)) return prev;
      const next = new Set(prev);
      next.add(url);
      return next;
    });
  };

  // Fallback when no valid photos exist: category editorial placeholder + optional Instagram CTA
  if (validImages.length === 0) {
    return (
      <div
        className={`shop-detail__hero shop-detail__hero--carousel ${
          instagramUrl ? 'shop-detail__hero--has-ig' : ''
        }`}
      >
        <ShopMedia
          image={null}
          primaryCategory={primaryCategory}
          shopName={shopName}
        />
        {instagramUrl && (
          <a
            href={instagramUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="shop-carousel__placeholder-ig"
          >
            <Instagram size={15} aria-hidden="true" />
            <span>
              {instagramHandle
                ? `Voir sur Instagram (${instagramHandle})`
                : 'Voir sur Instagram'}
            </span>
          </a>
        )}
      </div>
    );
  }

  return (
    <section
      className="shop-detail__hero shop-detail__hero--carousel shop-carousel"
      aria-roledescription="carousel"
      aria-label={`Photos de ${shopName}`}
    >
      {totalSlides > 1 && (
        <div className="shop-carousel__controls">
          <button
            type="button"
            className="shop-carousel__nav-btn"
            onClick={() => scrollToSlide((activeIndex - 1 + totalSlides) % totalSlides)}
            aria-label="Photo précédente"
          >
            <ChevronLeft size={20} aria-hidden="true" />
          </button>

          <button
            type="button"
            className="shop-carousel__nav-btn"
            onClick={() => scrollToSlide((activeIndex + 1) % totalSlides)}
            aria-label="Photo suivante"
          >
            <ChevronRight size={20} aria-hidden="true" />
          </button>
        </div>
      )}

      {totalSlides > 1 && (
        <div className="shop-carousel__counter" aria-hidden="true">
          {activeIndex + 1} / {totalSlides}
        </div>
      )}

      <div
        ref={trackRef}
        className="shop-carousel__track"
        tabIndex={0}
        role="group"
        aria-label="Diapositives"
        onScroll={handleScroll}
      >
        {validImages.map((img, idx) => {
          const isLoaded = loadedUrls.has(img.url);
          const provenance = formatImageProvenance(img);
          const orderedIndex = orderedImages.indexOf(img);

          return (
            <div
              key={`${img.url}-${idx}`}
              className="shop-carousel__slide"
              role="group"
              aria-roledescription="slide"
              aria-label={`Photo ${idx + 1} sur ${totalSlides}`}
            >
              <button
                type="button"
                className="shop-carousel__slide-btn"
                onClick={() => onOpenGallery(orderedIndex >= 0 ? orderedIndex : idx)}
                aria-label={`Agrandir ${shopName} — ${provenance}`}
              >
                <div
                  className="shop-media"
                  style={{
                    backgroundColor: `${catMeta.color}1C`,
                    color: catMeta.color,
                  }}
                >
                  <div className="shop-media__placeholder" aria-hidden={isLoaded}>
                    <div className="shop-media__pattern" aria-hidden="true" />
                    <div
                      className="shop-media__placeholder-icon"
                      style={{ color: catMeta.color }}
                    >
                      <CategoryIcon category={primaryCategory} size={20} />
                    </div>
                  </div>

                  <img
                    src={resolveAssetUrl(img.url)}
                    alt={`${shopName} — ${provenance}`}
                    className={`shop-media__img ${isLoaded ? 'shop-media__img--loaded' : ''}`}
                    loading={idx === 0 ? 'eager' : 'lazy'}
                    decoding="async"
                    referrerPolicy="no-referrer"
                    onLoad={() => markImageLoaded(img.url)}
                    onError={() => markImageFailed(img.url)}
                  />

                  <span className="shop-media__provenance">{provenance}</span>
                </div>
              </button>
            </div>
          );
        })}

        {hasInstagramSlide && instagramUrl && (
          <div
            className="shop-carousel__slide shop-carousel__slide--instagram"
            role="group"
            aria-roledescription="slide"
            aria-label={`Instagram (${totalSlides} sur ${totalSlides})`}
          >
            <div className="shop-carousel__ig-card">
              <div className="shop-carousel__ig-badge" aria-hidden="true">
                <Instagram size={22} />
              </div>
              <div className="shop-carousel__ig-meta">
                <span className="eyebrow-tag">Fil Instagram</span>
                <div className="shop-carousel__ig-handle">
                  {instagramHandle ?? shopName}
                </div>
                <p className="shop-carousel__ig-sub">
                  Derniers arrivages, sélections du jour et vitrine en images
                </p>
              </div>
              <a
                href={instagramUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-accent shop-carousel__ig-cta"
              >
                <Instagram size={16} aria-hidden="true" />
                <span>Voir les photos sur Instagram</span>
                <ExternalLink size={14} aria-hidden="true" />
              </a>
            </div>
          </div>
        )}
      </div>

      {totalSlides > 1 && (
        <nav className="shop-carousel__dots" aria-label="Choisir une diapositive">
          {Array.from({ length: totalSlides }).map((_, idx) => {
            const isActive = idx === activeIndex;
            const label =
              idx < validImages.length
                ? `Photo ${idx + 1} sur ${totalSlides}`
                : `Voir sur Instagram (${idx + 1} sur ${totalSlides})`;

            return (
              <button
                key={idx}
                type="button"
                className={`shop-carousel__dot ${isActive ? 'shop-carousel__dot--active' : ''}`}
                aria-current={isActive ? 'true' : undefined}
                aria-label={label}
                onClick={() => scrollToSlide(idx)}
              >
                <span className="shop-carousel__dot-pip" aria-hidden="true" />
              </button>
            );
          })}
        </nav>
      )}

      <p className="visually-hidden" role="status" aria-live="polite">
        {announcement}
      </p>
    </section>
  );
}
