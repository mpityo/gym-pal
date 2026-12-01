# Gym Pal

A workout tracker for any gym with machines, cables and dumbbells. It's a static site with no server, no accounts and no build step, hosted on GitHub Pages. You can install it to your phone's home screen and it works offline.

## What it does

| Tab | What it's for |
| --- | --- |
| **Today** | Shows the week at a glance and today's workout from the plan, with a suggested weight for every lift and where each machine is in your gym. Tap Start. Tap a day, or **Calendar ›**, for the month view. |
| **Workout** | Live during a session. Big +/− steppers for weight and reps (tap a logged set to fix a typo without losing its time), a rest timer that beeps and vibrates — even if you've switched to Machines or another tab — and a **Swap** button for when a machine is taken. It also has a how-to for every exercise, a plank stopwatch, cardio time plus whatever the machine shows (distance and incline on a treadmill, level and distance on a bike or elliptical, level, floors and steps on a Stairmaster), and live heart rate. |
| **Machines** | 62 machines and exercises, each with a reference photo (start and end position) and room for your own photo of the actual machine at each gym, what it looks like, how to set it up, form cues, common mistakes and good swaps. You can save notes on where each one is and your seat or pad settings, per gym, and mark one as not at your gym. Each page also shows your history and strength trend for that exercise. |
| **Stats** | Total weight moved (with a real-world comparison), sets per muscle this week against the 10-set target, weekly volume, pushed/pulled/legs split, strength trends, personal records, machine usage, swaps, rest times, a training heatmap, mile-run pace, and Galaxy Watch heart-rate zones, calories, steps, sleep and daily low heart rate. |
| **History** | Every workout with its sets, gym, duration and heart rate. Tap **Edit** to fix sets, exercises, notes, gym, date or duration after the fact, or **+ Log a past workout** to record one you did without the phone. Deletes can be undone from the toast. |
| **Setup** | Bodyweight (each change is a dated weigh-in; Today asks at most weekly, Stats shows the trend, and Galaxy Watch weigh-ins can be added after an import) and age, your program (Chest & Arms Focus, its 3-day version, Balanced, Full Body, or your own), rest-timer and background-notification toggles, gyms (add, rename, re-locate, copy notes), watch import, Bluetooth heart rate, Claude key, and backup/restore. |

### Programs and plans

A **plan** is one workout (Upper A, Lower B, Focus C…). A **program** is a named set of plans and the week they run on. You're on one program at a time. Today, the week strip and the calendar all follow it. Pick one in **Setup → Program**: tap one to see why it's built that way, its workouts, and its weekly sets per muscle, then **Switch**.

| Program | Week | What it's for |
| --- | --- | --- |
| **Chest & Arms Focus** (default) | Mon Upper A · Tue Lower A · Thu Upper B · Fri Lower B | About 15 weekly sets for chest and 12–14 for biceps and triceps. Every other muscle is still trained twice a week. Lower A has a hip thrust, back extension and a Stairmaster finisher. About 60–75 min a session. |
| **Chest & Arms Focus · 3 days** | Mon Focus A · Wed Focus B · Fri Focus C | For busy weeks. Chest and arms every session, legs and back at maintenance volume (Bickel et al. 2011). About an hour. |
| **Balanced Upper/Lower** | Mon Upper 1 · Tue Lower 1 · Thu Upper 2 · Fri Lower 2 | Most muscles at about 10–12 sets. The default between focus blocks. About 50–55 min. |
| **Full Body · 3 days** | Mon/Wed/Fri, alternating Full body A and B | The simplest option for three days a week. |

The reasoning: more weekly sets grow a muscle more, up to a point (Schoenfeld et al. 2017; Pelland et al. 2025), and training it twice a week beats once (Schoenfeld et al. 2016). A focus program pushes the muscles you care about now and keeps the rest at a level that holds on to what you have. Run a focus block for 8–12 weeks, then a Balanced block. The built-in programs live in `assets/js/data/programs.js` and their plans in `assets/js/data/plans.js`.

**+ New program** makes your own, empty or as a copy of another one's week. You can rename or delete your own programs. Changing a weekday (in Setup → Plans or on the calendar) edits the program you're on from then on. A built-in program keeps your edited week, and **Reset its week** brings the original back. A 3-day rotation becomes a new program of your own with a fixed week. Saves from before programs keep working: a custom schedule becomes a program called "My schedule".

**Fixed days or a flexible week.** Under Setup → Program, **Fixed days** gives each workout its weekday. **Flexible** keeps the same workouts, in the same order, but they aren't tied to days. Today offers the next one you haven't done this week, whatever day you go, until all of them are done. If the next one in order would hit the same main muscles hard (3+ sets) as a workout you did yesterday or earlier today, it offers the next one that doesn't, so each muscle gets about 48 hours, and says why. On the calendar, an open day has **Plan a workout here** if you want to plan ahead, and **Take it off this day** undoes it. The 3-day full-body rotation is already flexible, so it has no switch.

**Muscle map.** A grid with muscles down the side and workouts or days across. Each cell is the sets that muscle gets (helping muscles count ½). The last column is the week's total in green (10+), amber (6–9) or red (under 6), and ×N is how many days it gets 2+ sets. Below it, the map lists any muscle under 6 sets or trained on only one day. You can see it in three places:
- **Setup → Program**, for your program's usual week
- each program's detail sheet, to compare before switching
- the calendar's **Week of…** card, for a real week: logged days solid, planned days lighter, and a dashed **To do** column for what's left in a flexible week

### Calendar

**Today → Calendar ›** (or tap any day in the week strip) opens a month view. Past days show the workouts you logged (✓, in the plan's colour). Today and later show what your program has planned. Tap a day to see its workout. Past days open the logged session, and upcoming days list the exercises. Today also gets a Start button.

- **Done on another day counts.** If you do Thursday's Upper B on Wednesday, Thursday shows a faded ✓ and "already done this week", the week strip shows "done Wed", and Today marks Thursday done. Each workout you log counts once, so doing Upper A on Monday doesn't also tick a second Upper A later that week.
- **Move a workout this week only.** On an upcoming day, **Move {plan}, this week only** moves it to another day from today to Sunday. Moving it onto a day that has its own workout swaps the two. Both days get a ↔ mark, and the next week is back to normal. **Undo this week's moves** puts the week back. Days whose workout is already done can't be swapped.
- **Every {weekday}** changes your program's week from then on, the same setting as Setup → Plans.

**Setup → Plans** lists the workouts in your program and any you made, and lets you change any of them: sets, rep range (or seconds, minutes, miles), rest, notes and order. You can add or remove exercises, reset a built-in plan to its default, create new plans (empty, or a copy of another), and pick a plan or Rest for each weekday of your program. Under the editor, a live summary shows the estimated minutes and the weekly sets per muscle across the scheduled plans against the 10-set line, so a hand-edited plan stays sensible. Workouts already started or finished never change when a plan does.

**Machines → + Add your own** adds an exercise that is not in the library: its name, type (stack, plate-loaded, dumbbells, bodyweight, timed hold, cardio), movement, main and helping muscles, weight step, and optional description, set-up, cues and swaps. Your own exercises work everywhere the library ones do and are tagged **yours**. Deleting one that has history only hides it, so old workouts still read correctly. When **What's this machine?** finds a machine that is not in the library, it offers to add it with the form pre-filled.

To always use a different exercise in a plan, swap it during a workout and tick **Always use the swap**. The swap then sticks for that plan at every gym. If one gym just doesn't have the machine, mark it **Not at this gym** instead (see Gyms below).

### Gyms

Save each gym you train at in **Setup → Gyms** (best done while standing in it, so it gets a location). When you start a workout, the app checks your location once. If it can't tell which gym you're at and you've saved two or more, it asks. You can change the gym from the workout header during a workout, or from a past workout in History.

- **Notes are per gym.** "Where it is" and seat settings you write are saved for the gym you're at. Notes written before you had more than one gym are the default and show at every gym until you write a different one there.
- **Not at this gym.** On a machine's page or its how-to sheet, tick **Not at {gym}**. Plans then use the first listed swap that gym does have, only at that gym. The Today preview tags it "not at this gym → swapped". If none of the swaps are there, it is tagged "not at this gym" so you can pick something else.
- With two or more gyms, Today and Machines show a 📍 chip to switch which gym you're looking at, and Machines gets an **At my gym** filter.

### How weights are suggested

It uses double progression, as described in the ACSM 2009 position stand. You stay at a weight until every set reaches the top of the rep range, then go up one step: 5 lb for most machines and 10 lb for leg press and squats. If any set falls below the bottom of the range, you stay at that weight. The first time you do an exercise, it asks you to find a weight you could do about two more reps with than the target.

If you stall — three sessions in a row at the same top weight, none with every set at the top of the range, and no more total reps at that weight than three sessions ago — it suggests a deload instead (shown with ↓): about 10% lighter, rounded down to the machine's step, for clean sets at the top of the range. The normal rules then build you back up.

While you log, the open exercise shows last time's sets as pills (the one for the set you're about to do is highlighted, and tapping one copies it into the steppers). Each logged set shows how it compares with the same set last time (▲ +1 rep, ▲ +5 lb, =, ▼ −2 reps). Beating a record (estimated 1-rep max, heaviest set, least assistance, longest hold) shows a toast immediately and tags the set **PR**; the first time you do an exercise never counts as a record.

### The rest timer

The rest timer lives on the session, not on the Workout screen, so it alerts once wherever you are when it ends — even on Machines, Stats or History — and gives you a one-tap way back to the workout. If you come back long after it ended (say the phone was locked), it won't beep again; it just tells you how long ago it finished. −15/+15 change the time left without refilling the progress bar.

With **Notify me if rest ends while the app is in the background** turned on in Setup (it asks for notification permission the first time), a system notification appears if the rest ends while the app isn't the visible tab, and tapping it opens the workout. This is best-effort: if the screen is locked, the phone may delay or drop it, same as any other web notification. Keeping the screen on (the toggle above it) is the reliable option.

### Where the numbers come from

Every figure is calculated in `assets/js/metrics.js` and covered by tests in `test/`.

- **Pounds moved** = weight × reps. Dumbbells are logged per hand and counted twice. Leg press, hack squat and Smith machine count only the plates you add, because the sled or bar weight varies by machine. Assisted pull-ups and dips count your bodyweight minus the assist. Push-ups count about 64% of bodyweight. These bodyweight moves use what you weighed at the time of the workout (each workout keeps a snapshot when it starts; older ones use the weigh-in in force on their date), so logging a new weight never rewrites past workouts.
- **Estimated 1-rep max** uses the Epley formula: w × (1 + reps / 30).
- **Warm-up sets** (the two optional ramp-up sets offered on the first big push, pull and leg lift: half the working weight × 8, then three-quarters × 4) count toward pounds moved and reps, but not toward work sets, rest averages, sets per muscle, machine usage, weight suggestions or records. Turn them off in Setup.
- **Plates per side** for plate-loaded machines are worked out greedily from the largest plate you have ticked (tap the line under the weight to choose). When the weight cannot be made exactly, the line shows the closest loading below it.
- **Sets per muscle** count primary muscles as 1 set and helping muscles as ½ set (fractional counting, as in Pelland et al. 2025). The 10-set line comes from Schoenfeld et al. 2017. "2×" shows a muscle was trained on two days, the frequency favored by Schoenfeld et al. 2016.
- **Heart-rate zones** use 50–60–70–80–90% of max heart rate. Max heart rate is 208 − 0.7 × age (Tanaka 2001) unless you enter your own.
- **Comparisons** use approximate weights: a concert grand piano is about 990 lb, an average new car about 4,300 lb, an African elephant about 13,000 lb, an empty 737 about 91,300 lb, a blue whale about 300,000 lb and the Statue of Liberty about 450,000 lb.

### Busy times

When you finish a workout you can tap how busy the gym was (Empty · Quiet · Normal · Busy · Packed). You can also set or change it later in History. When you swap an exercise mid-workout, the app asks why (**Taken** · **Not here** · **Prefer this**, defaulting to Taken), and "Not here" can also mark the machine as missing at this gym.

Stats → **When your gym is quiet** turns that into a weekday × hour grid for each gym, once a gym has 3 rated workouts. A workout counts in every clock hour it overlaps, and machine-taken swaps nudge a square towards busy. Below the grid it lists your quietest and busiest times. Today adds one line when you have history for this weekday within an hour of now.

This is only your own history; nothing is shared or fetched. There is no free, official feed of gym busyness: Google does not offer "Popular times" through an API, and gym chains do not publish occupancy. So Stats and Setup → Gyms link to the gym on Google Maps, which shows Google's own Popular times when it has them.

## Galaxy Watch

A web page can't read Samsung Health directly. Samsung has no web API, and Health Connect only works for native Android apps. You get your watch data in two ways:

1. **Import the Samsung Health export.** In Samsung Health, go to Settings → Download personal data. Then go to Setup → Galaxy Watch → Choose export files and pick the zip, or the CSV files. Everything is read on the phone. The import pulls in watch workouts (type, calories, average and max heart rate), daily steps, sleep, weight and daily heart-rate low/high. It also keeps minute-by-minute heart rate, but only during the workouts you logged. Re-import whenever you want, and it links new sessions.
2. **Live heart rate over Bluetooth** (Chrome on Android). This uses the standard Bluetooth heart-rate profile. A Galaxy Watch doesn't broadcast heart rate by default, so first install a heart-rate broadcast app on the watch. Chest straps connect directly. Live readings are saved with the workout and take priority over imported ones.

## Claude

This is optional and off until you add a key in Setup. It has three jobs:

- **Coach chat** during a workout. The coach can see your plan, what you've logged so far, the suggestions and your recent workouts.
- **What's this machine?** Take a photo and Claude names the machine, matches it to the library and explains how to set it up.
- **Weekly read** on the Stats tab, written from figures the app has already calculated. Claude is told not to calculate anything itself.

The key is stored only on your phone, in its own storage slot outside the app's data. That means it's never included in an exported backup and never touches this repo. Requests go straight from the browser to Anthropic. Setup shows a running count of requests and tokens. Models are set in `MODELS` at the top of `assets/js/ai.js`.

## Your data

Everything is stored in the browser on your phone (localStorage, capped at roughly 5 MB). To move to a new phone, use **Setup → Export backup**, then **Restore backup** on the new phone. Setup → Your data shows about how much of that 5 MB is in use.

- **If a save ever fails** (storage full), a banner stays on screen — not a toast that disappears — until a save actually succeeds, with buttons to export a backup and, if you have Galaxy Watch data imported, to remove it (the largest thing stored) and try saving again.
- **Restoring a backup** shows what it will replace ("Replace what is on this phone (41 workouts, last on Nov 12) with this backup (38 workouts, last on Nov 2, exported Nov 3)?") before doing anything. A damaged file is rejected with a clear message and changes nothing; a file with some bad entries drops just those and says how many. Both **Restore backup** and **Erase everything** keep one copy of what they replaced, so the toast's **Undo** button can bring it straight back.
- After your first workout, the app asks the browser once to persist this site's storage (`navigator.storage.persist()`) so it is less likely to be evicted under storage pressure. There is nothing to see either way.
- Once you have 5+ workouts and either never backed up or logged 5+ more since your last export, Today shows a reminder to back up, with a **Later** that snoozes it for a week.
- A Samsung Health import that would push stored data past a safe size automatically drops the oldest days to fit, and says how much it kept.
- Your own machine photos are kept in the browser's IndexedDB, separately from the rest of your data, so they do not use up the ~5 MB budget. They stay on the phone; a backup includes them only if you tick **Include photos**. **Erase everything** also removes them (Undo cannot bring photos back).

## Reference photos

The exercise photos in `assets/img/ex/` come from [free-exercise-db](https://github.com/yuhonas/free-exercise-db) (Unlicense). They show a person doing the movement, so your gym's machine may look different. They were matched to each exercise by hand (`tools/image-map.json`) and downloaded and resized once with `node tools/fetch-images.mjs`; the site never loads anything from that repo at runtime. They are cached for offline use after the first load. Credits are in `assets/img/ex/ATTRIBUTION.md`.

## Development

```sh
python3 -m http.server 8000   # then open http://localhost:8000
npm test                      # node --test: metrics, progression, Samsung parsing, zip, BLE parsing, gym notes and swaps, store, today's plan, util, backup safety
```

A `Tests` check (`.github/workflows/test.yml`) runs `npm test` on every pull request. Every push to `main` also runs the tests and deploys to GitHub Pages (`.github/workflows/deploy-pages.yml`). For the first deploy, set **Settings → Pages → Source** to **GitHub Actions**.

Not medical advice. Stop any exercise that causes pain.
