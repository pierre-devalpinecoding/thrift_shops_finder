import type { RegionId } from './region';

export type ProductCategory =
  | 'clothing'
  | 'furniture'
  | 'home_decor'
  | 'books_media'
  | 'electronics'
  | 'toys_children'
  | 'sports_outdoor'
  | 'antiques_vintage'
  | 'general';

export type ShopType =
  | 'friperie'
  | 'ressourcerie'
  | 'recyclerie'
  | 'emmaus'
  | 'depot_vente'
  | 'vintage_shop'
  | 'charity_shop'
  | 'general_second_hand';

export type IdfDepartment = '75' | '77' | '78' | '91' | '92' | '93' | '94' | '95';

export type ShopDepartment = IdfDepartment | 'GE' | 'VD' | '01' | '74' | (string & {});

export type ImageType = 'exterior' | 'interior' | 'products' | 'logo' | 'other';

export type DataConfidence = 'high' | 'medium' | 'low';

export interface ShopImage {
  url: string;
  source: string;
  publishedAt?: string | null;
  imageType: ImageType;
  attribution?: string | null;
}

export interface DataSourceRef {
  source: 'osm' | 'paris_open_data' | 'refer' | 'ademe' | 'manual_override';
  sourceId: string;
  paternite?: string | null;
  sourceUrl?: string | null;
  fetchedAt: string;
}

export interface Shop {
  id: string;
  name: string;
  description: string | null;
  latitude: number;
  longitude: number;
  address: string | null;
  postalCode: string | null;
  city: string | null;
  department: ShopDepartment;
  country?: 'FR' | 'CH' | string;
  categories: ProductCategory[];
  shopType: ShopType;
  openingHours: string | null;
  phone: string | null;
  website: string | null;
  instagramUrl: string | null;
  googleMapsUrl: string;
  images: ShopImage[];
  dataSources: DataSourceRef[];
  lastVerified: string | null;
  lastUpdated: string;
  dataConfidence: DataConfidence;
  conflicts?: Record<string, unknown>[];
}

export interface CatalogueSourceMeta {
  id: string;
  name: string;
  license: string;
  attribution: string;
  recordCount: number;
  fetchedAt: string;
}

export interface ShopCatalogue {
  schemaVersion: '1.0.0';
  catalogueVersion: string;
  regionId?: RegionId;
  regionName?: string;
  generatedAt: string;
  totalShops: number;
  sources: CatalogueSourceMeta[];
  shops: Shop[];
}

export interface UserShopState {
  isFavorite: boolean;
  isVisited: boolean;
  visitedAt?: string;
  note?: string;
  updatedAt: string;
}

export interface LocalUserStore {
  version: 1;
  shops: Record<string, UserShopState>;
}

export interface CategoryMeta {
  id: ProductCategory;
  label: string;
  shortLabel: string;
  color: string;
  icon: string;
}

export const PRODUCT_CATEGORIES: readonly CategoryMeta[] = [
  { id: 'clothing', label: 'Vêtements & Friperies', shortLabel: 'Friperies', color: '#D94A32', icon: 'shirt' },
  { id: 'furniture', label: 'Mobilier', shortLabel: 'Mobilier', color: '#496B86', icon: 'armchair' },
  { id: 'home_decor', label: 'Maison & Déco', shortLabel: 'Maison & Déco', color: '#B96D4B', icon: 'lamp' },
  { id: 'books_media', label: 'Livres & Médias', shortLabel: 'Livres', color: '#80647B', icon: 'book-open' },
  { id: 'electronics', label: 'Électronique', shortLabel: 'Électronique', color: '#8A83A5', icon: 'headphones' },
  { id: 'toys_children', label: 'Jouets & Enfants', shortLabel: 'Jouets', color: '#B18A42', icon: 'blocks' },
  { id: 'sports_outdoor', label: 'Sports & Plein air', shortLabel: 'Sports', color: '#73806C', icon: 'bike' },
  { id: 'antiques_vintage', label: 'Antiquités & Vintage', shortLabel: 'Vintage', color: '#92734E', icon: 'hourglass' },
  { id: 'general', label: 'Seconde main générale', shortLabel: 'Général', color: '#686B66', icon: 'sparkles' },
] as const;

export const CATEGORY_MAP: Record<ProductCategory, CategoryMeta> = Object.fromEntries(
  PRODUCT_CATEGORIES.map((c) => [c.id, c])
) as Record<ProductCategory, CategoryMeta>;

export interface ShopTypeMeta {
  id: ShopType;
  label: string;
}

export const SHOP_TYPES: readonly ShopTypeMeta[] = [
  { id: 'friperie', label: 'Friperie' },
  { id: 'ressourcerie', label: 'Ressourcerie' },
  { id: 'recyclerie', label: 'Recyclerie' },
  { id: 'emmaus', label: 'Emmaüs' },
  { id: 'depot_vente', label: 'Dépôt-vente' },
  { id: 'vintage_shop', label: 'Boutique vintage' },
  { id: 'charity_shop', label: 'Boutique solidaire' },
  { id: 'general_second_hand', label: 'Seconde main' },
] as const;

export const SHOP_TYPE_MAP: Record<ShopType, ShopTypeMeta> = Object.fromEntries(
  SHOP_TYPES.map((t) => [t.id, t])
) as Record<ShopType, ShopTypeMeta>;

export const IDF_DEPARTMENTS: Record<IdfDepartment, string> = {
  '75': 'Paris',
  '77': 'Seine-et-Marne',
  '78': 'Yvelines',
  '91': 'Essonne',
  '92': 'Hauts-de-Seine',
  '93': 'Seine-Saint-Denis',
  '94': 'Val-de-Marne',
  '95': "Val-d'Oise",
};

