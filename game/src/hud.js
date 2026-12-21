// Instruments and screens: airspeed and altitude tapes, heading compass,
// artificial horizon, throttle/fuel/damage gauges, minimap with the course,
// target marker, and the title / pause / debrief panels. Everything is
// drawn on the same canvas over the 3D world, in a lit-glass style.

import { MISSIONS, PLANE, clamp, formatTime, headingDegrees } from './config.js';

const INK = '#eaf6ff';
const DIM = 'rgba(210,232,248,0.72)';
const AMBER = '#ffc24d';
const CYAN = '#5fd8f2';
const PANEL = 'rgba(8,22,36,0.58)';
const PANEL_EDGE = 'rgba(140,210,240,0.4)';

function panel(ctx, x, y, w, h, r = 12) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = PANEL;
  ctx.fill();
  ctx.strokeStyle = PANEL_EDGE;
  ctx.lineWidth = 1.2;
  ctx.stroke();
}
function text(ctx, str, x, y, size, color = INK, align = 'left', weight = 700) {
  ctx.font = weight + ' ' + size + 'px "Segoe UI", system-ui, sans-serif';
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.shadowColor = 'rgba(4,16,28,0.55)';
  ctx.shadowBlur = 4;
  ctx.fillText(str, x, y);
  ctx.shadowBlur = 0;
}

// Vertical scrolling tape (airspeed on the left, altitude on the right).
function tape(ctx, x, y, w, h, value, step, label, unit, warnBelow) {
  panel(ctx, x, y, w, h, 10);
  ctx.save();
  ctx.beginPath(); ctx.roundRect(x, y, w, h, 10); ctx.clip();
  const pxPerUnit = h / (step * 7);
  const first = Math.floor((value - step * 3.5) / step) * step;
  for (let v = first; v < value + step * 4; v += step) {
    if (v < 0) continue;
    const yy = y + h / 2 - (v - value) * pxPerUnit;
    ctx.strokeStyle = 'rgba(190,228,250,0.65)';
    ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(x + w - 16, yy); ctx.lineTo(x + w - 5, yy); ctx.stroke();
    if (yy > y + 30 && yy < y + h - 30) {
      text(ctx, String(Math.round(v)), x + w - 21, yy, 13, DIM, 'right', 600);
    }
  }
  ctx.restore();
  // Centre readout box with a pointer.
  const warn = warnBelow !== undefined && value < warnBelow;
  ctx.fillStyle = warn ? '#a1261d' : '#0d2c44';
  ctx.strokeStyle = warn ? '#ff7a6b' : CYAN;
  ctx.beginPath(); ctx.roundRect(x + 4, y + h / 2 - 17, w - 8, 34, 7); ctx.fill(); ctx.stroke();
  text(ctx, String(Math.round(value)), x + w / 2, y + h / 2 + 1, 21, warn ? '#ffe2dc' : INK, 'center', 800);
  text(ctx, label, x + w / 2, y + 15, 11, DIM, 'center', 700);
  text(ctx, unit, x + w / 2, y + h - 15, 11, DIM, 'center', 600);
}

function compass(ctx, cx, y, heading) {
  const w = 340, h = 40;
  panel(ctx, cx - w / 2, y, w, h, 10);
  ctx.save();
  ctx.beginPath(); ctx.roundRect(cx - w / 2, y, w, h, 10); ctx.clip();
  const deg = headingDegrees(heading);
  const pxPerDeg = w / 110;
  const names = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
  for (let d = Math.floor((deg - 60) / 5) * 5; d < deg + 65; d += 5) {
    const wrapped = ((d % 360) + 360) % 360;
    const xx = cx + (d - deg) * pxPerDeg;
    const major = wrapped % 45 === 0;
    ctx.strokeStyle = 'rgba(190,228,250,0.7)';
    ctx.beginPath(); ctx.moveTo(xx, y + h - 4); ctx.lineTo(xx, y + h - (major ? 15 : 9)); ctx.stroke();
    if (major) text(ctx, names[wrapped], xx, y + 13, 14, wrapped === 0 ? AMBER : INK, 'center', 800);
    else if (wrapped % 30 === 0) text(ctx, String(wrapped / 10), xx, y + 12, 11, DIM, 'center', 600);
  }
  ctx.restore();
  ctx.fillStyle = AMBER;
  ctx.beginPath();
  ctx.moveTo(cx - 7, y + h + 2); ctx.lineTo(cx + 7, y + h + 2); ctx.lineTo(cx, y + h - 8);
  ctx.closePath(); ctx.fill();
  text(ctx, String(deg).padStart(3, '0') + '°', cx, y + h + 17, 14, INK, 'center', 800);
}

function artificialHorizon(ctx, cx, cy, r, plane) {
  ctx.save();
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.clip();
  ctx.translate(cx, cy);
  ctx.rotate(-plane.bank);
  const pitchPx = clamp(plane.pitch, -0.7, 0.7) * r * 1.5;
  ctx.fillStyle = '#3f8fd2';
  ctx.fillRect(-r * 1.6, -r * 1.6 + pitchPx, r * 3.2, r * 1.6);
  ctx.fillStyle = '#7a5a34';
  ctx.fillRect(-r * 1.6, pitchPx, r * 3.2, r * 1.6);
  ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(-r * 1.6, pitchPx); ctx.lineTo(r * 1.6, pitchPx); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 1.4;
  for (const deg of [-20, -10, 10, 20]) {
    const yy = pitchPx - deg * r * 0.026;
    const half = deg % 20 === 0 ? r * 0.34 : r * 0.2;
    ctx.beginPath(); ctx.moveTo(-half, yy); ctx.lineTo(half, yy); ctx.stroke();
  }
  ctx.restore();
  ctx.strokeStyle = PANEL_EDGE; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
  // Fixed aircraft symbol.
  ctx.strokeStyle = AMBER; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.62, cy); ctx.lineTo(cx - r * 0.2, cy); ctx.lineTo(cx - r * 0.2, cy + r * 0.14);
  ctx.moveTo(cx + r * 0.62, cy); ctx.lineTo(cx + r * 0.2, cy); ctx.lineTo(cx + r * 0.2, cy + r * 0.14);
  ctx.stroke();
  ctx.fillStyle = AMBER;
  ctx.beginPath(); ctx.arc(cx, cy, 3.2, 0, Math.PI * 2); ctx.fill();
  // Bank pointer.
  const a = -Math.PI / 2 - plane.bank;
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.moveTo(cx + Math.cos(a) * (r - 3), cy + Math.sin(a) * (r - 3));
  ctx.lineTo(cx + Math.cos(a + 0.14) * (r - 13), cy + Math.sin(a + 0.14) * (r - 13));
  ctx.lineTo(cx + Math.cos(a - 0.14) * (r - 13), cy + Math.sin(a - 0.14) * (r - 13));
  ctx.closePath(); ctx.fill();
}

function gauge(ctx, x, y, w, label, fraction, color, valueText) {
  text(ctx, label, x, y, 11, DIM, 'left', 700);
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  ctx.beginPath(); ctx.roundRect(x, y + 9, w, 9, 4); ctx.fill();
  ctx.fillStyle = color;
  ctx.beginPath(); ctx.roundRect(x, y + 9, Math.max(3, w * clamp(fraction, 0, 1)), 9, 4); ctx.fill();
  if (valueText) text(ctx, valueText, x + w, y, 11, INK, 'right', 700);
}

function minimap(ctx, x, y, size, state) {
  panel(ctx, x, y, size, size, 12);
  ctx.save();
  ctx.beginPath(); ctx.roundRect(x, y, size, size, 12); ctx.clip();
  // Stylised chart: sea west, valley, eastern range.
  ctx.fillStyle = '#2c6ea8'; ctx.fillRect(x, y, size * 0.3, size);
  ctx.fillStyle = '#7fae5e'; ctx.fillRect(x + size * 0.3, y, size * 0.42, size);
  ctx.fillStyle = '#9a8d78'; ctx.fillRect(x + size * 0.72, y, size * 0.28, size);
  ctx.fillStyle = 'rgba(255,255,255,0.25)';
  ctx.fillRect(x + size * 0.3, y, 2, size);
  const mapX = (wx) => x + (wx + 1700) / 3400 * size;
  const mapY = (wz) => y + size - (wz + 1500) / 5400 * size;
  // Runway strip.
  ctx.fillStyle = '#33383e';
  ctx.fillRect(mapX(0) - 2.5, mapY(380), 5, mapY(-380) - mapY(380));
  ctx.fillStyle = '#f4f6f8';
  ctx.fillRect(mapX(0) - 0.7, mapY(380), 1.4, mapY(-380) - mapY(380));
  // Course line and gates.
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = 1.4; ctx.setLineDash([4, 4]);
  ctx.beginPath();
  state.rings.forEach((ring, i) => {
    if (i === 0) ctx.moveTo(mapX(ring.x), mapY(ring.z));
    else ctx.lineTo(mapX(ring.x), mapY(ring.z));
  });
  ctx.stroke(); ctx.setLineDash([]);
  state.rings.forEach((ring, i) => {
    ctx.fillStyle = ring.passed ? '#57d98a' : i === state.nextRing ? AMBER : CYAN;
    ctx.beginPath(); ctx.arc(mapX(ring.x), mapY(ring.z), i === state.nextRing ? 5 : 3.4, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(6,20,32,0.8)'; ctx.lineWidth = 1; ctx.stroke();
  });
  // Aircraft arrow.
  const px = mapX(state.plane.x), py = mapY(state.plane.z);
  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(state.plane.heading);
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#0d2c44'; ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(0, -9); ctx.lineTo(6, 7); ctx.lineTo(0, 3.4); ctx.lineTo(-6, 7);
  ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.restore();
  text(ctx, 'N', x + size - 14, y + 14, 13, INK, 'center', 800);
  ctx.restore();
  text(ctx, 'WINDVALLEY', x + 10, y + size - 12, 10, 'rgba(255,255,255,0.85)', 'left', 700);
}

// Floating marker over the next gate, clamped to the screen edge with a
// distance readout when the gate is off-screen or behind.
function targetMarker(ctx, cam, state) {
  const ring = state.rings[state.nextRing];
  if (!ring) return;
  const dist = Math.hypot(ring.x - state.plane.x, ring.y - state.plane.y, ring.z - state.plane.z);
  const s = cam.project(ring.x, ring.y, ring.z);
  const margin = 54;
  let mx, my, off = false;
  if (s && s.x > margin && s.x < cam.width - margin && s.y > margin && s.y < cam.height - margin) {
    mx = s.x; my = s.y;
  } else {
    off = true;
    // Direction from screen centre, using camera-space coordinates so a
    // target behind still points the short way round.
    const d = [ring.x - cam.pos[0], ring.y - cam.pos[1], ring.z - cam.pos[2]];
    const dotR = d[0] * cam.right[0] + d[1] * cam.right[1] + d[2] * cam.right[2];
    const dotU = d[0] * cam.up[0] + d[1] * cam.up[1] + d[2] * cam.up[2];
    const dotL = d[0] * cam.look[0] + d[1] * cam.look[1] + d[2] * cam.look[2];
    let vx = dotR, vy = -dotU;
    if (dotL < 0) { vx = vx >= 0 ? 1 : -1; vy = 0.35; }
    const len = Math.hypot(vx, vy) || 1;
    mx = cam.width / 2 + vx / len * (cam.width / 2 - margin);
    my = cam.height / 2 + vy / len * (cam.height / 2 - margin - 30);
    mx = clamp(mx, margin, cam.width - margin);
    my = clamp(my, margin + 30, cam.height - margin);
  }
  ctx.save();
  ctx.translate(mx, my);
  ctx.strokeStyle = AMBER; ctx.lineWidth = 2.6;
  const r = off ? 15 : 19;
  ctx.beginPath();
  ctx.moveTo(0, -r); ctx.lineTo(r, 0); ctx.lineTo(0, r); ctx.lineTo(-r, 0);
  ctx.closePath(); ctx.stroke();
  ctx.fillStyle = AMBER;
  ctx.beginPath(); ctx.arc(0, 0, 3, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  text(ctx, 'GATE ' + (state.nextRing + 1) + ' · ' + Math.round(dist) + ' m', mx, my + 32, 13, AMBER, 'center', 800);
}

export function drawHud(ctx, cam, state) {
  const { width: w, height: h } = cam;
  const plane = state.plane;
  const mission = MISSIONS[state.missionIndex];

  // Top strip: sortie, score, gates, clock.
  panel(ctx, 16, 14, 300, 54, 12);
  text(ctx, mission.name.toUpperCase(), 32, 32, 15, INK, 'left', 800);
  text(ctx, 'Gates ' + state.ringsPassed + '/' + state.rings.length + '   Score ' + state.score, 32, 54, 14, CYAN, 'left', 700);
  const timeLeft = mission.timeLimit - state.elapsed;
  panel(ctx, w - 196, 14, 180, 54, 12);
  text(ctx, 'TIME LEFT', w - 180, 30, 11, DIM, 'left', 700);
  text(ctx, formatTime(timeLeft), w - 32, 44, 26, timeLeft < 30 ? '#ff8a7a' : INK, 'right', 800);

  compass(ctx, w / 2, 14, plane.heading);
  tape(ctx, 18, h / 2 - 150, 86, 300, plane.speed * 3.6, 20, 'AIRSPEED', 'km/h', PLANE.stallSpeed * 3.6 + 14);
  tape(ctx, w - 104, h / 2 - 150, 86, 300, plane.y, 50, 'ALTITUDE', 'metres');

  // Bottom-left instrument cluster.
  panel(ctx, 16, h - 196, 300, 180, 14);
  artificialHorizon(ctx, 104, h - 106, 68, plane);
  const gx = 192, gw = 108;
  gauge(ctx, gx, h - 178, gw, 'THROTTLE', plane.throttle, AMBER, Math.round(plane.throttle * 100) + '%');
  gauge(ctx, gx, h - 140, gw, 'FUEL', plane.fuel / 100, plane.fuel < 18 ? '#ff7a6b' : '#57d98a', Math.round(plane.fuel) + '%');
  gauge(ctx, gx, h - 102, gw, 'DAMAGE', plane.damage / 100, plane.damage > 55 ? '#ff7a6b' : '#f2a65a', Math.round(plane.damage) + '%');
  text(ctx, 'V/S ' + (plane.verticalSpeed >= 0 ? '+' : '') + plane.verticalSpeed.toFixed(1) + ' m/s', gx, h - 56, 13, INK, 'left', 700);
  text(ctx, 'G ' + plane.gForce.toFixed(1) + (state.flaps ? '   FLAPS' : '') + (state.brake ? '   BRAKE' : ''), gx, h - 34, 13, DIM, 'left', 700);

  minimap(ctx, w - 216, h - 216, 200, state);
  targetMarker(ctx, cam, state);

  // Objective line under the compass.
  const objective = state.nextRing < state.rings.length
    ? 'Fly through gate ' + (state.nextRing + 1) + ' of ' + state.rings.length
    : 'All gates clear — land on the Windvalley strip';
  text(ctx, objective, w / 2, 96, 16, 'rgba(255,255,255,0.94)', 'center', 700);

  if (plane.stalled) {
    const blink = Math.floor(state.time * 3) % 2 === 0;
    if (blink) {
      ctx.fillStyle = 'rgba(161,38,29,0.88)';
      ctx.beginPath(); ctx.roundRect(w / 2 - 110, h * 0.3, 220, 46, 10); ctx.fill();
      text(ctx, 'STALL — NOSE DOWN', w / 2, h * 0.3 + 24, 19, '#ffe9e4', 'center', 800);
    }
  }
  if (plane.fuel < 18 && plane.fuel > 0) {
    text(ctx, 'LOW FUEL', w / 2, h * 0.3 + 62, 17, AMBER, 'center', 800);
  }
  if (state.banner && state.time < state.bannerUntil) {
    const fade = clamp((state.bannerUntil - state.time) / 0.5, 0, 1);
    ctx.globalAlpha = fade;
    panel(ctx, w / 2 - 230, h * 0.2, 460, 58, 14);
    text(ctx, state.banner, w / 2, h * 0.2 + 30, 22, AMBER, 'center', 800);
    ctx.globalAlpha = 1;
  }
  text(ctx, state.muted ? 'Sound off (M)' : 'Sound on (M)', w - 228, h - 230, 12, DIM, 'right', 600);
}

const CONTROLS = [
  ['W / S or Shift / Ctrl', 'throttle up / down'],
  ['Arrow keys or mouse', 'pitch and bank (hold mouse button to steer)'],
  ['A / D', 'bank left / right'],
  ['Q / E', 'rudder'],
  ['F', 'flaps for slow, steep approaches'],
  ['B', 'wheel brakes on the ground'],
  ['P', 'pause        R  restart sortie        M  sound'],
];

export function drawTitle(ctx, w, h, state) {
  // Left briefing panel over the live demo flight.
  const pw = Math.min(560, w * 0.52);
  ctx.fillStyle = 'rgba(6,20,36,0.72)';
  ctx.beginPath(); ctx.roundRect(28, 28, pw, h - 56, 20); ctx.fill();
  ctx.strokeStyle = PANEL_EDGE; ctx.lineWidth = 1.4; ctx.stroke();
  text(ctx, 'WINDVALLEY RUN', 58, 82, 44, INK, 'left', 900);
  text(ctx, 'Ring pilot of the green coast', 60, 118, 18, CYAN, 'left', 600);
  text(ctx, 'Thread the gates, mind your fuel, and bring the little', 60, 152, 16, DIM, 'left', 500);
  text(ctx, 'bush plane home to the Windvalley strip.', 60, 174, 16, DIM, 'left', 500);

  MISSIONS.forEach((mission, i) => {
    const y = 204 + i * 96;
    const selected = i === state.missionIndex;
    ctx.fillStyle = selected ? 'rgba(255,194,77,0.16)' : 'rgba(255,255,255,0.06)';
    ctx.strokeStyle = selected ? AMBER : 'rgba(160,210,240,0.3)';
    ctx.lineWidth = selected ? 2.2 : 1.2;
    ctx.beginPath(); ctx.roundRect(54, y, pw - 52, 86, 14); ctx.fill(); ctx.stroke();
    text(ctx, (i + 1) + '  ' + mission.name, 76, y + 26, 20, selected ? AMBER : INK, 'left', 800);
    text(ctx, mission.rings.length + ' gates · ' + formatTime(mission.timeLimit) + ' on the clock', pw - 24, y + 26, 13, DIM, 'right', 600);
    // Wrap the brief by hand into two lines.
    const words = mission.brief.split(' ');
    let line = '', lines = [];
    for (const word of words) {
      if ((line + ' ' + word).length > 58) { lines.push(line); line = word; }
      else line = line ? line + ' ' + word : word;
    }
    lines.push(line);
    lines.slice(0, 2).forEach((l, li) => text(ctx, l, 76, y + 52 + li * 20, 14.5, DIM, 'left', 500));
  });

  const cy = 204 + MISSIONS.length * 96 + 14;
  text(ctx, 'Press 1, 2 or 3 to choose a sortie, then ENTER to take off.', 58, cy, 16, INK, 'left', 700);
  CONTROLS.forEach(([key, what], i) => {
    text(ctx, key, 58, cy + 32 + i * 21, 13.5, CYAN, 'left', 700);
    text(ctx, what, 268, cy + 32 + i * 21, 13.5, DIM, 'left', 500);
  });
}

export function drawPause(ctx, w, h) {
  ctx.fillStyle = 'rgba(6,18,30,0.55)';
  ctx.fillRect(0, 0, w, h);
  panel(ctx, w / 2 - 220, h / 2 - 110, 440, 220, 18);
  text(ctx, 'PAUSED', w / 2, h / 2 - 62, 36, INK, 'center', 900);
  text(ctx, 'The valley waits. So does the fuel gauge.', w / 2, h / 2 - 18, 16, DIM, 'center', 500);
  text(ctx, 'P resume · R restart · Esc title', w / 2, h / 2 + 34, 17, CYAN, 'center', 700);
}

export function drawDebrief(ctx, w, h, state) {
  ctx.fillStyle = 'rgba(6,18,30,0.45)';
  ctx.fillRect(0, 0, w, h);
  const won = state.phase === 'won';
  panel(ctx, w / 2 - 300, h / 2 - 210, 600, 420, 20);
  text(ctx, won ? 'SORTIE COMPLETE' : 'AIRCRAFT DOWN', w / 2, h / 2 - 158, 38, won ? '#7ce8a4' : '#ff9a8a', 'center', 900);
  text(ctx, state.endReason, w / 2, h / 2 - 112, 16.5, DIM, 'center', 500);
  const rows = [
    ['Gates threaded', state.ringsPassed + ' / ' + state.rings.length],
    ['Time flown', formatTime(state.elapsed)],
    ['Fuel remaining', Math.round(state.plane.fuel) + '%'],
    ['Airframe damage', Math.round(state.plane.damage) + '%'],
    ['Best score', String(state.bestScore)],
  ];
  rows.forEach(([label, value], i) => {
    const y = h / 2 - 62 + i * 38;
    text(ctx, label, w / 2 - 230, y, 17, DIM, 'left', 600);
    text(ctx, value, w / 2 + 230, y, 17, INK, 'right', 800);
  });
  text(ctx, 'SCORE  ' + state.score, w / 2, h / 2 + 146, 32, AMBER, 'center', 900);
  text(ctx, 'ENTER fly again · Esc choose another sortie', w / 2, h / 2 + 188, 16, CYAN, 'center', 700);
}
