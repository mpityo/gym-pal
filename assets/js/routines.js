/**
 * Plans and the weekly schedule as data (spec 15). Pure: takes the state,
 * never touches storage or the DOM, so it is tested in Node and shared by
 * store.js and the views.
 *
 *   state.customPlans  planId -> { id, name, tint, items: [...] }. A built-in id
 *                      here overrides that built-in plan; ids 'p-…' are plans
 *                      you created.
 *   state.schedule     legacy (before spec 18): null = the built-in WEEK; else
 *                      { 0..6: planId | null } keyed by Date.getDay(). Only read
 *                      when state.programId is not set; store.migrate turns
 *                      it into a program.
 *
 * Programs (spec 18):
 *   state.programId       the program you are on (null = derive from the
 *                         legacy fields: schedule, then prefs.mode).
 *   state.customPrograms  programId -> { id, name, week, ... }. A built-in id
 *                         here overrides that program's week; ids 'g-…' are
 *                         programs you made.
 *   state.moves           'YYYY-MM-DD' -> planId | null: one date changed for
 *                         that week only ("do Thursday's workout on Wednesday").
 */
import { PLANS, PLAN_BY_ID, WEEK } from './data/plans.js';
import { PROGRAMS, PROGRAM_BY_ID } from './data/programs.js';
import { exercise, MUSCLE_ORDER, MUSCLES } from './data/exercises.js';
import { muscleSets } from './metrics.js';

const LABELS = { 1: 'Mon', 2: 'Tue', 3: 'Wed', 4: 'Thu', 5: 'Fri', 6: 'Sat', 0: 'Sun' };
const MONDAY_FIRST = [1, 2, 3, 4, 5, 6, 0];

/** Your version of a plan if you have one, else the built-in, else null. */
export function getPlanFrom(state, id) {
  if (!id) return null;
  return state?.customPlans?.[id] ?? PLAN_BY_ID[id] ?? null;
}

/** Built-in plans (your edits applied) followed by the plans you created. */
export function allPlansFrom(state) {
  const custom = state?.customPlans ?? {};
  const builtIn = PLANS.map((p) => (custom[p.id] ? { ...p, ...custom[p.id], builtIn: true, edited: true } : { ...p, builtIn: true }));
  const mine = Object.values(custom).filter((p) => p && !PLAN_BY_ID[p.id]);
  return [...builtIn, ...mine];
}

export function isBuiltInPlan(id) {
  return !!PLAN_BY_ID[id];
}

// ── Programs (spec 18) ───────────────────────────────────────────────────

/** Your version of a program if you have one, else the built-in, else null. */
export function getProgramFrom(state, id) {
  if (!id) return null;
  const base = PROGRAM_BY_ID[id];
  const mine = state?.customPrograms?.[id];
  if (base && mine) {
    // Flexible days alone is a setting, not an edit (spec 19).
    const edited = (mine.week && JSON.stringify(mine.week) !== JSON.stringify(base.week)) || (mine.name && mine.name !== base.name) || undefined;
    return { ...base, ...mine, builtIn: true, edited };
  }
  if (base) return { ...base, builtIn: true };
  return mine ? { ...mine, builtIn: false } : null;
}

/** Built-in programs (your edits applied) followed by the ones you made. */
export function allProgramsFrom(state) {
  const mine = Object.values(state?.customPrograms ?? {}).filter((p) => p && !PROGRAM_BY_ID[p.id]);
  return [...PROGRAMS.map((p) => getProgramFrom(state, p.id)), ...mine.map((p) => ({ ...p, builtIn: false }))];
}

export function isBuiltInProgram(id) {
  return !!PROGRAM_BY_ID[id];
}

/**
 * The program in use. Saves from before programs have no programId: a
 * custom schedule reads as "My schedule", else the 4-day/3-day switch picks
 * the matching built-in.
 */
export function activeProgram(state) {
  const p = getProgramFrom(state, state?.programId);
  if (p) return p;
  if (state?.schedule) return { id: null, name: 'My schedule', week: { ...state.schedule }, builtIn: false, legacy: true };
  return getProgramFrom(state, state?.prefs?.mode === '3day' ? 'full-body-3' : 'chest-arms-4');
}

/** The rotation of the active program ({ plans, days }), or null for a fixed week. */
export function rotationOf(state) {
  return activeProgram(state)?.rotation ?? null;
}

/** Plan ids a program uses, in week order, without repeats. */
export function programPlanIds(program) {
  if (!program) return [];
  if (program.rotation) return [...new Set(program.rotation.plans)];
  return [...new Set(MONDAY_FIRST.map((d) => program.week?.[d]).filter(Boolean))];
}

/** The plans one week of a program runs, repeats included (for weekly sets). */
export function programWeekPlans(state, program = activeProgram(state)) {
  if (!program) return [];
  if (program.rotation) {
    const { plans, days } = program.rotation;
    return days.map((_, i) => getPlanFrom(state, plans[i % plans.length])).filter(Boolean);
  }
  return MONDAY_FIRST.map((d) => program.week?.[d]).filter(Boolean).map((id) => getPlanFrom(state, id)).filter(Boolean);
}

/** "Mon Upper A, Tue Lower A, Thu Upper B, Fri Lower B" / "Mon/Wed/Fri alternating Full body A and B". */
export function programSummary(state, program = activeProgram(state)) {
  if (!program) return '';
  if (program.rotation) {
    return `${program.rotation.days.map((d) => LABELS[d]).join('/')} alternating ${program.rotation.plans.map((id) => getPlanFrom(state, id)?.name ?? id).join(' and ')}`;
  }
  return MONDAY_FIRST.filter((d) => program.week?.[d]).map((d) => `${LABELS[d]} ${getPlanFrom(state, program.week[d])?.name ?? '?'}`).join(', ');
}

/**
 * The usual week as [{ day, label, plan, note }], Monday first, from the
 * active program. A rotation program has no fixed plan per day: its
 * training days have plan null and rotation: true.
 */
export function weekSchedule(state) {
  const program = activeProgram(state);
  if (program?.rotation) {
    return MONDAY_FIRST.map((day) => ({ day, label: LABELS[day], plan: null, rotation: program.rotation.days.includes(day), note: program.rotation.days.includes(day) ? undefined : 'Rest' }));
  }
  // Flexible week (spec 19): no day owns a workout until you plan one there.
  if (program?.flex) return MONDAY_FIRST.map((day) => ({ day, label: LABELS[day], plan: null, flex: true, note: 'Open' }));
  // The untouched built-in 4-day week keeps its rest-day notes.
  if (program?.id === 'chest-arms-4' && !program.edited) return WEEK;
  return MONDAY_FIRST.map((day) => {
    const id = program?.week?.[day];
    const plan = id && getPlanFrom(state, id) ? id : null;
    return { day, label: LABELS[day], plan, note: plan ? undefined : 'Rest' };
  });
}

/**
 * Weekly sets per muscle if each plan in `plans` is done once, in full:
 * primary muscles count 1 per set, helping muscles ½ (same rule as
 * metrics.muscleSets). Cardio is skipped.
 */
export function plannedMuscleSets(plans) {
  const out = Object.fromEntries(MUSCLE_ORDER.map((m) => [m, 0]));
  for (const plan of plans ?? []) {
    for (const it of plan?.items ?? []) {
      const ex = exercise(it.ex);
      if (!ex || ex.track === 'cardio') continue;
      const n = Number(it.sets) || 0;
      for (const m of ex.muscles.primary) if (m in out) out[m] += n;
      for (const m of ex.muscles.secondary) if (m in out) out[m] += n * 0.5;
    }
  }
  return out;
}

/** A plan item's plain copy (drops swappedFrom/autoSwap/unavailable markers). */
export function cleanItem(it) {
  const { swappedFrom, autoSwap, unavailable, ...rest } = it;
  for (const k of Object.keys(rest)) if (rest[k] === undefined) delete rest[k];
  return JSON.parse(JSON.stringify(rest));
}

/** The target an exercise gets when it is added to a plan or a workout by hand. */
export function defaultPlanItem(exId) {
  const ex = exercise(exId);
  if (!ex) return null;
  return ex.track === 'cardio'
    ? { ex: exId, sets: 1, minutes: 10 }
    : ex.track === 'time'
      ? { ex: exId, sets: 3, secs: [30, 60], rest: 60 }
      : { ex: exId, sets: 3, reps: [8, 12], rest: 90 };
}

const MUSCLE_WORDS = [
  ['chest', ['chest', 'pec']],
  ['back', ['lat', 'back']],
  ['upperBack', ['upper back', 'rhomboid', 'trap', 'mid back']],
  ['shoulders', ['shoulder', 'delt', 'front delt', 'side delt']],
  ['rearDelts', ['rear delt', 'rear shoulder', 'posterior delt']],
  ['biceps', ['bicep']],
  ['triceps', ['tricep']],
  ['quads', ['quad']],
  ['hamstrings', ['hamstring']],
  ['glutes', ['glute']],
  ['calves', ['calf', 'calves']],
  ['adductors', ['adductor', 'inner thigh']],
  ['abs', ['abs', 'abdominal', 'core', 'oblique']],
];

/**
 * Muscle ids named in free text such as Claude's "Chest, front delts,
 * triceps" — the first one or two as primary, the rest as secondary.
 * Unknown words are ignored.
 */
export function musclesFromText(text) {
  const parts = String(text ?? '').toLowerCase().split(/[,;/&]| and /).map((x) => x.trim()).filter(Boolean);
  const found = [];
  for (const part of parts) {
    // "rear delt" must win over "delt", "upper back" over "back".
    const hit = [...MUSCLE_WORDS].sort((a, b) => Math.max(...b[1].map((w) => w.length)) - Math.max(...a[1].map((w) => w.length)))
      .find(([, words]) => words.some((w) => part.includes(w)));
    if (hit && !found.includes(hit[0])) found.push(hit[0]);
  }
  return { primary: found.slice(0, 1), secondary: found.slice(1) };
}

// ── Calendar (spec 17) ───────────────────────────────────────────────────

const pad2 = (n) => String(n).padStart(2, '0');
const keyOf = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

/** Local midnight on the Monday of the week containing ts. */
export function mondayOf(ts) {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.getTime();
}

const plusDays = (ts, n) => {
  const d = new Date(ts);
  d.setDate(d.getDate() + n);
  return d.getTime();
};

/**
 * One week (the one containing ts) as it really stands, Monday first:
 *   { key, ts, day, label, plan, moved, rotation, note, sessions, doneOn }
 * - plan: the usual week with this week's moves applied (state.moves).
 * - sessions: what you logged that day.
 * - doneOn: for a planned day with no matching session that day, the date a
 *   session of the same plan was logged elsewhere in the week (done early,
 *   or late). Each session counts once.
 * Today's screen, the week strip and the calendar all read this.
 */
export function weekView(state, ts) {
  const start = mondayOf(ts);
  const base = weekSchedule(state);
  const moves = rotationOf(state) ? {} : state?.moves ?? {};
  const days = MONDAY_FIRST.map((day, i) => {
    const dts = plusDays(start, i);
    const key = keyOf(new Date(dts));
    const usual = base.find((d) => d.day === day);
    const moved = Object.prototype.hasOwnProperty.call(moves, key) && (moves[key] === null || !!getPlanFrom(state, moves[key]));
    const plan = moved ? moves[key] : usual?.plan ?? null;
    return { key, ts: dts, day, label: LABELS[day], plan, moved, rotation: !!usual?.rotation, flex: !!usual?.flex, note: plan ? undefined : usual?.rotation ? undefined : moved ? 'Rest — workout moved this week' : usual?.note ?? 'Rest', sessions: [], doneOn: null };
  });
  const end = plusDays(start, 7);
  const weekSessions = (state?.sessions ?? []).filter((s) => s.startedAt >= start && s.startedAt < end).sort((a, b) => a.startedAt - b.startedAt);
  for (const s of weekSessions) {
    const d = days.find((x) => x.key === keyOf(new Date(s.startedAt)));
    if (d) d.sessions.push({ id: s.id, name: s.name, planId: s.planId ?? null, tint: getPlanFrom(state, s.planId)?.tint ?? null });
  }
  // Match sessions to planned days: same day first, then anywhere in the week.
  const used = new Set();
  for (const d of days) {
    const hit = d.plan && d.sessions.find((s) => s.planId === d.plan && !used.has(s.id));
    if (hit) used.add(hit.id);
  }
  for (const d of days) {
    if (!d.plan || d.sessions.some((s) => s.planId === d.plan)) continue;
    const other = weekSessions.find((s) => s.planId === d.plan && !used.has(s.id));
    if (other) {
      used.add(other.id);
      d.doneOn = keyOf(new Date(other.startedAt));
    }
  }
  return days;
}

/**
 * What a date has planned: { planId, name, tint, moved, doneOn } or null for
 * a rest day. A rotation day gives { planId: null, name: 'Full body' } since
 * which workout comes next depends on what you did last (Today decides).
 */
export function plannedFor(state, ts) {
  return plannedFromDay(state, weekView(state, ts).find((x) => x.key === keyOf(new Date(ts))));
}

function plannedFromDay(state, d) {
  if (!d) return null;
  if (d.rotation) {
    const rot = rotationOf(state);
    const names = rot.plans.map((id) => getPlanFrom(state, id)?.name ?? id);
    const name = names.every((n) => n.startsWith('Full body')) ? 'Full body' : names.join(' / ');
    return { planId: null, name, tint: getPlanFrom(state, rot.plans[0])?.tint ?? 'teal', moved: false, doneOn: null };
  }
  const plan = d.plan ? getPlanFrom(state, d.plan) : null;
  return plan ? { planId: plan.id, name: plan.name, tint: plan.tint ?? 'blue', moved: d.moved, doneOn: d.doneOn } : null;
}

/**
 * Where a planned workout can move this week: the other days from today to
 * Sunday. [{ key, ts, label, plan }]. Moving onto a day with a plan swaps
 * the two.
 */
export function moveTargets(state, fromTs, now = Date.now()) {
  const todayKey = keyOf(new Date(now));
  const fromKey = keyOf(new Date(fromTs));
  // A day whose workout is already logged cannot be swapped away.
  const done = (d) => d.plan && (d.sessions.some((s) => s.planId === d.plan) || d.doneOn);
  return weekView(state, fromTs).filter((d) => d.key !== fromKey && d.key >= todayKey && !done(d)).map((d) => ({ key: d.key, ts: d.ts, label: d.label, plan: d.plan }));
}

/**
 * A month as Monday-first weeks of 7 days, padded with the days of the
 * months either side:
 *   { key: 'YYYY-MM-DD', ts, date, inMonth, isToday, isPast,
 *     sessions: [{ id, name, planId, tint }], planned }
 * `planned` (see plannedFor) is set for today and later only: past days show
 * what you did. month is 0–11.
 */
export function monthCalendar(state, year, month, now = Date.now()) {
  const todayKey = keyOf(new Date(now));
  const first = new Date(year, month, 1);
  let cursor = mondayOf(first.getTime());
  const weeks = [];
  do {
    const view = weekView(state, cursor);
    weeks.push(view.map((d) => {
      const date = new Date(d.ts);
      const planned = d.key >= todayKey ? plannedFromDay(state, d) : null;
      return {
        key: d.key,
        ts: d.ts,
        date: date.getDate(),
        inMonth: date.getMonth() === month,
        isToday: d.key === todayKey,
        isPast: d.key < todayKey,
        sessions: d.sessions,
        planned,
        // Moved this week (either end of the move), for today and later.
        moved: d.moved && !d.flex && d.key >= todayKey,
        flex: d.flex,
      };
    }));
    cursor = plusDays(cursor, 7);
  } while (new Date(cursor).getMonth() === month);
  return weeks;
}

// ── Flexible weeks (spec 19) ─────────────────────────────────────────────

/** The workouts a program runs each week, in its order (Mon-first). */
export function programOrder(program) {
  if (!program || program.rotation) return [];
  return MONDAY_FIRST.map((d) => program.week?.[d]).filter(Boolean);
}

/**
 * Where a flexible week stands (null if the program has fixed days):
 *   order      the program's workouts, in order
 *   done       [{ plan, key }] — logged this week (each session counts once)
 *   todo       plans still to do, in order
 *   planned    [{ plan, key }] — still to do and pinned to a day this week
 *   unplanned  todo minus the pinned ones
 */
export function flexWeek(state, ts) {
  const program = activeProgram(state);
  if (!program?.flex || program.rotation) return null;
  const order = programOrder(program);
  const days = weekView(state, ts);
  const remaining = [...order];
  const done = [];
  for (const d of days) {
    for (const s of d.sessions) {
      const i = remaining.indexOf(s.planId);
      if (i >= 0) {
        done.push({ plan: s.planId, key: d.key });
        remaining.splice(i, 1);
      }
    }
  }
  const unplanned = [...remaining];
  const planned = [];
  for (const d of days) {
    if (!d.plan || d.sessions.some((s) => s.planId === d.plan) || d.doneOn) continue;
    const i = unplanned.indexOf(d.plan);
    if (i >= 0) {
      unplanned.splice(i, 1);
      planned.push({ plan: d.plan, key: d.key });
    }
  }
  return { order, done, todo: remaining, planned, unplanned };
}

/** Main-muscle sets a plan gives each muscle (helping muscles not counted). */
function primarySets(plan) {
  const out = {};
  for (const it of plan?.items ?? []) {
    const ex = exercise(it.ex);
    if (!ex || ex.track === 'cardio') continue;
    for (const m of ex.muscles.primary) out[m] = (out[m] ?? 0) + (Number(it.sets) || 0);
  }
  return out;
}

/**
 * Pick the next workout of a flexible week. The first one in order, unless
 * it trains the same main muscles hard (3+ sets) as your last workout
 * within a day — then the first one that does not, so each muscle gets
 * about 48 hours. Returns { planId, hint }.
 */
export function pickNext(state, candidates, now = Date.now()) {
  if (!candidates?.length) return { planId: null, hint: null };
  const todayKey = keyOf(new Date(now));
  const yKey = keyOf(new Date(now - 86400000));
  const recent = (state?.sessions ?? []).filter((s) => {
    const k = keyOf(new Date(s.startedAt));
    return k === todayKey || k === yKey;
  });
  if (!recent.length) return { planId: candidates[0], hint: null };
  const last = recent.reduce((a, b) => (b.startedAt > a.startedAt ? b : a));
  const lastKey = keyOf(new Date(last.startedAt));
  const hit = muscleSets([last], 0, Infinity).sets;
  const hard = (plan) => Object.entries(primarySets(getPlanFrom(state, plan))).filter(([m, n]) => n >= 3 && (hit[m] ?? 0) >= 3).map(([m]) => m);
  const first = candidates[0];
  const overlap = hard(first);
  if (!overlap.length) return { planId: first, hint: null };
  const better = candidates.find((c) => !hard(c).length);
  if (!better) return { planId: first, hint: null };
  const when = lastKey === todayKey ? 'today' : 'yesterday';
  const names = overlap.map((m) => MUSCLES[m].toLowerCase());
  const list = names.length > 2 ? `${names.slice(0, 2).join(', ')} and more` : names.join(' and ');
  return {
    planId: better,
    hint: `${getPlanFrom(state, better)?.name} first: ${getPlanFrom(state, first)?.name} works ${list} again, which you trained ${when}.`,
  };
}

// ── Muscle map (spec 19) ─────────────────────────────────────────────────

/**
 * Columns for the muscle map of a program's usual week: one per workout,
 * labelled with its day ("Mon · Upper A"), or just the name when the week
 * is flexible or a rotation. [{ label, sub, sets: { muscle: n }, kind }]
 */
export function programColumns(state, program = activeProgram(state)) {
  if (!program) return [];
  if (program.rotation) {
    return programWeekPlans(state, program).map((p, i) => ({ label: LABELS[program.rotation.days[i]], sub: p.name, sets: plannedMuscleSets([p]), kind: 'planned' }));
  }
  return MONDAY_FIRST.filter((d) => program.week?.[d]).map((d) => {
    const p = getPlanFrom(state, program.week[d]);
    return p && { label: program.flex ? p.name : LABELS[d], sub: program.flex ? '' : p.name, sets: plannedMuscleSets([p]), kind: 'planned' };
  }).filter(Boolean);
}

/**
 * Columns for one real week: what you logged on each day, what is planned
 * for the days left, and (flexible weeks) the workouts not yet on a day.
 */
export function weekColumns(state, ts, now = Date.now()) {
  const todayKey = keyOf(new Date(now));
  const cols = [];
  for (const d of weekView(state, ts)) {
    const ids = d.sessions.map((s) => s.id);
    if (ids.length) {
      const sessions = (state?.sessions ?? []).filter((s) => ids.includes(s.id));
      cols.push({ label: d.label, sub: d.sessions.map((s) => s.name).join(', '), sets: muscleSets(sessions, 0, Infinity).sets, kind: 'done' });
    } else if (d.key >= todayKey && d.plan && !d.doneOn) {
      cols.push({ label: d.label, sub: getPlanFrom(state, d.plan)?.name ?? '', sets: plannedMuscleSets([getPlanFrom(state, d.plan)]), kind: 'planned' });
    } else if (d.key >= todayKey && d.rotation) {
      cols.push({ label: d.label, sub: 'Full body', sets: plannedMuscleSets([getPlanFrom(state, rotationOf(state).plans[0])]), kind: 'planned' });
    }
  }
  const fw = flexWeek(state, ts);
  if (fw && fw.unplanned.length && keyOf(new Date(plusDays(mondayOf(ts), 6))) >= todayKey) {
    const plans = fw.unplanned.map((id) => getPlanFrom(state, id)).filter(Boolean);
    cols.push({ label: 'To do', sub: plans.map((p) => p.name).join(', '), sets: plannedMuscleSets(plans), kind: 'todo' });
  }
  return cols;
}

/**
 * Rows for the muscle map: per muscle, the sets in each column, the week's
 * total, and how many columns train it (2+ sets counts as a day for it).
 * status: 'low' under 6, 'ok' 6–9.9, 'good' 10+; once: only one day.
 */
export function muscleGrid(columns) {
  return MUSCLE_ORDER.map((m) => {
    const cells = columns.map((c) => Math.round((c.sets?.[m] ?? 0) * 10) / 10);
    const total = Math.round(cells.reduce((a, b) => a + b, 0) * 10) / 10;
    const days = cells.filter((n) => n >= 2).length;
    return { muscle: m, label: MUSCLES[m], cells, total, days, status: total >= 10 ? 'good' : total >= 6 ? 'ok' : 'low', once: days < 2 };
  });
}
