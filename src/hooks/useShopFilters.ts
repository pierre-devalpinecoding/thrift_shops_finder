import { useCallback, useMemo, useState } from 'react';
import type {
  ProductCategory,
  Shop,
  ShopDepartment,
  ShopType,
  UserShopState,
} from '../types/shop';
import {
  countActiveFilters,
  filterShops,
  type MapBounds,
  type ShopFilterCriteria,
  type ShopWithMeta,
} from '../utils/filterShops';

const INITIAL_FILTERS: ShopFilterCriteria = {
  query: '',
  categories: [],
  shopTypes: [],
  departments: [],
  openNow: false,
  onlyFavorites: false,
  onlyVisited: false,
  maxDistanceKm: null,
  mapBounds: null,
};

function toggleItem<T>(list: T[], item: T): T[] {
  return list.includes(item) ? list.filter((x) => x !== item) : [...list, item];
}

export function useShopFilters(
  shops: readonly Shop[],
  userPosition: { lat: number; lng: number } | null,
  userShopStates: Record<string, UserShopState>,
  referencePosition: { lat: number; lng: number } | null = null
) {
  const [criteria, setCriteria] = useState<ShopFilterCriteria>(INITIAL_FILTERS);

  const setQuery = useCallback((query: string) => {
    setCriteria((prev) => ({ ...prev, query }));
  }, []);

  const toggleCategory = useCallback((category: ProductCategory) => {
    setCriteria((prev) => ({
      ...prev,
      categories: toggleItem(prev.categories, category),
    }));
  }, []);

  const clearCategories = useCallback(() => {
    setCriteria((prev) => (prev.categories.length === 0 ? prev : { ...prev, categories: [] }));
  }, []);

  const toggleShopType = useCallback((shopType: ShopType) => {
    setCriteria((prev) => ({
      ...prev,
      shopTypes: toggleItem(prev.shopTypes, shopType),
    }));
  }, []);

  const toggleDepartment = useCallback((dept: ShopDepartment) => {
    setCriteria((prev) => ({
      ...prev,
      departments: toggleItem(prev.departments, dept),
    }));
  }, []);

  const setOpenNow = useCallback((openNow: boolean) => {
    setCriteria((prev) => ({ ...prev, openNow }));
  }, []);

  const setOnlyFavorites = useCallback((onlyFavorites: boolean) => {
    setCriteria((prev) => ({ ...prev, onlyFavorites }));
  }, []);

  const setOnlyVisited = useCallback((onlyVisited: boolean) => {
    setCriteria((prev) => ({ ...prev, onlyVisited }));
  }, []);

  const setMaxDistanceKm = useCallback((maxDistanceKm: number | null) => {
    setCriteria((prev) => ({ ...prev, maxDistanceKm }));
  }, []);

  const setMapBounds = useCallback((mapBounds: MapBounds | null) => {
    setCriteria((prev) => ({ ...prev, mapBounds }));
  }, []);

  const clearAll = useCallback(() => {
    setCriteria(INITIAL_FILTERS);
  }, []);

  const clearFiltersOnly = useCallback(() => {
    setCriteria((prev) => ({
      ...INITIAL_FILTERS,
      query: prev.query,
    }));
  }, []);

  const clearRegionScopedFilters = useCallback((clearDistance = false) => {
    setCriteria((prev) => ({
      ...prev,
      departments: [],
      mapBounds: null,
      ...(clearDistance ? { maxDistanceKm: null } : {}),
    }));
  }, []);

  const activeFilterCount = useMemo(() => countActiveFilters(criteria), [criteria]);

  const filteredShops: ShopWithMeta[] = useMemo(
    () =>
      filterShops(shops, criteria, {
        userPosition,
        referencePosition,
        userShopStates,
      }),
    [shops, criteria, userPosition, referencePosition, userShopStates]
  );

  return {
    criteria,
    activeFilterCount,
    filteredShops,
    setQuery,
    toggleCategory,
    clearCategories,
    toggleShopType,
    toggleDepartment,
    setOpenNow,
    setOnlyFavorites,
    setOnlyVisited,
    setMaxDistanceKm,
    setMapBounds,
    clearAll,
    clearFiltersOnly,
    clearRegionScopedFilters,
  };
}
