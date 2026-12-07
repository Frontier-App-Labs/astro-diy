// His springs: every moving value is a damped spring stepped at 1/240 s, as on the website.
const DT = 1 / 240;

export class Spring {
  constructor(value = 0, omega = 24, zeta = 0.62) { this.x = value; this.v = 0; this.target = value; this.omega = omega; this.zeta = zeta; }
  set(target, omega, zeta) { this.target = target; if (omega !== undefined) { this.omega = omega; this.zeta = zeta ?? this.zeta; } }
  jump(value) { this.x = value; this.v = 0; this.target = value; }
  step() { const a = -this.omega * this.omega * (this.x - this.target) - 2 * this.zeta * this.omega * this.v; this.v += a * DT; this.x += this.v * DT; }
  get settled() { return Math.abs(this.x - this.target) < 0.0005 && Math.abs(this.v) < 0.005; }
}

/** Steps a set of springs for the real time that passed; returns true while anything is still moving. */
export class Clock {
  constructor() { this.acc = 0; this.last = null; }
  advance(now, springs) {
    if (this.last === null) this.last = now;
    this.acc += Math.min(0.1, (now - this.last) / 1000); this.last = now;
    let moving = false;
    while (this.acc >= DT) { for (const s of springs) s.step(); this.acc -= DT; }
    for (const s of springs) if (!s.settled) { moving = true; break; }
    return moving;
  }
}

export const SPRINGS = {
  block: [24, 0.62],     // his default for an expression change
  lid: [46, 0.85],       // into a blink or wink
  laugh: [24, 0.58],     // into a laugh
  place: [14, 0.95],     // things moving across the screen: no bounce
  slow: [6, 1.0],        // breathing, dimming
};
