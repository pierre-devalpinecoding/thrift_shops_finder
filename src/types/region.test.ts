import { describe, expect, it } from 'vitest';
import {
  detectRegionFromPosition,
  getSubregionLabel,
  isRegionId,
  normalizeRegionId,
} from './region';

describe('detectRegionFromPosition', () => {
  it('detects Paris & Île-de-France for Paris coordinates', () => {
    expect(detectRegionFromPosition(48.8566, 2.3522)).toBe('paris');
    expect(detectRegionFromPosition(48.8014, 2.1301)).toBe('paris'); // Versailles
  });

  it('detects major French cities by GPS coordinates', () => {
    expect(detectRegionFromPosition(45.764, 4.8357)).toBe('lyon');
    expect(detectRegionFromPosition(43.2965, 5.3698)).toBe('marseille');
    expect(detectRegionFromPosition(44.8378, -0.5792)).toBe('bordeaux');
    expect(detectRegionFromPosition(43.6047, 1.4442)).toBe('toulouse');
    expect(detectRegionFromPosition(50.6292, 3.0573)).toBe('lille');
    expect(detectRegionFromPosition(48.5734, 7.7521)).toBe('strasbourg');
  });

  it('detects Genève & alentours for Geneva, Annemasse, and Nyon', () => {
    expect(detectRegionFromPosition(46.2044, 6.1432)).toBe('geneva'); // Geneva
    expect(detectRegionFromPosition(46.1932, 6.2345)).toBe('geneva'); // Annemasse
    expect(detectRegionFromPosition(46.3833, 6.2396)).toBe('geneva'); // Nyon (nearest center within 80 km)
  });

  it('detects Lausanne & Arc lémanique for Lausanne and Vevey', () => {
    expect(detectRegionFromPosition(46.5197, 6.6323)).toBe('lausanne'); // Lausanne
    expect(detectRegionFromPosition(46.4628, 6.8419)).toBe('lausanne'); // Vevey
  });

  it('returns null for coordinates outside all supported regions (> 80 km)', () => {
    expect(detectRegionFromPosition(47.3769, 8.5417)).toBeNull(); // Zurich
    expect(detectRegionFromPosition(40.7128, -74.006)).toBeNull(); // New York
    expect(detectRegionFromPosition(48.3904, -4.4861)).toBeNull(); // Brest
  });
});

describe('getSubregionLabel', () => {
  it('returns human-readable labels for French departments and Swiss cantons', () => {
    expect(getSubregionLabel('75')).toBe('Paris');
    expect(getSubregionLabel('93')).toBe('Seine-Saint-Denis');
    expect(getSubregionLabel('69')).toBe('Rhône');
    expect(getSubregionLabel('33')).toBe('Gironde');
    expect(getSubregionLabel('GE')).toBe('Genève');
    expect(getSubregionLabel('VD')).toBe('Vaud');
    expect(getSubregionLabel('74')).toBe('Haute-Savoie');
    expect(getSubregionLabel('01')).toBe('Ain');
  });

  it('falls back to the raw code when unknown', () => {
    expect(getSubregionLabel('VS')).toBe('VS');
  });
});

describe('normalizeRegionId & isRegionId', () => {
  it('maps legacy idf alias to paris', () => {
    expect(normalizeRegionId('idf')).toBe('paris');
    expect(normalizeRegionId(' IDF ')).toBe('paris');
    expect(normalizeRegionId('paris')).toBe('paris');
    expect(normalizeRegionId('unknown-city')).toBeNull();
    expect(normalizeRegionId(null)).toBeNull();
    expect(normalizeRegionId(undefined)).toBeNull();
  });

  it('validates supported region identifiers including legacy alias', () => {
    expect(isRegionId('paris')).toBe(true);
    expect(isRegionId('idf')).toBe(true);
    expect(isRegionId('lyon')).toBe(true);
    expect(isRegionId('geneva')).toBe(true);
    expect(isRegionId('lausanne')).toBe(true);
    expect(isRegionId('unknown')).toBe(false);
    expect(isRegionId(null)).toBe(false);
    expect(isRegionId(undefined)).toBe(false);
  });
});
