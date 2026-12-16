// Planning local notifications within the platform's limit.
//
// iOS keeps at most 64 pending local notifications per app and silently drops the rest. An
// app that schedules a month of reminders at once for someone on four medicines (8 doses a
// day) has reminders for the first 8 days. After that it says nothing, and nothing tells the
// user. Android allows more, but alarm managers on some devices drop far-future alarms too.
//
// The planner here:
// - merges doses due at the same minute into one notification ("Metformin, Lisinopril");
// - schedules only the soonest `limit` notifications;
// - reports the horizon, the instant up to which every dose has a reminder;
// - adds, if the horizon ends before the planning window does, a final notification that asks
//   the person to open the app so it can schedule the next batch.
//
// Re-planning runs every time the app opens or comes to the foreground.

import type { Dose } from "./schedule";

export const IOS_PENDING_LIMIT = 64;

export interface PlannedNotification {
  atMs: number;
  medIds: string[];
  kind: "dose" | "open-the-app";
}

export interface Plan {
  notifications: PlannedNotification[];
  coveredUntilMs: number; // every dose before this instant has a reminder
}

export function plan(doses: Dose[], nowMs: number, limit = IOS_PENDING_LIMIT): Plan {
  const byMinute = new Map<number, string[]>();
  for (const d of doses) {
    if (d.atMs <= nowMs) continue;
    const minute = Math.floor(d.atMs / 60_000) * 60_000;
    const list = byMinute.get(minute) ?? [];
    list.push(d.medId);
    byMinute.set(minute, list);
  }
  const groups = [...byMinute.entries()].sort((a, b) => a[0] - b[0]);
  if (groups.length <= limit) {
    return { notifications: groups.map(([atMs, medIds]) => ({ atMs, medIds, kind: "dose" })), coveredUntilMs: Number.POSITIVE_INFINITY };
  }
  const kept = groups.slice(0, limit - 1);
  const last = kept[kept.length - 1]!;
  const firstUncovered = groups[limit - 1]![0];
  const notifications: PlannedNotification[] = kept.map(([atMs, medIds]) => ({ atMs, medIds, kind: "dose" }));
  // Ask for the app to be opened soon after the last scheduled reminder, before the first
  // uncovered dose.
  notifications.push({ atMs: Math.min(last[0] + 60_000, firstUncovered - 60_000), medIds: [], kind: "open-the-app" });
  return { notifications, coveredUntilMs: firstUncovered };
}

/** The common approach, for comparison: schedule every dose separately and let the OS drop
 * whatever doesn't fit. */
export function naivePlan(doses: Dose[], nowMs: number, limit = IOS_PENDING_LIMIT): Plan {
  const upcoming = doses.filter((d) => d.atMs > nowMs).sort((a, b) => a.atMs - b.atMs);
  const kept = upcoming.slice(0, limit);
  return {
    notifications: kept.map((d) => ({ atMs: d.atMs, medIds: [d.medId], kind: "dose" })),
    coveredUntilMs: upcoming.length > limit ? upcoming[limit]!.atMs : Number.POSITIVE_INFINITY,
  };
}
