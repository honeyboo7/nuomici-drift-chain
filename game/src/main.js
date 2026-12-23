// Mochi Drift Chain — input, screens, game loop, deterministic demo states.
// Demo states (?shot=1..4) stage a race through the game's own systems:
// scripted driving inputs run the real step(), so chain counts, preview
// items, bursts and positions are produced by the engine, not painted on.

import { createRace, step, playerOf, MAX_SPEED } from './engine.js';
import { LAYOUTS } from './data.js';
import { renderScene, drawHUD, drawTitle, drawResults, W, H } from './render.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const params = new URLSearchParams(location.search);

const view = { animTime: 0, selectedLayout: 0, goFlash: 0, banner: '', bannerTimer: 0 };
let screen = 'title'; // title | race | results
let state = null;
let frozen = false;

function newRace(layoutIdx) {
  const layout = LAYOUTS[layoutIdx];
  state = createRace(layout.trackId, layout.reverse);
  screen = 'race';
  view.banner = ''; view.goFlash = 0;
}

// Attract mode behind the title: the real engine auto-driving Sunset Coast.
function attractState() {
  const s = createRace('sunset-coast', false, 777);
  s.phase = 'racing';
  const me = playerOf(s);
  me.dist = s.track.length * 0.55;
  me.speed = MAX_SPEED * 0.72;
  for (const r of s.racers) if (!r.player) { r.dist = me.dist + (r.id - 3) * 4200 + 2100; r.speed = MAX_SPEED * 0.7; }
  return s;
}
state = attractState();

// ---------- input ----------
const keys = new Set();
let useItemQueued = false;
addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
  if (e.repeat) return;
  keys.add(e.key.toLowerCase());
  if (e.key.toLowerCase() === 'e') useItemQueued = true;
  if (screen === 'title') {
    if (e.key === 'ArrowUp' || e.key.toLowerCase() === 'w') view.selectedLayout = (view.selectedLayout + LAYOUTS.length - 1) % LAYOUTS.length;
    if (e.key === 'ArrowDown' || e.key.toLowerCase() === 's') view.selectedLayout = (view.selectedLayout + 1) % LAYOUTS.length;
    if (e.key === 'Enter') newRace(view.selectedLayout);
  } else if (screen === 'results' && e.key === 'Enter') {
    screen = 'title';
    state = attractState();
  }
});
addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
canvas.addEventListener('pointerdown', (e) => {
  const rect = canvas.getBoundingClientRect();
  const x = (e.clientX - rect.left) / rect.width * W;
  const y = (e.clientY - rect.top) / rect.height * H;
  if (screen === 'race' && ((x > W - 540 && y > H - 360) || (x < 240 && y > H - 270))) useItemQueued = true; // card fan / item slot
  if (screen === 'title') {
    for (let i = 0; i < LAYOUTS.length; i++) {
      const rowY = 356 + i * 56;
      if (x > W / 2 - 300 && x < W / 2 + 300 && y > rowY && y < rowY + 48) {
        if (view.selectedLayout === i) newRace(i);
        else view.selectedLayout = i;
      }
    }
  }
  if (screen === 'results') { screen = 'title'; state = attractState(); }
});

function readInput() {
  const steer = (keys.has('arrowright') || keys.has('d') ? 1 : 0) - (keys.has('arrowleft') || keys.has('a') ? 1 : 0);
  const input = {
    steer,
    throttle: keys.has('arrowup') || keys.has('w'),
    brake: keys.has('arrowdown') || keys.has('s'),
    drift: keys.has('shift') || keys.has(' '),
    useItem: useItemQueued,
  };
  useItemQueued = false;
  return input;
}

// ---------- deterministic demo / screenshot states ----------
// Scripted driver: servo the kart toward a lateral target through real inputs.
function driveScripted(s, seconds, targetX, drift) {
  const me = playerOf(s);
  const dt = 1 / 60;
  for (let t = 0; t < seconds; t += dt) {
    let steer = Math.max(-1, Math.min(1, (targetX - me.x) * 1.8));
    if (drift && Math.abs(steer) < 0.22) steer = (targetX < 0 ? -0.22 : 0.22);
    step(s, { steer, throttle: true, brake: false, drift, useItem: false }, dt);
  }
}
function placeRivals(s, gaps) {
  // gaps: array of [distOffset, x] for the 7 rivals in roster order
  const me = playerOf(s);
  let i = 0;
  for (const r of s.racers) {
    if (r.player) continue;
    const [off, x] = gaps[i++];
    r.dist = me.dist + off;
    r.x = x;
    r.speed = MAX_SPEED * 0.9;
    r.lap = Math.min(3, Math.floor(Math.max(0, r.dist) / s.track.length) + 1);
    r.shield = 0; r.spin = 0; r.shieldCooldown = 999;
  }
}

function setupShot(n, coverVariant = 'rainbow') {
  frozen = true;
  view.animTime = 2.35;
  if (n === 1) {
    // Cover: Sunset Coast, LAP 2/3, drift on the last bend, item-box row
    // and finish arch ahead, two rivals in view offset so neither hides
    // the boxes or the FINISH banner, 3/8. Two states on the identical
    // layout skeleton (?shot=1&cover=banana for the fallback): rainbow =
    // fifth linked drift held to Rainbow charge, CHAIN x5 -> BANANA
    // Rainbow with rainbow trail band and the peel on the spoiler;
    // banana = third linked drift, CHAIN x3 -> BANANA Flame. Both are
    // deep chains, so the focus HUD (chain >= 3) slims the cover down.
    // The rainbow staging starts further back and drifts longer so the
    // kart ends at the same spot the v3 cover occupied.
    const s = createRace('sunset-coast', false, 101);
    s.phase = 'racing';
    const me = playerOf(s);
    const rainbow = coverVariant !== 'banana';
    me.dist = s.track.length * 2 - (rainbow ? 27240 : 17070);
    me.x = -0.8; me.speed = MAX_SPEED * 0.94; me.lap = 2;
    s.player.chain = rainbow ? 4 : 2; // drifts already linked
    s.player.chainTimer = 2.0;
    placeRivals(s, [[5200, 0.35], [2600, -0.15], [-3400, 0.4], [-7200, -0.4], [-11500, 0.1], [-16000, -0.2], [-21000, 0.45]]);
    driveScripted(s, rainbow ? 2.05 : 1.15, -0.8, true); // Rainbow / Flame charge
    placeRivals(s, [[1550, 0.5], [830, -0.3], [-3600, 0.42], [-7500, -0.38], [-11800, 0.12], [-16400, -0.2], [-21400, 0.45]]);
    me.item = null; me.lap = 2; s.time = 40.9;
    state = s; screen = 'race';
  } else if (n === 2) {
    // Starting grid countdown on Neon Night Market Reverse, item boxes ahead.
    const s = createRace('neon-night-market', true, 202);
    s.countdown = 1.6; // displays "2"
    state = s; screen = 'race';
  } else if (n === 3) {
    // LAP 3/3 preview-vs-active contrast frame: player on the OUTSIDE of
    // a right-hander (apex band on the right, kart wide left) drifting
    // with a SHIELD preview bubble still forming (dashed), leader ahead
    // inside a solid active shield, their banana armed in the left
    // foreground. Item slot empty, chain x1 charging toward a link —
    // a chain x2 drift would preview BANANA by the override rule, so
    // the shield preview honestly sits at x1. Position 2/8.
    const s = createRace('sunset-coast', false, 303);
    s.phase = 'racing';
    const me = playerOf(s);
    me.dist = s.track.length * 2 + s.track.length * 0.62;
    me.x = -0.75; me.speed = MAX_SPEED * 0.95; me.lap = 3;
    placeRivals(s, [[4600, 0.42], [-4200, -0.35], [-8600, 0.3], [-13000, -0.1], [-17800, 0.45], [-22800, -0.42], [-28200, 0.05]]);
    driveScripted(s, 1.0, -0.75, true); // outside drift -> SHIELD Flame preview
    me.item = null; // ignore any box picked up while staging
    // Leader close enough that the solid shield reads instantly, offset
    // right above the card fan; banana big in the left foreground, in
    // the player's path. Player stays left so cards sit clear right.
    placeRivals(s, [[1420, 0.28], [-4500, -0.35], [-8900, 0.3], [-13400, -0.1], [-18200, 0.45], [-23200, -0.42], [-28600, 0.05]]);
    const leader = s.racers[1];
    leader.shield = 6;
    s.bananas.push({ dist: me.dist + 900, x: -1.18, ttl: 22, owner: leader.id, armed: 0 });
    me.lap = 3; s.time = 56.8;
    state = s; screen = 'race';
  } else if (n === 4) {
    // Finish: results in-world, player WINs — the last-straight overtake
    // completes the arc (P3 cover -> P2 shot 3 -> P1 here). Snapshot is
    // the moment the player crosses (1:02.8); Pudding is still out and
    // projects to 1:03.1 at race pace, the other six project to the
    // same absolute times as the v2 table (1:06.0 .. 1:09.3) via the
    // results screen's own projection, so the column stays one format.
    const s = createRace('sunset-coast', false, 404);
    s.phase = 'finished';
    const me = playerOf(s);
    me.dist = s.track.length * 3 + 3400;
    me.x = 0.1; me.speed = MAX_SPEED * 0.55; me.lap = 3;
    me.finished = true; me.finishTime = 62.8;
    placeRivals(s, [[-6505, -0.3], [-36520, 0.4], [-42730, -0.35], [-48940, 0.15], [-56185, -0.45], [-63430, 0.35], [-70675, -0.1]]);
    s.time = 62.8;
    state = s; screen = 'results';
  }
}

const shot = parseInt(params.get('shot') || '0', 10);
if (shot >= 1 && shot <= 4) setupShot(shot, params.get('cover') === 'banana' ? 'banana' : 'rainbow');
else if (params.has('layout')) newRace(clampLayout(parseInt(params.get('layout'), 10)));
function clampLayout(i) { return Number.isFinite(i) ? Math.max(0, Math.min(LAYOUTS.length - 1, i)) : 0; }

// ---------- loop ----------
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(1 / 30, (now - last) / 1000);
  last = now;
  if (!frozen) {
    view.animTime += dt;
    if (view.goFlash > 0) view.goFlash -= dt;
    if (view.bannerTimer > 0) { view.bannerTimer -= dt; if (view.bannerTimer <= 0) view.banner = ''; }
    if (screen === 'title') {
      const me = playerOf(state);
      const steer = Math.max(-1, Math.min(1, (0 - me.x) * 1.5));
      step(state, { steer, throttle: true, brake: false, drift: false, useItem: false }, dt);
    } else if (screen === 'race') {
      const wasCountdown = state.phase === 'countdown';
      step(state, readInput(), dt);
      if (wasCountdown && state.phase === 'racing') view.goFlash = 0.9;
      for (const ev of state.events) {
        if (ev === 'lap 2') { view.banner = 'LAP 2'; view.bannerTimer = 1.8; }
        if (ev === 'lap 3') { view.banner = 'FINAL LAP!'; view.bannerTimer = 2.2; }
      }
      if (state.phase === 'finished') screen = 'results';
    }
  }
  renderScene(ctx, state, view);
  if (screen === 'race') drawHUD(ctx, state, view);
  else if (screen === 'title') drawTitle(ctx, view);
  else if (screen === 'results') drawResults(ctx, state, view);
}
requestAnimationFrame(frame);
window.__mdc = { get state() { return state; }, get screen() { return screen; } };
