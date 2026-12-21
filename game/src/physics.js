// Flight model: a forgiving arcade simulation with real consequences.
// Throttle, pitch and bank feed speed, climb and turn rate; flying slowly
// stalls the wing, diving builds speed, fuel burns, and the ground judges
// every arrival as a landing, a rough arrival or a crash.

import { PLANE, WORLD, clamp, angleDelta } from './config.js';
import { terrainHeight, onRunway } from './world.js';

export function newPlaneState() {
  return {
    x: 0, y: 150, z: -260,          // airborne on the runway centreline
    heading: 0, pitch: 0.02, bank: 0,
    speed: 52, throttle: 0.72,
    fuel: PLANE.startFuel, damage: 0,
    verticalSpeed: 0, gForce: 1, stalled: false,
    onGround: false, propAngle: 0,
  };
}

// controls: { pitch: -1..1 (nose up positive), roll: -1..1, rudder, throttleDelta, brake, flaps }
export function stepFlight(plane, controls, dt) {
  const p = plane;
  p.throttle = clamp(p.throttle + controls.throttleDelta * dt, 0, PLANE.maxThrottle);
  if (p.fuel <= 0) p.throttle = Math.max(0, p.throttle - dt * 0.8);

  const authority = clamp(p.speed / PLANE.cruiseSpeed, 0.25, 1.25);
  const targetBank = controls.roll * PLANE.maxBank;
  p.bank += clamp(targetBank - p.bank, -PLANE.rollRate * dt, PLANE.rollRate * dt);
  if (Math.abs(controls.roll) < 0.05) p.bank *= Math.max(0, 1 - dt * 0.7); // gentle self-level

  p.stalled = p.speed < PLANE.stallSpeed && !p.onGround;
  const pitchInput = controls.pitch * PLANE.pitchRate * authority;
  p.pitch = clamp(p.pitch + pitchInput * dt, -0.72, 0.62);
  if (p.stalled) p.pitch = Math.max(-0.55, p.pitch - dt * 0.9);            // nose drops
  if (Math.abs(controls.pitch) < 0.05 && !p.stalled) {
    p.pitch += (0.01 - p.pitch) * Math.min(1, dt * 0.55);                  // trim to level
  }

  // Speed: engine thrust against drag, gravity along the flight path,
  // extra drag in a hard turn, with flaps down or on the brakes.
  const thrust = p.throttle * 15.5;
  const drag = 0.0021 * p.speed * p.speed + Math.abs(p.bank) * 2.4
             + (controls.flaps ? 3.2 : 0) + (controls.brake ? 7 : 0);
  const gravity = -Math.sin(p.pitch) * 9.81 * 1.55;
  p.speed = clamp(p.speed + (thrust - drag + gravity) * dt, 0, PLANE.maxSpeed + 26);
  if (p.onGround) p.speed = Math.max(0, p.speed - dt * (controls.brake ? 16 : 3.5));

  // Turn: banked lift swings the nose; rudder trims it.
  const turnRate = Math.sin(p.bank) * PLANE.turnGain * clamp(52 / Math.max(26, p.speed), 0.55, 1.5);
  p.heading += (turnRate + controls.rudder * 0.22) * dt;
  p.gForce = 1 / Math.max(0.35, Math.cos(p.bank)) + Math.max(0, controls.pitch) * 0.8;

  const climb = Math.sin(p.pitch) * p.speed - (p.stalled ? 11 : 0)
              + (controls.flaps && p.speed > 26 ? 1.6 : 0);
  p.verticalSpeed = climb;
  const groundSpeed = Math.cos(p.pitch) * p.speed;
  p.x += Math.sin(p.heading) * groundSpeed * dt;
  p.z += Math.cos(p.heading) * groundSpeed * dt;
  p.y += climb * dt;
  if (p.y > WORLD.ceiling) { p.y = WORLD.ceiling; p.pitch = Math.min(p.pitch, 0); }

  p.fuel = Math.max(0, p.fuel - PLANE.fuelBurn * p.throttle * dt);
  p.propAngle += dt * (6 + p.throttle * 46);
  return p;
}

// What the ground does to the plane this frame. Returns null while safely
// airborne, otherwise an outcome the game state machine acts on.
export function groundContact(plane) {
  const p = plane;
  const ground = terrainHeight(p.x, p.z);
  const clearance = p.y - ground;
  if (clearance > 2.2) { p.onGround = false; return null; }

  const sink = -p.verticalSpeed;
  const levelEnough = Math.abs(p.bank) < 0.32 && p.pitch > -0.34 && p.pitch < 0.4;
  const runway = onRunway(p.x, p.z);
  const water = ground < 1.5;

  if (water) return { kind: 'crash', reason: 'You ditched in the sea. The coast guard sends its regards.' };
  if (sink > 7.5 || !levelEnough && sink > 3.2) {
    return { kind: 'crash', reason: runway
      ? 'You slammed into the strip. The tower felt that one.'
      : 'You flew into the hillside. Windvalley keeps its wrecks.' };
  }
  if (p.speed > 62 && !runway) {
    return { kind: 'crash', reason: 'Too fast for a field landing — the fence won.' };
  }
  p.y = ground + 2.2;
  p.onGround = true;
  if (sink > 3.4) p.damage = Math.min(100, p.damage + 26);
  else if (sink > 2.2) p.damage = Math.min(100, p.damage + 10);
  return {
    kind: runway ? 'runway' : 'field',
    sink,
    smooth: sink < 1.5 && levelEnough,
    headingError: Math.abs(angleDelta(p.heading, 0)),
  };
}

// Ring crossing test between the previous and current position: the segment
// must pierce the gate disc, and we report how close to the centre it was.
export function ringCrossing(prev, now, ring) {
  const dPrev = (prev.x - ring.x) * ring.nx + (prev.z - ring.z) * ring.nz;
  const dNow = (now.x - ring.x) * ring.nx + (now.z - ring.z) * ring.nz;
  if (dPrev === 0 || Math.sign(dPrev) === Math.sign(dNow)) return null;
  const t = dPrev / (dPrev - dNow);
  const cx = prev.x + (now.x - prev.x) * t;
  const cy = prev.y + (now.y - prev.y) * t;
  const cz = prev.z + (now.z - prev.z) * t;
  // Lateral offset inside the gate plane: sideways and vertical.
  const side = (cx - ring.x) * ring.nz - (cz - ring.z) * ring.nx;
  const up = cy - ring.y;
  const offset = Math.hypot(side, up);
  if (offset > ring.radius) return null;
  return { offset, center: offset < ring.radius / 3, altitude: cy };
}
