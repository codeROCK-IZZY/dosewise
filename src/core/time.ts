// Time zone arithmetic on top of Intl, with no libraries.
//
// The hard part of a reminder app is turning "08:00 in Europe/London on 29 March" into an
// instant. On that date, 01:00–01:59 doesn't exist (clocks jump forward). On 25 October,
// 01:00–01:59 happens twice. The rule used here is the one JavaScript's Temporal API calls
// "compatible": a time in the gap moves forward by the length of the gap, and a time in the
// overlap takes its first occurrence.

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

const formatters = new Map<string, Intl.DateTimeFormat>();

function fmt(tz: string): Intl.DateTimeFormat {
  let f = formatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    formatters.set(tz, f);
  }
  return f;
}

export interface Wall {
  y: number;
  m: number; // 1-12
  d: number;
  hh: number;
  mm: number;
}

/** Local wall-clock fields of an instant in a time zone. */
export function wallAt(tz: string, ms: number): Wall {
  const p: Record<string, number> = {};
  for (const part of fmt(tz).formatToParts(new Date(ms))) if (part.type !== "literal") p[part.type] = Number(part.value);
  return { y: p.year!, m: p.month!, d: p.day!, hh: p.hour!, mm: p.minute! };
}

/** UTC offset in minutes of a time zone at an instant (London in summer: +60). */
export function offsetAt(tz: string, ms: number): number {
  const w = wallAt(tz, ms);
  const asUtc = Date.UTC(w.y, w.m - 1, w.d, w.hh, w.mm);
  return Math.round((asUtc - Math.floor(ms / MIN) * MIN) / MIN);
}

export type Disambiguation = "normal" | "gap" | "overlap";

/** The instant a wall-clock time happens in a time zone ("compatible" disambiguation). */
export function instantOf(tz: string, w: Wall): { ms: number; kind: Disambiguation } {
  const naive = Date.UTC(w.y, w.m - 1, w.d, w.hh, w.mm);
  const before = offsetAt(tz, naive - DAY);
  const after = offsetAt(tz, naive + DAY);
  const valid = [...new Set([before, after])].map((o) => naive - o * MIN).filter((ms) => offsetAt(tz, ms) === Math.round((naive - ms) / MIN));
  if (valid.length === 2) return { ms: Math.min(...valid), kind: "overlap" };
  if (valid.length === 1) return { ms: valid[0]!, kind: "normal" };
  // In the gap: shift forward by the gap's length, i.e. use the offset from before the change.
  return { ms: naive - before * MIN, kind: "gap" };
}

/** Next calendar date. */
export function nextDate(w: Pick<Wall, "y" | "m" | "d">): Pick<Wall, "y" | "m" | "d"> {
  const t = new Date(Date.UTC(w.y, w.m - 1, w.d) + DAY);
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
}

export function parseHHMM(s: string): { hh: number; mm: number } {
  const m = /^(\d{1,2}):(\d{2})$/.exec(s.trim());
  if (!m) throw new Error(`time must be HH:MM, got ${s}`);
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (hh > 23 || mm > 59) throw new Error(`time out of range: ${s}`);
  return { hh, mm };
}

export const ms = { MIN, HOUR, DAY };
