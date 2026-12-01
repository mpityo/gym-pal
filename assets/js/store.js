/**
 * All application state, persisted to localStorage on this device.
 *
 * The exercise library and plans ship with the site and are never written to.
 * What is stored is what only you can produce: the sessions you logged, your
 * notes about where machines are and how you set them up (per gym), your
 * swaps, your profile, and whatever you imported from Samsung Health.
 *
 * The Claude key is NOT in here. It lives in its own slot (see ai.js) so it can
 * never end up in an exported backup.
 */
import { PLAN_BY_ID } from './data/plans.js';
import { exercise, registerCustom } from './data/exercises.js';
import { getPlanFrom, allPlansFrom, cleanItem, isBuiltInPlan, defaultPlanItem, activeProgram, getProgramFrom, allProgramsFrom, isBuiltInProgram, weekView, mondayOf } from './routines.js';
import * as G from './gyms.js';
import { adjustRest as adjustRestPure, dayKey, upsertBodyweight, sessionBodyweight } from './metrics.js';

const KEY = 'gym-pal.v1';
const listeners = new Set();

export const defaultState = () => ({
  version: 1,
  /** finished sessions, oldest first */
  sessions: [],
  /** the session in progress, or null */
  active: null,
  profile: {
    bodyweight: null, // lb
    age: null,
    maxHr: null, // override; otherwise estimated from age
    restingHr: null,
  },
  /** saved gyms: { id, name, lat, lng, chain?, address? } */
  gyms: [],
  /** exercise id -> { where, settings } — the any-gym default, e.g. "back wall by mirrors", "seat 4" */
  machineNotes: {},
  /** gymId -> exercise id -> { where?, settings?, missing? } — what is true at that gym; wins over machineNotes */
  gymNotes: {},
  /** Spec 16: [{ date: 'YYYY-MM-DD', lb, source: 'manual' | 'watch' }], sorted by date, one per date */
  bodyweightLog: [],
  /** Spec 15: your own exercises, same shape as library entries, ids 'c-…', plus { custom: true, hidden? } */
  customExercises: [],
  /** Spec 15: planId -> { id, name, tint, items } — edited built-ins and plans you made ('p-…') */
  customPlans: {},
  /** Spec 15 (legacy): null = the built-in week; else { 0..6: planId | null }. migrate() turns it into a program. */
  schedule: null,
  /** Spec 18: the program you are on; null = derive from prefs.mode (old saves) */
  programId: null,
  /** Spec 18: programId -> { id, name, week, blurb? } — edited built-ins and programs you made ('g-…') */
  customPrograms: {},
  /** Spec 18: 'YYYY-MM-DD' -> planId | null — one date changed for that week only */
  moves: {},
  /** planId -> { [itemIndex]: exerciseId } — permanent swaps */
  swaps: {},
  /** Samsung Health import, see samsung.js */
  watch: null,
  prefs: {
    mode: '4day', // '4day' | '3day'
    restAlert: true,
    keepAwake: true,
    autoRest: true,
    /** the gym shown outside a workout; null means none picked */
    currentGymId: null,
    /** Have we ever asked the browser to persist storage (navigator.storage.persist)? */
    persistAsked: false,
    /** When "Export backup" was last used, and how many sessions existed then. */
    lastBackupAt: null,
    lastBackupSessionCount: 0,
    /** Today's backup-reminder card is hidden until this time, if set. */
    backupSnoozeUntil: null,
    restNotify: false,
    /** Spec 16: Today's "Log today's weight" card is hidden until this time, if set. */
    weighSnoozeUntil: null,
    /** Spec 14: suggest warm-up sets on the first big lift of each kind. */
    warmups: true,
    /** Spec 14: plate sizes (lb) the gym has, for the per-side breakdown. */
    plates: [45, 35, 25, 10, 5, 2.5],
  },
});

let state = load();
registerCustom(state.customExercises);

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return defaultState();
    return migrate(merge(defaultState(), JSON.parse(raw)));
  } catch {
    return defaultState();
  }
}

/**
 * Spec 16: a save from before the bodyweight log has one number in Setup.
 * Seed the log with it, dated at the first workout (or today), so past
 * workouts keep using it.
 */
export function migrate(st) {
  // Spec 18: a custom weekly schedule becomes a program of your own.
  if (st.schedule && typeof st.schedule === 'object' && !st.programId) {
    const id = 'g-mine';
    st.customPrograms = { ...(st.customPrograms ?? {}), [id]: { id, name: 'My schedule', week: { ...st.schedule } } };
    st.programId = id;
    st.schedule = null;
  }
  st.customPrograms ??= {};
  st.moves ??= {};
  if ((!st.bodyweightLog || !st.bodyweightLog.length) && Number(st.profile?.bodyweight) > 0) {
    const first = st.sessions?.length ? Math.min(...st.sessions.map((x) => x.startedAt).filter(Number.isFinite)) : Date.now();
    st.bodyweightLog = [{ date: dayKey(Number.isFinite(first) ? first : Date.now()), lb: Number(st.profile.bodyweight), source: 'manual' }];
  }
  return st;
}

/** Shallow-merge nested objects so new default keys appear after an update. */
function merge(base, saved) {
  const out = { ...base, ...saved };
  for (const key of ['profile', 'prefs']) out[key] = { ...base[key], ...(saved?.[key] ?? {}) };
  return out;
}

let saveTimer;
function persist() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flush, 150);
}

/**
 * The most recent save failure, or null. Not persisted itself — it only
 * describes what happened in this running session, since a failed save by
 * definition never made it to disk.
 */
let saveError = null;

/**
 * Write the current state to localStorage. Returns true/false instead of
 * swallowing the error, so callers (app.js) can show a sticky banner instead
 * of silently losing data once the quota (~5 MB) is hit.
 */
export function flush() {
  clearTimeout(saveTimer);
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
    saveError = null;
    notify();
    return true;
  } catch (err) {
    // The undo snapshot from a restore/erase roughly doubles what is stored.
    // Saving the real data matters more, so give that space up and retry once.
    if (dropPrevious()) {
      try {
        localStorage.setItem(KEY, JSON.stringify(state));
        saveError = null;
        notify();
        return true;
      } catch {
        // fall through to the failure path
      }
    }
    console.warn('Could not save', err);
    saveError = { name: err?.name ?? 'Error', at: Date.now() };
    notify();
    return false;
  }
}

/** { ok: true, error: null } or { ok: false, error: { name, at } }. */
export function saveStatus() {
  return { ok: !saveError, error: saveError };
}

/** Roughly how much of the ~5 MB localStorage quota the current state uses. */
export function storageEstimate() {
  return { bytes: JSON.stringify(state).length };
}

globalThis.addEventListener?.('pagehide', flush);

function notify() {
  for (const fn of listeners) fn(state);
}

function commit() {
  // Keep exercise(id) aware of your own exercises after any change.
  registerCustom(state.customExercises);
  persist();
  notify();
}

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function getState() {
  return state;
}

export function replaceState(next) {
  state = migrate(merge(defaultState(), next));
  commit();
}

export function update(fn) {
  fn(state);
  commit();
}

/** Test-only: swap the live state wholesale, bypassing localStorage. */
export function _resetForTests(next = defaultState()) {
  state = next;
  saveError = null;
  registerCustom(state.customExercises);
}

const uid = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

// ── Profile, prefs, notes ────────────────────────────────────────────────

export function setProfile(patch) {
  update((s) => Object.assign(s.profile, patch));
}

export function setPref(key, value) {
  update((s) => {
    s.prefs[key] = value;
  });
}

/** { where, settings, missing } for the exercise at a gym (default: the current gym). */
export function machineNote(exId, gymId = currentGym()) {
  return G.mergedNote(state, exId, gymId);
}

/** patch: { where?, settings?, missing? }. Without a gym it edits the any-gym default. */
export function setMachineNote(exId, patch, gymId = currentGym()) {
  update((s) => G.writeNote(s, exId, patch, gymId));
}

export function isMissing(exId, gymId = currentGym()) {
  return G.isMissing(state, exId, gymId);
}

// ── Gyms ─────────────────────────────────────────────────────────────────

export function addGym(gym) {
  const g = { id: uid(), ...gym };
  update((s) => s.gyms.push(g));
  return g;
}

export function updateGym(id, patch) {
  update((s) => {
    const g = s.gyms.find((x) => x.id === id);
    if (g) Object.assign(g, patch);
  });
}

export function removeGym(id) {
  update((s) => G.dropGym(s, id));
}

export function gym(id) {
  return state.gyms.find((g) => g.id === id) ?? null;
}

/** Id of the gym in use now, or null. */
export function currentGym() {
  return G.currentGymId(state);
}

export function setCurrentGym(id) {
  setPref('currentGymId', id ?? null);
}

export function gymsByRecent() {
  return G.gymsByRecent(state);
}

export function missingAt(gymId = currentGym()) {
  return G.missingIds(state, gymId);
}

/** Start a gym's notes from another gym's. Notes already written at the target are kept. */
export function copyGymNotes(fromId, toId) {
  update((s) => {
    const from = s.gymNotes[fromId] ?? {};
    const to = (s.gymNotes[toId] ??= {});
    for (const [exId, note] of Object.entries(from)) to[exId] = { ...note, ...to[exId] };
  });
}

/** Metres between two lat/lng points (haversine). */
export function distanceM(a, b) {
  const R = 6371000;
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

/** The saved gym you are standing in, if any is within 400 m. */
export function nearestGym(pos) {
  let best = null;
  for (const g of state.gyms) {
    if (g.lat == null) continue;
    const d = distanceM(pos, g);
    if (d <= 400 && (!best || d < best.d)) best = { gym: g, d };
  }
  return best?.gym ?? null;
}

// ── Plans with your swaps applied ────────────────────────────────────────

/**
 * Items with permanent swaps applied and anything missing at the gym
 * auto-swapped. When you have your own version of the plan, its items are
 * used as they are and the old permanent swaps are ignored.
 */
export function planItems(planId, gymId = currentGym()) {
  const custom = state.customPlans?.[planId];
  const missing = (exId) => G.isMissing(state, exId, gymId);
  return custom ? G.resolvePlanItems(custom, {}, missing) : G.resolvePlanItems(PLAN_BY_ID[planId], state.swaps[planId], missing);
}

export function setPermanentSwap(planId, index, exId) {
  if (state.customPlans?.[planId]) {
    // An edited plan: change its item directly.
    editPlan(planId, (p) => {
      if (p.items[index] && exId) p.items[index].ex = exId;
    });
    return;
  }
  update((s) => {
    s.swaps[planId] = { ...(s.swaps[planId] ?? {}) };
    if (!exId || PLAN_BY_ID[planId]?.items[index]?.ex === exId) delete s.swaps[planId][index];
    else s.swaps[planId][index] = exId;
  });
}

// ── The session in progress ──────────────────────────────────────────────

export function startSession(planId, { gymId = null, geo = null } = {}) {
  const items = planId ? planItems(planId, gymId) : [];
  const now = Date.now();
  update((s) => {
    s.active = {
      id: uid(),
      planId,
      name: getPlanFrom(state, planId)?.name ?? 'Freestyle',
      // Spec 16: the weight that is true today, so changing it later never rewrites this workout.
      bodyweight: state.profile.bodyweight ?? null,
      startedAt: now,
      endedAt: null,
      gymId,
      geo,
      current: 0,
      entries: items.map((item, i) => entryFor(item, i)),
      hr: [],
      notes: '',
    };
  });
  return state.active;
}

function entryFor(item, planIndex = null) {
  return {
    ex: item.ex,
    plannedEx: item.swappedFrom ?? item.ex,
    planIndex,
    target: {
      sets: item.sets ?? 3,
      reps: item.reps ?? null,
      secs: item.secs ?? null,
      rest: item.rest ?? 90,
      minutes: item.minutes ?? null,
      miles: item.miles ?? null,
      note: item.note ?? null,
    },
    autoSwap: item.autoSwap || undefined,
    unavailable: item.unavailable || undefined,
    sets: [],
    skipped: false,
  };
}

/**
 * Move the workout in progress to another gym. Plan entries you have not
 * touched (no sets, not swapped by hand) are re-picked for the new gym.
 */
export function setSessionGym(gymId) {
  update((s) => {
    const a = s.active;
    if (!a) return;
    a.gymId = gymId ?? null;
    s.prefs.currentGymId = a.gymId;
    if (!a.planId) return;
    const items = planItems(a.planId, a.gymId);
    a.entries = a.entries.map((e) => {
      const item = e.planIndex != null && items[e.planIndex];
      if (!item || e.sets.length || e.picked) return e;
      const next = entryFor(item, e.planIndex);
      return { ...next, target: e.target, skipped: e.skipped };
    });
  });
}

export function active() {
  return state.active;
}

export function setCurrent(i) {
  update((s) => {
    if (s.active) s.active.current = i;
  });
}

/** set: { w, reps } | { secs } | { minutes, miles } */
export function logSet(entryIndex, set) {
  update((s) => {
    const entry = s.active?.entries[entryIndex];
    if (!entry) return;
    entry.sets.push({ ...set, at: Date.now() });
    entry.skipped = false;
  });
}

/** Returns the removed set (for Undo with insertSet), or null. */
export function removeSet(entryIndex, setIndex) {
  let removed = null;
  update((s) => {
    [removed = null] = s.active?.entries[entryIndex]?.sets.splice(setIndex, 1) ?? [];
  });
  return removed;
}

/** Puts a set back at its old position in the workout in progress (Undo). */
export function insertSet(entryIndex, setIndex, set) {
  update((s) => {
    const sets = s.active?.entries[entryIndex]?.sets;
    if (sets && set) sets.splice(Math.min(setIndex, sets.length), 0, set);
  });
}

export function editSet(entryIndex, setIndex, patch) {
  update((s) => {
    const set = s.active?.entries[entryIndex]?.sets[setIndex];
    if (set) Object.assign(set, patch);
  });
}

/** reason: 'taken' | 'missing' | 'prefer' — why it was swapped (feeds the busy-times history). */
export function swapExercise(entryIndex, exId, reason) {
  update((s) => {
    const entry = s.active?.entries[entryIndex];
    if (entry && exercise(exId)) {
      entry.ex = exId;
      entry.picked = true;
      if (['taken', 'missing', 'prefer'].includes(reason)) entry.swapReason = reason;
      delete entry.autoSwap;
      delete entry.unavailable;
    }
  });
}

export function skipEntry(entryIndex, skipped = true) {
  update((s) => {
    const entry = s.active?.entries[entryIndex];
    if (entry) entry.skipped = skipped;
  });
}

export function addEntry(exId) {
  const ex = exercise(exId);
  if (!ex) return;
  const item = defaultPlanItem(exId);
  update((s) => {
    if (!s.active) return;
    s.active.entries.push(entryFor(item));
    s.active.current = s.active.entries.length - 1;
  });
}

export function addHrSample(bpm) {
  const a = state.active;
  if (!a) return;
  const t = Date.now();
  const last = a.hr[a.hr.length - 1];
  // One sample every 5 s is plenty for zones and keeps storage small.
  if (last && t - last[0] < 5000) return;
  a.hr.push([t, bpm]);
  persist();
}

/** Rest timer lives on the session so it survives a reload or a phone lock. */
export function setRest(secs) {
  update((s) => {
    if (s.active) s.active.rest = secs ? { until: Date.now() + secs * 1000, total: secs, alerted: false } : null;
  });
}

/** ±N seconds on the time left, without refilling the progress bar. */
export function adjustRest(deltaSecs) {
  update((s) => {
    if (s.active?.rest) s.active.rest = adjustRestPure(s.active.rest, deltaSecs);
  });
}

/** Marks the current rest as already alerted, so a reload does not re-alert. */
export function markRestAlerted() {
  update((s) => {
    if (s.active?.rest) s.active.rest.alerted = true;
  });
}

export function setSessionNotes(text) {
  update((s) => {
    if (s.active) s.active.notes = text;
  });
}

export function finishSession() {
  let finished = null;
  let shouldAskPersist = false;
  update((s) => {
    if (!s.active) return;
    finished = { ...s.active, endedAt: Date.now() };
    delete finished.rest;
    delete finished.current;
    // Keep only what was actually done.
    finished.entries = finished.entries.filter((e) => e.sets.length);
    if (finished.entries.length) s.sessions.push(finished);
    s.active = null;
    if (!s.prefs.persistAsked) {
      s.prefs.persistAsked = true;
      shouldAskPersist = true;
    }
  });
  if (shouldAskPersist) requestPersistentStorage();
  return finished;
}

/**
 * Ask the browser to keep this site's storage around under pressure, once
 * the first workout is finished. Fire-and-forget: there is nothing to show
 * either way (no UI if granted, nothing else changes if denied).
 */
function requestPersistentStorage() {
  try {
    navigator.storage?.persist?.();
  } catch {
    /* not supported */
  }
}

export function discardSession() {
  update((s) => {
    s.active = null;
  });
}

// ── Editing finished workouts (spec 12) ────────────────────────────────
// Every stat is derived from state.sessions on render, so edits flow into
// records, suggestions and charts with no recalculation step. Several
// metrics assume oldest-first (exerciseHistory, suggest, runs), so the list
// is re-sorted after anything that can move a session in time.

function sortSessions(s) {
  s.sessions.sort((a, b) => a.startedAt - b.startedAt);
}

function findSession(s, id) {
  return s.sessions.find((y) => y.id === id) ?? null;
}

/** patch: name, notes, gymId, startedAt, endedAt, crowd, … No-op for an unknown id. */
export function updateSession(id, patch) {
  update((s) => {
    const x = findSession(s, id);
    if (!x) return;
    Object.assign(x, patch);
    if ('startedAt' in patch || 'endedAt' in patch) sortSessions(s);
  });
}

export function getSession(id) {
  return state.sessions.find((y) => y.id === id) ?? null;
}

export function editSessionSet(id, entryIndex, setIndex, patch) {
  update((s) => {
    const set = findSession(s, id)?.entries[entryIndex]?.sets[setIndex];
    if (set) Object.assign(set, patch);
  });
}

/**
 * Removes one set. When it was the entry's last set the entry goes too, and
 * when that was the session's last entry the session goes. Returns what was
 * removed ({ set, entry, session }) so the caller can offer Undo with
 * restoreSession(), or null for unknown ids.
 */
export function removeSessionSet(id, entryIndex, setIndex) {
  let removed = null;
  update((s) => {
    const x = findSession(s, id);
    const entry = x?.entries[entryIndex];
    if (!entry || !entry.sets[setIndex]) return;
    const [set] = entry.sets.splice(setIndex, 1);
    removed = { set, entry: null, session: null };
    if (!entry.sets.length) {
      x.entries.splice(entryIndex, 1);
      removed.entry = entry;
      if (!x.entries.length) {
        s.sessions = s.sessions.filter((y) => y.id !== id);
        removed.session = x;
      }
    }
  });
  return removed;
}

/** Sets added afterwards have no time (`at: null`); rest averages skip them. */
export function addSessionSet(id, entryIndex, set) {
  update((s) => {
    const entry = findSession(s, id)?.entries[entryIndex];
    if (entry) entry.sets.push({ ...set, at: null });
  });
}

/** Adds an exercise (with the usual default target) to a finished session. Returns its index, or -1. */
export function addSessionEntry(id, exId) {
  const ex = exercise(exId);
  let index = -1;
  if (!ex) return index;
  update((s) => {
    const x = findSession(s, id);
    if (!x) return;
    x.entries.push(entryFor(defaultPlanItem(exId)));
    index = x.entries.length - 1;
  });
  return index;
}

/** Removes an exercise from a finished session. Returns the removed entry, or null. */
export function removeSessionEntry(id, entryIndex) {
  let removed = null;
  update((s) => {
    const x = findSession(s, id);
    if (!x?.entries[entryIndex]) return;
    [removed] = x.entries.splice(entryIndex, 1);
  });
  return removed;
}

/** Put a whole session back as it was (Undo): replaces the one with the same id, or re-inserts it. */
export function restoreSession(snapshot) {
  if (!snapshot?.id) return;
  const copy = JSON.parse(JSON.stringify(snapshot));
  update((s) => {
    s.sessions = s.sessions.filter((y) => y.id !== copy.id);
    s.sessions.push(copy);
    sortSessions(s);
  });
}

/**
 * A workout done without the phone: a finished session for a past date,
 * flagged `manual: true`, with no entries yet. Never touches `active`.
 */
export function addPastSession({ planId = null, startedAt, endedAt }) {
  const plan = planId ? getPlanFrom(state, planId) : null;
  const session = {
    id: uid(),
    planId: plan ? planId : null,
    name: plan?.name ?? 'Freestyle',
    startedAt,
    endedAt,
    gymId: null,
    geo: null,
    entries: [],
    hr: [],
    manual: true,
  };
  update((s) => {
    s.sessions.push(session);
    sortSessions(s);
  });
  return session;
}

export function deleteSession(id) {
  update((s) => {
    s.sessions = s.sessions.filter((x) => x.id !== id);
  });
}

export function setWatch(watch) {
  update((s) => {
    s.watch = watch;
  });
}

// ── Backup ───────────────────────────────────────────────────────────────

const PREV_KEY = 'gym-pal.v1.prev';

export function exportJson() {
  return JSON.stringify({ app: 'gym-pal', exportedAt: new Date().toISOString(), state }, null, 1);
}

/** Call once "Export backup" has actually produced a file, to drive the Today reminder. */
export function recordBackupExported() {
  update((s) => {
    s.prefs.lastBackupAt = Date.now();
    s.prefs.lastBackupSessionCount = s.sessions.length;
  });
}

/** "Later" on the Today backup-reminder card: hide it for a week. */
export function snoozeBackupReminder(days = 7) {
  update((s) => {
    s.prefs.backupSnoozeUntil = Date.now() + days * 86400000;
  });
}

/**
 * Parse and check a backup file *before* anything is replaced. Accepts the
 * export wrapper `{ app, exportedAt, state }` or a bare state object.
 * Malformed sessions/entries are dropped and counted rather than failing the
 * whole file, so one bad entry does not block the rest of the data.
 */
export function validateBackup(raw) {
  let data;
  try {
    data = typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch {
    return { ok: false, error: 'That file is not valid JSON.', summary: null, state: null };
  }

  const isWrapper = data && typeof data === 'object' && !Array.isArray(data) && data.state && typeof data.state === 'object' && !Array.isArray(data.state);
  const candidate = isWrapper ? data.state : data;
  const exportedAt = isWrapper && typeof data.exportedAt === 'string' ? data.exportedAt : null;

  if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate) || !Array.isArray(candidate.sessions)) {
    return { ok: false, error: 'That file is not a Gym Pal backup.', summary: null, state: null };
  }

  let droppedSessions = 0;
  let droppedEntries = 0;
  const sessions = [];
  for (const s of candidate.sessions) {
    if (!s || typeof s !== 'object' || typeof s.startedAt !== 'number' || !Array.isArray(s.entries)) {
      droppedSessions += 1;
      continue;
    }
    const entries = [];
    for (const e of s.entries) {
      if (!e || typeof e !== 'object' || typeof e.ex !== 'string' || !Array.isArray(e.sets)) {
        droppedEntries += 1;
        continue;
      }
      entries.push(e);
    }
    sessions.push({ ...s, entries });
  }

  const lastAt = sessions.reduce((max, s) => Math.max(max, s.startedAt), 0) || null;
  return {
    ok: true,
    error: null,
    state: { ...candidate, sessions },
    summary: { sessions: sessions.length, lastAt, exportedAt, droppedSessions, droppedEntries },
  };
}

/** Remove the restore/erase undo snapshot. True if there was one. */
function dropPrevious() {
  try {
    if (localStorage.getItem(PREV_KEY) == null) return false;
    localStorage.removeItem(PREV_KEY);
    return true;
  } catch {
    return false;
  }
}

/** Best-effort snapshot of the current state, so a restore/erase can be undone. */
function savePrevious() {
  try {
    localStorage.setItem(PREV_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

/** Replace the state with `next` (already validated), keeping an undo copy. */
export function restoreBackup(next) {
  const savedPrev = savePrevious();
  replaceState(next);
  return { savedPrev };
}

/** Same undo copy as restoreBackup, for "Erase everything". */
export function eraseAll() {
  return restoreBackup(defaultState());
}

/** Undo the last restore/erase. Returns false if there is nothing to undo. */
export function restorePrevious() {
  try {
    const raw = localStorage.getItem(PREV_KEY);
    if (!raw) return false;
    const prev = JSON.parse(raw);
    replaceState(prev);
    localStorage.removeItem(PREV_KEY);
    return true;
  } catch {
    return false;
  }
}

export function importJson(text) {
  const result = validateBackup(text);
  if (!result.ok) throw new Error(result.error);
  replaceState(result.state);
}

/**
 * The watch import can add megabytes of per-day data. If adding `watch` to
 * the current state would push it past `maxChars` (close to the ~5 MB
 * localStorage quota, minus headroom for everything else), drop the oldest
 * days until it fits.
 */
export function trimWatchToFit(nextState, maxChars = 4_000_000) {
  const watch = nextState?.watch;
  if (!watch?.days) return { state: nextState, droppedDays: 0 };
  if (JSON.stringify(nextState).length <= maxChars) return { state: nextState, droppedDays: 0 };

  const days = { ...watch.days };
  const order = Object.keys(days).sort();
  let dropped = 0;
  let trimmed = { ...nextState, watch: { ...watch, days } };
  while (order.length && JSON.stringify(trimmed).length > maxChars) {
    delete days[order.shift()];
    dropped += 1;
    trimmed = { ...nextState, watch: { ...watch, days } };
  }
  return { state: trimmed, droppedDays: dropped };
}

// ── Your own exercises (spec 15) ────────────────────────────────────────

const EX_FIELDS = ['name', 'pattern', 'track', 'load', 'step', 'muscles', 'look', 'setup', 'cues', 'mistakes', 'alts'];

function cleanExercise(data) {
  const out = {};
  for (const k of EX_FIELDS) if (data[k] !== undefined) out[k] = JSON.parse(JSON.stringify(data[k]));
  out.name = String(out.name ?? '').trim();
  return out;
}

/** Adds one of your own exercises. Returns it (with its new 'c-…' id). */
export function addCustomExercise(data) {
  const e = { ...cleanExercise(data), id: `c-${uid()}`, custom: true };
  update((s) => {
    s.customExercises = [...(s.customExercises ?? []), e];
  });
  return e;
}

export function updateCustomExercise(id, patch) {
  update((s) => {
    const e = (s.customExercises ?? []).find((x) => x.id === id);
    if (e) Object.assign(e, cleanExercise({ ...e, ...patch }));
  });
}

/**
 * Deletes one of your exercises. With logged history it is only hidden, so
 * old workouts still show its name. Returns 'hidden' | 'removed' | null.
 */
export function deleteCustomExercise(id) {
  const used = state.sessions.some((x) => x.entries.some((e) => e.ex === id)) || state.active?.entries.some((e) => e.ex === id);
  let result = null;
  update((s) => {
    const list = s.customExercises ?? [];
    const e = list.find((x) => x.id === id);
    if (!e) return;
    if (used) {
      e.hidden = true;
      result = 'hidden';
    } else {
      s.customExercises = list.filter((x) => x.id !== id);
      result = 'removed';
    }
  });
  return result;
}

/** Is this name already taken by a visible exercise (library or yours)? */
export function exerciseNameTaken(name, exceptId = null, list) {
  const n = String(name ?? '').trim().toLowerCase();
  return (list ?? []).some((e) => e.id !== exceptId && e.name.trim().toLowerCase() === n);
}

// ── Plans and the week (spec 15) ─────────────────────────────────────────

export function getPlan(id) {
  return getPlanFrom(state, id);
}

export function allPlans() {
  return allPlansFrom(state);
}

/**
 * Change a plan. The first edit of a built-in plan seeds your copy from the
 * built-in with its permanent swaps baked in, then forgets those swaps.
 */
export function editPlan(planId, fn) {
  update((s) => {
    s.customPlans ??= {};
    if (!s.customPlans[planId]) {
      const base = PLAN_BY_ID[planId];
      if (!base) return;
      const items = G.resolvePlanItems(base, s.swaps[planId], () => false).map(cleanItem);
      s.customPlans[planId] = { id: planId, name: base.name, tint: base.tint, items };
      delete s.swaps[planId];
    }
    fn(s.customPlans[planId]);
  });
}

/** Back to the built-in version of a built-in plan. */
export function resetPlan(planId) {
  if (!isBuiltInPlan(planId)) return;
  update((s) => {
    if (s.customPlans) delete s.customPlans[planId];
  });
}

/** A new empty plan, or a copy of another one. Returns its id. */
export function createPlan(name, copyFrom = null) {
  const id = `p-${uid()}`;
  const from = copyFrom ? getPlanFrom(state, copyFrom) : null;
  const items = from ? (state.customPlans?.[copyFrom] ? from.items : planItems(copyFrom, null)).map(cleanItem) : [];
  update((s) => {
    s.customPlans ??= {};
    s.customPlans[id] = { id, name: String(name || 'My plan').trim(), tint: from?.tint ?? 'orange', items };
  });
  return id;
}

/** Deletes a plan you created, and takes it off the schedule. */
export function deletePlan(planId) {
  if (isBuiltInPlan(planId)) return;
  update((s) => {
    if (s.customPlans) delete s.customPlans[planId];
    if (s.schedule) for (const d of Object.keys(s.schedule)) if (s.schedule[d] === planId) s.schedule[d] = null;
    for (const p of Object.values(s.customPrograms ?? {})) for (const d of Object.keys(p.week ?? {})) if (p.week[d] === planId) p.week[d] = null;
    for (const k of Object.keys(s.moves ?? {})) if (s.moves[k] === planId) delete s.moves[k];
  });
}

// ── Programs and this week's moves (spec 18) ─────────────────────────────

export function getProgram(id) {
  return getProgramFrom(state, id);
}

export function allPrograms() {
  return allProgramsFrom(state);
}

export function currentProgram() {
  return activeProgram(state);
}

/** Switch program. prefs.mode follows along for anything still reading it. */
export function setProgram(id) {
  const p = getProgramFrom(state, id);
  if (!p) return;
  update((s) => {
    s.programId = id;
    s.schedule = null;
    s.prefs.mode = p.rotation ? '3day' : '4day';
  });
}

/** A copy of a program's week as { 0..6: planId } — a rotation becomes A, B, A. */
function fixedWeek(p) {
  if (!p) return {};
  if (p.rotation) return Object.fromEntries(p.rotation.days.map((d, i) => [d, p.rotation.plans[i % p.rotation.plans.length]]));
  return { ...(p.week ?? {}) };
}

/**
 * Change one weekday of the program you are on, from now on. A built-in
 * program keeps your version (Reset brings the built-in back); a rotation
 * program becomes a new program of your own with a fixed week.
 */
export function setScheduleDay(day, planId) {
  const p = activeProgram(state);
  update((s) => {
    s.customPrograms ??= {};
    if (!p || p.rotation || p.legacy) {
      const id = `g-${uid()}`;
      const week = p?.rotation ? {} : fixedWeek(p);
      week[day] = planId || null;
      s.customPrograms[id] = { id, name: p?.legacy ? 'My schedule' : 'My program', week };
      s.programId = id;
      s.schedule = null;
      s.prefs.mode = '4day';
      return;
    }
    const mine = s.customPrograms[p.id] ?? { id: p.id, name: p.name, week: fixedWeek(p) };
    mine.week = { ...(mine.week ?? {}), [day]: planId || null };
    s.customPrograms[p.id] = mine;
    s.programId = p.id;
  });
}

/**
 * Spec 19: fixed days, or a flexible week (the same workouts, in order, on
 * whatever days you train). The week's order is kept either way.
 */
export function setProgramFlex(id, flex) {
  const p = getProgramFrom(state, id);
  if (!p || p.rotation) return;
  update((s) => {
    s.customPrograms ??= {};
    const mine = s.customPrograms[id] ?? { id, name: p.name, week: fixedWeek(p) };
    mine.flex = !!flex;
    // A built-in back to its defaults is not "edited".
    const base = isBuiltInProgram(id) ? getProgramFrom({}, id) : null;
    if (base && !mine.flex && JSON.stringify(mine.week) === JSON.stringify(base.week) && mine.name === base.name) delete s.customPrograms[id];
    else s.customPrograms[id] = mine;
  });
}

/**
 * Put a workout on one date (null clears it), that week only. In a
 * flexible week this is how you plan ahead; in a fixed week it overrides
 * the usual plan for that date.
 */
export function planDay(key, planId) {
  const ts = new Date(`${key}T12:00:00`).getTime();
  const usual = weekView({ ...state, moves: {} }, ts).find((d) => d.key === key)?.plan ?? null;
  update((s) => {
    s.moves ??= {};
    if ((planId ?? null) === usual) delete s.moves[key];
    else s.moves[key] = planId ?? null;
  });
}

/** Back to the built-in version of a built-in program. */
export function resetProgram(id) {
  if (!isBuiltInProgram(id)) return;
  update((s) => {
    if (s.customPrograms) delete s.customPrograms[id];
  });
}

/** A new program, empty or copied from another (its week). Returns its id. */
export function createProgram(name, copyFrom = null) {
  const id = `g-${uid()}`;
  const from = copyFrom ? getProgramFrom(state, copyFrom) : null;
  update((s) => {
    s.customPrograms ??= {};
    s.customPrograms[id] = { id, name: String(name || 'My program').trim(), blurb: from ? `Started from ${from.name}` : '', week: fixedWeek(from) };
  });
  return id;
}

export function renameProgram(id, name) {
  const n = String(name ?? '').trim();
  if (!n) return;
  update((s) => {
    const base = getProgramFrom(s, id);
    if (!base) return;
    s.customPrograms ??= {};
    s.customPrograms[id] = { ...(s.customPrograms[id] ?? { id, week: fixedWeek(base) }), name: n };
  });
}

/** Deletes a program you made. If it was in use, you go back to the default. */
export function deleteProgram(id) {
  if (isBuiltInProgram(id)) return;
  update((s) => {
    if (s.customPrograms) delete s.customPrograms[id];
    if (s.programId === id) {
      s.programId = 'chest-arms-4';
      s.prefs.mode = '4day';
    }
  });
}

/**
 * Move the workout on one date to another date in the same week, for that
 * week only. If the other date has a workout too, they swap. A day that
 * ends up back on its usual plan drops its move.
 */
export function moveWorkout(fromKey, toKey) {
  const toTs = new Date(`${toKey}T12:00:00`).getTime();
  const fromTs = new Date(`${fromKey}T12:00:00`).getTime();
  if (mondayOf(toTs) !== mondayOf(fromTs) || fromKey === toKey) return false;
  const days = weekView(state, fromTs);
  const from = days.find((d) => d.key === fromKey);
  const to = days.find((d) => d.key === toKey);
  if (!from?.plan || !to || to.rotation) return false;
  const usual = Object.fromEntries(weekView({ ...state, moves: {} }, fromTs).map((d) => [d.key, d.plan]));
  update((s) => {
    s.moves ??= {};
    for (const [key, plan] of [[toKey, from.plan], [fromKey, to.plan ?? null]]) {
      if ((usual[key] ?? null) === plan) delete s.moves[key];
      else s.moves[key] = plan;
    }
    // Keep it small: moves older than 8 weeks are history.
    const cutoff = dayKey(Date.now() - 56 * 86400000);
    for (const key of Object.keys(s.moves)) if (key < cutoff) delete s.moves[key];
  });
  return true;
}

/** Undo every move in the week containing ts. */
export function resetWeekMoves(ts) {
  const keys = weekView(state, ts).map((d) => d.key);
  update((s) => {
    for (const k of keys) if (s.moves) delete s.moves[k];
  });
}

/** Any moves in the week containing ts? */
export function weekHasMoves(ts) {
  return weekView(state, ts).some((d) => d.moved);
}

// ── Bodyweight over time (spec 16) ───────────────────────────────────────

/**
 * Log a weigh-in for a date (default today). Manual beats watch on the same
 * date. profile.bodyweight follows the latest *date* in the log, so existing
 * readers keep working.
 */
export function logBodyweight(lb, date = dayKey(Date.now()), source = 'manual') {
  const n = Math.round(Number(lb) * 10) / 10;
  if (!(n > 0)) return;
  update((s) => {
    s.bodyweightLog = upsertBodyweight(s.bodyweightLog, { date, lb: n, source });
    s.profile.bodyweight = s.bodyweightLog[s.bodyweightLog.length - 1].lb;
  });
}

/** Returns the removed entry (for Undo), or null. */
export function removeBodyweight(date) {
  let removed = null;
  update((s) => {
    const i = (s.bodyweightLog ?? []).findIndex((e) => e.date === date);
    if (i < 0) return;
    [removed] = s.bodyweightLog.splice(i, 1);
    s.profile.bodyweight = s.bodyweightLog.length ? s.bodyweightLog[s.bodyweightLog.length - 1].lb : null;
  });
  return removed;
}

/** For the metrics: (session) => the bodyweight that was true for that workout. */
export function bw() {
  const log = state.bodyweightLog;
  const fallback = state.profile.bodyweight;
  return (session) => sessionBodyweight(session, log, fallback);
}
