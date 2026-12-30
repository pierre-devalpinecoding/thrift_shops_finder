import { useCallback, useMemo, useState } from 'react';
import type { LocalUserStore, UserShopState } from '../types/shop';

const STORAGE_KEY = 'thrift_finder_user_data_v1';

const EMPTY_STORE: LocalUserStore = {
  version: 1,
  shops: {},
};

function isValidUserShopState(val: unknown): val is UserShopState {
  if (!val || typeof val !== 'object') return false;
  const record = val as Record<string, unknown>;
  if (typeof record.isFavorite !== 'boolean') return false;
  if (typeof record.isVisited !== 'boolean') return false;
  if (typeof record.updatedAt !== 'string') return false;
  if (record.visitedAt !== undefined && typeof record.visitedAt !== 'string') return false;
  if (record.note !== undefined && typeof record.note !== 'string') return false;
  return true;
}

export function validateLocalUserStore(raw: unknown): LocalUserStore | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (obj.version !== 1) return null;
  if (!obj.shops || typeof obj.shops !== 'object' || Array.isArray(obj.shops)) return null;

  const validatedShops: Record<string, UserShopState> = {};
  for (const [shopId, state] of Object.entries(obj.shops as Record<string, unknown>)) {
    if (!shopId || !isValidUserShopState(state)) {
      return null;
    }
    validatedShops[shopId] = {
      isFavorite: state.isFavorite,
      isVisited: state.isVisited,
      ...(state.visitedAt ? { visitedAt: state.visitedAt } : {}),
      ...(state.note ? { note: state.note } : {}),
      updatedAt: state.updatedAt,
    };
  }

  return {
    version: 1,
    shops: validatedShops,
  };
}

function loadStore(): LocalUserStore {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return EMPTY_STORE;
    const parsed = JSON.parse(raw) as unknown;
    return validateLocalUserStore(parsed) ?? EMPTY_STORE;
  } catch {
    return EMPTY_STORE;
  }
}

function saveStore(store: LocalUserStore): boolean {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
    return true;
  } catch {
    return false;
  }
}

export type ImportMode = 'merge' | 'replace';

export function useUserShopState() {
  const [store, setStore] = useState<LocalUserStore>(() => loadStore());
  const [storageWarning, setStorageWarning] = useState<string | null>(null);

  const persist = useCallback((next: LocalUserStore) => {
    setStore(next);
    const ok = saveStore(next);
    if (!ok) {
      setStorageWarning('Stockage local indisponible (navigation privée ou quota plein).');
    } else {
      setStorageWarning(null);
    }
  }, []);

  const updateShopEntry = useCallback(
    (shopId: string, updater: (prev: UserShopState) => UserShopState) => {
      setStore((prevStore) => {
        const current: UserShopState = prevStore.shops[shopId] ?? {
          isFavorite: false,
          isVisited: false,
          updatedAt: new Date().toISOString(),
        };
        const updated = updater(current);
        const nextShops = { ...prevStore.shops };
        const hasNote = Boolean(updated.note && updated.note.trim().length > 0);

        if (!updated.isFavorite && !updated.isVisited && !hasNote) {
          delete nextShops[shopId];
        } else {
          nextShops[shopId] = updated;
        }

        const nextStore: LocalUserStore = { version: 1, shops: nextShops };
        saveStore(nextStore);
        return nextStore;
      });
    },
    []
  );

  const toggleFavorite = useCallback(
    (shopId: string) => {
      updateShopEntry(shopId, (prev) => ({
        ...prev,
        isFavorite: !prev.isFavorite,
        updatedAt: new Date().toISOString(),
      }));
    },
    [updateShopEntry]
  );

  const toggleVisited = useCallback(
    (shopId: string) => {
      updateShopEntry(shopId, (prev) => {
        const nextVisited = !prev.isVisited;
        return {
          ...prev,
          isVisited: nextVisited,
          visitedAt: nextVisited ? new Date().toISOString().slice(0, 10) : undefined,
          updatedAt: new Date().toISOString(),
        };
      });
    },
    [updateShopEntry]
  );

  const setNote = useCallback(
    (shopId: string, note: string) => {
      updateShopEntry(shopId, (prev) => ({
        ...prev,
        note,
        updatedAt: new Date().toISOString(),
      }));
    },
    [updateShopEntry]
  );

  const exportData = useCallback((): string => {
    return JSON.stringify(store, null, 2);
  }, [store]);

  const importData = useCallback(
    (jsonText: string, mode: ImportMode): { ok: boolean; error?: string; count?: number } => {
      try {
        const parsed = JSON.parse(jsonText) as unknown;
        const validated = validateLocalUserStore(parsed);
        if (!validated) {
          return {
            ok: false,
            error: 'Fichier JSON invalide ou version incompatible (attendu : version 1).',
          };
        }

        if (mode === 'replace') {
          persist(validated);
          return { ok: true, count: Object.keys(validated.shops).length };
        }

        // Merge: keep latest updatedAt per shopId
        const merged: Record<string, UserShopState> = { ...store.shops };
        for (const [id, incoming] of Object.entries(validated.shops)) {
          const existing = merged[id];
          if (!existing || incoming.updatedAt >= existing.updatedAt) {
            merged[id] = incoming;
          }
        }
        persist({ version: 1, shops: merged });
        return { ok: true, count: Object.keys(validated.shops).length };
      } catch {
        return { ok: false, error: 'Impossible de lire ce fichier JSON.' };
      }
    },
    [persist, store.shops]
  );

  const stats = useMemo(() => {
    let favoritesCount = 0;
    let visitedCount = 0;
    let notesCount = 0;
    for (const entry of Object.values(store.shops)) {
      if (entry.isFavorite) favoritesCount += 1;
      if (entry.isVisited) visitedCount += 1;
      if (entry.note && entry.note.trim()) notesCount += 1;
    }
    return { favoritesCount, visitedCount, notesCount };
  }, [store.shops]);

  return {
    store,
    userShopStates: store.shops,
    stats,
    storageWarning,
    toggleFavorite,
    toggleVisited,
    setNote,
    exportData,
    importData,
  };
}
