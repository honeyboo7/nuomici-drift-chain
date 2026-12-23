// Mochi Drift Chain — static game data.
// True volume: 2 tracks x (forward + reverse) = 4 layouts,
// 3 item types x 3 drift tiers = 9 item variants, 8 racers, 3 laps.

export const LAPS = 3;
export const RACER_COUNT = 8;

// Drift charge thresholds (seconds of held drift) for each tier.
export const TIERS = [
  { id: 1, name: 'Spark',   chargeAt: 0.0, color: '#7dd7ff' },
  { id: 2, name: 'Flame',   chargeAt: 0.9, color: '#ffb347' },
  { id: 3, name: 'Rainbow', chargeAt: 1.9, color: '#ff7ad9' },
];

// The 9 real item variants. Magnitudes genuinely differ per tier:
//  boost  -> top-speed multiplier + seconds of surge
//  shield -> seconds of bubble (blocks exactly one spin)
//  banana -> seconds the peel stays armed on the track
export const ITEMS = {
  boost: {
    label: 'BOOST', icon: '»', color: '#ff9f2e',
    tiers: [
      { mult: 1.22, seconds: 1.1 },
      { mult: 1.38, seconds: 1.8 },
      { mult: 1.58, seconds: 2.7 },
    ],
  },
  shield: {
    label: 'SHIELD', icon: '◯', color: '#54d8ff',
    tiers: [
      { seconds: 4 },
      { seconds: 7 },
      { seconds: 11 },
    ],
  },
  banana: {
    label: 'BANANA', icon: '🍌', color: '#ffe14d',
    tiers: [
      { seconds: 14 },
      { seconds: 24 },
      { seconds: 40 },
    ],
  },
};

// How a drift becomes an item. Card order matches the HUD fan.
export const DRIFT_CARDS = [
  { n: 1, line: 'INSIDE',  item: 'boost',  hint: 'hug the apex' },
  { n: 2, line: 'OUTSIDE', item: 'shield', hint: 'ride the wide line' },
  { n: 3, line: 'CHAIN 2+', item: 'banana', hint: 'link 2+ drifts' },
];

export const RACERS = [
  { name: 'YOU',    body: '#ff8fb8', helmet: '#fff3f7', player: true },
  { name: 'Pudding', body: '#ffd166', helmet: '#8a5a2b' },
  { name: 'Matcha',  body: '#7bc96f', helmet: '#1f4d2e' },
  { name: 'Soda',    body: '#4dc3ff', helmet: '#103a5c' },
  { name: 'Taro',    body: '#b388ff', helmet: '#3d2466' },
  { name: 'Mango',   body: '#ff9f43', helmet: '#6e3405' },
  { name: 'Sesame',  body: '#5a5a6e', helmet: '#f2f2f2' },
  { name: 'Berry',   body: '#e5484d', helmet: '#5c1014' },
];

// Track sections: [enter, hold, leave, curve, hill]
// curve > 0 bends right, hill > 0 climbs (in world units over the section).
export const TRACKS = [
  {
    id: 'sunset-coast',
    name: 'Sunset Coast',
    tagline: 'Sea breeze, long sweepers',
    palette: {
      skyTop: '#3a4a8c', skyMid: '#e56b8c', skyLow: '#ffb36b',
      sun: '#fff3b0', hillsFar: '#7a5a8c', hillsNear: '#4c3a63',
      groundA: '#c08a5c', groundB: '#b9855a',
      roadA: '#4a4453', roadB: '#443e4d',
      rumbleA: '#f4f1ea', rumbleB: '#e5484d',
      lane: '#ffe9c9', fog: '#f2a56b',
    },
    decor: ['palm', 'grandstand', 'rock', 'banner', 'palm', 'sign', 'palm', 'rock'],
    sections: [
      [25, 25, 25, 0, 0],
      [30, 30, 30, 2, 600],
      [25, 25, 25, 0, -600],
      [35, 35, 35, -3, 900],
      [20, 20, 20, 0, 0],
      [30, 30, 30, 4, -900],
      [25, 25, 25, -2, 500],
      [30, 30, 30, 0, -500],
      [35, 35, 35, 3, 0],
      [25, 25, 25, -4, 700],
      [30, 30, 30, 0, -700],
      [30, 30, 30, -2, 0],
    ],
  },
  {
    id: 'neon-night-market',
    name: 'Neon Night Market',
    tagline: 'Lanterns, stalls, tight corners',
    palette: {
      skyTop: '#0d1030', skyMid: '#2a1e5c', skyLow: '#6e2a6e',
      sun: '#f6f1ff', hillsFar: '#241a4a', hillsNear: '#180f38',
      groundA: '#372d52', groundB: '#322a4a',
      roadA: '#443d63', roadB: '#3e3759',
      rumbleA: '#ffd166', rumbleB: '#7a2a8c',
      lane: '#9be7ff', fog: '#3a2a6e',
    },
    decor: ['lantern', 'stall', 'banner', 'neon', 'stall', 'lantern', 'banner'],
    sections: [
      [20, 20, 20, 0, 0],
      [25, 25, 25, -4, 400],
      [20, 20, 20, 4, -400],
      [30, 30, 30, 0, 800],
      [25, 25, 25, 5, -800],
      [20, 20, 20, -3, 0],
      [30, 30, 30, 0, 600],
      [25, 25, 25, -5, -600],
      [20, 20, 20, 3, 0],
      [30, 30, 30, -2, 500],
      [25, 25, 25, 0, -500],
      [25, 25, 25, 4, 0],
    ],
  },
];

export const LAYOUTS = TRACKS.flatMap((t) => [
  { trackId: t.id, reverse: false, label: t.name },
  { trackId: t.id, reverse: true, label: `${t.name} Reverse` },
]);
