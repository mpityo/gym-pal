# 18 · Programs, and weeks that bend

**Type:** feature · **Size:** medium-large

## Why

- The app had plans (single workouts) and one weekly schedule, picked with a "4 days / 3 days / Custom schedule" switch. There was no named program to choose, explain, or switch between, and no research-based alternatives.
- A workout scheduled for Thursday and done on Wednesday ticked Wednesday on the calendar, but Thursday still showed it as planned.
- There was no way to change one week without changing every week.

## What was built

### Programs (`data/programs.js`, `routines.js`, `store.js`)

- A program is `{ id, name, blurb, why[], week }` or `{ …, rotation: { plans, days } }`. Four are built in: **Chest & Arms Focus** (4 days, the spec-17 plans), **Chest & Arms Focus · 3 days** (new Focus A/B/C plans), **Balanced Upper/Lower** (new Upper 1/2 and Lower 1/2), and **Full Body · 3 days** (the existing A/B rotation). None trains Saturday.
- State: `programId`, `customPrograms` (edited built-ins and your own `g-…` programs), and `moves`. Defaults are in `defaultState()`. When `programId` is null, the program is derived from the legacy fields (`schedule`, then `prefs.mode`), so old saves and backups read the same. `migrate()` turns a spec-15 custom schedule into a program named "My schedule".
- `setScheduleDay(day, planId)` edits the active program's week. A built-in gets an override that **Reset its week** removes. A rotation (or a legacy schedule) becomes a new program of your own.
- `setProgram`, `createProgram(name, copyFrom)`, `renameProgram`, `deleteProgram` (falls back to the default), and `resetProgram`. `deletePlan` also clears that plan from program weeks and moves.

### One week, as it really stands: `weekView(state, ts)`

- The program's week with that week's `moves` applied, each day's sessions, and `doneOn`, the date a matching session was logged elsewhere in the week. Sessions match same-day first, and each session counts once.
- `todayPlan`, the Today week strip, `plannedFor` and `monthCalendar` all read it, so Today and the calendar can't disagree.

### Moves

- `moveWorkout(fromKey, toKey)` works within one Mon–Sun week. Moving onto a planned day swaps the two, and a day back on its usual plan drops its entry. Moves more than 8 weeks old are pruned.
- `moveTargets` offers only days from today on, never a day whose workout is already done.
- `resetWeekMoves(ts)` and `weekHasMoves(ts)`.

### UI

- **Setup → Program** card shows the current program, its week, "Why this works", Rename/Delete/Reset, the other programs (a detail sheet with workouts, weekly sets per muscle, and Switch), and **+ New program**. The old 4-day/3-day switch is gone, and that section is now "During a workout".
- **Setup → Plans** lists the program's plans plus your own. The schedule editor edits the program.
- **Calendar:** a faded dashed ✓ for done on another day, ↔ on both ends of a move, "Move {plan}, this week only", "Undo this week's moves", and "Every {weekday}".
- **Today:** the week strip shows "done Wed" and italic moved days. "Or pick another" lists the program's plans plus yours.
- The coach and Stats facts describe the program by name and week, and the Stats weekly target follows the program.

## Tests

`test/spec18.test.mjs`: built-in program integrity and volume, legacy mapping, the summary text, switching, editing and reset, rotation to custom, create/rename/delete, done-early counting and once-only matching, moves (follow-through, swaps, undo, week boundary, past days and done days), and a backup round-trip. `test/custom.test.mjs` was updated for the program model.

## Out of scope

Moving a workout across weeks, multi-week program phases (automatic switch after 8–12 weeks), and deload weeks.
