# 19 · Flexible weeks and the muscle map

**Type:** feature · **Size:** medium

## Why

- You train four times a week, but not always on the same days. Fixed weekdays plus one-off moves still mean deciding where each workout goes. You want "these four, whichever days I make it."
- You want to see, by program and by day, which muscles each workout trains and whether the week covers everything.

## What was built

### Flexible week (`routines.js`, `store.js`, `views/today.js`, `views/calendar.js`)

- `program.flex`, set with `store.setProgramFlex(id, bool)`, is stored like any program override. It isn't an "edit": `edited` is true only when the week or the name differs from the built-in.
- `weekSchedule` gives every day `{ plan: null, flex: true, note: 'Open' }`, and `programOrder(program)` is the workouts in week order.
- `flexWeek(state, ts)` returns `{ order, done, todo, planned, unplanned }`. Each logged session counts once against the order.
- `pickNext(state, candidates, now)` takes the first candidate unless it shares a main muscle with 3+ sets on both sides with your last workout from yesterday or today. In that case it takes the first one that doesn't, and returns a `hint`.
- In `todayPlan`, a day with a pinned plan uses it. Otherwise it's the pick, labelled "Up next" and never a rest day while workouts remain. When all are done it's "Rest up" until next week.
- `store.planDay(key, planId)` pins a workout to a date, and null clears it. It reuses `state.moves`, so it's this week only, and pinned days don't show the ↔ "moved" mark.
- UI: Setup → Program has a **Fixed days / Flexible** switch (not shown for rotations). Plans → schedule labels the weekday list as the order. Today shows the hint and "Flexible week · N of M done · still to do…". The week strip says "Open". The calendar has **Plan a workout here** and **Take it off this day**, and hides "Every {weekday}".

### Muscle map (`routines.js`, `charts.js`)

- `programColumns(state, program)` has one column per workout in the usual week. `weekColumns(state, ts, now)` covers a real week: logged days (from `muscleSets`), planned days still ahead, and a **To do** column for a flexible week's unplanned workouts.
- `muscleGrid(columns)` gives, per muscle, its cells, total, the number of days with 2+ sets, a status (good 10+, ok 6–9.9, low under 6), and `once`.
- `charts.muscleMap(columns, rows)` renders the grid with shaded cells and colour-coded totals, plus a legend and a "Under 6 / Only one day" line. It replaces the bar chart in Setup → Program, the program sheet and the plan editor, and adds a **Week of…** card to the calendar.

## Tests

`test/spec19.test.mjs` covers the flex order and fixed/flex switching, not being "edited", any-day next pick, out-of-order and once-only counting, a done week, the recovery skip and its hint, pinning, program columns and totals, and mixed week columns.
