import { describe, expect, it } from 'vitest';
import { formatAddressText, formatShopAddress, formatShopName } from './formatDisplay';

describe('formatShopName', () => {
  it('renders digit-only names as Boutique sans nom', () => {
    expect(formatShopName('19')).toBe('Boutique sans nom');
    expect(formatShopName('921')).toBe('Boutique sans nom');
    expect(formatShopName('  12-34  ')).toBe('Boutique sans nom');
  });

  it('removes parentheses that wrap a whole name while keeping partial parentheses', () => {
    expect(formatShopName('(La Petite Fripe)')).toBe('La Petite Fripe');
    expect(formatShopName('Ressourcerie (Paris 11e)')).toBe('Ressourcerie (Paris 11e)');
  });

  it('converts ALL-CAPS names to French title case while keeping real acronyms', () => {
    expect(formatShopName("L'ATELIER DU RÉEMPLOI")).toBe("L'Atelier du Réemploi");
    expect(formatShopName('BOUTIQUE DU CSP DE LAUSANNE')).toBe('Boutique du CSP de Lausanne');
    expect(formatShopName('ALFA3A - RESSOURCERIE DU PAYS DE GEX')).toBe(
      'ALFA3A - Ressourcerie du Pays de Gex'
    );
    expect(formatShopName('EMMAUS ALTERNATIVES')).toBe('Emmaüs Alternatives');
  });

  it('preserves normal mixed-case names untouched', () => {
    expect(formatShopName("Free'P'Star Verrerie")).toBe("Free'P'Star Verrerie");
    expect(formatShopName("La Penderie d'Amélie")).toBe("La Penderie d'Amélie");
  });
});

describe('formatShopAddress', () => {
  it('collapses repeated commas and stray whitespace', () => {
    expect(formatAddressText('18,, rue Oberkampf, , Paris')).toBe('18, rue Oberkampf, Paris');
    expect(formatShopAddress('19,, Rue Théophile Roussel,', '75012', 'Paris')).toBe(
      '19, Rue Théophile Roussel, 75012 Paris'
    );
  });
});
