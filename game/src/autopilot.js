// A simple autopilot that flies the demo behind the title screen and the
// ?demo=1 attract mode: it steers for the next gate (or a holding pattern
// over the valley), manages throttle for a target speed, and flares for
// the strip when the course is done. It produces the same control shape
// the player's keyboard does, so the flight model cannot tell them apart.

import { clamp, angleDelta } from './config.js';
import { terrainHeight } from './world.js';

export function autopilotControls(plane, target, dt) {
  const dx = target.x - plane.x;
  const dz = target.z - plane.z;
  const dist = Math.hypot(dx, dz);
  const desiredHeading = Math.atan2(dx, dz);
  const headingError = angleDelta(plane.heading, desiredHeading);

  // Bank toward the target, harder when it is far off the nose.
  const roll = clamp(headingError * 1.5, -1, 1);

  // Pitch for the target altitude, but never dive at the ground: keep a
  // floor of safe height above the terrain ahead.
  const groundAhead = terrainHeight(
    plane.x + Math.sin(plane.heading) * 260,
    plane.z + Math.cos(plane.heading) * 260);
  // On final approach (target.low) the strip itself is the floor.
  const safeY = target.low ? target.y : Math.max(target.y, groundAhead + 85);
  const climbError = (safeY - plane.y) / Math.max(180, dist);
  let pitch = clamp(climbError * 2.4 - plane.pitch * 0.9, -1, 1);
  if (plane.speed < 36) pitch = Math.min(pitch, -0.35);   // protect the stall margin

  // Throttle for a target speed: faster in a straight line, slower turning.
  const targetSpeed = target.speed ?? (Math.abs(headingError) > 0.7 ? 44 : 60);
  const throttleDelta = clamp((targetSpeed - plane.speed) * 0.09, -0.6, 0.6);

  return { pitch, roll, rudder: clamp(headingError * 0.4, -0.5, 0.5), throttleDelta, brake: false, flaps: false };
}

// Where the demo pilot is heading: the next gate, then a gentle circuit
// back over the airfield so the title background never leaves the valley.
export function demoTarget(state) {
  const ring = state.rings[state.nextRing];
  if (ring) return { x: ring.x, y: ring.y, z: ring.z, speed: 60 };
  const t = state.time * 0.11;
  return { x: Math.sin(t) * 620, y: 230, z: 900 + Math.cos(t) * 620, speed: 54 };
}
