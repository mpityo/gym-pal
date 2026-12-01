import { h, toast, fmtRel, download } from '../util.js';
import * as store from '../store.js';
import { PLAN_BY_ID } from '../data/plans.js';
import { getPlanFrom, allPlansFrom, weekSchedule, weekView, rotationOf, activeProgram, programPlanIds, flexWeek, pickNext } from '../routines.js';
import { exerciseOr } from '../data/exercises.js';
import { suggest, weekStart, dayKey, sessionSummary, muscleSets, addDays, fmtLb, fmtDuration, shouldShowBackupReminder, crowdGrid, crowdHint, plateText, estimateMinutes, shouldAskWeight, parseAmount } from '../metrics.js';
import { targetText, pickGym, gymChip, exerciseThumb } from './common.js';
import { stepper } from './sets.js';
import { MUSCLES } from '../data/exercises.js';

/**
 * Which plan today is, and which plans this week are still undone. Reads the
 * active program (spec 18) through weekView, so this week's moves and
 * workouts done on another day count the same way they show on the calendar.
 */
export function todayPlan(state, now = Date.now()) {
  const sessions = state.sessions;
  const week = weekStart(now);
  const sessionsThisWeek = sessions.filter((s) => s.startedAt >= week);
  const today = new Date(now).getDay();
  const doneToday = sessions.some((s) => dayKey(s.startedAt) === dayKey(now));

  const rot = rotationOf(state);
  if (rot) {
    // Alternate the rotation's plans, picking up after the last one done.
    const last = [...sessions].reverse().find((s) => rot.plans.includes(s.planId));
    const next = rot.plans[last ? (rot.plans.indexOf(last.planId) + 1) % rot.plans.length : 0];
    const weekTarget = rot.days.length;
    // Repeats of a rotation plan still count, up to the weekly target; anything
    // past that (and any Freestyle session) is "extra", shown separately.
    const weekDone = Math.min(sessionsThisWeek.filter((s) => rot.plans.includes(s.planId)).length, weekTarget);
    const extra = sessionsThisWeek.length - weekDone;
    const isDay = rot.days.includes(today);
    return { planId: next, rest: !isDay, doneToday, missed: [], weekDone, weekTarget, extra, label: isDay ? 'Today' : 'Next' };
  }

  // Flexible week (spec 19): the program's workouts in order, any days.
  const fw = flexWeek(state, now);
  if (fw) {
    const days = weekView(state, now);
    const entry = days.find((d) => d.key === dayKey(now));
    const weekTarget = fw.order.length;
    const weekDone = fw.done.length;
    const extra = sessionsThisWeek.length - weekDone;
    const base = { missed: [], weekDone, weekTarget, extra, flex: true };
    const entryDone = entry?.plan && (entry.sessions.some((s) => s.planId === entry.plan) || entry.doneOn);
    if (entry?.plan && !entryDone) return { ...base, planId: entry.plan, rest: false, doneToday, label: 'Today' };
    if (!fw.todo.length) return { ...base, planId: fw.order[0] ?? 'upper-a', rest: true, restNote: 'Rest up', doneToday, label: 'Next week' };
    // Unpinned workouts first; pinned ones wait for their day.
    const pick = pickNext(state, fw.unplanned.length ? fw.unplanned : fw.todo, now);
    return { ...base, planId: pick.planId, hint: pick.hint, rest: false, doneToday, label: 'Up next' };
  }

  const days = weekView(state, now);
  const todayIdx = days.findIndex((d) => d.key === dayKey(now));
  const entry = days[todayIdx];
  // A planned day is done if its plan was logged that day, or anywhere else
  // this week (each session counts once — see weekView).
  const isDone = (d) => d.sessions.some((s) => s.planId === d.plan) || !!d.doneOn;
  const planned = days.map((d, i) => ({ ...d, i })).filter((d) => d.plan);
  const missed = [...new Set(planned.filter((d) => d.i < todayIdx && !isDone(d)).map((d) => d.plan))];
  const upcoming = planned.find((d) => d.i > todayIdx && !isDone(d))?.plan ?? planned[0]?.plan ?? weekSchedule(state).find((d) => d.plan)?.plan ?? 'upper-a';
  // One workout per planned day (4 for the built-in week). A Freestyle
  // session or a repeat of the same plan does not inflate the count.
  const weekTarget = planned.length;
  const weekDone = planned.filter(isDone).length;
  const extra = sessionsThisWeek.length - weekDone;
  if (entry?.plan) {
    return { planId: entry.plan, rest: false, doneToday: doneToday || isDone(entry), missed, weekDone, weekTarget, extra, label: 'Today' };
  }
  return { planId: missed[0] ?? upcoming, rest: true, restNote: entry?.note, doneToday, missed, weekDone, weekTarget, extra, label: missed.length ? 'Catch up' : 'Next' };
}

/** { gymId, geo, certain }: certain only when GPS puts you inside a saved gym. */
async function locate() {
  const st = store.getState();
  const withCoords = st.gyms.filter((g) => g.lat != null);
  if (!withCoords.length || !navigator.geolocation) return { gymId: null, geo: null, certain: false };
  try {
    const pos = await new Promise((res, rej) => navigator.geolocation.getCurrentPosition(res, rej, { timeout: 6000, maximumAge: 120000 }));
    const geo = { lat: +pos.coords.latitude.toFixed(5), lng: +pos.coords.longitude.toFixed(5), acc: Math.round(pos.coords.accuracy) };
    const g = store.nearestGym(geo);
    return { gymId: g?.id ?? null, geo, certain: !!g };
  } catch {
    return { gymId: null, geo: null, certain: false };
  }
}

let starting = false;

/** `btn` is the tapped button, if any: disabled and relabelled while locating. */
export async function start(planId, ctx, btn) {
  if (store.active()) {
    ctx.go('workout');
    return;
  }
  if (starting) return; // a tap is already in flight — ignore the extra tap
  starting = true;
  let prevLabel;
  if (btn) {
    prevLabel = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Finding your gym…';
  }
  try {
    const where = await locate();
    const gyms = store.getState().gyms;
    if (!where.certain) {
      if (gyms.length >= 2) {
        const picked = await pickGym({ current: store.currentGym(), intro: 'Your location did not match a saved gym. Notes and swaps follow the gym you pick.' });
        if (picked === undefined) return;
        where.gymId = picked;
      } else if (gyms.length === 1) {
        where.gymId = gyms[0].id;
      }
    }
    if (store.active()) {
      // A session appeared while we were locating (e.g. resumed elsewhere).
      ctx.go('workout');
      return;
    }
    if (gyms.length) store.setCurrentGym(where.gymId);
    store.startSession(planId, { gymId: where.gymId, geo: where.geo });
    const g = where.gymId && store.gym(where.gymId);
    toast(g ? `Started at ${g.name}` : 'Workout started');
    ctx.go('workout');
  } finally {
    starting = false;
    if (btn) {
      btn.disabled = false;
      btn.textContent = prevLabel;
    }
  }
}

export function renderToday(ctx) {
  const st = store.getState();
  const bw = store.bw();
  const plan = todayPlan(st);
  const p = getPlanFrom(st, plan.planId) ?? PLAN_BY_ID['upper-a'];
  const items = store.planItems(plan.planId);
  const now = Date.now();
  const week = weekStart(now);

  const thisWeek = st.sessions.filter((s) => s.startedAt >= week);
  const weekTon = thisWeek.reduce((a, s) => a + sessionSummary(s, bw).tonnage, 0);
  const { sets } = muscleSets(st.sessions, week, addDays(week, 7));
  const low = Object.entries(sets).filter(([m, v]) => v > 0 && v < 10).map(([m]) => MUSCLES[m]);

  const strip = h(
    'ol',
    { class: 'week' },
    weekView(st, now).map((d) => {
      const done = d.sessions.length > 0;
      const early = !done && !!d.doneOn;
      const isToday = d.key === dayKey(now);
      const name = d.rotation ? 'Full' : d.plan ? getPlanFrom(st, d.plan)?.name ?? 'Plan' : done ? d.sessions[0].name : d.flex ? 'Open' : 'Rest';
      const doneLabel = early ? `done ${new Date(d.doneOn + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'short' })}` : '';
      // Each day opens the calendar on that date (spec 17).
      return h(
        'li',
        { class: `week__day${isToday ? ' is-today' : ''}${done ? ' is-done' : ''}${early ? ' is-early' : ''}${d.plan || d.rotation ? '' : ' is-rest'}${d.moved ? ' is-moved' : ''}` },
        h('button', { class: 'week__btn', type: 'button', 'aria-label': `${d.label}: ${done ? 'done' : early ? `${name}, ${doneLabel}` : name}${d.moved ? ', moved this week' : ''}. Open in calendar`, onClick: () => ctx.go(`calendar/${d.key}`) },
          h('span', { class: 'week__label' }, d.label),
          h('span', { class: 'week__mark' }, done || early ? '✓' : ''),
          h('span', { class: 'week__plan' }, early ? doneLabel : name),
        ),
      );
    }),
  );

  const crowd = crowdHint(crowdGrid(st.sessions, store.currentGym()), now);

  const preview = h(
    'ol',
    { class: 'preview' },
    items.map((item) => {
      const ex = exerciseOr(item.ex);
      const sug = suggest(item.ex, { sets: item.sets, reps: item.reps, secs: item.secs, miles: item.miles, minutes: item.minutes }, st.sessions, bw);
      const note = store.machineNote(item.ex);
      return h(
        'li',
        { class: `preview__item${ex.track === 'cardio' ? ' is-cardio' : ''}` },
        exerciseThumb(item.ex),
        h(
          'button',
          { class: 'preview__name linkish', type: 'button', onClick: () => ctx.go(`machine/${item.ex}`) },
          ex.name,
          item.autoSwap
            ? h('span', { class: 'tag' }, 'not at this gym → swapped')
            : item.unavailable
              ? h('span', { class: 'tag tag--warn' }, 'not at this gym')
              : item.swappedFrom && h('span', { class: 'tag' }, 'swapped'),
        ),
        h('span', { class: 'preview__target' }, targetText({ sets: item.sets, reps: item.reps, secs: item.secs, miles: item.miles, minutes: item.minutes }, ex)),
        sug?.text && ex.track !== 'cardio' && h('span', { class: `preview__sug${sug.up ? ' is-up' : sug.deload ? ' is-deload' : ''}` }, sug.up ? `↑ ${sug.text}` : sug.deload ? `↓ ${sug.text} (deload)` : sug.text),
        ex.load === 'plates' && sug?.w > 0 && h('span', { class: 'preview__plates' }, plateText(sug.w, st.prefs.plates)),
        note.where && h('span', { class: 'preview__where' }, `📍 ${note.where}`),
      );
    }),
  );

  const a = store.active();
  const chip = gymChip(ctx);
  return h(
    'div',
    { class: 'page' },
    a &&
      h(
        'section',
        { class: 'card card--live' },
        h('div', { class: 'card__head' }, h('h2', { class: 'card__title' }, `${a.name} in progress`), h('span', { class: 'mono', 'data-elapsed': a.startedAt })),
        h('button', { class: 'btn btn--primary btn--block', type: 'button', onClick: () => ctx.go('workout') }, 'Resume workout'),
      ),
    chip && h('div', { class: 'row row--wrap' }, chip),
    h('section', { class: 'card' },
      h('div', { class: 'card__head' },
        h('h2', { class: 'card__title' }, 'This week'),
        h('span', { class: 'muted mono' }, `${plan.weekDone}/${plan.weekTarget} workouts${plan.extra ? ` · +${plan.extra} extra` : ''}`),
      ),
      strip,
      h('button', { class: 'linkish small', type: 'button', onClick: () => ctx.go('calendar') }, 'Calendar ›'),
    ),

    !a &&
      h(
        'section',
        { class: `card card--plan tint-${p.tint}` },
        h(
          'div',
          { class: 'card__head' },
          h('div', {}, h('p', { class: 'eyebrow' }, plan.rest ? `Rest day · ${plan.label}` : plan.doneToday ? 'Done for today · next time' : plan.label), h('h2', { class: 'plan-title' }, p.name)),
          h('span', { class: 'muted small' }, `${items.filter((i) => exerciseOr(i.ex).track !== 'cardio').length} lifts · ~${Math.round(estimateMinutes(items))} min`),
        ),
        plan.hint && h('p', { class: 'small' }, `↻ ${plan.hint}`),
        plan.flex && !plan.rest && h('p', { class: 'muted small' }, flexLine(st, now)),
        crowd && h('p', { class: 'muted small' }, crowd.text),
        plan.rest && plan.restNote && h('p', { class: 'muted' }, plan.weekDone >= plan.weekTarget ? `All ${plan.weekTarget} done this week. ${plan.restNote} — ${p.name} is up next.` : `${plan.restNote}. ${plan.missed.length === 1 ? `${getPlanFrom(st, plan.missed[0])?.name} got skipped this week — want to catch up?` : plan.missed.length > 1 ? `${plan.missed.length} workouts are still open this week. Catch up with the first one, or just pick up the plan on Monday.` : 'Or start the next workout early.'}`),
        preview,
        h('button', { class: 'btn btn--primary btn--block btn--big', type: 'button', onClick: (e) => start(plan.planId, ctx, e.currentTarget) }, `Start ${p.name}`),
      ),

    !a &&
      h(
        'section',
        { class: 'card' },
        h('h2', { class: 'card__title' }, 'Or pick another'),
        h(
          'div',
          { class: 'choice-grid' },
          // Your program's plans first, then plans you made (spec 18).
          [...programPlanIds(activeProgram(st)).map((id) => getPlanFrom(st, id)).filter(Boolean), ...allPlansFrom(st).filter((x) => !x.builtIn && !programPlanIds(activeProgram(st)).includes(x.id))].filter((x) => x.id !== plan.planId).map((x) => {
            const last = [...st.sessions].reverse().find((s) => s.planId === x.id);
            return h(
              'button',
              { class: `choice tint-${x.tint}`, type: 'button', onClick: (e) => start(x.id, ctx, e.currentTarget) },
              h('strong', {}, x.name),
              h('span', { class: 'muted small' }, last ? `Last: ${fmtRel(last.startedAt)}` : 'Not done yet'),
            );
          }),
          h('button', { class: 'choice', type: 'button', onClick: (e) => start(null, ctx, e.currentTarget) }, h('strong', {}, 'Freestyle'), h('span', { class: 'muted small' }, 'Add exercises as you go')),
        ),
      ),

    thisWeek.length > 0 &&
      h(
        'section',
        { class: 'card' },
        h('h2', { class: 'card__title' }, 'So far this week'),
        h(
          'div',
          { class: 'stat-grid' },
          stat(fmtLb(weekTon), 'lb lifted'),
          stat(String(thisWeek.reduce((a2, s) => a2 + sessionSummary(s, bw).workSets, 0)), 'sets'),
          stat(fmtDuration(thisWeek.reduce((a2, s) => a2 + sessionSummary(s, bw).durationMin, 0)), 'in the gym'),
        ),
        low.length > 0 && h('p', { class: 'muted small' }, `Under 10 sets so far: ${low.join(', ')}. That is fine mid-week — see Stats for the full picture.`),
      ),

    !a && shouldAskWeight(st.bodyweightLog, st.prefs, now) && weighCard(st, ctx),

    shouldShowBackupReminder(st, now) &&
      h(
        'section',
        { class: 'card card--tip' },
        h('h2', { class: 'card__title' }, 'Back up your data'),
        h('p', {}, `You have ${st.sessions.length} workouts that are only on this phone. Export a backup.`),
        h(
          'div',
          { class: 'row row--wrap' },
          h('button', {
            class: 'btn btn--primary',
            type: 'button',
            onClick: () => {
              download(`gym-pal-backup-${new Date().toISOString().slice(0, 10)}.json`, store.exportJson());
              store.recordBackupExported();
              toast('Backup exported');
              ctx.rerender();
            },
          }, 'Export backup'),
          h('button', {
            class: 'btn btn--ghost',
            type: 'button',
            onClick: () => {
              store.snoozeBackupReminder();
              toast('Reminding again in 7 days');
              ctx.rerender();
            },
          }, 'Later'),
        ),
      ),

    st.sessions.length === 0 &&
      !a &&
      h(
        'section',
        { class: 'card card--tip' },
        h('h2', { class: 'card__title' }, 'First time?'),
        h('ul', { class: 'steps' },
          h('li', {}, 'Go light for the first two weeks. The app suggests a weight once you have logged one session.'),
          h('li', {}, 'Tap any exercise to see what the machine looks like, how to set it up, and good swaps.'),
          h('li', {}, 'Add your bodyweight and age in Setup so heart-rate zones and bodyweight moves count properly.'),
        ),
      ),
  );
}

/** "Flexible week · 2 of 4 done · still to do: Upper B, Lower B". */
function flexLine(st, now) {
  const fw = flexWeek(st, now);
  if (!fw) return '';
  const left = fw.todo.map((id) => getPlanFrom(st, id)?.name ?? id);
  return `Flexible week · ${fw.done.length} of ${fw.order.length} done${left.length ? ` · still to do: ${left.join(', ')}` : ''}`;
}

function stat(value, label) {
  return h('div', { class: 'stat' }, h('span', { class: 'stat__value' }, value), h('span', { class: 'stat__label' }, label));
}


export { stat };

/** "Log today's weight": at most weekly, pre-filled with the last value, snoozable. */
function weighCard(st, ctx) {
  const last = st.bodyweightLog?.[st.bodyweightLog.length - 1]?.lb ?? st.profile.bodyweight ?? '';
  const d = { w: last };
  return h(
    'section',
    { class: 'card card--slim' },
    h('div', { class: 'card__head' }, h('h2', { class: 'card__title' }, "Log today's weight"), h('span', { class: 'muted small' }, 'once a week is plenty')),
    h('div', { class: 'row row--wrap weigh' },
      stepper('Bodyweight lb', d.w, 0.5, (v) => (d.w = v), { decimals: true }),
      h('button', {
        class: 'btn btn--primary',
        type: 'button',
        onClick: () => {
          const n = parseAmount(d.w);
          if (n === null || n < 50 || n > 700) return toast('Enter your weight in pounds');
          store.logBodyweight(n);
          toast(`Logged ${n} lb`);
          ctx.rerender();
        },
      }, 'Save'),
      h('button', { class: 'btn btn--ghost', type: 'button', onClick: () => { store.setPref('weighSnoozeUntil', Date.now() + 7 * 86400000); ctx.rerender(); } }, 'Not now'),
    ),
  );
}
