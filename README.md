# Dosewise: medication reminders that stay right when the clocks change

[![CI](https://github.com/codeROCK-IZZY/dosewise/actions/workflows/ci.yml/badge.svg)](https://github.com/codeROCK-IZZY/dosewise/actions/workflows/ci.yml)

A React Native (Expo) app for medication reminders, built around two facts most reminder apps get wrong:

1. **Daily and interval medicines need opposite behaviour.** "08:00 and 20:00" should follow the clock where you are: after a flight to Lisbon or a clock change, it's still 08:00. "Every 8 hours" (antibiotics, some pain relief) must keep 8 hours of *real* time, so its clock times shift instead. Apps that treat both the same way get one of them wrong.
2. **iOS keeps only 64 pending notifications per app** and silently drops the rest. Someone on five medicines who never opens the app stops getting reminders after about a week, and nothing tells them.

| Today | Adding a medicine |
|---|---|
| <img src="docs/images/today.png" width="300" alt="Today's doses with taken and upcoming"> | <img src="docs/images/add.png" width="300" alt="Medicine list and add form"> |

## Measured

2,000 simulated people over 60 days that include a clock change (in their hemisphere or their destination's), half of them travelling across time zones; 1 to 3 daily medicines each, half also on an every-6/8/12-hours medicine. The requirements are checked by separate code from the scheduler ([eval/run.ts](eval/run.ts)):

| Scheduling | Daily reminders at the wrong local time | Two doses of a daily medicine too close together | "Every N hours" gaps that aren't N hours |
|---|---|---|---|
| **Dosewise** | **0%** | **0** | **0%** |
| Repeating 24-hour timers | **20.6%** (82,706 reminders) | 0 | 0% |
| Repeating calendar triggers for everything | 0% | **492** | 0.9%, up to **11 hours** off |

Calendar triggers also *never fired* 233 reminders whose time fell in a spring-forward gap. That's what iOS does with a 02:30 trigger on the night 02:00 to 03:00 doesn't exist. Dosewise moves it to 03:30, following the same "compatible" rule as JavaScript's Temporal API.

**The 64-notification limit:** five or more medicines over 14 days, with the app opened at random intervals.

| | App opened every 1 to 7 days | Every 7 to 14 days |
|---|---|---|
| Schedule every dose (the OS keeps the first 64) | 98.1% of doses reminded | **74.5%** |
| Dosewise planner | 99.7% | **85.9%** |

The planner merges doses due at the same minute into one notification ("Metformin, Lisinopril"). It schedules the soonest 63, and uses the last slot to ask the person to open the app before the reminders run out. The 85.9% assumes nobody responds to that request, so it's a floor.

## How it works

- [time.ts](src/core/time.ts): time zone arithmetic on `Intl` alone. Wall time to instant uses "compatible" disambiguation: a time in a spring-forward gap moves forward by the gap, and a time in a fall-back overlap takes its first occurrence.
- [schedule.ts](src/core/schedule.ts): expands each medicine over an itinerary (where you are, when). Daily slots are placed on each zone's local calendar. Interval doses are `start + k × N hours`. A daily dose closer than half its usual spacing to the previous one is skipped and reported, not stacked. This happens when flying west makes 22:00 come round again after 5 hours.
- [notifications.ts](src/core/notifications.ts): the 64-slot planner.
- [App.tsx](App.tsx): the screens. Data is kept in SQLite's key-value store on phones and in localStorage on the web build. Reminders are rescheduled on every launch and every change.

The core has no React Native imports, so the scheduler and its evaluation run in plain Node.

```
npm install
npx expo start             # phone (Expo Go) or simulator
npm run export:web         # static web build in dist/
npm test                   # time zone edge cases, schedules, planner
npm run eval               # the tables above (about 8 minutes; --quick for a smaller run)
```

## Limitations

- This is a demonstration project, not a medical device. The minimum-gap rule is a sensible default, not clinical advice; a real app would let a pharmacist or clinician set it per medicine.
- The app follows the device's current time zone. It doesn't plan around a trip in advance.
- Taking, skipping and history are local to the device. There is no account or sync.
- The screenshots come from the web build. Notifications are scheduled only on iOS and Android.

## License

MIT
