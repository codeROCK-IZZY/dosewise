// Evaluation: 2,000 simulated people over 60 days that include a clock change; half of them
// travel. Writes eval/reports/results.json and summary.md.
//
// Three ways to schedule reminders:
//   dosewise         src/core/schedule.ts
//   24-hour timers   each daily time converted to an instant once and repeated every 24 h
//                    (a repeating time-interval trigger); interval doses repeat every N h
//   calendar triggers every reminder a repeating wall-clock trigger in the device's current
//                    zone, including "every 8 hours" turned into three clock times; like iOS,
//                    a trigger whose time doesn't exist on a spring-forward day doesn't fire
//
// The checks are written separately from the scheduler: a daily reminder must fire at its
// clock time in the zone the person is in (or right after the gap, on a spring-forward day),
// an interval reminder must come exactly N hours after the previous one, and no two reminders
// of the same daily medicine may be closer than half their usual spacing.

import { mkdirSync, writeFileSync } from "node:fs";
import { naivePlan, plan } from "../src/core/notifications";
import { expand, expandAll, tzAt, type Dose, type Itinerary, type Medication } from "../src/core/schedule";
import { instantOf, ms, parseHHMM, wallAt } from "../src/core/time";

const ZONES = ["Europe/London", "America/New_York", "America/Los_Angeles", "Europe/Berlin", "Australia/Sydney", "America/Sao_Paulo", "Asia/Kolkata", "Asia/Tokyo"];
const DAILY = [["08:00"], ["08:00", "20:00"], ["07:30", "13:00", "19:30"], ["22:00"], ["02:30"], ["01:30", "13:30"]];

let seed = 20261216;
const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const pick = <T>(xs: T[]): T => xs[Math.floor(rand() * xs.length)]!;

interface Person {
  meds: Medication[];
  it: Itinerary;
  from: number;
  to: number;
}

function person(i: number): Person {
  // Windows that contain the northern spring or autumn change (southern zones change too).
  const from = rand() < 0.5 ? Date.UTC(2026, 2, 1) : Date.UTC(2026, 9, 1);
  const to = from + 60 * ms.DAY;
  const home = pick(ZONES);
  const it: Itinerary = [{ fromMs: from - 2 * ms.DAY, tz: home }];
  if (rand() < 0.5) {
    const away = pick(ZONES.filter((z) => z !== home));
    const leave = from + Math.floor(5 + rand() * 40) * ms.DAY + Math.floor(rand() * 24) * ms.HOUR;
    const back = leave + Math.floor(3 + rand() * 10) * ms.DAY;
    it.push({ fromMs: leave + 10 * ms.HOUR, tz: away }, { fromMs: back + 10 * ms.HOUR, tz: home });
  }
  const meds: Medication[] = [];
  const nDaily = 1 + Math.floor(rand() * 3);
  for (let k = 0; k < nDaily; k++) meds.push({ id: `p${i}d${k}`, name: "daily", dose: "1", schedule: { kind: "daily", times: pick(DAILY) } });
  if (rand() < 0.5) {
    const startLocal = instantOf(home, { ...wallAt(home, from), hh: 6, mm: 0 }).ms;
    meds.push({ id: `p${i}i`, name: "interval", dose: "1", schedule: { kind: "interval", everyHours: pick([6, 8, 12]), startMs: startLocal } });
  }
  return { meds, it, from, to };
}

// --- the two common approaches ----------------------------------------------------------

function timers(med: Medication, p: Person): Dose[] {
  const s = med.schedule;
  if (s.kind === "interval") return expand(med, p.it, p.from, p.to).doses;
  const home = p.it[0]!.tz;
  const out: Dose[] = [];
  for (const t of s.times) {
    const { hh, mm } = parseHHMM(t);
    let at = instantOf(home, { ...wallAt(home, p.from), hh, mm }).ms;
    for (; at < p.to; at += ms.DAY) if (at >= p.from) out.push({ medId: med.id, atMs: at, slot: t });
  }
  return out;
}

function calendar(med: Medication, p: Person): Dose[] {
  const s = med.schedule;
  let times: string[];
  if (s.kind === "daily") times = s.times;
  else {
    const home = p.it[0]!.tz;
    const w = wallAt(home, s.startMs);
    times = Array.from({ length: 24 / s.everyHours }, (_, k) => {
      const h = (w.hh + k * s.everyHours) % 24;
      return `${String(h).padStart(2, "0")}:${String(w.mm).padStart(2, "0")}`;
    });
  }
  // Floating wall-clock triggers: same as following the itinerary, minus the gap-day firings
  // and without any minimum-gap rule.
  const daily: Medication = { ...med, schedule: { kind: "daily", times, minGapHours: 0 } };
  const all = expand(daily, p.it, p.from, p.to).doses;
  const fired = all.filter((d) => !d.note?.startsWith("moved"));
  neverFired += all.length - fired.length;
  return fired;
}
let neverFired = 0;

// --- independent checks -----------------------------------------------------------------

interface Tally {
  dailyReminders: number;
  dailyWrongTime: number;
  dailyTooClose: number;
  intervalGaps: number;
  intervalWrongGap: number;
  maxGapErrorH: number;
}

function check(med: Medication, doses: Dose[], p: Person, t: Tally): void {
  const s = med.schedule;
  const sorted = [...doses].sort((a, b) => a.atMs - b.atMs);
  if (s.kind === "daily") {
    const minGap = (24 / s.times.length / 2) * ms.HOUR;
    for (let i = 0; i < sorted.length; i++) {
      const d = sorted[i]!;
      t.dailyReminders++;
      const tz = tzAt(p.it, d.atMs);
      const w = wallAt(tz, d.atMs);
      const local = `${String(w.hh).padStart(2, "0")}:${String(w.mm).padStart(2, "0")}`;
      const { hh, mm } = parseHHMM(d.slot);
      const gapShift = `${String(hh + 1).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
      if (local !== d.slot && local !== gapShift) t.dailyWrongTime++;
      if (i > 0 && d.atMs - sorted[i - 1]!.atMs < minGap) t.dailyTooClose++;
    }
  } else {
    for (let i = 1; i < sorted.length; i++) {
      t.intervalGaps++;
      const err = Math.abs(sorted[i]!.atMs - sorted[i - 1]!.atMs - s.everyHours * ms.HOUR) / ms.HOUR;
      if (err > 1 / 60) t.intervalWrongGap++;
      t.maxGapErrorH = Math.max(t.maxGapErrorH, err);
    }
  }
}

const quick = process.argv.includes("--quick");
const people = Array.from({ length: quick ? 400 : 2000 }, (_, i) => person(i));
const strategies = {
  dosewise: (m: Medication, p: Person) => expand(m, p.it, p.from, p.to).doses,
  "24-hour timers": timers,
  "calendar triggers": calendar,
} as const;

const scheduling: Record<string, Tally> = {};
for (const [name, fn] of Object.entries(strategies)) {
  const t: Tally = { dailyReminders: 0, dailyWrongTime: 0, dailyTooClose: 0, intervalGaps: 0, intervalWrongGap: 0, maxGapErrorH: 0 };
  for (const p of people) for (const m of p.meds) check(m, fn(m, p), p, t);
  scheduling[name] = t;
}

// --- the 64-notification limit ----------------------------------------------------------
// People with several medicines; the app is opened at random, every 1 to 7 days. A dose is
// reminded if a notification for it was pending when it fell due.

function coverage(planner: typeof plan, opens: (from: number, to: number) => number[]): { doses: number; reminded: number } {
  let doses = 0;
  let reminded = 0;
  for (let i = 0; i < (quick ? 60 : 300); i++) {
    const p = person(10_000 + i);
    while (p.meds.length < 5) p.meds.push({ id: `x${i}-${p.meds.length}`, name: "extra", dose: "1", schedule: { kind: "daily", times: pick(DAILY) } });
    const window = p.from + 14 * ms.DAY;
    const all = expandAll(p.meds, p.it, p.from, window).doses;
    const openings = opens(p.from, window);
    for (let k = 0; k < openings.length; k++) {
      const now = openings[k]!;
      const next = openings[k + 1] ?? window;
      const ahead = expandAll(p.meds, p.it, now, now + 30 * ms.DAY).doses;
      const pending = new Set(planner(ahead, now).notifications.filter((n) => n.kind === "dose").map((n) => Math.floor(n.atMs / 60_000)));
      for (const d of all) {
        if (d.atMs <= now || d.atMs > next) continue;
        doses++;
        if (pending.has(Math.floor(d.atMs / 60_000))) reminded++;
      }
    }
  }
  return { doses, reminded };
}

const opensEvery = (lo: number, hi: number) => (from: number, to: number) => {
  const out = [from];
  while (out[out.length - 1]! < to) out.push(out[out.length - 1]! + (lo + Math.floor(rand() * (hi - lo + 1))) * ms.DAY);
  return out;
};
const cap: Record<string, { doses: number; reminded: number }> = {};
for (const [label, lo, hi] of [["every 1 to 7 days", 1, 7], ["every 7 to 14 days", 7, 14]] as const) {
  cap[`schedule everything (OS keeps 64), app opened ${label}`] = coverage(naivePlan, opensEvery(lo, hi));
  cap[`dosewise planner, app opened ${label}`] = coverage(plan, opensEvery(lo, hi));
}

const results = { people: people.length, scheduling, calendar_reminders_that_never_fire: neverFired, notification_limit: cap };
mkdirSync("eval/reports", { recursive: true });
writeFileSync("eval/reports/results.json", JSON.stringify(results, null, 2) + "\n");
const pct = (a: number, b: number) => (b ? `${((100 * a) / b).toFixed(1)}%` : "0%");
const md = [
  "# Evaluation",
  "",
  `${people.length} people, 60 days spanning a clock change, half of them travelling.`,
  "",
  "| Scheduling | Daily reminders at the wrong local time | Daily reminders too close to the previous one | Interval gaps that aren't N hours | Worst interval error |",
  "|---|---|---|---|---|",
  ...Object.entries(scheduling).map(
    ([k, t]) => `| ${k} | ${pct(t.dailyWrongTime, t.dailyReminders)} (${t.dailyWrongTime.toLocaleString()}) | ${t.dailyTooClose} | ${pct(t.intervalWrongGap, t.intervalGaps)} | ${t.maxGapErrorH.toFixed(1)} h |`,
  ),
  "",
  `Calendar triggers also never fired ${neverFired} reminders whose time fell in a spring-forward gap.`,
  "",
  "| Notifications (5+ medicines, 14 days) | Doses with a reminder |",
  "|---|---|",
  ...Object.entries(cap).map(([k, c]) => `| ${k} | ${pct(c.reminded, c.doses)} of ${c.doses.toLocaleString()} |`),
  "",
];
writeFileSync("eval/reports/summary.md", md.join("\n"));
console.log(md.join("\n"));

if (process.argv.includes("--gate")) {
  const d = scheduling.dosewise!;
  if (d.dailyWrongTime || d.dailyTooClose || d.intervalWrongGap) {
    console.error("GATE FAILED: dosewise broke a scheduling requirement");
    process.exit(1);
  }
}
