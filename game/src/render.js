// Renderer: a small software 3D pipeline on Canvas 2D. World polygons are
// projected through a chase camera, depth-sorted and painted far to near
// with distance haze. It draws the heightfield terrain, sea and coast, the
// runway and airfield buildings, village, lighthouse, trees, clouds, the
// ring gates and the player's aircraft as a shaded polygon model.

import { WORLD, clamp, lerp } from './config.js';
import { terrainHeight, terrainColor, SCENERY, hash2 } from './world.js';

const SUN_DIR = normalize([-0.55, 0.72, 0.42]);
const HAZE = [188, 218, 240];

function normalize(v) {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}
function cross(a, b) {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }

// Orientation basis for a heading/pitch/bank triple. Heading 0 faces north
// (+z), positive bank drops the right wing.
export function orientationBasis(heading, pitch, bank) {
  const cp = Math.cos(pitch);
  const fwd = [Math.sin(heading) * cp, Math.sin(pitch), Math.cos(heading) * cp];
  const right0 = [Math.cos(heading), 0, -Math.sin(heading)];
  const up0 = cross(fwd, right0);
  const cb = Math.cos(bank), sb = Math.sin(bank);
  const right = right0.map((v, i) => v * cb - up0[i] * sb);
  const up = up0.map((v, i) => v * cb + right0[i] * sb);
  return { fwd, right, up };
}

// Chase camera: behind and above the aircraft, rolled by a little over half
// the bank so turns feel banked without the horizon spinning away.
export function makeCamera(plane, width, height) {
  const basis = orientationBasis(plane.heading, plane.pitch, plane.bank);
  const pos = [
    plane.x - basis.fwd[0] * 40,
    plane.y - basis.fwd[1] * 40 + 12.5,
    plane.z - basis.fwd[2] * 40,
  ];
  const lookTarget = [
    plane.x + basis.fwd[0] * 85,
    plane.y + basis.fwd[1] * 85 - 4,
    plane.z + basis.fwd[2] * 85,
  ];
  const look = normalize(lookTarget.map((v, i) => v - pos[i]));
  const right0 = normalize(cross([0, 1, 0], look));
  const up0 = cross(look, right0);
  const roll = plane.bank * 0.55;
  const cr = Math.cos(roll), sr = Math.sin(roll);
  const right = right0.map((v, i) => v * cr - up0[i] * sr);
  const up = up0.map((v, i) => v * cr + right0[i] * sr);
  const focal = (height / 2) / Math.tan(0.53);
  return {
    pos, look, right, up, focal, width, height, planeBasis: basis,
    project(x, y, z) {
      const d = [x - pos[0], y - pos[1], z - pos[2]];
      const cz = dot(d, look);
      if (cz < 1.2) return null;
      return {
        x: width / 2 + dot(d, right) / cz * focal,
        y: height / 2 - dot(d, up) / cz * focal,
        depth: cz,
      };
    },
  };
}

function shade(color, amount, depth) {
  const fog = 1 - Math.exp(-depth / 2800);
  const r = clamp(color[0] * amount, 0, 255), g = clamp(color[1] * amount, 0, 255), b = clamp(color[2] * amount, 0, 255);
  return 'rgb(' + Math.round(lerp(r, HAZE[0], fog)) + ',' + Math.round(lerp(g, HAZE[1], fog)) + ',' + Math.round(lerp(b, HAZE[2], fog)) + ')';
}

// Collects projected polygons for one frame, then paints them far to near.
class Painter {
  constructor(camera) { this.cam = camera; this.items = []; }
  // pts: world [x,y,z] list. color: [r,g,b]. opts: alpha, flat (skip sun shade), stroke
  poly(pts, color, opts = {}) {
    const screen = [];
    let depth = 0;
    for (const p of pts) {
      const s = this.cam.project(p[0], p[1], p[2]);
      if (!s) return;
      screen.push(s); depth += s.depth;
    }
    depth /= pts.length;
    if (depth > 5200) return;
    let light = 1;
    if (!opts.flat && pts.length >= 3) {
      const u = pts[1].map((v, i) => v - pts[0][i]);
      const v = pts[2].map((w, i) => w - pts[0][i]);
      const n = normalize(cross(u, v));
      light = 0.62 + 0.5 * Math.abs(dot(n, SUN_DIR));
    }
    this.items.push({ depth, screen, fill: shade(color, light, depth), alpha: opts.alpha ?? 1, stroke: opts.stroke });
  }
  // Screen-space billboard centred on a world point (clouds, glows, lights).
  billboard(x, y, z, radiusWorld, draw) {
    const s = this.cam.project(x, y, z);
    if (!s || s.depth > 5200) return;
    const r = radiusWorld / s.depth * this.cam.focal;
    if (r < 0.6 || s.x < -r * 2 || s.x > this.cam.width + r * 2 || s.y < -r * 2 || s.y > this.cam.height + r * 2) return;
    this.items.push({ depth: s.depth, billboard: { x: s.x, y: s.y, r, draw } });
  }
  paint(ctx) {
    this.items.sort((a, b) => b.depth - a.depth);
    for (const item of this.items) {
      if (item.billboard) {
        const b = item.billboard;
        b.draw(ctx, b.x, b.y, b.r, item.depth);
        continue;
      }
      ctx.globalAlpha = item.alpha;
      ctx.beginPath();
      ctx.moveTo(item.screen[0].x, item.screen[0].y);
      for (let i = 1; i < item.screen.length; i++) ctx.lineTo(item.screen[i].x, item.screen[i].y);
      ctx.closePath();
      ctx.fillStyle = item.fill;
      ctx.fill();
      if (item.stroke) { ctx.strokeStyle = item.stroke; ctx.lineWidth = 1; ctx.stroke(); }
    }
    ctx.globalAlpha = 1;
  }
}

function drawSky(ctx, cam, plane, time) {
  const horizonDir = [Math.sin(plane.heading), 0, Math.cos(plane.heading)];
  const cy = dot(horizonDir, cam.up), cz = dot(horizonDir, cam.look);
  const horizonY = cam.height / 2 - (cy / Math.max(0.2, cz)) * cam.focal;
  const grad = ctx.createLinearGradient(0, 0, 0, Math.max(60, horizonY + 80));
  grad.addColorStop(0, '#2e6fd8');
  grad.addColorStop(0.55, '#6fb2ec');
  grad.addColorStop(1, '#cfe9f7');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, cam.width, cam.height);

  // Sun with a soft glow, placed by its true direction.
  const sun = cam.project(cam.pos[0] + SUN_DIR[0] * 4000, cam.pos[1] + SUN_DIR[1] * 4000, cam.pos[2] + SUN_DIR[2] * 4000);
  if (sun) {
    const glow = ctx.createRadialGradient(sun.x, sun.y, 4, sun.x, sun.y, 190);
    glow.addColorStop(0, 'rgba(255,246,200,0.95)');
    glow.addColorStop(0.18, 'rgba(255,236,170,0.55)');
    glow.addColorStop(1, 'rgba(255,236,170,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(sun.x - 190, sun.y - 190, 380, 380);
    ctx.fillStyle = '#fff8dc';
    ctx.beginPath(); ctx.arc(sun.x, sun.y, 26, 0, Math.PI * 2); ctx.fill();
  }

  // Two silhouette ranges on the horizon, sliding with heading parallax.
  for (const [amp, base, color, par] of [[104, 18, 'rgba(96,128,168,0.38)', 2.6], [66, 6, 'rgba(74,110,140,0.55)', 4.2]]) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(-4, horizonY + 4);
    for (let sx = -4; sx <= cam.width + 16; sx += 16) {
      const a = plane.heading + (sx - cam.width / 2) / cam.focal;
      const hgt = base + amp * (0.35 + 0.65 * Math.abs(Math.sin(a * par + Math.sin(a * 7.3) * 1.7)));
      ctx.lineTo(sx, horizonY - hgt + Math.sin(time * 0) );
    }
    ctx.lineTo(cam.width + 4, horizonY + 4);
    ctx.closePath();
    ctx.fill();
  }
  return horizonY;
}

function drawTerrain(painter, cam, time) {
  const step = WORLD.terrainStep, radius = WORLD.terrainRadius;
  const cx = Math.round(cam.pos[0] / step) * step;
  const cz = Math.round(cam.pos[2] / step) * step;
  const n = Math.ceil(radius / step);
  // Cache vertex heights for this frame's grid.
  const heights = new Map();
  const heightAt = (gx, gz) => {
    const key = gx + ',' + gz;
    let h = heights.get(key);
    if (h === undefined) { h = terrainHeight(gx, gz); heights.set(key, h); }
    return h;
  };
  for (let i = -n; i < n; i++) {
    for (let j = -n; j < n; j++) {
      const x = cx + i * step, z = cz + j * step;
      const dx = x + step / 2 - cam.pos[0], dz = z + step / 2 - cam.pos[2];
      if (dx * dx + dz * dz > radius * radius) continue;
      const h00 = heightAt(x, z), h10 = heightAt(x + step, z);
      const h11 = heightAt(x + step, z + step), h01 = heightAt(x, z + step);
      const hMid = (h00 + h10 + h11 + h01) / 4;
      const slope = Math.max(Math.abs(h10 - h00), Math.abs(h01 - h00), Math.abs(h11 - h10)) / step;
      let color = terrainColor(x + step / 2, z + step / 2, hMid, slope);
      if (hMid < 1.5) {
        // Sea shimmer: each quad breathes a little out of phase.
        const shimmer = 0.99 + 0.02 * Math.sin(time * 1.4 + hash2(x, z) * 19);
        color = [color[0] * shimmer, color[1] * shimmer, color[2] * (2 - shimmer)];
      }
      painter.poly(
        [[x, h00, z], [x + step, h10, z], [x + step, h11, z + step], [x, h01, z + step]],
        color, { flat: hMid < 1.5 });
    }
  }
}

// Flat ground quad that hugs the bench height, used for apron and roads.
function groundQuad(painter, x1, z1, x2, z2, width, color, lift = 0.35) {
  const dx = x2 - x1, dz = z2 - z1, len = Math.hypot(dx, dz) || 1;
  const px = -dz / len * width / 2, pz = dx / len * width / 2;
  const y = (x, z) => terrainHeight(x, z) + lift;
  painter.poly([
    [x1 + px, y(x1 + px, z1 + pz), z1 + pz], [x1 - px, y(x1 - px, z1 - pz), z1 - pz],
    [x2 - px, y(x2 - px, z2 - pz), z2 - pz], [x2 + px, y(x2 + px, z2 + pz), z2 + pz],
  ], color, { flat: true });
}

function drawRunway(painter, time) {
  const { x, z, length, width } = WORLD.runway;
  const y = 12.4, half = length / 2, hw = width / 2;
  // Apron and taxiway first, then the strip itself.
  painter.poly([[x + hw, y - 0.1, z - 260], [x + 190, y - 0.1, z - 260], [x + 190, y - 0.1, z + 140], [x + hw, y - 0.1, z + 140]], [112, 116, 120], { flat: true });
  painter.poly([[x - hw, y, z - half], [x + hw, y, z - half], [x + hw, y, z + half], [x - hw, y, z + half]], [64, 68, 74], { flat: true });
  // Edge lines and threshold piano keys at both ends.
  for (const side of [-1, 1]) {
    painter.poly([[x + side * (hw - 2), y + 0.15, z - half], [x + side * hw, y + 0.15, z - half],
                  [x + side * hw, y + 0.15, z + half], [x + side * (hw - 2), y + 0.15, z + half]], [240, 242, 244], { flat: true });
  }
  for (const end of [-1, 1]) {
    for (let i = 0; i < 6; i++) {
      const kx = x - hw + 5 + i * ((width - 10) / 6);
      painter.poly([[kx, y + 0.15, z + end * (half - 34)], [kx + 4.4, y + 0.15, z + end * (half - 34)],
                    [kx + 4.4, y + 0.15, z + end * (half - 8)], [kx, y + 0.15, z + end * (half - 8)]], [240, 242, 244], { flat: true });
    }
  }
  // Centreline dashes.
  for (let d = -half + 60; d < half - 40; d += 64) {
    painter.poly([[x - 1.1, y + 0.15, z + d], [x + 1.1, y + 0.15, z + d],
                  [x + 1.1, y + 0.15, z + d + 34], [x - 1.1, y + 0.15, z + d + 34]], [246, 220, 120], { flat: true });
  }
  // Edge lights, gently pulsing so the strip reads from far away.
  const pulse = 0.65 + 0.35 * Math.sin(time * 3.2);
  for (let d = -half; d <= half; d += 76) {
    for (const side of [-1, 1]) {
      painter.billboard(x + side * (hw + 3), y + 1.6, z + d, 2.6, (ctx, sx, sy, r) => {
        ctx.fillStyle = 'rgba(255,214,110,' + pulse.toFixed(2) + ')';
        ctx.beginPath(); ctx.arc(sx, sy, Math.max(1.4, r), 0, Math.PI * 2); ctx.fill();
      });
    }
  }
  // Coast road from the village to the airfield gate.
  const road = [[-470, 1500], [-360, 1080], [-230, 720], [-120, 430], [40, 250], [120, 60]];
  for (let i = 0; i < road.length - 1; i++) {
    groundQuad(painter, road[i][0], road[i][1], road[i + 1][0], road[i + 1][1], 13, [104, 102, 98]);
  }
}

function box(painter, cx, cy, cz, w, h, d, rot, colors) {
  const c = Math.cos(rot), s = Math.sin(rot);
  const corner = (lx, ly, lz) => [cx + lx * c + lz * s, cy + ly, cz - lx * s + lz * c];
  const hw = w / 2, hd = d / 2;
  const faces = [
    [[-hw, 0, -hd], [hw, 0, -hd], [hw, h, -hd], [-hw, h, -hd]],
    [[hw, 0, hd], [-hw, 0, hd], [-hw, h, hd], [hw, h, hd]],
    [[-hw, 0, hd], [-hw, 0, -hd], [-hw, h, -hd], [-hw, h, hd]],
    [[hw, 0, -hd], [hw, 0, hd], [hw, h, hd], [hw, h, -hd]],
    [[-hw, h, -hd], [hw, h, -hd], [hw, h, hd], [-hw, h, hd]],
  ];
  faces.forEach((face, i) => {
    painter.poly(face.map(([lx, ly, lz]) => corner(lx, ly, lz)), colors[i === 4 ? 1 : 0]);
  });
  return corner;
}

function drawBuildings(painter, cam, time) {
  for (const hangar of SCENERY.hangars) {
    const corner = box(painter, hangar.x, 12, hangar.z, hangar.w, hangar.h * 0.62, hangar.d, 0,
      [[96, 122, 134], [70, 92, 104]]);
    // Curved roof: three slabs leaning over the top.
    const hw = hangar.w / 2, hd = hangar.d / 2, top = hangar.h * 0.62;
    for (const [x1, y1, x2, y2] of [[-hw, top, -hw * 0.4, hangar.h], [-hw * 0.4, hangar.h, hw * 0.4, hangar.h], [hw * 0.4, hangar.h, hw, top]]) {
      painter.poly([corner(x1, y1, -hd), corner(x2, y2, -hd), corner(x2, y2, hd), corner(x1, y1, hd)], [58, 84, 96]);
    }
    // Big sliding door facing the apron.
    painter.poly([corner(-hw * 0.7, 0, -hd - 0.3), corner(hw * 0.7, 0, -hd - 0.3),
                  corner(hw * 0.7, top * 0.9, -hd - 0.3), corner(-hw * 0.7, top * 0.9, -hd - 0.3)], [44, 58, 66], { flat: true });
  }
  // Control tower with a glass cab and a rotating beacon.
  const t = SCENERY.tower;
  box(painter, t.x, 12, t.z, 13, 30, 13, 0, [[228, 224, 210], [200, 196, 182]]);
  box(painter, t.x, 42, t.z, 19, 8, 19, 0, [[38, 74, 96], [30, 58, 78]]);
  box(painter, t.x, 50, t.z, 21, 2.4, 21, 0, [[70, 78, 86], [70, 78, 86]]);
  const beacon = 0.5 + 0.5 * Math.sin(time * 4.4);
  painter.billboard(t.x, 55, t.z, 4.5, (ctx, sx, sy, r) => {
    ctx.fillStyle = 'rgba(120,255,170,' + (0.35 + beacon * 0.6).toFixed(2) + ')';
    ctx.beginPath(); ctx.arc(sx, sy, Math.max(1.6, r), 0, Math.PI * 2); ctx.fill();
  });

  // Village and farm houses with pitched roofs.
  for (const house of SCENERY.houses) {
    const dx = house.x - cam.pos[0], dz = house.z - cam.pos[2];
    if (dx * dx + dz * dz > 1900 * 1900) continue;
    const wallH = 8 + house.roof * 4;
    const corner = box(painter, house.x, house.h, house.z, house.w, wallH, house.d, house.rot,
      [[238, 230, 214], [210, 200, 182]]);
    const hw = house.w / 2 + 1.6, hd = house.d / 2 + 1.6, ridge = wallH + 5.5;
    const roofColor = house.roof > 0.5 ? [172, 84, 60] : [96, 104, 118];
    painter.poly([corner(-hw, wallH, -hd), corner(hw, wallH, -hd), corner(hw, ridge, 0), corner(-hw, ridge, 0)], roofColor);
    painter.poly([corner(hw, wallH, hd), corner(-hw, wallH, hd), corner(-hw, ridge, 0), corner(hw, ridge, 0)], roofColor);
  }

  // Lighthouse on the northern point, red and white bands, lamp sweeping.
  const lh = SCENERY.lighthouse;
  const baseY = Math.max(2, terrainHeight(lh.x, lh.z));
  const bands = 5, bandH = 11;
  for (let b = 0; b < bands; b++) {
    const r1 = 10 - b * 0.9, r2 = 10 - (b + 1) * 0.9;
    const color = b % 2 === 0 ? [226, 232, 236] : [198, 52, 48];
    for (let sIdx = 0; sIdx < 8; sIdx++) {
      const a1 = sIdx / 8 * Math.PI * 2, a2 = (sIdx + 1) / 8 * Math.PI * 2;
      painter.poly([
        [lh.x + Math.cos(a1) * r1, baseY + b * bandH, lh.z + Math.sin(a1) * r1],
        [lh.x + Math.cos(a2) * r1, baseY + b * bandH, lh.z + Math.sin(a2) * r1],
        [lh.x + Math.cos(a2) * r2, baseY + (b + 1) * bandH, lh.z + Math.sin(a2) * r2],
        [lh.x + Math.cos(a1) * r2, baseY + (b + 1) * bandH, lh.z + Math.sin(a1) * r2],
      ], color);
    }
  }
  painter.billboard(lh.x, baseY + bands * bandH + 5, lh.z, 5, (ctx, sx, sy, r) => {
    const g = ctx.createRadialGradient(sx, sy, 1, sx, sy, Math.max(4, r * 2.6));
    g.addColorStop(0, 'rgba(255,244,190,0.95)');
    g.addColorStop(1, 'rgba(255,244,190,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(sx, sy, Math.max(4, r * 2.6), 0, Math.PI * 2); ctx.fill();
  });

  // Windsock: pole plus an orange cone streaming in the valley breeze.
  const ws = SCENERY.windsock;
  painter.poly([[ws.x - 0.4, 12, ws.z], [ws.x + 0.4, 12, ws.z], [ws.x + 0.4, 26, ws.z], [ws.x - 0.4, 26, ws.z]], [220, 224, 228], { flat: true });
  const sway = Math.sin(time * 2.1) * 1.6;
  for (let i = 0; i < 4; i++) {
    const x1 = ws.x + i * 3.4, x2 = ws.x + (i + 1) * 3.4;
    const r1 = 1.9 - i * 0.38, r2 = 1.9 - (i + 1) * 0.38;
    const y1 = 25.4 - i * 0.5 + sway * i * 0.22, y2 = 25.4 - (i + 1) * 0.5 + sway * (i + 1) * 0.22;
    painter.poly([[x1, y1 - r1, ws.z], [x2, y2 - r2, ws.z], [x2, y2 + r2, ws.z], [x1, y1 + r1, ws.z]],
      i % 2 === 0 ? [240, 116, 40] : [244, 244, 240], { flat: true });
  }
}

function drawTrees(painter, cam) {
  const right = cam.right;
  for (const tree of SCENERY.trees) {
    const dx = tree.x - cam.pos[0], dz = tree.z - cam.pos[2];
    const dist2 = dx * dx + dz * dz;
    if (dist2 > 1500 * 1500) continue;
    const w = tree.size * 0.52, top = tree.h + tree.size * 1.9;
    const lx = tree.x - right[0] * w, lz = tree.z - right[2] * w;
    const rx = tree.x + right[0] * w, rz = tree.z + right[2] * w;
    const dark = [34 + tree.tone * 22, 92 + tree.tone * 34, 44];
    const light = [52 + tree.tone * 26, 124 + tree.tone * 36, 56];
    painter.poly([[lx, tree.h + 2, lz], [tree.x, tree.h + 2, tree.z], [tree.x, top, tree.z]], dark, { flat: true });
    painter.poly([[tree.x, tree.h + 2, tree.z], [rx, tree.h + 2, rz], [tree.x, top, tree.z]], light, { flat: true });
    painter.poly([[tree.x - 0.7, tree.h, tree.z], [tree.x + 0.7, tree.h, tree.z],
                  [tree.x + 0.5, tree.h + 3.4, tree.z], [tree.x - 0.5, tree.h + 3.4, tree.z]], [96, 70, 48], { flat: true });
  }
}

function drawClouds(painter, time) {
  for (const cloud of SCENERY.clouds) {
    const drift = (time * 6) % 5600;
    let x = cloud.x + drift;
    if (x > 3000) x -= 5600;
    painter.billboard(x, cloud.y, cloud.z, cloud.r, (ctx, sx, sy, r, depth) => {
      const fade = clamp(1.25 - depth / 4200, 0.25, 0.92);
      for (let i = 0; i < cloud.puffs; i++) {
        const ox = (hash2(cloud.seed, i) - 0.5) * r * 1.5;
        const oy = (hash2(i, cloud.seed) - 0.5) * r * 0.34;
        const pr = r * (0.34 + hash2(cloud.seed + i, 3) * 0.3);
        ctx.fillStyle = 'rgba(214,228,242,' + (fade * 0.75).toFixed(2) + ')';
        ctx.beginPath(); ctx.ellipse(sx + ox, sy + oy + pr * 0.34, pr, pr * 0.52, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,' + fade.toFixed(2) + ')';
        ctx.beginPath(); ctx.ellipse(sx + ox, sy + oy, pr, pr * 0.56, 0, 0, Math.PI * 2); ctx.fill();
      }
    });
  }
}

function drawBoatsAndBirds(painter, time) {
  for (let i = 0; i < 7; i++) {
    const x = -1250 - hash2(i, 201) * 900 + Math.sin(time * 0.05 + i) * 60;
    const z = 300 + i * 430 + Math.cos(time * 0.04 + i * 2) * 80;
    const bob = Math.sin(time * 1.3 + i * 2.4) * 0.8;
    painter.poly([[x - 11, 1 + bob, z], [x + 11, 1 + bob, z], [x + 7, 4.5 + bob, z], [x - 7, 4.5 + bob, z]], [120, 72, 48], { flat: true });
    painter.poly([[x, 4 + bob, z], [x, 24 + bob, z], [x + 13, 5 + bob, z]], [248, 246, 238], { flat: true });
    painter.poly([[x, 4 + bob, z], [x - 10, 5 + bob, z], [x, 20 + bob, z]], [232, 226, 210], { flat: true });
  }
  // A skein of geese working the valley, wings beating.
  const cx = Math.sin(time * 0.045) * 700 - 200, cz = 1500 + Math.cos(time * 0.045) * 900;
  for (let i = 0; i < 9; i++) {
    const row = Math.ceil(i / 2), side = i === 0 ? 0 : (i % 2 === 0 ? 1 : -1);
    const bx = cx + side * row * 16, bz = cz - row * 18, by = 300 + Math.sin(time * 2 + i) * 2;
    const flap = Math.sin(time * 7 + i * 1.3) * 3.4;
    painter.poly([[bx - 7, by + flap, bz], [bx, by, bz + 2.4], [bx, by, bz - 2.4]], [52, 58, 66], { flat: true });
    painter.poly([[bx + 7, by + flap, bz], [bx, by, bz - 2.4], [bx, by, bz + 2.4]], [52, 58, 66], { flat: true });
  }
}

function drawRings(painter, rings, nextIndex, time) {
  rings.forEach((ring, i) => {
    const side = [ring.nz, 0, -ring.nx];
    const isNext = i === nextIndex;
    const pulse = isNext ? 1 + Math.sin(time * 5) * 0.035 : 1;
    const r = ring.radius * pulse;
    const color = ring.passed ? [70, 210, 120] : isNext ? [255, 186, 44] : [64, 196, 232];
    const alpha = ring.passed ? 0.18 : isNext ? 0.98 : 0.5;
    const segments = 30, band = isNext ? 3.4 : 2.4;
    for (let sIdx = 0; sIdx < segments; sIdx++) {
      const a1 = sIdx / segments * Math.PI * 2, a2 = (sIdx + 1) / segments * Math.PI * 2;
      const pt = (a, rad) => [
        ring.x + side[0] * Math.cos(a) * rad,
        ring.y + Math.sin(a) * rad,
        ring.z + side[2] * Math.cos(a) * rad,
      ];
      painter.poly([pt(a1, r - band), pt(a2, r - band), pt(a2, r + band), pt(a1, r + band)], color, { flat: true, alpha });
    }
    if (isNext) {
      // Light pillar and a bouncing chevron so the gate is findable at range.
      const ground = terrainHeight(ring.x, ring.z);
      painter.poly([[ring.x - 1.6, ground, ring.z], [ring.x + 1.6, ground, ring.z],
                    [ring.x + 1.6, ring.y - r, ring.z], [ring.x - 1.6, ring.y - r, ring.z]],
        [255, 205, 90], { flat: true, alpha: 0.34 });
      const bob = Math.sin(time * 3.4) * 4;
      painter.poly([[ring.x - 11, ring.y + r + 17 + bob, ring.z], [ring.x + 11, ring.y + r + 17 + bob, ring.z],
                    [ring.x, ring.y + r + 5 + bob, ring.z]], [255, 186, 44], { flat: true, alpha: 0.95 });
      painter.billboard(ring.x, ring.y, ring.z, r * 0.92, (ctx, sx, sy, rr) => {
        ctx.fillStyle = 'rgba(255,205,90,0.10)';
        ctx.beginPath(); ctx.arc(sx, sy, rr, 0, Math.PI * 2); ctx.fill();
      });
    }
  });
}

// The player's aircraft: a cream-and-teal bush plane built from shaded
// polygons — tapered fuselage, dihedral wing, tail feathers, glass canopy,
// spinning propeller disc and fixed gear.
function drawAircraft(painter, plane, time) {
  const { fwd, right, up } = painter.cam.planeBasis;
  const P = (x, y, z) => [
    plane.x + right[0] * x + up[0] * y + fwd[0] * z,
    plane.y + right[1] * x + up[1] * y + fwd[1] * z,
    plane.z + right[2] * x + up[2] * y + fwd[2] * z,
  ];
  const cream = [244, 236, 216], teal = [18, 128, 140], orange = [242, 124, 38];
  const dark = [44, 52, 60], glass = [52, 110, 150];

  // Fuselage: hexagonal sections from tail to spinner.
  const sections = [
    { z: -8.6, r: 0.55, y: 0.7 }, { z: -5.5, r: 1.15, y: 0.45 }, { z: -1.5, r: 1.75, y: 0.2 },
    { z: 2.2, r: 1.9, y: 0.15 }, { z: 5.2, r: 1.65, y: 0.1 }, { z: 7.0, r: 1.05, y: 0.05 },
  ];
  const ringPt = (sec, k) => {
    const a = k / 6 * Math.PI * 2 + Math.PI / 6;
    return P(Math.cos(a) * sec.r, sec.y + Math.sin(a) * sec.r * 0.92, sec.z);
  };
  for (let sIdx = 0; sIdx < sections.length - 1; sIdx++) {
    for (let k = 0; k < 6; k++) {
      const stripe = k === 2 || k === 5;
      painter.poly([ringPt(sections[sIdx], k), ringPt(sections[sIdx], k + 1),
                    ringPt(sections[sIdx + 1], k + 1), ringPt(sections[sIdx + 1], k)],
        stripe ? teal : cream);
    }
  }
  // Canopy glasshouse.
  painter.poly([P(-1.15, 1.15, -0.6), P(1.15, 1.15, -0.6), P(0.95, 2.35, 0.9), P(-0.95, 2.35, 0.9)], glass);
  painter.poly([P(-0.95, 2.35, 0.9), P(0.95, 2.35, 0.9), P(0.8, 1.5, 3.1), P(-0.8, 1.5, 3.1)], glass);
  painter.poly([P(-1.15, 1.15, -0.6), P(-0.95, 2.35, 0.9), P(-0.8, 1.5, 3.1), P(-1.3, 0.9, 2.6)], glass);
  painter.poly([P(1.15, 1.15, -0.6), P(1.3, 0.9, 2.6), P(0.8, 1.5, 3.1), P(0.95, 2.35, 0.9)], glass);

  // Main wing with dihedral and orange tips; aileron lines as darker slabs.
  for (const side of [-1, 1]) {
    const rootY = 1.55, tipY = 2.75, span = 9.6, chordF = 2.5, chordB = -0.7;
    painter.poly([P(0, rootY, chordF), P(side * span * 0.72, lerp(rootY, tipY, 0.72), chordF - 0.5),
                  P(side * span * 0.72, lerp(rootY, tipY, 0.72), chordB + 0.3), P(0, rootY, chordB)], teal);
    painter.poly([P(side * span * 0.72, lerp(rootY, tipY, 0.72), chordF - 0.5), P(side * span, tipY, chordF - 1.1),
                  P(side * span, tipY, chordB + 0.7), P(side * span * 0.72, lerp(rootY, tipY, 0.72), chordB + 0.3)], orange);
    painter.poly([P(side * span * 0.3, rootY + 0.62, chordB + 0.15), P(side * span * 0.68, rootY + 1.28, chordB + 0.35),
                  P(side * span * 0.68, rootY + 1.2, chordB - 0.55), P(side * span * 0.3, rootY + 0.54, chordB - 0.7)], [14, 96, 106]);
    // Wing strut down to the fuselage.
    painter.poly([P(side * 0.9, -1.2, 1.6), P(side * 4.6, rootY + 0.55, 1.7),
                  P(side * 4.6, rootY + 0.4, 1.35), P(side * 0.9, -1.35, 1.25)], dark, { flat: true });
  }
  // Tail feathers.
  for (const side of [-1, 1]) {
    painter.poly([P(0, 1.0, -6.6), P(side * 3.9, 1.35, -7.3), P(side * 3.9, 1.35, -9.0), P(0, 1.0, -8.9)], teal);
    painter.poly([P(side * 3.2, 1.3, -7.15), P(side * 3.9, 1.35, -7.3), P(side * 3.9, 1.35, -9.0), P(side * 3.2, 1.3, -8.85)], orange);
  }
  painter.poly([P(0, 0.9, -6.2), P(0, 4.1, -7.6), P(0, 4.1, -9.1), P(0, 0.9, -8.9)], teal);
  painter.poly([P(0, 3.1, -7.35), P(0, 4.1, -7.6), P(0, 4.1, -9.1), P(0, 3.1, -8.95)], orange);
  // Registration flash on the fin.
  painter.poly([P(0.06, 1.7, -7.0), P(0.06, 2.9, -7.45), P(0.06, 2.9, -8.7), P(0.06, 1.7, -8.75)], cream, { flat: true });

  // Fixed gear: legs, spats and wheels.
  for (const side of [-1, 1]) {
    painter.poly([P(side * 1.0, -1.3, 2.4), P(side * 2.5, -3.1, 2.5), P(side * 2.5, -3.1, 2.1), P(side * 1.0, -1.3, 2.0)], dark, { flat: true });
    painter.poly([P(side * 2.5, -3.9, 3.3), P(side * 2.5, -3.9, 1.4), P(side * 2.5, -2.5, 1.7), P(side * 2.5, -2.5, 3.0)], orange);
    painter.poly([P(side * 2.75, -4.35, 3.15), P(side * 2.75, -4.35, 1.6), P(side * 2.75, -3.0, 1.6), P(side * 2.75, -3.0, 3.15)], [30, 32, 36], { flat: true });
  }
  painter.poly([P(-0.3, -0.1, -8.4), P(0.3, -0.1, -8.4), P(0.3, -1.05, -8.8), P(-0.3, -1.05, -8.8)], dark, { flat: true });

  // Propeller: translucent disc plus two blurred blades and the spinner.
  const disc = [];
  for (let k = 0; k < 22; k++) {
    const a = k / 22 * Math.PI * 2;
    disc.push(P(Math.cos(a) * 3.5, 0.05 + Math.sin(a) * 3.5, 7.45));
  }
  painter.poly(disc, [200, 210, 218], { flat: true, alpha: 0.16 + plane.throttle * 0.12 });
  for (const flip of [0, Math.PI]) {
    const a = plane.propAngle + flip;
    painter.poly([P(Math.cos(a) * 0.5, 0.05 + Math.sin(a) * 0.5, 7.55),
                  P(Math.cos(a + 0.16) * 3.45, 0.05 + Math.sin(a + 0.16) * 3.45, 7.55),
                  P(Math.cos(a - 0.16) * 3.45, 0.05 + Math.sin(a - 0.16) * 3.45, 7.55)], [52, 44, 38], { flat: true, alpha: 0.75 });
  }
  painter.poly([P(-0.55, -0.5, 7.0), P(0.55, -0.5, 7.0), P(0, 0.05, 8.6)], orange);
  painter.poly([P(-0.55, 0.6, 7.0), P(0, 0.05, 8.6), P(0.55, 0.6, 7.0)], orange);

  // Navigation lights: red left, green right, strobing tail.
  const strobe = (time % 1.1) < 0.07;
  painter.billboard(...P(-9.6, 2.75, 1.2), 0.42, (ctx, sx, sy, r) => {
    ctx.fillStyle = 'rgba(255,70,60,0.9)';
    ctx.beginPath(); ctx.arc(sx, sy, Math.max(1.6, r), 0, Math.PI * 2); ctx.fill();
  });
  painter.billboard(...P(9.6, 2.75, 1.2), 0.42, (ctx, sx, sy, r) => {
    ctx.fillStyle = 'rgba(70,255,140,0.9)';
    ctx.beginPath(); ctx.arc(sx, sy, Math.max(1.6, r), 0, Math.PI * 2); ctx.fill();
  });
  if (strobe) {
    painter.billboard(...P(0, 4.2, -8.4), 0.7, (ctx, sx, sy, r) => {
      ctx.fillStyle = 'rgba(255,255,255,0.95)';
      ctx.beginPath(); ctx.arc(sx, sy, Math.max(2, r), 0, Math.PI * 2); ctx.fill();
    });
  }

  // Blob shadow on the ground, shrinking and fading with altitude.
  const ground = terrainHeight(plane.x, plane.z);
  const agl = plane.y - ground;
  if (agl < 320 && ground > 1.5) {
    const r = clamp(15 - agl * 0.03, 5, 15);
    const shadow = [];
    for (let k = 0; k < 14; k++) {
      const a = k / 14 * Math.PI * 2;
      shadow.push([plane.x + Math.cos(a) * r * 1.5, ground + 0.7, plane.z + Math.sin(a) * r]);
    }
    painter.poly(shadow, [18, 34, 24], { flat: true, alpha: clamp(0.42 - agl / 900, 0.08, 0.42) });
  }
}

// One whole frame of the 3D world. Returns the camera so the HUD can place
// its target marker with the same projection.
export function renderWorld(ctx, width, height, state) {
  const cam = makeCamera(state.plane, width, height);
  drawSky(ctx, cam, state.plane, state.time);
  const painter = new Painter(cam);
  drawTerrain(painter, cam, state.time);
  drawRunway(painter, state.time);
  drawBuildings(painter, cam, state.time);
  drawTrees(painter, cam);
  drawBoatsAndBirds(painter, state.time);
  drawRings(painter, state.rings, state.nextRing, state.time);
  drawClouds(painter, state.time);
  drawAircraft(painter, state.plane, state.time);
  painter.paint(ctx);
  return cam;
}
