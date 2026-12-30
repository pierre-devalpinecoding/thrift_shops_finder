import { useCallback, useEffect, useState } from 'react';

export type GeolocationStatus =
  | 'idle'
  | 'prompt'
  | 'requesting'
  | 'granted'
  | 'denied'
  | 'unavailable'
  | 'error';

export interface GeoPosition {
  lat: number;
  lng: number;
  accuracy: number;
}

export interface UseGeolocationResult {
  status: GeolocationStatus;
  position: GeoPosition | null;
  error: string | null;
  requestLocation: () => void;
}

export function useGeolocation(): UseGeolocationResult {
  const hasGeolocation = typeof navigator !== 'undefined' && 'geolocation' in navigator;

  const [status, setStatus] = useState<GeolocationStatus>(() =>
    hasGeolocation ? 'idle' : 'unavailable'
  );
  const [position, setPosition] = useState<GeoPosition | null>(null);
  const [error, setError] = useState<string | null>(null);

  const fetchPosition = useCallback(() => {
    if (!hasGeolocation) {
      setStatus('unavailable');
      setError('La géolocalisation n’est pas disponible sur cet appareil.');
      return;
    }

    setStatus('requesting');
    setError(null);

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setPosition({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
        });
        setStatus('granted');
        setError(null);
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          setStatus('denied');
          setError('Localisation refusée. Vous pouvez l’autoriser dans les réglages de votre navigateur.');
        } else if (err.code === err.POSITION_UNAVAILABLE) {
          setStatus('unavailable');
          setError('Position GPS momentanément indisponible.');
        } else {
          setStatus('error');
          setError('Délai dépassé lors de la recherche de votre position.');
        }
      },
      {
        enableHighAccuracy: true,
        timeout: 12000,
        maximumAge: 60000,
      }
    );
  }, [hasGeolocation]);

  useEffect(() => {
    if (!hasGeolocation) return;
    let cancelled = false;

    if (navigator.permissions?.query) {
      navigator.permissions
        .query({ name: 'geolocation' })
        .then((permStatus) => {
          if (cancelled) return;
          if (permStatus.state === 'granted') {
            fetchPosition();
          } else if (permStatus.state === 'denied') {
            setStatus('denied');
          } else {
            setStatus('prompt');
          }
          permStatus.onchange = () => {
            if (cancelled) return;
            if (permStatus.state === 'granted') {
              fetchPosition();
            } else if (permStatus.state === 'denied') {
              setStatus('denied');
            }
          };
        })
        .catch(() => {
          if (!cancelled) setStatus('prompt');
        });
    } else {
      setStatus('prompt');
    }

    return () => {
      cancelled = true;
    };
  }, [hasGeolocation, fetchPosition]);

  return {
    status,
    position,
    error,
    requestLocation: fetchPosition,
  };
}
