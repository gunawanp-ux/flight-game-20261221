// Windvalley Run: game state machine and main loop. Phases are title (the
// autopilot flies a demo behind the briefing), flying, paused, and the
// won/crashed debriefs. It wires input, physics, rendering, HUD and audio
// together, judges gates and landings, and keeps score, clock and banners.

import { MISSIONS, SCORE, clamp } from './config.js';
import { buildRings, terrainHeight } from './world.js';
import { newPlaneState, stepFlight, groundContact, ringCrossing } from './physics.js';
import { renderWorld } from './render.js';
import { drawHud, drawTitle, drawPause, drawDebrief } from './hud.js';
import { Input } from './input.js';
import { FlightAudio } from './audio.js';
import { autopilotControls, demoTarget } from './autopilot.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const input = new Input(canvas);
const audio = new FlightAudio();
const params = new URLSearchParams(location.search);
const shotMode = params.get('shot');
const demoMode = params.has('demo') || shotMode !== null;

const state = {
  phase: 'title',
  missionIndex: 0,
  plane: newPlaneState(),
  rings: buildRings(0),
  nextRing: 0,
  ringsPassed: 0,
  score: 0,
  bestScore: loadBest(),
  elapsed: 0,
  time: 0,
  banner: '',
  bannerUntil: 0,
  endReason: '',
  flaps: false,
  brake: false,
  muted: false,
  smoke: [],
  stallBuzzAt: 0,
};

function loadBest() {
  try { return Number(localStorage.getItem('windvalley-best')) || 0; } catch { return 0; }
}
function saveBest() {
  try { localStorage.setItem('windvalley-best', String(state.bestScore)); } catch { /* private mode */ }
}

function banner(message, seconds = 2.6) {
  state.banner = message;
  state.bannerUntil = state.time + seconds;
}

function startSortie(missionIndex) {
  state.missionIndex = missionIndex;
  state.plane = newPlaneState();
  state.rings = buildRings(missionIndex);
  state.nextRing = 0;
  state.ringsPassed = 0;
  state.score = 0;
  state.elapsed = 0;
  state.flaps = false;
  input.flapsDown = false;
  state.smoke = [];
  state.phase = 'flying';
  banner(MISSIONS[missionIndex].name + ' — gate 1 ahead', 3.2);
}

function toTitle() {
  state.phase = 'title';
  state.plane = newPlaneState();
  state.plane.x = -330; state.plane.y = 225; state.plane.z = 60;
  state.plane.heading = 0.55; state.plane.speed = 57;
  state.rings = buildRings(state.missionIndex);
  state.nextRing = 0;
  state.ringsPassed = 0;
  state.smoke = [];
}

function endSortie(won, reason) {
  state.phase = won ? 'won' : 'crashed';
  state.endReason = reason;
  if (state.score > state.bestScore) { state.bestScore = state.score; saveBest(); }
  if (!won) {
    audio.crash();
    for (let i = 0; i < 26; i++) {
      state.smoke.push({
        x: state.plane.x + (Math.random() - 0.5) * 8,
        y: state.plane.y + Math.random() * 3,
        z: state.plane.z + (Math.random() - 0.5) * 8,
        r: 3 + Math.random() * 5, life: 0,
      });
    }
  }
}

function judgeGate(prevPos) {
  const ring = state.rings[state.nextRing];
  if (!ring) return;
  const hit = ringCrossing(prevPos, state.plane, ring);
  if (!hit) return;
  ring.passed = true;
  state.ringsPassed++;
  state.nextRing++;
  let gained = SCORE.ring;
  let note = 'Gate ' + state.ringsPassed + ' clear  +' + SCORE.ring;
  if (hit.center) { gained += SCORE.ringCenterBonus; note = 'Dead centre!  +' + gained; }
  const agl = hit.altitude - terrainHeight(ring.x, ring.z);
  if (agl < 60) { gained += SCORE.lowPassBonus; note += '  (low pass bonus)'; }
  state.score += gained;
  banner(state.nextRing >= state.rings.length
    ? 'All gates clear — land on the strip!'
    : note, 2.8);
  audio.gateChime(hit.center);
}

function judgeGround(wasAirborne) {
  const contact = groundContact(state.plane);
  if (!contact) return;
  if (contact.kind === 'crash') {
    state.plane.speed = 0;
    endSortie(false, contact.reason);
    return;
  }
  if (!wasAirborne) return;               // already rolling; judge once
  const allGates = state.nextRing >= state.rings.length;
  audio.touchdown(contact.smooth);
  if (contact.kind === 'runway' && allGates) {
    let gained = SCORE.landing + (contact.smooth ? SCORE.smoothLanding : 0);
    const timeLeft = Math.max(0, MISSIONS[state.missionIndex].timeLimit - state.elapsed);
    gained += Math.round(timeLeft) * SCORE.timeBonusPerSecond;
    state.score += gained;
    endSortie(true, contact.smooth
      ? 'A greaser of a landing. The tower applauds, quietly.'
      : 'Down safe and sound, if a little firmly. The mail is home.');
    return;
  }
  if (state.plane.damage >= 100) {
    endSortie(false, 'That arrival bent the airframe beyond flying. The hangar crew sighs.');
    return;
  }
  banner(contact.kind === 'runway'
    ? 'On the strip — but gates remain. Take off again!'
    : 'Rough field landing. Throttle up and climb away!', 3.4);
}

function handleEvents() {
  for (const key of input.takeEvents()) {
    if (key === 'm') {
      state.muted = !state.muted;
      audio.setMuted(state.muted);
      continue;
    }
    audio.ensureStarted();
    if (state.phase === 'title') {
      if (key === '1' || key === '2' || key === '3') {
        state.missionIndex = Number(key) - 1;
        state.rings = buildRings(state.missionIndex);
        state.nextRing = 0; state.ringsPassed = 0;
      }
      if (key === 'enter' || key === 'mousedown') startSortie(state.missionIndex);
    } else if (state.phase === 'flying') {
      if (key === 'p' || key === 'escape') state.phase = 'paused';
      if (key === 'r') startSortie(state.missionIndex);
      if (key === 'f') { state.flaps = !state.flaps; input.flapsDown = state.flaps; }
    } else if (state.phase === 'paused') {
      if (key === 'p' || key === 'enter') state.phase = 'flying';
      if (key === 'r') startSortie(state.missionIndex);
      if (key === 'escape') toTitle();
    } else if (state.phase === 'won' || state.phase === 'crashed') {
      if (key === 'enter' || key === 'r') startSortie(state.missionIndex);
      if (key === 'escape') toTitle();
    }
  }
}

function update(dt) {
  state.time += dt;
  handleEvents();
  const plane = state.plane;

  if (state.phase === 'title') {
    const controls = autopilotControls(plane, demoTarget(state), dt);
    stepFlight(plane, controls, dt);
    plane.fuel = 100;
    judgeGateQuiet();
    if (plane.y - terrainHeight(plane.x, plane.z) < 55) plane.pitch = Math.max(plane.pitch, 0.12);
    audio.update(plane, false);
    return;
  }
  if (state.phase === 'paused') { audio.update(plane, false); return; }

  if (state.phase === 'won' || state.phase === 'crashed') {
    // Roll out (or smoulder) behind the debrief panel.
    if (state.phase === 'won' && plane.speed > 0) {
      stepFlight(plane, { pitch: 0, roll: 0, rudder: 0, throttleDelta: -1, brake: true, flaps: false }, dt);
      groundContact(plane);
    }
    for (const puff of state.smoke) { puff.life += dt; puff.y += dt * 7; puff.r += dt * 6; }
    audio.update(plane, false);
    return;
  }

  // Flying.
  state.elapsed += dt;
  const prevPos = { x: plane.x, y: plane.y, z: plane.z };
  const wasAirborne = !plane.onGround;
  let controls;
  if (demoMode) {
    const target = state.nextRing < state.rings.length
      ? demoTarget(state)
      : { x: 0, y: 26, z: -240, speed: 41, low: true };
    controls = autopilotControls(plane, target, dt);
    controls.flaps = state.nextRing >= state.rings.length;
    state.flaps = controls.flaps;
  } else {
    controls = input.controls(canvas.clientWidth, canvas.clientHeight);
  }
  state.brake = controls.brake;
  stepFlight(plane, controls, dt);
  judgeGate(prevPos);
  judgeGround(wasAirborne);
  if (state.phase !== 'flying') return;

  if (plane.stalled && state.time > state.stallBuzzAt) {
    audio.stallBuzz();
    state.stallBuzzAt = state.time + 0.55;
  }
  if (state.elapsed > MISSIONS[state.missionIndex].timeLimit) {
    endSortie(false, 'Out of time — the valley light fades and the sortie is called off.');
  } else if (plane.fuel <= 0 && plane.onGround && plane.speed < 3) {
    endSortie(false, 'Out of fuel and out of options. A farmer offers you tea and a tow.');
  }
  audio.update(plane, true);
}

// Title demo: gates light up as the autopilot threads them, no score.
function judgeGateQuiet() {
  const ring = state.rings[state.nextRing];
  if (!ring) return;
  const d = Math.hypot(ring.x - state.plane.x, ring.y - state.plane.y, ring.z - state.plane.z);
  if (d < ring.radius) {
    ring.passed = true;
    state.ringsPassed++;
    state.nextRing++;
    if (state.nextRing >= state.rings.length) {
      state.rings = buildRings(state.missionIndex);
      state.nextRing = 0; state.ringsPassed = 0;
    }
  }
}

function drawSmoke(cam) {
  for (const puff of state.smoke) {
    const s = cam.project(puff.x, puff.y, puff.z);
    if (!s) continue;
    const r = puff.r / s.depth * cam.focal;
    const alpha = clamp(0.5 - puff.life * 0.09, 0.05, 0.5);
    ctx.fillStyle = 'rgba(52,54,58,' + alpha.toFixed(2) + ')';
    ctx.beginPath(); ctx.arc(s.x, s.y, Math.max(2, r), 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(240,130,50,' + (alpha * 0.7).toFixed(2) + ')';
    ctx.beginPath(); ctx.arc(s.x, s.y + r * 0.4, Math.max(1.5, r * 0.45), 0, Math.PI * 2); ctx.fill();
  }
}

function resize() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(window.innerWidth * dpr);
  canvas.height = Math.round(window.innerHeight * dpr);
  canvas.style.width = window.innerWidth + 'px';
  canvas.style.height = window.innerHeight + 'px';
}
window.addEventListener('resize', resize);
resize();

// Screenshot / attract-mode setups: a named scenario places the aircraft so
// the autopilot flies a photogenic line through real gameplay.
function setupShot(name) {
  const place = (mission, nextRing, x, y, z, heading, speed, score) => {
    startSortie(mission);
    state.nextRing = nextRing;
    state.ringsPassed = nextRing;
    state.rings.forEach((ring, i) => { ring.passed = i < nextRing; });
    Object.assign(state.plane, { x, y, z, heading, speed, throttle: 0.78, pitch: 0.01, bank: 0 });
    state.score = score;
    state.elapsed = 64;
    state.banner = '';
    state.bannerUntil = 0;
  };
  if (name === 'cover') place(0, 6, -585, 138, 1425, -0.72, 56, 3650);
  else if (name === 'canyon') place(1, 2, 985, 352, 1480, 0.55, 62, 1250);
  else if (name === 'landing') {
    place(0, 8, 8, 66, -700, -0.02, 43, 5200);
    state.plane.throttle = 0.34;
    state.elapsed = 172;
  } else if (name === 'title') {
    toTitle();
  } else if (demoMode) {
    startSortie(0);
  }
}
if (demoMode) setupShot(shotMode || 'demo');
else toTitle();

let lastTimestamp = performance.now();
function frame(now) {
  const dt = clamp((now - lastTimestamp) / 1000, 0.001, 0.05);
  lastTimestamp = now;
  update(dt);
  const w = canvas.width, h = canvas.height;
  const cam = renderWorld(ctx, w, h, state);
  if (state.phase === 'title') drawTitle(ctx, w, h, state);
  else {
    drawHud(ctx, cam, state);
    if (state.phase === 'paused') drawPause(ctx, w, h);
    if (state.phase === 'won' || state.phase === 'crashed') {
      drawSmoke(cam);
      drawDebrief(ctx, w, h, state);
    }
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
