import { describe, expect, it } from 'vitest';
import type { ShopImage } from '../types/shop';
import {
  extractInstagramHandle,
  getDefaultShopImage,
  orderShopImages,
} from './images';

const makeImg = (url: string, source: string, imageType: ShopImage['imageType'] = 'other'): ShopImage => ({
  url,
  source,
  imageType,
});

describe('orderShopImages', () => {
  it('places website/main images before Instagram images while preserving relative order', () => {
    const ig1 = makeImg('https://cdn.example.com/ig1.jpg', 'instagram', 'products');
    const site1 = makeImg('https://shop.example.com/hero.jpg', 'official_website', 'exterior');
    const ig2 = makeImg('https://cdn.example.com/ig2.jpg', 'instagram', 'interior');
    const wikimedia = makeImg('https://commons.wikimedia.org/facade.jpg', 'wikimedia_commons', 'exterior');
    const local = makeImg('images/shops/local.jpg', 'curated_local', 'interior');

    const ordered = orderShopImages([ig1, site1, ig2, wikimedia, local]);

    expect(ordered).toEqual([site1, wikimedia, local, ig1, ig2]);
  });

  it('places the first Instagram image at index 0 when no main/website image exists', () => {
    const ig1 = makeImg('https://cdn.example.com/ig1.jpg', 'instagram', 'products');
    const ig2 = makeImg('https://cdn.example.com/ig2.jpg', 'instagram', 'interior');

    const ordered = orderShopImages([ig1, ig2]);
    expect(ordered).toEqual([ig1, ig2]);
  });

  it('returns an empty array for empty or invalid image lists', () => {
    expect(orderShopImages([])).toEqual([]);
    expect(orderShopImages([makeImg('   ', 'official_website')])).toEqual([]);
  });
});

describe('getDefaultShopImage', () => {
  it('returns the first non-Instagram image when both main and Instagram images exist', () => {
    const ig = makeImg('https://cdn.example.com/ig1.jpg', 'instagram');
    const site = makeImg('https://shop.example.com/facade.jpg', 'official_website', 'exterior');

    expect(getDefaultShopImage([ig, site])).toEqual(site);
  });

  it('picks the first Instagram image when no website/main image exists', () => {
    const ig1 = makeImg('https://cdn.example.com/ig1.jpg', 'instagram', 'products');
    const ig2 = makeImg('https://cdn.example.com/ig2.jpg', 'instagram', 'interior');

    expect(getDefaultShopImage([ig1, ig2])).toEqual(ig1);
  });

  it('returns null when no images are available', () => {
    expect(getDefaultShopImage([])).toBeNull();
  });
});

describe('extractInstagramHandle', () => {
  it('parses standard Instagram profile URLs cleanly', () => {
    expect(extractInstagramHandle('https://www.instagram.com/freepstarparis/')).toBe('@freepstarparis');
    expect(extractInstagramHandle('https://instagram.com/kilo_shop_paris')).toBe('@kilo_shop_paris');
    expect(extractInstagramHandle('http://www.instagram.com/emmaus.alternatives?hl=fr')).toBe('@emmaus.alternatives');
    expect(extractInstagramHandle('https://www.instagram.com/@la_ressourcerie/')).toBe('@la_ressourcerie');
  });

  it('returns null for empty, non-Instagram, or non-profile URLs', () => {
    expect(extractInstagramHandle(null)).toBeNull();
    expect(extractInstagramHandle('')).toBeNull();
    expect(extractInstagramHandle('https://www.instagram.com/')).toBeNull();
    expect(extractInstagramHandle('https://www.instagram.com/p/C123456/')).toBeNull();
    expect(extractInstagramHandle('https://www.instagram.com/reel/C999999/')).toBeNull();
    expect(extractInstagramHandle('https://example.com/freepstarparis')).toBeNull();
  });
});
