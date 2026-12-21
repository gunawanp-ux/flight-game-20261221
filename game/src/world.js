// The Windvalley world: an analytic heightfield (sea and coast to the west,
// a green farming valley in the middle, a rocky canyon range to the east),
// plus every fixed feature the renderer and the collision checks share:
// runway, village, lighthouse, hangars, trees and the ring gates.

import { WORLD, MISSIONS, RING_RADIUS, clamp, smoothstep } from './config.js';

// Deterministic hash noise so the terrain, trees and village are identical
// on every load and in every screenshot.
export function hash2(x, z) {
  let h = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return h - Math.floor(h);
}
function ridgeNoise(x, z) {
  return Math.sin(x * 0.004 + Math.sin(z * 0.0031) * 2.2) * 0.55
       + Math.sin(z * 0.0053 + Math.sin(x * 0.0027) * 1.8) * 0.45;
}

// Ground height in metres at world (x, z). The runway bench is flattened,
// the coast shelves into the sea, and the east rises into canyon walls.
export function terrainHeight(x, z) {
  // Rolling valley floor with field-scale undulation.
  let h = 14 + ridgeNoise(x, z) * 16 + Math.sin(x * 0.0016) * Math.cos(z * 0.0013) * 22;

  // Eastern range: a wall of rock with a canyon notch carved along z.
  const east = smoothstep(420, 1500, x);
  const canyon = Math.exp(-Math.pow((z - 2100) / 1500, 2)) * 0.45
               + Math.exp(-Math.pow((z - 3300) / 900, 2)) * 0.3;
  h += east * (300 + ridgeNoise(x * 1.7, z * 1.7) * 150) * (1 - canyon * smoothstep(700, 1200, x));

  // Northern and southern headlands close the valley in.
  h += smoothstep(3100, 4600, z) * 240;
  h += smoothstep(-1500, -2900, z) * 200;

  // Western coast shelves down under the sea.
  const coast = smoothstep(-520, -1150, x);
  h = h * (1 - coast) + (-26 - smoothstep(-1150, -2200, x) * 30) * coast;

  // Flatten the airfield bench around the runway and apron.
  const dx = Math.max(0, Math.abs(x - WORLD.runway.x) - 130);
  const dz = Math.max(0, Math.abs(z - WORLD.runway.z) - 520);
  const bench = 1 - smoothstep(0, 420, Math.hypot(dx, dz));
  h = h * (1 - bench) + 12 * bench;
  return h;
}

export function isWater(x, z) { return terrainHeight(x, z) < 1.5; }

// Colour of one terrain quad, chosen by height, slope and a field checker
// on the valley floor so the ground reads as farmland from the air.
export function terrainColor(x, z, h, slope) {
  if (h < 1.5) return [38, 110, 168];                       // sea
  if (h < 6) return [232, 214, 160];                        // sand shore
  if (slope > 0.85) return h > 330 ? [238, 242, 248] : [128, 116, 104]; // rock / snow
  if (h > 300) return [150, 148, 142];
  if (h > 235) return [132, 130, 104];                      // dry high scrub and scree
  if (h > 190) return [104, 128, 84];                       // high pasture
  if (h > 95) return [86, 138, 74];                         // hill grass
  const field = (Math.floor(x / 210) + Math.floor(z / 210)) % 3;
  if (field === 0) return [96, 166, 72];                    // meadow
  if (field === 1) return [140, 186, 78];                    // young crop
  return [196, 178, 92];                                    // ripe wheat
}

// True when (x, z) is on the runway strip itself, for landing judgement.
export function onRunway(x, z) {
  return Math.abs(x - WORLD.runway.x) <= WORLD.runway.width / 2
      && Math.abs(z - WORLD.runway.z) <= WORLD.runway.length / 2;
}

// Ring gates for a mission, each with the unit normal the pilot must cross.
export function buildRings(missionIndex) {
  const pts = MISSIONS[missionIndex].rings;
  return pts.map(([x, y, z], i) => {
    const prev = i === 0 ? [0, 130, 0] : pts[i - 1];
    const next = i === pts.length - 1 ? [0, 130, 300] : pts[i + 1];
    let nx = next[0] - prev[0], nz = next[2] - prev[2];
    const len = Math.hypot(nx, nz) || 1;
    nx /= len; nz /= len;
    return { x, y, z, nx, nz, radius: RING_RADIUS, passed: false, index: i };
  });
}

// Fixed scenery, placed once. Trees and houses only where the ground suits
// them; the renderer culls by distance each frame.
export function buildScenery() {
  const trees = [];
  for (let i = 0; i < 2600; i++) {
    const x = -650 + hash2(i, 7) * 2100;
    const z = -1400 + hash2(i, 13) * 5200;
    const h = terrainHeight(x, z);
    if (h < 8 || h > 240) continue;
    if (Math.abs(x) < 170 && Math.abs(z) < 620) continue;    // keep the strip clear
    if (hash2(i, 29) > 0.62 && h < 90) continue;             // fields stay open
    trees.push({ x, z, h, size: 9 + hash2(i, 41) * 8, tone: hash2(i, 53) });
  }
  const houses = [];
  // Fishing village on the coast north-west of the strip.
  for (let i = 0; i < 46; i++) {
    const x = -560 + hash2(i, 61) * 300;
    const z = 1250 + hash2(i, 67) * 620;
    const h = terrainHeight(x, z);
    if (h < 5) continue;
    houses.push({ x, z, h, w: 16 + hash2(i, 71) * 12, d: 14 + hash2(i, 73) * 10,
                  roof: hash2(i, 79), rot: hash2(i, 83) * Math.PI });
  }
  // Farmsteads scattered through the valley fields.
  for (let i = 0; i < 26; i++) {
    const x = -420 + hash2(i, 89) * 900;
    const z = -900 + hash2(i, 97) * 4200;
    const h = terrainHeight(x, z);
    if (h < 8 || h > 80 || (Math.abs(x) < 200 && Math.abs(z) < 700)) continue;
    houses.push({ x, z, h, w: 20, d: 15, roof: hash2(i, 101), rot: hash2(i, 103) * Math.PI });
  }
  const clouds = [];
  for (let i = 0; i < 64; i++) {
    clouds.push({
      x: -2600 + hash2(i, 107) * 5600,
      y: WORLD.cloudBase + hash2(i, 109) * 190,
      z: -2200 + hash2(i, 113) * 7600,
      r: 85 + hash2(i, 127) * 140,
      puffs: 4 + Math.floor(hash2(i, 131) * 4),
      seed: i * 17.3,
    });
  }
  return {
    trees, houses, clouds,
    hangars: [
      { x: 120, z: -180, w: 64, d: 44, h: 20 },
      { x: 128, z: -80, w: 52, d: 38, h: 17 },
      { x: -118, z: 240, w: 46, d: 34, h: 15 },
    ],
    tower: { x: 96, z: 60 },
    lighthouse: { x: -1010, z: 2880 },
    windsock: { x: 58, z: -330 },
  };
}

export const SCENERY = buildScenery();
export { clamp };
