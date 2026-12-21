// Keyboard and mouse controls. Keys are tracked as a held set; the mouse
// steers while its button is held, offset from screen centre acting as a
// stick. Discrete commands (pause, restart, mission pick) are queued as
// events for the game state machine to consume once.

export class Input {
  constructor(canvas) {
    this.keys = new Set();
    this.events = [];
    this.mouse = { down: false, x: 0, y: 0 };
    this.canvas = canvas;

    window.addEventListener('keydown', (e) => {
      const key = e.key.toLowerCase();
      if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(key)) e.preventDefault();
      if (!e.repeat) this.events.push(key);
      this.keys.add(key);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()));
    window.addEventListener('blur', () => this.keys.clear());

    canvas.addEventListener('mousedown', (e) => {
      this.mouse.down = true;
      this.mouse.x = e.clientX; this.mouse.y = e.clientY;
      this.events.push('mousedown');
    });
    window.addEventListener('mouseup', () => { this.mouse.down = false; });
    window.addEventListener('mousemove', (e) => {
      this.mouse.x = e.clientX; this.mouse.y = e.clientY;
    });
    canvas.addEventListener('touchstart', (e) => {
      const t = e.touches[0];
      this.mouse.down = true; this.mouse.x = t.clientX; this.mouse.y = t.clientY;
      this.events.push('mousedown');
      e.preventDefault();
    }, { passive: false });
    canvas.addEventListener('touchmove', (e) => {
      const t = e.touches[0];
      this.mouse.x = t.clientX; this.mouse.y = t.clientY;
      e.preventDefault();
    }, { passive: false });
    canvas.addEventListener('touchend', () => { this.mouse.down = false; });
  }

  held(...keys) { return keys.some((k) => this.keys.has(k)); }
  takeEvents() { const ev = this.events; this.events = []; return ev; }

  // Analogue stick values for this frame, keyboard and mouse combined.
  controls(width, height) {
    let pitch = 0, roll = 0, rudder = 0, throttleDelta = 0;
    if (this.held('arrowup')) pitch += 1;
    if (this.held('arrowdown')) pitch -= 1;
    if (this.held('arrowleft', 'a')) roll -= 1;
    if (this.held('arrowright', 'd')) roll += 1;
    if (this.held('q')) rudder -= 1;
    if (this.held('e')) rudder += 1;
    if (this.held('w', 'shift')) throttleDelta += 0.55;
    if (this.held('s', 'control')) throttleDelta -= 0.55;

    if (this.mouse.down) {
      const dx = (this.mouse.x - width / 2) / (width / 2);
      const dy = (this.mouse.y - height / 2) / (height / 2);
      roll += clampStick(dx * 1.5);
      pitch += clampStick(-dy * 1.5);
    }
    return {
      pitch: clampStick(pitch),
      roll: clampStick(roll),
      rudder,
      throttleDelta,
      brake: this.held('b', ' '),
      flaps: this.flapsDown === true,
    };
  }
}

function clampStick(v) { return v < -1 ? -1 : v > 1 ? 1 : v; }
