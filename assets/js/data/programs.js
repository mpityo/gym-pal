/**
 * Programs (spec 18): a named set of plans and the week they run on.
 *
 *   week      { 0..6: planId | null } keyed by Date.getDay(), or
 *   rotation  { plans, days } — alternate the plans over those weekdays
 *             (the 3-day full body: A, B, A one week, B, A, B the next).
 *   why       the reasoning, shown in Setup → Program.
 *
 * Your own programs and your edits to these live in state.customPrograms
 * (routines.js), the same way plans do.
 */

export const PROGRAMS = [
  {
    id: 'chest-arms-4',
    name: 'Chest & Arms Focus',
    blurb: '4 days · upper/lower · extra chest and arm work',
    week: { 1: 'upper-a', 2: 'lower-a', 4: 'upper-b', 5: 'lower-b' },
    why: [
      'About 15 sets a week for chest and 12–14 for biceps and triceps. More weekly sets means more growth, up to a point (Schoenfeld et al. 2017; Pelland et al. 2025).',
      'Every other muscle is still trained twice a week at around 10 sets, so nothing slips while you focus.',
      'Run it for 8–12 weeks, then switch to Balanced for a block. Extra volume works best in phases, not forever.',
    ],
  },
  {
    id: 'chest-arms-3',
    name: 'Chest & Arms Focus · 3 days',
    blurb: '3 days · full body · chest and arms every session',
    week: { 1: 'ca3-a', 3: 'ca3-b', 5: 'ca3-c' },
    why: [
      'For busy weeks. Chest and arms are trained in all three sessions, so they get about 14–18 sets a week: as much as the 4-day version, in fewer, shorter sessions.',
      'Legs and back drop to maintenance volume. Much less volume is enough to keep size and strength for months (Bickel et al. 2011).',
      'Chest, arms and back are trained three times a week and legs twice. Training a muscle at least twice a week beats once (Schoenfeld et al. 2016).',
    ],
  },
  {
    id: 'balanced-4',
    name: 'Balanced Upper/Lower',
    blurb: '4 days · upper/lower · most muscles about 10–12 sets',
    week: { 1: 'bal-upper-1', 2: 'bal-lower-1', 4: 'bal-upper-2', 5: 'bal-lower-2' },
    why: [
      'Every muscle twice a week, most of them at about 10–12 sets, the range most research supports for steady growth (Schoenfeld et al. 2016, 2017).',
      'Shorter sessions than the focus program: about an hour.',
      'A good default between focus blocks, or after a few weeks off.',
    ],
  },
  {
    id: 'full-body-3',
    name: 'Full Body · 3 days',
    blurb: '3 days · full body · alternates two workouts',
    rotation: { plans: ['full-a', 'full-b'], days: [1, 3, 5] },
    why: [
      'Full body A and B alternate on Monday, Wednesday and Friday, so each muscle is trained about three times a week with fewer sets per session.',
      'The simplest option if you can only train three days. Volume is lower, so expect slower gains than the 4-day programs.',
    ],
  },
];

export const PROGRAM_BY_ID = Object.fromEntries(PROGRAMS.map((p) => [p.id, p]));
