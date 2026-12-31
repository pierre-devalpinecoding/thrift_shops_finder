import { describe, expect, it } from 'vitest';
import type { Shop, UserShopState } from '../types/shop';
import { countActiveFilters, filterShops, type ShopFilterCriteria } from './filterShops';

const BASE_SHOPS: Shop[] = [
  {
    id: 'shop-1',
    name: 'Friperie du Marais',
    description: 'Vêtements vintage et vestes en cuir',
    latitude: 48.857,
    longitude: 2.355,
    address: '10 Rue des Archives',
    postalCode: '75004',
    city: 'Paris',
    department: '75',
    categories: ['clothing', 'antiques_vintage'],
    shopType: 'friperie',
    openingHours: 'Mo-Sa 10:00-19:00',
    phone: null,
    website: null,
    instagramUrl: null,
    googleMapsUrl: 'https://www.google.com/maps/search/?api=1&query=48.857,2.355',
    images: [],
    dataSources: [{ source: 'osm', sourceId: 'n1', fetchedAt: '2026-12-30T00:00:00Z' }],
    lastVerified: '2026-12-30',
    lastUpdated: '2026-12-30',
    dataConfidence: 'high',
  },
  {
    id: 'shop-2',
    name: 'Ressourcerie d’Ivry',
    description: 'Mobilier et livres solidaires',
    latitude: 48.818,
    longitude: 2.393,
    address: '1 Avenue de la Liberté',
    postalCode: '94200',
    city: 'Ivry-sur-Seine',
    department: '94',
    categories: ['furniture', 'books_media'],
    shopType: 'ressourcerie',
    openingHours: null,
    phone: null,
    website: null,
    instagramUrl: null,
    googleMapsUrl: 'https://www.google.com/maps/search/?api=1&query=48.818,2.393',
    images: [],
    dataSources: [{ source: 'refer', sourceId: 'r2', fetchedAt: '2026-12-30T00:00:00Z' }],
    lastVerified: null,
    lastUpdated: '2026-12-30',
    dataConfidence: 'medium',
  },
  {
    id: 'shop-3',
    name: 'Bouquinerie Saint-Denis',
    description: 'Livres et disques d’occasion',
    latitude: 48.936,
    longitude: 2.357,
    address: '5 Rue de la République',
    postalCode: '93200',
    city: 'Saint-Denis',
    department: '93',
    categories: ['books_media'],
    shopType: 'general_second_hand',
    openingHours: 'We 14:00-18:00',
    phone: null,
    website: null,
    instagramUrl: null,
    googleMapsUrl: 'https://www.google.com/maps/search/?api=1&query=48.936,2.357',
    images: [],
    dataSources: [{ source: 'osm', sourceId: 'n3', fetchedAt: '2026-12-30T00:00:00Z' }],
    lastVerified: null,
    lastUpdated: '2026-12-30',
    dataConfidence: 'low',
  },
];

const EMPTY_CRITERIA: ShopFilterCriteria = {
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

const USER_STATES: Record<string, UserShopState> = {
  'shop-2': {
    isFavorite: true,
    isVisited: true,
    visitedAt: '2026-12-20',
    updatedAt: '2026-12-20T10:00:00Z',
  },
};

describe('filterShops', () => {
  it('sorts alphabetically when GPS position is unavailable', () => {
    const res = filterShops(BASE_SHOPS, EMPTY_CRITERIA, {
      userPosition: null,
      userShopStates: {},
    });
    expect(res.map((r) => r.shop.id)).toEqual(['shop-3', 'shop-1', 'shop-2']);
    expect(res[0].distanceMeters).toBeNull();
  });

  it('sorts by GPS distance when userPosition is available', () => {
    const res = filterShops(BASE_SHOPS, EMPTY_CRITERIA, {
      userPosition: { lat: 48.8185, lng: 2.3935 }, // right next to shop-2 in Ivry
      userShopStates: {},
    });
    expect(res.map((r) => r.shop.id)).toEqual(['shop-2', 'shop-1', 'shop-3']);
    expect(res[0].distanceMeters).toBeLessThan(100);
  });

  it('falls back to referencePosition (map centre) for distance and closest-first sort when GPS is unavailable', () => {
    const res = filterShops(BASE_SHOPS, EMPTY_CRITERIA, {
      userPosition: null,
      referencePosition: { lat: 48.9365, lng: 2.3575 }, // right next to shop-3 in Saint-Denis
      userShopStates: {},
    });
    expect(res.map((r) => r.shop.id)).toEqual(['shop-3', 'shop-1', 'shop-2']);
    expect(res[0].distanceMeters).not.toBeNull();
    expect(res[0].distanceMeters!).toBeLessThan(100);
  });

  it('filters by accent-insensitive text query across name, city, and postalCode', () => {
    const byCity = filterShops(
      BASE_SHOPS,
      { ...EMPTY_CRITERIA, query: 'saint denis' },
      { userPosition: null, userShopStates: {} }
    );
    expect(byCity.map((r) => r.shop.id)).toEqual(['shop-3']);

    const byPostal = filterShops(
      BASE_SHOPS,
      { ...EMPTY_CRITERIA, query: '75004' },
      { userPosition: null, userShopStates: {} }
    );
    expect(byPostal.map((r) => r.shop.id)).toEqual(['shop-1']);
  });

  it('combines multi-category, department, and favorites filters', () => {
    const byCat = filterShops(
      BASE_SHOPS,
      { ...EMPTY_CRITERIA, categories: ['books_media'] },
      { userPosition: null, userShopStates: {} }
    );
    expect(byCat.map((r) => r.shop.id)).toEqual(['shop-3', 'shop-2']);

    const byDeptAndFav = filterShops(
      BASE_SHOPS,
      { ...EMPTY_CRITERIA, departments: ['94'], onlyFavorites: true },
      { userPosition: null, userShopStates: USER_STATES }
    );
    expect(byDeptAndFav.map((r) => r.shop.id)).toEqual(['shop-2']);
  });

  it('filters openNow strictly on confirmed open hours (excludes unknown and closed)', () => {
    // Wednesday 2026-12-30 11:00 Paris (10:00Z): shop-1 open, shop-2 unknown, shop-3 closed (opens at 14:00)
    const res = filterShops(
      BASE_SHOPS,
      { ...EMPTY_CRITERIA, openNow: true },
      {
        userPosition: null,
        userShopStates: {},
        now: new Date('2026-12-30T10:00:00Z'),
      }
    );
    expect(res.map((r) => r.shop.id)).toEqual(['shop-1']);
  });

  it('counts active filters accurately (excluding text query)', () => {
    expect(countActiveFilters(EMPTY_CRITERIA)).toBe(0);
    expect(
      countActiveFilters({
        query: 'paris',
        categories: ['clothing', 'furniture'],
        shopTypes: ['friperie'],
        departments: ['75'],
        openNow: true,
        onlyFavorites: true,
        onlyVisited: false,
        maxDistanceKm: 2,
        mapBounds: { south: 48.8, west: 2.3, north: 48.9, east: 2.4 },
      })
    ).toBe(8);
  });

  it('filters by maxDistanceKm (Around Me) when userPosition is available and sorts closest-first', () => {
    // User is in central Paris near shop-1 (48.857, 2.355).
    // shop-2 (Ivry) is ~5.2 km away; shop-3 (Saint-Denis) is ~8.8 km away.
    const within2Km = filterShops(
      BASE_SHOPS,
      { ...EMPTY_CRITERIA, maxDistanceKm: 2 },
      { userPosition: { lat: 48.8566, lng: 2.3522 }, userShopStates: {} }
    );
    expect(within2Km.map((r) => r.shop.id)).toEqual(['shop-1']);

    const within6Km = filterShops(
      BASE_SHOPS,
      { ...EMPTY_CRITERIA, maxDistanceKm: 6 },
      { userPosition: { lat: 48.8566, lng: 2.3522 }, userShopStates: {} }
    );
    expect(within6Km.map((r) => r.shop.id)).toEqual(['shop-1', 'shop-2']);

    // Without GPS position, maxDistanceKm does not drop shops (graceful degradation)
    const withoutGps = filterShops(
      BASE_SHOPS,
      { ...EMPTY_CRITERIA, maxDistanceKm: 2 },
      { userPosition: null, userShopStates: {} }
    );
    expect(withoutGps).toHaveLength(3);
  });

  it('filters by mapBounds (Chercher dans cette zone)', () => {
    const parisCoreBounds = {
      south: 48.84,
      west: 2.32,
      north: 48.88,
      east: 2.38,
    };
    const inBounds = filterShops(
      BASE_SHOPS,
      { ...EMPTY_CRITERIA, mapBounds: parisCoreBounds },
      { userPosition: null, userShopStates: {} }
    );
    expect(inBounds.map((r) => r.shop.id)).toEqual(['shop-1']);
  });

  it('filters by Swiss cantons and cross-border department codes (GE, VD, 74)', () => {
    const swissShops: Shop[] = [
      {
        ...BASE_SHOPS[0],
        id: 'ge-1',
        name: 'Friperie des Bains',
        city: 'Genève',
        postalCode: '1205',
        department: 'GE',
      },
      {
        ...BASE_SHOPS[0],
        id: 'vd-1',
        name: 'Vestiaire du Flon',
        city: 'Lausanne',
        postalCode: '1003',
        department: 'VD',
      },
    ];

    const geOnly = filterShops(
      swissShops,
      { ...EMPTY_CRITERIA, departments: ['GE'] },
      { userPosition: null, userShopStates: {} }
    );
    expect(geOnly.map((r) => r.shop.id)).toEqual(['ge-1']);

    const vdOnly = filterShops(
      swissShops,
      { ...EMPTY_CRITERIA, departments: ['VD'] },
      { userPosition: null, userShopStates: {} }
    );
    expect(vdOnly.map((r) => r.shop.id)).toEqual(['vd-1']);
  });
});
