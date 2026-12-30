import { describe, expect, it } from 'vitest';
import { calculateDistanceMeters, formatDistance } from './distance';

describe('calculateDistanceMeters', () => {
  it('returns 0 for identical coordinates', () => {
    expect(calculateDistanceMeters(48.8566, 2.3522, 48.8566, 2.3522)).toBe(0);
  });

  it('computes accurate Paris distance (~2.2 km between Châtelet and Bastille)', () => {
    const chatelet = { lat: 48.8584, lng: 2.347 };
    const bastille = { lat: 48.853, lng: 2.369 };
    const meters = calculateDistanceMeters(
      chatelet.lat,
      chatelet.lng,
      bastille.lat,
      bastille.lng
    );
    expect(meters).toBeGreaterThan(1500);
    expect(meters).toBeLessThan(2000);
  });
});

describe('formatDistance', () => {
  it('returns null for null/undefined/negative/non-finite inputs', () => {
    expect(formatDistance(null)).toBeNull();
    expect(formatDistance(undefined)).toBeNull();
    expect(formatDistance(-5)).toBeNull();
    expect(formatDistance(Number.NaN)).toBeNull();
  });

  it('formats short distances in meters rounded to 10 m', () => {
    expect(formatDistance(0)).toBe('10 m');
    expect(formatDistance(248)).toBe('250 m');
    expect(formatDistance(994)).toBe('990 m');
  });

  it('formats distances >= 1 km in French decimal notation', () => {
    expect(formatDistance(1000)).toBe('1,0 km');
    expect(formatDistance(1420)).toBe('1,4 km');
    expect(formatDistance(12400)).toBe('12 km');
  });
});
