// Mochi Drift Chain — pure race logic. No DOM, no canvas.
// Everything here is deterministic given a seed, so logic-test.mjs can
// assert the drift-line item system, chain counting, item effects and
// lap/position rules directly against this module.

import { TRACKS, RACERS, ITEMS, TIERS, LAPS } from './data.js';

export const SEG_LEN = 200;          // world units per road segment
export const ROAD_HALF = 1;          // lateral units: |x| <= 1 is on-road
export const MAX_SPEED = 11500;      // world units / second
export const CHAIN_WINDOW = 2.4;     // seconds of straight driving before a chain dies
export const DRIFT_MIN_SPEED = 0.35; // fraction of MAX_SPEED needed to start a drift

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;
const easeInOut = (a, b, t) => a + (b - a) * (-Math.cos(t * Math.PI) / 2 + 0.5);

// ---------- track construction ----------

export function buildTrack(trackId, reverse = false) {
  const def = TRACKS.find((t) => t.id === trackId);
  if (!def) throw new Error(`unknown track ${trackId}`);
  const segments = [];
  let y = 0;
  const push = (curve, y1, y2) => {
    segments.push({
      index: segments.length,
      curve,
      y1, y2,
      z1: segments.length * SEG_LEN,
      z2: (segments.length + 1) * SEG_LEN,
      sprites: [],
      boxes: [],
    });
  };
  for (const [enter, hold, leave, curve, hill] of def.sections) {
    const total = enter + hold + leave;
    const startY = y;
    const endY = y + hill;
    for (let n = 0; n < enter; n++) {
      const t = n / total, t2 = (n + 1) / total;
      push(curve * (n / enter), easeInOut(startY, endY, t), easeInOut(startY, endY, t2));
    }
    for (let n = 0; n < hold; n++) {
      const t = (enter + n) / total, t2 = (enter + n + 1) / total;
      push(curve, easeInOut(startY, endY, t), easeInOut(startY, endY, t2));
    }
    for (let n = 0; n < leave; n++) {
      const t = (enter + hold + n) / total, t2 = (enter + hold + n + 1) / total;
      push(curve * (1 - n / leave), easeInOut(startY, endY, t), easeInOut(startY, endY, t2));
    }
    y = endY;
  }
  // Close the loop vertically: ease the last stretch back to y=0.
  const tail = Math.min(60, segments.length >> 2);
  for (let i = 0; i < tail; i++) {
    const seg = segments[segments.length - tail + i];
    const f = 1 - (i + 1) / tail;
    seg.y1 *= f; seg.y2 *= (1 - (i + 2) / tail > 0 ? 1 - (i + 2) / tail : 0);
  }
  segments[segments.length - 1].y2 = 0;

  let segs = segments;
  if (reverse) {
    // Drive the same loop backwards: reverse order, flip curve sign,
    // swap segment endpoints so heights still join up.
    segs = segments.slice().reverse().map((s, i) => ({
      index: i,
      curve: -s.curve,
      y1: s.y2, y2: s.y1,
      z1: i * SEG_LEN, z2: (i + 1) * SEG_LEN,
      sprites: [], boxes: [],
    }));
  }

  // Decor + item boxes, placed by fraction so both directions get them.
  // Sprites sit just off the apron (off ~1.5 road half-widths) and cycle
  // through the decor list on both sides, so palms / lanterns / stalls
  // actually read from the chase camera instead of shrinking off-screen.
  const rng = mulberry32(reverse ? 977 : 331);
  let decorN = 0;
  segs.forEach((seg, i) => {
    if (i % 3 === 1) seg.sprites.push({ type: def.decor[decorN++ % def.decor.length], side: -1, off: 1.5 + rng() * 0.65 });
    if (i % 3 === 2) seg.sprites.push({ type: def.decor[decorN++ % def.decor.length], side: 1, off: 1.5 + rng() * 0.65 });
  });
  // A row just past the start line (visible from the grid, narrow so all
  // three cubes show between the grid columns) and one just before it
  // (the run to the arch, wide), plus four spread around the lap.
  const boxRows = [
    [0.008, [-0.35, 0, 0.35]], [0.24, [-0.62, 0, 0.62]],
    [0.46, [-0.35, 0, 0.35]], [0.68, [-0.62, 0, 0.62]],
    [0.88, [-0.35, 0, 0.35]], [0.992, [-0.62, 0, 0.62]],
  ];
  for (const [frac, offsets] of boxRows) {
    const seg = segs[Math.floor(frac * segs.length)];
    for (const x of offsets) seg.boxes.push({ x, taken: 0 });
  }
  return { def, reverse, segments: segs, length: segs.length * SEG_LEN };
}

export function segmentAt(track, z) {
  const n = track.segments.length;
  const idx = ((Math.floor(z / SEG_LEN) % n) + n) % n;
  return track.segments[idx];
}

// ---------- race state ----------

export function createRace(trackId, reverse = false, seed = 20261223) {
  const track = buildTrack(trackId, reverse);
  const rng = mulberry32(seed);
  const racers = RACERS.map((r, i) => {
    // Starting grid: two-wide rows behind the line, player in 5th slot.
    const slot = r.player ? 4 : (i < 4 ? i : i + 0); // slots 0..7, player takes 4
    const row = Math.floor(slot / 2);
    const col = slot % 2;
    return {
      id: i, name: r.name, player: !!r.player,
      body: r.body, helmet: r.helmet,
      dist: -(row * 1150 + 500),         // total distance; negative = behind line
      x: col === 0 ? -0.52 : 0.52,
      speed: 0,
      lap: 1, finished: false, finishTime: null,
      spin: 0, shield: 0, boost: 0, boostMult: 1,
      skill: 0.90 + rng() * 0.09,        // AI pace factor
      wanderPhase: rng() * Math.PI * 2,
      shieldCooldown: 6 + rng() * 14,    // AI occasionally raises a shield
      item: null,
    };
  });
  // Fix slot collision: non-player slots fill 0,1,2,3,5,6,7 in order.
  const freeSlots = [0, 1, 2, 3, 5, 6, 7];
  let f = 0;
  for (const r of racers) {
    if (r.player) continue;
    const slot = freeSlots[f++];
    r.dist = -(Math.floor(slot / 2) * 1150 + 500);
    r.x = (slot % 2 === 0 ? -0.52 : 0.52) + (rng() - 0.5) * 0.18;
  }
  return {
    track, racers, rng,
    phase: 'countdown',       // countdown -> racing -> finished
    countdown: 3.999,
    time: 0,
    bananas: [],              // {dist, x, ttl, owner}
    player: {
      drifting: false, driftDir: 0, driftCharge: 0, driftLine: 'inside',
      chain: 0, chainTimer: 0, burst: 0, burstMult: 1,
      steerVisual: 0, offroad: false, note: '', noteTimer: 0,
    },
    events: [],               // transient strings for HUD flashes / tests
  };
}

export const playerOf = (state) => state.racers.find((r) => r.player);
export const zOf = (state, racer) => ((racer.dist % state.track.length) + state.track.length) % state.track.length;

export function standings(state) {
  return state.racers.slice().sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.dist - a.dist;
  });
}
export const positionOf = (state, racer) => standings(state).indexOf(racer) + 1;

// ---------- the drift-line item system ----------

// Which line is the kart on right now? Inside = same side as the apex
// (the way the road bends) and meaningfully off-centre; outside = the
// opposite shoulder. The middle band keeps the previous call so the
// preview chip doesn't flicker. On a straight, the drift direction
// itself defines the apex side.
export function classifyLine(x, curve, driftDir, previous = 'inside') {
  const apexSide = Math.abs(curve) > 0.15 ? Math.sign(curve) : (driftDir || 1);
  const rel = x * apexSide;
  if (rel > 0.22) return 'inside';
  if (rel < -0.22) return 'outside';
  return previous;
}

export function tierForCharge(charge) {
  let tier = 1;
  for (const t of TIERS) if (charge >= t.chargeAt) tier = t.id;
  return tier;
}

// The item a drift would lock if released right now. A linked chain of
// 2+ drifts overrides the line and previews BANANA.
export function previewItem(state) {
  const p = state.player;
  if (!p.drifting) return null;
  const tier = tierForCharge(p.driftCharge);
  if (p.chain >= 2) return { type: 'banana', tier, via: 'chain' };
  return { type: p.driftLine === 'inside' ? 'boost' : 'shield', tier, via: p.driftLine };
}

function startDrift(state) {
  const p = state.player;
  const me = playerOf(state);
  p.drifting = true;
  p.driftCharge = 0;
  // Linking: a new drift inside the chain window extends the chain;
  // a fresh drift after the window starts a new chain at 1.
  p.chain = p.chainTimer > 0 ? p.chain + 1 : 1;
  p.chainTimer = 0;
  const seg = segmentAt(state.track, zOf(state, me));
  p.driftLine = classifyLine(me.x, seg.curve, p.driftDir, 'inside');
  state.events.push(`drift-start chain=${p.chain}`);
}

export function releaseDrift(state) {
  const p = state.player;
  if (!p.drifting) return null;
  const locked = previewItem(state);
  const me = playerOf(state);
  p.drifting = false;
  // Burst scaled by tier and chain length — the release payoff.
  p.burstMult = 1 + 0.10 * locked.tier + 0.07 * Math.max(0, p.chain - 1);
  p.burst = 0.55 + 0.30 * locked.tier + 0.15 * Math.max(0, p.chain - 1);
  p.chainTimer = CHAIN_WINDOW;
  if (!me.item) {
    me.item = locked;
    state.events.push(`lock ${locked.type} t${locked.tier} via ${locked.via}`);
  } else {
    p.note = 'ITEM SLOT FULL — burst only';
    p.noteTimer = 1.6;
    state.events.push(`lock-discarded ${locked.type} (slot full)`);
  }
  return locked;
}

// ---------- items ----------

export function useItem(state, racer) {
  const item = racer.item;
  if (!item) return null;
  racer.item = null;
  const spec = ITEMS[item.type].tiers[item.tier - 1];
  if (item.type === 'boost') {
    racer.boost = spec.seconds;
    racer.boostMult = spec.mult;
  } else if (item.type === 'shield') {
    racer.shield = spec.seconds;
  } else if (item.type === 'banana') {
    state.bananas.push({ dist: racer.dist - 700, x: racer.x, ttl: spec.seconds, owner: racer.id, armed: 0.6 });
  }
  state.events.push(`${racer.name} used ${item.type} t${item.tier}`);
  return item;
}

// A banana (or any spin hazard) connects. Shield eats exactly one hit.
export function applySpin(state, racer, source) {
  if (racer.shield > 0) {
    racer.shield = 0;
    state.events.push(`${racer.name} shield blocked ${source}`);
    return 'blocked';
  }
  if (racer.spin > 0) return 'already-spinning';
  racer.spin = 1.5;
  racer.speed *= 0.25;
  state.events.push(`${racer.name} spun by ${source}`);
  return 'spun';
}

function grantBoxItem(state, racer) {
  // Item boxes: trailing racers draw stronger tiers.
  const pos = positionOf(state, racer);
  const roll = state.rng();
  const type = roll < 0.4 ? 'boost' : roll < 0.7 ? 'shield' : 'banana';
  const tier = pos >= 6 ? 3 : pos >= 3 ? 2 : 1;
  racer.item = { type, tier, via: 'box' };
  state.events.push(`${racer.name} box -> ${type} t${tier}`);
}

// ---------- simulation step ----------
// input: {steer:-1..1, throttle:bool, brake:bool, drift:bool, useItem:bool}

export function step(state, input, dt) {
  const me = playerOf(state);
  const p = state.player;
  state.events.length = 0;

  if (state.phase === 'countdown') {
    state.countdown -= dt;
    if (state.countdown <= 0) { state.phase = 'racing'; state.events.push('GO'); }
    return state;
  }
  if (state.phase === 'finished') return state;
  state.time += dt;
  if (p.noteTimer > 0) p.noteTimer -= dt;

  // --- player driving ---
  const seg = segmentAt(state.track, zOf(state, me));
  const speedRatio = me.speed / MAX_SPEED;
  p.offroad = Math.abs(me.x) > ROAD_HALF;

  const wantDrift = input.drift && Math.abs(input.steer) > 0.1 && speedRatio > DRIFT_MIN_SPEED && me.spin <= 0;
  if (wantDrift && !p.drifting) { p.driftDir = Math.sign(input.steer); startDrift(state); }
  if (p.drifting) {
    if (!input.drift || me.spin > 0) {
      releaseDrift(state);
    } else {
      if (Math.abs(input.steer) > 0.1) p.driftDir = Math.sign(input.steer);
      p.driftCharge += dt;
      p.driftLine = classifyLine(me.x, seg.curve, p.driftDir, p.driftLine);
    }
  }
  // Chain decay: straighten for too long and the chain dies.
  if (!p.drifting && p.chainTimer > 0) {
    p.chainTimer -= dt;
    if (p.chainTimer <= 0) { p.chain = 0; state.events.push('chain expired'); }
  }

  // Steering: drift turns harder and slides the kart outward.
  const steerPower = p.drifting ? 2.9 : 2.1;
  me.x += input.steer * steerPower * dt * clamp(speedRatio * 1.6, 0.25, 1);
  // Centrifugal push from the bend.
  me.x -= seg.curve * speedRatio * dt * 0.42;
  if (p.drifting) me.x += p.driftDir * dt * 0.35; // drift slide
  me.x = clamp(me.x, -2.3, 2.3);
  p.steerVisual = lerp(p.steerVisual, input.steer, Math.min(1, dt * 8));

  // Speed: throttle/brake, offroad drag, burst + boost multipliers.
  let cap = MAX_SPEED;
  if (p.burst > 0) { cap *= p.burstMult; p.burst -= dt; }
  if (me.boost > 0) { cap = Math.max(cap, MAX_SPEED * me.boostMult); me.boost -= dt; }
  if (p.offroad && !p.drifting) cap = Math.min(cap, MAX_SPEED * 0.42);
  if (p.drifting && p.burst <= 0 && me.boost <= 0) cap = Math.min(cap, MAX_SPEED * 0.965);
  if (me.spin > 0) { me.spin -= dt; cap = MAX_SPEED * 0.18; }
  if (input.throttle && me.spin <= 0) me.speed += 5200 * dt * (me.speed < cap ? 1 : 0.25);
  else me.speed -= 2600 * dt;
  if (input.brake) me.speed -= 9000 * dt;
  if (me.speed > cap) me.speed = Math.max(cap, me.speed - 7000 * dt);
  me.speed = clamp(me.speed, 0, MAX_SPEED * 1.65);
  if (me.shield > 0) me.shield -= dt;

  if (input.useItem) useItem(state, me);

  // --- AI rivals ---
  for (const r of state.racers) {
    if (r.player || r.finished) continue;
    const gap = me.dist - r.dist; // >0 player ahead
    const rubber = clamp(1 + gap / 90000, 0.94, 1.07);
    let target = MAX_SPEED * 0.93 * r.skill * rubber;
    if (r.boost > 0) { target *= r.boostMult; r.boost -= dt; }
    if (r.spin > 0) { r.spin -= dt; target = MAX_SPEED * 0.16; }
    r.speed += clamp(target - r.speed, -8000 * dt, 4200 * dt);
    // Wander, but steer around armed bananas just ahead.
    let tx = Math.sin(state.time * 0.35 + r.wanderPhase) * 0.62;
    for (const b of state.bananas) {
      const dz = b.dist - r.dist;
      if (dz > 0 && dz < 2600 && Math.abs(b.x - r.x) < 0.5) tx = b.x > 0 ? b.x - 0.9 : b.x + 0.9;
    }
    r.x += clamp(tx - r.x, -dt * 1.4, dt * 1.4);
    if (r.shield > 0) r.shield -= dt;
    r.shieldCooldown -= dt;
    if (r.shieldCooldown <= 0) { r.shield = 6; r.shieldCooldown = 16 + state.rng() * 18; }
  }

  // --- advance everyone, laps, finish ---
  for (const r of state.racers) {
    if (r.finished) continue;
    const before = r.dist;
    r.dist += r.speed * dt;
    const lapBefore = Math.floor(Math.max(0, before) / state.track.length);
    const lapAfter = Math.floor(Math.max(0, r.dist) / state.track.length);
    if (lapAfter > lapBefore) {
      r.lap = lapAfter + 1;
      if (r.player) state.events.push(`lap ${r.lap}`);
    }
    if (r.dist >= LAPS * state.track.length) {
      r.finished = true;
      r.finishTime = state.time;
      r.lap = LAPS;
      state.events.push(`${r.name} finished`);
      if (r.player) state.phase = 'finished';
    }
  }

  // --- item boxes (player + rivals share the same pickups) ---
  for (const r of state.racers) {
    if (r.finished || r.item) continue;
    const s = segmentAt(state.track, zOf(state, r));
    for (const box of s.boxes) {
      if (box.taken <= 0 && Math.abs(box.x - r.x) < 0.34) {
        box.taken = 6;
        grantBoxItem(state, r);
        break;
      }
    }
  }
  for (const s of state.track.segments) for (const b of s.boxes) if (b.taken > 0) b.taken -= dt;

  // --- bananas ---
  for (const b of state.bananas) { b.ttl -= dt; if (b.armed > 0) b.armed -= dt; }
  state.bananas = state.bananas.filter((b) => b.ttl > 0);
  for (const r of state.racers) {
    if (r.finished || r.spin > 0) continue;
    for (const b of state.bananas) {
      if (b.armed > 0 && b.owner === r.id) continue; // grace for the dropper
      if (Math.abs(b.dist - r.dist) < 420 && Math.abs(b.x - r.x) < 0.34) {
        applySpin(state, r, 'banana');
        b.ttl = 0;
        break;
      }
    }
  }
  state.bananas = state.bananas.filter((b) => b.ttl > 0);

  // --- kart-to-kart bump (player only, keeps rivals honest) ---
  for (const r of state.racers) {
    if (r.player || r.finished) continue;
    if (Math.abs(r.dist - me.dist) < 520 && Math.abs(r.x - me.x) < 0.42) {
      me.speed = Math.min(me.speed, r.speed * 0.92 + 400);
      me.x += (me.x < r.x ? -1 : 1) * dt * 1.6;
    }
  }

  return state;
}

export function formatTime(t) {
  if (t == null) return '--:--.-';
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
}
