// Run: node --test test/
// Spec 19: flexible weeks and the muscle map.
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import * as store from '../assets/js/store.js';
import { flexWeek, pickNext, programColumns, weekColumns, muscleGrid, mondayOf, plannedFor, activeProgram } from '../assets/js/routines.js';
import { PLAN_BY_ID } from '../assets/js/data/plans.js';
import { todayPlan } from '../assets/js/views/today.js';

const mem = new Map();
globalThis.localStorage ??= { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };

const MON = mondayOf(Date.now() + 14 * 86400000) + 12 * 3600000; // a Monday noon, two weeks out
const day = (n, hour = 12) => MON + n * 86400000 + (hour - 12) * 3600000;
const key = (ts) => { const d = new Date(ts); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

/** A finished session of a plan with every set done, so muscleSets sees it. */
function session(planId, ts) {
  const entries = PLAN_BY_ID[planId].items.map((it) => ({ ex: it.ex, target: it, sets: Array.from({ length: it.sets }, () => (it.minutes || it.miles ? { minutes: 10 } : it.secs ? { secs: 30 } : { w: 50, reps: 10 })) }));
  return { id: `s-${planId}-${ts}`, planId, name: PLAN_BY_ID[planId].name, startedAt: ts, endedAt: ts + 3600000, entries, hr: [] };
}

beforeEach(() => {
  store._resetForTests();
  store.setProgram('chest-arms-4');
  store.setProgramFlex('chest-arms-4', true);
});
const withSessions = (...list) => ({ ...store.getState(), sessions: list });

test('flexible keeps the four workouts and their order, with no fixed days', () => {
  const st = store.getState();
  assert.equal(activeProgram(st).flex, true);
  assert.equal(activeProgram(st).edited, undefined, 'flexible is a setting, not an edit');
  assert.deepEqual(flexWeek(st, day(0)).order, ['upper-a', 'lower-a', 'upper-b', 'lower-b']);
  assert.equal(plannedFor(st, day(3)), null, 'Thursday is open, not Upper B');
  store.setProgramFlex('chest-arms-4', false);
  assert.equal(store.currentProgram().edited, undefined, 'back to fixed is back to the built-in');
  assert.equal(plannedFor(store.getState(), day(3)).planId, 'upper-b');
});

test('Today offers the next undone workout on any day, Saturday included', () => {
  assert.equal(todayPlan(store.getState(), day(5)).planId, 'upper-a');
  assert.equal(todayPlan(store.getState(), day(5)).rest, false);
  const st = withSessions(session('upper-a', day(0)), session('lower-a', day(2)));
  const sat = todayPlan(st, day(5));
  assert.equal(sat.planId, 'upper-b');
  assert.equal(sat.weekDone, 2);
  assert.equal(sat.weekTarget, 4);
  assert.equal(sat.label, 'Up next');
});

test('workouts done out of order still count, each once', () => {
  const st = withSessions(session('lower-b', day(0)), session('lower-b', day(1)));
  const fw = flexWeek(st, day(2));
  assert.deepEqual(fw.done.map((d) => d.plan), ['lower-b']);
  assert.deepEqual(fw.todo, ['upper-a', 'lower-a', 'upper-b']);
  assert.equal(todayPlan(st, day(2)).extra, 1);
});

test('all four done: rest until next week', () => {
  const st = withSessions(...['upper-a', 'lower-a', 'upper-b', 'lower-b'].map((p, i) => session(p, day(i))));
  const plan = todayPlan(st, day(5));
  assert.equal(plan.rest, true);
  assert.equal(plan.weekDone, 4);
  assert.equal(plan.label, 'Next week');
  assert.equal(todayPlan(st, day(7)).planId, 'upper-a', 'a new week starts over');
});

test('the next pick skips a workout that hits yesterday\'s muscles hard', () => {
  // Upper A yesterday: chest, back… Upper B next in order would repeat them.
  const st = withSessions(session('upper-a', day(0)), session('lower-a', day(1)), session('upper-b', day(2)));
  // Order left: lower-b only — nothing to skip to.
  assert.equal(pickNext(st, ['lower-b'], day(3)).planId, 'lower-b');
  const st2 = withSessions(session('upper-a', day(0)));
  const pick = pickNext(st2, ['upper-b', 'lower-a', 'lower-b'], day(1));
  assert.equal(pick.planId, 'lower-a');
  assert.match(pick.hint, /^Lower A first: Upper B works .* again, which you trained yesterday\.$/);
  // Two days later, no conflict: back to order.
  assert.equal(pickNext(st2, ['upper-b', 'lower-a'], day(2)).planId, 'upper-b');
});

test('pinning a workout to a day plans it; Today waits for that day', () => {
  store.planDay(key(day(3)), 'lower-b');
  const st = store.getState();
  assert.equal(plannedFor(st, day(3)).planId, 'lower-b');
  const fw = flexWeek(st, day(0));
  assert.deepEqual(fw.planned, [{ plan: 'lower-b', key: key(day(3)) }]);
  assert.deepEqual(fw.unplanned, ['upper-a', 'lower-a', 'upper-b']);
  assert.equal(todayPlan(st, day(3)).planId, 'lower-b');
  assert.equal(todayPlan(st, day(3)).label, 'Today');
  store.planDay(key(day(3)), null);
  assert.deepEqual(store.getState().moves, {});
});

// ── Muscle map ──────────────────────────────────────────────────────────

test('the program map has one column per workout and the week totals', () => {
  store.setProgramFlex('chest-arms-4', false);
  const cols = programColumns(store.getState());
  assert.deepEqual(cols.map((c) => `${c.label} ${c.sub}`), ['Mon Upper A', 'Tue Lower A', 'Thu Upper B', 'Fri Lower B']);
  const rows = muscleGrid(cols);
  const chest = rows.find((r) => r.muscle === 'chest');
  assert.equal(chest.total, 15);
  assert.equal(chest.days, 2);
  assert.equal(chest.status, 'good');
  assert.equal(chest.cells[1], 0, 'no chest on Lower A');
  const calves = rows.find((r) => r.muscle === 'calves');
  assert.equal(calves.status, 'ok');
});

test('the week map mixes logged days, planned days and the to-do list', () => {
  const st = { ...store.getState(), sessions: [session('upper-a', day(0))] };
  const cols = weekColumns(st, day(1), day(1));
  assert.deepEqual(cols.map((c) => c.kind), ['done', 'todo']);
  assert.equal(cols[0].sets.chest, 7, 'chest press 4 + cable fly 3');
  assert.equal(cols[1].sub, 'Lower A, Upper B, Lower B');
  const chest = muscleGrid(cols).find((r) => r.muscle === 'chest');
  assert.equal(chest.total, 15);
  // Fixed days: planned columns per day instead of a to-do column.
  store.setProgramFlex('chest-arms-4', false);
  const fixed = weekColumns({ ...store.getState(), sessions: [] }, day(1), day(1));
  assert.deepEqual(fixed.map((c) => c.label), ['Tue', 'Thu', 'Fri']);
});
