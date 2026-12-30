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

  it('handles standard French schedule formats from Paris Open Data & REFER', () => {
    // "Du mercredi au samedi de 11h à 19h"
    const wedSat = 'Du mercredi au samedi de 11h à 19h';
    // Wednesday 2026-12-30 11:30 Paris (10:30Z) -> open
    expect(evaluateOpeningHours(wedSat, new Date('2026-12-30T10:30:00Z'))).toBe('open');
    // Tuesday 2026-12-29 11:30 Paris (10:30Z) -> closed
    expect(evaluateOpeningHours(wedSat, new Date('2026-12-29T10:30:00Z'))).toBe('closed');

    // "Mercredi et vendredi : de 11h à 13h & de 15h à 19h"
    const multiSlot = 'Mercredi et vendredi : de 11h à 13h & de 15h à 19h';
    // Wednesday 12:00 Paris -> open
    expect(evaluateOpeningHours(multiSlot, new Date('2026-12-30T11:00:00Z'))).toBe('open');
    // Wednesday 14:00 Paris (lunch) -> closed
    expect(evaluateOpeningHours(multiSlot, new Date('2026-12-30T13:00:00Z'))).toBe('closed');
    // Friday 16:00 Paris -> open
    expect(evaluateOpeningHours(multiSlot, new Date('2027-01-01T15:00:00Z'))).toBe('open');
    // Thursday 16:00 Paris -> closed
    expect(evaluateOpeningHours(multiSlot, new Date('2026-12-31T15:00:00Z'))).toBe('closed');

    // "Jeudi : de 14h à 20h"
    const thuOnly = 'Jeudi : de 14h à 20h';
    expect(evaluateOpeningHours(thuOnly, new Date('2026-12-31T14:30:00Z'))).toBe('open');
    expect(evaluateOpeningHours(thuOnly, new Date('2026-12-30T14:30:00Z'))).toBe('closed');

    // "Mardi-Samedi 10h30-19h"
    const tueSat = 'Mardi-Samedi 10h30-19h';
    expect(evaluateOpeningHours(tueSat, new Date('2026-12-29T09:45:00Z'))).toBe('open');
    expect(evaluateOpeningHours(tueSat, new Date('2026-12-29T09:15:00Z'))).toBe('closed');

    // "10h à 20h" (time-only -> every day)
    expect(evaluateOpeningHours('10h à 20h', new Date('2026-12-27T11:00:00Z'))).toBe('open');
    expect(evaluateOpeningHours('10h à 20h', new Date('2026-12-27T20:30:00Z'))).toBe('closed');
  });

  it('prefers Boutique segment over Collecte/dons when both are present', () => {
    const combined =
      'Collecte : du lundi au samedi 9h-18h. Boutique : du mercredi au vendredi de 14h à 19h et samedi de 11h à 18h';
    // Monday 2026-12-28 11:00 Paris: Collecte is open, Boutique is closed -> must evaluate Boutique -> closed
    expect(evaluateOpeningHours(combined, new Date('2026-12-28T10:00:00Z'))).toBe('closed');
    // Wednesday 2026-12-30 15:00 Paris -> open
    expect(evaluateOpeningHours(combined, new Date('2026-12-30T14:00:00Z'))).toBe('open');
    // Saturday 2027-01-02 12:00 Paris -> open
    expect(evaluateOpeningHours(combined, new Date('2027-01-02T11:00:00Z'))).toBe('open');

    // Combined "Collecte/dons et boutique"
    const shared = 'Collecte/dons et boutique : les mercredis et les dimanches de 14h à 18h';
    expect(evaluateOpeningHours(shared, new Date('2026-12-30T14:00:00Z'))).toBe('open');
    expect(evaluateOpeningHours(shared, new Date('2026-12-29T14:00:00Z'))).toBe('closed');

    // Explicit Fermé on day
    const withClosed = 'Lundi : Fermé Mardi : 14h - 17h00';
    expect(evaluateOpeningHours(withClosed, new Date('2026-12-28T14:00:00Z'))).toBe('closed');
    expect(evaluateOpeningHours(withClosed, new Date('2026-12-29T14:00:00Z'))).toBe('open');
  });

  it('remains strictly conservative on ambiguous or collection-only French schedules', () => {
    expect(
      evaluateOpeningHours('Du mardi au vendredi : 11h00-18h30 / Un samedi sur deux : 15h - 18h')
    ).toBe('unknown');
    expect(evaluateOpeningHours('Collecte : du lundi au samedi 9h-18h')).toBe('unknown');
    expect(
      evaluateOpeningHours('Boutique : mardi au samedi 13h-19h (18h en hiver)')
    ).toBe('unknown');
  });
});

describe('getOpenStatusLabel', () => {
  it('returns explicit French labels', () => {
    expect(getOpenStatusLabel('open')).toBe('Ouvert');
    expect(getOpenStatusLabel('closed')).toBe('Fermé');
    expect(getOpenStatusLabel('unknown')).toBe('Horaires non vérifiés');
  });
});
