// Windvalley Run: shared tuning constants and the three sortie definitions.
// Every number the flight model, renderer and HUD agree on lives here, so a
// balance change is one edit instead of a hunt through the modules.

export const WORLD = {
  seaLevel: 0,
  coastX: -760,          // shoreline: open water west of this line
  runway: { x: 0, z: 0, length: 760, width: 48, heading: 0 }, // heading 0 = north (+z)
  terrainStep: 105,      // metres between heightfield vertices
  terrainRadius: 1750,   // how far the drawn ground reaches from the camera
  cloudBase: 485,
  ceiling: 900,
};

export const PLANE = {
  stallSpeed: 24,        // m/s: below this the wing stops holding the nose up
  cruiseSpeed: 58,
  maxSpeed: 96,
  maxThrottle: 1,
  pitchRate: 0.85,       // rad/s at full elevator
  rollRate: 2.1,         // rad/s at full aileron
  maxBank: 1.15,         // rad, about 66 degrees
  turnGain: 0.62,        // heading change per radian of bank, scaled by speed
  fuelBurn: 0.55,        // percent per second at full throttle
  startFuel: 100,
};

export const SCORE = {
  ring: 500,
  ringCenterBonus: 250,  // threading the middle third of a ring
  lowPassBonus: 150,     // clearing a ring below 60 m over the ground
  landing: 1500,
  smoothLanding: 1000,  // touchdown sink rate under 1.5 m/s
  timeBonusPerSecond: 12,
};

// A sortie is a list of ring gates plus how it ends. Ring coordinates are
// [x, altitude, z] in metres; the gate faces along the course direction.
export const MISSIONS = [
  {
    id: 'valley',
    name: 'Valley Ring Run',
    brief: 'Thread 8 gates down the green valley and over the coast, then land back at Windvalley strip.',
    timeLimit: 240,
    finish: 'land',
    rings: [
      [0, 150, 700], [180, 170, 1250], [420, 210, 1750], [180, 190, 2350],
      [-220, 160, 2700], [-620, 140, 2350], [-780, 120, 1650], [-420, 150, 950],
    ],
  },
  {
    id: 'canyon',
    name: 'Canyon Dash',
    brief: 'Low and fast: 8 gates through the eastern canyon. Rock walls do not forgive a wide turn.',
    timeLimit: 210,
    finish: 'land',
    rings: [
      [350, 190, 650], [820, 300, 1150], [1150, 360, 1750], [980, 330, 2400],
      [1250, 390, 3050], [820, 300, 3500], [300, 200, 3200], [-60, 160, 2400],
    ],
  },
  {
    id: 'mail',
    name: 'Coastal Mail Run',
    brief: 'Carry the mail sack north over the fishing village, round the lighthouse and bring her home.',
    timeLimit: 300,
    finish: 'land',
    rings: [
      [-150, 140, 900], [-520, 120, 1500], [-950, 110, 2150], [-1150, 130, 2900],
      [-700, 170, 3450], [-150, 210, 3600], [350, 200, 2900], [220, 160, 1900],
      [-80, 150, 1150],
    ],
  },
];

export const RING_RADIUS = 30;

export function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
export function lerp(a, b, t) { return a + (b - a) * t; }
export function smoothstep(a, b, v) {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}
// Shortest signed angle from a to b, in (-pi, pi].
export function angleDelta(a, b) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}
export function formatTime(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}
export function headingDegrees(heading) {
  return ((Math.round(heading * 180 / Math.PI) % 360) + 360) % 360;
}
