// Dose schedules that stay right when the clocks change or the person travels.
//
// Two kinds of schedule need opposite behaviour, and treating them alike is the classic bug:
//
// - "Daily at 08:00 and 20:00" (most tablets) follows the wall clock where you are. After a
//   flight to Lisbon, 08:00 means 08:00 in Lisbon, and after the clocks go forward it is still
//   08:00.
// - "Every 8 hours" (antibiotics, some pain relief) follows real time. The gap is 8 hours of
//   elapsed time whatever the clocks do, so 06:00/14:00/22:00 becomes 07:00/15:00/23:00 in
//   summer time, and shifts again when you fly.
//
// One safety rule covers travel: a daily dose is never scheduled less than `minGapHours` after
// the previous dose of the same medication (flying west can make "08:00" come round again
// after a few hours). It is skipped and reported instead.

import { instantOf, ms, nextDate, parseHHMM, wallAt } from "./time";

export type Schedule = { kind: "daily"; times: string[]; minGapHours?: number } | { kind: "interval"; everyHours: number; startMs: number };

export interface Medication {
  id: string;
  name: string;
  dose: string;
  schedule: Schedule;
}

/** Where the person is: a list of (from instant, time zone), sorted by time. */
export type Itinerary = { fromMs: number; tz: string }[];

export interface Dose {
  medId: string;
  atMs: number;
  slot: string; // "08:00" for daily, "every 8h" for interval
  note?: "moved forward by a clock change" | "first of two occurrences (clocks went back)";
}

export interface Skipped {
  medId: string;
  wouldBeMs: number;
  reason: string;
}

export function tzAt(it: Itinerary, t: number): string {
  let tz = it[0]!.tz;
  for (const seg of it) if (seg.fromMs <= t) tz = seg.tz;
  return tz;
}

export function expand(med: Medication, it: Itinerary, fromMs: number, toMs: number): { doses: Dose[]; skipped: Skipped[] } {
  const s = med.schedule;
  if (s.kind === "interval") {
    const step = s.everyHours * ms.HOUR;
    const doses: Dose[] = [];
    let t = s.startMs + Math.max(0, Math.ceil((fromMs - s.startMs) / step)) * step;
    for (; t < toMs; t += step) doses.push({ medId: med.id, atMs: t, slot: `every ${s.everyHours}h` });
    return { doses, skipped: [] };
  }
  const times = s.times.map(parseHHMM).sort((a, b) => a.hh * 60 + a.mm - (b.hh * 60 + b.mm));
  const minGap = (s.minGapHours ?? defaultMinGap(times.length)) * ms.HOUR;
  const candidates: Dose[] = [];
  // Walk each itinerary segment's local calendar days and keep the slots that fall inside it.
  const bounds = [...it.map((x) => x.fromMs), toMs];
  for (let i = 0; i < it.length; i++) {
    const segFrom = Math.max(fromMs, bounds[i]!);
    const segTo = Math.min(toMs, bounds[i + 1]!);
    if (segFrom >= segTo) continue;
    const tz = it[i]!.tz;
    let date: { y: number; m: number; d: number } = wallAt(tz, segFrom - ms.DAY);
    for (let guard = 0; guard < 400; guard++) {
      let pastEnd = true;
      for (const { hh, mm } of times) {
        const { ms: at, kind } = instantOf(tz, { ...date, hh, mm });
        if (at < segTo) pastEnd = false;
        if (at >= segFrom && at < segTo) {
          const slot = `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
          const note = kind === "gap" ? "moved forward by a clock change" : kind === "overlap" ? "first of two occurrences (clocks went back)" : undefined;
          candidates.push(note ? { medId: med.id, atMs: at, slot, note } : { medId: med.id, atMs: at, slot });
        }
      }
      if (pastEnd) break;
      date = nextDate(date);
    }
  }
  candidates.sort((a, b) => a.atMs - b.atMs);
  const doses: Dose[] = [];
  const skipped: Skipped[] = [];
  for (const c of candidates) {
    const prev = doses[doses.length - 1];
    if (prev && c.atMs - prev.atMs < minGap) {
      skipped.push({ medId: med.id, wouldBeMs: c.atMs, reason: `only ${((c.atMs - prev.atMs) / ms.HOUR).toFixed(1)} h after the previous dose` });
      continue;
    }
    doses.push(c);
  }
  return { doses, skipped };
}

/** Half the usual spacing: 12 h apart -> at least 6 h; once a day -> at least 12 h. */
function defaultMinGap(perDay: number): number {
  return 24 / Math.max(1, perDay) / 2;
}

export function expandAll(meds: Medication[], it: Itinerary, fromMs: number, toMs: number): { doses: Dose[]; skipped: Skipped[] } {
  const doses: Dose[] = [];
  const skipped: Skipped[] = [];
  for (const m of meds) {
    const r = expand(m, it, fromMs, toMs);
    doses.push(...r.doses);
    skipped.push(...r.skipped);
  }
  doses.sort((a, b) => a.atMs - b.atMs);
  return { doses, skipped };
}
