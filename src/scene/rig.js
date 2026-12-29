// The archaeologist: a small rig (hip, torso, head, two-part arms and legs) posed by joint
// angles, plus the props he holds and the speech bubble. Also the small loose objects
// (hats, bones, the clipboard) since he and you both handle them.

import { TAU, clamp, mix, CHAR, CLIP_WALL, computeLayout } from './util.js';

// --- the archaeologist ---------------------------------------------------------------

// Body proportions (pixels at scale 1). Feet stand on the ground line.
const TH = 21; // thigh
const SH = 21; // shin
const TO = 30; // torso
const UA = 15; // upper arm
const FA = 14; // forearm

// Joint angles in radians, measured from straight down; positive points the way he faces.
// f* = near limbs (drawn in front), b* = far limbs. Knees bend back (shin = thigh - knee);
// elbows bend forward (forearm = arm + elbow).
export const POSES = {
  stand: { lean: 0, fl: 0.04, fk: 0.06, bl: -0.04, bk: 0.06, fa: 0.1, fe: 0.18, ba: -0.08, be: 0.2, head: 0 },
  stretch: { lean: -0.12, fl: 0.04, fk: 0.02, bl: -0.04, bk: 0.02, fa: 2.9, fe: 0.25, ba: 2.7, be: 0.35, head: -0.25 },
  kneel: { lean: 0.72, fl: 1.42, fk: 1.42, bl: 0.02, bk: 1.6, fa: 0.55, fe: 0.35, ba: 0.35, be: 0.6, head: 0.35 },
  stoop: { lean: 0.7, fl: 0.5, fk: 0.8, bl: -0.2, bk: 0.5, fa: 0.5, fe: 0.4, ba: 0.4, be: 0.5, head: 0.3 }, // bent over, knees soft
  crouch: { lean: 0.95, fl: 0.9, fk: 1.5, bl: 0.6, bk: 1.6, fa: 0.25, fe: 0.1, ba: 0.15, be: 0.1, head: 0.35 },
  wipe: { lean: -0.04, fl: 0.04, fk: 0.06, bl: -0.04, bk: 0.06, fa: 2.55, fe: 1.55, ba: 0.05, be: 0.2, head: -0.1 },
  notes: { lean: 0.05, fl: 0.04, fk: 0.06, bl: -0.04, bk: 0.06, fa: 0.55, fe: 1.45, ba: 0.45, be: 1.55, head: 0.4 },
  drink: { lean: -0.08, fl: 0.04, fk: 0.06, bl: -0.04, bk: 0.06, fa: 2.0, fe: 1.75, ba: 0.05, be: 0.2, head: -0.45 },
  cheer: { lean: -0.1, fl: 0.12, fk: 0.1, bl: -0.12, bk: 0.1, fa: 2.95, fe: 0.12, ba: 2.8, be: 0.2, head: -0.35 },
  shrug: { lean: 0.02, fl: 0.06, fk: 0.06, bl: -0.06, bk: 0.06, fa: 0.55, fe: 1.35, ba: 0.45, be: 1.4, head: 0.25 },
  scratch: { lean: 0.04, fl: 0.04, fk: 0.06, bl: -0.04, bk: 0.06, fa: 2.6, fe: 1.95, ba: 0.05, be: 0.2, head: 0.2 },
  duck: { lean: 0.75, fl: 0.75, fk: 1.25, bl: 0.35, bk: 1.2, fa: 0.9, fe: 0.4, ba: 0.6, be: 0.5, head: 0.1 },
  sit: { lean: 0.12, fl: 1.5, fk: 2.05, bl: 1.4, bk: 2.0, fa: 1.0, fe: 0.08, ba: 0.4, be: 1.0, head: 0.15 },
  sip: { lean: 0.02, fl: 1.5, fk: 2.05, bl: 1.4, bk: 2.0, fa: 1.75, fe: 2.0, ba: 0.4, be: 1.0, head: -0.3 },
  eat: { lean: 0.05, fl: 1.5, fk: 2.05, bl: 1.4, bk: 2.0, fa: 1.75, fe: 2.0, ba: 0.4, be: 1.0, head: -0.05 },
  startle: { lean: -0.15, fl: 0.1, fk: 0.1, bl: -0.1, bk: 0.1, fa: 2.3, fe: 0.9, ba: 2.1, be: 1.0, head: -0.3 },
  wave: { lean: -0.03, fl: 0.04, fk: 0.06, bl: -0.04, bk: 0.06, fa: 2.7, fe: 0.6, ba: -0.08, be: 0.2, head: -0.1 },
  stagger: { lean: -0.25, fl: 0.3, fk: 0.1, bl: -0.35, bk: 0.2, fa: 1.2, fe: 0.6, ba: 1.0, be: 0.8, head: -0.4 },
  look: { lean: 0, fl: 0.04, fk: 0.06, bl: -0.04, bk: 0.06, fa: 0.1, fe: 0.18, ba: -0.08, be: 0.2, head: -0.15 },
  // deep squat for reaching the ground (the near arm is aimed by reachPose)
  pickup: { lean: 1.2, fl: 1.3, fk: 2.2, bl: 1.0, bk: 2.2, fa: 1.2, fe: 0.4, ba: 0.7, be: 0.5, head: 0.45 },
  photo: { lean: 0.02, fl: 0.04, fk: 0.06, bl: -0.04, bk: 0.06, fa: 1.6, fe: 1.5, ba: 1.5, be: 1.6, head: 0 },
  windup: { lean: -0.22, fl: 0.25, fk: 0.1, bl: -0.3, bk: 0.15, fa: -2.3, fe: 0.6, ba: 0.6, be: 0.4, head: -0.2 },
  throw: { lean: 0.28, fl: 0.3, fk: 0.15, bl: -0.25, bk: 0.2, fa: 2.2, fe: 0.1, ba: -0.4, be: 0.3, head: -0.1 },
  shovel: { lean: 0.35, fl: 0.35, fk: 0.4, bl: -0.2, bk: 0.3, fa: 0.9, fe: 0.3, ba: 0.6, be: 0.6, head: 0.3 },
  doze: { lean: 0.32, fl: 1.5, fk: 2.05, bl: 1.4, bk: 2.0, fa: 0.6, fe: 0.4, ba: 0.4, be: 0.5, head: 1.0 },
  read: { lean: 0.22, fl: 1.5, fk: 2.05, bl: 1.4, bk: 2.0, fa: 0.95, fe: 1.55, ba: 0.85, be: 1.65, head: 0.45 },
  carry: { lean: -0.16, fl: 0.1, fk: 0.12, bl: -0.1, bk: 0.12, fa: 0.55, fe: 0.55, ba: 0.45, be: 0.6, head: -0.15 },
  heave: { lean: -0.2, fl: 0.2, fk: 0.1, bl: -0.25, bk: 0.12, fa: 2.35, fe: 0.25, ba: 2.2, be: 0.3, head: -0.3 },
  dodge: { lean: 0.95, fl: 1.2, fk: 2.2, bl: 0.9, bk: 2.2, fa: 2.4, fe: 1.6, ba: 2.2, be: 1.7, head: 0.6 },
};
export const KEYS = Object.keys(POSES.stand);

export function walkPose(phase, carrying, run = false) {
  const sw = Math.sin(phase);
  if (run && !carrying) {
    // running: big strides, knees up, elbows bent and pumping, leaning into it
    return {
      lean: 0.26,
      fl: 0.75 * sw,
      bl: -0.75 * sw,
      fk: 0.3 + 1.35 * Math.max(0, Math.cos(phase)),
      bk: 0.3 + 1.35 * Math.max(0, -Math.cos(phase)),
      fa: -0.8 * sw,
      ba: 0.8 * sw,
      fe: 1.5,
      be: 1.5,
      head: -0.05,
    };
  }
  const p = {
    lean: 0.07,
    fl: 0.42 * sw,
    bl: -0.42 * sw,
    fk: 0.12 + 0.75 * Math.max(0, Math.cos(phase)),
    bk: 0.12 + 0.75 * Math.max(0, -Math.cos(phase)),
    fa: -0.35 * sw,
    ba: 0.35 * sw,
    fe: 0.3,
    be: 0.3,
    head: 0.02,
  };
  if (carrying) Object.assign(p, { fa: 0.55, fe: 1.05, ba: 0.5, be: 1.1, lean: 0.02 });
  return p;
}

const SKIN = '#e0b088';
const COL = {
  pants: '#a98d5c', pantsFar: '#8f774c', shirt: '#7d8c5c', shirtFar: '#66734a',
  boot: '#5a3f28', hat: '#cfae6e', band: '#6b4f2e', scarf: '#a8432a', hair: '#4a3626',
};

function limb(ctx, x, y, a1, l1, a2, l2, face, s) {
  const kx = x + Math.sin(a1) * l1 * s * face;
  const ky = y + Math.cos(a1) * l1 * s;
  const ex = kx + Math.sin(a2) * l2 * s * face;
  const ey = ky + Math.cos(a2) * l2 * s;
  return { kx, ky, ex, ey };
}

function stroke(ctx, pts, color, w) {
  ctx.strokeStyle = color;
  ctx.lineWidth = w;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
  ctx.stroke();
}

/** His size: the layout scale, a little bigger the nearer he walks to you. */
export function rigScale(L, gy) {
  return L.s * CHAR * (1 + ((gy - L.ground) / (L.H - L.ground)) * 0.25);
}

/** Hip and shoulder positions for a pose (same math as drawDigger). */
function hipShoulder(p, x, gy, s, face, hop = 0) {
  const down = (t, k) => [Math.cos(t) * TH, Math.cos(t) * TH + Math.cos(t - k) * SH];
  const lowest = Math.max(...down(p.fl, p.fk), ...down(p.bl, p.bk));
  const hy = gy - lowest * s - 2 * s - hop * s;
  return { hy, sx: x + Math.sin(p.lean) * TO * s * face, sy: hy - Math.cos(p.lean) * TO * s };
}

/** The top of his head for a pose (where a hat goes). */
export function headTop(p, a, gy, s) {
  const { sx, sy } = hipShoulder(p, a.x, gy, s, a.face);
  const t = p.lean + p.head * 0.6;
  return { x: sx + Math.sin(t) * 9 * s * a.face, y: sy - Math.cos(t) * 9 * s - 9 * s };
}

/** His mouth for a pose (where a mug or a snack goes). */
export function mouthOf(p, a, gy, s) {
  const { sx, sy } = hipShoulder(p, a.x, gy, s, a.face);
  const t = p.lean + p.head * 0.6;
  const nx = sx + Math.sin(t) * 9 * s * a.face;
  const ny = sy - Math.cos(t) * 9 * s;
  return { x: nx + 6 * s * a.face, y: ny + 3.5 * s };
}

/**
 * Aims an arm at a point (two-bone IK): the hand lands on (tx, ty) if it's in reach.
 * which: 'f' = near arm (fa/fe), 'b' = far arm (ba/be).
 */
export function reachPose(base, a, gy, s, tx, ty, which = 'f') {
  const p = { ...base };
  const { sx, sy } = hipShoulder(p, a.x, gy, s, a.face);
  let dx = ((tx - sx) * a.face) / s;
  let dy = (ty - (sy + 3 * s)) / s;
  let d = Math.hypot(dx, dy);
  const max = UA + FA - 0.5;
  if (d > max) {
    dx *= max / d;
    dy *= max / d;
    d = max;
  }
  d = Math.max(d, Math.abs(UA - FA) + 1);
  const toward = Math.atan2(dx, dy); // from straight down, forward positive
  const A = Math.acos(clamp((UA * UA + d * d - FA * FA) / (2 * UA * d), -1, 1));
  const a1 = toward - A; // upper arm swings back so the elbow bends forward
  const a2 = Math.atan2(dx - Math.sin(a1) * UA, dy - Math.cos(a1) * UA);
  p[which + 'a'] = a1;
  // elbow angle wrapped into (-π, π]: reaching above the shoulder (his mouth, his head)
  // otherwise flips the arm the long way round
  p[which + 'e'] = ((((a2 - a1 + Math.PI) % TAU) + TAU) % TAU) - Math.PI;
  return p;
}

/** Draws him with feet on (x, groundY). Returns the near hand position (for tools/dust). */
export function drawDigger(ctx, a, groundY, s, night, time) {
  const p = a.pose;
  const face = a.face;
  // Hip height: whichever foot or knee reaches lowest touches the ground.
  const down = (t, k) => [Math.cos(t) * TH, Math.cos(t) * TH + Math.cos(t - k) * SH];
  const lowest = Math.max(...down(p.fl, p.fk), ...down(p.bl, p.bk));
  const hx = a.x;
  const hy = groundY - lowest * s - 2 * s - (a.hop || 0) * s;
  const shade = (c) => mix(c, '#2d2a3a', night * 0.45);

  ctx.save();
  ctx.globalAlpha = a.alpha;
  // shadow
  ctx.fillStyle = 'rgba(50,30,15,0.28)';
  ctx.beginPath();
  ctx.ellipse(hx, groundY + 1 * s, 20 * s, 4 * s, 0, 0, TAU);
  ctx.fill();

  const sx = hx + Math.sin(p.lean) * TO * s * face;
  const sy = hy - Math.cos(p.lean) * TO * s;

  // far leg + far arm
  const bL = limb(ctx, hx, hy, p.bl, TH, p.bl - p.bk, SH, face, s);
  stroke(ctx, [hx, hy, bL.kx, bL.ky, bL.ex, bL.ey], shade(COL.pantsFar), 8.5 * s);
  stroke(ctx, [bL.ex, bL.ey, bL.ex + 5 * s * face, bL.ey], shade(COL.boot), 6 * s);
  const bA = limb(ctx, sx, sy + 3 * s, p.ba, UA, p.ba + p.be, FA, face, s);
  stroke(ctx, [sx, sy + 3 * s, bA.kx, bA.ky, bA.ex, bA.ey], shade(COL.shirtFar), 6.5 * s);
  ctx.fillStyle = shade(SKIN);
  ctx.beginPath();
  ctx.arc(bA.ex, bA.ey, 3.2 * s, 0, TAU);
  ctx.fill();

  // torso (with a small satchel strap)
  stroke(ctx, [hx, hy, sx, sy], shade(COL.shirt), 15 * s);
  stroke(ctx, [hx - 1 * s * face, hy - 1 * s, (hx + sx) / 2 + 2 * s * face, (hy + sy) / 2], shade('#7a5a36'), 2 * s);

  // head
  const nx = sx + Math.sin(p.lean + p.head * 0.6) * 9 * s * face;
  const ny = sy - Math.cos(p.lean + p.head * 0.6) * 9 * s;
  stroke(ctx, [sx - 3 * s * face, sy + 1 * s, sx + 4 * s * face, sy + 2 * s], shade(COL.scarf), 5 * s);
  ctx.fillStyle = shade(SKIN);
  ctx.beginPath();
  ctx.arc(nx, ny, 8 * s, 0, TAU);
  ctx.fill();
  // nose + eye
  ctx.beginPath();
  ctx.arc(nx + 7.5 * s * face, ny + 1.5 * s, 2.2 * s, 0, TAU);
  ctx.fill();
  const blink = (time % 4.2) < 0.12;
  ctx.fillStyle = '#2b2018';
  if (!blink) ctx.fillRect(nx + 3.4 * s * face - 1 * s, ny - 1 * s, 2 * s, 2.2 * s);
  // hat, tilted with the head (or just hair, if someone knocked it off)
  const hatless = (a.hat && !a.hardHat) || a.tool === 'hat';
  if (hatless) {
    ctx.fillStyle = shade(COL.hair);
    ctx.beginPath();
    ctx.arc(nx - 1 * s * face, ny - 1.5 * s, 8 * s, Math.PI * 1.05, Math.PI * 1.95);
    ctx.fill();
  } else if (a.hardHat) {
    drawHardHat(ctx, nx, ny - 4 * s, (p.lean + p.head * 0.6) * face, s, shade);
  } else {
    drawHat(ctx, nx, ny - 4 * s, (p.lean + p.head * 0.6) * face, s, shade);
  }

  // near leg
  const fL = limb(ctx, hx, hy, p.fl, TH, p.fl - p.fk, SH, face, s);
  stroke(ctx, [hx, hy, fL.kx, fL.ky, fL.ex, fL.ey], shade(COL.pants), 9 * s);
  stroke(ctx, [fL.ex, fL.ey, fL.ex + 6 * s * face, fL.ey], shade(COL.boot), 6.5 * s);

  // carried bone (between the hands)
  const fA = limb(ctx, sx, sy + 3 * s, p.fa, UA, p.fa + p.fe, FA, face, s);
  if (a.carrying === 'crate') {
    // the engine draws the crate itself, in front of him
  } else if (a.carrying) {
    const bx = (fA.ex + bA.ex) / 2 + 4 * s * face;
    const by = (fA.ey + bA.ey) / 2 - 2 * s;
    stroke(ctx, [bx - 14 * s, by, bx + 14 * s, by], shade('#f0e6d0'), 5 * s);
    ctx.fillStyle = shade('#f0e6d0');
    for (const ex of [-15, 15]) {
      ctx.beginPath();
      ctx.arc(bx + ex * s, by - 2.5 * s, 3.4 * s, 0, TAU);
      ctx.arc(bx + ex * s, by + 2.5 * s, 3.4 * s, 0, TAU);
      ctx.fill();
    }
  }
  // near arm
  stroke(ctx, [sx, sy + 3 * s, fA.kx, fA.ky, fA.ex, fA.ey], shade(COL.shirt), 7 * s);
  ctx.fillStyle = shade(SKIN);
  ctx.beginPath();
  ctx.arc(fA.ex, fA.ey, 3.4 * s, 0, TAU);
  ctx.fill();

  // held items
  if (a.tool === 'brush') {
    const ang = p.fa + p.fe;
    const tx = fA.ex + Math.sin(ang) * 11 * s * face;
    const ty = fA.ey + Math.cos(ang) * 11 * s;
    stroke(ctx, [fA.ex, fA.ey, tx, ty], '#8a5a2b', 2.6 * s);
    stroke(ctx, [tx, ty, tx + Math.sin(ang) * 5 * s * face, ty + Math.cos(ang) * 5 * s], '#d9c38f', 5 * s);
  } else if (a.tool === 'notebook') {
    ctx.fillStyle = shade('#a8432a');
    ctx.fillRect(Math.min(fA.ex, bA.ex) - 2 * s, Math.min(fA.ey, bA.ey) - 6 * s, Math.abs(fA.ex - bA.ex) + 10 * s, 9 * s);
    ctx.fillStyle = '#fbf8f1';
    ctx.fillRect(Math.min(fA.ex, bA.ex), Math.min(fA.ey, bA.ey) - 5 * s, Math.abs(fA.ex - bA.ex) + 6 * s, 3 * s);
  } else if (a.tool === 'clipboard') {
    const bx = (fA.ex + bA.ex) / 2 + 5 * s * face;
    const by = Math.min(fA.ey, bA.ey) - 4 * s;
    drawBoard(ctx, bx, by, 0.35 * face, s * 0.62, 1, shade);
  } else if (a.tool === 'stick') {
    // aimed so the marshmallow hangs just over the flames, not in them
    let ang = p.fa + p.fe + 0.12;
    let tx = fA.ex + Math.sin(ang) * 34 * s * face;
    let ty = fA.ey + Math.cos(ang) * 34 * s;
    if (a.stickTo) {
      tx = a.stickTo.x;
      ty = a.stickTo.y;
      ang = Math.atan2((tx - fA.ex) * face, ty - fA.ey);
    }
    stroke(ctx, [fA.ex, fA.ey, tx, ty], '#7a5631', 1.8 * s);
    ctx.fillStyle = mix('#fff8ec', '#6b3d18', clamp(a.toast || 0, 0, 1));
    ctx.beginPath();
    ctx.ellipse(tx, ty, 3.6 * s, 3 * s, ang, 0, TAU);
    ctx.fill();
  } else if (a.tool === 'snack') {
    ctx.fillStyle = mix('#fff8ec', '#6b3d18', 0.8);
    ctx.beginPath();
    ctx.ellipse(fA.ex + 2 * s * face, fA.ey - 2 * s, 3.6 * s, 3 * s, 0, 0, TAU);
    ctx.fill();
  } else if (a.tool === 'hat') {
    drawHat(ctx, fA.ex + 2 * s * face, fA.ey + 2 * s, -0.12 * face, s, shade); // carried upright
  } else if (a.tool === 'bone') {
    drawBone(ctx, fA.ex, fA.ey, (p.fa + p.fe) * face, s / CHAR, shade('#f0e6d0'));
  } else if (a.tool === 'camera') {
    ctx.fillStyle = shade('#2f2b28');
    ctx.beginPath();
    ctx.roundRect(fA.ex - 4 * s, fA.ey - 5 * s, 9 * s, 7 * s, 1.5 * s);
    ctx.fill();
    ctx.fillStyle = shade('#8fa3b0');
    ctx.beginPath();
    ctx.arc(fA.ex + 3 * s * face, fA.ey - 1.5 * s, 2 * s, 0, TAU);
    ctx.fill();
  } else if (a.tool === 'tape') {
    ctx.fillStyle = shade('#e1b12c');
    ctx.fillRect(fA.ex - 3 * s, fA.ey - 3 * s, 6 * s, 6 * s);
    if (a.tapeTo) stroke(ctx, [fA.ex, fA.ey, a.tapeTo.x, a.tapeTo.y], shade('#f2d36b'), 1.4 * s);
  } else if (a.tool === 'hammer') {
    const ang = a.hammerAng ?? p.fa + p.fe;
    const tx = fA.ex + Math.sin(ang) * 10 * s * face;
    const ty = fA.ey + Math.cos(ang) * 10 * s;
    stroke(ctx, [fA.ex, fA.ey, tx, ty], shade('#7a5631'), 2.2 * s);
    const px = Math.cos(ang) * 4 * s * face;
    const py = -Math.sin(ang) * 4 * s;
    stroke(ctx, [tx - px, ty - py, tx + px, ty + py], shade('#5b5650'), 4 * s);
  } else if (a.tool === 'shovel') {
    // along the line from the far hand through the near hand, blade at the far end
    let vx = fA.ex - bA.ex;
    let vy = fA.ey - bA.ey;
    const vl = Math.hypot(vx, vy) || 1;
    vx /= vl;
    vy /= vl;
    if (vy < 0.2) {
      vx = 0.45 * face;
      vy = 0.9;
    }
    const ex = fA.ex + vx * 30 * s;
    const ey = fA.ey + vy * 30 * s;
    stroke(ctx, [bA.ex - vx * 6 * s, bA.ey - vy * 6 * s, ex, ey], shade('#7a5631'), 2.4 * s);
    ctx.fillStyle = shade('#8d8a86');
    ctx.beginPath();
    ctx.moveTo(ex - vy * 5 * s, ey + vx * 5 * s);
    ctx.lineTo(ex + vy * 5 * s, ey - vx * 5 * s);
    ctx.lineTo(ex + vx * 11 * s, ey + vy * 11 * s);
    ctx.closePath();
    ctx.fill();
  } else if (a.tool === 'mug') {
    ctx.fillStyle = shade('#3f6e8c');
    ctx.fillRect(fA.ex - 1 * s, fA.ey - 5 * s, 6 * s * face, 7 * s);
  } else if (a.tool === 'burlap') {
    ctx.fillStyle = shade('#efe9dc');
    ctx.fillRect(fA.ex - 2 * s, fA.ey - 2 * s, 9 * s * face, 4 * s);
  } else if (a.tool === 'canteen') {
    ctx.fillStyle = shade('#6f7a52');
    ctx.beginPath();
    ctx.ellipse(fA.ex + 3 * s * face, fA.ey - 1 * s, 4.5 * s, 6 * s, 0.6 * face, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
  return { x: fA.ex, y: fA.ey, hx: nx, hy: ny };
}

export function drawHardHat(ctx, x, y, rot, s, shade) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.fillStyle = shade('#e8892c');
  ctx.beginPath();
  ctx.ellipse(0, 0, 12.5 * s, 2.6 * s, 0, 0, TAU);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(0, -1 * s, 9 * s, 9 * s, 0, Math.PI, TAU);
  ctx.fill();
  ctx.fillStyle = shade('#f4a94e');
  ctx.fillRect(-1.5 * s, -10 * s, 3 * s, 9 * s);
  ctx.restore();
}

export function drawHat(ctx, x, y, rot, s, shade) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.fillStyle = shade(COL.hat);
  ctx.beginPath();
  ctx.ellipse(0, 0, 14 * s, 3.2 * s, 0, 0, TAU);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(-8 * s, 0);
  ctx.quadraticCurveTo(-7 * s, -11 * s, 0, -11 * s);
  ctx.quadraticCurveTo(7 * s, -11 * s, 8 * s, 0);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = shade(COL.band);
  ctx.fillRect(-8 * s, -3.5 * s, 16 * s, 2.6 * s);
  ctx.restore();
}

/** The clipboard, small, out in the scene. squash < 1 lays it flat on the ground. */
export function drawBoard(ctx, x, y, rot, s, squash, shade) {
  const w = 24 * s;
  const h = 32 * s;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1, squash);
  ctx.rotate(rot);
  ctx.fillStyle = shade('#a87b4b');
  ctx.beginPath();
  ctx.roundRect(-w / 2, -h / 2, w, h, 3 * s);
  ctx.fill();
  ctx.fillStyle = shade('#fbf8f1');
  ctx.fillRect(-w / 2 + 3 * s, -h / 2 + 5 * s, w - 6 * s, h - 8 * s);
  ctx.fillStyle = shade('#cfc6b4');
  for (let i = 0; i < 4; i++) ctx.fillRect(-w / 2 + 6 * s, -h / 2 + 11 * s + i * 5 * s, w - 12 * s, 1.2 * s);
  // the clip (in proportion to the real one on the page): plate riveted to the board, a spring
  // roll, and the lever with its hanging hole
  const t = -h / 2;
  ctx.fillStyle = shade('#a9a7a1');
  ctx.beginPath();
  ctx.roundRect(-6 * s, t - 1 * s, 12 * s, 3.5 * s, 1 * s);
  ctx.fill();
  ctx.fillStyle = shade('#d8d6d1');
  ctx.beginPath();
  ctx.moveTo(-3.6 * s, t);
  ctx.lineTo(-2.8 * s, t - 5.5 * s);
  ctx.lineTo(2.8 * s, t - 5.5 * s);
  ctx.lineTo(3.6 * s, t);
  ctx.closePath();
  ctx.roundRect(-1.7 * s, t - 4.6 * s, 3.4 * s, 2.2 * s, 1 * s); // the hole
  ctx.fill('evenodd');
  ctx.fillStyle = shade('#eeede9');
  ctx.beginPath();
  ctx.roundRect(-4.2 * s, t - 1 * s, 8.4 * s, 1.8 * s, 0.9 * s);
  ctx.fill();
  ctx.fillStyle = shade('#7f7d79');
  for (const rx of [-5, 5]) {
    ctx.beginPath();
    ctx.arc(rx * s, t + 0.8 * s, 0.6 * s, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}
export const BOARD_HOLE = 19.5; // the clip's hole, above the board's middle, in board units
export const BOARD_S = 1.4; // the scene clipboard's size, times the layout scale

/** Where a flung clipboard lands (screen coordinates), for the page to aim its throw at. */
export function boardLanding(dir) {
  const L = computeLayout(window.innerWidth, window.innerHeight);
  const x = dir < 0 ? L.leftEnd * 0.5 : L.rightStart + 30 * L.s;
  const y = L.ground + 46 * L.s;
  return { x, y, startY: y - 70 * L.s };
}

export function drawBone(ctx, x, y, rot, s, col) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.strokeStyle = col;
  ctx.lineCap = 'round';
  ctx.lineWidth = 5 * s;
  ctx.beginPath();
  ctx.moveTo(-12 * s, 0);
  ctx.lineTo(12 * s, 0);
  ctx.stroke();
  ctx.fillStyle = col;
  for (const ex of [-13, 13]) {
    ctx.beginPath();
    ctx.arc(ex * s, -2.6 * s, 3.6 * s, 0, TAU);
    ctx.arc(ex * s, 2.6 * s, 3.6 * s, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

/** A speech bubble over his head, kept off the clipboard. */
export function drawBubble(ctx, L, x, y, text, alpha) {
  const { s } = L;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.font = `700 ${Math.round(21 * s)}px Caveat, cursive`;
  const w = ctx.measureText(text).width + 24 * s;
  const h = 32 * s;
  let bx = x - w / 2;
  if (x > L.cx) bx = clamp(bx, L.cx + CLIP_WALL + 8, L.W - w - 8);
  else bx = clamp(bx, 8, L.cx - CLIP_WALL - 8 - w);
  const by = y - h - 12 * s;
  const tx = clamp(x, bx + 14 * s, bx + w - 14 * s);
  ctx.fillStyle = '#fffdf6';
  ctx.strokeStyle = '#4d3f26';
  ctx.lineWidth = 1.6 * s;
  ctx.beginPath();
  ctx.roundRect(bx, by, w, h, 11 * s);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(tx - 7 * s, by + h - 2 * s);
  ctx.lineTo(tx, by + h + 10 * s);
  ctx.lineTo(tx + 7 * s, by + h - 2 * s);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(tx - 7 * s, by + h);
  ctx.lineTo(tx, by + h + 10 * s);
  ctx.lineTo(tx + 7 * s, by + h);
  ctx.stroke();
  ctx.fillStyle = '#3a2e1c';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, bx + w / 2, by + h / 2 + 1 * s);
  ctx.restore();
}

