// Run: node --test test/
// Spec 18: programs, this-week-only moves, and workouts done on another day.
import test, { beforeEach } from 'node:test';
// store.js saves to localStorage on a timer; give it an in-memory one.
const mem = new Map();
globalThis.localStorage ??= { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
import assert from 'node:assert/strict';
import * as store from '../assets/js/store.js';
import { defaultState } from '../assets/js/store.js';
import { activeProgram, weekView, plannedFor, programWeekPlans, plannedMuscleSets, moveTargets, programSummary, mondayOf } from '../assets/js/routines.js';
import { PROGRAMS } from '../assets/js/data/programs.js';
import { PLAN_BY_ID } from '../assets/js/data/plans.js';
import { todayPlan } from '../assets/js/views/today.js';

// A week two weeks from now, so store's 8-week move cleanup never touches it.
const MON = mondayOf(Date.now() + 14 * 86400000) + 12 * 3600000; // Monday noon
const day = (n, hour = 12) => MON + n * 86400000 + (hour - 12) * 3600000;
const key = (ts) => { const d = new Date(ts); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const session = (planId, ts) => ({ id: `s-${planId}-${ts}`, planId, name: PLAN_BY_ID[planId]?.name ?? 'Freestyle', startedAt: ts, endedAt: ts + 3600000, entries: [], hr: [] });
const state = (over = {}) => ({ ...defaultState(), ...over, prefs: { ...defaultState().prefs, ...(over.prefs ?? {}) } });

beforeEach(() => store._resetForTests());

// ── The programs themselves ─────────────────────────────────────────────

test('every built-in program uses real plans and keeps Saturday off', () => {
  assert.deepEqual(PROGRAMS.map((p) => p.id), ['chest-arms-4', 'chest-arms-3', 'balanced-4', 'full-body-3']);
  for (const p of PROGRAMS) {
    const ids = p.week ? Object.values(p.week) : p.rotation.plans;
    for (const id of ids) assert.ok(PLAN_BY_ID[id], `${p.id}: ${id}`);
    assert.ok(!p.week?.[6] && !p.rotation?.days.includes(6), `${p.id} trains Saturday`);
    assert.ok(p.why?.length, `${p.id} explains itself`);
  }
});

test('the 3-day focus keeps chest and arms high; Balanced keeps everything near 10', () => {
  const focus3 = plannedMuscleSets(programWeekPlans(state(), PROGRAMS[1]));
  assert.ok(focus3.chest >= 14 && focus3.biceps >= 12 && focus3.triceps >= 12, JSON.stringify(focus3));
  for (const m of ['quads', 'hamstrings', 'glutes', 'back']) assert.ok(focus3[m] >= 6, `${m} ${focus3[m]}`);
  const bal = plannedMuscleSets(programWeekPlans(state(), PROGRAMS[2]));
  for (const m of ['chest', 'back', 'upperBack', 'shoulders', 'biceps', 'triceps', 'quads', 'hamstrings', 'glutes', 'abs']) assert.ok(bal[m] >= 9 && bal[m] <= 16, `${m} ${bal[m]}`);
});

test('old saves map to a program: the 4-day switch, the 3-day switch, a custom schedule', () => {
  assert.equal(activeProgram(state()).id, 'chest-arms-4');
  assert.equal(activeProgram(state({ prefs: { mode: '3day' } })).id, 'full-body-3');
  const legacy = activeProgram(state({ schedule: { 1: 'upper-a' } }));
  assert.equal(legacy.name, 'My schedule');
  assert.equal(legacy.week[1], 'upper-a');
});

test('programSummary reads like the week', () => {
  assert.equal(programSummary(state()), 'Mon Upper A, Tue Lower A, Thu Upper B, Fri Lower B');
  assert.equal(programSummary(state({ programId: 'full-body-3' })), 'Mon/Wed/Fri alternating Full body A and Full body B');
});

// ── Switching and editing ───────────────────────────────────────────────

test('switching program changes Today and the calendar', () => {
  store.setProgram('chest-arms-3');
  const st = store.getState();
  assert.equal(todayPlan(st, day(0)).planId, 'ca3-a');
  assert.equal(todayPlan(st, day(0)).weekTarget, 3);
  assert.equal(plannedFor(st, day(2)).planId, 'ca3-b');
  assert.equal(plannedFor(st, day(1)), null);
  store.setProgram('full-body-3');
  assert.equal(store.getState().prefs.mode, '3day');
  assert.equal(todayPlan(store.getState(), day(0)).planId, 'full-a');
});

test('changing a weekday edits your copy of a built-in program; Reset brings it back', () => {
  store.setScheduleDay(3, 'upper-b');
  assert.equal(store.currentProgram().id, 'chest-arms-4');
  assert.equal(store.currentProgram().edited, true);
  assert.equal(store.currentProgram().week[3], 'upper-b');
  assert.equal(store.currentProgram().week[1], 'upper-a', 'the rest of the week is kept');
  store.resetProgram('chest-arms-4');
  assert.equal(store.currentProgram().edited, undefined);
  assert.equal(store.currentProgram().week[3], undefined);
});

test('changing a weekday of a rotation makes a program of your own', () => {
  store.setProgram('full-body-3');
  store.setScheduleDay(2, 'full-a');
  const p = store.currentProgram();
  assert.equal(p.builtIn, false);
  assert.deepEqual(p.week, { 2: 'full-a' });
  assert.equal(store.getProgram('full-body-3').edited, undefined, 'the built-in is untouched');
});

test('create, rename and delete your own program', () => {
  const id = store.createProgram('Summer', 'balanced-4');
  assert.deepEqual(store.getProgram(id).week, PROGRAMS[2].week);
  store.setProgram(id);
  store.renameProgram(id, 'Summer cut');
  assert.equal(store.currentProgram().name, 'Summer cut');
  store.deleteProgram(id);
  assert.equal(store.getProgram(id), null);
  assert.equal(store.currentProgram().id, 'chest-arms-4');
  store.deleteProgram('balanced-4');
  assert.ok(store.getProgram('balanced-4'), 'built-ins cannot be deleted');
});

// ── Done on another day ─────────────────────────────────────────────────

test('Upper B done on Wednesday counts for Thursday', () => {
  const st = state({ sessions: [session('upper-a', day(0)), session('lower-a', day(1)), session('upper-b', day(2))] });
  const thu = weekView(st, day(3)).find((d) => d.label === 'Thu');
  assert.equal(thu.doneOn, key(day(2)));
  assert.equal(plannedFor(st, day(3)).doneOn, key(day(2)));
  const plan = todayPlan(st, day(3));
  assert.equal(plan.doneToday, true);
  assert.equal(plan.weekDone, 3);
  assert.equal(plan.extra, 0);
  // Friday is still Lower B, not done.
  assert.equal(todayPlan(st, day(4)).planId, 'lower-b');
  assert.equal(todayPlan(st, day(4)).doneToday, false);
});

test('each session counts once: a plan done once does not tick two days', () => {
  const st = state({ programId: 'g-x', customPrograms: { 'g-x': { id: 'g-x', name: 'X', week: { 1: 'upper-a', 4: 'upper-a' } } }, sessions: [session('upper-a', day(0))] });
  const days = weekView(st, day(0));
  assert.equal(days[0].doneOn, null); // done that same day
  assert.equal(days[3].doneOn, null); // Thursday's Upper A is still open
  assert.equal(todayPlan(st, day(3)).doneToday, false);
});

// ── This week only ──────────────────────────────────────────────────────

test('move Thursday to Wednesday for one week; Today and the calendar follow', () => {
  store.moveWorkout(key(day(3)), key(day(2)));
  const st = store.getState();
  assert.equal(plannedFor(st, day(2)).planId, 'upper-b');
  assert.equal(plannedFor(st, day(2)).moved, true);
  assert.equal(plannedFor(st, day(3)), null);
  const wed = todayPlan(st, day(2));
  assert.equal(wed.rest, false);
  assert.equal(wed.planId, 'upper-b');
  assert.equal(wed.weekTarget, 4);
  // The next week is untouched.
  assert.equal(plannedFor(st, day(10)).planId, 'upper-b');
  assert.equal(plannedFor(st, day(9)), null);
  store.resetWeekMoves(day(0));
  assert.deepEqual(store.getState().moves, {});
});

test('moving onto a planned day swaps them, and moving back clears the move', () => {
  store.moveWorkout(key(day(0)), key(day(1)));
  let st = store.getState();
  assert.equal(plannedFor(st, day(0)).planId, 'lower-a');
  assert.equal(plannedFor(st, day(1)).planId, 'upper-a');
  store.moveWorkout(key(day(1)), key(day(0)));
  st = store.getState();
  assert.deepEqual(st.moves, {});
  assert.equal(plannedFor(st, day(0)).moved, false);
});

test('moves stay inside the week and never land in the past', () => {
  assert.equal(store.moveWorkout(key(day(4)), key(day(7))), false);
  const targets = moveTargets(store.getState(), day(3), day(2));
  assert.deepEqual(targets.map((t) => t.label), ['Wed', 'Fri', 'Sat', 'Sun']);
  assert.equal(targets.find((t) => t.label === 'Fri').plan, 'lower-b');
  // Friday's workout already done (early, on Wednesday): it can't be swapped.
  const st = { ...store.getState(), sessions: [session('lower-b', day(2, 8))] };
  assert.deepEqual(moveTargets(st, day(3), day(2)).map((t) => t.label), ['Wed', 'Sat', 'Sun']);
});

test('a program with moves still loads from a backup', () => {
  store.setProgram('balanced-4');
  store.moveWorkout(key(day(3)), key(day(2)));
  const v = store.validateBackup(store.exportJson());
  store._resetForTests();
  store.restoreBackup(v.state);
  assert.equal(store.currentProgram().id, 'balanced-4');
  assert.equal(plannedFor(store.getState(), day(2)).planId, 'bal-upper-2');
});
