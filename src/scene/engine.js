// Animated dig site drawn on a full-screen canvas behind the clipboard.
//
// Layout: the clipboard sits in the middle; the tent and campfire fill the left side, the
// dig pit, crate and DIG RULES sign the right. The archaeologist walks between them, so he
// passes BEHIND the clipboard (a DOM element above the canvas). He can also step forward
// and back (a.gy is the ground line he's standing on), to reach things or the practice pit.
//
// Files: util.js (math, time, layout) · backdrop.js (scenery and props) · rig.js (his body,
// poses, held things) · pit.js (his pits mirror your board) · acts.js (what he does).
// This file runs the loop: game sync, physics for thrown things, your clicks, the extras.

import { subscribeDig, onClip, emitClip, onGuessFocus } from '../lib/digEvents.js';
import { TAU, lerp, clamp, rand, pick, say, mix, sideOf, nightness, hourNow, computeLayout, CHAR, CLIP_WALL, trench } from './util.js';
import {
  drawBackground, drawTent, drawFlames, lampGeom, drawBucket, brushHome, drawShovel, shovelSpot, drawCrate, drawTruck, drawStakes, STAKE_DOWN, STAKE_UP, drawCamp, tentGeom, signPeg, drawPeg,
  truckBed, drawPracticePit, drawLizard, drawCamel, drawTumbleweed,
} from './backdrop.js';
import {
  POSES, KEYS, walkPose, rigScale, reachPose, headTop, mouthOf, drawDigger, drawHat, drawBoard, drawBone, drawBubble,
  boardLanding, BOARD_S, BOARD_HOLE,
} from './rig.js';
import { makePit, renderPit, pitTarget, FULL, PW, PH } from './pit.js';
import {
  wait, choose, respond, putBrush, tapped, bonked, dodge, retaliate, chaseHat, pitSurprise, readBoard, handBack,
} from './acts.js';

export { boardLanding };

const STORE = 'skeletal-scene'; // today's wrap-up progress and his mood, so a reload keeps them

export function startScene(canvas) {
  const ctx = canvas.getContext('2d');
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const layer = () => {
    const c = document.createElement('canvas');
    return [c, c.getContext('2d')];
  };
  const [far, farCtx] = layer(); // sky, mesas, farthest dune
  const [near, nearCtx] = layer(); // everything in front of that
  const [front, frontCtx] = layer(); // the tent's walls, drawn over him at the door
  let L = null;
  let dpr = 1;
  let bgHour = -1;
  let night = 0;

  const a = {
    x: 0, gy: 0, face: 1, alpha: 0, pose: { ...POSES.stand }, from: { ...POSES.stand }, blend: 1, blendDur: 0.35,
    phase: 0, carrying: false, tool: null, inTent: true, depth: 0, toast: 0, night: 0,
    hat: null, hardHat: false, say: null, headX: 0, headY: 0, handX: 0, handY: 0, hop: 0, tapeTo: null,
  };

  // The shared world the acts work with.
  const w = {
    a,
    get L() {
      return L;
    },
    pits: { daily: makePit(), practice: makePit() },
    dig: { daily: null, practice: null, active: 'daily' },
    ppit: { key: null, dug: 0, pending: null }, // the practice pit: dug for which practice key
    // after the dig: 0 tossing the bones into the crate · 1 nail the lid · 2 the truck · 3 shipped
    wrap: { key: null, stage: 0, left: 1, leftTo: 1, inCrate: 0, missed: false, crate: 'here', truck: null },
    annoy: 0, // 0 never hit · 1 hit once · 2 dodged · 3 threw it back (hard hat on)
    brush: null,
    shovel: 'main',
    things: [], // loose bones and (when you've taken it) his brush
    lastAct: null,
    rechoose: false,
    dodging: false,
    setStage(n) {
      w.wrap.stage = n;
      if (n >= 1) Object.assign(w.wrap, { left: 0, leftTo: 0 });
      if (n >= 3 && w.wrap.crate !== 'truck') w.wrap.crate = 'gone'; // (on the truck, it leaves with it)
      w.saveDay();
    },
    /** He lobs the clipboard at the dig-rules sign, where it hangs by its clip on the peg. */
    throwBoard(b) {
      const P = signPeg(L);
      const dist = Math.hypot(P.x - a.handX, P.y - a.handY);
      b.state = 'thrown';
      b.fly = { x0: a.handX, y0: a.handY, t: 0, dur: clamp(dist / (520 * L.s), 0.5, 1.1), arc: clamp(dist * 0.35, 50 * L.s, 160 * L.s), spin: TAU * 2, rot1: 0.75 };
    },
    /** Lob something from one point to another; returns the flight (o.done once it lands). */
    toss(x0, y0, x1, y1, dur, opts = {}) {
      const o = { x0, y0, x1, y1, t: 0, dur, x: x0, y: y0, rot: 0, spin: rand(8, 13) * (x1 > x0 ? 1 : -1), done: false, ...opts };
      tosses.push(o);
      return o;
    },
    /** The museum truck: 'in' backs it up to the crate, 'out' drives it away. */
    truck(mode) {
      const t = w.wrap.truck;
      if (mode === 'in') {
        w.wrap.truck = { x: L.W + 80 * TRUCK * L.s, mode: 'in', beep: 0, waited: 0 };
      } else if (t) {
        t.mode = 'out';
        t.v = 0;
        hint(t.x + 50 * TRUCK * L.s, truckY() - 95 * TRUCK * L.s, 'HONK!');
      }
    },
    /** Heave the crate from his hands up onto the truck bed. */
    heaveCrate(dur) {
      const t = w.wrap.truck;
      const bed = truckBed(t.x, truckY(), TRUCK * L.s);
      w.wrap.fly = { x0: a.handX + 16 * L.s * a.face, y0: a.handY + 26 * L.s, x1: bed.x, y1: bed.y, t: 0, dur };
      w.wrap.crate = 'fly';
    },
    get truckBedX() {
      const t = w.wrap.truck;
      return t ? truckBed(t.x, truckY(), TRUCK * L.s).x : L.crateX;
    },
    get truckParked() {
      return !!w.wrap.truck && w.wrap.truck.mode === 'parked';
    },
    stakes: { h: [STAKE_DOWN, STAKE_DOWN, STAKE_DOWN, STAKE_DOWN] }, // corners: BL, FL, FR, BR
    stakesDone() {
      w.stakes.h = [STAKE_DOWN, STAKE_DOWN, STAKE_DOWN, STAKE_DOWN];
    },
    setupDone() {
      w.stakesDone();
      w.wrap.setup = true;
      w.saveDay();
    },
    saveDay() {
      if (!w.wrap.key) return;
      try {
        localStorage.setItem(STORE, JSON.stringify({ key: w.wrap.key, stage: w.wrap.stage, setup: w.wrap.setup, annoy: w.annoy, hardHat: a.hardHat }));
      } catch {
        /* private mode: fine */
      }
    },
    flash() {
      flashes.push({ x: a.handX, y: a.handY, t: 0 });
    },
    throwAtScreen(bone) {
      const i = w.things.indexOf(bone);
      if (i >= 0) w.things.splice(i, 1);
      bone.state = 'gone';
      const side = sideOf(L, a.x);
      const lo = side < 0 ? 110 : L.cx + CLIP_WALL + 110;
      const hi = side < 0 ? L.cx - CLIP_WALL - 110 : L.W - 110;
      const mid = (lo + hi) / 2;
      let tx = ptrLast && sideOf(L, ptrLast.x) === side ? ptrLast.x : mid;
      tx = lo < hi ? clamp(tx, lo, hi) : mid;
      const ty = clamp(ptrLast ? ptrLast.y : L.H * 0.45, 130, L.H - 150);
      screenBone = { x0: a.handX, y0: a.handY, tx, ty, t: 0, state: 'fly', life: 0, spin: rand(7, 11) };
    },
  };

  let task = null;
  let tElapsed = 0;
  let gen = null;
  let genKind = 'act'; // 'act' | 'onsite' | 'respond' | 'react'
  let responding = false;
  let reacting = false;
  let job = null;
  let tentDent = null; // a bone just bounced off the tent: {side, u, half, D, d, t}
  let board = null; // the flung clipboard, out in the scene
  let boardSeen = false;
  let clipAway = false;
  let taps = [];
  const ptr = { id: null, thing: null, hist: [], off: [0, 0] };
  let ptrLast = null;
  const parts = []; // particles: dust, clods, steam, zzz, stars, wind streaks
  const flashes = [];
  const tosses = []; // bones on their way into the crate
  let screenBone = null;
  let shake = 0;
  const timers = { zzz: 0, steam: 0, clod: 0, hammer: 0 };
  // extras
  const gust = { t: 0, dur: 0, dir: 1, next: rand(25, 45), hatChecked: true };
  const weeds = [];
  const lizard = { mode: 'sit', x: 0, y: 0, face: -1, push: 0, pushT: 0, nextPush: rand(3, 7), away: 0 };
  const camel = { on: false, x: 0, dir: 1, phase: 0, next: rand(15, 35) };
  const shooting = { next: rand(6, 16), list: [] };

  // --- layout and background ------------------------------------------------------------

  function makeThings() {
    const { W, H, s, leftEnd, rightStart } = L;
    const spots = [
      [W * 0.04 + 12 * s, H * 0.88, -0.45],
      [leftEnd * 0.72, H * 0.95, 0.3],
      [rightStart + (W - rightStart) * 0.12, H * 0.95, -0.2],
      [W * 0.97 - 12 * s, H * 0.86, 0.4],
    ];
    const bones = spots.map(([x, y, rot]) => ({ kind: 'bone', x, y, rot, vx: 0, vy: 0, vr: 0, floor: y, state: 'rest', side: sideOf(L, x) }));
    const home = brushHome(L);
    const keep = w.brush && w.brush.state === 'hand' ? 'hand' : 'bucket';
    w.brush = { kind: 'brush', x: home.x, y: home.y, rot: 0.25, vx: 0, vy: 0, vr: 0, floor: L.bucketY, state: keep, side: 1 };
    w.things = [...bones, w.brush];
  }

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = window.innerWidth;
    const H = window.innerHeight;
    for (const c of [canvas, far, near, front]) {
      c.width = Math.round(W * dpr);
      c.height = Math.round(H * dpr);
    }
    const prev = L;
    L = computeLayout(W, H);
    if (prev) {
      a.x = (a.x / prev.W) * W; // keep his place roughly
      a.gy = L.ground + (a.gy - prev.ground) * (H / prev.H);
      for (const o of [board, a.hat]) if (o && o.state !== 'hand') Object.assign(o, { x: (o.x / prev.W) * W, y: (o.y / prev.H) * H, floor: (o.floor / prev.H) * H });
    } else {
      a.x = L.tentX;
      a.gy = L.ground;
    }
    makeThings();
    lizard.x = L.rockX;
    bgHour = -1;
  }

  function paintBackground() {
    const h = hourNow();
    if (Math.abs(h - bgHour) < 1 / 60 && bgHour >= 0) return;
    bgHour = h;
    night = nightness(h);
    a.night = night;
    for (const [c, part] of [
      [farCtx, 'far'],
      [nearCtx, 'near'],
    ]) {
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawBackground(c, L, h, part);
    }
    frontCtx.setTransform(1, 0, 0, 1, 0, 0);
    frontCtx.clearRect(0, 0, front.width, front.height);
    frontCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawTent(frontCtx, L, night, true);
  }

  // --- the game ---------------------------------------------------------------------------

  function loadDay(key) {
    try {
      const d = JSON.parse(localStorage.getItem(STORE));
      if (d && d.key === key) return d;
    } catch {
      /* nothing saved */
    }
    return { key, stage: 0, annoy: 0, hardHat: false };
  }
  function resetWrap(stage) {
    const gone = stage >= 1 ? 0 : 1;
    Object.assign(w.wrap, { stage, left: gone, leftTo: gone, inCrate: stage >= 1 ? 5 : 0, missed: false, missBone: null, lid: false, fly: null, crate: stage >= 3 ? 'gone' : 'here', truck: null });
    tosses.length = 0;
  }
  function syncDaily(st) {
    if (w.wrap.key !== st.key) {
      const d = loadDay(st.key);
      w.wrap.key = st.key;
      resetWrap(d.stage);
      w.wrap.setup = !!d.setup || d.stage > 0;
      // a new day's site: stakes still loose, no string yet
      if (w.wrap.setup) w.stakesDone();
      else w.stakes.h = [STAKE_UP, STAKE_UP, STAKE_UP, STAKE_UP];
      w.annoy = d.annoy || 0;
      a.hardHat = !!d.hardHat;
    }
    if (st.status === 'playing' && w.wrap.stage > 0) {
      resetWrap(0); // e.g. a dev reset
      w.saveDay();
    }
  }
  const phaseKey = () => {
    const st = w.dig[w.dig.active];
    return st ? `${w.dig.active}:${st.status}:${!!st.started}` : '';
  };

  function onDig(st, initial) {
    const kind = st.practice ? 'practice' : 'daily';
    const before = phaseKey();
    w.dig[kind] = st;
    w.dig.active = kind;
    if (kind === 'daily') syncDaily(st);
    const pit = w.pits[kind];
    const target = pitTarget(st);
    const fresh = !pit.data || pit.data.key !== st.key;
    const phaseMoved = () => phaseKey() !== before && !responding;
    if (fresh || initial || reduced || (target < pit.shown && !responding)) {
      pit.data = { key: st.key, specimen: st.specimen, fineOrder: st.fineOrder };
      pit.shown = target;
      pit.drawn = -1;
      if (reduced && L) {
        paintBackground();
        drawFrame(0);
      }
      if (phaseMoved()) w.rechoose = true;
      return;
    }
    if (responding && job && job.site !== kind) {
      pit.shown = target;
      return;
    }
    if (target <= pit.shown && !(job && target > job.to)) {
      if (phaseMoved()) w.rechoose = true;
      return;
    }
    if (responding && job) {
      job.to = Math.max(job.to, target);
      job.status = st.status;
      job.more = true;
      return;
    }
    job = { to: target, status: st.status, more: false, site: kind, key: st.key, pit };
    releaseHands();
    responding = true;
    reacting = false;
    w.dodging = false;
    startGen('respond', respond(w, job));
    nextTask();
  }

  // --- running his acts ---------------------------------------------------------------------

  function startGen(kind, g) {
    gen = g;
    genKind = kind;
  }
  function pickNext() {
    const [kind, g] = choose(w);
    startGen(kind, g);
    w.rechoose = false;
  }

  /** Whatever's in his hands goes back where it belongs, or drops at his feet. */
  function releaseHands() {
    putBrush(w);
    const fx = a.x + 14 * L.s * a.face;
    const floor = clamp(a.gy + 6 * L.s, L.ground - 10 * L.s, L.H - 20 * L.s);
    const drop = (o) => Object.assign(o, { x: fx, y: a.gy - 40 * L.s, vx: 20 * a.face, vy: -100, vr: 3, floor, state: 'fly', side: sideOf(L, fx) });
    if (a.tool === 'bone') {
      const b = w.things.find((t) => t.state === 'hand');
      if (b) drop(b);
    }
    if (a.tool === 'hat' && a.hat) drop(a.hat);
    if (a.tool === 'clipboard' && board) drop(board);
    if (a.tool === 'shovel') w.shovel = w.ppit.dug > 0 ? 'practice' : 'main';
    if (a.carrying === 'crate') w.wrap.crate = 'here';
    a.tool = null;
    a.carrying = false;
    a.tapeTo = null;
  }

  function interrupt(g) {
    releaseHands();
    startGen('react', g);
    reacting = true;
    nextTask();
  }

  function nextTask() {
    if (w.rechoose && (genKind === 'act' || genKind === 'onsite') && !a.carrying) {
      releaseHands();
      pickNext();
    }
    let r = gen.next();
    for (let tries = 0; r.done && tries < 6; tries++) {
      responding = false;
      reacting = false;
      w.dodging = false;
      if (board && !boardSeen && board.state !== 'fly' && !nearHim(board.x, board.floor)) boardSeen = true; // he wandered off
      if (board && !boardSeen && !a.carrying && board.state !== 'fly') {
        boardSeen = true;
        startGen('react', readBoard(w, board, boardLine()));
        reacting = true;
      } else {
        pickNext();
      }
      r = gen.next();
    }
    const t = r.done ? wait(0.5, 'stand') : r.value;
    task = t;
    tElapsed = 0;
    a.from = { ...a.pose };
    a.blend = 0;
    a.blendDur = t.opts && t.opts.fast ? 0.1 : 0.35;
    if (t.kind === 'walk') {
      const tg = typeof t.target === 'function' ? t.target() : t.target;
      if (typeof tg === 'number') {
        t.x = tg;
        t.y = L.ground;
      } else {
        t.x = tg.x;
        t.y = tg.y ?? a.gy;
      }
      t.path = route(a.x, a.gy, t.x, t.y);
    }
    if (t.kind === 'wait' && t.opts.reveal) t.from = t.opts.reveal.pit.shown;
    if (t.opts && t.opts.onStart) t.opts.onStart();
  }

  function update(dt, time) {
    tElapsed += dt;
    a.blend = Math.min(1, a.blend + dt / a.blendDur);
    const sc = rigScale(L, a.gy);
    let target = a.pose;
    a.hammerAng = null;
    a.stickTo = null;
    if (task.kind === 'wait') {
      const o = task.opts;
      target = { ...POSES[task.pose] };
      if (o.reach) {
        const p = o.reach();
        target = reachPose(target, a, a.gy, sc, p.x, p.y);
      }
      if (o.reachMouth) {
        // hand placed so what it holds sits at his lips: the mug's rim, or the snack
        const m = mouthOf(target, a, a.gy, sc);
        const mug = a.tool === 'mug';
        target = reachPose(target, a, a.gy, sc, m.x - (mug ? 2 : 2) * sc * a.face, m.y + (mug ? 5.5 : 2) * sc);
      }
      if (o.reachHead) {
        const p = headTop(target, a, a.gy, sc);
        target = reachPose(target, a, a.gy, sc, p.x + 2 * sc * a.face, p.y);
      }
      if (o.brush) {
        target.fe += Math.sin(time * 13) * 0.28;
        target.fa += Math.sin(time * 13) * 0.12;
      }
      if (o.pauseHead != null) target.head = o.pauseHead;
      if (o.scratch) target.fe += Math.sin(time * 16) * 0.25;
      if (o.toast) {
        a.toast = Math.min(1, a.toast + dt / 6);
        target.fa += Math.sin(time * 2.2) * 0.05; // slowly turning the stick
        const flames = 0.65 + 0.35 * night; // as tall as drawFlames makes them
        a.stickTo = { x: L.fireX - 5 * L.s, y: L.ground - (8 + 38 * flames) * L.s + Math.sin(time * 2.2) * 1.5 * L.s };
      }
      if (o.chew) target.head += Math.sin(time * 14) * 0.05;
      if (o.wave) target.fe += Math.sin(time * 10) * 0.45;
      if (o.shake) {
        // shaking out a whacked thumb
        target.ba = 1.3 + Math.sin(time * 26) * 0.35;
        target.be = 0.9 + Math.sin(time * 26 + 1) * 0.4;
      }
      if (o.wobble) target.lean += Math.sin(time * 12) * 0.14;
      if (o.hammer) {
        // a proper swing: lift, hang, then down onto the top of whatever o.hammer() points at
        const hit = o.hammer();
        const t = (tElapsed / 0.62) % 1;
        const up = t < 0.1 ? 0 : t < 0.6 ? 0.5 - 0.5 * Math.cos(((t - 0.1) / 0.5) * Math.PI) : t < 0.78 ? 1 : 1 - ((t - 0.78) / 0.22) ** 2;
        const f = a.face;
        a.hammerAng = Math.PI / 2 + up * 1.75; // level at impact, raised up and back
        target = reachPose(target, a, a.gy, sc, hit.x - (10 + 5 * up) * sc * f, hit.y - 4 * sc - 12 * sc * up);
        if (t < timers.hammer && tElapsed > 0.3) {
          for (let k = 0; k < 4; k++) parts.push({ kind: 'dust', x: hit.x, y: hit.y, vx: rand(-40, 40) * L.s, vy: rand(-50, -15) * L.s, g: 30 * L.s, life: 1, decay: 1.6, size: 0.7 });
          if (o.onHit) o.onHit();
        }
        timers.hammer = t;
      }
      if (o.shovel) {
        const c = Math.sin(time * 7);
        target.lean += c * 0.18;
        target.fa += c * 0.35;
        target.ba += c * 0.3;
        timers.clod -= dt;
        if (timers.clod <= 0) {
          timers.clod = 0.55;
          for (let k = 0; k < 5; k++) {
            parts.push({ kind: 'clod', x: a.handX + 26 * L.s * a.face, y: a.gy - 2 * L.s, vx: a.face * rand(50, 140) * L.s, vy: rand(-260, -150) * L.s, g: 900 * L.s, life: 1, decay: 1.1, size: rand(2, 3.6) * L.s });
          }
        }
      }
      if (o.doze) {
        target.lean += Math.sin(time * 1.6) * 0.03;
        timers.zzz -= dt;
        if (timers.zzz <= 0) {
          timers.zzz = 1.3;
          parts.push({ kind: 'zzz', x: a.headX + 8 * L.s * a.face, y: a.headY - 12 * L.s, vx: 12 * L.s, vy: -24 * L.s, g: 0, life: 1, decay: 0.42, size: 1 });
        }
      }
      if (o.steam && a.tool === 'mug') {
        timers.steam -= dt;
        if (timers.steam <= 0) {
          timers.steam = 0.3;
          parts.push({ kind: 'steam', x: a.handX + 3 * L.s * a.face, y: a.handY - 6 * L.s, vx: rand(-4, 4) * L.s, vy: -16 * L.s, g: 0, life: 1, decay: 0.8, size: 2 * L.s });
        }
      }
      a.hop = o.hop ? Math.abs(Math.sin(time * 8)) * 12 : 0;
      if (o.reveal) {
        const k = clamp(tElapsed / task.dur, 0, 1);
        const P = o.reveal.pit;
        P.shown = lerp(task.from, o.reveal.to, k);
        if (k >= 1) task.from = P.shown;
      }
      if (o.dig) w.ppit.dug = lerp(o.digFrom || 0, 1, clamp(tElapsed / task.dur, 0, 1));
      if (tElapsed >= task.dur) nextTask();
    } else if (task.kind === 'walk') {
      const [px, py] = task.path[0];
      const dx = px - a.x;
      const dy = py - a.gy;
      const dist = Math.hypot(dx, dy);
      if (Math.abs(dx) > 1) a.face = Math.sign(dx);
      const run = (task.speed || 1) >= 2 && !a.carrying;
      const speed = 62 * sc * (task.speed || 1);
      const step = Math.min(dist, speed * dt);
      if (dist > 0) {
        a.x += (dx / dist) * step;
        a.gy += (dy / dist) * step;
      }
      a.phase += (step / ((run ? 40 : 26) * sc)) * Math.PI;
      a.hop = run ? Math.abs(Math.sin(a.phase)) * 5 : 0;
      target = walkPose(a.phase, !!a.carrying, run);
      if (dist - step < 0.5) {
        a.x = px;
        a.gy = py;
        task.path.shift();
        if (!task.path.length) nextTask(); // else on round the next corner
      }
    } else if (task.kind === 'tent') {
      // ducking through the doorway: deeper = smaller, darker, hidden by the tent walls
      a.depth = clamp(a.depth + task.dir * (dt / task.dur), 0, 1);
      if (task.dir > 0) a.alpha = a.depth > 0.75 ? clamp((1 - a.depth) / 0.25, 0, 1) : 1;
      a.phase += dt * 7;
      target = { ...POSES.duck };
      target.fl += Math.sin(a.phase) * 0.22;
      target.bl -= Math.sin(a.phase) * 0.22;
      if ((task.dir > 0 && a.depth >= 1) || (task.dir < 0 && a.depth <= 0)) nextTask();
    }
    for (const k of KEYS) a.pose[k] = lerp(a.from[k], target[k], a.blend);
    if (a.blend >= 1) Object.assign(a.from, target);
  }

  /**
   * His way from one spot to another without walking over today's trench: straight if it's
   * clear, otherwise round its corners (in front of it, unless he's going to or from behind it).
   */
  function route(x0, y0, x1, y1) {
    const s = L.s;
    const T = trench(L);
    // his feet stay off this box (the opening plus a little); he goes round by points just outside it
    const r = { l: T.x - T.hf - 6 * s, r: T.x + T.hf + 6 * s, t: T.yb - 3 * s, b: T.yf + 4 * s };
    const m = 6 * s;
    const inside = (x, y) => x > r.l && x < r.r && y > r.t && y < r.b;
    const straight = [[x1, y1]];
    if (inside(x0, y0) || inside(x1, y1)) return straight; // (already in it, or meant to be)
    const blocked = (ax, ay, bx, by) => {
      // does the segment pass through the box's inside? (Liang-Barsky)
      const dx = bx - ax;
      const dy = by - ay;
      let u0 = 0;
      let u1 = 1;
      for (const [p, q] of [[-dx, ax - r.l], [dx, r.r - ax], [-dy, ay - r.t], [dy, r.b - ay]]) {
        if (p === 0) {
          if (q <= 0) return false;
        } else {
          const u = q / p;
          if (p < 0) u0 = Math.max(u0, u);
          else u1 = Math.min(u1, u);
        }
      }
      return u1 - u0 > 1e-6;
    };
    if (!blocked(x0, y0, x1, y1)) return straight;
    const nodes = [[x0, y0], [r.l - m, r.b + m], [r.r + m, r.b + m]];
    if (y0 < r.t || y1 < r.t) nodes.push([r.l - m, r.t - m], [r.r + m, r.t - m]);
    nodes.push([x1, y1]);
    // shortest way through the corners
    const n = nodes.length;
    const dist = Array(n).fill(Infinity);
    const prev = Array(n).fill(-1);
    const done = Array(n).fill(false);
    dist[0] = 0;
    for (;;) {
      let u = -1;
      for (let i = 0; i < n; i++) if (!done[i] && dist[i] < Infinity && (u < 0 || dist[i] < dist[u])) u = i;
      if (u < 0 || u === n - 1) break;
      done[u] = true;
      for (let v = 0; v < n; v++) {
        if (done[v] || blocked(...nodes[u], ...nodes[v])) continue;
        const d = dist[u] + Math.hypot(nodes[v][0] - nodes[u][0], nodes[v][1] - nodes[u][1]);
        if (d < dist[v]) {
          dist[v] = d;
          prev[v] = u;
        }
      }
    }
    if (dist[n - 1] === Infinity) return straight;
    const path = [];
    for (let v = n - 1; v > 0; v = prev[v]) path.unshift(nodes[v]);
    return path;
  }

  // --- you and the scene -------------------------------------------------------------------

  const visible = () => a.alpha > 0.9 && a.depth === 0 && !a.inTent;
  /** He only notices what happens near him: on his side of the clipboard, a few steps away. */
  const nearHim = (x, y) =>
    visible() && (clipAway || sideOf(L, x) === sideOf(L, a.x)) && Math.hypot(x - a.x, (y - a.gy) * 1.5) < 260 * L.s;
  const canReact = () => visible() && !responding && !reacting && !a.carrying;
  const dozing = () => task && task.kind === 'wait' && task.opts.doze;

  function boardLine() {
    const st = w.dig.daily || {};
    if (st.status === 'lost') return 'Still a mystery, huh?';
    if ((st.misses || 0) >= 3) return 'That many guesses, huh?';
    return (
      {
        1: pick(['Brush 1?! Show-off.', 'Dang, you got this quickly.']),
        2: 'Two brushes. Sharp eyes!',
        3: 'Nice work.',
        4: 'Got there!',
        5: 'Phew, last brush.',
      }[st.layer] || 'Nice work.'
    );
  }

  function onClipEvent(e) {
    if (e.type === 'flung') {
      clipAway = true;
      const land = boardLanding(e.dir);
      board = { kind: 'board', x: land.x, y: land.startY, vx: e.dir * 60 * L.s, vy: 120 * L.s, rot: e.dir * 0.6, vr: -e.dir * 4, floor: land.y, state: 'fly', side: 0 };
      boardSeen = false;
    } else if (e.type === 'return') {
      if (!clipAway) return;
      clipAway = false;
      const his = a.tool === 'clipboard' || (reacting && genKind === 'react' && board && board.state !== 'propped' && board.state !== 'hung' && board.state !== 'thrown');
      board = null;
      if (his && !responding) interrupt(handBack(w));
      // anything lying where the clipboard goes hops out of the way
      const all = a.hat ? [...w.things, a.hat] : w.things;
      for (const o of all) {
        if (Math.abs(o.x - L.cx) < CLIP_WALL + 12 * L.s && (o.state === 'rest' || o.state === 'fly')) {
          const dir = o.x < L.cx ? -1 : 1;
          Object.assign(o, { state: 'fly', side: dir, vx: dir * 560 * L.s, vy: -520 * L.s, vr: dir * 6, floor: Math.max(o.floor, L.ground + 6 * L.s) });
        }
      }
    }
  }

  /** You clicked into the guess box before your first move: he drops what he's doing and heads to the pit. */
  function onFocusGuess() {
    const kind = w.dig.active;
    const st = w.dig[kind];
    if (!st || st.status !== 'playing' || st.started || w.readyKey === st.key) return;
    w.readyKey = st.key;
    if (responding || genKind === 'onsite') return;
    if (reacting) return; // he'll go once he's finished reacting (choose sends him)
    releaseHands();
    startGen('onsite', choose(w)[1]);
    nextTask();
  }

  function himAt(x, y, pad = 0) {
    if (!visible()) return false;
    const sc = rigScale(L, a.gy);
    const x0 = Math.min(a.x, a.headX) - 14 * sc - pad;
    const x1 = Math.max(a.x, a.headX) + 14 * sc + pad;
    return x > x0 && x < x1 && y > a.headY - 16 * sc - pad && y < a.gy + pad;
  }
  function thingAt(x, y) {
    for (let i = w.things.length - 1; i >= 0; i--) {
      const b = w.things[i];
      if (b.state === 'rest' && Math.hypot(x - b.x, y - b.y) < 24 * L.s) return b;
    }
    return null; // (his brush stays in its bucket: no stealing it)
  }
  const inPit = (x, y, cx, cy, rx, ry) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 < 1;
  function pitUnder(x, y) {
    const T = trench(L);
    if (y > T.yb && y < T.yf && Math.abs(x - T.x) < lerp(T.hb, T.hf, (y - T.yb) / (T.yf - T.yb))) return 'daily';
    if (w.ppit.dug > 0.5 && inPit(x, y, L.prX, L.prY + 4 * L.s, L.prRx, L.prRy * 1.4)) return 'practice';
    return null;
  }
  function pitLine(kind, what) {
    if (what === 'brush') return "There's my brush!";
    if (kind === 'daily') {
      const d = w.dig.daily;
      if (w.wrap.stage >= 3) return pick(["Huh? That pit's done.", 'Who put that there?']);
      if (d && d.answer) return `That's not from the ${d.answer.toLowerCase()}.`;
    }
    return pick(['Where did THAT come from?', 'Huh?!', "That's not part of it."]);
  }
  const weedAt = (x, y) => weeds.find((t) => Math.hypot(x - t.x, y - (t.lane - t.h - t.r)) < t.r * 1.4);
  const lizardAt = (x, y) => lizard.mode === 'sit' && night < 0.6 && Math.hypot(x - lizard.x, y - lizard.y) < 24 * L.s;
  const boardAt = (x, y) => board && (board.state === 'rest' || board.state === 'propped' || board.state === 'hung') && Math.hypot(x - board.x, y - board.y) < 30 * L.s;
  function screenBoneAt(x, y) {
    if (!screenBone || screenBone.state !== 'fly' || screenBone.t < 0.3) return false;
    const p = screenBonePos(screenBone);
    return Math.hypot(x - p.x, y - p.y) < 16 * p.scale + 10;
  }

  /** Shared throw physics: gravity, wind, bounces off the screen edges and the clipboard. True on settling. */
  function stepBody(o, dt, windNow) {
    const { s, W } = L;
    o.vy += 2000 * s * dt;
    if (windNow) o.vx += windNow * (o.kind === 'hat' ? 1100 : o.kind === 'board' ? 260 : 90) * s * dt;
    o.x += o.vx * dt;
    o.y += o.vy * dt;
    o.rot += o.vr * dt;
    const m = 12 * s;
    const open = clipAway || !o.side;
    // thrown across while the clipboard was away and it came back mid-flight: keep it on the side
    // it's actually on, rather than snapping it over to the other one
    if (!open && sideOf(L, o.x) !== o.side) o.side = sideOf(L, o.x);
    const lo = open || o.side < 0 ? m : L.cx + CLIP_WALL + m;
    const hi = !open && o.side < 0 ? L.cx - CLIP_WALL - m : W - m;
    if (o.x < lo) {
      o.x = lo;
      o.vx = Math.abs(o.vx) * 0.5;
    } else if (o.x > hi) {
      o.x = hi;
      o.vx = -Math.abs(o.vx) * 0.5;
    }
    if (o.y >= o.floor && o.vy > 0) {
      o.y = o.floor;
      if (o.vy > 280 * s) {
        o.vy *= -0.3;
        o.vx *= 0.55;
        o.vr *= 0.5;
      } else {
        o.vx = o.vy = o.vr = 0;
        return true;
      }
    }
    return false;
  }

  /** A flying thing crossing into the tent's roof from outside: the canvas gives, then throws it back. */
  function tentStrike(b, px, py) {
    const T = tentGeom(L);
    const A = [T.x, T.base - T.h];
    const mid = [T.x, T.base - T.h / 3];
    const sides = [['L', [T.x - T.w / 2, T.base], A], ['R', A, [T.x + T.w / 2, T.base]]].map(([side, P, Q]) => {
      const ex = Q[0] - P[0];
      const ey = Q[1] - P[1];
      const len = Math.hypot(ex, ey);
      let nx = -ey / len;
      let ny = ex / len;
      if ((mid[0] - P[0]) * nx + (mid[1] - P[1]) * ny < 0) {
        nx = -nx;
        ny = -ny;
      }
      const dist = (x, y) => (x - P[0]) * nx + (y - P[1]) * ny; // > 0: inside this side
      return { side, P, ex, ey, len, nx, ny, dist };
    });
    // only a thing that's now inside the tent's outline (not just past one roof line, which runs
    // on above the peak) and came in through that side of the roof
    if (!(b.y < T.base && sides.every((sd) => sd.dist(b.x, b.y) >= 0))) return false;
    // came in near the peak, past both roof lines? the side it's nearest now is the one it hit
    const order = [...sides].sort((p, q) => p.dist(b.x, b.y) - q.dist(b.x, b.y));
    for (const { side, P, ex, ey, len, nx, ny, dist } of order) {
      if (!(dist(px, py) < 0 && py < T.base)) continue;
      const u = clamp(((b.x - P[0]) * ex + (b.y - P[1]) * ey) / (len * len), 0.06, 0.94);
      const vn = b.vx * nx + b.vy * ny;
      if (vn <= 0) continue;
      // each hit in the same flight gives back less, so it can't bounce forever (between the
      // tent and the screen edge, or on the roof); a soft one just slides off
      const hits = (b.tentHits = (b.tentHits || 0) + 1);
      const give = [0.85, 0.45, 0.2][hits - 1] ?? 0.05;
      const cx = P[0] + ex * u;
      const cy = P[1] + ey * u;
      const tx = b.vx - vn * nx;
      const ty = b.vy - vn * ny;
      const out = vn * give;
      b.vr = -b.vr * 0.7;
      if (hits > 2 || vn < 220 * L.s) {
        b.x = cx - nx * 1.5 * L.s;
        b.y = cy - ny * 1.5 * L.s;
        const slide = hits > 2 ? 0.96 : 0.7; // after a few hits it just slides down the canvas
        b.vx = tx * slide - nx * out;
        b.vy = ty * slide - ny * out;
        return false;
      }
      const D = clamp((vn / L.s) * 0.034, 10, 32) * L.s;
      tentDent = { side, u, half: 56 * L.s, D, d: 0, t: 0 };
      b.tentHold = { x: cx, y: cy, nx, ny, t: 0, vx: tx * 0.8 - nx * out, vy: ty * 0.8 - ny * out };
      b.x = cx;
      b.y = cy;
      return true;
    }
    return false;
  }

  function bonk(b) {
    b.hit = true;
    const dir = Math.sign(b.vx) || 1;
    b.vx = -b.vx * 0.3;
    b.vy = -260 * L.s;
    b.floor = clamp(a.gy + rand(8, 30) * L.s, L.ground - 10 * L.s, L.H - 20 * L.s);
    if (a.hardHat) {
      for (let k = 0; k < 7; k++) parts.push({ kind: 'star', x: a.headX, y: a.headY - 10 * L.s, vx: rand(-90, 90) * L.s, vy: rand(-110, -30) * L.s, g: 0, life: 1, decay: 1.8, size: 3 * L.s });
      a.say = say(pick(['Nice try.', 'Ha! Hard hat.', '*tonk*']), 1.6);
      return;
    }
    if (responding) {
      a.say = say('Hey! Busy here!', 1.6); // keeps working
      return;
    }
    if (a.carrying) {
      a.say = say("Careful! It's fragile!", 1.8);
      return;
    }
    if (!a.hat) {
      a.hat = { kind: 'hat', x: a.headX, y: a.headY - 4 * L.s * CHAR, vx: dir * 170 * L.s, vy: -560 * L.s, rot: 0, vr: dir * 8, floor: clamp(a.gy + 6 * L.s, L.ground, L.H - 20 * L.s), state: 'fly', side: sideOf(L, a.headX) };
    }
    if (w.annoy >= 2) {
      w.annoy = 3;
      w.saveDay();
      interrupt(retaliate(w, b));
    } else {
      w.annoy = Math.max(w.annoy, 1);
      w.saveDay();
      interrupt(bonked(w));
    }
  }

  // --- the extras: wind, tumbleweeds, lizard, camel, shooting stars ------------------------

  const windNow = () => (gust.t < gust.dur ? gust.dir * Math.sin((Math.PI * gust.t) / gust.dur) : 0);
  function startGust(dir = pick([-1, 1])) {
    Object.assign(gust, { t: 0, dur: rand(3, 4.5), dir, next: rand(50, 110), hatChecked: false });
    if (Math.random() < 0.85) spawnWeed(dir);
  }
  function spawnWeed(dir = pick([-1, 1])) {
    weeds.push({ x: dir > 0 ? -40 : L.W + 40, lane: L.ground + rand(14, 70) * L.s, r: rand(11, 16) * L.s, vx: dir * rand(170, 240) * L.s, h: 0, hv: 0, rot: 0, seed: (Math.random() * 1e6) | 0 });
  }

  function stepExtras(dt) {
    const { s } = L;
    // gusts
    if (gust.t < gust.dur) {
      gust.t += dt;
      const wn = windNow();
      if (Math.random() < Math.abs(wn) * dt * 30) {
        parts.push({ kind: 'streak', x: gust.dir > 0 ? rand(-200, L.W * 0.6) : rand(L.W * 0.4, L.W + 200), y: rand(L.horizon - 60 * s, L.H - 10), vx: gust.dir * rand(700, 1100) * s, vy: 0, g: 0, life: 1, decay: 1.6, size: rand(50, 120) * s });
      }
      if (Math.random() < Math.abs(wn) * dt * 40) {
        parts.push({ kind: 'sand', x: rand(0, L.W), y: L.ground + rand(-10, 80) * s, vx: gust.dir * rand(180, 320) * s, vy: rand(-30, 0) * s, g: 40 * s, life: 1, decay: 1.2, size: 1.6 * s });
      }
      if (!gust.hatChecked && gust.t > 1) {
        gust.hatChecked = true;
        if (canReact() && !a.hat && !a.hardHat && !dozing() && Math.random() < 0.3) {
          a.hat = { kind: 'hat', x: a.headX, y: a.headY - 4 * s * CHAR, vx: gust.dir * 320 * s, vy: -420 * s, rot: 0, vr: gust.dir * 6, floor: clamp(a.gy + rand(4, 40) * s, L.ground, L.H - 20 * s), state: 'fly', side: sideOf(L, a.headX) };
          interrupt(chaseHat(w));
        }
      }
      // a resting hat skitters along in a strong gust
      if (a.hat && a.hat.state === 'rest' && Math.abs(wn) > 0.6 && Math.random() < dt * 3) {
        Object.assign(a.hat, { state: 'fly', vy: -220 * s, vx: wn * 220 * s, vr: wn * 5 });
      }
    } else {
      gust.next -= dt;
      if (gust.next <= 0) startGust();
    }
    // tumbleweeds
    for (let i = weeds.length - 1; i >= 0; i--) {
      const t = weeds[i];
      t.x += t.vx * dt;
      t.rot += (t.vx / t.r) * dt;
      t.hv -= 1400 * s * dt;
      t.h += t.hv * dt;
      if (t.h <= 0) {
        t.h = 0;
        t.hv = rand(120, 260) * s;
      }
      if (t.x < -80 || t.x > L.W + 80) weeds.splice(i, 1);
    }
    // the lizard: push-ups on its rock; runs off if you bother it; hides at night
    if (lizard.mode === 'sit') {
      if (night > 0.6) lizard.mode = 'hidden';
      lizard.nextPush -= dt;
      if (lizard.nextPush <= 0) {
        lizard.pushT = 1.2;
        lizard.nextPush = rand(4, 9);
        if (Math.random() < 0.3) lizard.face = -lizard.face;
      }
      lizard.pushT = Math.max(0, lizard.pushT - dt);
      lizard.push = lizard.pushT > 0 ? Math.abs(Math.sin(lizard.pushT * 8)) : 0;
    } else if (lizard.mode === 'hidden') {
      if (night < 0.6) lizard.mode = 'sit';
    } else if (lizard.mode === 'run') {
      lizard.x -= 300 * s * dt;
      lizard.push = 0;
      if (lizard.x < -40) {
        lizard.mode = 'away';
        lizard.away = rand(20, 40);
      }
    } else if (lizard.mode === 'away') {
      lizard.away -= dt;
      if (lizard.away <= 0) lizard.mode = 'back';
    } else if (lizard.mode === 'back') {
      lizard.x += 60 * s * dt;
      if (lizard.x >= L.rockX) {
        lizard.x = L.rockX;
        lizard.mode = 'sit';
        lizard.face = -1;
      }
    }
    lizard.y = lizard.mode === 'sit' || lizard.mode === 'hidden' ? L.rockY - 8 * s : L.rockY + 3 * s;
    // a camel now and then, far off
    if (camel.on) {
      camel.x += camel.dir * 22 * s * dt;
      camel.phase += dt * 3.2;
      if (camel.x < -80 || camel.x > L.W + 80) {
        camel.on = false;
        camel.next = rand(80, 160);
      }
    } else {
      camel.next -= dt;
      if (camel.next <= 0) {
        camel.on = true;
        camel.dir = pick([-1, 1]);
        camel.x = camel.dir > 0 ? -60 : L.W + 60;
      }
    }
    // shooting stars at night
    if (night > 0.6) {
      shooting.next -= dt;
      if (shooting.next <= 0) {
        shooting.next = rand(12, 35);
        shooting.list.push({ x: rand(0.1, 0.9) * L.W, y: rand(0.05, 0.35) * L.horizon, vx: pick([-1, 1]) * rand(500, 800), vy: rand(150, 260), t: 0, dur: rand(0.6, 0.9) });
      }
    }
    for (let i = shooting.list.length - 1; i >= 0; i--) {
      const st = shooting.list[i];
      st.t += dt;
      st.x += st.vx * dt;
      st.y += st.vy * dt;
      if (st.t > st.dur) shooting.list.splice(i, 1);
    }
  }

  function stepThings(dt) {
    const wn = windNow();
    if (tentDent) {
      // the canvas gives, springs back a touch too far, and settles
      const t = (tentDent.t += dt);
      tentDent.d = tentDent.D * Math.exp(-4.5 * t) * Math.sin(15 * t + 0.0001);
      if (t > 1.6) tentDent = null;
    }
    for (let i = w.things.length - 1; i >= 0; i--) {
      const b = w.things[i];
      if (b.state !== 'fly') continue;
      // he sees it coming?
      if (b.thrown && !b.hit && !b.dodgeChecked && canReact() && !dozing()) {
        const dx = a.x - b.x;
        if (Math.abs(dx) < 240 * L.s && Math.sign(b.vx) === Math.sign(dx) && b.y < a.gy) {
          b.dodgeChecked = true;
          if (w.annoy === 1 || (a.hardHat && Math.random() < 0.25)) {
            if (w.annoy === 1) {
              w.annoy = 2;
              w.saveDay();
            }
            w.dodging = true;
            interrupt(dodge(w, pick(['Ha! Missed!', 'Too slow!'])));
          }
        }
      }
      if (b.tentHold) {
        // riding the canvas in, then flung back out as it springs
        const hd = b.tentHold;
        hd.t += dt;
        const d = tentDent ? tentDent.d : 0;
        b.x = hd.x + hd.nx * d;
        b.y = hd.y + hd.ny * d;
        if (hd.t >= 0.085) {
          b.vx = hd.vx;
          b.vy = hd.vy;
          b.tentHold = null;
        }
        continue;
      }
      const px = b.x;
      const py = b.y;
      const settled = stepBody(b, dt, wn * 0.3);
      if (!settled && tentStrike(b, px, py)) continue;
      if (!b.hit && b.thrown && !w.dodging && himAt(b.x, b.y, 6 * L.s)) bonk(b);
      if (lizard.mode === 'sit' && Math.hypot(b.x - lizard.x, b.y - lizard.y) < 60 * L.s) lizard.mode = 'run';
      if (!settled) continue;
      b.state = 'rest';
      b.tentHits = 0;
      b.hit = false;
      b.thrown = false;
      b.dodgeChecked = false;
      let r = ((b.rot % Math.PI) + Math.PI) % Math.PI;
      if (r > Math.PI / 2) r -= Math.PI;
      b.rot = clamp(r, -0.5, 0.5);
      const kind = pitUnder(b.x, b.y);
      if (kind) {
        if (b.kind === 'bone') {
          w.things.splice(i, 1); // buried in his dig
          for (let k = 0; k < 14; k++) parts.push({ kind: 'dust', x: b.x, y: b.y, vx: rand(-40, 40) * L.s, vy: rand(-60, -20) * L.s, g: 30 * L.s, life: 1, decay: 1.1, size: 1 });
        }
        if (canReact() && nearHim(b.x, b.y)) interrupt(pitSurprise(w, kind, pitLine(kind, b.kind)));
      }
    }
    if (board && board.state === 'thrown') {
      const f = board.fly;
      f.t += dt;
      const k = clamp(f.t / f.dur, 0, 1);
      const P = signPeg(L);
      const hx = P.x - Math.sin(f.rot1) * hang();
      const hy = P.y + Math.cos(f.rot1) * hang();
      board.x = lerp(f.x0, hx, k);
      board.y = lerp(f.y0, hy, k) - Math.sin(k * Math.PI) * f.arc;
      board.rot = f.rot1 - (1 - k) * f.spin;
      if (k >= 1) {
        Object.assign(board, { state: 'hung', rot: f.rot1, vr: 0 });
        for (let n = 0; n < 5; n++) parts.push({ kind: 'dust', x: P.x, y: P.y, vx: rand(-30, 30) * L.s, vy: rand(-40, -10) * L.s, g: 30 * L.s, life: 1, decay: 1.6, size: 0.7 });
      }
    }
    if (board && board.state === 'hung') {
      // swinging from its clip on the sign's corner, settling
      board.vr += (-38 * board.rot - 2.4 * board.vr) * dt;
      board.rot += board.vr * dt;
      const P = signPeg(L);
      board.x = P.x - Math.sin(board.rot) * hang();
      board.y = P.y + Math.cos(board.rot) * hang();
    }
    if (board && board.state === 'fly' && stepBody(board, dt, wn)) {
      board.state = 'rest';
      board.rot = ((board.rot % TAU) + TAU) % TAU > Math.PI ? -0.2 : 0.2;
      if (!nearHim(board.x, board.floor)) {
        boardSeen = true; // too far off for him to notice: it stays where it fell
      } else if (!responding && !a.carrying) {
        boardSeen = true;
        interrupt(readBoard(w, board, boardLine()));
      } // else: he'll get to it once he's free, if he's still close by

    }
    if (a.hat && a.hat.state === 'fly' && stepBody(a.hat, dt, wn)) {
      a.hat.state = 'rest';
      a.hat.rot = 0;
    }
    if (a.say) {
      a.say.left -= dt;
      if (a.say.left <= 0) a.say = null;
    }
    // the bone he threw at you
    if (screenBone) {
      const sb = screenBone;
      if (sb.state === 'fly') {
        sb.t += dt / 0.8;
        if (sb.t >= 1) {
          sb.state = 'stuck';
          sb.life = 0;
          shake = 0.3;
        }
      } else {
        sb.life += dt;
        if (sb.state === 'stuck' && sb.life > 0.5) sb.state = 'slide';
        if (sb.life > 2.6) screenBone = null;
      }
    }
    shake = Math.max(0, shake - dt);
    for (const f of flashes) f.t += dt;
    while (flashes.length && flashes[0].t > 0.35) flashes.shift();
    updateWrap(dt);
    for (let i = parts.length - 1; i >= 0; i--) {
      const d = parts[i];
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.vy += (d.g || 0) * dt;
      d.life -= dt * d.decay;
      if (d.life <= 0) parts.splice(i, 1);
    }
  }

  function screenBonePos(sb) {
    const t = clamp(sb.t, 0, 1);
    const k = t * t;
    if (sb.state === 'fly') {
      return { x: lerp(sb.x0, sb.tx, k), y: lerp(sb.y0, sb.ty, k) - Math.sin(Math.PI * t) * 120 * L.s, scale: L.s * (1 + 7 * Math.pow(t, 2.2)), rot: t * sb.spin };
    }
    const slide = sb.state === 'slide' ? (sb.life - 0.5) * 70 : 0;
    return { x: sb.tx, y: sb.ty + slide, scale: L.s * 8, rot: sb.spin };
  }

  const local = (e) => {
    const r = canvas.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  function onDown(e) {
    if (e.button) return;
    const [x, y] = local(e);
    if (screenBoneAt(x, y)) {
      const p = screenBonePos(screenBone);
      for (let k = 0; k < 12; k++) parts.push({ kind: 'star', x: p.x, y: p.y, vx: rand(-260, 260), vy: rand(-260, 260), g: 0, life: 1, decay: 1.6, size: 5 });
      screenBone = null;
      a.say = say(pick(['Nice catch!', 'Whoa, good hands!']), 2);
      return;
    }
    const b = thingAt(x, y);
    if (b) {
      b.state = 'held';
      b.side = sideOf(L, b.x);
      ptr.thing = b;
      ptr.id = e.pointerId;
      ptr.off = [b.x - x, b.y - y];
      ptr.hist = [[b.x, b.y, performance.now()]];
      canvas.setPointerCapture(e.pointerId);
      canvas.style.cursor = 'grabbing';
      e.preventDefault();
      return;
    }
    if (boardAt(x, y) || (board && a.tool === 'clipboard' && himAt(x, y))) {
      emitClip({ type: 'return' });
      return;
    }
    if (lizardAt(x, y)) {
      lizard.mode = 'run';
      return;
    }
    const t = weedAt(x, y);
    if (t) {
      t.hv = 560 * L.s;
      t.vx *= 1.1;
      return;
    }
    if (himAt(x, y) && !responding && !reacting && !a.carrying) {
      if (dozing()) {
        interrupt(tapped(w, 1, true));
        return;
      }
      const now = performance.now();
      taps = taps.filter((t0) => now - t0 < 12000);
      taps.push(now);
      interrupt(tapped(w, taps.length, false));
    }
  }
  function onMove(e) {
    const [x, y] = local(e);
    ptrLast = { x, y };
    const b = ptr.thing;
    if (b && e.pointerId === ptr.id) {
      const lo = clipAway || b.side < 0 ? 10 * L.s : L.cx + CLIP_WALL + 10 * L.s;
      const hi = !clipAway && b.side < 0 ? L.cx - CLIP_WALL - 10 * L.s : L.W - 10 * L.s;
      const nx = clamp(x + ptr.off[0], lo, hi);
      b.rot += (nx - b.x) * 0.01;
      b.x = nx;
      b.y = clamp(y + ptr.off[1], 10, L.H - 10);
      const now = performance.now();
      ptr.hist.push([b.x, b.y, now]);
      while (ptr.hist.length > 2 && now - ptr.hist[0][2] > 90) ptr.hist.shift();
      return;
    }
    canvas.style.cursor = thingAt(x, y)
      ? 'grab'
      : himAt(x, y) || boardAt(x, y) || lizardAt(x, y) || weedAt(x, y) || screenBoneAt(x, y)
        ? 'pointer'
        : '';
  }
  function onUp(e) {
    const b = ptr.thing;
    if (!b || e.pointerId !== ptr.id) return;
    const { s, ground, H } = L;
    const [x0, y0, t0] = ptr.hist[0];
    const dt = Math.max(0.016, (performance.now() - t0) / 1000);
    let vx = (b.x - x0) / dt;
    let vy = (b.y - y0) / dt;
    const sp = Math.hypot(vx, vy);
    const max = 2400 * s;
    if (sp > max) {
      vx *= max / sp;
      vy *= max / sp;
    }
    Object.assign(b, {
      side: sideOf(L, b.x),
      vx, vy, vr: (vx * 0.012) / s, state: 'fly', thrown: sp > 300 * s, dodgeChecked: false,
      // where it lands: the depth you let go at, or somewhere near the ground line if released in the sky
      floor: b.y >= ground - 20 * s ? clamp(b.y, ground - 18 * s, H - 12 * s) : ground + rand(6, 46) * s,
    });
    ptr.thing = null;
    canvas.releasePointerCapture?.(e.pointerId);
    canvas.style.cursor = 'grab';
  }

  // --- drawing --------------------------------------------------------------------------------

  /** The specimen as uncovered so far, laid in a pit: clipped to an oval, or to a polygon (the trench floor). */
  function drawPitContents(pit, x, y, rx, ry, floor = null) {
    renderPit(pit);
    ctx.save();
    ctx.beginPath();
    if (floor) floor.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
    else ctx.ellipse(x, y, rx, ry, 0, 0, TAU);
    ctx.clip();
    const pw = rx * 1.9;
    const ph = pw * (PH / PW) * 0.42;
    ctx.drawImage(pit.out, x - pw / 2, y - ph / 2, pw, ph);
    if (night > 0) {
      ctx.fillStyle = `rgba(30,28,50,${0.45 * night})`;
      ctx.fillRect(x - rx, y - ry, rx * 2, ry * 2);
    }
    ctx.restore();
  }

  // --- after the dig: tosses into the crate, the truck -------------------------------------

  function hint(x, y, text) {
    parts.push({ kind: 'hint', text, x, y, vx: 0, vy: -22 * L.s, g: 0, life: 1, decay: 0.9, size: 1 });
  }
  const crateState = () => (w.wrap.stage >= 2 || w.wrap.lid ? 'closed' : 'open');
  const truckY = () => L.ground - 14 * L.s; // parked just behind the crate
  const hang = () => BOARD_HOLE * BOARD_S * L.s; // the clip's hole to the middle of the hanging clipboard
  const TRUCK = 1.75; // the truck's drawing scale: its cab stands a head taller than him
  const truckPark = () => Math.min(L.crateX + 22 * TRUCK * L.s, L.W - 92 * TRUCK * L.s); // bed behind the crate, cab on screen

  function updateWrap(dt) {
    const wr = w.wrap;
    wr.left += (wr.leftTo - wr.left) * Math.min(1, dt * 6);
    if (Math.abs(wr.left - wr.leftTo) < 0.002) wr.left = wr.leftTo;
    for (let i = tosses.length - 1; i >= 0; i--) {
      const o = tosses[i];
      if (o.done) {
        if (o.gone) tosses.splice(i, 1);
        continue;
      }
      o.t += dt;
      const k = clamp(o.t / o.dur, 0, 1);
      o.x = lerp(o.x0, o.x1, k);
      o.y = lerp(o.y0, o.y1, k) - Math.sin(k * Math.PI) * (o.arc ?? 60) * L.s;
      o.rot += o.spin * dt;
      if (k >= 1) {
        o.done = true;
        if (o.into) {
          o.gone = true;
          wr.inCrate++;
          for (let n = 0; n < 7; n++) parts.push({ kind: 'straw', x: o.x1 + rand(-10, 10) * L.s, y: o.y1, vx: rand(-50, 50) * L.s, vy: rand(-110, -40) * L.s, g: 320 * L.s, life: 1, decay: 1.5, size: 1.4 * L.s });
        } else {
          o.rot = 0.15;
          for (let n = 0; n < 8; n++) parts.push({ kind: 'dust', x: o.x1, y: o.y1, vx: rand(-40, 40) * L.s, vy: rand(-50, -15) * L.s, g: 30 * L.s, life: 1, decay: 1.2, size: 1 });
        }
        if (o.onLand) o.onLand(o);
      }
    }
    if (wr.fly) {
      const f = wr.fly;
      f.t += dt;
      if (f.t >= f.dur) {
        wr.fly = null;
        wr.crate = 'truck';
        for (let n = 0; n < 10; n++) parts.push({ kind: 'dust', x: f.x1 + rand(-30, 30) * L.s, y: f.y1, vx: rand(-40, 40) * L.s, vy: rand(-40, -10) * L.s, g: 30 * L.s, life: 1, decay: 1.2, size: 1 });
      }
    }
    const t = wr.truck;
    if (t) {
      const park = truckPark();
      if (t.mode === 'in') {
        t.x = Math.max(park, t.x - Math.max(20, Math.min(110, (t.x - park) * 1.2)) * L.s * dt);
        t.beep -= dt;
        if (t.beep <= 0) {
          t.beep = 0.55;
          hint(t.x - 76 * TRUCK * L.s, truckY() - 40 * TRUCK * L.s, 'beep');
        }
        if (t.x - park < 0.5) t.mode = 'parked';
      } else if (t.mode === 'out') {
        t.waited += dt;
        if (t.waited > 0.7) {
          t.v = Math.min(260, t.v + 160 * dt);
          t.x += t.v * L.s * dt;
          if (Math.random() < 0.5) parts.push({ kind: 'dust', x: t.x - 60 * TRUCK * L.s, y: truckY() - 4 * L.s, vx: rand(-60, -20) * L.s, vy: rand(-30, -10) * L.s, g: 0, life: 1, decay: 0.9, size: 1 });
        }
        if (t.x > L.W + 80 * TRUCK * L.s) {
          wr.truck = null;
          if (wr.crate === 'truck') wr.crate = 'gone';
        }
      }
    }
  }

  function drawTruckNow(time) {
    const t = w.wrap.truck;
    const { s } = L;
    const ts = s * TRUCK;
    const moving = t.mode === 'in' || (t.mode === 'out' && t.waited > 0.7);
    drawTruck(ctx, t.x, truckY(), ts, night, time, moving, t.mode === 'in' ? -1 : 1);
    if (w.wrap.crate === 'truck') {
      const bed = truckBed(t.x, truckY(), ts);
      drawCrate(ctx, bed.x, bed.y, s, night, 'closed', 0, false);
    }
    if (night > 0.3) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const hx = t.x + 86 * ts;
      const hy = truckY() - 43 * ts;
      const beam = ctx.createLinearGradient(hx, hy, hx + 160 * s, hy);
      beam.addColorStop(0, `rgba(255,240,190,${0.4 * night})`);
      beam.addColorStop(1, 'rgba(255,240,190,0)');
      ctx.fillStyle = beam;
      ctx.beginPath();
      ctx.moveTo(hx, hy - 2 * s);
      ctx.lineTo(hx + 160 * s, hy - 18 * s);
      ctx.lineTo(hx + 160 * s, hy + 30 * s);
      ctx.lineTo(hx, hy + 3 * s);
      ctx.fill();
      ctx.restore();
    }
  }

  function drawFrame(time) {
    const { s, ground } = L;
    const ox = shake > 0 ? rand(-5, 5) : 0;
    const oy = shake > 0 ? rand(-5, 5) : 0;
    const raw = () => ctx.setTransform(1, 0, 0, 1, ox * dpr, oy * dpr);
    const base = () => ctx.setTransform(dpr, 0, 0, dpr, ox * dpr, oy * dpr);
    const shade = (c) => mix(c, '#2d2a3a', night * 0.45);
    raw();
    ctx.drawImage(far, 0, 0);
    base();
    if (camel.on) drawCamel(ctx, camel.x, L.horizon + 32 * s, s * 0.55, camel.dir, camel.phase, night);
    for (const st of shooting.list) {
      const f = 1 - st.t / st.dur;
      const g = ctx.createLinearGradient(st.x - st.vx * 0.12, st.y - st.vy * 0.12, st.x, st.y);
      g.addColorStop(0, 'rgba(255,250,230,0)');
      g.addColorStop(1, `rgba(255,250,230,${0.9 * f})`);
      ctx.strokeStyle = g;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(st.x - st.vx * 0.12, st.y - st.vy * 0.12);
      ctx.lineTo(st.x, st.y);
      ctx.stroke();
    }
    raw();
    ctx.drawImage(near, 0, 0);
    base();
    drawCamp(ctx, L, night, tentDent);

    if (lizard.mode !== 'hidden' && lizard.mode !== 'away') {
      drawLizard(ctx, lizard.x, lizard.y, s, lizard.mode === 'run' ? -1 : lizard.mode === 'back' ? 1 : lizard.face, time, lizard.push, night);
    }

    // props that change: crate lid, tool bucket, shovel
    if (w.wrap.truck) drawTruckNow(time);
    if (w.wrap.fly) {
      const f = w.wrap.fly;
      const k = clamp(f.t / f.dur, 0, 1);
      const e = k * k * (3 - 2 * k);
      drawCrate(ctx, lerp(f.x0, f.x1, e), lerp(f.y0, f.y1, e) - Math.sin(k * Math.PI) * 14 * s, s, night, 'closed', 0, false);
    }
    // lantern glow in the tent at night (brighter while he's inside)
    if (night > 0.2) {
      const gx = L.tentX;
      const gy = ground - 30 * s;
      const r = (a.inTent ? 70 : 45) * s;
      const glow = ctx.createRadialGradient(gx, gy, 0, gx, gy, r);
      glow.addColorStop(0, `rgba(255,200,110,${0.55 * night})`);
      glow.addColorStop(1, 'rgba(255,200,110,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(gx - r, gy - r, r * 2, r * 2);
    }

    // today's pit: the specimen as uncovered so far (and, once you're done, as he packs it)
    const dailyPit = w.pits.daily;
    if (dailyPit.data) {
      dailyPit.cap = w.wrap.left >= 1 ? Infinity : w.wrap.left * FULL;
      if (w.wrap.left > 0) {
        const T = trench(L);
        const fy = (T.floor[0][1] + T.floor[2][1]) / 2;
        drawPitContents(dailyPit, T.x, fy, T.hf - 4 * s, (T.floor[2][1] - T.floor[0][1]) / 2, T.floor);
      }
    }
    drawStakes(ctx, L, night, w.stakes, time);
    // the practice pit
    drawPracticePit(ctx, L, night, w.ppit.dug);
    const pp = w.pits.practice;
    if (w.ppit.key && pp.data && pp.data.key === w.ppit.key) drawPitContents(pp, L.prX, L.prY + 4 * s, L.prRx, L.prRy);

    const lampOn = night > 0.35;
    const lit = clamp((night - 0.35) / 0.4, 0, 1);
    if (lampOn) {
      const { pitX, pitRx } = L;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const pool = ctx.createRadialGradient(pitX - 10 * s, ground + 2 * s, 0, pitX - 10 * s, ground + 2 * s, pitRx * 2.1);
      pool.addColorStop(0, `rgba(255,214,140,${0.42 * lit})`);
      pool.addColorStop(1, 'rgba(255,214,140,0)');
      ctx.fillStyle = pool;
      ctx.beginPath();
      ctx.ellipse(pitX - 10 * s, ground + 2 * s, pitRx * 2.1, pitRx * 0.55, 0, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
    drawFlames(ctx, L, night, time, windNow());

    // everything loose, sorted by depth around him
    const boneCol = mix('#f0e6d0', '#a29db0', night * 0.7);
    const items = [];
    for (const b of w.things) {
      if (b.state === 'rest' || b.state === 'fly') items.push({ lane: b.floor, draw: () => drawThing(b, boneCol, shade) });
    }
    if (a.hat && (a.hat.state === 'rest' || a.hat.state === 'fly')) items.push({ lane: a.hat.floor, draw: () => drawThing(a.hat, boneCol, shade) });
    if (board && board.state !== 'carried') {
      const lane = board.state === 'propped' ? ground - 1 : board.state === 'hung' || board.state === 'thrown' ? ground - 34 * s : board.floor;
      items.push({
        lane,
        draw: () => {
          drawThing(board, boneCol, shade);
          if (board.state === 'hung') drawPeg(ctx, L, night); // the peg through the clip's hole
        },
      });
    }
    // the props he can walk in front of or behind
    if (w.wrap.crate === 'here') items.push({ lane: ground, draw: () => drawCrate(ctx, L.crateX, ground, s, night, crateState(), w.wrap.inCrate) });
    items.push({ lane: L.bucketY, draw: () => drawBucket(ctx, L, night, w.brush.state === 'bucket') });
    if (w.shovel !== 'hand') {
      // stuck in the dirt (the practice one in its pile, which is drawn before all this)
      const sp = shovelSpot(L, w.shovel);
      items.push({ lane: sp.y, draw: () => drawShovel(ctx, sp.x, sp.y, sp.rot, s, night, true) });
    }
    for (const t of weeds) {
      items.push({
        lane: t.lane,
        draw: () => {
          ctx.fillStyle = 'rgba(50,30,15,0.18)';
          ctx.beginPath();
          ctx.ellipse(t.x, t.lane + 2 * s, t.r * 0.9, 3 * s, 0, 0, TAU);
          ctx.fill();
          drawTumbleweed(ctx, t.x, t.lane - t.h, t.r, t.rot, night, t.seed);
        },
      });
    }
    items.sort((p, q) => p.lane - q.lane);
    items.filter((it) => it.lane <= a.gy).forEach((it) => it.draw());

    const sc = rigScale(L, a.gy);
    if (a.depth > 0) {
      const k = 1 - 0.2 * a.depth;
      ctx.save();
      ctx.translate(a.x, a.gy - 12 * s * a.depth);
      ctx.scale(k, k);
      ctx.translate(-a.x, -a.gy);
      drawDigger(ctx, a, a.gy, sc, Math.max(night, a.depth * 0.95), time);
      ctx.restore();
      raw();
      ctx.drawImage(front, 0, 0);
      base();
    } else if (a.alpha > 0) {
      const hand = drawDigger(ctx, a, a.gy, sc, night, time);
      a.headX = hand.hx;
      a.headY = hand.hy;
      a.handX = hand.x;
      a.handY = hand.y;
      if (w.wrap.crate === 'held') drawCrate(ctx, a.handX + 16 * s * a.face, a.handY + 26 * s, s, night, 'closed', 0, false);
    }
    for (const o of tosses) if (!o.hidden) drawBone(ctx, o.x, o.y, o.rot, s, boneCol);
    items.filter((it) => it.lane > a.gy).forEach((it) => it.draw());
    if (ptr.thing) drawThing(ptr.thing, boneCol, shade);

    if (lampOn) {
      const { headX, headY } = lampGeom(L);
      const { pitX, pitRx } = L;
      const flicker = 0.94 + Math.sin(time * 23) * 0.02 + Math.sin(time * 7.3) * 0.03;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const cone = ctx.createLinearGradient(headX, headY, pitX, ground);
      cone.addColorStop(0, `rgba(255,236,170,${0.32 * lit * flicker})`);
      cone.addColorStop(1, 'rgba(255,220,150,0.03)');
      ctx.fillStyle = cone;
      ctx.beginPath();
      ctx.moveTo(headX - 8 * s, headY + 6 * s);
      ctx.lineTo(headX + 8 * s, headY + 8 * s);
      ctx.lineTo(pitX + pitRx * 1.5, ground + 10 * s);
      ctx.lineTo(pitX - pitRx * 1.5, ground + 12 * s);
      ctx.closePath();
      ctx.fill();
      const bulb = ctx.createRadialGradient(headX, headY + 4 * s, 0, headX, headY + 4 * s, 26 * s);
      bulb.addColorStop(0, `rgba(255,245,200,${0.9 * lit})`);
      bulb.addColorStop(1, 'rgba(255,245,200,0)');
      ctx.fillStyle = bulb;
      ctx.fillRect(headX - 26 * s, headY - 22 * s, 52 * s, 52 * s);
      ctx.restore();
    }

    // dust from the brush
    if (task && task.kind === 'wait' && task.opts.brush && !reduced && Math.random() < 0.6) {
      parts.push({ kind: 'dust', x: a.handX + 14 * s * a.face, y: a.handY + 8 * s, vx: rand(-14, 14) * s, vy: rand(-26, -8) * s, g: 30 * s, life: 1, decay: 1.1, size: 1 });
    }
    drawParticles(s);

    for (const f of flashes) {
      const k = 1 - f.t / 0.35;
      const g = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, 140 * s);
      g.addColorStop(0, `rgba(255,255,250,${0.85 * k})`);
      g.addColorStop(1, 'rgba(255,255,250,0)');
      ctx.fillStyle = g;
      ctx.fillRect(f.x - 140 * s, f.y - 140 * s, 280 * s, 280 * s);
    }
    if (a.say && visible() && !dozing()) {
      drawBubble(ctx, L, a.headX, a.headY - 22 * s * CHAR, a.say.text, clamp(a.say.left / 0.3, 0, 1));
    }
    if (screenBone) drawScreenBone(boneCol);
  }

  function drawThing(o, boneCol, shade) {
    const { s } = L;
    if (o.state !== 'held' && o.state !== 'propped' && o.state !== 'hung' && o.state !== 'thrown') {
      const lift = clamp((o.floor - o.y) / (120 * s), 0, 1);
      ctx.fillStyle = `rgba(50,30,15,${0.22 * (1 - lift * 0.7)})`;
      ctx.beginPath();
      ctx.ellipse(o.x, o.floor + 4 * s, (o.kind === 'board' ? 22 : 15) * s * (1 - lift * 0.4), 3.5 * s, 0, 0, TAU);
      ctx.fill();
    }
    if (o.kind === 'hat') drawHat(ctx, o.x, o.y - 1 * s, o.rot, s * CHAR, shade);
    else if (o.kind === 'board') drawBoard(ctx, o.x, o.y, o.rot, s * BOARD_S, o.state === 'rest' ? 0.42 : 1, shade);
    else if (o.kind === 'brush') {
      ctx.save();
      ctx.translate(o.x, o.y);
      ctx.rotate(o.rot);
      ctx.lineCap = 'round';
      ctx.strokeStyle = shade('#8a5a2b');
      ctx.lineWidth = 3 * s;
      ctx.beginPath();
      ctx.moveTo(-10 * s, 0);
      ctx.lineTo(4 * s, 0);
      ctx.stroke();
      ctx.strokeStyle = shade('#d9c38f');
      ctx.lineWidth = 6 * s;
      ctx.beginPath();
      ctx.moveTo(4 * s, 0);
      ctx.lineTo(10 * s, 0);
      ctx.stroke();
      ctx.restore();
    } else drawBone(ctx, o.x, o.y, o.rot, s * (o.state === 'held' ? 1.12 : 1), boneCol);
  }

  function drawParticles(s) {
    for (const d of parts) {
      const al = clamp(d.life, 0, 1);
      if (d.kind === 'dust' || d.kind === 'straw') {
        ctx.fillStyle = d.kind === 'dust' ? `rgba(214,178,128,${al * 0.7})` : `rgba(226,196,104,${al * 0.9})`;
        ctx.beginPath();
        ctx.arc(d.x, d.y, (2.5 - d.life) * s, 0, TAU);
        ctx.fill();
      } else if (d.kind === 'clod') {
        ctx.fillStyle = `rgba(120,80,45,${al})`;
        ctx.beginPath();
        ctx.arc(d.x, d.y, d.size, 0, TAU);
        ctx.fill();
      } else if (d.kind === 'steam') {
        ctx.fillStyle = `rgba(250,248,240,${al * 0.45})`;
        ctx.beginPath();
        ctx.arc(d.x + Math.sin(d.life * 9) * 2 * s, d.y, d.size + (1 - d.life) * 4 * s, 0, TAU);
        ctx.fill();
      } else if (d.kind === 'hint') {
        ctx.fillStyle = `rgba(255,250,236,${al})`;
        ctx.strokeStyle = `rgba(70,45,25,${al * 0.6})`;
        ctx.lineWidth = 3 * s;
        ctx.font = `700 ${Math.round(15 * s)}px Caveat, cursive`;
        ctx.textAlign = 'center';
        ctx.strokeText(d.text, d.x, d.y);
        ctx.fillText(d.text, d.x, d.y);
      } else if (d.kind === 'zzz') {
        ctx.fillStyle = `rgba(250,246,232,${al})`;
        ctx.font = `700 ${Math.round((14 + (1 - d.life) * 12) * s)}px Caveat, cursive`;
        ctx.textAlign = 'center';
        ctx.fillText('z', d.x + Math.sin(d.life * 6) * 4 * s, d.y);
      } else if (d.kind === 'star') {
        ctx.fillStyle = `rgba(255,224,120,${al})`;
        const r = d.size * (0.6 + al * 0.6);
        ctx.beginPath();
        for (let k = 0; k < 8; k++) {
          const ang = (k / 8) * TAU;
          const rr = k % 2 ? r * 0.35 : r;
          ctx.lineTo(d.x + Math.cos(ang) * rr, d.y + Math.sin(ang) * rr);
        }
        ctx.fill();
      } else if (d.kind === 'streak') {
        ctx.strokeStyle = `rgba(255,252,240,${al * 0.28})`;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(d.x, d.y);
        ctx.lineTo(d.x - Math.sign(d.vx) * d.size, d.y);
        ctx.stroke();
      } else if (d.kind === 'sand') {
        ctx.fillStyle = `rgba(232,200,150,${al * 0.7})`;
        ctx.fillRect(d.x, d.y, d.size * 1.6, d.size);
      }
    }
  }

  function drawScreenBone(boneCol) {
    const sb = screenBone;
    const p = screenBonePos(sb);
    const fade = sb.state === 'fly' ? 1 : clamp(1 - (sb.life - 1.2) / 1.4, 0, 1);
    ctx.save();
    ctx.globalAlpha = fade;
    drawBone(ctx, p.x, p.y, p.rot, p.scale, boneCol);
    ctx.restore();
    if (sb.state !== 'fly') {
      // a crack in the glass where it hit
      const ca = clamp(1 - sb.life / 2.6, 0, 1);
      ctx.strokeStyle = `rgba(255,255,255,${0.85 * ca})`;
      ctx.lineWidth = 1.5;
      for (let k = 0; k < 9; k++) {
        const ang = (k / 9) * TAU + 0.3;
        const len = (40 + (k % 3) * 22) * L.s;
        ctx.beginPath();
        ctx.moveTo(sb.tx, sb.ty);
        ctx.lineTo(sb.tx + Math.cos(ang) * len * 0.55, sb.ty + Math.sin(ang) * len * 0.55);
        ctx.lineTo(sb.tx + Math.cos(ang + 0.15) * len, sb.ty + Math.sin(ang + 0.15) * len);
        ctx.stroke();
      }
    }
  }

  // --- start --------------------------------------------------------------------------------

  resize();
  pickNext();
  nextTask();
  window.addEventListener('resize', resize);
  const unsubscribe = subscribeDig(onDig);
  const unClip = onClip(onClipEvent);
  const unFocus = onGuessFocus(onFocusGuess);
  if (import.meta.env.DEV) {
    window.__scene = {
      w, a, startGust, spawnWeed,
      get task() {
        return task;
      },
      get board() {
        return board;
      },
      get L() {
        return L;
      },
      get screenBone() {
        return screenBone;
      },
      get lizard() {
        return lizard;
      },
      get camel() {
        return camel;
      },
      get genKind() {
        return genKind;
      },
    };
  }

  document.fonts?.ready.then(() => {
    bgHour = -1;
  });

  if (reduced) {
    // One still frame: kneeling at the pit.
    paintBackground();
    Object.assign(a, { x: L.pitX - L.pitRx - 22 * L.s, gy: L.ground, alpha: 1, inTent: false, face: 1, tool: 'brush', pose: { ...POSES.kneel } });
    w.brush.state = 'hand';
    drawFrame(0);
    const redraw = () => {
      paintBackground();
      drawFrame(0);
    };
    window.addEventListener('resize', redraw);
    document.fonts?.ready.then(redraw);
    return () => {
      unsubscribe();
      unClip();
      unFocus();
      window.removeEventListener('resize', resize);
      window.removeEventListener('resize', redraw);
    };
  }

  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);

  let raf = 0;
  let last = performance.now();
  const loop = (now) => {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    const time = now / 1000;
    paintBackground();
    update(dt, time);
    stepThings(dt);
    stepExtras(dt);
    drawFrame(time);
    raf = requestAnimationFrame(loop);
  };
  raf = requestAnimationFrame(loop);
  return () => {
    unsubscribe();
    unClip();
    unFocus();
    cancelAnimationFrame(raf);
    window.removeEventListener('resize', resize);
    canvas.removeEventListener('pointerdown', onDown);
    canvas.removeEventListener('pointermove', onMove);
    canvas.removeEventListener('pointerup', onUp);
    canvas.removeEventListener('pointercancel', onUp);
    canvas.style.cursor = '';
  };
}
