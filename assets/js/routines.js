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
import { exercise, MUSCLE_ORDER } from './data/exercises.js';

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
  if (base && mine) return { ...base, ...mine, builtIn: true, edited: true };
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
  // The untouched built-in 4-day week keeps its rest-day notes.
  if (program?.id === 'chest-arms-4' && !program.edited) return WEEK;
  if (program?.rotation) {
    return MONDAY_FIRST.map((day) => ({ day, label: LABELS[day], plan: null, rotation: program.rotation.days.includes(day), note: program.rotation.days.includes(day) ? undefined : 'Rest' }));
  }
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
    return { key, ts: dts, day, label: LABELS[day], plan, moved, rotation: !!usual?.rotation, note: plan ? undefined : usual?.rotation ? undefined : moved ? 'Rest — workout moved this week' : usual?.note ?? 'Rest', sessions: [], doneOn: null };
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
        moved: d.moved && d.key >= todayKey,
      };
    }));
    cursor = plusDays(cursor, 7);
  } while (new Date(cursor).getMonth() === month);
  return weeks;
}
