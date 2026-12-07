// Hearing. One microphone stream (the Pi's, through PipeWire) feeds two things:
//
//   an utterance: tap him and talk; ends by itself after a pause, then goes to the
//                 speech-to-text service named in ~/.config/astro-diy/stt.env
//   the wake phrase: when it is on, the Pi notices speech starting, and the start of that speech
//                 is sent to the same service with one question: does it begin with the phrase?
//                 If not, it is dropped at once and never shown or kept. If so, what follows the
//                 phrase is his to hear, exactly like a tap.
//
// Sound lives in memory only and is never written to disk.
//
// "Said once, sent once" is enforced here, in one place:
//   - one utterance at a time; a second start while busy is ignored;
//   - every utterance has an id, and its text is delivered at most once;
//   - toggles closer together than 350 ms are ignored (a double tap is one tap).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { CONFIG_DIR, readPrefs, writePrefs } from './store.mjs';

const RATE = 16000;
const FRAME_MS = 50;
const FRAME_BYTES = (RATE * 2 * FRAME_MS) / 1000;
const MAX_SECONDS = 60;
const MIN_SPEECH_MS = 250;        // shorter than this is a cough or a tap, not a sentence
const TRAILING_SILENCE_MS = 1400; // stop by itself this long after speech ends
const NO_SPEECH_MS = 8000;        // tapped, then said nothing
const AFTER_WAKE_MS = 6000;       // said the phrase, then said nothing
const DEBOUNCE_MS = 350;
// the wake phrase
const PRE_ROLL_FRAMES = 8;        // 400 ms kept from before speech starts, so the first sound is not clipped
const BURST_END_MS = 600;         // a pause this long ends a burst of speech
const CHECK_AT_MS = 2400;         // a longer burst is checked on its beginning, without waiting for its end
const BURST_CAP_MS = 20000;
const CHECKS_PER_MINUTE = 12;     // a television or a long conversation cannot flood the gateway
const CHECK_WAIT_MS = 12000;      // the gateway answers one request at a time and can take six seconds over television sound, so the one behind it needs room
const HOLD_TAIL_MS = 500;         // after he stops speaking, before listening for the phrase again
const ROOM_FRAMES = 600;          // 30 s of the room's loudness
const ABOVE_ROOM = 2.5;           // someone talking to him is this many times louder than the room's usual level
const NEW_VOICE = 1.8;            // inside sound already judged not for him, a voice this much louder than it has been starts afresh
const KEEP_TAIL_MS = 300;         // of the quiet after the last word, this much is sent with it
export const DEFAULT_WAKE_PHRASE = 'Hey Astro';

export function loadSttEnv() {
  const out = { url: null, model: null, token: null };
  const file = path.join(CONFIG_DIR, 'stt.env');
  if (!fs.existsSync(file)) return out;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const i = line.indexOf('='); if (i < 0) continue;
    const k = line.slice(0, i).trim(); const v = line.slice(i + 1).trim();
    if (k === 'ASTRO_STT_URL') out.url = v || null;
    if (k === 'ASTRO_STT_MODEL') out.model = v || null;
    if (k === 'ASTRO_STT_TOKEN') out.token = v || null;
  }
  return out;
}

export function wavFromPcm(pcm) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVE', 8); h.write('fmt ', 12);
  h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(RATE, 24);
  h.writeUInt32LE(RATE * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

/** One request to the speech-to-text service. Returns clean text ('' when nothing was said). */
export async function transcribeWav(wav, { timeoutMs = 20000 } = {}) {
  const env = loadSttEnv();
  if (!env.url) throw new Error('speech-to-text is not set up');
  const form = new FormData();
  form.append('file', new Blob([wav], { type: 'audio/wav' }), 'clip.wav');
  form.append('model', env.model ?? 'whisper-1');
  form.append('response_format', 'json');
  const res = await fetch(env.url, { method: 'POST', body: form, headers: env.token ? { authorization: `Bearer ${env.token}` } : {}, signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`speech-to-text answered ${res.status}`);
  const body = await res.json();
  return String(body.text ?? '').replace(/\s+/g, ' ').trim();
}

function levelOf(frame) {
  let sum = 0; const n = frame.length >> 1;
  for (let i = 0; i < n; i++) { const v = frame.readInt16LE(i * 2); sum += v * v; }
  return Math.sqrt(sum / Math.max(1, n)) / 32768; // 0..1
}

// ---- does it begin with the phrase? ----
// The transcriber spells a name as it pleases (Astro, Astrow), so both sides are
// reduced to roughly how they sound before they are compared.
function sound(s) {
  return s.toLowerCase().normalize('NFKD').replace(/[^a-z]/g, '')
    .replace(/ph/g, 'f').replace(/ck|c|q/g, 'k').replace(/y/g, 'i')
    .replace(/[aeiou]+/g, (m) => m[0]).replace(/(.)\1+/g, '$1');
}
function distance(a, b) {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0]; row[0] = i;
    for (let j = 1; j <= b.length; j++) { const t = row[j]; row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = t; }
  }
  return row[b.length];
}
/** { matched, rest }: whether `text` begins with `phrase`, and what was said after it. */
export function matchWake(text, phrase = DEFAULT_WAKE_PHRASE, { nameToo = true } = {}) {
  // His name by itself wakes him too ("Astro, what time is it?"), at the very start or after a word
  // like "OK" or "so".
  const whole = matchPhrase(text, phrase, 1);
  if (whole.matched || !nameToo) return whole;
  const name = phrase.trim().split(/\s+/).at(-1);
  if (!name || name === phrase.trim()) return whole;
  const words = String(text ?? '').trim().split(/\s+/).filter(Boolean);
  const lead = words.length > 1 && /^(ok|okay|so|hey|hi|yo|um|uh|and|well|alright|right|now)[,.!]?$/i.test(words[0]) ? 1 : 0;
  const m = matchPhrase(words.slice(lead).join(' '), name, 0);
  return m.matched ? m : whole;
}

/** `lead`: how many stray words may come before the phrase. */
function matchPhrase(text, phrase, lead) {
  const want = sound(phrase); const words = String(text ?? '').trim().split(/\s+/).filter(Boolean);
  if (!want || !words.length) return { matched: false, rest: '' };
  // Spelling wanders in the vowels (Hey, Hay, Hi), so one slip is allowed there, but the
  // consonants have to be the phrase's own: "hey kitty" is not "hey Astro".
  const allow = Math.max(1, Math.floor(want.length / 6)); const bones = (x) => x.replace(/[aeiou]/g, '');
  let best = null; const span = phrase.trim().split(/\s+/).length + 1;
  for (let i = 0; i <= Math.min(words.length - 1, lead) && !best; i++) {   // at the start, or after `lead` stray words. Further in, he is being talked about, not to
    for (let k = 1; k <= Math.min(words.length - i, span); k++) {
      const got = sound(words.slice(i, i + k).join('')); const d = distance(got, want);
      if (d <= allow && bones(got) === bones(want) && (!best || d < best.d)) best = { d, k: i + k };
    }
  }
  if (!best) return { matched: false, rest: '' };
  const rest = words.slice(best.k).join(' ').replace(/^[\s,.;:!?–—-]+/, '').trim();
  return { matched: true, rest: rest ? rest[0].toUpperCase() + rest.slice(1) : '' };
}

/** The Pi's microphone as a stream of 16 kHz mono 16-bit sound. */
function microphone(onData, onGone, target = null) {
  const child = spawn('pw-record', [...(target ? ['--target', target] : []), '--rate', String(RATE), '--channels', '1', '--format', 's16', '--raw', '-'], { stdio: ['ignore', 'pipe', 'ignore'] });
  let closed = false;
  child.on('error', (e) => { if (!closed) { closed = true; onGone(e); } });
  child.on('exit', () => { if (!closed) { closed = true; onGone(new Error('the microphone stopped')); } });
  child.stdout.on('data', onData);
  return { stop() { closed = true; try { child.kill('SIGTERM'); } catch {} } };
}

export class Voice {
  /**
   * emit(name, data) reports:
   *   'voice' { status: listening | transcribing | heard | error | off, level, id, text, detail }
   *   'wake'  { on, phrase, available }
   * `source` and `transcribe` can be replaced, so the whole path can be tested without a microphone.
   */
  constructor({ emit, log = () => {}, source = null, transcribe = transcribeWav, echo = null }) {
    this.emit = emit; this.log = log; this.transcribe = transcribe; this.echo = echo;   // echo: the canceller that takes his own voice out of the microphone (echo.mjs), when there is one
    this.source = source ?? ((onData, onGone) => { this.clean = Boolean(echo?.source); return microphone(onData, onGone, echo?.source ?? null); });
    this.clean = false;            // the microphone open now is the one without his voice
    this.own = false; this.ownSince = 0;   // he is speaking, and since when
    this.over = { n: 0, pending: null, strikes: 0 };   // someone talking over him: frames in a row, a pause waiting for its verdict, false alarms this speech
    this.onOverlap = () => false;  // asked to hold his sentence; answers whether he did
    this.onOverlapEnd = () => {};  // it was not for him: carry on
    this.mic = null; this.carry = Buffer.alloc(0); this.noise = 0.004; this.retry = null;
    this.room = { levels: new Float32Array(ROOM_FRAMES), n: 0, i: 0, since: 0, typical: 0 };   // how loud the room has been over the last half minute
    this.tune = { aboveRoom: ABOVE_ROOM, newVoice: NEW_VOICE };
    this.recent = [];           // the last wake checks, as numbers only (no words), for answering "why did he not hear me"
    this.rec = null; this.lastToggleAt = 0; this.nextId = Date.now(); this.delivered = new Set();   // numbered from the clock, so a restarted bridge never reuses a number the page on screen has already dealt with
    const prefs = readPrefs();
    this.wake = { on: prefs.wake === true, phrase: String(prefs.wakePhrase || DEFAULT_WAKE_PHRASE), present: false, heldUntil: 0, held: false, pre: [], burst: null, checks: [], inFlight: false, coolUntil: 0 };
    process.once('exit', () => { try { this.mic?.stop(); } catch {} });   // never leave a recorder running behind us
  }

  get busy() { return Boolean(this.rec); }
  get wakeAvailable() { return Boolean(loadSttEnv().url); }
  report(switched = false) { this.emit('wake', { on: this.wake.on, phrase: this.wake.phrase, available: this.wakeAvailable, switched }); }

  // ---- the microphone is open only while something needs it ----
  sync() {
    const want = Boolean(this.rec && this.rec.stage === 'listening') || (this.wake.on && this.wake.present && this.wakeAvailable);
    if (want && !this.mic) {
      this.carry = Buffer.alloc(0); clearTimeout(this.retry);
      const r = this.room; r.n = 0; r.i = 0; r.since = 0; r.typical = 0;   // the room may have changed while the microphone was closed
      const mic = this.source((buf) => { if (this.mic === mic) this.onAudio(buf); }, (e) => { if (this.mic === mic) this.onMicGone(e); });
      this.mic = mic;
    } else if (!want && this.mic) {
      const m = this.mic; this.mic = null; m.stop(); this.wake.burst = null; this.wake.pre = [];
    }
  }

  onMicGone(e) {
    this.mic = null; this.wake.burst = null; this.wake.pre = [];
    const rec = this.rec;
    if (rec && rec.stage === 'listening') { this.rec = null; clearTimeout(rec.timer); this.emit('voice', { status: 'error', id: rec.id, detail: `microphone: ${e?.message ?? e}` }); }
    this.log(`voice: ${e?.message ?? e}`);
    clearTimeout(this.retry); this.retry = setTimeout(() => this.sync(), 10000); this.retry.unref?.();
  }

  onAudio(buf) {
    let data = this.carry.length ? Buffer.concat([this.carry, buf]) : buf;
    while (data.length >= FRAME_BYTES) {
      this.onFrame(Buffer.from(data.subarray(0, FRAME_BYTES))); data = data.subarray(FRAME_BYTES);
      if (!this.mic) return;                       // closed while handling that frame
    }
    this.carry = Buffer.from(data);
  }

  onFrame(frame) {
    const level = levelOf(frame);
    const rec = this.rec;
    // The room's usual loudness: the middle value of the last half minute. A television holds it up
    // through its own pauses (the quick tracker below drops to the floor in a second, and then every
    // line of dialogue counted as someone talking). A sentence said to him is a small part of half a
    // minute and barely moves it. What he hears himself say, and what is said to him while he is
    // listening, are left out.
    if (!rec && !this.own && !this.wake.held && Date.now() >= this.wake.heldUntil) this.hearRoom(level);
    const speaking = level > this.threshold();
    // Someone talking over him. What is left of a second voice while he speaks is too broken to be
    // understood, so he does what a person does: when he is clearly talked over (a fifth of a second,
    // loud) he holds his sentence and listens for up to three seconds. His name ("Astro" alone is
    // enough then): he stops. Quiet again, or anything else: he carries on. It happens at most once
    // in a speech, so a room full of talk costs him one pause and no more.
    const nowMs = Date.now();
    if (this.own && this.clean && !rec && this.wake.on && !this.over.pending && this.over.strikes < 1 && nowMs - this.ownSince > 500) {
      this.over.n = level > Math.max(0.03, this.threshold()) ? this.over.n + 1 : 0;
      if (this.over.n >= 4) { this.over.n = 0; if (this.onOverlap()) { const t = setTimeout(() => this.overlapWait(), 3000); t.unref?.(); this.over.pending = { timer: t, at: nowMs, loudAt: nowMs, extended: false }; } }
    }
    if (this.over.pending) {
      if (speaking) this.over.pending.loudAt = nowMs;
      else if (!this.wake.burst && !this.wake.inFlight && nowMs - this.over.pending.loudAt > 1200 && nowMs - this.over.pending.at > 1200) this.overlapDone(false);   // nobody is talking after all
    }
    if (rec && rec.stage === 'listening') { if (!speaking) this.noise = this.noise * 0.95 + level * 0.05; this.recFrame(rec, frame, level, speaking); return; }
    // Waiting for the phrase: follow the room's own noise, upward too, so a fan that comes on
    // does not count as someone talking for ever.
    this.noise = speaking ? this.noise + (level - this.noise) * 0.0005 : this.noise * 0.95 + level * 0.05;
    if (rec || !this.wake.on) return;
    if (this.wake.held || Date.now() < this.wake.heldUntil) { this.wake.burst = null; this.wake.pre = []; return; }
    this.wakeFrame(frame, speaking, level);
  }

  hearRoom(level) {
    const r = this.room; r.levels[r.i] = level; r.i = (r.i + 1) % r.levels.length; if (r.n < r.levels.length) r.n++;
    if (++r.since >= 20 && r.n >= 20) { r.since = 0; const sorted = Array.from(r.levels.subarray(0, r.n)).sort((a, b) => a - b); r.typical = sorted[sorted.length >> 1]; }
  }
  /** Louder than this is someone talking. Until a second of the room has been heard, the quick tracker stands in. */
  threshold() { return Math.max(0.012, this.room.n >= 20 ? this.room.typical * this.tune.aboveRoom : this.noise * 3.2); }
  /** Numbers only, never words: what the room is like and how the last checks went. */
  hearing() { return { micOpen: Boolean(this.mic), room: +this.room.typical.toFixed(4), needs: +this.threshold().toFixed(4), checks: this.recent }; }

  // ---- an utterance ----
  toggle() {
    const now = Date.now();
    if (now - this.lastToggleAt < DEBOUNCE_MS) return { ok: false, reason: 'too soon' };
    this.lastToggleAt = now;
    if (!this.rec) return this.start();
    if (this.rec.stage === 'listening') return this.stop();
    return { ok: false, reason: 'busy' };
  }

  /** `from` is set when the wake phrase started it: the sound so far, and what was already understood. */
  start(from = null) {
    if (!this.wakeAvailable) return { ok: false, reason: 'microphone input has not been configured' };
    if (this.rec) return { ok: false, reason: 'busy' };
    this.lastToggleAt = Date.now();
    this.wake.burst = null; this.wake.pre = [];
    const id = this.nextId++;
    const rec = { id, stage: 'listening', chunks: from?.chunks ?? [], ms: (from?.chunks.length ?? 0) * FRAME_MS, speechMs: from?.speechMs ?? 0, silenceMs: from?.silenceMs ?? 0,
      heardSpeech: from ? Boolean(from.rest) : false, viaWake: Boolean(from), known: from ? { rest: from.rest, speechMs: from.checkedSpeechMs } : null, since: 0, timer: null };
    this.rec = rec;
    rec.timer = setTimeout(() => { if (this.rec === rec && rec.stage === 'listening') this.stop(); }, (MAX_SECONDS + 2) * 1000);
    this.emit('voice', { status: 'listening', id, level: 0, viaWake: rec.viaWake });
    this.sync();
    return { ok: true, id };
  }

  recFrame(rec, frame, level, speaking) {
    rec.chunks.push(frame); rec.ms += FRAME_MS; rec.since += FRAME_MS;
    if (speaking) { rec.speechMs += FRAME_MS; rec.silenceMs = 0; if (!rec.viaWake && rec.speechMs >= MIN_SPEECH_MS) rec.heardSpeech = true; if (rec.viaWake) { rec.newSpeechMs = (rec.newSpeechMs ?? 0) + FRAME_MS; if (rec.newSpeechMs >= MIN_SPEECH_MS) rec.heardSpeech = true; } }
    else rec.silenceMs += FRAME_MS;
    this.emit('voice', { status: 'listening', id: rec.id, level: Math.min(1, level * 9), speaking, viaWake: rec.viaWake });
    const done = (rec.heardSpeech && rec.silenceMs >= TRAILING_SILENCE_MS) || (!rec.heardSpeech && rec.since >= (rec.viaWake ? AFTER_WAKE_MS : NO_SPEECH_MS)) || rec.ms >= MAX_SECONDS * 1000;
    if (done) this.stop();
  }

  cancel() {
    const rec = this.rec; if (!rec) return { ok: false, reason: 'nothing to cancel' };
    this.rec = null; clearTimeout(rec.timer); rec.stage = 'cancelled'; rec.chunks = [];
    this.emit('voice', { status: 'off', id: rec.id, detail: 'cancelled' });
    this.sync();
    return { ok: true };
  }

  stop() {
    const rec = this.rec;
    if (!rec || rec.stage !== 'listening') return { ok: false, reason: 'not listening' };
    this.lastToggleAt = Date.now();
    rec.stage = 'transcribing'; clearTimeout(rec.timer);
    this.sync();
    // Of the quiet after the last word only a moment is sent, so a television talking in that gap is
    // not written down as his words.
    const cut = Math.max(0, Math.min(rec.chunks.length - 8, Math.floor((rec.silenceMs - KEEP_TAIL_MS) / FRAME_MS)));
    const pcm = Buffer.concat(cut ? rec.chunks.slice(0, rec.chunks.length - cut) : rec.chunks); rec.chunks = [];
    const seconds = pcm.length / (RATE * 2);
    if (!rec.heardSpeech || seconds < 0.4) {
      this.rec = null;
      this.emit('voice', { status: 'off', id: rec.id, detail: 'heard nothing' });
      this.sync();
      return { ok: true, id: rec.id, text: '' };
    }
    const deliver = (text) => {
      if (this.rec !== rec) return;                // cancelled meanwhile
      this.rec = null;
      if (this.delivered.has(rec.id)) return;      // never twice
      this.delivered.add(rec.id); if (this.delivered.size > 200) this.delivered.delete(this.delivered.values().next().value);
      if (!text) this.emit('voice', { status: 'off', id: rec.id, detail: 'heard nothing' });
      else this.emit('voice', { status: 'heard', id: rec.id, text, tookMs: Date.now() - t0, viaWake: rec.viaWake });
      this.sync();
    };
    const t0 = Date.now();
    // Woken by the phrase and nothing more was said since it was checked: the words are already known.
    if (rec.known?.rest && !rec.newSpeechMs) { queueMicrotask(() => deliver(rec.known.rest)); return { ok: true, id: rec.id }; }
    this.emit('voice', { status: 'transcribing', id: rec.id, seconds });
    this.transcribe(wavFromPcm(pcm)).then((text) => {
      if (rec.viaWake) { const m = matchWake(text, this.wake.phrase); if (m.matched) text = m.rest; }
      deliver(text);
    }).catch((e) => {
      if (this.rec !== rec) return;
      this.rec = null;
      this.log(`voice: ${e?.message ?? e}`);
      this.emit('voice', { status: 'error', id: rec.id, detail: 'could not reach speech-to-text' });
      this.sync();
    });
    return { ok: true, id: rec.id };
  }

  // ---- the wake phrase ----
  setWake(on) { this.wake.on = Boolean(on); writePrefs({ wake: this.wake.on }); this.wake.burst = null; this.wake.pre = []; this.report(true); this.sync(); }
  /** Someone has the screen open. With nobody looking there is no mark on screen, so the microphone is closed. */
  setPresent(present) { this.wake.present = Boolean(present); this.sync(); }
  /** Three seconds are up: if what was said is still being checked, wait a little longer, once. */
  overlapWait() { const p = this.over.pending; if (!p) return; if (!p.extended && (this.wake.inFlight || this.wake.burst)) { p.extended = true; p.timer = setTimeout(() => this.overlapDone(false), 1800); p.timer.unref?.(); return; } this.overlapDone(false); }
  /** The verdict on a pause: his name was said (he stops altogether; the listener's own report does that), or not (he carries on). */
  overlapDone(forHim) {
    const p = this.over.pending; if (!p) return; clearTimeout(p.timer); this.over.pending = null;
    this.log(`talked over: he held his sentence ${((Date.now() - p.at) / 1000).toFixed(1)} s; ${forHim ? 'his name was said, so he stopped' : 'it was not for him, so he carried on'}`);
    if (!forHim) { this.over.strikes++; this.onOverlapEnd(); }
  }
  /** The devices changed (the canceller came up or went): open the microphone afresh, unless he is in the middle of hearing someone. */
  reopen() { if (!this.mic || this.rec) return; const m = this.mic; this.mic = null; try { m.stop(); } catch {} this.wake.burst = null; this.wake.pre = []; this.sync(); }
  /** While he is speaking he must not wake himself. */
  hold(on, { paused = false } = {}) {
    if (on && !this.own) this.ownSince = Date.now();      // the first half second of his own voice is not trusted (the canceller is still finding it)
    this.own = Boolean(on); if (!on && !paused) { this.over.strikes = 0; this.over.n = 0; }
    // With his own voice taken out of the microphone he can go on listening for his name while he speaks.
    if (this.clean && this.mic) { if (this.wake.held) { this.wake.held = false; this.wake.heldUntil = 0; } return; }
    if (this.wake.held && !on) this.wake.heldUntil = Date.now() + HOLD_TAIL_MS; this.wake.held = Boolean(on); if (on) { this.wake.burst = null; this.wake.pre = []; }
  }

  wakeFrame(frame, speaking, level = 0) {
    const w = this.wake;
    if (!w.burst) {
      w.pre.push(frame); if (w.pre.length > PRE_ROLL_FRAMES) w.pre.shift();
      if (speaking) { const chunks = w.pre; w.pre = []; w.burst = { state: 'open', chunks, ms: chunks.length * FRAME_MS, speechMs: FRAME_MS, sum: level, count: 1, silenceMs: 0, ended: false, after: null, resumed: false, afterSpeechMs: 0, afterSum: 0, over: this.own || Boolean(this.over.pending) }; }
      return;
    }
    const b = w.burst; b.ms += FRAME_MS;
    if (speaking) { b.speechMs += FRAME_MS; b.silenceMs = 0; if (b.state !== 'ignored') { b.sum += level; b.count++; } } else b.silenceMs += FRAME_MS;
    const paused = b.silenceMs >= BURST_END_MS;
    if (b.state === 'ignored') {
      // Not for him, and still going (a television talking on). Nothing is kept, except the last moment:
      // a voice clearly louder than this sound has been is someone new, and is listened to from its start.
      w.pre.push(frame); if (w.pre.length > PRE_ROLL_FRAMES) w.pre.shift();
      const usual = b.sum / Math.max(1, b.count);
      b.over = speaking && this.tune.newVoice && level > usual * this.tune.newVoice ? (b.over ?? 0) + 1 : 0;
      if (b.over >= 3) { const chunks = w.pre; w.pre = []; w.burst = { state: 'open', chunks, ms: chunks.length * FRAME_MS, speechMs: 3 * FRAME_MS, sum: level * 3, count: 3, silenceMs: 0, ended: false, after: null, resumed: false, afterSpeechMs: 0, afterSum: 0 }; }
      else if (paused) { w.burst = null; w.pre = []; }
      else if (speaking && !b.over) { b.sum += level; b.count++; }
      return;
    }
    b.chunks.push(frame);
    if (b.state === 'open') {
      if (paused) { if (b.speechMs >= MIN_SPEECH_MS) this.check(b, true); else w.burst = null; }
      else if (b.ms >= (b.over ? 1600 : CHECK_AT_MS)) this.check(b, false);
      return;
    }
    // being checked, or waiting to be: keep what comes in, so nothing said right after the phrase is lost
    if (!b.ended) {
      // Someone clearly louder than this sound had been may start talking over it while the gateway is still
      // thinking about it: remember where, so that voice is not thrown away with the rest.
      if (b.jumpAt == null) {
        b.over = speaking && this.tune.newVoice && level > b.usual * this.tune.newVoice ? (b.over ?? 0) + 1 : 0;
        if (b.over >= 3) { b.jumpAt = b.chunks.length - 3; b.jumpSpeechMs = 3 * FRAME_MS; b.jumpSum = level * 3; }
      } else if (speaking) { b.jumpSpeechMs += FRAME_MS; b.jumpSum += level; }
      if (paused) { b.ended = true; b.after = []; }
    }
    else {
      b.after.push(frame);
      if (!b.resumed) { if (speaking) b.resumed = true; else if (b.after.length > PRE_ROLL_FRAMES) b.after.shift(); }
      if (b.resumed && speaking) { b.afterSpeechMs += FRAME_MS; b.afterSum += level; }
    }
    if (b.ms >= BURST_CAP_MS) w.burst = null;
  }

  check(b, ended) {
    const w = this.wake; const now = Date.now();
    w.checks = w.checks.filter(t => now - t < 60000);
    if (b.usual == null) b.usual = b.sum / Math.max(1, b.count);   // how loud this sound has been, as far as it is being judged
    if (w.inFlight) { b.state = 'waiting'; b.ended = b.ended || ended; if (ended && !b.after) b.after = []; return; }   // the gateway is busy with the one before: this one waits its turn
    if (w.checks.length >= CHECKS_PER_MINUTE || now < w.coolUntil) { b.state = 'ignored'; b.chunks = []; if (ended) w.burst = null; return; }
    w.checks.push(now); w.inFlight = true; b.state = 'checking'; b.ended = b.ended || ended; if (b.ended && !b.after) b.after = []; b.checkedSpeechMs = b.speechMs;
    const next = () => { const n = w.burst; if (n && n !== b && n.state === 'waiting') this.check(n, n.ended); };
    const about = { at: now, seconds: +(b.chunks.length * FRAME_MS / 1000).toFixed(1), voice: +(b.sum / Math.max(1, b.count)).toFixed(4), room: +this.room.typical.toFixed(4) };
    const note = (result) => { this.recent.push({ ...about, tookMs: Date.now() - now, result }); if (this.recent.length > 40) this.recent.shift(); };
    this.transcribe(wavFromPcm(Buffer.concat(b.chunks)), { timeoutMs: CHECK_WAIT_MS }).then((text) => {
      w.inFlight = false;
      const m = matchWake(text, w.phrase);
      note(m.matched ? 'the phrase' : String(text).trim() ? 'other words' : 'no words');
      if (w.burst !== b) { next(); return; }       // a tap took over, he started speaking, it was turned off, or a newer burst is waiting
      if (!m.matched) { this.notForHim(b); return; }
      this.overlapDone(true);
      this.log(`wake: heard the phrase (voice ${about.voice}, room ${about.room}, checked in ${Date.now() - now} ms)`);
      w.burst = null;
      this.start({ chunks: b.chunks, speechMs: b.speechMs, silenceMs: b.silenceMs, rest: m.rest, checkedSpeechMs: b.checkedSpeechMs });
      const rec = this.rec; if (rec && b.speechMs > b.checkedSpeechMs) { rec.newSpeechMs = b.speechMs - b.checkedSpeechMs; if (rec.newSpeechMs >= MIN_SPEECH_MS) rec.heardSpeech = true; }
    }).catch((e) => {
      const slow = /timeout|aborted/i.test(String(e?.message ?? e));
      w.inFlight = false; w.coolUntil = slow ? 0 : Date.now() + 2000;   // a slow answer already cost its wait; a refused one is not asked again at once
      note(slow ? 'too slow' : 'failed');
      this.log(`wake check ${slow ? 'took too long' : 'failed'} (${about.seconds} s of sound, voice ${about.voice}, room ${about.room}): ${e?.message ?? e}`);
      if (w.burst === b) this.notForHim(b); else next();
    });
  }

  notForHim(b) {
    const w = this.wake;
    // Someone may have started talking over it, clearly louder: listen again from where that voice began.
    if (b.jumpAt != null) {
      const chunks = b.chunks.slice(Math.max(0, b.jumpAt - PRE_ROLL_FRAMES));
      const nb = { state: 'open', chunks, ms: chunks.length * FRAME_MS, speechMs: b.jumpSpeechMs, sum: b.jumpSum, count: b.jumpSpeechMs / FRAME_MS, silenceMs: b.silenceMs, ended: false, after: null, resumed: false, afterSpeechMs: 0, afterSum: 0 };
      w.burst = nb; if (b.ended && !b.resumed) this.check(nb, true);   // that voice has already finished: ask about it now
      return;
    }
    // Someone may have started again after a pause while this was being checked: that may be the phrase.
    if (b.resumed) w.burst = { state: 'open', chunks: b.after, ms: b.after.length * FRAME_MS, speechMs: b.afterSpeechMs, sum: b.afterSum, count: b.afterSpeechMs / FRAME_MS, silenceMs: b.silenceMs, ended: false, after: null, resumed: false, afterSpeechMs: 0, afterSum: 0 };
    else if (b.ended) w.burst = null;
    else { b.state = 'ignored'; b.chunks = []; w.pre = []; }
  }
}
