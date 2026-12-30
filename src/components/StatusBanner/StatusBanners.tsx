import { Compass, MapPin, MapPinOff, WifiOff, X } from 'lucide-react';
import type { GeolocationStatus } from '../../hooks/useGeolocation';

interface StatusBannersProps {
  isOnline: boolean;
  gpsStatus: GeolocationStatus;
  gpsBannerDismissed: boolean;
  onDismissGpsBanner: () => void;
  onOpenSettings: () => void;
  regionName: string;
  autoDetectedNotice: string | null;
  onDismissAutoNotice: () => void;
  outOfSupportedAreas: boolean;
  onDismissOutOfAreaNotice: () => void;
}

export function StatusBanners({
  isOnline,
  gpsStatus,
  gpsBannerDismissed,
  onDismissGpsBanner,
  onOpenSettings,
  regionName,
  autoDetectedNotice,
  onDismissAutoNotice,
  outOfSupportedAreas,
  onDismissOutOfAreaNotice,
}: StatusBannersProps) {
  const showGpsBanner =
    !gpsBannerDismissed && (gpsStatus === 'denied' || gpsStatus === 'unavailable');

  if (isOnline && !showGpsBanner && !autoDetectedNotice && !outOfSupportedAreas) {
    return null;
  }

  return (
    <div className="status-banners" aria-live="polite">
      {!isOnline && (
        <div className="status-banner status-banner--offline" role="status">
          <div className="status-banner__content">
            <WifiOff size={16} aria-hidden="true" />
            <span>
              Hors ligne — le catalogue local reste consultable, mais les tuiles de carte et images distantes peuvent être indisponibles.
            </span>
          </div>
        </div>
      )}

      {autoDetectedNotice && (
        <div className="status-banner status-banner--region" role="status">
          <div className="status-banner__content">
            <MapPin size={16} aria-hidden="true" />
            <span>{autoDetectedNotice}</span>
          </div>
          <div className="status-banner__actions">
            <button type="button" className="status-banner__btn" onClick={onOpenSettings}>
              Changer
            </button>
            <button
              type="button"
              className="status-banner__close"
              onClick={onDismissAutoNotice}
              aria-label="Masquer la notification de zone détectée"
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {outOfSupportedAreas && !autoDetectedNotice && (
        <div className="status-banner status-banner--offline" role="status">
          <div className="status-banner__content">
            <Compass size={16} aria-hidden="true" />
            <span>
              Position hors des zones couvertes (Paris, Genève, Lausanne) — choisissez une zone manuellement en haut.
            </span>
          </div>
          <div className="status-banner__actions">
            <button
              type="button"
              className="status-banner__close"
              onClick={onDismissOutOfAreaNotice}
              aria-label="Masquer le conseil de sélection de zone"
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {showGpsBanner && (
        <div className="status-banner status-banner--gps" role="status">
          <div className="status-banner__content">
            <MapPinOff size={16} aria-hidden="true" />
            <span>
              {gpsStatus === 'denied'
                ? `Localisation désactivée : carte centrée sur ${regionName}. Activez-la dans vos réglages pour trier par distance.`
                : `Position GPS indisponible : carte centrée sur ${regionName}.`}
            </span>
          </div>
          <div className="status-banner__actions">
            <button type="button" className="status-banner__btn" onClick={onOpenSettings}>
              Réglages
            </button>
            <button
              type="button"
              className="status-banner__close"
              onClick={onDismissGpsBanner}
              aria-label="Masquer l'alerte de localisation"
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
