import { useCallback, useEffect, useRef, useState } from 'react';
import type { RegionConfig } from '../types/region';
import type { Shop, ShopCatalogue } from '../types/shop';
import { getCatalogueUrl } from '../utils/urls';

export interface UseShopsResult {
  catalogue: ShopCatalogue | null;
  shops: Shop[];
  isLoading: boolean;
  error: string | null;
  reload: () => void;
}

export function useShops(region: RegionConfig): UseShopsResult {
  const [catalogue, setCatalogue] = useState<ShopCatalogue | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const prevRegionIdRef = useRef(region.id);

  const reload = useCallback(() => {
    setReloadToken((n) => n + 1);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    if (prevRegionIdRef.current !== region.id) {
      prevRegionIdRef.current = region.id;
      setCatalogue(null);
    }

    async function load() {
      setIsLoading(true);
      setError(null);
      try {
        const res = await fetch(getCatalogueUrl(region), { signal: controller.signal });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const data = (await res.json()) as ShopCatalogue;
        if (!data || !Array.isArray(data.shops)) {
          throw new Error('Format de catalogue invalide');
        }
        if (active) {
          setCatalogue(data);
        }
      } catch (err) {
        if (controller.signal.aborted) return;
        if (active) {
          const message =
            err instanceof Error
              ? err.message
              : 'Impossible de charger le catalogue des boutiques.';
          setError(message);
        }
      } finally {
        if (active) {
          setIsLoading(false);
        }
      }
    }

    load();
    return () => {
      active = false;
      controller.abort();
    };
  }, [region.id, region.dataFile, reloadToken]);

  return {
    catalogue,
    shops: catalogue?.shops ?? [],
    isLoading,
    error,
    reload,
  };
}
