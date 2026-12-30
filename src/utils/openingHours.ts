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

/**
 * Conservative OSM opening_hours parser.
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
  if (rawRules.length === 0) return 'unknown';

  const parsedRules: ParsedRule[] = [];
  for (const rawRule of rawRules) {
    const parsed = parseRule(rawRule);
    if (!parsed) {
      return 'unknown';
    }
    parsedRules.push(parsed);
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
