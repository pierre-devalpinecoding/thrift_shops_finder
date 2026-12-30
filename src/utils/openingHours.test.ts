import { describe, expect, it } from 'vitest';
import { evaluateOpeningHours, getOpenStatusLabel } from './openingHours';

// Note: Paris time in December is UTC+1 (CET), so 10:00Z = 11:00 Paris time.
describe('evaluateOpeningHours', () => {
  it('returns unknown for null, empty, or unparseable strings', () => {
    expect(evaluateOpeningHours(null)).toBe('unknown');
    expect(evaluateOpeningHours('')).toBe('unknown');
    expect(evaluateOpeningHours('   ')).toBe('unknown');
    expect(evaluateOpeningHours('Sur rendez-vous')).toBe('unknown');
    expect(evaluateOpeningHours('Mo-Sa 10:00-19:00; PH off')).toBe('unknown');
    expect(evaluateOpeningHours('sunrise-sunset')).toBe('unknown');
  });

  it('handles 24/7', () => {
    expect(evaluateOpeningHours('24/7')).toBe('open');
  });

  it('handles standard Mo-Sa and Su rules in Paris time', () => {
    const hours = 'Mo-Sa 10:30-19:00; Su 12:00-18:00';
    // Wednesday 2026-12-30 11:00 Paris (10:00Z) -> open
    expect(evaluateOpeningHours(hours, new Date('2026-12-30T10:00:00Z'))).toBe('open');
    // Wednesday 2026-12-30 09:30 Paris (08:30Z) -> closed
    expect(evaluateOpeningHours(hours, new Date('2026-12-30T08:30:00Z'))).toBe('closed');
    // Sunday 2026-12-27 13:00 Paris (12:00Z) -> open
    expect(evaluateOpeningHours(hours, new Date('2026-12-27T12:00:00Z'))).toBe('open');
    // Sunday 2026-12-27 11:00 Paris (10:00Z) -> closed
    expect(evaluateOpeningHours(hours, new Date('2026-12-27T10:00:00Z'))).toBe('closed');
  });

  it('handles split lunch-break ranges (Tu-Sa 10:00-13:00,14:00-19:00)', () => {
    const hours = 'Tu-Sa 10:00-13:00,14:00-19:00';
    // Tuesday 13:30 Paris (12:30Z) -> closed for lunch
    expect(evaluateOpeningHours(hours, new Date('2026-12-29T12:30:00Z'))).toBe('closed');
    // Tuesday 15:00 Paris (14:00Z) -> open
    expect(evaluateOpeningHours(hours, new Date('2026-12-29T14:00:00Z'))).toBe('open');
    // Monday 15:00 Paris (14:00Z) -> closed
    expect(evaluateOpeningHours(hours, new Date('2026-12-28T14:00:00Z'))).toBe('closed');
  });

  it('handles comma-separated days (We,Sa 09:30-18:00) and off overrides', () => {
    const hours = 'We,Sa 09:30-18:00';
    // Wednesday 10:00 Paris (09:00Z) -> open
    expect(evaluateOpeningHours(hours, new Date('2026-12-30T09:00:00Z'))).toBe('open');
    // Thursday 10:00 Paris (09:00Z) -> closed
    expect(evaluateOpeningHours(hours, new Date('2026-12-31T09:00:00Z'))).toBe('closed');

    const withOff = 'Mo-Sa 10:00-18:00; We off';
    // Wednesday 12:00 Paris -> closed due to override
    expect(evaluateOpeningHours(withOff, new Date('2026-12-30T11:00:00Z'))).toBe('closed');
  });
});

describe('getOpenStatusLabel', () => {
  it('returns explicit French labels', () => {
    expect(getOpenStatusLabel('open')).toBe('Ouvert');
    expect(getOpenStatusLabel('closed')).toBe('Fermé');
    expect(getOpenStatusLabel('unknown')).toBe('Horaires non vérifiés');
  });
});
