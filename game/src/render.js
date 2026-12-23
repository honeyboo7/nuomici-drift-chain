// Mochi Drift Chain — canvas renderer. Pseudo-3D segment road, chase camera.
// One light source per track (sunset sun / market moon-neon), shaded kart
// faces with rim light, atmospheric fog on distant segments, glow reserved
// for item boxes, the finish arch and the drift preview chip.

import { SEG_LEN, MAX_SPEED, playerOf, zOf, standings, positionOf, previewItem, formatTime } from './engine.js';
import { ITEMS, TIERS, DRIFT_CARDS, LAPS, LAYOUTS } from './data.js';

export const W = 1280, H = 720;
const ROAD_W = 2200;            // half-width of road in world units
const CAM_H = 1240;
const CAM_DEPTH = 0.86;
const PLAYER_Z = CAM_H * CAM_DEPTH;
const DRAW_SEGMENTS = 95;
const FOG_DENSITY = 4.2;
// Vanishing point in the top third: sky stays under ~30% of frame and the
// track/world fills the lower two thirds (v2 cover-fill, panel round 1).
const HORIZON_Y = H * 0.35;

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;

function shade(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  const r = clamp(Math.round(((n >> 16) & 255) * f), 0, 255);
  const g = clamp(Math.round(((n >> 8) & 255) * f), 0, 255);
  const b = clamp(Math.round((n & 255) * f), 0, 255);
  return `rgb(${r},${g},${b})`;
}
function mix(hexA, hexB, t) {
  const a = parseInt(hexA.slice(1), 16), b = parseInt(hexB.slice(1), 16);
  const r = Math.round(lerp((a >> 16) & 255, (b >> 16) & 255, t));
  const g = Math.round(lerp((a >> 8) & 255, (b >> 8) & 255, t));
  const bl = Math.round(lerp(a & 255, b & 255, t));
  return `rgb(${r},${g},${bl})`;
}
function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function poly(ctx, pts, fill) {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

// Deterministic starfield / glitter so frames don't shimmer randomly.
function hash(n) { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); }

// ---------- sky & backdrop ----------

function drawSky(ctx, pal, trackId, curveShift, animTime) {
  const g = ctx.createLinearGradient(0, 0, 0, H * 0.46);
  g.addColorStop(0, pal.skyTop);
  g.addColorStop(0.55, pal.skyMid);
  g.addColorStop(1, pal.skyLow);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  const horizon = HORIZON_Y + 8;
  if (trackId === 'sunset-coast') {
    // Low sun, slightly right of centre — the scene's one light source.
    const sx = W * 0.63 - curveShift * 0.4, sy = horizon - 64;
    const glow = ctx.createRadialGradient(sx, sy, 10, sx, sy, 340);
    glow.addColorStop(0, 'rgba(255,220,150,0.85)');
    glow.addColorStop(0.25, 'rgba(255,170,110,0.35)');
    glow.addColorStop(1, 'rgba(255,150,110,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(sx - 340, sy - 340, 680, 680);
    ctx.fillStyle = pal.sun;
    ctx.beginPath(); ctx.arc(sx, sy, 46, 0, Math.PI * 2); ctx.fill();
    for (let i = 0; i < 7; i++) {
      const cx = hash(i * 17) * W - curveShift * 0.15, cy = 24 + hash(i * 23) * 86;
      const cw = 80 + hash(i * 5) * 130;
      ctx.fillStyle = i % 2 ? 'rgba(255,190,190,0.22)' : 'rgba(255,225,205,0.26)';
      ctx.beginPath(); ctx.ellipse(cx, cy, cw, cw * 0.16, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(cx + cw * 0.4, cy + 10, cw * 0.7, cw * 0.13, 0, 0, Math.PI * 2); ctx.fill();
    }
    // Sea glitter path on the left, catching the sun.
    ctx.fillStyle = mix(pal.skyMid, '#2a3a6e', 0.55);
    ctx.fillRect(0, horizon - 6, W * 0.42, 60);
    for (let i = 0; i < 90; i++) {
      const gx = hash(i * 3 + Math.floor(animTime * 2)) * W * 0.42;
      const gy = horizon + hash(i * 7) * 48;
      ctx.fillStyle = `rgba(255,214,160,${0.25 + hash(i) * 0.6})`;
      ctx.fillRect(gx, gy, 6 + hash(i * 11) * 16, 2);
    }
  } else {
    // Night market: moon, stars, distant neon glow.
    for (let i = 0; i < 130; i++) {
      const sx = hash(i * 13) * W, sy = hash(i * 29) * horizon * 0.85;
      ctx.fillStyle = `rgba(255,255,255,${0.3 + hash(i * 7) * 0.7})`;
      ctx.fillRect(sx, sy, hash(i) > 0.9 ? 3 : 2, 2);
    }
    // Moon sits below the TIME panel and left of the minimap, clear of the
    // countdown subtitle (which ends near x=920); parallax is clamped so
    // it can never drift back under the subtitle text.
    const mx = Math.max(W * 0.79 - curveShift * 0.25, W - 315), my = 150;
    const glow = ctx.createRadialGradient(mx, my, 8, mx, my, 170);
    glow.addColorStop(0, 'rgba(220,225,255,0.5)');
    glow.addColorStop(1, 'rgba(220,225,255,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(mx - 170, my - 170, 340, 340);
    ctx.fillStyle = pal.sun;
    ctx.beginPath(); ctx.arc(mx, my, 32, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = pal.skyTop;
    ctx.beginPath(); ctx.arc(mx + 14, my - 8, 28, 0, Math.PI * 2); ctx.fill();
  }

  // Two hill layers with parallax from accumulated curve.
  for (const [color, amp, base, par, seed] of [
    [pal.hillsFar, 74, horizon + 4, 0.25, 5],
    [pal.hillsNear, 46, horizon + 16, 0.55, 11],
  ]) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, H);
    for (let x = 0; x <= W; x += 32) {
      const t = (x + curveShift * par) / W;
      const y = base - (Math.sin(t * 6.1 + seed) * 0.5 + Math.sin(t * 13.7 + seed * 2) * 0.3 + 0.8) * amp * 0.62;
      ctx.lineTo(x, y);
    }
    ctx.lineTo(W, H);
    ctx.closePath();
    ctx.fill();
  }
}

// ---------- roadside sprites ----------

function drawSprite(ctx, type, x, y, s, pal, animTime, side = -1) {
  // s = projected size unit u (same unit drawKart uses)
  const u = s;
  if (u < 0.008) return;
  ctx.save();
  ctx.translate(x, y);
  // Palms lean and lantern arms reach toward the road on both sides.
  if (side > 0 && (type === 'palm' || type === 'lantern' || type === 'banner')) ctx.scale(-1, 1);
  if (type === 'palm') {
    ctx.strokeStyle = '#54382a'; ctx.lineWidth = Math.max(1.2, 34 * u); ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(70 * u, -480 * u, 170 * u, -880 * u); ctx.stroke();
    ctx.strokeStyle = '#1f6b43'; ctx.lineWidth = Math.max(1.2, 30 * u);
    for (let i = 0; i < 7; i++) {
      const a = -0.3 - i * 0.46;
      ctx.beginPath();
      ctx.moveTo(170 * u, -880 * u);
      ctx.quadraticCurveTo(170 * u + Math.cos(a) * 320 * u, -880 * u + Math.sin(a) * 240 * u - 110 * u,
        170 * u + Math.cos(a) * 540 * u, -880 * u + Math.sin(a) * 360 * u + 170 * u);
      ctx.stroke();
    }
    ctx.fillStyle = '#6e4a2f';
    for (const dx of [-40, 30]) { ctx.beginPath(); ctx.arc((170 + dx) * u, -845 * u, 42 * u, 0, Math.PI * 2); ctx.fill(); }
  } else if (type === 'rock') {
    poly(ctx, [[-260 * u, 0], [-180 * u, -300 * u], [60 * u, -420 * u], [280 * u, -180 * u], [320 * u, 0]], shade('#8a7a72', 0.92));
    poly(ctx, [[-180 * u, -300 * u], [60 * u, -420 * u], [120 * u, -60 * u], [-60 * u, 0], [-260 * u, 0]], shade('#8a7a72', 1.12));
  } else if (type === 'sign') {
    ctx.fillStyle = '#5a4632'; ctx.fillRect(-16 * u, -520 * u, 32 * u, 520 * u);
    ctx.fillStyle = '#fff6e8'; rr(ctx, -230 * u, -760 * u, 460 * u, 260 * u, 40 * u); ctx.fill();
    ctx.fillStyle = '#e5484d';
    ctx.font = `900 ${150 * u}px system-ui, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('GO »', 0, -625 * u);
  } else if (type === 'lantern') {
    // warm pool of light on the plaza at the pole's foot
    const pool = ctx.createRadialGradient(120 * u, 0, 10 * u, 120 * u, 0, 520 * u);
    pool.addColorStop(0, 'rgba(255,180,90,0.34)');
    pool.addColorStop(1, 'rgba(255,180,90,0)');
    ctx.fillStyle = pool;
    ctx.beginPath(); ctx.ellipse(120 * u, 0, 520 * u, 120 * u, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#241a33'; ctx.fillRect(-16 * u, -880 * u, 32 * u, 880 * u);
    ctx.fillRect(-16 * u, -880 * u, 280 * u, 26 * u);
    const flick = 0.85 + Math.sin(animTime * 7 + x) * 0.15;
    const glow = ctx.createRadialGradient(230 * u, -680 * u, 10 * u, 230 * u, -680 * u, 380 * u);
    glow.addColorStop(0, `rgba(255,195,95,${0.7 * flick})`);
    glow.addColorStop(1, 'rgba(255,195,95,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(-150 * u, -1060 * u, 760 * u, 760 * u);
    // string of small bulbs sagging from the arm back to the pole top
    for (let i = 0; i <= 6; i++) {
      const t = i / 6;
      const bx = lerp(0, 230, t) * u, by = (-880 + Math.sin(t * Math.PI) * 90 + t * 60) * u;
      ctx.fillStyle = ['#ffd166', '#ff8fb8', '#9be7ff'][i % 3];
      ctx.beginPath(); ctx.arc(bx, by, 26 * u, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = '#ffb347';
    ctx.beginPath(); ctx.ellipse(230 * u, -680 * u, 115 * u, 155 * u, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffd98a';
    ctx.beginPath(); ctx.ellipse(230 * u, -680 * u, 62 * u, 105 * u, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(160,60,30,0.7)'; ctx.lineWidth = Math.max(1, 9 * u);
    for (const dx of [-65, 0, 65]) {
      ctx.beginPath(); ctx.ellipse(230 * u + dx * u * 0.4, -680 * u, Math.max(4 * u, (115 - Math.abs(dx)) * u), 155 * u, 0, 0, Math.PI * 2); ctx.stroke();
    }
  } else if (type === 'stall') {
    const pool = ctx.createRadialGradient(0, 0, 10 * u, 0, 0, 560 * u);
    pool.addColorStop(0, 'rgba(255,180,90,0.30)');
    pool.addColorStop(1, 'rgba(255,180,90,0)');
    ctx.fillStyle = pool;
    ctx.beginPath(); ctx.ellipse(0, 0, 560 * u, 130 * u, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#453257'; ctx.fillRect(-350 * u, -460 * u, 700 * u, 460 * u);
    for (let i = 0; i < 6; i++) {
      ctx.fillStyle = i % 2 ? '#e5484d' : '#fff3e0';
      poly(ctx, [[-405 * u + i * 135 * u, -460 * u], [-405 * u + (i + 1) * 135 * u, -460 * u],
        [-360 * u + (i + 1) * 120 * u, -690 * u], [-360 * u + i * 120 * u, -690 * u]], ctx.fillStyle);
    }
    // bulb string along the awning lip
    for (let i = 0; i < 9; i++) {
      ctx.fillStyle = ['#ffd166', '#ff8fb8', '#9be7ff', '#ffe14d'][i % 4];
      ctx.beginPath(); ctx.arc((-380 + i * 95) * u, -440 * u, 24 * u, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = 'rgba(255,214,140,0.96)';
    ctx.fillRect(-300 * u, -385 * u, 600 * u, 150 * u);
    ctx.fillStyle = '#7a4a21';
    for (let i = 0; i < 5; i++) ctx.fillRect(-278 * u + i * 118 * u, -352 * u, 90 * u, 78 * u);
    ctx.fillStyle = '#5a3a5e';
    ctx.fillRect(-350 * u, -210 * u, 700 * u, 46 * u);
  } else if (type === 'neon') {
    ctx.fillStyle = '#1c1430'; ctx.fillRect(-16 * u, -900 * u, 32 * u, 900 * u);
    const colors = ['#ff5da2', '#54d8ff', '#ffe14d'];
    const c = colors[Math.floor(hash(x) * 3) % 3];
    ctx.shadowColor = c; ctx.shadowBlur = 40 * u;
    ctx.strokeStyle = c; ctx.lineWidth = Math.max(1.5, 16 * u);
    rr(ctx, -190 * u, -920 * u, 380 * u, 460 * u, 50 * u); ctx.stroke();
    ctx.fillStyle = c;
    ctx.font = `900 ${210 * u}px system-ui, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('夜市', 0, -685 * u);
    ctx.shadowBlur = 0;
  } else if (type === 'grandstand') {
    // Tiered crowd stand: roof, banner strip, three rows of spectator dots.
    ctx.fillStyle = '#4a3560';
    poly(ctx, [[-620 * u, 0], [-520 * u, -640 * u], [520 * u, -640 * u], [620 * u, 0]], '#4a3560');
    for (let row = 0; row < 3; row++) {
      const ry = (-170 - row * 150) * u;
      ctx.fillStyle = shade('#6e4a7a', 1 - row * 0.12);
      ctx.fillRect((-560 + row * 34) * u, ry - 58 * u, (1120 - row * 68) * u, 96 * u);
      for (let i = 0; i < 16; i++) {
        const hx = (-520 + row * 34 + i * 66 + hash(row * 31 + i) * 22) * u;
        ctx.fillStyle = ['#ffd9e8', '#ffe9a8', '#bfe8ff', '#ffc4a3', '#d8ffd0'][(i + row * 2) % 5];
        ctx.beginPath(); ctx.arc(hx, ry - 26 * u, 27 * u, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = ['#e5484d', '#54d8ff', '#ffd166', '#7bc96f', '#ff8fb8'][(i * 3 + row) % 5];
        ctx.fillRect(hx - 26 * u, ry + 2 * u, 52 * u, 36 * u);
      }
    }
    ctx.fillStyle = '#fff6e8';
    ctx.fillRect(-560 * u, -742 * u, 1120 * u, 104 * u);
    ctx.fillStyle = '#c2263a';
    ctx.font = `900 ${64 * u}px system-ui, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    // maxWidth keeps the whole word inside the banner strip (1120u wide).
    ctx.fillText('MOCHI GP', 0, -688 * u, 980 * u);
    poly(ctx, [[-660 * u, -742 * u], [0, -920 * u], [660 * u, -742 * u]], shade(pal.rumbleB, 0.92));
    ctx.strokeStyle = 'rgba(255,225,180,0.85)'; ctx.lineWidth = Math.max(1.2, 20 * u); ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-660 * u, -742 * u); ctx.lineTo(0, -920 * u); ctx.lineTo(660 * u, -742 * u); ctx.stroke();
  } else if (type === 'banner') {
    // Pennant banner pole: string of flags sagging toward the road.
    ctx.fillStyle = '#3a2c4a'; ctx.fillRect(-15 * u, -980 * u, 30 * u, 980 * u);
    ctx.beginPath(); ctx.arc(0, -1000 * u, 42 * u, 0, Math.PI * 2);
    ctx.fillStyle = '#ffd166'; ctx.fill();
    ctx.strokeStyle = 'rgba(255,246,232,0.8)'; ctx.lineWidth = Math.max(1, 10 * u);
    ctx.beginPath();
    ctx.moveTo(0, -965 * u);
    ctx.quadraticCurveTo(330 * u, -820 * u, 640 * u, -900 * u);
    ctx.stroke();
    for (let i = 0; i < 6; i++) {
      const t = (i + 0.5) / 6;
      const fx = (2 * (1 - t) * t * 330 + t * t * 640) * u;
      const fy = ((1 - t) * (1 - t) * -965 + 2 * (1 - t) * t * -820 + t * t * -900) * u;
      const wave = Math.sin(animTime * 6 + i * 1.3 + x) * 16 * u;
      ctx.fillStyle = ['#ff8fb8', '#ffd166', '#54d8ff', '#7bc96f', '#ffe14d', '#e5484d'][i % 6];
      poly(ctx, [[fx - 52 * u, fy], [fx + 52 * u, fy + wave * 0.4], [fx, fy + 150 * u + wave]], ctx.fillStyle);
    }
  }
  ctx.restore();
}

function drawItemBox(ctx, x, y, s, animTime, seed) {
  const u = s;
  if (u < 0.008) return;
  const bob = Math.sin(animTime * 3 + seed) * 70 * u;
  const cy = y - 430 * u + bob;
  const r = 300 * u;
  const glow = ctx.createRadialGradient(x, cy, r * 0.2, x, cy, r * 2.4);
  glow.addColorStop(0, 'rgba(255,228,130,0.75)');
  glow.addColorStop(1, 'rgba(255,228,130,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(x - r * 2.4, cy - r * 2.4, r * 4.8, r * 4.8);
  const squish = 0.78 + Math.abs(Math.sin(animTime * 2.4 + seed)) * 0.22;
  ctx.save();
  ctx.translate(x, cy);
  ctx.scale(squish, 1);
  // cube: top, left, right faces, with a bright rim so the ? cube reads
  // as a pickup even at thumbnail size
  poly(ctx, [[-r, -r * 0.45], [0, -r], [r, -r * 0.45], [0, r * 0.1]], '#fff0a0');
  poly(ctx, [[-r, -r * 0.45], [0, r * 0.1], [0, r], [-r, r * 0.45]], '#ffc14d');
  poly(ctx, [[r, -r * 0.45], [0, r * 0.1], [0, r], [r, r * 0.45]], '#ff8a3d');
  ctx.strokeStyle = 'rgba(255,250,220,0.95)';
  ctx.lineWidth = Math.max(1.2, r * 0.07);
  ctx.beginPath();
  ctx.moveTo(-r, -r * 0.45); ctx.lineTo(0, -r); ctx.lineTo(r, -r * 0.45);
  ctx.lineTo(r, r * 0.45); ctx.lineTo(0, r); ctx.lineTo(-r, r * 0.45);
  ctx.closePath(); ctx.stroke();
  ctx.fillStyle = '#fffdf2';
  ctx.font = `900 ${r * 1.3}px system-ui, sans-serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('?', 0, r * 0.34);
  ctx.restore();
}

function drawBanana(ctx, x, y, s) {
  const u = s;
  if (u < 0.01) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.beginPath(); ctx.ellipse(0, 8 * u, 250 * u, 52 * u, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#ffe14d'; ctx.lineWidth = Math.max(1.5, 105 * u); ctx.lineCap = 'round';
  for (const a of [-1.15, -0.42, 0.42, 1.15]) {
    ctx.beginPath();
    ctx.moveTo(0, -24 * u);
    ctx.quadraticCurveTo(Math.sin(a) * 210 * u, -400 * u, Math.sin(a) * 400 * u, -140 * u);
    ctx.stroke();
  }
  ctx.strokeStyle = '#fff3a0'; ctx.lineWidth = Math.max(1, 42 * u);
  for (const a of [-0.42, 0.42]) {
    ctx.beginPath();
    ctx.moveTo(0, -40 * u);
    ctx.quadraticCurveTo(Math.sin(a) * 190 * u, -370 * u, Math.sin(a) * 365 * u, -150 * u);
    ctx.stroke();
  }
  ctx.strokeStyle = '#e0a81e'; ctx.lineWidth = Math.max(1, 48 * u);
  ctx.beginPath(); ctx.moveTo(0, -36 * u); ctx.lineTo(0, -215 * u); ctx.stroke();
  ctx.restore();
}

// ---------- karts (rear chase view) ----------
// Drawn around origin: ground contact at y=0, kart width ~1000*u.

// Name tags are collected during the kart pass and drawn after the player
// kart, so a grid rival's full name is never clipped by the kart in front.
const pendingNameTags = [];
function drawNameTags(ctx) {
  for (const t of pendingNameTags) {
    ctx.font = `700 ${Math.max(11, 150 * t.u)}px system-ui, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
    const tw = ctx.measureText(t.name).width;
    ctx.fillStyle = 'rgba(16,12,28,0.62)';
    rr(ctx, t.x - tw / 2 - 8, t.y - 1330 * t.u - 6, tw + 16, Math.max(16, 190 * t.u), 8); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.fillText(t.name, t.x, t.y - 1330 * t.u + Math.max(14, 165 * t.u));
  }
  pendingNameTags.length = 0;
}

function drawKart(ctx, x, y, u, racer, opts) {
  const { angle = 0, drift = 0, tier = 1, boosting = false, animTime = 0, spin = 0, nameTag = false, previewType = null } = opts;
  if (u < 0.006) return;
  ctx.save();
  ctx.translate(x, y);
  // soft ground shadow (sun high-right -> shadow falls low-left)
  ctx.fillStyle = 'rgba(20,10,30,0.38)';
  ctx.beginPath(); ctx.ellipse(-40 * u, 14 * u, 560 * u, 105 * u, 0, 0, Math.PI * 2); ctx.fill();

  ctx.rotate(angle + (spin > 0 ? Math.sin(spin * 9) * 0.9 : 0));
  const body = racer.body, helmet = racer.helmet;

  // drift smoke + tier sparks at rear wheels
  if (drift !== 0) {
    for (let i = 0; i < 5; i++) {
      const px = (drift > 0 ? -430 : 430) * u + Math.sin(animTime * 13 + i * 2.1) * 60 * u;
      const py = -30 * u - i * 26 * u;
      ctx.fillStyle = `rgba(240,238,245,${0.34 - i * 0.055})`;
      ctx.beginPath(); ctx.arc(px, py, (70 + i * 34) * u, 0, Math.PI * 2); ctx.fill();
    }
    const spark = TIERS[tier - 1].color;
    ctx.strokeStyle = spark; ctx.lineWidth = Math.max(1.5, 26 * u); ctx.lineCap = 'round';
    ctx.shadowColor = spark; ctx.shadowBlur = 26 * u;
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(side * 470 * u, -40 * u);
      ctx.lineTo(side * (470 + 150 + Math.sin(animTime * 21 + side) * 60) * u, 26 * u);
      ctx.stroke();
    }
    ctx.shadowBlur = 0;
  }

  // rear wheels (big) + front wheels peeking out
  for (const side of [-1, 1]) {
    ctx.fillStyle = '#1d1a24';
    rr(ctx, side * 500 * u - 105 * u, -330 * u, 210 * u, 330 * u, 60 * u); ctx.fill();
    ctx.fillStyle = '#3a3547';
    rr(ctx, side * 500 * u - 105 * u, -330 * u, 210 * u, 90 * u, 40 * u); ctx.fill();
    ctx.fillStyle = '#cfd4e6';
    ctx.beginPath(); ctx.arc(side * 500 * u, -150 * u, 62 * u, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = shade(body, 0.8);
    ctx.beginPath(); ctx.arc(side * 500 * u, -150 * u, 34 * u, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#1d1a24';
    rr(ctx, side * 470 * u - 72 * u, -470 * u, 144 * u, 210 * u, 46 * u); ctx.fill();
  }

  // body: main shell with lit top face and shaded left flank
  poly(ctx, [[-470 * u, -120 * u], [-430 * u, -470 * u], [430 * u, -470 * u], [470 * u, -120 * u], [400 * u, -40 * u], [-400 * u, -40 * u]], shade(body, 0.94));
  poly(ctx, [[-430 * u, -470 * u], [-330 * u, -600 * u], [330 * u, -600 * u], [430 * u, -470 * u]], shade(body, 1.18));
  poly(ctx, [[-470 * u, -120 * u], [-430 * u, -470 * u], [-330 * u, -600 * u], [-300 * u, -120 * u], [-400 * u, -40 * u]], shade(body, 0.72));
  // rim light on the sun side (right)
  ctx.strokeStyle = 'rgba(255,225,180,0.9)'; ctx.lineWidth = Math.max(1.2, 22 * u); ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(430 * u, -470 * u); ctx.lineTo(470 * u, -140 * u); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(330 * u, -600 * u); ctx.lineTo(430 * u, -470 * u); ctx.stroke();

  // rear panel: plate + exhausts
  ctx.fillStyle = '#fff8ee';
  rr(ctx, -150 * u, -430 * u, 300 * u, 210 * u, 36 * u); ctx.fill();
  ctx.fillStyle = shade(body, 0.75);
  ctx.font = `900 ${170 * u}px system-ui, sans-serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(String(racer.id + 1), 0, -320 * u);
  for (const side of [-1, 1]) {
    if (previewType === 'boost') {
      // BOOST preview pre-burn: a long, wide nozzle flame with a bright
      // core and trailing sparks, splaying down-out from each exhaust.
      // Deliberately much bigger than the plain exhaust cones / burst
      // flame so "the item is already on the kart" reads at thumbnail
      // size. Pure render of the preview state; lock logic untouched.
      const flick = Math.sin(animTime * 31 + side * 2.4) * 46;
      const tipX = side * (472 + flick * 0.4) * u, tipY = (292 + flick) * u;
      const fg = ctx.createLinearGradient(0, -150 * u, 0, tipY);
      fg.addColorStop(0, '#fff8d6'); fg.addColorStop(0.35, '#ffb347');
      fg.addColorStop(0.75, '#ff6a2e'); fg.addColorStop(1, 'rgba(255,70,50,0)');
      poly(ctx, [
        [side * 300 * u - 58 * u, -150 * u], [side * 300 * u + 58 * u, -150 * u],
        [side * 468 * u, 96 * u], [tipX, tipY], [side * 176 * u, 96 * u],
      ], fg);
      // flame tongue licking up the kart's flank, so the pre-burn reads
      // even where the HUD panels cover the lower exhaust flame
      const tg = ctx.createLinearGradient(0, -140 * u, 0, -560 * u);
      tg.addColorStop(0, 'rgba(255,160,50,0.95)'); tg.addColorStop(1, 'rgba(255,90,40,0)');
      poly(ctx, [
        [side * 372 * u, -130 * u], [side * 512 * u, -250 * u],
        [side * 548 * u, -545 * u], [side * 438 * u, -330 * u],
      ], tg);
      const cg = ctx.createLinearGradient(0, -150 * u, 0, 150 * u);
      cg.addColorStop(0, '#ffffff'); cg.addColorStop(0.6, '#ffe98a'); cg.addColorStop(1, 'rgba(255,180,60,0)');
      poly(ctx, [
        [side * 300 * u - 30 * u, -150 * u], [side * 300 * u + 30 * u, -150 * u],
        [side * 368 * u, 42 * u], [side * 404 * u, (168 + flick * 0.6) * u], [side * 238 * u, 42 * u],
      ], cg);
      // spark particles trailing out of the flame
      ctx.lineCap = 'round';
      for (let i = 0; i < 7; i++) {
        const t = 0.18 + hash(i * 7 + side * 3) * 0.62;
        const sx = lerp(side * 300, side * 452, t) * u + (hash(i * 13 + side) - 0.5) * 90 * u;
        const sy = lerp(-150, 292, t) * u;
        ctx.strokeStyle = i % 2 ? '#ffd166' : '#fff3b0';
        ctx.globalAlpha = 0.95 - t * 0.45;
        ctx.lineWidth = Math.max(1.5, 17 * u);
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(sx + side * 34 * u, sy + 62 * u);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    } else if (boosting) {
      const fl = (300 + Math.sin(animTime * 34 + side * 2) * 110) * u;
      const fg = ctx.createLinearGradient(0, -150 * u, 0, -150 * u + fl);
      fg.addColorStop(0, '#fff3b0'); fg.addColorStop(0.4, '#ff9f2e'); fg.addColorStop(1, 'rgba(255,80,60,0)');
      ctx.fillStyle = fg;
      poly(ctx, [[side * 300 * u - 52 * u, -140 * u], [side * 300 * u + 52 * u, -140 * u], [side * 300 * u, -140 * u + fl]], fg);
    }
    ctx.fillStyle = '#8b90a5';
    ctx.beginPath(); ctx.arc(side * 300 * u, -150 * u, 62 * u, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#26222f';
    ctx.beginPath(); ctx.arc(side * 300 * u, -150 * u, 42 * u, 0, Math.PI * 2); ctx.fill();
    if (previewType === 'boost') {
      // white-hot nozzle throat so the flame clearly exits the exhaust
      ctx.fillStyle = '#fff8d6';
      ctx.beginPath(); ctx.arc(side * 300 * u, -150 * u, 30 * u, 0, Math.PI * 2); ctx.fill();
    }
  }

  // spoiler on struts
  ctx.fillStyle = shade(body, 0.7);
  ctx.fillRect(-330 * u, -760 * u, 56 * u, 190 * u);
  ctx.fillRect(274 * u, -760 * u, 56 * u, 190 * u);
  poly(ctx, [[-505 * u, -795 * u], [505 * u, -795 * u], [468 * u, -692 * u], [-468 * u, -692 * u]], shade(body, 1.08));
  ctx.fillStyle = shade(body, 0.78);
  ctx.fillRect(-505 * u, -838 * u, 34 * u, 146 * u);
  ctx.fillRect(471 * u, -838 * u, 34 * u, 146 * u);
  ctx.strokeStyle = 'rgba(255,225,180,0.85)'; ctx.lineWidth = Math.max(1.2, 18 * u);
  ctx.beginPath(); ctx.moveTo(-505 * u, -795 * u); ctx.lineTo(505 * u, -795 * u); ctx.stroke();

  // driver: torso, arms, helmet (player gets mochi ears)
  ctx.fillStyle = shade(body, 0.62);
  rr(ctx, -185 * u, -800 * u, 370 * u, 290 * u, 90 * u); ctx.fill();
  ctx.strokeStyle = shade(body, 0.62); ctx.lineWidth = Math.max(2, 105 * u); ctx.lineCap = 'round';
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(side * 190 * u, -760 * u);
    ctx.quadraticCurveTo(side * 380 * u, -700 * u, side * 400 * u, -560 * u);
    ctx.stroke();
    ctx.fillStyle = '#fff3f7';
    ctx.beginPath(); ctx.arc(side * 400 * u, -555 * u, 66 * u, 0, Math.PI * 2); ctx.fill();
  }
  if (racer.player) {
    ctx.fillStyle = '#ffb7cf';
    for (const side of [-1, 1]) {
      ctx.beginPath(); ctx.arc(side * 158 * u, -1095 * u, 80 * u, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ff8fb8';
      ctx.beginPath(); ctx.arc(side * 158 * u, -1095 * u, 42 * u, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffb7cf';
    }
  }
  const hg = ctx.createRadialGradient(90 * u, -1080 * u, 40 * u, 0, -950 * u, 330 * u);
  hg.addColorStop(0, shade(helmet, 1.12));
  hg.addColorStop(1, shade(helmet, 0.78));
  ctx.fillStyle = hg;
  ctx.beginPath(); ctx.arc(0, -930 * u, 218 * u, 0, Math.PI * 2); ctx.fill();
  // helmet stripe + rim
  ctx.strokeStyle = shade(body, 1.05); ctx.lineWidth = Math.max(2, 74 * u);
  ctx.beginPath(); ctx.arc(0, -930 * u, 184 * u, -Math.PI * 0.78, -Math.PI * 0.22); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,230,190,0.95)'; ctx.lineWidth = Math.max(1.2, 20 * u);
  ctx.beginPath(); ctx.arc(0, -930 * u, 212 * u, -0.9, 0.55); ctx.stroke();
  if (racer.player) {
    // mochi blush cheeks peeking at helmet sides
    ctx.fillStyle = 'rgba(255,140,175,0.85)';
    for (const side of [-1, 1]) {
      ctx.beginPath(); ctx.ellipse(side * 200 * u, -868 * u, 46 * u, 30 * u, 0, 0, Math.PI * 2); ctx.fill();
    }
  }

  // Banana preview hanging off the spoiler: the item that will lock is
  // already visible on the kart, not only on the card (pure render of the
  // existing preview state; lock logic untouched).
  if (previewType === 'banana') {
    const sway = Math.sin(animTime * 7) * 26 * u;
    ctx.strokeStyle = '#e0a81e'; ctx.lineWidth = Math.max(1.5, 40 * u); ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(470 * u, -790 * u); ctx.lineTo(470 * u + sway, -700 * u); ctx.stroke();
    // dark-gold underlay first: a highlight outline so the enlarged peel
    // separates from the sunset sky and the rival karts behind it
    for (const [color, width] of [['#b97d0a', 104], ['#ffe14d', 80]]) {
      ctx.strokeStyle = color; ctx.lineWidth = Math.max(2, width * u);
      for (const a of [-0.8, -0.27, 0.27, 0.8]) {
        ctx.beginPath();
        ctx.moveTo(470 * u + sway, -700 * u);
        ctx.quadraticCurveTo(470 * u + sway + Math.sin(a) * 150 * u, -438 * u,
          470 * u + sway + Math.sin(a) * 272 * u, -640 * u);
        ctx.stroke();
      }
    }
    ctx.strokeStyle = '#fff3a0'; ctx.lineWidth = Math.max(1.2, 34 * u);
    for (const a of [-0.27, 0.27]) {
      ctx.beginPath();
      ctx.moveTo(470 * u + sway, -688 * u);
      ctx.quadraticCurveTo(470 * u + sway + Math.sin(a) * 140 * u, -450 * u,
        470 * u + sway + Math.sin(a) * 252 * u, -638 * u);
      ctx.stroke();
    }
  }

  // SHIELD preview: a dashed, still-forming bubble — visibly unfinished
  // next to a rival's solid active shield, so preview vs active reads in
  // one frame. Pure render of the preview state.
  if (previewType === 'shield') {
    const pulse = 1 + Math.sin(animTime * 6) * 0.015;
    ctx.fillStyle = 'rgba(110,220,255,0.07)';
    ctx.beginPath(); ctx.ellipse(0, -560 * u, 624 * u * pulse, 588 * u * pulse, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(140,232,255,0.98)';
    ctx.lineWidth = Math.max(2, 33 * u);
    ctx.setLineDash([42 * u, 28 * u]);
    ctx.lineDashOffset = -animTime * 130 * u;
    ctx.beginPath(); ctx.ellipse(0, -560 * u, 624 * u * pulse, 588 * u * pulse, 0, -2.75, 2.45); ctx.stroke();
    ctx.setLineDash([]);
    // brighter forming arc sweeping the top, plus node sparks on the rim
    ctx.strokeStyle = 'rgba(255,255,255,0.95)'; ctx.lineWidth = Math.max(1.5, 17 * u);
    ctx.beginPath(); ctx.ellipse(0, -560 * u, 624 * u * pulse, 588 * u * pulse, 0, -2.35, -1.15); ctx.stroke();
    ctx.fillStyle = '#c9f4ff';
    for (let i = 0; i < 8; i++) {
      const a = -2.6 + i * 0.72 + Math.sin(animTime * 4 + i) * 0.04;
      ctx.beginPath();
      ctx.arc(Math.cos(a) * 624 * u * pulse, -560 * u + Math.sin(a) * 588 * u * pulse, 19 * u, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // shield bubble (active: solid rim, fuller fill — the contrast above)
  if (racer.shield > 0) {
    const pulse = 1 + Math.sin(animTime * 5) * 0.02;
    ctx.fillStyle = 'rgba(110,220,255,0.20)';
    ctx.beginPath(); ctx.ellipse(0, -560 * u, 680 * u * pulse, 640 * u * pulse, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(150,235,255,0.95)'; ctx.lineWidth = Math.max(1.5, 36 * u);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = Math.max(1.2, 18 * u);
    ctx.beginPath(); ctx.ellipse(0, -560 * u, 640 * u * pulse, 600 * u * pulse, 0, -2.2, -1.2); ctx.stroke();
  }
  ctx.restore();

  if (nameTag && u > 0.11) pendingNameTags.push({ x, y, u, name: racer.name });
}

// Finish arch spanning the road at the start/finish segment.
function drawArch(ctx, cx, roadHalfPx, baseY, u, pal, animTime) {
  if (u < 0.008) return;
  const topY = baseY - 2320 * u;
  const lx = cx - roadHalfPx * 1.18, rx = cx + roadHalfPx * 1.18;
  const pw = Math.max(3, 245 * u);
  for (const px of [lx, rx]) {
    for (let i = 0; i < 6; i++) {
      ctx.fillStyle = i % 2 ? '#e5484d' : '#fff6e8';
      const segH = (baseY - topY) / 6;
      ctx.fillRect(px - pw / 2, topY + i * segH, pw, segH + 1);
    }
    ctx.fillStyle = 'rgba(255,225,180,0.8)';
    ctx.fillRect(px + pw / 2 - Math.max(1.5, 22 * u), topY, Math.max(1.5, 22 * u), baseY - topY);
  }
  // banner with checkered strip + FINISH (tall enough that FINISH reads
  // at full size and the arch shape reads at thumbnail size)
  const bh = 660 * u;
  ctx.shadowColor = 'rgba(255,210,110,0.9)';
  ctx.shadowBlur = 34 * u;
  ctx.fillStyle = '#fff6e8';
  rr(ctx, lx - pw * 0.4, topY - bh * 0.32, (rx - lx) + pw * 0.8, bh, 34 * u); ctx.fill();
  ctx.shadowBlur = 0;
  const sq = bh * 0.26;
  for (let i = 0; i < 18; i++) {
    ctx.fillStyle = i % 2 ? '#221d30' : '#fff6e8';
    ctx.fillRect(lx - pw * 0.4 + i * ((rx - lx + pw * 0.8) / 18), topY - bh * 0.32, (rx - lx + pw * 0.8) / 18, sq);
  }
  ctx.fillStyle = '#c2263a';
  ctx.font = `900 ${bh * 0.54}px system-ui, sans-serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('FINISH', cx, topY - bh * 0.32 + sq + bh * 0.36);
  // pennant flags fluttering
  for (let i = 0; i <= 8; i++) {
    const fx = lerp(lx, rx, i / 8);
    const fy = topY - bh * 0.35 - Math.sin(i / 8 * Math.PI) * 60 * u;
    ctx.fillStyle = ['#ff8fb8', '#ffd166', '#54d8ff', '#7bc96f'][i % 4];
    const wave = Math.sin(animTime * 6 + i) * 18 * u;
    poly(ctx, [[fx, fy], [fx + 120 * u, fy + 34 * u + wave], [fx, fy + 78 * u]], ctx.fillStyle);
  }
}

// ---------- scene ----------

// Layered drift-trail ribbons behind the player kart, coloured by drift
// tier; a linked chain (x2+) adds a second ribbon in the banana yellow so
// the cover reads cause -> effect: chain trail in, banana preview out.
// Rainbow tier swaps the single tier colour for a striped rainbow band —
// the only place rainbow appears; sky, sea and road keep the track
// palette, so the band reads as a local highlight, not environment colour.
const RAINBOW_BAND = ['#ff5a5a', '#ff9f2e', '#ffe14d', '#7bc96f', '#54d8ff', '#b388ff'];
function drawChainDriftTrail(ctx, px, py, preview, chain, driftDir, animTime = 0) {
  const tierColor = TIERS[preview.tier - 1].color;
  ctx.lineCap = 'round';
  for (const side of [-1, 1]) {
    let layers;
    if (preview.tier === 3) {
      // Six slim stripes side by side form one band per wheel; alphas
      // stay moderate so the sunset road shows through and it does not
      // turn into a solid neon slab.
      layers = RAINBOW_BAND.map((color, i) => ({
        width: 18, alpha: 0.74, color, spread: i * 15,
      }));
      layers.push({ width: 8, alpha: 0.85, color: '#fff6e8', spread: 90 });
    } else {
      layers = [
        { width: 46, alpha: 0.20, color: tierColor, spread: 0 },
        { width: 28, alpha: 0.42, color: tierColor, spread: 16 },
        { width: 12, alpha: 0.85, color: '#fff6e8', spread: 30 },
      ];
      if (chain >= 2) layers.splice(1, 0, { width: 38, alpha: 0.40, color: ITEMS.banana.color, spread: 8 });
    }
    for (const layer of layers) {
      ctx.strokeStyle = layer.color;
      ctx.globalAlpha = layer.alpha;
      ctx.lineWidth = layer.width;
      ctx.beginPath();
      ctx.moveTo(px + side * (150 + layer.spread), py - 52);
      ctx.quadraticCurveTo(
        px + side * (225 + layer.spread) - driftDir * 70, py - 16,
        px + side * (300 + layer.spread) - driftDir * 150, py + 14,
      );
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
  // Rainbow pre-burst: coloured sparks just rising behind the rear
  // wheels, contained above the trail so nothing clips the frame edge.
  if (preview.tier === 3) {
    for (let i = 0; i < 28; i++) {
      const side = i % 2 ? 1 : -1;
      const rise = (hash(i * 17) + animTime * 0.55) % 1;
      const sx = px + side * (150 + hash(i * 7) * 200) - driftDir * rise * 90;
      const sy = py - 30 - rise * 105;
      ctx.globalAlpha = 0.95 * (1 - rise * 0.7);
      ctx.fillStyle = RAINBOW_BAND[i % RAINBOW_BAND.length];
      ctx.beginPath();
      ctx.arc(sx, sy, 4.2 + hash(i * 3) * 4.6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
}

export function renderScene(ctx, state, view) {
  const { animTime } = view;
  const pal = state.track.def.palette;
  const me = playerOf(state);
  const track = state.track;
  // Countdown camera: pulled back and up so the whole two-column grid,
  // the arch and the first item-box row are in frame; it eases forward
  // into the chase camera over the last second of the countdown.
  const pull = state.phase === 'countdown' ? clamp(state.countdown / 1.1, 0, 1) : 0;
  const camBack = PLAYER_Z + pull * 2650;
  const camZ = zOf(state, me) - camBack;
  const baseSeg = track.segments[((Math.floor(camZ / SEG_LEN) % track.segments.length) + track.segments.length) % track.segments.length];
  const basePct = (((camZ % SEG_LEN) + SEG_LEN) % SEG_LEN) / SEG_LEN;
  const playerSeg = track.segments[Math.floor(zOf(state, me) / SEG_LEN) % track.segments.length];
  const playerPct = (zOf(state, me) % SEG_LEN) / SEG_LEN;
  const playerY = lerp(playerSeg.y1, playerSeg.y2, playerPct);
  const camY = playerY + CAM_H + pull * 560;
  const camX = lerp(me.x * ROAD_W * 0.58, 560, pull);

  // First pass: project segments, accumulate curve.
  const drawn = [];
  let x = 0, dx = -(baseSeg.curve * basePct);
  let maxY = H;
  for (let n = 0; n < DRAW_SEGMENTS; n++) {
    const seg = track.segments[(baseSeg.index + n) % track.segments.length];
    const looped = seg.index < baseSeg.index;
    const camOff = looped ? track.length : 0;
    const z1 = seg.z1 + camOff - camZ, z2 = seg.z2 + camOff - camZ;
    if (z2 <= 0) { x += dx; dx += seg.curve; continue; }
    const project = (wz, wy, wx) => {
      const scale = CAM_DEPTH / Math.max(1, wz);
      return {
        scale,
        x: W / 2 + scale * (wx - camX) * (W / 2),
        y: HORIZON_Y - scale * (wy - camY) * (H / 2),
        w: scale * ROAD_W * (W / 2),
      };
    };
    const p1 = project(z1, seg.y1, x);
    const p2 = project(z2, seg.y2, x + dx);
    x += dx; dx += seg.curve;
    if (p1.y <= p2.y || p2.y >= maxY) { drawn.push({ seg, p1, p2, clip: maxY, hidden: true, curveX: x }); continue; }
    drawn.push({ seg, p1, p2, clip: maxY, hidden: false, curveX: x });
    maxY = p1.y;
  }

  drawSky(ctx, pal, track.def.id, clamp(x * 0.0016, -160, 160), animTime);

  // Road pass, far to near is wrong for painter with clip; go near->far
  // for ground bands then far->near for objects. Standard: draw segments
  // far to near using stored clip.
  for (let n = drawn.length - 1; n >= 0; n--) {
    const d = drawn[n];
    if (d.hidden) continue;
    const { seg, p1, p2 } = d;
    const alt = Math.floor(seg.index / 3) % 2 === 0;
    const fog = 1 - Math.exp(-FOG_DENSITY * (n / DRAW_SEGMENTS) * (n / DRAW_SEGMENTS) * 2.2);
    const fogged = (c) => mix(c, pal.fog, clamp(fog, 0, 0.92));
    // ground
    ctx.fillStyle = fogged(alt ? pal.groundA : pal.groundB);
    ctx.fillRect(0, p2.y, W, p1.y - p2.y + 1);
    if (track.def.id === 'sunset-coast') {
      // Sea hard against the left apron (thin sand strip between), bright
      // enough to read as water next to the warm ground, with a glitter
      // path and a foam edge so the coast reads at thumbnail size.
      const seaEdge = p1.x - p1.w * 1.30;
      if (seaEdge > 0) {
        ctx.fillStyle = fogged(alt ? '#3d6a9e' : '#38618f');
        ctx.fillRect(0, p2.y, seaEdge, p1.y - p2.y + 1);
        ctx.fillStyle = 'rgba(255,244,220,0.55)';
        ctx.fillRect(seaEdge - Math.max(1, p1.w * 0.018), p2.y, Math.max(1, p1.w * 0.018), p1.y - p2.y + 1);
        for (let gi = 0; gi < 3; gi++) {
          if (hash(seg.index * 3 + gi * 13) > 0.28) {
            ctx.fillStyle = `rgba(255,220,170,${0.55 + hash(seg.index + gi) * 0.4})`;
            const gx = hash(seg.index * 7 + gi * 29) * seaEdge * 0.88;
            ctx.fillRect(gx, lerp(p2.y, p1.y, hash(seg.index * 11 + gi)), Math.max(2, p1.w * 0.085), Math.max(1, (p1.y - p2.y) * 0.32));
          }
        }
      }
    }
    // roadside apron (sand / plaza) then rumble then asphalt
    const apron1 = p1.w * 1.22, apron2 = p2.w * 1.22;
    poly(ctx, [[p1.x - apron1, p1.y], [p1.x + apron1, p1.y], [p2.x + apron2, p2.y], [p2.x - apron2, p2.y]],
      fogged(alt ? shade(pal.groundA, 1.14) : shade(pal.groundB, 1.14)));
    const rum1 = p1.w * 1.09, rum2 = p2.w * 1.09;
    poly(ctx, [[p1.x - rum1, p1.y], [p1.x + rum1, p1.y], [p2.x + rum2, p2.y], [p2.x - rum2, p2.y]],
      fogged(alt ? pal.rumbleA : pal.rumbleB));
    poly(ctx, [[p1.x - p1.w, p1.y], [p1.x + p1.w, p1.y], [p2.x + p2.w, p2.y], [p2.x - p2.w, p2.y]],
      fogged(alt ? pal.roadA : pal.roadB));
    // asphalt speckle texture on near segments
    if (n < 26) {
      ctx.fillStyle = 'rgba(255,255,255,0.05)';
      for (let i = 0; i < 7; i++) {
        const fx = p1.x + (hash(seg.index * 31 + i) * 2 - 1) * p1.w * 0.92;
        const fy = lerp(p2.y, p1.y, hash(seg.index * 17 + i));
        ctx.fillRect(fx, fy, Math.max(1, p1.w * 0.012), Math.max(1, (p1.y - p2.y) * 0.16));
      }
    }
    // centre dashes
    if (alt) {
      const lw1 = p1.w * 0.035, lw2 = p2.w * 0.035;
      poly(ctx, [[p1.x - lw1, p1.y], [p1.x + lw1, p1.y], [p2.x + lw2, p2.y], [p2.x - lw2, p2.y]], fogged(pal.lane));
    }
    // Apex racing-line band: on a real bend, a dashed gold band hugs the
    // inside edge (the apex side classifyLine uses), so the fast line —
    // and why drifting there previews BOOST — is painted on the track
    // itself in gameplay, not added for screenshots.
    if (Math.abs(seg.curve) >= 2 && seg.index % 6 < 4) {
      const side = Math.sign(seg.curve);
      ctx.globalAlpha = 0.92;
      poly(ctx, [
        [p1.x + side * p1.w * 0.68, p1.y], [p1.x + side * p1.w * 0.98, p1.y],
        [p2.x + side * p2.w * 0.98, p2.y], [p2.x + side * p2.w * 0.68, p2.y],
      ], fogged('#ffcf5c'));
      ctx.globalAlpha = 1;
    }
    // start/finish checker strip
    if (seg.index === 0) {
      const cols = 10;
      for (let i = 0; i < cols; i++) {
        const fx1 = p1.x - p1.w + (2 * p1.w * i) / cols, fx1b = p1.x - p1.w + (2 * p1.w * (i + 1)) / cols;
        const fx2 = p2.x - p2.w + (2 * p2.w * i) / cols, fx2b = p2.x - p2.w + (2 * p2.w * (i + 1)) / cols;
        poly(ctx, [[fx1, p1.y], [fx1b, p1.y], [fx2b, p2.y], [fx2, p2.y]], i % 2 ? '#221d30' : '#fff6e8');
      }
    }
  }

  // Object pass, far to near.
  const segScreen = new Map();
  for (const d of drawn) if (!d.hidden) segScreen.set(d.seg.index, d);
  const projectWorld = (dist, lateralX) => {
    // locate segment for a racer/item distance and interpolate on screen
    const z = ((dist % track.length) + track.length) % track.length;
    const idx = Math.floor(z / SEG_LEN) % track.segments.length;
    const d = segScreen.get(idx);
    if (!d) return null;
    const pct = (z % SEG_LEN) / SEG_LEN;
    const sx = lerp(d.p1.x, d.p2.x, pct) + lateralX * lerp(d.p1.w, d.p2.w, pct);
    const sy = lerp(d.p1.y, d.p2.y, pct);
    const scale = lerp(d.p1.scale, d.p2.scale, pct);
    return { x: sx, y: sy, u: scale * (W / 2) * 0.62, clip: d.clip, idx };
  };

  for (let n = drawn.length - 1; n >= 0; n--) {
    const d = drawn[n];
    if (d.hidden) continue;
    const { seg, p1 } = d;
    ctx.save();
    ctx.beginPath(); ctx.rect(0, 0, W, d.clip); ctx.clip();
    for (const spr of seg.sprites) {
      const sx = p1.x + spr.side * spr.off * p1.w;
      drawSprite(ctx, spr.type, sx, p1.y, p1.scale * (W / 2) * 0.95, pal, animTime, spr.side);
    }
    for (const box of seg.boxes) {
      if (box.taken > 0) continue;
      drawItemBox(ctx, p1.x + box.x * p1.w, p1.y, p1.scale * (W / 2) * 0.66, animTime, seg.index);
    }
    if (seg.index === 0) drawArch(ctx, p1.x, p1.w, p1.y, p1.scale * (W / 2) * 0.62, pal, animTime);
    ctx.restore();
  }

  // Bananas + rival karts, far to near by distance from the camera (so
  // grid rows behind the player still draw during the countdown pull-back).
  const camDist = me.dist - camBack;
  const ahead = (dist) => ((dist - camDist) % track.length + track.length) % track.length;
  const entities = [];
  for (const b of state.bananas) entities.push({ kind: 'banana', dist: b.dist, x: b.x });
  for (const r of state.racers) if (!r.player) entities.push({ kind: 'kart', dist: r.dist, x: r.x, racer: r });
  entities.sort((a, b) => ahead(b.dist) - ahead(a.dist));
  for (const e of entities) {
    const rel = ahead(e.dist);
    if (rel > DRAW_SEGMENTS * SEG_LEN || rel < 70) continue;
    // Nothing far behind the player: a rival close behind the chase
    // camera would project as a screen-filling giant. The countdown
    // pull-back is the one exception (the grid row behind the player).
    let signed = ((e.dist - me.dist) % track.length + track.length) % track.length;
    if (signed > track.length / 2) signed -= track.length;
    if (signed < (pull > 0.5 ? -1250 : -350)) continue;
    const pr = projectWorld(e.dist, e.x);
    if (!pr) continue;
    ctx.save();
    ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.clip();
    if (e.kind === 'banana') drawBanana(ctx, pr.x, pr.y, pr.u * 1.5);
    else {
      const r = e.racer;
      drawKart(ctx, pr.x, pr.y, pr.u, r, {
        angle: Math.sin(animTime * 2 + r.id) * 0.02,
        boosting: r.boost > 0, animTime, spin: r.spin, nameTag: pull > 0.5 && rel < 9500, // tags identify the grid; in-race they would hide the arch/boxes
      });
    }
    ctx.restore();
  }

  // Player kart: fixed chase position, ~1/3 frame width, offset by steer.
  // During the countdown pull-back it blends to its true projected grid
  // slot (slightly enlarged, with a YOU tag) so all 8 karts read as a grid.
  const p = state.player;
  const preview = previewItem(state);
  const bounce = Math.abs(me.speed) > 100 ? Math.sin(animTime * 26) * 2.2 * (me.speed / MAX_SPEED) : 0;
  const shake = p.offroad && me.speed > 2000 ? Math.sin(animTime * 47) * 3 : 0;
  // Deep-chain focus: from chain x3 the camera eases back a touch and
  // the kart settles lower-left at about a third of frame width, so the
  // road depth, the trail band and the burst all stay in frame instead
  // of the kart blocking the middle and clipping the bottom edge. The
  // HUD slims down in the same state (see drawHUD).
  const focus = p.drifting && p.chain >= 3;
  let px = W / 2 + me.x * 225 + p.steerVisual * 18 - (focus ? 34 : 0);
  let py = H - (focus ? 88 : 30) + bounce + shake;
  let pu = focus ? 0.315 : 0.355; // focus kart ~380px wide incl. wheels
  if (pull > 0) {
    const pr = projectWorld(me.dist, me.x);
    if (pr) {
      px = lerp(px, pr.x, pull);
      py = lerp(py, pr.y, pull);
      pu = lerp(pu, Math.max(pr.u * 1.55, 0.125), pull);
    }
  }
  if (p.drifting && preview) drawChainDriftTrail(ctx, px, py, preview, p.chain, p.driftDir, animTime);
  drawKart(ctx, px, py, pu, me, {
    angle: p.drifting ? p.driftDir * 0.30 : p.steerVisual * 0.07,
    drift: p.drifting ? p.driftDir : 0,
    tier: preview ? preview.tier : 1,
    boosting: me.boost > 0 || p.burst > 0,
    animTime, spin: me.spin, nameTag: pull > 0.5,
    previewType: preview ? preview.type : null,
  });
  drawNameTags(ctx);

  // Drift preview chip above the kart.
  if (preview) {
    const item = ITEMS[preview.type];
    const bobY = Math.sin(animTime * 6) * 4;
    // Sunk low, just above the kart and under the arch banner, nudged
    // right so it clears the standings tower.
    const cy = py - 1240 * pu - 12 + bobY;
    const chipX = px + 38;
    // Cause -> effect on the chip itself: why this item, then what it is.
    const cause = preview.via === 'chain' ? `CHAIN x${p.chain}` : preview.via.toUpperCase();
    const label = `${cause} → ${item.icon} ${item.label} · ${TIERS[preview.tier - 1].name.toUpperCase()}`;
    ctx.font = '900 24px system-ui, sans-serif';
    const tw = ctx.measureText(label).width;
    ctx.shadowColor = item.color; ctx.shadowBlur = 22;
    ctx.fillStyle = 'rgba(18,13,32,0.88)';
    rr(ctx, chipX - tw / 2 - 20, cy - 26, tw + 40, 52, 26); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = item.color; ctx.lineWidth = 3;
    rr(ctx, chipX - tw / 2 - 20, cy - 26, tw + 40, 52, 26); ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(label, chipX, cy + 1);
    // charge pips under chip
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = i < preview.tier ? TIERS[i].color : 'rgba(255,255,255,0.25)';
      ctx.beginPath(); ctx.arc(chipX - 26 + i * 26, cy + 42, 8, 0, Math.PI * 2); ctx.fill();
    }
  }

  // Speed lines while bursting/boosting.
  if (me.boost > 0 || p.burst > 0) {
    ctx.strokeStyle = 'rgba(255,255,255,0.5)';
    ctx.lineWidth = 3; ctx.lineCap = 'round';
    for (let i = 0; i < 26; i++) {
      const a = hash(i * 7 + Math.floor(animTime * 14)) * Math.PI * 2;
      const r0 = 330 + hash(i * 3) * 260, r1 = r0 + 60 + hash(i) * 90;
      ctx.beginPath();
      ctx.moveTo(W / 2 + Math.cos(a) * r0 * 1.35, H / 2 + Math.sin(a) * r0 * 0.72);
      ctx.lineTo(W / 2 + Math.cos(a) * r1 * 1.35, H / 2 + Math.sin(a) * r1 * 0.72);
      ctx.stroke();
    }
  }

  // Faint vignette.
  const vg = ctx.createRadialGradient(W / 2, H / 2, H * 0.42, W / 2, H / 2, H * 0.95);
  vg.addColorStop(0, 'rgba(10,6,20,0)');
  vg.addColorStop(1, 'rgba(10,6,20,0.34)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, W, H);
}

// ---------- HUD ----------

function panel(ctx, x, y, w, h, alpha = 0.62) {
  ctx.fillStyle = `rgba(16,12,30,${alpha})`;
  rr(ctx, x, y, w, h, 16); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.lineWidth = 1.5;
  rr(ctx, x, y, w, h, 16); ctx.stroke();
}
const ordinal = (n) => n + (['th', 'st', 'nd', 'rd'][((n % 100) > 10 && (n % 100) < 14) ? 0 : Math.min(n % 10, 4)] || 'th');

// True volume, one clean strip: 2 tracks x fwd/rev, 3 items x 3 tiers.
export const VOLUME_BADGE = '4 LAYOUTS · 9 ITEM VARIANTS · 8 RACERS · 3 LAPS';
function drawVolumeBadge(ctx, cx, y, fontPx = 21) {
  ctx.font = `900 ${fontPx}px system-ui, sans-serif`;
  const tw = ctx.measureText(VOLUME_BADGE).width;
  const w = tw + 40, h = fontPx + 20;
  ctx.fillStyle = 'rgba(16,12,30,0.78)';
  rr(ctx, cx - w / 2, y, w, h, h / 2); ctx.fill();
  ctx.strokeStyle = 'rgba(255,217,232,0.55)'; ctx.lineWidth = 2;
  rr(ctx, cx - w / 2, y, w, h, h / 2); ctx.stroke();
  ctx.fillStyle = '#ffe9a8'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(VOLUME_BADGE, cx, y + h / 2 + 1);
  ctx.textBaseline = 'alphabetic';
  return w;
}

function drawStandingsTower(ctx, state, pos) {
  const me = playerOf(state);
  const order = standings(state);
  const x = 22, y = 20, w = 206, rowH = 25, headH = 46;
  panel(ctx, x, y, w, headH + order.length * rowH + 10, 0.72);
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#fff'; ctx.font = '900 32px system-ui, sans-serif';
  ctx.fillText(`P${pos}`, x + 14, y + 36);
  ctx.font = '800 17px system-ui, sans-serif'; ctx.fillStyle = 'rgba(255,255,255,0.65)';
  ctx.fillText(`/ ${state.racers.length}`, x + 14 + (pos > 9 ? 62 : 44), y + 36);
  ctx.fillStyle = '#ffe9a8'; ctx.font = '900 19px system-ui, sans-serif'; ctx.textAlign = 'right';
  ctx.fillText(`LAP ${Math.min(me.lap, LAPS)}/${LAPS}`, x + w - 12, y + 35);
  order.forEach((r, i) => {
    const ry = y + headH + i * rowH;
    if (r.player) {
      ctx.fillStyle = 'rgba(255,143,184,0.42)';
      rr(ctx, x + 6, ry + 1, w - 12, rowH - 2, 7); ctx.fill();
      ctx.strokeStyle = '#ff8fb8'; ctx.lineWidth = 1.5;
      rr(ctx, x + 6, ry + 1, w - 12, rowH - 2, 7); ctx.stroke();
    }
    ctx.textAlign = 'left';
    ctx.font = '900 16px system-ui, sans-serif';
    ctx.fillStyle = r.player ? '#fff' : 'rgba(255,255,255,0.75)';
    ctx.fillText(String(i + 1), x + 14, ry + 18);
    ctx.fillStyle = r.body;
    ctx.beginPath(); ctx.arc(x + 42, ry + 12, 8, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineWidth = 1.2; ctx.stroke();
    ctx.font = r.player ? '900 17px system-ui, sans-serif' : '700 16px system-ui, sans-serif';
    ctx.fillStyle = '#fff';
    ctx.fillText(r.player ? 'YOU' : r.name, x + 58, ry + 18);
  });
}

// Track outline for the minimap, integrated from the real segment curves
// (cached per track object), normalised into a unit box.
const minimapCache = new WeakMap();
function trackOutline(track) {
  let pts = minimapCache.get(track);
  if (pts) return pts;
  // Integrate heading from the real signed curve profile: a constant
  // base turn closes the loop, each bend's sign/strength bends the
  // outline into lobes (left-handers bulge one way, right-handers the
  // other), so the minimap shows this track's actual shape instead of a
  // generic blob. Closure error is distributed evenly; the outline is
  // rotated so segment 0 (FINISH) sits at the top, and racer dots stay
  // at their true lap positions along it.
  const n = track.segments.length;
  let heading = -Math.PI / 2, x = 0, y = 0;
  const raw = track.segments.map((seg) => {
    heading += (Math.PI * 2) / n + seg.curve * 0.0045;
    x += Math.cos(heading); y += Math.sin(heading);
    return [x, y];
  });
  const [ex, ey] = raw[n - 1];
  pts = raw.map(([px, py], i) => [px - (ex * (i + 1)) / n, py - (ey * (i + 1)) / n]);
  const cx = pts.reduce((a, p) => a + p[0], 0) / n;
  const cy = pts.reduce((a, p) => a + p[1], 0) / n;
  const rot = -Math.PI / 2 - Math.atan2(pts[0][1] - cy, pts[0][0] - cx);
  const cos = Math.cos(rot), sin = Math.sin(rot);
  pts = pts.map(([px, py]) => {
    const dx = px - cx, dy = py - cy;
    return [dx * cos - dy * sin, dx * sin + dy * cos];
  });
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const minX = Math.min(...xs), minY = Math.min(...ys);
  const scale = 1 / Math.max(Math.max(...xs) - minX, Math.max(...ys) - minY);
  const offX = (1 - (Math.max(...xs) - minX) * scale) / 2;
  const offY = (1 - (Math.max(...ys) - minY) * scale) / 2;
  pts = pts.map(([px, py]) => [offX + (px - minX) * scale, offY + (py - minY) * scale]);
  minimapCache.set(track, pts);
  return pts;
}

function drawMinimap(ctx, state, y = 124) {
  const size = 128; // <=10% of frame width
  const x = W - 22 - size;
  panel(ctx, x, y, size, size, 0.72);
  const pad = 12, inner = size - pad * 2;
  const pts = trackOutline(state.track);
  const toPx = ([fx, fy]) => [x + pad + fx * inner, y + pad + fy * inner];
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  // dark casing under a cream centreline: the outline shape stays crisp
  // against the panel at screenshot size, same panel as before
  ctx.strokeStyle = 'rgba(8,6,18,0.85)'; ctx.lineWidth = 9;
  ctx.beginPath();
  pts.forEach((p, i) => { const [qx, qy] = toPx(p); i ? ctx.lineTo(qx, qy) : ctx.moveTo(qx, qy); });
  ctx.closePath(); ctx.stroke();
  ctx.strokeStyle = '#ffe9c9'; ctx.lineWidth = 4.5;
  ctx.stroke();
  // FINISH tick at segment 0 (top of the outline): checkered bar
  const [fx, fy] = toPx(pts[0]);
  ctx.fillStyle = '#fff';
  ctx.fillRect(fx - 9, fy - 3.5, 18, 7);
  ctx.fillStyle = '#221d30';
  ctx.fillRect(fx - 9, fy - 3.5, 4.5, 7); ctx.fillRect(fx, fy - 3.5, 4.5, 7);
  ctx.strokeStyle = 'rgba(8,6,18,0.9)'; ctx.lineWidth = 1.2;
  ctx.strokeRect(fx - 9, fy - 3.5, 18, 7);
  // every racer as a dot at its real track position; YOU ringed on top
  const dot = (r) => {
    const frac = (((r.dist % state.track.length) + state.track.length) % state.track.length) / state.track.length;
    const idx = Math.floor(frac * pts.length) % pts.length;
    let [qx, qy] = toPx(pts[idx]);
    // Lateral offset across the outline from the kart's real road
    // position, so the two grid columns read as a cluster of 8 dots at
    // the start line instead of one dot hiding the other seven.
    const [ax, ay] = toPx(pts[(idx + 3) % pts.length]);
    const [bx, by] = toPx(pts[(idx - 3 + pts.length) % pts.length]);
    const tl = Math.hypot(ax - bx, ay - by) || 1;
    qx += (-(ay - by) / tl) * r.x * 11;
    qy += ((ax - bx) / tl) * r.x * 11;
    ctx.fillStyle = r.body;
    ctx.beginPath(); ctx.arc(qx, qy, r.player ? 7 : 5, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = r.player ? 2.5 : 1.2; ctx.stroke();
  };
  for (const r of state.racers) if (!r.player) dot(r);
  dot(playerOf(state));
}

export function drawHUD(ctx, state, view) {
  const me = playerOf(state);
  const p = state.player;
  const pos = positionOf(state, me);
  ctx.textBaseline = 'alphabetic';
  // Deep-chain focus HUD (chain x3+ while drifting): the frame sheds
  // everything that is not the decision — no clock panel, no volume
  // badge, no empty item slot, no RELEASE pill (that line already lives
  // in the speed/chain panel), and the standings tower collapses to a
  // single position/lap pill. What stays: choice cards, causality chip,
  // speed/chain, minimap. Outside a deep chain the full HUD returns, so
  // the badge and tower still show in ordinary racing and on the grid.
  const focus = p.drifting && p.chain >= 3;

  if (focus) {
    const label = `P${pos} · LAP ${Math.min(me.lap, LAPS)}/${LAPS}`;
    ctx.font = '900 24px system-ui, sans-serif';
    const tw = ctx.measureText(label).width;
    ctx.fillStyle = 'rgba(16,12,30,0.78)';
    rr(ctx, 22, 20, tw + 40, 48, 24); ctx.fill();
    ctx.strokeStyle = 'rgba(255,217,232,0.55)'; ctx.lineWidth = 2;
    rr(ctx, 22, 20, tw + 40, 48, 24); ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillText(label, 42, 45);
    ctx.textBaseline = 'alphabetic';
  } else {
    // top-left: live standings tower — real race order, same 8 names the
    // results screen lists, YOU row highlighted.
    drawStandingsTower(ctx, state, pos);

    // top-centre: true-volume badge strip
    drawVolumeBadge(ctx, W / 2, 20);
  }

  // top-right: race clock + progress bar with every racer as a dot
  if (!focus) {
  panel(ctx, W - 342, 20, 320, 92);
  ctx.fillStyle = '#ffd9e8'; ctx.font = '800 16px system-ui, sans-serif'; ctx.textAlign = 'left';
  ctx.fillText('TIME', W - 322, 48);
  ctx.fillStyle = '#fff'; ctx.font = '900 34px system-ui, sans-serif'; ctx.textAlign = 'right';
  ctx.fillText(formatTime(state.time), W - 42, 56);
  const barX = W - 322, barW = 280, barY = 78;
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  rr(ctx, barX, barY, barW, 12, 6); ctx.fill();
  for (let lap = 1; lap < LAPS; lap++) {
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.fillRect(barX + (barW * lap) / LAPS - 1, barY - 3, 2, 18);
  }
  ctx.fillStyle = '#fff'; ctx.font = '800 15px system-ui, sans-serif'; ctx.textAlign = 'right';
  ctx.fillText('🏁', barX + barW + 4, barY + 2);
  for (const r of state.racers) {
    const frac = clamp(r.dist / (LAPS * state.track.length), 0, 1);
    ctx.fillStyle = r.body;
    ctx.beginPath(); ctx.arc(barX + frac * barW, barY + 6, r.player ? 9 : 6.5, 0, Math.PI * 2); ctx.fill();
    if (r.player) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.5; ctx.stroke(); }
  }
  }

  // top-right: track minimap with live racer dots (slides up into the
  // clock's corner while the focus HUD has the clock hidden)
  drawMinimap(ctx, state, focus ? 20 : 124);

  // bottom-left: speed + chain counter with decay bar (state -> consequence)
  panel(ctx, 22, H - 150, 248, 128);
  const kmh = Math.round((me.speed / MAX_SPEED) * 132);
  ctx.fillStyle = '#fff'; ctx.font = '900 48px system-ui, sans-serif'; ctx.textAlign = 'left';
  ctx.fillText(String(kmh), 40, H - 92);
  ctx.font = '800 19px system-ui, sans-serif'; ctx.fillStyle = 'rgba(255,255,255,0.65)';
  ctx.fillText('km/h', 152, H - 92);
  if (p.chain > 0) {
    const hot = p.chain >= 2;
    ctx.fillStyle = hot ? '#ffe14d' : '#ffd9e8';
    ctx.font = '900 26px system-ui, sans-serif'; ctx.textAlign = 'left';
    ctx.fillText(`CHAIN x${p.chain}`, 40, H - 52);
    const frac = p.drifting ? 1 : clamp(p.chainTimer / 2.4, 0, 1);
    ctx.fillStyle = 'rgba(255,255,255,0.2)';
    rr(ctx, 168, H - 62, 86, 9, 4); ctx.fill();
    ctx.fillStyle = hot ? '#ffe14d' : '#ff8fb8';
    if (frac > 0) { rr(ctx, 168, H - 62, 86 * frac, 9, 4); ctx.fill(); }
    ctx.font = '700 14px system-ui, sans-serif'; ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.fillText(p.drifting ? (hot ? 'release to lock BANANA' : 'link another drift!') : 'drift again to link!', 40, H - 30);
  } else {
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.font = '700 15px system-ui, sans-serif'; ctx.textAlign = 'left';
    ctx.fillText('hold SHIFT + steer to drift', 40, H - 52);
    ctx.fillText('your line picks your item', 40, H - 30);
  }

  // bottom-right: numbered decision-card fan + item slot
  drawCardFan(ctx, state, view, focus);

  // centre flashes: countdown / GO / notes
  if (state.phase === 'countdown') {
    const n = Math.ceil(state.countdown);
    ctx.textAlign = 'center';
    ctx.font = '800 26px system-ui, sans-serif'; ctx.fillStyle = '#ffd9e8';
    ctx.fillText(`${state.track.def.name}${state.track.reverse ? ' Reverse' : ''} · ${LAPS} laps · 8 racers`, W / 2, 98);
    ctx.font = '900 128px system-ui, sans-serif';
    ctx.lineWidth = 14; ctx.strokeStyle = 'rgba(16,12,30,0.75)'; ctx.lineJoin = 'round';
    ctx.strokeText(String(n), W / 2, 218);
    ctx.fillStyle = n === 1 ? '#ffe14d' : '#fff';
    ctx.fillText(String(n), W / 2, 218);
  } else if (view.goFlash > 0) {
    ctx.textAlign = 'center';
    ctx.font = '900 130px system-ui, sans-serif';
    ctx.fillStyle = '#7be495';
    ctx.fillText('GO!', W / 2, H * 0.42);
  }
  if (view.banner) {
    ctx.textAlign = 'center';
    ctx.font = '900 54px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(16,12,30,0.5)';
    const tw = ctx.measureText(view.banner).width;
    rr(ctx, W / 2 - tw / 2 - 34, 128, tw + 68, 78, 20); ctx.fill();
    ctx.fillStyle = '#ffe9a8';
    ctx.fillText(view.banner, W / 2, 182);
  }
  if (p.noteTimer > 0 && p.note) {
    ctx.textAlign = 'center';
    ctx.font = '800 24px system-ui, sans-serif';
    ctx.fillStyle = '#ffb3c8';
    ctx.fillText(p.note, W / 2, H - 196);
  }
}

function drawCardFan(ctx, state, view, focus = false) {
  const me = playerOf(state);
  const p = state.player;
  const preview = previewItem(state);
  const cardW = 178, cardH = 194, gap = 12;
  const totalW = cardW * 3 + gap * 2;
  const x0 = W - totalW - 24, y0 = H - cardH - 20;

  // Label on a dark pill so it stays readable over karts / road behind
  // it. In deep-chain focus the pill goes: "release to lock BANANA" is
  // already the speed/chain panel's bottom line, so the pill is a repeat.
  if (!focus) {
  const fanLabel = p.drifting ? 'RELEASE DRIFT TO LOCK' : 'YOUR DRIFT LINE PICKS YOUR ITEM';
  ctx.font = '800 17px system-ui, sans-serif'; ctx.textAlign = 'right';
  const labelW = ctx.measureText(fanLabel).width;
  ctx.fillStyle = 'rgba(16,12,30,0.78)';
  rr(ctx, W - 26 - labelW - 16, y0 - 76, labelW + 32, 36, 18); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.lineWidth = 1.5;
  rr(ctx, W - 26 - labelW - 16, y0 - 76, labelW + 32, 36, 18); ctx.stroke();
  ctx.fillStyle = '#fff';
  ctx.fillText(fanLabel, W - 26, y0 - 51);
  }

  // Item slot: same width as the speed panel below it, label and the
  // press-E hint stacked inside so they can never overlap each other.
  // In deep-chain focus an EMPTY slot is hidden (zero information); a
  // held item still shows, since locking into a full slot matters.
  const slotX = 22, slotY = H - 150 - 108, slotW = 248, slotH = 96;
  if (!focus || me.item) panel(ctx, slotX, slotY, slotW, slotH, 0.72);
  if (me.item) {
    const item = ITEMS[me.item.type];
    ctx.textAlign = 'left';
    ctx.font = '900 42px system-ui, sans-serif';
    ctx.fillStyle = item.color;
    ctx.fillText(item.icon, slotX + 18, slotY + 58);
    ctx.font = '900 21px system-ui, sans-serif'; ctx.fillStyle = '#fff';
    ctx.fillText(`${item.label} · ${TIERS[me.item.tier - 1].name}`, slotX + 78, slotY + 42);
    ctx.font = '700 15px system-ui, sans-serif'; ctx.fillStyle = 'rgba(255,255,255,0.72)';
    ctx.fillText('press E to use', slotX + 78, slotY + 68);
  } else if (!focus) {
    ctx.textAlign = 'left';
    ctx.font = '800 16px system-ui, sans-serif'; ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.fillText('ITEM', slotX + 18, slotY + 40);
    ctx.font = '800 20px system-ui, sans-serif';
    ctx.fillText('empty', slotX + 18, slotY + 68);
    ctx.font = '700 15px system-ui, sans-serif'; ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.textAlign = 'right';
    ctx.fillText('press E to use', slotX + slotW - 16, slotY + 68);
  }

  DRIFT_CARDS.forEach((card, i) => {
    const item = ITEMS[card.item];
    // Single emphasis source: the card that will actually lock on release
    // (the chain-override BANANA card while chaining, otherwise the line
    // card) is enlarged, framed and tagged ACTIVE; the other two dim.
    // On a line card the "YOUR LINE" tag returns — now it points at the
    // same card ACTIVE does, so the two tags agree instead of fighting.
    const isPreview = preview && preview.type === card.item;
    const lift = isPreview ? 30 : 0;
    const scale = isPreview ? 1.16 : 1;
    const cx = x0 + i * (cardW + gap) + cardW / 2;
    const cy = y0 + cardH / 2 - lift;
    ctx.save();
    if (preview && !isPreview) ctx.globalAlpha = 0.55;
    ctx.translate(cx, cy);
    ctx.rotate((i - 1) * 0.045);
    ctx.scale(scale, scale);
    if (isPreview) { ctx.shadowColor = item.color; ctx.shadowBlur = 30; }
    ctx.fillStyle = isPreview ? 'rgba(34,26,58,0.96)' : 'rgba(18,14,34,0.78)';
    rr(ctx, -cardW / 2, -cardH / 2, cardW, cardH, 18); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = isPreview ? item.color : 'rgba(255,255,255,0.28)';
    ctx.lineWidth = isPreview ? 5.5 : 2;
    rr(ctx, -cardW / 2, -cardH / 2, cardW, cardH, 20); ctx.stroke();
    // number badge
    ctx.fillStyle = item.color;
    ctx.beginPath(); ctx.arc(-cardW / 2 + 29, -cardH / 2 + 29, 22, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#1c1430';
    ctx.font = '900 28px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(String(card.n), -cardW / 2 + 29, -cardH / 2 + 30);
    // ACTIVE tag on the one card that will lock
    if (isPreview) {
      ctx.fillStyle = item.color;
      ctx.font = '900 16px system-ui, sans-serif'; ctx.textAlign = 'right';
      ctx.fillText('▶ ACTIVE', cardW / 2 - 13, -cardH / 2 + 28);
      // YOUR LINE pill straddling the top edge of a line card: the line
      // you are on and the card that will lock are the same thing here.
      if (preview.via === 'inside' || preview.via === 'outside') {
        const tag = preview.via === 'inside' ? '◄ YOUR LINE' : 'YOUR LINE ►';
        ctx.font = '900 15px system-ui, sans-serif'; ctx.textAlign = 'center';
        const tw = ctx.measureText(tag).width;
        ctx.fillStyle = item.color;
        rr(ctx, -tw / 2 - 12, -cardH / 2 - 15, tw + 24, 30, 15); ctx.fill();
        ctx.fillStyle = '#1c1430'; ctx.textBaseline = 'middle';
        ctx.fillText(tag, 0, -cardH / 2 + 1);
        ctx.textBaseline = 'alphabetic';
      }
    }
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff';
    ctx.font = '900 30px system-ui, sans-serif';
    ctx.fillText(card.line, 0, -cardH / 2 + 78);
    ctx.fillStyle = item.color;
    ctx.font = '900 34px system-ui, sans-serif';
    ctx.fillText('▼', 0, -cardH / 2 + 114);
    ctx.font = '900 30px system-ui, sans-serif';
    ctx.fillText(`${item.icon} ${item.label}`, 0, -cardH / 2 + 154);
    ctx.font = '600 16px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.72)';
    ctx.fillText(card.hint, 0, cardH / 2 - 17);
    ctx.restore();
  });
  ctx.textBaseline = 'alphabetic';
}

// ---------- title & results ----------

export function drawTitle(ctx, view) {
  ctx.fillStyle = 'rgba(12,8,26,0.42)';
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.font = '900 92px system-ui, sans-serif';
  ctx.fillStyle = 'rgba(16,12,30,0.55)';
  ctx.fillText('MOCHI DRIFT CHAIN', W / 2 + 4, 148);
  const tg = ctx.createLinearGradient(0, 70, 0, 155);
  tg.addColorStop(0, '#fff3f7'); tg.addColorStop(1, '#ff8fb8');
  ctx.fillStyle = tg;
  ctx.fillText('MOCHI DRIFT CHAIN', W / 2, 144);
  ctx.font = '800 31px system-ui, sans-serif';
  ctx.fillStyle = '#ffe9a8';
  ctx.fillText('Your drift line picks your item', W / 2, 196);

  // mechanic strip: the three numbered choices
  const labels = ['1  INSIDE → » BOOST', '2  OUTSIDE → ◯ SHIELD', '3  CHAIN 2+ → 🍌 BANANA'];
  ctx.font = '900 25px system-ui, sans-serif';
  labels.forEach((label, i) => {
    const x = W / 2 + (i - 1) * 372;
    panel(ctx, x - 172, 224, 344, 54, 0.72);
    ctx.fillStyle = ['#ff9f2e', '#54d8ff', '#ffe14d'][i];
    ctx.fillText(label, x, 260);
  });

  // track select: 2 tracks x forward/reverse
  ctx.font = '800 20px system-ui, sans-serif'; ctx.fillStyle = '#ffd9e8';
  ctx.fillText('CHOOSE YOUR TRACK  ( ↑ ↓ )', W / 2, 336);
  LAYOUTS.forEach((layout, i) => {
    const y = 356 + i * 56;
    const selected = i === view.selectedLayout;
    if (selected) { ctx.shadowColor = '#ff8fb8'; ctx.shadowBlur = 24; }
    panel(ctx, W / 2 - 300, y, 600, 48, selected ? 0.92 : 0.55);
    ctx.shadowBlur = 0;
    ctx.font = selected ? '900 27px system-ui, sans-serif' : '700 24px system-ui, sans-serif';
    ctx.fillStyle = selected ? '#fff' : 'rgba(255,255,255,0.72)';
    ctx.fillText(`${selected ? '▶ ' : ''}${layout.label}`, W / 2, y + 33);
  });

  ctx.font = '700 21px system-ui, sans-serif'; ctx.fillStyle = 'rgba(255,255,255,0.88)';
  ctx.fillText('←→ / A D steer · ↑ accelerate · SHIFT drift · E use item · ENTER start', W / 2, 618);
  ctx.font = '600 18px system-ui, sans-serif'; ctx.fillStyle = 'rgba(255,255,255,0.62)';
  ctx.fillText('2 tracks · 4 layouts · 3 items x 3 drift tiers = 9 variants · 8 racers · 3 laps', W / 2, 652);
}

export function drawResults(ctx, state, view) {
  const me = playerOf(state);
  const order = standings(state);
  const pos = order.indexOf(me) + 1;
  ctx.fillStyle = 'rgba(12,8,26,0.34)';
  ctx.fillRect(0, 0, W, H);
  for (let i = 0; i < 90; i++) {
    const cx = hash(i * 31) * W, cy = hash(i * 47) * H * 0.75;
    ctx.save(); ctx.translate(cx, cy); ctx.rotate(hash(i * 13) * 3);
    ctx.fillStyle = ['#ff8fb8', '#ffd166', '#54d8ff', '#7bc96f', '#ffe14d'][i % 5];
    ctx.fillRect(-7, -3, 14, 6); ctx.restore();
  }
  panel(ctx, W / 2 - 330, 92, 660, 520, 0.9);
  ctx.textAlign = 'center';
  ctx.font = '900 64px system-ui, sans-serif';
  ctx.fillStyle = pos === 1 ? '#ffe14d' : '#fff';
  ctx.fillText(pos === 1 ? '🏆 FINISHED 1ST' : `FINISHED ${ordinal(pos).toUpperCase()}`, W / 2, 176);
  ctx.font = '700 22px system-ui, sans-serif'; ctx.fillStyle = '#ffd9e8';
  ctx.fillText(`${state.track.def.name}${state.track.reverse ? ' Reverse' : ''} · your time ${formatTime(me.finishTime)}`, W / 2, 212);

  order.forEach((r, i) => {
    const y = 252 + i * 40;
    if (r.player) {
      ctx.fillStyle = 'rgba(255,143,184,0.28)';
      rr(ctx, W / 2 - 300, y - 28, 600, 38, 10); ctx.fill();
    }
    ctx.textAlign = 'left';
    ctx.font = '900 25px system-ui, sans-serif'; ctx.fillStyle = '#fff';
    ctx.fillText(`${i + 1}.`, W / 2 - 282, y);
    ctx.fillStyle = r.body;
    ctx.beginPath(); ctx.arc(W / 2 - 216, y - 8, 12, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.fillText(r.player ? 'YOU (Mochi)' : r.name, W / 2 - 192, y);
    ctx.textAlign = 'right';
    ctx.font = '700 23px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    // One format for the whole table: absolute finish times. Racers still
    // out on track get a projected time at race pace, so the column never
    // mixes absolute times with relative gaps.
    const remaining = Math.max(0, LAPS * state.track.length - r.dist);
    const shownTime = r.finishTime != null
      ? r.finishTime
      : state.time + remaining / (MAX_SPEED * 0.9);
    ctx.fillText(formatTime(shownTime), W / 2 + 282, y);
  });
  ctx.textAlign = 'center';
  ctx.font = '800 22px system-ui, sans-serif'; ctx.fillStyle = '#ffe9a8';
  ctx.fillText('ENTER — race again', W / 2, 592);
  drawVolumeBadge(ctx, W / 2, 632, 19);
}
