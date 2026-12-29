// What the archaeologist does, as generators that yield small tasks:
//   wait(dur, pose, opts)  hold a pose (opts animate it: brushing, hammering, reaching...)
//   walkTo(target, speed)  walk to x, or to { x, y } where y is the ground line he stands on
//   { kind: 'tent' }       duck into (dir 1) or out of (dir -1) the tent
//
// His day follows your game, in three phases:
//   before your first move  camp chores (nothing to uncover yet)
//   while you play          he stays at the pit and brushes along with you
//   after you finish        he tosses the bones into the crate, nails it shut, and the truck takes it
//
// `w` is the shared world (see engine.js): him (w.a), the layout (w.L), the game state
// (w.dig), the pits, the loose things, and a few engine services (flash, throwAtScreen...).

import { clamp, rand, pick, say, FORCE, trench } from './util.js';
import { rigScale } from './rig.js';

const CRATE_TOP = 42; // the crate's straw line above the ground, in layout units
import { brushHome, shovelSpot, shovelGrip, CRATE_H, STAKE_DOWN } from './backdrop.js';

export const wait = (dur, pose, opts = {}) => ({ kind: 'wait', dur, pose, opts });
export const walkTo = (target, speed = 1) => ({ kind: 'walk', target, speed });

/** A pit's geometry: today's dig, or the practice pit in the foreground. */
export function site(w, kind) {
  const L = w.L;
  if (kind === 'practice') return { kind, x: L.prX, y: L.prY, rx: L.prRx, ry: L.prRy, pit: w.pits.practice };
  return { kind: 'daily', x: L.pitX, y: L.ground, rx: L.pitRx, ry: L.pitRy, pit: w.pits.daily };
}
/** Where he kneels beside a pit: the side nearest x. */
const spotBy = (w, st, fromX) => ({ x: fromX > st.x ? st.x + st.rx + 22 * w.L.s : st.x - st.rx - 22 * w.L.s, y: st.y });
const facePit = (a, st) => {
  a.face = a.x > st.x ? -1 : 1;
};

// --- the tent ----------------------------------------------------------------------------

export function* exitTent(w, quick = false) {
  const { a } = w;
  a.x = w.L.tentX;
  a.gy = w.L.ground;
  a.inTent = false;
  a.face = 1;
  a.alpha = 1;
  if (!a.depth) a.depth = 1;
  yield { kind: 'tent', dir: -1, dur: quick ? 0.5 : 1.1 };
  a.depth = 0;
  yield wait(quick ? 0.15 : 0.45, 'stand');
}

export function* enterTent(w) {
  const { a } = w;
  if (a.hat) yield* fetchHat(w);
  yield walkTo(() => ({ x: w.L.tentX, y: w.L.ground }));
  yield wait(0.35, 'duck');
  yield { kind: 'tent', dir: 1, dur: 1.1 };
  a.alpha = 0;
  a.depth = 0;
  a.inTent = true;
}

function* out(w, quick = false) {
  if (w.a.inTent || w.a.depth > 0) yield* exitTent(w, quick);
}

// --- picking things up -------------------------------------------------------------------

const gone = (o) => o.state === 'held' || o.state === 'gone';
const laneOf = (w, o) => clamp(o.floor ?? o.y, w.L.ground - 16 * w.L.s, w.L.H - 24 * w.L.s);

/**
 * Walk up to a loose object (following it while it's still flying), squat, and reach for it
 * with his hand on it. grab() attaches it to him. Returns false if you took it first.
 */
export function* pickUp(w, obj, grab, speed = 1.3) {
  const { a } = w;
  const standAt = () => {
    const lane = laneOf(w, obj);
    const dir = obj.x >= a.x ? 1 : -1;
    return { x: obj.x - dir * 27 * rigScale(w.L, lane), y: lane };
  };
  while (obj.state === 'fly') {
    const t = standAt();
    if (Math.hypot(t.x - a.x, t.y - a.gy) > 6) yield walkTo(standAt, speed);
    else yield wait(0.15, 'look', { pauseHead: 0.3 });
  }
  if (gone(obj)) return false;
  yield walkTo(standAt, speed);
  if (gone(obj) || obj.state === 'fly') return false;
  a.face = obj.x >= a.x ? 1 : -1;
  yield wait(0.55, 'pickup', { reach: () => ({ x: obj.x, y: obj.y - 2 * w.L.s }) });
  if (gone(obj)) return false;
  grab();
  yield wait(0.45, 'stand');
  return true;
}

/** Pick his hat up and put it back on (his hand goes to the top of his head). */
export function* fetchHat(w, speed = 1.3) {
  const { a } = w;
  const hat = a.hat;
  if (!hat) return;
  const ok = yield* pickUp(
    w,
    hat,
    () => {
      hat.state = 'hand';
      a.tool = 'hat';
    },
    speed,
  );
  if (!ok) return;
  yield wait(0.5, 'stand', { reachHead: true });
  a.hat = null;
  a.tool = null;
  yield wait(0.35, 'stand');
}

// --- his brush (lives in the tool bucket) -------------------------------------------------

function* takeBrush(w) {
  w.brush.state = 'hand';
  w.a.tool = 'brush';
}

/** Brush back in the bucket (also called by the engine when he's interrupted). */
export function putBrush(w) {
  if (w.brush.state === 'hand') w.brush.state = 'bucket';
  if (w.a.tool === 'brush') w.a.tool = null;
}

// --- the shovel and the practice pit -----------------------------------------------------

function* getShovel(w, speed) {
  const { a } = w;
  if (w.shovel === 'hand') {
    a.tool = 'shovel';
    return;
  }
  const where = w.shovel;
  const lane = () => (where === 'practice' ? w.L.prY : w.L.ground);
  yield walkTo(() => ({ x: shovelSpot(w.L, where).x - 24 * rigScale(w.L, lane()), y: lane() }), speed);
  a.face = 1;
  yield wait(0.45, 'crouch', { reach: () => shovelGrip(shovelSpot(w.L, where), w.L.s) });
  w.shovel = 'hand';
  a.tool = 'shovel';
  yield wait(0.25, 'stand');
}

/** Switch to practice: he digs a fresh pit in the foreground (fast and messy). */
export function* digPractice(w, key, quick = false) {
  const { a } = w;
  yield* out(w, true);
  a.tool = null;
  if (!quick) a.say = say(w.ppit.key ? 'New practice pit, coming up!' : 'A practice pit? On it!', 2.2);
  yield* getShovel(w, quick ? 2.4 : 1.6);
  yield walkTo(() => ({ x: w.L.prX - w.L.prRx * 0.7, y: w.L.prY }), quick ? 2.4 : 1.6);
  a.face = 1;
  // a fresh pit, or keep going on the one he was digging when you interrupted
  const from = w.ppit.pending === key ? w.ppit.dug : 0;
  w.ppit.pending = key;
  w.ppit.key = null;
  w.ppit.dug = from;
  yield wait((quick ? 2.2 : 3.6) * (1 - from) + 0.3, 'shovel', { shovel: true, dig: true, digFrom: from });
  w.ppit.key = key;
  w.ppit.dug = 1;
  const sp = () => shovelSpot(w.L, 'practice');
  yield walkTo(() => ({ x: sp().x - 24 * rigScale(w.L, w.L.prY), y: w.L.prY }), quick ? 2 : 1.3);
  a.face = 1;
  yield wait(0.4, 'crouch', { reach: () => shovelGrip(sp(), w.L.s) });
  w.shovel = 'practice';
  a.tool = null;
  yield wait(0.3, 'stand');
}

// --- while you play ------------------------------------------------------------------------

/** You brushed or guessed: he hurries to the pit and uncovers the same amount. */
export function* respond(w, job) {
  const { a } = w;
  a.carrying = false;
  a.tool = null;
  yield* out(w, true);
  if (job.site === 'practice' && w.ppit.key !== job.key) yield* digPractice(w, job.key, true);
  const st = () => site(w, job.site);
  const far = Math.abs(spotBy(w, st(), a.x).x - a.x) > 320 * w.L.s;
  if (far) a.say = say(pick(['Coming!', 'On my way!', 'Oh! A guess!']), 1.4);
  yield walkTo(() => spotBy(w, st(), a.x), far ? 3.4 : 2.6);
  facePit(a, st());
  yield* takeBrush(w);
  yield wait(2.6, 'kneel', { brush: true, reveal: job });
  while (job.more) {
    job.more = false;
    yield wait(2.2, 'kneel', { brush: true, reveal: job });
  }
  putBrush(w);
  if (job.status === 'won') {
    yield wait(0.35, 'stand');
    yield wait(2.6, 'cheer', { hop: true });
    yield wait(0.6, 'stand');
  } else if (job.status === 'lost') {
    yield wait(0.4, 'stand');
    yield wait(1.8, 'shrug');
    yield wait(1.8, 'scratch', { scratch: true });
  } else {
    yield wait(0.5, 'kneel');
  }
}

/** A dig in progress: he stays at the pit between your moves, ready to brush. */
export function* onsite(w, kind) {
  const { a } = w;
  a.carrying = false;
  a.tool = null;
  yield* out(w, true);
  if (a.hat) yield* fetchHat(w);
  const pst = w.dig.practice;
  if (kind === 'practice' && pst && w.ppit.key !== pst.key) yield* digPractice(w, pst.key, true);
  const st = () => site(w, kind);
  const far = Math.abs(spotBy(w, st(), a.x).x - a.x) > 320 * w.L.s; // e.g. from the tent: he runs
  yield walkTo(() => spotBy(w, st(), a.x), far ? 3.4 : 1.6);
  facePit(a, st());
  for (;;) {
    const r = Math.random();
    if (r < 0.42) {
      yield* takeBrush(w);
      yield wait(rand(4, 7), 'kneel', { brush: true });
      putBrush(w);
    } else if (r < 0.66) {
      a.tool = 'notebook';
      yield wait(rand(3, 5), 'notes');
      a.tool = null;
    } else if (r < 0.8) {
      yield wait(rand(2, 3), 'kneel', { pauseHead: 0.55 }); // peering into the pit
    } else if (r < 0.9) {
      yield wait(1.4, 'wipe');
    } else {
      const s = st();
      yield walkTo(() => ({ x: a.x > s.x ? s.x - s.rx - 22 * w.L.s : s.x + s.rx + 22 * w.L.s, y: s.y }));
      facePit(a, st());
    }
  }
}

// --- after you finish: wrap the specimen up ---------------------------------------------

const TOSSES = 6;

/**
 * One stage per call (w.setStage saves): 0 lob the bones into the crate, one at a time, the
 * pit emptying in reverse dig order · 1 nail the lid on · 2 the museum truck takes it away.
 */
export function* wrapUp(w) {
  const { a } = w;
  const L = () => w.L;
  yield* out(w);
  if (a.hat) yield* fetchHat(w);
  const wr = w.wrap;
  const atCrate = () => ({ x: L().crateX - 52 * L().s, y: L().ground });
  if (wr.stage === 0) {
    // two ways to do it, depending on where he's standing: from the far side of the pit he
    // lobs each bone over it into the crate; from the near side (between the pit and the
    // crate) he just turns round and sets it in
    const rs = () => rigScale(L(), L().ground);
    const crateTop = (dx = 0) => ({ x: L().crateX + dx * L().s, y: L().ground - CRATE_TOP * L().s });
    const farGrab = () => ({ x: L().pitX - L().pitRx + 18 * L().s, y: L().ground + 4 * L().s }); // reaching in from the end
    const farStand = () => ({ x: L().pitX - L().pitRx - 16 * L().s, y: L().ground }); // outside the trench
    const nearStand = () => ({ x: L().pitX + L().pitRx + 16 * L().s, y: L().ground });
    const nearGrab = () => ({ x: L().pitX + L().pitRx - 18 * L().s, y: L().ground + 4 * L().s });
    const lift = () => {
      wr.leftTo = Math.max(0, wr.leftTo - 1 / TOSSES);
      if (wr.leftTo < 0.02) wr.leftTo = 0;
      return TOSSES - Math.round(wr.leftTo * TOSSES); // this bone, 1..6
    };
    if (wr.inCrate === 0) {
      yield walkTo(a.x > L().pitX ? nearStand : farStand);
      a.face = a.x > L().pitX ? -1 : 1;
      yield wait(1.2, 'look');
    }
    const placeMissed = function* () {
      const bone = wr.missBone;
      yield walkTo(nearStand);
      a.face = 1;
      yield wait(0.55, 'pickup', { reach: () => ({ x: bone.x1, y: bone.y1 }) });
      bone.gone = true;
      wr.missBone = null;
      a.tool = 'bone';
      yield wait(0.3, 'stand');
      yield wait(0.5, 'crouch', { reach: () => crateTop(-14) });
      a.tool = null;
      wr.inCrate++;
      yield wait(0.9, 'stand'); // he's by the crate now: the rest go in by hand
    };
    if (wr.missBone) {
      // the one that missed is still lying there from before you interrupted him (or still landing)
      while (!wr.missBone.done) yield wait(0.2, 'look');
      yield* placeMissed();
    }
    while (wr.leftTo > 0.001) {
      if (a.x > L().pitX) {
        // near side: pick up, turn, set it in
        yield walkTo(nearStand);
        a.face = -1;
        yield wait(0.5, 'pickup', { reach: nearGrab });
        const n = lift();
        a.tool = 'bone';
        yield wait(0.25, 'stand');
        a.face = 1;
        yield wait(0.55, 'crouch', { reach: () => crateTop(-14) });
        a.tool = null;
        wr.inCrate++;
        yield wait(0.25, 'stand');
      } else {
        // far side: lob it over the pit
        yield walkTo(farStand);
        a.face = 1;
        yield wait(0.55, 'pickup', { reach: farGrab });
        const n = lift();
        a.tool = 'bone';
        yield wait(0.3, 'stand');
        const miss = !wr.missed && n === 3;
        yield wait(0.45, 'windup');
        const to = miss ? { x: L().crateX - 40 * L().s, y: L().ground + 6 * L().s } : crateTop(n % 2 ? -10 : 9); // a miss falls short
        const bone = w.toss(a.handX, a.handY, to.x, to.y, 0.8, { into: !miss, arc: miss ? 70 : 90 });
        a.tool = null;
        if (miss) {
          wr.missed = true;
          wr.missBone = bone;
        }
        yield wait(0.6, 'throw');
        if (miss) {
          yield wait(0.8, 'shrug');
          yield* placeMissed();
        }
      }
    }
    yield wait(1.2, 'wipe');
    w.setStage(1);
  } else if (wr.stage === 1) {
    // lid on, then a couple of nails through it, hammered from above
    // (the middle nail: he hammers it from between the trench and the crate)
    const nail = () => ({ x: L().crateX, y: L().ground - (CRATE_H + 6) * L().s });
    yield walkTo(() => ({ x: L().crateX - 39 * rigScale(L(), L().ground), y: L().ground }));
    a.face = 1;
    wr.lid = true;
    a.tool = 'hammer';
    yield wait(2.48, 'stoop', { hammer: nail });
    a.tool = null;
    w.setStage(2);
    yield wait(1.4, 'wipe');
  } else {
    if (wr.crate === 'truck' && (!wr.truck || wr.truck.mode === 'out')) {
      w.setStage(3); // already on its way
      return;
    }
    yield walkTo(atCrate);
    a.face = 1;
    if (!wr.truck) {
      w.truck('in');
    }
    while (!w.truckParked) yield wait(0.25, 'look');
    if (wr.crate === 'here') {
      yield wait(0.6, 'pickup', { reach: () => ({ x: L().crateX - 28 * L().s, y: L().ground - 18 * L().s }) });
      wr.crate = 'held';
      a.carrying = 'crate';
      yield wait(0.9, 'carry', { wobble: true });
      // shuffle over so the crate's in front of the truck bed
      const bedStand = () => ({ x: w.truckBedX - 26 * L().s, y: L().ground }); // crate rides ~26 ahead of him
      if (Math.abs(bedStand().x - a.x) > 6 * L().s) {
        yield walkTo(bedStand, 0.55);
        a.face = 1;
      }
      yield wait(0.35, 'carry');
      w.heaveCrate(0.5);
      a.carrying = false;
      yield wait(0.6, 'heave');
      yield wait(0.8, 'wipe');
    }
    // the delivery counts from the moment it pulls away: the truck drives off on its own, so
    // tapping him or flinging the clipboard while he waves can't send it round again
    w.truck('out');
    w.setStage(3);
    yield wait(2.2, 'wave', { wave: true });
    while (wr.truck) yield wait(0.3, 'look');
    yield wait(0.8, 'stand');
  }
}

// --- free time -------------------------------------------------------------------------------

function* lunch(w) {
  const { a } = w;
  yield walkTo(() => ({ x: w.L.seatX, y: w.L.ground }));
  a.face = 1;
  yield wait(0.6, 'sit');
  const rounds = Math.random() < 0.5 ? 2 : 1;
  for (let i = 0; i < rounds; i++) {
    a.tool = 'stick';
    a.toast = 0;
    yield wait(rand(4.5, 6.5), 'sit', { toast: true });
    a.tool = 'snack';
    yield wait(1.8, 'eat', { chew: true, reachMouth: true });
  }
  a.tool = null;
  yield wait(rand(1, 2.5), 'sit');
  yield wait(0.5, 'stand');
}

function* coffee(w) {
  const { a } = w;
  yield walkTo(() => ({ x: w.L.seatX, y: w.L.ground }));
  a.face = 1;
  yield wait(0.6, 'sit');
  a.tool = 'mug';
  for (let i = 0; i < 3; i++) {
    yield wait(rand(1.6, 2.6), 'sit', { steam: true });
    yield wait(1.3, 'sip', { steam: true, reachMouth: true });
  }
  a.tool = null;
  yield wait(0.8, 'sit');
  yield wait(0.5, 'stand');
}

function* doze(w) {
  const { a } = w;
  yield walkTo(() => ({ x: w.L.seatX, y: w.L.ground }));
  a.face = 1;
  yield wait(1.2, 'sit');
  yield wait(rand(14, 24), 'doze', { doze: true });
  yield wait(0.5, 'startle');
  a.say = say(pick(['Huh? Oh.', "I'm up. I'm up."]), 1.8);
  yield wait(1.2, 'sit');
  yield wait(0.5, 'stand');
}

function* readRules(w) {
  const { a } = w;
  yield walkTo(() => ({ x: w.L.signX - 34 * w.L.s, y: w.L.ground }));
  a.face = 1;
  yield wait(2.4, 'look', { pauseHead: -0.45 });
  if (Math.random() < 0.6) a.say = say(pick(['Rule 3... right.', 'Five brushes. Got it.', 'Who wrote these?']), 2);
  a.tool = 'notebook';
  yield wait(2, 'notes');
  a.tool = null;
}

/**
 * The trench's corner stakes (0 back-left, 1 front-left, 2 front-right, 3 back-right): he
 * kneels beside each, outside the trench, and knocks it in. On a new day's site they start out
 * sticking up loose. (No string between them: he'd be reaching over it every time he brushes.)
 */
function* checkStakes(w, which = [0, 1, 2, 3]) {
  const { a } = w;
  const L = () => w.L;
  const S = w.stakes;
  for (const i of which) {
    const corner = () => trench(L()).corners[i];
    const side = i === 0 || i === 1 ? -1 : 1;
    const k = i === 0 || i === 3 ? 0.9 : 1; // the back two are drawn a touch smaller
    const top = () => ({ x: corner()[0], y: corner()[1] - S.h[i] * L().s * k });
    const kneelAt = (d) => () => ({ x: corner()[0] + side * d * rigScale(L(), corner()[1]), y: corner()[1] });
    yield walkTo(kneelAt(36));
    a.face = -side;
    a.tool = 'hammer';
    // each blow knocks it a little further in (an already-set stake just gets a couple of taps)
    const blows = (n) => wait(0.62 * n + 0.08, 'kneel', { hammer: top, onHit: () => (S.h[i] = Math.max(STAKE_DOWN, S.h[i] - 4)) });
    const n = Math.max(2, Math.ceil((S.h[i] - STAKE_DOWN) / 4));
    if (Math.random() < 0.15) {
      const half = Math.ceil(n / 2);
      yield blows(half);
      a.say = say(pick(['Ow!', 'Ow ow ow.', 'My thumb!']), 1.4);
      yield wait(1.2, 'stand', { shake: true });
      yield blows(n - half);
    } else yield blows(n);
    a.tool = null;
    yield wait(0.3, 'stand');
  }
}

/** Sitting by the fire with his field journal (once the day's dig is done). */
function* journal(w) {
  const { a } = w;
  yield walkTo(() => ({ x: w.L.seatX, y: w.L.ground }));
  a.face = 1;
  yield wait(0.6, 'sit');
  a.tool = 'notebook';
  yield wait(rand(5, 8), 'read', { pauseHead: 0.4 });
  if (Math.random() < 0.5) a.say = say(pick(['Good day’s work.', 'Note to self: more coffee.', 'Hm. Interesting.']), 2);
  yield wait(rand(3, 5), 'read');
  a.tool = null;
  yield wait(0.6, 'sit');
  yield wait(0.5, 'stand');
}

/** Morning: he sets up today's dig before you start (stakes in, a look over the spot). */
export function* setUp(w) {
  const { a } = w;
  yield* out(w);
  if (a.hat) yield* fetchHat(w);
  const st = () => site(w, 'daily');
  yield walkTo(() => spotBy(w, st(), a.x));
  facePit(a, st());
  a.say = say(pick(['New day, new dig.', 'Right. Today’s spot.']), 2);
  yield wait(1.6, 'look');
  yield* checkStakes(w);
  yield walkTo(() => spotBy(w, st(), a.x));
  facePit(a, st());
  a.tool = 'notebook';
  yield wait(2.4, 'notes');
  a.tool = null;
  w.setupDone();
}

function* survey(w) {
  const { a } = w;
  const st = () => site(w, 'daily');
  yield walkTo(() => spotBy(w, st(), a.x));
  facePit(a, st());
  a.tool = 'notebook';
  yield wait(rand(2.5, 4), 'notes');
  a.tool = null;
  yield wait(rand(1.5, 2.5), 'kneel', { pauseHead: 0.55 });
}

function* breather(w) {
  const { a } = w;
  yield wait(1.4, 'wipe');
  const r = Math.random();
  if (r < 0.35) {
    a.tool = 'canteen';
    yield wait(2.2, 'drink');
    a.tool = null;
  } else if (r < 0.6) {
    yield wait(1.2, 'look');
    a.face = -a.face;
    yield wait(1.2, 'look');
    a.face = -a.face;
  } else {
    yield wait(1.6, 'stretch');
  }
}

function weighted(weights) {
  const entries = Object.entries(weights).filter(([, v]) => v > 0);
  let r = Math.random() * entries.reduce((n, [, v]) => n + v, 0);
  for (const [k, v] of entries) {
    r -= v;
    if (r <= 0) return k;
  }
  return entries[0][0];
}

/** One free-time activity; the chooser calls again when it's done. */
export function* freeTime(w) {
  const { a } = w;
  if (a.inTent) {
    yield wait(rand(4, 9), 'stand');
    yield* exitTent(w);
    if (Math.random() < 0.5) yield wait(1.6, 'stretch');
    return;
  }
  const night = a.night > 0.5;
  const daily = w.dig.daily;
  const done = !!daily && daily.status !== 'playing';
  // before your first move he potters about the site; once the dig's done he's off the clock
  const weights = done
    ? { lunch: night ? 2.5 : 1.2, coffee: 1.5, journal: 1.5, breather: 0.7, tent: 1.2, doze: night ? 2.5 : 0.3 }
    : { lunch: night ? 2.5 : 1, coffee: 1.2, rules: 0.8, stakes: 0.5, breather: 1, tent: 1.3, survey: 1, journal: 0.4, doze: night ? 2.5 : 0.15 };
  if (w.lastAct) weights[w.lastAct] = 0;
  const act = FORCE && FORCE in weights ? FORCE : weighted(weights);
  w.lastAct = act;
  if (act === 'lunch') yield* lunch(w);
  else if (act === 'coffee') yield* coffee(w);
  else if (act === 'doze') yield* doze(w);
  else if (act === 'rules') yield* readRules(w);
  else if (act === 'stakes') yield* checkStakes(w, pick([[1, 2], [2, 1]])); // a quick check of the front two
  else if (act === 'survey') yield* survey(w);
  else if (act === 'journal') yield* journal(w);
  else if (act === 'tent') yield* enterTent(w);
  else yield* breather(w);
}

/** What he should be doing now. Returns [kind, generator]. */
export function choose(w) {
  const { a } = w;
  const act = w.dig.active;
  const st = w.dig[act];
  // you've started, or clicked into the guess box (you're about to): he stays at the pit
  if (st && st.status === 'playing' && (st.started || w.readyKey === st.key)) return ['onsite', onsite(w, act)];
  if (act === 'practice' && st && w.ppit.key !== st.key) return ['act', digPractice(w, st.key)];
  if (act === 'daily' && st && st.status === 'playing' && !w.wrap.setup) return ['act', setUp(w)];
  if (a.hat && a.hat.state === 'rest') return ['act', fetchHat(w)];
  const daily = w.dig.daily;
  if (daily && daily.status !== 'playing' && !w.wrap.setup) w.setupDone(); // solved before he'd finished setting up
  if (daily && daily.status !== 'playing' && w.wrap.stage < 3) return ['act', wrapUp(w)];
  return ['act', freeTime(w)];
}

// --- reactions to you ----------------------------------------------------------------------

/** You clicked him (or woke him up). */
export function* tapped(w, n, dozing) {
  const { a } = w;
  a.tool = null;
  if (dozing) {
    yield wait(0.45, 'startle', { hop: true });
    a.say = say(pick(["Huh?! I'm awake!", 'Wha-? Just resting my eyes.']), 2.2);
    yield wait(1.6, 'stand');
    return;
  }
  if (n >= 4) {
    a.say = say(pick(["I'm trying to work here.", 'Yes? Can I help you?', 'Okay, okay, hello!']));
    yield wait(2, 'shrug');
    return;
  }
  yield wait(0.45, 'startle', { hop: true });
  a.say = say(pick(['Oh! Hi there.', 'Oh, hello!', 'Howdy!', 'Found something?']));
  yield wait(1.7, 'wave', { wave: true });
  yield wait(0.4, 'stand');
}

/** A bone hit him: his hat flies off, he grumbles and gets it back. */
export function* bonked(w) {
  const { a } = w;
  a.tool = null;
  a.say = say(pick(['Ow!', 'Oof!', 'Hey!']), 1.4);
  yield wait(0.9, 'stagger', { wobble: true });
  yield wait(1.1, 'look', { pauseHead: -0.7 }); // glare at the sky
  yield wait(0.8, 'look');
  a.face = -a.face;
  yield wait(0.8, 'look');
  a.face = -a.face;
  yield* fetchHat(w);
  a.say = say(pick(['Who threw that?!', 'Very funny.', 'Is that... a femur?']));
  yield wait(1.8, 'shrug');
}

/** He saw it coming. */
export function* dodge(w, line) {
  const { a } = w;
  a.tool = null;
  yield wait(0.75, 'dodge', { fast: true });
  a.say = say(line, 1.8);
  yield wait(0.4, 'stand');
  yield wait(1.4, 'shrug');
}

/** Third strike: he throws the bone back at you (at the screen), then gets a hard hat. */
export function* retaliate(w, bone) {
  const { a } = w;
  a.tool = null;
  a.say = say('OW!', 1.2);
  yield wait(0.9, 'stagger', { wobble: true });
  a.say = say(pick(['Oh, it is ON.', 'Two can play at that game.']), 2.2);
  yield wait(1.2, 'look', { pauseHead: -0.2 });
  const ok =
    bone &&
    (yield* pickUp(
      w,
      bone,
      () => {
        bone.state = 'hand';
        a.tool = 'bone';
      },
      1.6,
    ));
  if (ok) {
    yield wait(0.7, 'windup');
    yield wait(0.2, 'throw', {
      fast: true,
      onStart: () => {
        w.throwAtScreen(bone);
        a.tool = null;
      },
    });
    yield wait(1.4, 'throw');
    yield wait(0.6, 'shrug');
  }
  yield* fetchHat(w);
  a.say = say('Right. Hard hat time.', 2);
  yield wait(1.2, 'stand');
  yield* enterTent(w);
  yield wait(1.6, 'stand');
  a.hardHat = true;
  w.saveDay();
  yield* exitTent(w);
  a.say = say('Try me.', 1.8);
  yield wait(1.6, 'shrug');
}

/** The wind took his hat. */
export function* chaseHat(w) {
  const { a } = w;
  a.tool = null;
  a.say = say(pick(['Hey! My hat!', 'Not again!']), 1.8);
  yield wait(0.35, 'startle');
  yield* fetchHat(w, 2.4);
  a.say = say(pick(['Got it.', 'Silly wind.']), 1.6);
  yield wait(0.8, 'stand');
}

/** Something you dropped landed in one of his pits. */
export function* pitSurprise(w, kind, line) {
  const { a } = w;
  a.tool = null;
  const st = () => site(w, kind);
  const spot = spotBy(w, st(), a.x);
  if (Math.hypot(a.x - spot.x, a.gy - spot.y) > 40 * w.L.s) {
    a.say = say('Hm?', 1.2);
    yield walkTo(() => spotBy(w, st(), a.x), 1.8);
  }
  facePit(a, st());
  yield wait(0.5, 'look', { pauseHead: 0.4 });
  a.face = -a.face;
  yield wait(0.45, 'look');
  a.face = -a.face; // double take
  a.say = say(line, 2.6);
  yield wait(1.1, 'startle', { hop: true });
  yield wait(1.8, 'scratch', { scratch: true });
}

/** You flung the clipboard: he fetches it, reads your result, and lobs it onto the dig-rules sign. */
export function* readBoard(w, board, line) {
  const { a } = w;
  a.tool = null;
  yield* out(w, true);
  yield wait(0.4, 'look', { pauseHead: 0.2 });
  a.say = say('Oh?', 1);
  const ok = yield* pickUp(w, board, () => {
    board.state = 'carried';
    a.tool = 'clipboard';
  });
  if (!ok) return;
  yield wait(1.8, 'notes');
  a.say = say(line, 3.4);
  yield wait(3, 'notes');
  yield wait(0.8, 'stand');
  // then it goes back where it lives: lobbed at the dig-rules sign from wherever he is
  a.face = w.L.signX >= a.x ? 1 : -1;
  yield wait(0.5, 'look', { pauseHead: -0.15 }); // lining it up
  yield wait(0.5, 'windup');
  yield wait(0.2, 'throw', {
    fast: true,
    onStart: () => {
      w.throwBoard(board);
      a.tool = null;
    },
  });
  yield wait(1.1, 'throw');
  yield wait(1.2, 'shrug');
}

export function* handBack(w) {
  const { a } = w;
  a.tool = null;
  a.say = say(pick(['All yours.', 'Here you go!']), 1.8);
  yield wait(1.5, 'wave', { wave: true });
}
