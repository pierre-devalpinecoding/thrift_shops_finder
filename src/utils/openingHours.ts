export type OpenStatus = 'open' | 'closed' | 'unknown';

const DAY_INDEX: Record<string, number> = {
  su: 0,
  mo: 1,
  tu: 2,
  we: 3,
  th: 4,
  fr: 5,
  sa: 6,
};

const FRENCH_DAY_TOKEN_TO_CODE: Record<string, string> = {
  dimanche: 'su',
  dimanches: 'su',
  dim: 'su',
  lundi: 'mo',
  lundis: 'mo',
  lun: 'mo',
  mardi: 'tu',
  mardis: 'tu',
  mar: 'tu',
  mercredi: 'we',
  mercredis: 'we',
  mer: 'we',
  jeudi: 'th',
  jeudis: 'th',
  jeu: 'th',
  vendredi: 'fr',
  vendredis: 'fr',
  ven: 'fr',
  samedi: 'sa',
  samedis: 'sa',
  sam: 'sa',
};

const WEEKDAY_SHORT_EN: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

interface TimeRange {
  startMinutes: number;
  endMinutes: number;
}

interface ParsedRule {
  days: Set<number>;
  isOff: boolean;
  ranges: TimeRange[];
}

function getParisDateParts(date: Date): { dayOfWeek: number; minutesOfDay: number } {
  try {
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Europe/Paris',
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    const parts = formatter.formatToParts(date);
    const weekdayStr = parts.find((p) => p.type === 'weekday')?.value ?? '';
    const hourStr = parts.find((p) => p.type === 'hour')?.value ?? '0';
    const minuteStr = parts.find((p) => p.type === 'minute')?.value ?? '0';
    const hour = Number(hourStr) % 24;
    const minute = Number(minuteStr);
    const dayOfWeek = WEEKDAY_SHORT_EN[weekdayStr];
    if (dayOfWeek !== undefined && Number.isFinite(hour) && Number.isFinite(minute)) {
      return { dayOfWeek, minutesOfDay: hour * 60 + minute };
    }
  } catch {
    // Fallback to local time if Intl timezone fails
  }
  return {
    dayOfWeek: date.getDay(),
    minutesOfDay: date.getHours() * 60 + date.getMinutes(),
  };
}

function parseDaysPart(daysPart: string): Set<number> | null {
  const days = new Set<number>();
  const tokens = daysPart
    .split(',')
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean);

  if (tokens.length === 0) return null;

  for (const token of tokens) {
    if (token.includes('-')) {
      const parts = token.split('-').map((p) => p.trim());
      if (parts.length !== 2) return null;
      const start = DAY_INDEX[parts[0]];
      const end = DAY_INDEX[parts[1]];
      if (start === undefined || end === undefined) return null;
      let curr = start;
      for (let i = 0; i < 7; i++) {
        days.add(curr);
        if (curr === end) break;
        curr = (curr + 1) % 7;
      }
    } else {
      const day = DAY_INDEX[token];
      if (day === undefined) return null;
      days.add(day);
    }
  }

  return days;
}

function parseTimeToken(token: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(token.trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h < 0 || h > 24 || m < 0 || m > 59) return null;
  if (h === 24 && m > 0) return null;
  return h * 60 + m;
}

function parseRangesPart(rangesPart: string): { isOff: boolean; ranges: TimeRange[] } | null {
  const trimmed = rangesPart.trim().toLowerCase();
  if (trimmed === 'off' || trimmed === 'closed') {
    return { isOff: true, ranges: [] };
  }

  const parts = trimmed.split(',').map((p) => p.trim()).filter(Boolean);
  if (parts.length === 0) return null;

  const ranges: TimeRange[] = [];
  for (const part of parts) {
    const bounds = part.split('-').map((b) => b.trim());
    if (bounds.length !== 2) return null;
    const startMinutes = parseTimeToken(bounds[0]);
    const endMinutes = parseTimeToken(bounds[1]);
    if (startMinutes === null || endMinutes === null) return null;
    if (endMinutes === startMinutes) return null;
    ranges.push({ startMinutes, endMinutes });
  }

  return { isOff: false, ranges };
}

function parseRule(ruleStr: string): ParsedRule | null {
  const trimmed = ruleStr.trim();
  if (!trimmed) return null;

  // Bail out conservatively on comments, public holidays, school holidays, month selectors, sunrise/sunset
  if (/["[\]]|\b(ph|sh|sunrise|sunset|dawn|dusk|open|easter)\b/i.test(trimmed)) {
    return null;
  }

  // Match optional day selector followed by time ranges or off/closed
  const ruleMatch = /^([a-z,\-\s]+?)\s+([0-9:,\-\s]+|off|closed)$/i.exec(trimmed);
  if (ruleMatch) {
    const days = parseDaysPart(ruleMatch[1]);
    const parsedRanges = parseRangesPart(ruleMatch[2]);
    if (!days || !parsedRanges) return null;
    return { days, isOff: parsedRanges.isOff, ranges: parsedRanges.ranges };
  }

  // Time ranges without days (applies to every day)
  const timeOnly = parseRangesPart(trimmed);
  if (timeOnly) {
    return {
      days: new Set([0, 1, 2, 3, 4, 5, 6]),
      isOff: timeOnly.isOff,
      ranges: timeOnly.ranges,
    };
  }

  return null;
}

function stripAccents(value: string): string {
  return value.normalize('NFD').replace(/\p{Diacritic}/gu, '');
}

/**
 * When a French schedule lists both "Collecte/dons" and "Boutique", prefer the Boutique segment.
 * Returns null if only collection/donation or online-sales sections are listed.
 */
function extractFrenchShopSegment(raw: string): string | null {
  const headerRegex =
    /(collecte\s*\/\s*dons\s+et\s+boutique|collecte\s+et\s+boutique|achats?\s+de\s+seconde\s+main|boutique|collecte\s*\/\s*dons|collecte|dons|vente\s+en\s+ligne)\s*:/gi;

  const matches = Array.from(raw.matchAll(headerRegex));
  if (matches.length === 0) {
    return raw;
  }

  const sections: { kind: string; body: string }[] = [];
  for (let i = 0; i < matches.length; i++) {
    const m = matches[i];
    const start = (m.index ?? 0) + m[0].length;
    const end = i + 1 < matches.length ? (matches[i + 1].index ?? raw.length) : raw.length;
    const kind = stripAccents(m[1]).toLowerCase().replace(/\s+/g, ' ').trim();
    const body = raw.slice(start, end).trim();
    sections.push({ kind, body });
  }

  const boutiqueSection = sections.find(
    (s) => s.kind === 'boutique' || s.kind.startsWith('achat')
  );
  if (boutiqueSection) {
    return boutiqueSection.body;
  }

  const combinedSection = sections.find((s) => s.kind.includes('et boutique'));
  if (combinedSection) {
    return combinedSection.body;
  }

  return null;
}

function formatHHMM(hourStr: string, minStr?: string): string | null {
  const h = Number(hourStr);
  const m = minStr ? Number(minStr) : 0;
  if (!Number.isInteger(h) || !Number.isInteger(m)) return null;
  if (h < 0 || h > 24 || m < 0 || m > 59) return null;
  if (h === 24 && m > 0) return null;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function normalizeFrenchTimesAndRanges(input: string): string | null {
  // Remove URLs and trailing punctuation
  let text = input.replace(/https?:\/\/\S+/gi, ' ').trim();
  // Normalize dashes and ampersands
  text = text.replace(/[–—]/g, '-').replace(/&/g, ' et ');

  // Normalize time expressions: 11h, 11h30, 11 h 30, 11:30 -> HH:MM
  let badTime = false;
  text = text.replace(
    /(^|[\s:,\-\/])(\d{1,2})\s*(?:h\s*(\d{2})?|:(\d{2}))(?=$|[\s:,\-\/.;])/gi,
    (_full, prefix: string, hStr: string, mH?: string, mColon?: string) => {
      const formatted = formatHHMM(hStr, mH ?? mColon);
      if (!formatted) {
        badTime = true;
        return _full;
      }
      return `${prefix}${formatted}`;
    }
  );
  if (badTime) return null;

  // Normalize time range patterns: [de[:]] HH:MM (a[:]|au|-|/) HH:MM -> HH:MM-HH:MM
  text = text.replace(
    /(?:\bde\b\s*:?\s*)?(\d{2}:\d{2})\s*(?:\ba\b\s*:?|\bau\b|-|\/)\s*(\d{2}:\d{2})/gi,
    '$1-$2'
  );

  return text;
}

function parseFrenchSchedule(openingHours: string): ParsedRule[] | null {
  const segment = extractFrenchShopSegment(openingHours);
  if (!segment) return null;

  const ascii = stripAccents(segment).toLowerCase();

  // Conservative bailout on ambiguous/conditional qualifiers or OSM unsupported selectors
  if (
    /["[\]]|\b(ph|sh|sunrise|sunset|dawn|dusk|easter|rendez[- ]vous|rdv|demande|sur deux|paire|impaire|hiver|ete|vacances|ferie|variable|selon|exceptionnel|suspendu|sauf)\b/i.test(
      ascii
    )
  ) {
    return null;
  }

  const normalized = normalizeFrenchTimesAndRanges(ascii);
  if (!normalized) return null;

  // Replace French day names with mo..su tokens
  const dayNamesPattern = Object.keys(FRENCH_DAY_TOKEN_TO_CODE).join('|');
  let tokenized = normalized.replace(
    new RegExp(`\\b(?:les?\\s+)?(${dayNamesPattern})\\b\\.?`, 'g'),
    (_full, word: string) => FRENCH_DAY_TOKEN_TO_CODE[word] ?? word
  );

  // Normalize French day range connectors: "du mo au sa", "mo au sa", "mo a sa" -> "mo-sa"
  tokenized = tokenized.replace(
    /\b(?:du\s+)?(mo|tu|we|th|fr|sa|su)\s*(?:au|a|-)\s*(mo|tu|we|th|fr|sa|su)\b/g,
    '$1-$2'
  );

  // Normalize "ferme" / "fermee" / "fermes" -> "off"
  tokenized = tokenized.replace(/\bferme(?:e|s|es)?\b/g, 'off');

  // Remove filler words "puis" / "ouverture" and trailing dots
  tokenized = tokenized.replace(/\bpuis\b/g, ',').replace(/\.+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!tokenized) return null;

  const hasAnyDay = /\b(mo|tu|we|th|fr|sa|su)\b/.test(tokenized);

  // Case 1: Time-only string (e.g. "10h à 20h" -> "10:00-20:00")
  if (!hasAnyDay) {
    const cleanedRanges = tokenized.replace(/\bet\b/g, ',').replace(/^[,\s]+|[,\s]+$/g, '');
    const parsedRanges = parseRangesPart(cleanedRanges);
    if (!parsedRanges || parsedRanges.isOff || parsedRanges.ranges.length === 0) {
      return null;
    }
    return [
      {
        days: new Set([0, 1, 2, 3, 4, 5, 6]),
        isOff: false,
        ranges: parsedRanges.ranges,
      },
    ];
  }

  // Case 2: Scan day-anchored clauses left to right
  // Tokenize into meaningful pieces: day selectors, off, time ranges, colons (outside HH:MM), separators
  const tokens = tokenized
    .replace(/([;,/])|(?<!\d):|:(?!\d)/g, (m) => ` ${m} `)
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  const isDayItem = (t: string) => /^(mo|tu|we|th|fr|sa|su)(?:-(mo|tu|we|th|fr|sa|su))?$/.test(t);
  const isRangeItem = (t: string) => /^\d{2}:\d{2}-\d{2}:\d{2}$/.test(t);
  const isSep = (t: string) => t === ',' || t === ';' || t === '/' || t === 'et' || t === '-';

  const rules: ParsedRule[] = [];
  let idx = 0;

  while (idx < tokens.length) {
    while (idx < tokens.length && isSep(tokens[idx])) {
      idx++;
    }
    if (idx >= tokens.length) break;

    // Handle "off (le) <day>" e.g. "Fermée le jeudi"
    if (tokens[idx] === 'off') {
      idx++;
      if (tokens[idx] === 'le' || tokens[idx] === 'la') idx++;
      const offDays: string[] = [];
      while (idx < tokens.length && (isDayItem(tokens[idx]) || tokens[idx] === ',' || tokens[idx] === 'et')) {
        if (isDayItem(tokens[idx])) {
          offDays.push(tokens[idx]);
        }
        idx++;
      }
      if (offDays.length === 0) return null;
      const daysSet = parseDaysPart(offDays.join(','));
      if (!daysSet) return null;
      rules.push({ days: daysSet, isOff: true, ranges: [] });
      continue;
    }

    // Collect day selector tokens
    const dayParts: string[] = [];
    while (idx < tokens.length) {
      const tok = tokens[idx];
      if (isDayItem(tok)) {
        dayParts.push(tok);
        idx++;
      } else if (
        (tok === ',' || tok === 'et') &&
        dayParts.length > 0 &&
        idx + 1 < tokens.length &&
        isDayItem(tokens[idx + 1])
      ) {
        idx++;
      } else {
        break;
      }
    }

    if (dayParts.length === 0) {
      return null;
    }

    const daysSet = parseDaysPart(dayParts.join(','));
    if (!daysSet) return null;

    let sawColon = false;
    while (idx < tokens.length && (tokens[idx] === ':' || tokens[idx] === ',')) {
      if (tokens[idx] === ':') sawColon = true;
      idx++;
    }

    // Check for explicit "off"
    if (idx < tokens.length && (tokens[idx] === 'off' || tokens[idx] === 'closed')) {
      rules.push({ days: daysSet, isOff: true, ranges: [] });
      idx++;
      continue;
    }

    // Collect one or more time ranges
    const rangeParts: string[] = [];
    while (idx < tokens.length) {
      const tok = tokens[idx];
      if (isRangeItem(tok)) {
        rangeParts.push(tok);
        idx++;
      } else if (
        (tok === ',' || tok === 'et') &&
        rangeParts.length > 0 &&
        idx + 1 < tokens.length &&
        isRangeItem(tokens[idx + 1])
      ) {
        idx++;
      } else {
        break;
      }
    }

    if (rangeParts.length === 0) {
      // In structured "lundi: 11h-19h, ..., dimanche:" lists, an empty trailing day means closed
      if (sawColon && (idx >= tokens.length || isDayItem(tokens[idx]))) {
        rules.push({ days: daysSet, isOff: true, ranges: [] });
        continue;
      }
      return null;
    }

    const parsedRanges = parseRangesPart(rangeParts.join(','));
    if (!parsedRanges || parsedRanges.ranges.length === 0) return null;

    rules.push({
      days: daysSet,
      isOff: false,
      ranges: parsedRanges.ranges,
    });
  }

  return rules.length > 0 ? rules : null;
}

/**
 * Conservative OSM + French opening_hours parser.
 * Never guesses when hours are null, empty, or contain unsupported syntax — returns 'unknown'.
 */
export function evaluateOpeningHours(
  openingHours: string | null | undefined,
  now: Date = new Date()
): OpenStatus {
  if (!openingHours) return 'unknown';
  const normalized = openingHours.trim();
  if (!normalized) return 'unknown';

  if (normalized === '24/7') return 'open';

  const rawRules = normalized.split(';').map((r) => r.trim()).filter(Boolean);
  let parsedRules: ParsedRule[] | null = null;

  if (rawRules.length > 0) {
    const osmRules: ParsedRule[] = [];
    let allOsmValid = true;
    for (const rawRule of rawRules) {
      const parsed = parseRule(rawRule);
      if (!parsed) {
        allOsmValid = false;
        break;
      }
      osmRules.push(parsed);
    }
    if (allOsmValid) {
      parsedRules = osmRules;
    }
  }

  if (!parsedRules) {
    parsedRules = parseFrenchSchedule(normalized);
  }

  if (!parsedRules || parsedRules.length === 0) {
    return 'unknown';
  }

  const { dayOfWeek, minutesOfDay } = getParisDateParts(now);
  const prevDayOfWeek = (dayOfWeek + 6) % 7;

  let matchedTodayRule: ParsedRule | null = null;
  for (const rule of parsedRules) {
    if (rule.days.has(dayOfWeek)) {
      matchedTodayRule = rule;
    }
  }

  let isOpen = false;
  if (matchedTodayRule) {
    if (matchedTodayRule.isOff) {
      isOpen = false;
    } else {
      isOpen = matchedTodayRule.ranges.some((range) => {
        if (range.endMinutes > range.startMinutes) {
          return minutesOfDay >= range.startMinutes && minutesOfDay < range.endMinutes;
        }
        // Overnight interval starting today (e.g. 20:00-02:00)
        return minutesOfDay >= range.startMinutes;
      });
    }
  }

  // Also check overnight ranges from yesterday that extend past midnight into today
  if (!isOpen) {
    let matchedPrevRule: ParsedRule | null = null;
    for (const rule of parsedRules) {
      if (rule.days.has(prevDayOfWeek)) {
        matchedPrevRule = rule;
      }
    }
    if (matchedPrevRule && !matchedPrevRule.isOff) {
      isOpen = matchedPrevRule.ranges.some(
        (range) => range.endMinutes < range.startMinutes && minutesOfDay < range.endMinutes
      );
    }
  }

  return isOpen ? 'open' : 'closed';
}

export function getOpenStatusLabel(status: OpenStatus): string {
  switch (status) {
    case 'open':
      return 'Ouvert';
    case 'closed':
      return 'Fermé';
    case 'unknown':
      return 'Horaires non vérifiés';
  }
}
