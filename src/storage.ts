// Persistence: SQLite's key-value store on phones, localStorage on the web build.

import { Platform } from "react-native";
import type { Medication } from "./core/schedule";

const KEY = "dosewise:v1";

export interface Saved {
  meds: Medication[];
  taken: Record<string, number>; // `${medId}@${dueMs}` -> when it was marked taken
}

const empty: Saved = { meds: [], taken: {} };

export async function load(): Promise<Saved> {
  try {
    const raw = Platform.OS === "web" ? globalThis.localStorage?.getItem(KEY) : await (await import("expo-sqlite/kv-store")).default.getItem(KEY);
    return raw ? { ...empty, ...(JSON.parse(raw) as Saved) } : empty;
  } catch {
    return empty;
  }
}

export async function save(s: Saved): Promise<void> {
  const raw = JSON.stringify(s);
  if (Platform.OS === "web") globalThis.localStorage?.setItem(KEY, raw);
  else await (await import("expo-sqlite/kv-store")).default.setItem(KEY, raw);
}
