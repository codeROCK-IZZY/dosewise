// Turns the planner's output into OS notifications. Called whenever the app opens or the
// medicine list changes; everything previously scheduled is replaced.

import { Platform } from "react-native";
import { plan, type Plan } from "./core/notifications";
import { expandAll, type Itinerary, type Medication } from "./core/schedule";

const DAY = 86_400_000;

export async function reschedule(meds: Medication[], tz: string, now = Date.now()): Promise<Plan> {
  const it: Itinerary = [{ fromMs: now - 2 * DAY, tz }];
  const { doses } = expandAll(meds, it, now, now + 30 * DAY);
  const p = plan(doses, now);
  if (Platform.OS === "web") return p;
  const N = await import("expo-notifications");
  const { granted } = await N.requestPermissionsAsync();
  if (!granted) return p;
  await N.cancelAllScheduledNotificationsAsync();
  const names = new Map(meds.map((m) => [m.id, `${m.name} ${m.dose}`]));
  for (const n of p.notifications) {
    await N.scheduleNotificationAsync({
      content:
        n.kind === "dose"
          ? { title: "Time for your medicine", body: n.medIds.map((id) => names.get(id)).join(", ") }
          : { title: "Open Dosewise", body: "Open the app so it can schedule your next reminders." },
      trigger: { type: N.SchedulableTriggerInputTypes.DATE, date: new Date(n.atMs) },
    });
  }
  return p;
}
