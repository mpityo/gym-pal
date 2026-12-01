// Run: node --test test/
// Spec 17: cardio extras (level, incline, floors, steps), the chest-and-arms
// plan update with hip thrust / back extension, and the calendar.
import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultState } from '../assets/js/store.js';
import { monthCalendar, plannedFor, plannedMuscleSets } from '../assets/js/routines.js';
import { cardioFields, cardioText, suggest } from '../assets/js/metrics.js';
import { readSet, draftFrom, setLabel } from '../assets/js/views/sets.js';
import { exercise } from '../assets/js/data/exercises.js';
import { PLANS, PLAN_BY_ID } from '../assets/js/data/plans.js';
import { todayPlan } from '../assets/js/views/today.js';

const state = (over = {}) => ({ ...defaultState(), ...over, prefs: { ...defaultState().prefs, ...(over.prefs ?? {}) } });
const session = (planId, ts, entries = []) => ({ id: `s-${planId}-${ts}`, planId, name: PLAN_BY_ID[planId]?.name ?? 'Freestyle', startedAt: ts, endedAt: ts + 3600000, entries, hr: [] });

// ── Cardio extras ───────────────────────────────────────────────────────

test('each cardio machine lists the numbers its display shows', () => {
  assert.deepEqual(cardioFields(exercise('stairmaster')), ['level', 'floors', 'steps']);
  assert.deepEqual(cardioFields(exercise('treadmill-warmup')), ['miles', 'incline']);
  assert.deepEqual(cardioFields(exercise('bike')), ['miles', 'level']);
  // Custom cardio, or anything without a list, gets miles + level.
  assert.deepEqual(cardioFields({ track: 'cardio' }), ['miles', 'level']);
  assert.deepEqual(cardioFields({ track: 'cardio', cardio: ['nonsense'] }), ['miles', 'level']);
});

test('a Stairmaster set keeps level, floors and steps; blanks are fine', () => {
  const ex = exercise('stairmaster');
  assert.deepEqual(readSet(ex, { minutes: '12:30', level: '8', floors: '95', steps: '1520' }).set, { minutes: 12.5, level: 8, floors: 95, steps: 1520 });
  assert.deepEqual(readSet(ex, { minutes: '10', level: '', floors: '', steps: '' }).set, { minutes: 10, level: null, floors: null, steps: null });
  assert.match(readSet(ex, { minutes: '10', floors: '9.5' }).error, /floors as a whole number/);
  assert.match(readSet(ex, { minutes: '10', level: 'hard' }).error, /level/);
  assert.match(readSet(ex, { minutes: '' }).error, /time/);
});

test('editing a set only touches the fields shown, so older numbers survive', () => {
  const ex = exercise('stairmaster');
  const old = { minutes: 10, miles: 0.8, level: 6 };
  const d = draftFrom(old, ex);
  assert.deepEqual(d, { minutes: '10:00', level: 6, floors: '', steps: '' });
  const patch = readSet(ex, { ...d, floors: '70' }).set;
  assert.equal('miles' in patch, false);
  assert.deepEqual({ ...old, ...patch }, { minutes: 10, miles: 0.8, level: 6, floors: 70, steps: null });
});

test('treadmill sets still read miles and pace, plus incline', () => {
  const ex = exercise('mile-run');
  const set = readSet(ex, { minutes: '9:00', miles: '1', incline: '1.5' }).set;
  assert.deepEqual(set, { minutes: 9, miles: 1, incline: 1.5 });
  assert.equal(setLabel(set, ex), '1 mi · 9:00 · 9:00/mi · 1.5% incline');
});

test('cardioText shows every number the set holds', () => {
  assert.equal(cardioText({ minutes: 20, level: 8, floors: 110, steps: 1760 }), '20:00 · level 8 · 110 floors · 1,760 steps');
  assert.equal(cardioText({ minutes: 12, miles: 1.2 }), '1.2 mi · 12:00 · 10:00/mi');
  assert.equal(cardioText({ minutes: 5, level: null, floors: 0 }), '5:00');
});

test('the cardio suggestion recalls last time, level included', () => {
  const ts = new Date(2026, 10, 24, 18).getTime();
  const sessions = [session('lower-a', ts, [{ ex: 'stairmaster', target: { sets: 1, minutes: 10 }, sets: [{ minutes: 12, level: 7, floors: 85, at: ts }] }])];
  const sug = suggest('stairmaster', { sets: 1, minutes: 10 }, sessions, 180);
  assert.equal(sug.text, '10 min');
  assert.equal(sug.reason, 'Last time: 12:00, level 7, 85 floors.');
});

// ── Plans ───────────────────────────────────────────────────────────────

test('the new machines exist and are in Lower A', () => {
  for (const id of ['stairmaster', 'hip-thrust', 'back-extension']) assert.ok(exercise(id), id);
  const ids = PLAN_BY_ID['lower-a'].items.map((i) => i.ex);
  for (const id of ['hip-thrust', 'back-extension', 'stairmaster']) assert.ok(ids.includes(id), id);
  assert.ok(PLAN_BY_ID['lower-b'].items.some((i) => i.ex === 'calf-standing'));
});

test('every plan item points at a real exercise', () => {
  for (const p of PLANS) for (const it of p.items) assert.ok(exercise(it.ex), `${p.id}: ${it.ex}`);
});

test('the 4-day week puts chest and arms ahead without dropping anything', () => {
  const sets = plannedMuscleSets(PLANS.filter((p) => p.day != null));
  assert.ok(sets.chest >= 14, `chest ${sets.chest}`);
  assert.ok(sets.biceps >= 12, `biceps ${sets.biceps}`);
  assert.ok(sets.triceps >= 12, `triceps ${sets.triceps}`);
  // Everything else is still trained: no muscle left near zero.
  for (const [m, n] of Object.entries(sets)) assert.ok(n >= 6, `${m} ${n}`);
  // Saturday stays a rest day.
  assert.equal(PLANS.some((p) => p.day === 6), false);
});

// ── Calendar ────────────────────────────────────────────────────────────

const TUE = new Date(2026, 11, 1, 12).getTime(); // Tuesday 1 Dec 2026

test('a month is whole Monday-first weeks with the edge days padded', () => {
  const weeks = monthCalendar(state(), 2026, 11, TUE);
  assert.equal(weeks.length, 5);
  assert.ok(weeks.every((w) => w.length === 7));
  assert.equal(weeks[0][0].key, '2026-11-30');
  assert.equal(weeks[0][0].inMonth, false);
  assert.equal(weeks[0][1].key, '2026-12-01');
  assert.equal(weeks[0][1].isToday, true);
  assert.equal(weeks[4][6].key, '2027-01-03');
  // February 2027 starts on a Monday and ends on a Sunday: exactly 4 weeks.
  assert.equal(monthCalendar(state(), 2027, 1, TUE).length, 4);
});

test('past days show sessions; today and later show the plan Today would use', () => {
  const st = state({ sessions: [session('upper-a', new Date(2026, 10, 30, 18).getTime()), session('lower-a', new Date(2026, 11, 1, 9).getTime())] });
  const days = monthCalendar(st, 2026, 11, TUE).flat();
  const at = (k) => days.find((d) => d.key === k);
  assert.equal(at('2026-11-30').sessions[0].name, 'Upper A');
  assert.equal(at('2026-11-30').planned, null);
  assert.equal(at('2026-12-01').sessions[0].tint, 'green');
  assert.equal(at('2026-12-03').planned.planId, 'upper-b');
  assert.equal(at('2026-12-05').planned, null); // Saturday off
  // Today's plan matches the Today screen.
  assert.equal(at('2026-12-01').planned.planId, todayPlan(st, TUE).planId);
});

test('a custom schedule shows on the calendar, and the 3-day rotation shows Full body', () => {
  const custom = state({ schedule: { 1: 'upper-a', 2: null, 3: 'lower-a', 4: null, 5: 'upper-b', 6: 'lower-b', 0: null } });
  assert.equal(plannedFor(custom, new Date(2026, 11, 5).getTime()).planId, 'lower-b');
  assert.equal(plannedFor(custom, new Date(2026, 11, 1).getTime()), null);
  const three = state({ prefs: { mode: '3day' } });
  assert.equal(plannedFor(three, new Date(2026, 11, 2).getTime()).name, 'Full body');
  assert.equal(plannedFor(three, new Date(2026, 11, 1).getTime()), null);
});
