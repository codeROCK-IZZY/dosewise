import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import type { Plan } from "./src/core/notifications";
import { expandAll, type Dose, type Medication } from "./src/core/schedule";
import { parseHHMM } from "./src/core/time";
import { reschedule } from "./src/reminders";
import { load, save, type Saved } from "./src/storage";

const C = { bg: "#FFFFFF", ink: "#1C2430", muted: "#5B6472", line: "#E3E6EA", accent: "#0F6E62", accentSoft: "#E6F2F0", due: "#8A4B00", dueSoft: "#FFF3E0" };
const DAY = 86_400_000;

const deviceZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

const demo: Medication[] = [
  { id: "m1", name: "Metformin", dose: "500 mg", schedule: { kind: "daily", times: ["08:00", "20:00"] } },
  { id: "m2", name: "Lisinopril", dose: "10 mg", schedule: { kind: "daily", times: ["08:00"] } },
  { id: "m3", name: "Amoxicillin", dose: "500 mg", schedule: { kind: "interval", everyHours: 8, startMs: todayAt(6) } },
];

function todayAt(h: number): number {
  const d = new Date();
  d.setHours(h, 0, 0, 0);
  return d.getTime();
}

const clock = (ms: number, tz: string) => new Intl.DateTimeFormat(undefined, { timeZone: tz, hour: "2-digit", minute: "2-digit" }).format(ms);

function describe(m: Medication): string {
  return m.schedule.kind === "daily"
    ? `${m.schedule.times.join(" and ")}, local time wherever you are`
    : `Every ${m.schedule.everyHours} hours of real time, even across clock changes`;
}

export default function App() {
  const [state, setState] = useState<Saved>({ meds: [], taken: {} });
  const [ready, setReady] = useState(false);
  const [planInfo, setPlanInfo] = useState<Plan | null>(null);
  const [adding, setAdding] = useState(false);
  const tz = deviceZone();

  useEffect(() => {
    load().then((s) => {
      setState(s.meds.length ? s : { meds: demo, taken: {} });
      setReady(true);
    });
  }, []);

  useEffect(() => {
    if (!ready) return;
    save(state);
    reschedule(state.meds, tz).then(setPlanInfo);
  }, [state, ready, tz]);

  const now = Date.now();
  const { doses } = useMemo(() => expandAll(state.meds, [{ fromMs: now - 2 * DAY, tz }], todayAt(0), todayAt(0) + DAY), [state.meds, tz]); // eslint-disable-line react-hooks/exhaustive-deps
  const names = new Map(state.meds.map((m) => [m.id, m]));
  const key = (d: Dose) => `${d.medId}@${d.atMs}`;
  const next = doses.find((d) => d.atMs > now && !state.taken[key(d)]);

  const toggle = useCallback((d: Dose) => {
    setState((s) => {
      const taken = { ...s.taken };
      if (taken[key(d)]) delete taken[key(d)];
      else taken[key(d)] = Date.now();
      return { ...s, taken };
    });
  }, []);

  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      <StatusBar style="dark" />
      <Text style={styles.date}>{new Intl.DateTimeFormat(undefined, { weekday: "long", day: "numeric", month: "long" }).format(now)}</Text>
      <Text style={styles.h1}>Today</Text>

      {next && (
        <View style={styles.next} accessibilityRole="summary">
          <Text style={styles.nextLabel}>Next</Text>
          <Text style={styles.nextTime}>{clock(next.atMs, tz)}</Text>
          <Text style={styles.nextMed}>
            {names.get(next.medId)?.name} {names.get(next.medId)?.dose}
          </Text>
        </View>
      )}

      <View style={styles.list}>
        {doses.map((d) => {
          const med = names.get(d.medId);
          const taken = Boolean(state.taken[key(d)]);
          const late = !taken && d.atMs < now;
          return (
            <Pressable key={key(d)} onPress={() => toggle(d)} style={styles.row} accessibilityRole="checkbox" accessibilityState={{ checked: taken }} accessibilityLabel={`${med?.name} at ${clock(d.atMs, tz)}`}>
              <Text style={[styles.time, late && { color: C.due }]}>{clock(d.atMs, tz)}</Text>
              <View style={{ flex: 1 }}>
                <Text style={styles.med}>
                  {med?.name} <Text style={styles.dose}>{med?.dose}</Text>
                </Text>
                {d.note && <Text style={styles.note}>{d.note}</Text>}
              </View>
              <View style={[styles.check, taken && styles.checkOn, late && styles.checkLate]}>
                <Text style={[styles.checkText, taken && { color: "#fff" }]}>{taken ? "Taken" : late ? "Missed?" : "Take"}</Text>
              </View>
            </Pressable>
          );
        })}
      </View>

      <View style={styles.zone}>
        <Text style={styles.h2}>You're in {(tz.split("/").pop() ?? tz).replace(/_/g, " ")}</Text>
        <Text style={styles.body}>
          Daily medicines follow the clock where you are: 08:00 stays 08:00 after a flight or a clock change. Interval medicines keep
          exact hours of real time, so their clock times shift instead.
        </Text>
        {planInfo && (
          <Text style={styles.small}>
            {planInfo.notifications.length} reminders scheduled
            {Number.isFinite(planInfo.coveredUntilMs) ? `, covering everything until ${new Date(planInfo.coveredUntilMs).toLocaleDateString()}` : ", covering the next 30 days"}.
          </Text>
        )}
      </View>

      <Text style={styles.h2}>Medicines</Text>
      {state.meds.map((m) => (
        <View key={m.id} style={styles.medRow}>
          <Text style={styles.med}>
            {m.name} <Text style={styles.dose}>{m.dose}</Text>
          </Text>
          <Text style={styles.small}>{describe(m)}</Text>
        </View>
      ))}
      {adding ? <AddMedicine onAdd={(m) => (setState((s) => ({ ...s, meds: [...s.meds, m] })), setAdding(false))} onCancel={() => setAdding(false)} /> : (
        <Pressable style={styles.button} onPress={() => setAdding(true)} accessibilityRole="button">
          <Text style={styles.buttonText}>Add a medicine</Text>
        </Pressable>
      )}
    </ScrollView>
  );
}

function AddMedicine({ onAdd, onCancel }: { onAdd: (m: Medication) => void; onCancel: () => void }) {
  const [name, setName] = useState("");
  const [dose, setDose] = useState("");
  const [kind, setKind] = useState<"daily" | "interval">("daily");
  const [times, setTimes] = useState("08:00");
  const [hours, setHours] = useState("8");
  const [error, setError] = useState("");

  const submit = () => {
    try {
      if (!name.trim()) throw new Error("Enter the medicine's name.");
      const id = `m${Date.now()}`;
      if (kind === "daily") {
        const list = times.split(/[ ,]+/).filter(Boolean);
        list.forEach(parseHHMM);
        if (!list.length) throw new Error("Enter at least one time, like 08:00.");
        onAdd({ id, name: name.trim(), dose: dose.trim(), schedule: { kind: "daily", times: list } });
      } else {
        const h = Number(hours);
        if (![4, 6, 8, 12, 24].includes(h)) throw new Error("Choose 4, 6, 8, 12 or 24 hours.");
        onAdd({ id, name: name.trim(), dose: dose.trim(), schedule: { kind: "interval", everyHours: h, startMs: Date.now() } });
      }
    } catch (e) {
      setError((e as Error).message.replace(/^time must be HH:MM, got /, "Use 24-hour times like 08:00, not "));
    }
  };

  return (
    <View style={styles.form}>
      <Text style={styles.label}>Name</Text>
      <TextInput placeholderTextColor="#8A93A0" style={styles.input} value={name} onChangeText={setName} placeholder="Ibuprofen" />
      <Text style={styles.label}>Dose</Text>
      <TextInput placeholderTextColor="#8A93A0" style={styles.input} value={dose} onChangeText={setDose} placeholder="200 mg" />
      <View style={styles.segment}>
        {(["daily", "interval"] as const).map((k) => (
          <Pressable key={k} onPress={() => setKind(k)} style={[styles.segmentItem, kind === k && styles.segmentOn]} accessibilityRole="radio" accessibilityState={{ selected: kind === k }}>
            <Text style={[styles.segmentText, kind === k && { color: "#fff" }]}>{k === "daily" ? "At set times" : "Every few hours"}</Text>
          </Pressable>
        ))}
      </View>
      {kind === "daily" ? (
        <>
          <Text style={styles.label}>Times (24-hour, separated by commas)</Text>
          <TextInput placeholderTextColor="#8A93A0" style={styles.input} value={times} onChangeText={setTimes} placeholder="08:00, 20:00" />
        </>
      ) : (
        <>
          <Text style={styles.label}>Every how many hours</Text>
          <TextInput placeholderTextColor="#8A93A0" style={styles.input} value={hours} onChangeText={setHours} keyboardType="number-pad" />
        </>
      )}
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <View style={{ flexDirection: "row", gap: 12 }}>
        <Pressable style={styles.button} onPress={submit} accessibilityRole="button">
          <Text style={styles.buttonText}>Save medicine</Text>
        </Pressable>
        <Pressable style={styles.buttonQuiet} onPress={onCancel} accessibilityRole="button">
          <Text style={styles.buttonQuietText}>Cancel</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: C.bg },
  content: { padding: 22, paddingTop: 56, maxWidth: 560, width: "100%", alignSelf: "center", gap: 14 },
  date: { color: C.muted, fontSize: 15 },
  h1: { color: C.ink, fontSize: 34, fontWeight: "700", marginTop: -8 },
  h2: { color: C.ink, fontSize: 19, fontWeight: "700", marginTop: 10 },
  next: { backgroundColor: C.accentSoft, borderRadius: 14, padding: 18 },
  nextLabel: { color: C.accent, fontWeight: "700", fontSize: 14 },
  nextTime: { color: C.ink, fontSize: 40, fontWeight: "700", letterSpacing: -1 },
  nextMed: { color: C.ink, fontSize: 17 },
  list: { borderTopWidth: 1, borderColor: C.line },
  row: { flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: 14, borderBottomWidth: 1, borderColor: C.line, minHeight: 56 },
  time: { width: 58, fontSize: 17, fontWeight: "600", color: C.ink, fontVariant: ["tabular-nums"] },
  med: { fontSize: 17, color: C.ink, fontWeight: "600" },
  dose: { fontWeight: "400", color: C.muted },
  note: { fontSize: 13, color: C.due, marginTop: 2 },
  check: { borderWidth: 1.5, borderColor: C.accent, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 7, minWidth: 84, alignItems: "center" },
  checkOn: { backgroundColor: C.accent },
  checkLate: { borderColor: C.due, backgroundColor: C.dueSoft },
  checkText: { color: C.accent, fontWeight: "600", fontSize: 14 },
  zone: { borderWidth: 1, borderColor: C.line, borderRadius: 14, padding: 16, gap: 6 },
  body: { color: C.ink, fontSize: 15, lineHeight: 22 },
  small: { color: C.muted, fontSize: 14, lineHeight: 20 },
  medRow: { paddingVertical: 8, borderBottomWidth: 1, borderColor: C.line },
  button: { backgroundColor: C.ink, borderRadius: 10, paddingVertical: 13, paddingHorizontal: 18, alignItems: "center", alignSelf: "flex-start" },
  buttonText: { color: "#fff", fontWeight: "600", fontSize: 16 },
  buttonQuiet: { paddingVertical: 13, paddingHorizontal: 12 },
  buttonQuietText: { color: C.ink, fontSize: 16 },
  form: { gap: 8, borderWidth: 1, borderColor: C.line, borderRadius: 14, padding: 16 },
  label: { color: C.ink, fontSize: 14, fontWeight: "600", marginTop: 4 },
  input: { borderWidth: 1, borderColor: "#C5CAD1", borderRadius: 8, padding: 11, fontSize: 16, color: C.ink },
  segment: { flexDirection: "row", gap: 8, marginTop: 8 },
  segmentItem: { borderWidth: 1, borderColor: C.ink, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 },
  segmentOn: { backgroundColor: C.ink },
  segmentText: { color: C.ink, fontSize: 14 },
  error: { color: "#B42318", fontSize: 14 },
});
