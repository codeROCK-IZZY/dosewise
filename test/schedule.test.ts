import { describe, expect, it } from "vitest";
import { naivePlan, plan } from "../src/core/notifications";
import { expand, expandAll, type Itinerary, type Medication } from "../src/core/schedule";
import { instantOf, ms, offsetAt, wallAt } from "../src/core/time";

const local = (tz: string, t: number) => {
  const w = wallAt(tz, t);
  return `${w.y}-${String(w.m).padStart(2, "0")}-${String(w.d).padStart(2, "0")} ${String(w.hh).padStart(2, "0")}:${String(w.mm).padStart(2, "0")}`;
};

describe("time zone arithmetic", () => {
  it("knows London's offsets", () => {
    expect(offsetAt("Europe/London", Date.UTC(2026, 0, 15))).toBe(0);
    expect(offsetAt("Europe/London", Date.UTC(2026, 6, 15))).toBe(60);
    expect(offsetAt("Asia/Kolkata", Date.UTC(2026, 6, 15))).toBe(330);
  });

  it("moves a time in the spring-forward gap forward by the gap", () => {
    const r = instantOf("Europe/London", { y: 2026, m: 3, d: 29, hh: 1, mm: 30 });
    expect(r.kind).toBe("gap");
    expect(local("Europe/London", r.ms)).toBe("2026-03-29 02:30");
  });

  it("takes the first of two occurrences when clocks go back", () => {
    const r = instantOf("Europe/London", { y: 2026, m: 10, d: 25, hh: 1, mm: 30 });
    expect(r.kind).toBe("overlap");
    expect(r.ms).toBe(Date.UTC(2026, 9, 25, 0, 30)); // 01:30 BST, not 01:30 GMT
  });
});

describe("schedules", () => {
  const london: Itinerary = [{ fromMs: Date.UTC(2026, 2, 1), tz: "Europe/London" }];
  const daily: Medication = { id: "d", name: "Daily", dose: "1", schedule: { kind: "daily", times: ["08:00", "20:00"] } };

  it("keeps daily doses at 08:00 and 20:00 local across the spring change", () => {
    const { doses } = expand(daily, london, Date.UTC(2026, 2, 27), Date.UTC(2026, 2, 31));
    expect(doses.map((d) => local("Europe/London", d.atMs).slice(11))).toEqual(Array(8).fill(0).map((_, i) => (i % 2 ? "20:00" : "08:00")));
  });

  it("keeps interval doses exactly N hours apart across the change", () => {
    const iv: Medication = { id: "i", name: "Every 8h", dose: "1", schedule: { kind: "interval", everyHours: 8, startMs: Date.UTC(2026, 2, 27, 6) } };
    const { doses } = expand(iv, london, Date.UTC(2026, 2, 27), Date.UTC(2026, 2, 31));
    for (let i = 1; i < doses.length; i++) expect(doses[i]!.atMs - doses[i - 1]!.atMs).toBe(8 * ms.HOUR);
    expect(local("Europe/London", doses.at(-1)!.atMs).slice(11)).not.toBe("06:00"); // clock times shifted by an hour
  });

  it("follows the person to New York and skips a dose that would come too soon", () => {
    const once: Medication = { id: "o", name: "Once", dose: "1", schedule: { kind: "daily", times: ["22:00"] } };
    // Fly London -> New York right after the 22:00 London dose; 22:00 New York comes 5 h later.
    const trip: Itinerary = [
      { fromMs: Date.UTC(2026, 5, 1), tz: "Europe/London" },
      { fromMs: Date.UTC(2026, 5, 10, 21, 30), tz: "America/New_York" },
    ];
    const { doses, skipped } = expand(once, trip, Date.UTC(2026, 5, 9), Date.UTC(2026, 5, 13));
    const ny = doses.filter((d) => d.atMs > Date.UTC(2026, 5, 10, 21, 30));
    expect(ny.every((d) => local("America/New_York", d.atMs).endsWith("22:00"))).toBe(true);
    expect(skipped).toHaveLength(1);
    expect(skipped[0]!.reason).toMatch(/h after the previous dose/);
  });
});

describe("notification planning", () => {
  const meds: Medication[] = Array.from({ length: 5 }, (_, i) => ({ id: `m${i}`, name: `M${i}`, dose: "1", schedule: { kind: "daily", times: ["08:00", "20:00"] } }));
  const home: Itinerary = [{ fromMs: 0, tz: "Europe/London" }];
  const now = Date.UTC(2026, 0, 10, 12);
  const { doses } = expandAll(meds, home, now, now + 30 * ms.DAY);

  it("merges doses due at the same minute, so 64 slots go much further", () => {
    const ours = plan(doses, now);
    const naive = naivePlan(doses, now);
    expect(ours.notifications.length).toBeLessThanOrEqual(64);
    expect(ours.coveredUntilMs).toBeGreaterThan(naive.coveredUntilMs + 20 * ms.DAY);
  });

  it("ends with an open-the-app reminder when it can't cover everything", () => {
    const many: Medication[] = Array.from({ length: 6 }, (_, i) => ({ id: `x${i}`, name: "x", dose: "1", schedule: { kind: "daily", times: [`0${i}:1${i}`, `1${i}:2${i}`] } }));
    const p = plan(expandAll(many, home, now, now + 30 * ms.DAY).doses, now);
    expect(p.notifications).toHaveLength(64);
    expect(p.notifications.at(-1)!.kind).toBe("open-the-app");
    expect(p.notifications.at(-1)!.atMs).toBeLessThan(p.coveredUntilMs);
  });
});
