/**
 * Calendar (spec 17): a month at a glance. Past days show the workouts you
 * logged; today and later show what the weekly schedule has planned. It reads
 * the same schedule as Today, so changing a weekday here changes Today too.
 *
 * Route: #/calendar or #/calendar/YYYY-MM-DD (that day selected).
 */
import { h, fmtDate, fmtRel } from '../util.js';
import * as store from '../store.js';
import { exerciseOr } from '../data/exercises.js';
import { monthCalendar, plannedFor, weekSchedule, getPlanFrom } from '../routines.js';
import { dayKey, sessionSummary, fmtLb, fmtDuration, estimateMinutes } from '../metrics.js';
import { targetText } from './common.js';
import { openSession } from './history.js';
import { start } from './today.js';

const DAY_HEADS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const DAY_NAMES = { 0: 'Sunday', 1: 'Monday', 2: 'Tuesday', 3: 'Wednesday', 4: 'Thursday', 5: 'Friday', 6: 'Saturday' };

/** 'YYYY-MM-DD' -> local-midnight timestamp, or null. */
function parseKey(key) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key ?? '');
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(d.getTime()) ? null : d.getTime();
}

export function renderCalendar(ctx) {
  const st = store.getState();
  const now = Date.now();
  const selTs = parseKey(ctx.param) ?? now;
  const sel = new Date(selTs);
  const selKey = dayKey(selTs);
  const weeks = monthCalendar(st, sel.getFullYear(), sel.getMonth(), now);
  const go = (ts) => ctx.go(`calendar/${dayKey(ts)}`);
  const shiftMonth = (n) => {
    // Keep the day of the month where it exists (31 Jan -> 28 Feb).
    const target = new Date(sel.getFullYear(), sel.getMonth() + n, 1);
    const last = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
    target.setDate(Math.min(sel.getDate(), last));
    go(target.getTime());
  };
  const isThisMonth = sel.getFullYear() === new Date(now).getFullYear() && sel.getMonth() === new Date(now).getMonth();

  const grid = h(
    'div',
    { class: 'cal', role: 'grid', 'aria-label': fmtDate(selTs, { month: 'long', year: 'numeric' }) },
    DAY_HEADS.map((d) => h('span', { class: 'cal__head', role: 'columnheader' }, d)),
    weeks.flat().map((d) => {
      const done = d.sessions.length > 0;
      const label = done ? d.sessions.map((s) => s.name).join(', ') : d.planned?.name ?? '';
      const tint = done ? d.sessions[0].tint ?? 'teal' : d.planned?.tint;
      return h(
        'button',
        {
          type: 'button',
          role: 'gridcell',
          class: `cal__day${d.inMonth ? '' : ' is-out'}${d.isToday ? ' is-today' : ''}${d.key === selKey ? ' is-selected' : ''}${done ? ' is-done' : ''}${d.isPast ? ' is-past' : ''}`,
          'aria-label': `${fmtDate(d.ts, { weekday: 'long', month: 'long', day: 'numeric' })}${label ? `: ${done ? 'did' : 'planned'} ${label}` : ''}`,
          'aria-selected': d.key === selKey ? 'true' : 'false',
          onClick: () => go(d.ts),
        },
        h('span', { class: 'cal__date' }, String(d.date)),
        label && h('span', { class: `cal__pill${tint ? ` tint-${tint}` : ''}${done ? ' is-done' : ''}` }, done ? `✓ ${shortName(d.sessions[0].name)}${d.sessions.length > 1 ? ' +' : ''}` : shortName(label)),
      );
    }),
  );

  return h(
    'div',
    { class: 'page' },
    h('div', { class: 'page__head row row--wrap' },
      h('h1', {}, 'Calendar'),
      !isThisMonth || selKey !== dayKey(now) ? h('button', { class: 'btn btn--ghost btn--small', type: 'button', onClick: () => go(now) }, 'Today') : null,
    ),
    h('section', { class: 'card' },
      h('div', { class: 'cal__nav' },
        h('button', { class: 'btn btn--ghost btn--small', type: 'button', 'aria-label': 'Previous month', onClick: () => shiftMonth(-1) }, '‹'),
        h('h2', { class: 'card__title' }, fmtDate(selTs, { month: 'long', year: 'numeric' })),
        h('button', { class: 'btn btn--ghost btn--small', type: 'button', 'aria-label': 'Next month', onClick: () => shiftMonth(1) }, '›'),
      ),
      grid,
      h('p', { class: 'muted small' }, '✓ = done. Upcoming days follow your weekly schedule, the same one Today uses.'),
    ),
    dayCard(st, ctx, selTs, weeks.flat().find((d) => d.key === selKey), now),
  );
}

/** "Upper A" stays; "Full body A" -> "Full A"; long custom names are cut. */
function shortName(name) {
  const n = String(name ?? '').replace(/^Full body/, 'Full');
  return n.length > 9 ? `${n.slice(0, 8)}…` : n;
}

function dayCard(st, ctx, ts, day, now) {
  const isToday = dayKey(ts) === dayKey(now);
  const isPast = dayKey(ts) < dayKey(now);
  const sessions = (day?.sessions ?? []).map((s) => store.getSession(s.id)).filter(Boolean);
  // Days outside the shown month still get a card (they are in the grid).
  const planned = isPast ? null : day?.planned ?? plannedFor(st, ts);
  const weekday = new Date(ts).getDay();
  const bw = store.bw();

  return h(
    'section',
    { class: 'card' },
    h('div', { class: 'card__head' },
      h('div', {},
        h('p', { class: 'eyebrow' }, isToday ? 'Today' : isPast ? fmtRel(ts) : 'Coming up'),
        h('h2', { class: 'card__title' }, fmtDate(ts, { weekday: 'long', month: 'long', day: 'numeric' })),
      ),
    ),

    sessions.length > 0 &&
      h('div', { class: 'mlist' }, sessions.map((s) => {
        const sum = sessionSummary(s, bw);
        return h('button', { class: 'srow srow--2', type: 'button', onClick: () => openSession(s.id, ctx) },
          h('span', { class: 'srow__main' },
            h('span', { class: 'srow__name' }, `✓ ${s.name}`),
            h('span', { class: 'muted small' }, `${fmtDuration(sum.durationMin)} · ${sum.workSets} sets · ${fmtLb(sum.tonnage)} lb`),
          ),
          h('span', { class: 'muted small' }, 'Open ›'),
        );
      })),

    isPast && !sessions.length && h('p', { class: 'muted' }, 'Nothing logged this day.'),

    !isPast && planBlock(st, ctx, planned, isToday, sessions.length > 0),

    !isPast && scheduleRow(st, ctx, weekday),
  );
}

function planBlock(st, ctx, planned, isToday, doneToday) {
  if (!planned) return h('p', { class: 'muted' }, 'Rest day.');
  if (!planned.planId) {
    // 3-day rotation: which of Full A / Full B depends on the last one done.
    return h('p', { class: 'muted' }, 'Full body — alternates Full A and Full B. Today shows which one is next.');
  }
  const plan = getPlanFrom(st, planned.planId);
  if (!plan) return null;
  const items = store.planItems(plan.id);
  const a = store.active();
  return h('div', { class: `stack plan-peek tint-${plan.tint ?? 'blue'}` },
    h('p', {}, h('strong', {}, plan.name), h('span', { class: 'muted small' }, ` · ${items.filter((i) => exerciseOr(i.ex).track !== 'cardio').length} lifts · ~${Math.round(estimateMinutes(items))} min`)),
    h('ol', { class: 'plan-peek__list' }, items.map((it) => {
      const ex = exerciseOr(it.ex);
      return h('li', {},
        h('button', { class: 'linkish', type: 'button', onClick: () => ctx.go(`machine/${it.ex}`) }, ex.name),
        h('span', { class: 'muted small' }, ` ${targetText(it, ex)}`),
      );
    })),
    isToday && !doneToday && !a && h('button', { class: 'btn btn--primary btn--block', type: 'button', onClick: (e) => start(plan.id, ctx, e.currentTarget) }, `Start ${plan.name}`),
    isToday && a && h('button', { class: 'btn btn--primary btn--block', type: 'button', onClick: () => ctx.go('workout') }, 'Resume workout'),
  );
}

/** "Every Tuesday: [Lower A ▾]" — edits the weekly schedule, so Today follows. */
function scheduleRow(st, ctx, weekday) {
  const threeDay = st.prefs.mode === '3day' && !st.schedule;
  const current = Object.fromEntries(weekSchedule(st).map((d) => [d.day, d.plan]));
  const selected = threeDay ? null : current[weekday] ?? null;
  return h('label', { class: 'field' },
    h('span', {}, `Every ${DAY_NAMES[weekday]}`),
    h('select', {
      class: 'input',
      onChange: (e) => {
        // From the 3-day rotation, start an empty custom week (same as Setup → Plans).
        store.setScheduleDay(weekday, e.target.value || null, threeDay ? {} : current);
        ctx.rerender();
      },
    },
      threeDay && h('option', { value: '', selected: true, disabled: true }, [1, 3, 5].includes(weekday) ? 'Full body (3-day rotation)' : 'Rest (3-day rotation)'),
      h('option', { value: '', selected: !threeDay && !selected }, 'Rest'),
      store.allPlans().map((p) => h('option', { value: p.id, selected: p.id === selected }, p.name)),
    ),
    h('span', { class: 'muted small' }, threeDay ? 'Picking a plan here switches to a custom weekly schedule (Setup → Plans).' : 'Changes every week from now on, here and on Today.'),
  );
}
