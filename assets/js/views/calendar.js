/**
 * Calendar (spec 17, 18): a month at a glance. Past days show the workouts
 * you logged; today and later show what your program has planned, with this
 * week's moves and workouts already done on another day. It reads the same
 * weekView as Today, so the two always agree.
 *
 * Route: #/calendar or #/calendar/YYYY-MM-DD (that day selected).
 */
import { h, fmtDate, fmtRel, toast } from '../util.js';
import * as store from '../store.js';
import { exerciseOr } from '../data/exercises.js';
import { monthCalendar, weekSchedule, getPlanFrom, rotationOf, moveTargets, flexWeek, weekColumns, muscleGrid, mondayOf, programOrder } from '../routines.js';
import { muscleMap } from '../charts.js';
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
      // Planned, but already done on another day this week (spec 18).
      const early = !done && !!d.planned?.doneOn;
      const label = done ? d.sessions.map((s) => s.name).join(', ') : d.planned?.name ?? '';
      const tint = done ? d.sessions[0].tint ?? 'teal' : d.planned?.tint;
      return h(
        'button',
        {
          type: 'button',
          role: 'gridcell',
          class: `cal__day${d.inMonth ? '' : ' is-out'}${d.isToday ? ' is-today' : ''}${d.key === selKey ? ' is-selected' : ''}${done ? ' is-done' : ''}${d.isPast ? ' is-past' : ''}${d.moved ? ' is-moved' : ''}`,
          'aria-label': `${fmtDate(d.ts, { weekday: 'long', month: 'long', day: 'numeric' })}${label ? `: ${done ? 'did' : early ? 'already did' : 'planned'} ${label}` : ''}${d.moved ? ', changed this week' : ''}`,
          'aria-selected': d.key === selKey ? 'true' : 'false',
          onClick: () => go(d.ts),
        },
        h('span', { class: 'cal__date' }, String(d.date)),
        label && h('span', { class: `cal__pill${tint ? ` tint-${tint}` : ''}${done ? ' is-done' : ''}${early ? ' is-early' : ''}` }, done ? `✓ ${shortName(d.sessions[0].name)}${d.sessions.length > 1 ? ' +' : ''}` : early ? `✓ ${shortName(label)}` : shortName(label)),
        d.moved && h('span', { class: 'cal__moved', 'aria-hidden': 'true' }, '↔'),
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
      h('p', { class: 'muted small' }, `✓ = done (a faded ✓ means done on another day that week). ↔ = moved for that week only. Upcoming days follow ${store.currentProgram().name}, the same as Today.`),
    ),
    dayCard(st, ctx, selTs, weeks.flat().find((d) => d.key === selKey), now),
    weekCard(st, selTs, now),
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
  const planned = isPast ? null : day?.planned ?? null;
  const weekday = new Date(ts).getDay();
  const bw = store.bw();
  const doneElsewhere = planned?.doneOn && !sessions.some((s) => s.planId === planned.planId);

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

    doneElsewhere && h('p', { class: 'note-ok' }, `✓ ${planned.name} is already done this week — you did it ${dayName(planned.doneOn, now)}.`),

    !isPast && !doneElsewhere && (planned || !day?.flex) && planBlock(st, ctx, planned, isToday, sessions.length > 0),
    !isPast && planned?.planId && day?.flex && h('button', { class: 'btn btn--ghost btn--small', type: 'button', onClick: () => { store.planDay(dayKey(ts), null); toast(`${planned.name} is back on the to-do list`); ctx.rerender(); } }, 'Take it off this day'),
    !isPast && day?.flex && !planned && !sessions.length && flexPlanRow(st, ctx, ts, now),

    !isPast && planned?.planId && !doneElsewhere && moveRow(st, ctx, ts, planned, now),

    !isPast && day?.moved && h('p', { class: 'muted small' }, planned ? 'Moved here for this week only.' : 'This day\'s workout was moved to another day, this week only.'),
    !isPast && store.weekHasMoves(ts) && h('button', {
      class: 'btn btn--ghost btn--small',
      type: 'button',
      onClick: () => { store.resetWeekMoves(ts); toast('This week is back to normal'); ctx.rerender(); },
    }, 'Undo this week\'s moves'),

    !isPast && !day?.flex && scheduleRow(st, ctx, weekday),
  );
}

/** "Wednesday", or "today" / "yesterday" when that reads better. */
function dayName(key, now) {
  if (key === dayKey(now)) return 'today';
  if (key === dayKey(now - 86400000)) return 'yesterday';
  return `on ${new Date(`${key}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long' })}`;
}

function planBlock(st, ctx, planned, isToday, doneToday) {
  if (!planned) return h('p', { class: 'muted' }, 'Rest day.');
  if (!planned.planId) {
    // A rotation: which workout is next depends on the last one done.
    return h('p', { class: 'muted' }, `${planned.name} — the workouts alternate. Today shows which one is next.`);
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

/** "Move this week to: [Wed ▾]" — that week only; onto a planned day, the two swap. */
function moveRow(st, ctx, ts, planned, now) {
  const targets = moveTargets(st, ts, now);
  if (!targets.length) return null;
  const nameOf = (id) => getPlanFrom(st, id)?.name ?? 'workout';
  return h('label', { class: 'field' },
    h('span', {}, `Move ${planned.name}, this week only`),
    h('select', {
      class: 'input',
      onChange: (e) => {
        const to = targets.find((t) => t.key === e.target.value);
        if (!to) return;
        store.moveWorkout(dayKey(ts), to.key);
        toast(to.plan ? `${planned.name} and ${nameOf(to.plan)} swapped this week` : `${planned.name} moved to ${DAY_NAMES[new Date(to.ts).getDay()]}`);
        ctx.go(`calendar/${to.key}`);
      },
    },
      h('option', { value: '', selected: true, disabled: true }, 'Pick a day…'),
      targets.map((t) => h('option', { value: t.key }, `${DAY_NAMES[new Date(t.ts).getDay()]}${t.key === dayKey(now) ? ' (today)' : ''}${t.plan ? ` — swap with ${nameOf(t.plan)}` : ''}`)),
    ),
  );
}

/** "Every Tuesday: [Lower A ▾]" — edits your program's week, so Today follows. */
function scheduleRow(st, ctx, weekday) {
  const rot = rotationOf(st);
  const current = Object.fromEntries(weekSchedule(st).map((d) => [d.day, d.plan]));
  const selected = rot ? null : current[weekday] ?? null;
  const program = store.currentProgram();
  return h('label', { class: 'field' },
    h('span', {}, `Every ${DAY_NAMES[weekday]}`),
    h('select', {
      class: 'input',
      onChange: (e) => {
        store.setScheduleDay(weekday, e.target.value || null);
        ctx.rerender();
      },
    },
      rot && h('option', { value: '', selected: true, disabled: true }, rot.days.includes(weekday) ? 'Alternating workouts' : 'Rest'),
      h('option', { value: '', selected: !rot && !selected }, 'Rest'),
      store.allPlans().map((p) => h('option', { value: p.id, selected: p.id === selected }, p.name)),
    ),
    h('span', { class: 'muted small' }, rot ? `Picking a plan here turns ${program.name} into a program of your own with a fixed week.` : `Changes ${program.name} every week from now on, here and on Today.`),
  );
}

/** Flexible week, open day: "Plan a workout here" from what is left to do. */
function flexPlanRow(st, ctx, ts, now) {
  const fw = flexWeek(st, ts);
  if (!fw) return null;
  const nameOf = (id) => getPlanFrom(st, id)?.name ?? id;
  if (!fw.unplanned.length) {
    return h('p', { class: 'muted' }, fw.todo.length ? 'Open day. Everything left this week is already on a day.' : `Open day. All ${fw.order.length} workouts are done this week.`);
  }
  return h('div', { class: 'stack' },
    h('p', { class: 'muted' }, `Open day. Still to do this week: ${fw.unplanned.map(nameOf).join(', ')}.`),
    h('label', { class: 'field' },
      h('span', {}, 'Plan a workout here'),
      h('select', {
        class: 'input',
        onChange: (e) => {
          if (!e.target.value) return;
          store.planDay(dayKey(ts), e.target.value);
          toast(`${nameOf(e.target.value)} planned for ${DAY_NAMES[new Date(ts).getDay()]}`);
          ctx.rerender();
        },
      },
        h('option', { value: '', selected: true, disabled: true }, 'Pick a workout…'),
        [...new Set(fw.unplanned)].map((id) => h('option', { value: id }, nameOf(id))),
      ),
      h('span', { class: 'muted small' }, 'Just this week. Not planning is fine too — Today offers the next one whenever you go.'),
    ),
  );
}

/** The week of the selected day: flexible-week progress and its muscle map. */
function weekCard(st, ts, now) {
  const cols = weekColumns(st, ts, now);
  const fw = flexWeek(st, ts);
  const mon = mondayOf(ts);
  const nameOf = (id) => getPlanFrom(st, id)?.name ?? id;
  return h('section', { class: 'card' },
    h('h2', { class: 'card__title' }, `Week of ${fmtDate(mon, { month: 'short', day: 'numeric' })}`),
    fw && h('p', { class: 'small' }, `Flexible week · ${fw.done.length} of ${fw.order.length} done${fw.todo.length ? ` · still to do: ${fw.todo.map(nameOf).join(', ')}` : ' · all done'}`),
    muscleMap(cols, muscleGrid(cols), { note: 'Logged days are solid; planned days and "To do" are what is still ahead.' }),
  );
}
