# 17 · Cardio extras, a chest-and-arms plan, and a calendar

**Type:** feature · **Size:** medium

## Why

- The Stairmaster was added as a machine, but cardio only logged minutes and miles. A stair climber shows level, floors and steps; a treadmill shows incline; a bike or elliptical shows a level.
- The user wants to focus on chest and arms without neglecting anything. The old 4-day week gave chest 8 weekly sets, biceps and triceps 8.5, calves 4.5 and rear delts 5. Lower A felt light (four lifts) and nothing trained the lower back directly.
- There was no way to see the plan beyond this week, or past workouts laid out by date.

## What was built

### 1. Cardio extras (`metrics.js`, `views/sets.js`)

- `CARDIO_FIELDS` (miles, level, incline, floors, steps) and `cardioFields(ex)`. Each cardio exercise lists its fields in `ex.cardio`, and the default is miles + level (custom cardio too).
- `readSet` reads only the fields the exercise shows. A blank clears that field, and fields that aren't shown are left alone, so editing an old set never drops a number.
- `cardioText(set)` replaces four copies of the cardio label (workout, machines, history, sets) and shows every number a set holds.
- Live logging pre-fills level and incline from your last set. Floors and steps start blank.
- The cardio suggestion's "Last time" line includes the extras.

### 2. Plans (`data/plans.js`, `data/exercises.js`)

- New exercises: **Hip thrust** (plates, 10 lb step) and **Back extension (45°)** (bodyweight, 50% share), each with reference photos from free-exercise-db.
- Upper A: chest press 4 sets, cable fly added, pushdown and curl 3 sets.
- Upper B: incline press 4 sets, pec deck and rear-delt fly 3 sets, preacher curl and seated dip added, overhead extension 3 sets.
- Lower A: hip thrust, back extension and a 10-minute Stairmaster finisher added, leg extension 3 sets, leg-press calf raise 4 sets.
- Lower B: standing calf raise (4 sets) added.
- Weekly sets: chest 15, biceps 12.5, triceps 13.5, glutes 19, hamstrings 14.5, calves 9.5, rear delts 6, inner thighs 6, and everything else 9–12. Saturday stays off.

### 3. Calendar (`routines.js`, `views/calendar.js`)

- `plannedFor(state, ts)` and `monthCalendar(state, year, month, now)` are pure and use the same schedule source as `todayPlan`.
- Route `#/calendar[/YYYY-MM-DD]`, reached from Today's week strip and its **Calendar ›** link.
- The day card shows the logged session (which opens the History sheet), or the planned exercises with Start for today, plus **Every {weekday}** to change the weekly schedule.

## Tests

`test/spec17.test.mjs` covers field lists, parsing, edit preservation, labels, suggestion text, the plan contents and volume floor, the month grid shape, past vs planned days, agreement with `todayPlan`, custom schedules, and the 3-day rotation.

## Out of scope

One-off moves of a single date (for example, doing Thursday's workout on Wednesday this week only), calories, and a Stairmaster trend chart.
