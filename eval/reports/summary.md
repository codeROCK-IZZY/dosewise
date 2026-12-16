# Evaluation

2000 people, 60 days spanning a clock change, half of them travelling.

| Scheduling | Daily reminders at the wrong local time | Daily reminders too close to the previous one | Interval gaps that aren't N hours | Worst interval error |
|---|---|---|---|---|
| dosewise | 0.0% (0) | 0 | 0.0% | 0.0 h |
| 24-hour timers | 20.6% (82,706) | 0 | 0.0% | 0.0 h |
| calendar triggers | 0.0% (0) | 492 | 0.9% | 11.0 h |

Calendar triggers also never fired 233 reminders whose time fell in a spring-forward gap.

| Notifications (5+ medicines, 14 days) | Doses with a reminder |
|---|---|
| schedule everything (OS keeps 64), app opened every 1 to 7 days | 98.1% of 37,903 |
| dosewise planner, app opened every 1 to 7 days | 99.7% of 37,902 |
| schedule everything (OS keeps 64), app opened every 7 to 14 days | 74.5% of 37,784 |
| dosewise planner, app opened every 7 to 14 days | 85.9% of 37,641 |
