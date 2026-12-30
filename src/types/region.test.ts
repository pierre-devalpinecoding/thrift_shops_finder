import { describe, expect, it } from 'vitest';
import {
  detectRegionFromPosition,
  getSubregionLabel,
  isRegionId,
} from './region';

describe('detectRegionFromPosition', () => {
  it('detects Paris & Île-de-France for Paris coordinates', () => {
    expect(detectRegionFromPosition(48.8566, 2.3522)).toBe('idf');
    expect(detectRegionFromPosition(48.8014, 2.1301)).toBe('idf'); // Versailles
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
    expect(detectRegionFromPosition(45.764, 4.8357)).toBeNull(); // Lyon
    expect(detectRegionFromPosition(47.3769, 8.5417)).toBeNull(); // Zurich
    expect(detectRegionFromPosition(40.7128, -74.006)).toBeNull(); // New York
  });
});

describe('getSubregionLabel', () => {
  it('returns human-readable labels for French departments and Swiss cantons', () => {
    expect(getSubregionLabel('75')).toBe('Paris');
    expect(getSubregionLabel('93')).toBe('Seine-Saint-Denis');
    expect(getSubregionLabel('GE')).toBe('Genève');
    expect(getSubregionLabel('VD')).toBe('Vaud');
    expect(getSubregionLabel('74')).toBe('Haute-Savoie (Grand Genève)');
    expect(getSubregionLabel('01')).toBe('Ain (Pays de Gex)');
  });

  it('falls back to the raw code when unknown', () => {
    expect(getSubregionLabel('VS')).toBe('VS');
  });
});

describe('isRegionId', () => {
  it('validates supported region identifiers only', () => {
    expect(isRegionId('idf')).toBe(true);
    expect(isRegionId('geneva')).toBe(true);
    expect(isRegionId('lausanne')).toBe(true);
    expect(isRegionId('lyon')).toBe(false);
    expect(isRegionId(null)).toBe(false);
    expect(isRegionId(undefined)).toBe(false);
  });
});
