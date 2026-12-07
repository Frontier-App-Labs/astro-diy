// The face: at most twelve black blocks on his grid, every edge its own spring.
//
// How he waits. A state he can be in for minutes (thinking, working, asking, listening) is built
// like his idle: one held pose, and now and then, at uneven times, something small: a blink, a
// squint, a glance. Never the same thing on a beat. With motion reduced nothing slides, but he
// still blinks (lids simply down, then up) and his mouth still has two positions when he talks.
import { HIM } from '../../core/geometry.js';
import { Spring, SPRINGS } from '../../core/spring.js';
import { EYE, MOUTH, RIGHT_EYE_COLUMN, listenMouth, mirrored, talkMouth, thinkMouth } from './poses.js';

const NS = 'http://www.w3.org/2000/svg';
const SLOTS = 4;
const rand = (a, b) => a + Math.random() * (b - a);
// Most blinks come every two to six seconds; now and then two close together, now and then a long stare.
const nextBlink = () => { const r = Math.random(); return r < 0.15 ? 350 + Math.random() * 400 : r < 0.85 ? 2000 + Math.random() * 4000 : 6500 + Math.random() * 4000; };
const BLINKS = new Set(['idle', 'attentive', 'listening', 'talking', 'thinking', 'working', 'asking', 'stopped']);
// Where he looks while he thinks it over: up and to either side, level to either side, high near the middle.
const THINK_AT = [[-1, -1.5], [1, -1.5], [-1, -0.4], [1, -0.4], [-0.45, -2.1], [0.5, -1.9]];

class Block {
  constructor(el) { this.el = el; this.l = new Spring(); this.t = new Spring(); this.r = new Spring(); this.b = new Spring(); this.k = new Spring(); this.last = ''; }
  get springs() { return [this.l, this.t, this.r, this.b, this.k]; }
  /** rect = [firstCol, firstRow, lastCol, lastRow] (inclusive) or null to fold away. */
  to(rect, [omega, zeta], jump = false) {
    if (rect) {
      const [c0, r0, c1, r1] = rect;
      if (this.k.x < 0.05 && this.k.target < 0.05) { const cx = (c0 + c1 + 1) / 2, cy = (r0 + r1 + 1) / 2; this.l.jump(cx); this.r.jump(cx); this.t.jump(cy); this.b.jump(cy); }
      this.l.set(c0, omega, zeta); this.t.set(r0, omega, zeta); this.r.set(c1 + 1, omega, zeta); this.b.set(r1 + 1, omega, zeta); this.k.set(1, omega, zeta);
    } else {
      const cx = (this.l.target + this.r.target) / 2, cy = (this.t.target + this.b.target) / 2;
      this.l.set(cx, omega, zeta); this.r.set(cx, omega, zeta); this.t.set(cy, omega, zeta); this.b.set(cy, omega, zeta); this.k.set(0, omega, zeta);
    }
    if (jump) for (const s of this.springs) s.jump(s.target);
  }
}

class Feature {
  constructor(group) { this.blocks = Array.from({ length: SLOTS }, () => { const el = document.createElementNS(NS, 'rect'); group.appendChild(el); return new Block(el); }); this.key = null; }
  pose(rects, spring, { dx = 0, jump = false, key = null } = {}) {
    if (key !== null && key === this.key && !jump) return;      // already making this shape
    this.key = key;
    for (let i = 0; i < SLOTS; i++) { const r = rects[i]; this.blocks[i].to(r ? [r[0] + dx, r[1], r[2] + dx, r[3]] : null, spring, jump); }
  }
  get springs() { return this.blocks.flatMap(b => b.springs); }
}

export class Face {
  constructor(svg, { reducedMotion = false } = {}) {
    this.g = document.createElementNS(NS, 'g'); this.g.setAttribute('class', 'face'); svg.appendChild(this.g);
    this.left = new Feature(this.g); this.right = new Feature(this.g); this.mouth = new Feature(this.g);
    this.cx = new Spring(0, ...SPRINGS.place); this.cy = new Spring(0, ...SPRINGS.place); this.cell = new Spring(20, ...SPRINGS.place);
    this.gx = new Spring(0, 18, 0.8); this.gy = new Spring(0, 18, 0.8);       // where he is looking, in cells
    this.apart = new Spring(0, 18, 0.8);                                      // eyes moved apart, in cells each (looking out for something)
    this.bob = new Spring(0, ...SPRINGS.slow); this.sink = new Spring(0, 20, 0.6); this.lean = new Spring(1, 16, 0.75); this.pressed = new Spring(1, 40, 0.85);
    this.tilt = new Spring(0, 16, 0.7); this.open = new Spring(0, 42, 0.8);  // mouth opening while listening (and while talking with no sound)
    this.say = new Spring(0, 34, 0.85);                                      // his face dips a touch with each loud syllable
    this.track = null;                                                       // what his mouth does for the sentence he is saying
    this.turn = new Spring(0.25, 14, 0.9);                                   // how far the mouth follows the eyes: more when the whole face turns
    this.reduced = reducedMotion;
    this.state = null; this.opts = {}; this.since = 0; this.timers = {}; this.placed = false; this.lastTilt = ''; this.cur = null;
    this.all = [...this.left.springs, ...this.right.springs, ...this.mouth.springs, this.cx, this.cy, this.cell, this.gx, this.gy, this.apart, this.bob, this.sink, this.lean, this.pressed, this.tilt, this.open, this.turn, this.say];
    this.set('idle', {}, performance.now(), true);
  }

  /** Where he sits and how big: centre in px and the size of one grid cell in px. */
  place({ cx, cy, cell }, jump = false) {
    this.cx.set(cx); this.cy.set(cy); this.cell.set(cell);
    if (jump || !this.placed || this.reduced) { this.cx.jump(cx); this.cy.jump(cy); this.cell.jump(cell); }
    this.placed = true;
  }

  /** How loud: the owner's voice while listening, his own while talking (0..1). */
  level(v) { this.levelValue = Math.max(0, Math.min(1, v)); this.levelAt = performance.now(); }
  /**
   * The sentence he is saying: `track` = { step, open, wide } (one digit per step, see the bridge's
   * mouth.mjs) and `t0`, the moment its sound starts, on this page's own clock. null when he stops.
   */
  speak(track, t0 = 0) { this.track = track && track.open ? { step: track.step || 20, open: track.open, wide: track.wide || '', t0 } : null; }
  /** Words arrived (used to move the mouth when there is no sound). */
  pulse() { this.pulseAt = performance.now(); }
  /** A finger on him: he comes forward a little the moment it lands, and settles when it lifts. */
  press(on) { this.pressed.set(on ? 1.035 : 1, on ? 60 : 30, 0.85); if (this.reduced) this.pressed.jump(this.pressed.target); }

  set(state, opts = {}, now = performance.now(), jump = false) {
    const same = state === this.state && JSON.stringify(opts) === JSON.stringify(this.opts);
    if (same) return;
    const changed = state !== this.state; const fromTalk = this.state === 'talking' && changed;
    this.state = state; this.opts = opts;
    if (changed) { this.since = now; this.timers = {}; }
    this.applyPose(now, jump || this.reduced);
    if (fromTalk) for (const s of this.mouth.springs) s.jump(s.target);   // from his talking mouth to the next shape in one step: the talking blocks do not morph through a broken shape
  }

  /** His eyes when they are not blinking. While the lids are down this is only remembered; they open to it. */
  eyes(leftShape, rightShape, spring, jump, key) {
    this.cur = { left: leftShape, right: rightShape, key };
    if (this.timers.blinking) return;
    this.left.pose(leftShape, spring, { jump, key: `L:${key}` });
    this.right.pose(rightShape, spring, { dx: RIGHT_EYE_COLUMN, jump, key: `R:${key}` });
  }

  /** Lids down for `hold` ms, then back to whatever his eyes are by then. A wink is the right eye only. */
  /** One beat of his wince: something he tried did not work. */
  wince(now) { this.blink(now, 380, false, EYE.squint, 'wince'); }
  blink(now, hold = 150, wink = false, shape = EYE.lid, name = 'lid') {
    const T = this.timers; T.blinking = true; T.blinkEnd = now + hold + 70;
    if (!wink) this.left.pose(shape, SPRINGS.lid, { jump: this.reduced, key: `L:${name}` });
    this.right.pose(shape, SPRINGS.lid, { dx: RIGHT_EYE_COLUMN, jump: this.reduced, key: `R:${name}` });
  }

  applyPose(now, jump = false) {
    const B = SPRINGS.block, L = SPRINGS.lid;
    const m = (shape, key, spring = B) => this.mouth.pose(shape, spring, { jump, key });
    let tilt = 0, lean = 1;
    switch (this.state) {
      case 'idle': this.eyes(EYE.open, EYE.open, B, jump, 'open'); m(this.opts.smile ? MOUTH.smile : MOUTH.flat, this.opts.smile ? 'smile' : 'flat'); break;
      case 'attentive': this.eyes(EYE.keen, EYE.keen, B, jump, 'keen'); m(MOUTH.mid, 'mid'); break;         // he has your request
      case 'listening': this.eyes(EYE.tall, EYE.tall, B, jump, 'tall'); lean = 1.04; break;                 // mouth follows the level in behave()
      case 'heard': this.eyes(EYE.open, EYE.lid, B, jump, 'wink'); m(MOUTH.smile, 'smile'); break;          // his wink: got it
      case 'waking': this.eyes(EYE.lid, EYE.lid, L, jump, 'lid'); m(MOUTH.flat, 'flat'); break;             // his straight-mouth blink, held
      case 'thinking': break;                                                                               // all of it is in behave()
      case 'working': this.eyes(EYE.narrow, EYE.narrow, B, jump, 'narrow'); m(this.opts.tool === 'read' ? MOUTH.short : MOUTH.work, this.opts.tool === 'read' ? 'short' : 'work'); break;   // where he looks is in behave(); reading has its own mouth, pressed and still
      case 'talking': this.eyes(EYE.open, EYE.open, B, jump, 'open'); break;                                // mouth follows the sound in behave()
      case 'asking': if (this.opts.sayso) { this.eyes(EYE.sayso, EYE.sayso, B, jump, 'sayso'); m(MOUTH.short, 'short'); break; }   // waiting for your say-so: both brows up, mouth pressed
        this.eyes(EYE.brow, EYE.open, B, jump, 'ask'); m(MOUTH.ask, 'ask'); break;             // waiting on you: level, one brow up; where he looks is in behave()
      case 'pleased': this.eyes(EYE.laugh, EYE.laugh, SPRINGS.laugh, jump, 'laugh'); m(this.opts.big ? MOUTH.laugh : MOUTH.smile, this.opts.big ? 'laugh' : 'smile', SPRINGS.laugh); break;   // his whole laugh when a long job is done
      case 'stopped': this.eyes(EYE.lowered, EYE.lowered, B, jump, 'lowered'); m(MOUTH.tiny, 'tiny'); break;   // he lets it go: eyes lowered, mouth small; a dip and one slow blink in behave()
      case 'trouble': m(MOUTH.wave, 'wave'); break;                                                         // eyes set in behave()
      case 'away': this.eyes(EYE.hollow, EYE.hollow, B, jump, 'hollow'); m(MOUTH.short, 'short'); break;
      case 'pairing': this.eyes(EYE.hollow, EYE.open, B, jump, 'pair'); m(MOUTH.flat, 'flat'); break;
      case 'asleep': this.eyes(EYE.shut, EYE.shut, B, jump, 'shut'); m(MOUTH.tiny, 'tiny'); break;
      default: this.eyes(EYE.open, EYE.open, B, jump, 'open'); m(MOUTH.flat, 'flat');
    }
    if (!['thinking', 'working'].includes(this.state)) { const look = this.state === 'attentive' || this.state === 'asking' ? this.opts.look : null; this.gx.set(look ? look[0] : 0); this.gy.set(look ? look[1] : 0); this.apart.set(0); }
    this.tilt.set(tilt); this.lean.set(lean); this.turn.set(this.state === 'thinking' ? 0.55 : 0.25);
    if (jump) for (const s of [this.gx, this.gy, this.apart, this.tilt, this.lean, this.turn]) s.jump(s.target);
    this.behave(now, jump);
  }

  /** Everything he does over time inside a state. */
  behave(now, jump = false) {
    const t = Math.max(0, now - this.since); const T = this.timers; const B = SPRINGS.block, L = SPRINGS.lid;
    const st = this.state; const still = this.reduced;
    // --- the mouth follows sound ---
    if (st === 'listening') this.mouth.pose(listenMouth(0.3), [60, 1], { jump: jump || still, key: 'listen' });   // still while he listens: the rim round the visor carries your voice
    if (st === 'talking') {
      let o = this.open.x, w = 0.5 + 0.3 * Math.sin(now / 370);             // no sound: the words set the pace (see below), the shape drifts
      const tr = this.track;
      if (tr) {
        const f = (now - tr.t0) / tr.step; const i = Math.floor(f), a = f - i;
        const at = (str, j, d) => (j < 0 || j >= str.length ? d : (str.charCodeAt(j) - 48) / 9);
        o = at(tr.open, i, 0) * (1 - a) + at(tr.open, i + 1, 0) * a;
        w = at(tr.wide, i, 0.5) * (1 - a) + at(tr.wide, i + 1, 0.5) * a;
        this.say.set(still ? 0 : o * 0.11);
      } else this.say.set(0);
      if (still) { const sounding = tr ? o > 0.3 : now - (this.pulseAt ?? 0) < 900 && Math.floor(now / 280) % 2; this.mouth.pose(talkMouth(sounding ? 0.7 : 0.1, 0.5), [60, 1], { jump: true, key: null }); }   // two positions when nothing may slide
      else this.mouth.pose(talkMouth(o, w), tr ? [95, 1] : [60, 1], { jump, key: null });
    } else if (this.say.target) this.say.set(0);
    // --- thinking: he looks up and away and stays there; small things happen now and then ---
    if (st === 'thinking') {
      if (T.side === undefined) { T.ti = Math.floor(Math.random() * THINK_AT.length); T.side = THINK_AT[T.ti][0] < 0 ? -1 : 1; T.holdUntil = now + rand(4000, 13000); T.nextAt = now + rand(1500, 3500); T.hmmUntil = still ? Infinity : 0; T.drift = [0, 0]; T.driftUntil = 0; T.slowUntil = 0; }
      if (!still && !T.blinking) {
        if (now >= T.holdUntil) {                                   // look the other way: through a blink, or with one slow glance across
          let ti = T.ti; while (ti === T.ti) ti = Math.floor(Math.random() * THINK_AT.length); T.ti = ti; T.side = THINK_AT[ti][0] < 0 ? -1 : 1; T.holdUntil = now + rand(4000, 13000); T.nextAt = now + rand(1800, 4200);   // somewhere else to look, not just the other side
          if (Math.random() < 0.6) this.blink(now, 220); else T.slowUntil = now + 1000;
        } else if (now >= T.nextAt) {                               // or something small, or nothing
          const r = Math.random(); T.nextAt = now + rand(1800, 4600);
          if (r < 0.3) T.hmmUntil = now + rand(600, 950);
          else if (r < 0.55) { T.drift = [rand(-0.6, 0.6), rand(-0.3, 0.4)]; T.driftUntil = now + rand(900, 2000); }
        }
      }
      const side = T.side; const hmm = now < T.hmmUntil; const drift = now < T.driftUntil ? T.drift : [0, 0]; const slow = now < T.slowUntil;
      const near = hmm ? EYE.turnedSquint : EYE.turned, far = hmm ? EYE.squint : EYE.open;
      this.eyes(side < 0 ? near : far, side > 0 ? mirrored(near) : far, B, jump, `think:${side}:${hmm}`);
      const at = THINK_AT[T.ti ?? 0];
      this.gx.set(at[0] * 2.2 + drift[0], slow ? 6 : 18, slow ? 1 : 0.8); this.gy.set(at[1] + drift[1]); this.tilt.set(side * 2.2 * Math.min(1, Math.abs(at[0]) + 0.3), slow ? 6 : 16, slow ? 1 : 0.7);
      this.mouth.pose(thinkMouth(side, hmm), slow ? [8, 1] : B, { jump, key: `think:${side}:${hmm}` });
    }
    // --- working: narrowed on the job ---
    if (st === 'working') {
      const tool = this.opts.tool ?? 'other'; const [lx, ly] = this.opts.look ?? [0, 0];
      if (tool === 'search') {                                      // looking out for it: eyes apart, two or three glances, then a rest
        this.apart.set(0.7);
        if (!still) {
          if (T.left === undefined) { T.left = 0; T.restUntil = now + rand(300, 900); T.g = 0; }
          if (T.left > 0 && now >= T.glanceAt) { T.g = (T.g >= 0 ? -1 : 1) * rand(0.7, 1.3); T.left--; T.glanceAt = now + rand(240, 430); if (!T.left) T.restUntil = now + rand(1000, 3000); }
          else if (T.left === 0 && now >= T.restUntil) { T.left = Math.random() < 0.5 ? 2 : 3; T.glanceAt = now; if (Math.random() < 0.4) T.g = 0; }
        }
        this.gx.set(lx * 0.5 + (T.g ?? 0)); this.gy.set(ly * 0.5);
      } else if (tool === 'read') {                                 // head down in it: eyes lowered and drawn together, lines of different lengths, sometimes a stop at the end of one
        this.apart.set(-0.55);
        if (!still) {
          if (T.lineStart === undefined || now >= T.lineEnd + T.pause) { T.lineStart = now; T.lineLen = rand(1400, 2600); T.lineEnd = now + T.lineLen; T.pause = Math.random() < 0.3 ? rand(300, 900) : 40; }
          this.gx.set(-1 + Math.min(1, (now - T.lineStart) / T.lineLen) * 2, 30, 1);
        } else this.gx.set(0);
        this.gy.set(1.3);
      } else if (tool === 'write') {                                // putting it into words: eyes low, short strokes along a line, now and then a pause to look it over
        this.apart.set(-0.2);
        if (!still) {
          if (T.strokeAt === undefined || now >= T.strokeAt) { const pause = Math.random() < 0.25; T.strokeTo = pause ? 0 : (T.strokeTo ?? -0.6) >= 0.4 ? -0.7 : (T.strokeTo ?? -0.6) + rand(0.25, 0.5); T.strokeAt = now + (pause ? rand(900, 1800) : rand(380, 760)); T.lift = pause; }
          this.gx.set(T.strokeTo, 18, 1); this.gy.set(T.lift ? 0.4 : 1.1);
        } else { this.gx.set(0); this.gy.set(1.1); }
      } else { this.apart.set(0); this.gx.set(lx); this.gy.set(ly); }
    }
    if (st === 'waking' && !still) {
      if (T.peekAt === undefined) T.peekAt = now + rand(2600, 4200);
      if (now >= T.peekAt && !T.peeking) {
        // How far into the minute the first answer takes: the peek opens wider and stays longer, and near the end both eyes open.
        const p = Math.min(1, (now - this.since + 3000) / 60000); const shape = [[0, 1.6 - 1.2 * p, 3, Math.min(3, 2.6 + 0.4 * p)]]; T.peekEnd = now + 700 + 800 * p;
        T.peeking = p > 0.75 ? 'both' : Math.random() < 0.5 ? 'L' : 'R';
        if (T.peeking !== 'R') this.left.pose(shape, B, { key: 'peek' }); if (T.peeking !== 'L') this.right.pose(shape, B, { dx: RIGHT_EYE_COLUMN, key: 'peek' });
      }
      if (T.peeking && now >= T.peekEnd) { if (T.peeking !== 'R') this.left.pose(EYE.lid, L, { key: 'lid' }); if (T.peeking !== 'L') this.right.pose(EYE.lid, L, { dx: RIGHT_EYE_COLUMN, key: 'lid' }); T.peeking = null; T.peekAt = now + rand(3200, 5200); }
    }
    if (st === 'trouble') {
      if (t < 1400 && !still) { const f = Math.floor(t / 95) % 4; if (T.frame !== f) { T.frame = f; this.left.pose(EYE[`spin${f}`], [70, 1], { key: `spin${f}` }); this.right.pose(EYE[`spin${(f + 2) % 4}`], [70, 1], { dx: RIGHT_EYE_COLUMN, key: `spin${(f + 2) % 4}` }); } }
      else this.eyes(EYE.low, EYE.low, B, jump, 'low');
    }
    if (st === 'stopped') { this.sink.set(t < 60 ? 0.5 : 0); if (!T.slowBlink && t > 520) { T.slowBlink = true; this.blink(now, 380); } }   // he takes it: a dip, then one slow blink
    else if (st === 'attentive' && !still) this.sink.set(t < 40 ? 0.6 : 0);
    else this.sink.set(0);
    // --- his blink, at uneven times, in every state where he has eyes to blink ---
    if (BLINKS.has(st)) {
      if (T.blinkAt === undefined) T.blinkAt = now + (st === 'thinking' ? rand(3000, 7000) : nextBlink());
      { const wink = st === 'idle' && Math.random() < 0.125; if (!T.blinking && now >= T.blinkAt) this.blink(now, wink ? 170 : 70, wink); }   // a blink is quick (shut for about a tenth of a second); a wink is held   // now and then, at rest, his wink
    }
    if (T.blinking && now >= T.blinkEnd) {
      T.blinking = false; T.blinkAt = now + (st === 'thinking' ? rand(3000, 7000) : nextBlink());
      const c = this.cur; if (c) this.eyes(c.left, c.right, B, still, c.key);
    }
    // --- looking around while idle ---
    if (st === 'idle' && !still) {
      if (T.lookAt === undefined) T.lookAt = now + rand(6000, 20000);
      if (!T.looking && now >= T.lookAt) { T.looking = true; T.lookEnd = now + rand(1200, 2600); const d = [[-1, 0], [1, 0], [0, -0.6], [-1, -0.6], [1, -0.6]][Math.floor(Math.random() * 5)]; this.gx.set(d[0]); this.gy.set(d[1]); }
      if (T.looking && now >= T.lookEnd) { T.looking = false; T.lookAt = now + rand(6000, 20000); this.gx.set(0); this.gy.set(0); }
    }
    // --- waiting on you: he looks at what he asked, and now and then at you, as if to say "well?" ---
    if (st === 'asking' && !still) {
      if (T.nudgeAt === undefined) T.nudgeAt = now + rand(4000, 9000);
      if (now >= T.nudgeAt) { T.nudgeEnd = now + rand(900, 1500); T.nudgeAt = now + rand(6000, 12000); }
      const look = this.opts.look ?? [0, 0]; const atYou = now < (T.nudgeEnd ?? 0);
      this.gx.set(atYou ? 0 : look[0]); this.gy.set(atYou ? 0 : look[1]);
    }
    // --- breathing ---
    if (still) this.bob.set(0);
    else {
      // Each breath its own length, so no state settles into one fixed cycle.
      const base = st === 'asleep' ? 9000 : st === 'waking' ? 7000 : 5000; const b = this.breath ?? (this.breath = { phase: 0, period: base, at: now });
      b.phase += ((now - b.at) / b.period) * Math.PI * 2; b.at = now;
      if (b.phase >= Math.PI * 2) { b.phase -= Math.PI * 2; b.period = base * rand(0.8, 1.3); }
      this.bob.set(Math.sin(b.phase) * (st === 'asleep' ? 0.3 : 0.2), 6, 1);
    }
    // --- the mouth opening follows the sound, or the arriving words ---
    let want = 0;
    if (st === 'listening') want = now - (this.levelAt ?? 0) < 250 ? this.levelValue : 0;
    if (st === 'talking' && !this.track && now - (this.levelAt ?? 0) < 250) want = this.levelValue;
    else if (st === 'talking' && !this.track && now - (this.pulseAt ?? 0) < 900) want = 0.3 + 0.5 * Math.abs(Math.sin(now / 95)) * (0.6 + 0.4 * Math.sin(now / 410));   // words, no sound: a chew that rises and falls
    this.open.set(want);
  }

  /** Call every frame after stepping the springs: writes only what changed. */
  render(now) {
    this.behave(now);
    const p = this.cell.x * this.lean.x * this.pressed.x; const o = HIM.overhang * p;
    const x0 = this.cx.x - 8 * p, y0 = this.cy.x - 7 * p + (this.bob.x + this.sink.x + this.say.x) * p;
    const draw = (feature, gx, gy) => {
      for (const b of feature.blocks) {
        const k = Math.max(0, Math.min(1, b.k.x));
        const w = Math.max(0, (b.r.x - b.l.x) * p + 2 * o * k), h = Math.max(0, (b.b.x - b.t.x) * p + 2 * o * k);
        const visible = k > 0.03 && w > 0.4 && h > 0.4;
        const key = visible ? `${(x0 + (b.l.x + gx) * p - o * k).toFixed(1)},${(y0 + (b.t.x + gy) * p - o * k).toFixed(1)},${w.toFixed(1)},${h.toFixed(1)}` : 'off';
        if (key === b.last) continue;
        b.last = key;
        if (!visible) { b.el.setAttribute('width', 0); b.el.setAttribute('height', 0); continue; }
        const [x, y] = key.split(',');
        b.el.setAttribute('x', x); b.el.setAttribute('y', y); b.el.setAttribute('width', w.toFixed(1)); b.el.setAttribute('height', h.toFixed(1));
        b.el.setAttribute('rx', Math.min(HIM.corner * p * k, w / 2, h / 2).toFixed(1));
      }
    };
    draw(this.left, this.gx.x - this.apart.x, this.gy.x); draw(this.right, this.gx.x + this.apart.x, this.gy.x);
    draw(this.mouth, this.gx.x * this.turn.x, this.gy.x * Math.max(0, this.turn.x - 0.25) * 1.2);
    const tilt = Math.abs(this.tilt.x) < 0.02 ? '' : `rotate(${this.tilt.x.toFixed(2)} ${this.cx.x.toFixed(1)} ${this.cy.x.toFixed(1)})`;
    if (tilt !== this.lastTilt) { this.lastTilt = tilt; if (tilt) this.g.setAttribute('transform', tilt); else this.g.removeAttribute('transform'); }
  }
}
