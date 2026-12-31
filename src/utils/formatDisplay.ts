const DIGIT_ONLY_RE = /^[\d\s\-./]+$/;

const PRESERVED_ACRONYMS = new Set([
  'CSP',
  'ESS',
  'SNCF',
  'RATP',
  'BHV',
  'APF',
  'MJC',
  'IDF',
  'GE',
  'VD',
  'BD',
  'CD',
  'DVD',
  'LP',
  'TV',
  'PC',
  'HI-FI',
  'HIFI',
  'SAV',
  'ASBL',
  'SARL',
  'SAS',
  'SA',
  'CCAS',
  'EMMAUS', // handled separately to keep proper casing
  'ALFA3A',
  'I',
  'II',
  'III',
  'IV',
  'V',
  'VI',
  'VII',
  'VIII',
  'IX',
  'X',
  'XI',
  'XII',
  'XIII',
  'XIV',
  'XV',
  'XVI',
  'XVII',
  'XVIII',
  'XIX',
  'XX',
  'XL',
  'XXL',
  '2ND',
  '3D',
]);

const LOWERCASE_FRENCH_WORDS = new Set([
  'a',
  'à',
  'au',
  'aux',
  'de',
  'des',
  'du',
  'en',
  'et',
  'la',
  'le',
  'les',
  'ou',
  'par',
  'pour',
  'sans',
  'sous',
  'sur',
  'un',
  'une',
]);

function stripWrappingParentheses(value: string): string {
  let result = value.trim();
  while (result.startsWith('(') && result.endsWith(')') && result.length > 2) {
    // Only strip if the opening '(' matches the final ')'
    let depth = 0;
    let wrapsWhole = true;
    for (let i = 0; i < result.length; i += 1) {
      if (result[i] === '(') depth += 1;
      else if (result[i] === ')') depth -= 1;
      if (depth === 0 && i < result.length - 1) {
        wrapsWhole = false;
        break;
      }
    }
    if (!wrapsWhole) break;
    result = result.slice(1, -1).trim();
  }
  return result;
}

function isAllCapsName(value: string): boolean {
  const letters = value.match(/[A-Za-zÀ-ÖØ-öø-ÿ]/g);
  if (!letters || letters.length < 4) return false;
  return value === value.toLocaleUpperCase('fr-FR') && value !== value.toLocaleLowerCase('fr-FR');
}

function capitalizeWord(word: string, isFirst: boolean): string {
  if (!word) return word;

  const upper = word.toLocaleUpperCase('fr-FR');
  if (upper === 'EMMAUS' || upper === 'EMMAÜS') {
    return 'Emmaüs';
  }
  if (PRESERVED_ACRONYMS.has(upper) && upper !== 'EMMAUS') {
    return upper;
  }

  // Handle French elisions like L'ATELIER, D'AMÉLIE
  const apostropheMatch = /^([A-Za-zÀ-ÖØ-öø-ÿ]{1,2}['’])(.+)$/.exec(word);
  if (apostropheMatch) {
    const [, prefix, rest] = apostropheMatch;
    const prefixLower = prefix.toLocaleLowerCase('fr-FR');
    const formattedPrefix = isFirst
      ? prefixLower.charAt(0).toLocaleUpperCase('fr-FR') + prefixLower.slice(1)
      : prefixLower;
    return formattedPrefix + capitalizeWord(rest, true);
  }

  // Handle hyphenated words
  if (word.includes('-')) {
    return word
      .split('-')
      .map((part, idx) => capitalizeWord(part, isFirst && idx === 0))
      .join('-');
  }

  const lower = word.toLocaleLowerCase('fr-FR');
  if (!isFirst && LOWERCASE_FRENCH_WORDS.has(lower)) {
    return lower;
  }

  return lower.charAt(0).toLocaleUpperCase('fr-FR') + lower.slice(1);
}

function toTitleCasePreservingAcronyms(value: string): string {
  const tokens = value.split(/(\s+)/);
  let wordIndex = 0;
  return tokens
    .map((token) => {
      if (!token || /^\s+$/.test(token)) return token;
      const out = capitalizeWord(token, wordIndex === 0);
      wordIndex += 1;
      return out;
    })
    .join('');
}

/**
 * Display-only cleanup for shop names (never mutates stored catalogue data):
 * - Digit-only names -> "Boutique sans nom"
 * - Strips outer parentheses wrapping a whole name
 * - Converts ALL-CAPS names to title case while keeping real acronyms
 */
export function formatShopName(rawName: string | null | undefined): string {
  const trimmed = (rawName ?? '').trim();
  if (!trimmed) return 'Boutique sans nom';

  const unwrapped = stripWrappingParentheses(trimmed);
  if (!unwrapped || DIGIT_ONLY_RE.test(unwrapped)) {
    return 'Boutique sans nom';
  }

  if (isAllCapsName(unwrapped)) {
    return toTitleCasePreservingAcronyms(unwrapped);
  }

  return unwrapped;
}

/**
 * Display-only cleanup for addresses: collapses repeated commas and trims stray punctuation.
 */
export function formatAddressText(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw
    .replace(/\s*,\s*(?:,\s*)+/g, ', ')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[\s,]+|[\s,]+$/g, '');
}

export function formatShopAddress(
  address: string | null | undefined,
  postalCode?: string | null,
  city?: string | null
): string {
  const cleanAddr = formatAddressText(address);
  const cityPart = [postalCode?.trim(), city?.trim()].filter(Boolean).join(' ');
  const combined = [cleanAddr, cityPart].filter(Boolean).join(', ');
  return formatAddressText(combined);
}
