import { useCallback, useEffect, useState } from 'react';
import type { Shop, ShopCatalogue } from '../types/shop';
import { getCatalogueUrl } from '../utils/urls';

export interface UseShopsResult {
  catalogue: ShopCatalogue | null;
  shops: Shop[];
  isLoading: boolean;
  error: string | null;
  reload: () => void;
}

export function useShops(): UseShopsResult {
  const [catalogue, setCatalogue] = useState<ShopCatalogue | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  const reload = useCallback(() => {
    setReloadToken((n) => n + 1);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    async function load() {
      setIsLoading(true);
      setError(null);
      try {
        const res = await fetch(getCatalogueUrl(), { signal: controller.signal });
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
  }, [reloadToken]);

  return {
    catalogue,
    shops: catalogue?.shops ?? [],
    isLoading,
    error,
    reload,
  };
}
