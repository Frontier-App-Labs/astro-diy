// User-configured Home Assistant connection. Reads selected entities, handles
// camera views and notifications, and manages timers when requested.
import fs from 'node:fs';
import path from 'node:path';
import WebSocket from 'ws';
import { CONFIG_DIR, readPrefs } from './store.mjs';

const RETRY_MS = 15000;
const BAD = new Set(['unavailable', 'unknown', '', null, undefined]);

export function loadHaEnv() {
  const out = { url: null, token: null };
  const file = path.join(CONFIG_DIR, 'ha.env');
  if (!fs.existsSync(file)) return out;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const i = line.indexOf('='); if (i < 0) continue;
    const k = line.slice(0, i).trim(); const v = line.slice(i + 1).trim();
    if (k === 'ASTRO_HA_URL') out.url = v || null;
    if (k === 'ASTRO_HA_TOKEN') out.token = v || null;
  }
  return out;
}

const num = (v) => { const n = Number(v); return Number.isFinite(n) && !BAD.has(v) ? n : null; };
const nice = (s) => String(s ?? '').replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());

/** From everything Home Assistant knows to the few things worth a glance. */
export function summarise(states) {
  const all = Object.values(states);
  const first = (prefix) => all.filter(s => s.entity_id.startsWith(prefix) && !BAD.has(s.state)).sort((a, b) => a.entity_id.localeCompare(b.entity_id))[0];
  const home = { climate: null, weather: null, air: null, night: false };
  const c = first('climate.');
  if (c) {
    const a = c.attributes ?? {};
    home.climate = { name: a.friendly_name ?? 'Thermostat', inside: num(a.current_temperature), target: num(a.temperature) ?? num(a.target_temp_low) ?? num(a.target_temp_high), mode: c.state, doing: a.hvac_action ?? null, humidity: num(a.current_humidity) };
  }
  const w = first('weather.');
  if (w) { const a = w.attributes ?? {}; home.weather = { is: nice(w.state === 'partlycloudy' ? 'partly cloudy' : w.state === 'clear-night' ? 'clear' : w.state), outside: num(a.temperature), unit: a.temperature_unit ?? '°' }; }
  const pm = all.filter(s => s.entity_id.startsWith('sensor.') && (s.attributes?.device_class === 'pm25' || /pm2_?5/.test(s.entity_id)) && num(s.state) !== null).sort((a, b) => num(b.state) - num(a.state))[0];
  // The purifier's own word for the air comes first (it knows its sensor); the number is the fallback.
  const said = all.filter(s => /^sensor\..*air_quality$/.test(s.entity_id) && !BAD.has(s.state) && num(s.state) === null).map(s => String(s.state).toLowerCase());
  const order = ['excellent', 'very good', 'good', 'moderate', 'fair', 'poor', 'bad', 'very bad']; const worst = said.sort((a, b) => order.indexOf(b) - order.indexOf(a))[0];
  if (worst) home.air = { pm25: pm ? num(pm.state) : null, is: nice(worst) };
  else if (pm) { const v = num(pm.state); home.air = { pm25: v, is: v <= 12 ? 'Good' : v <= 35 ? 'Fair' : v <= 55 ? 'Poor' : 'Bad' }; }
  const sun = states['sun.sun']; if (sun) home.night = sun.state === 'below_horizon';
  return home;
}

const hms = (t) => { const p = String(t ?? '').split(':').map(Number); return p.length === 3 && p.every(Number.isFinite) ? ((p[0] * 60 + p[1]) * 60 + p[2]) * 1000 : null; };
const asHms = (ms) => { const s = Math.max(1, Math.round(ms / 1000)); const pad = (n) => String(n).padStart(2, '0'); return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`; };

/** Every timer Home Assistant has running (his own and anyone else's), soonest first. */
export function runningTimers(states, labels = new Map()) {
  return Object.values(states).filter(s => s.entity_id.startsWith('timer.') && (s.state === 'active' || s.state === 'paused')).map((s) => {
    const a = s.attributes ?? {}; const ends = s.state === 'active' ? Date.parse(a.finishes_at) : null; const left = hms(a.remaining);
    const own = /^(Desk timer \d+)$/.test(a.friendly_name ?? '');
    return { id: s.entity_id, label: labels.get(s.entity_id)?.label ?? (own ? null : a.friendly_name ?? null), reminder: Boolean(labels.get(s.entity_id)?.reminder), state: s.state, endsAt: Number.isFinite(ends) ? ends : null, leftMs: s.state === 'paused' ? left : null, totalMs: hms(a.duration) };
  }).sort((x, y) => (x.endsAt ?? Infinity) - (y.endsAt ?? Infinity));
}

export class Home {
  /**
   * emit(name, data): 'home' { available, climate, weather, air, night }
   * onDoorbell({ title, text, picture }): someone pressed a doorbell; picture is a JPEG Buffer or null
   */
  constructor({ emit, onDoorbell = () => {}, onTimerDone = () => {}, onMotion = () => {}, log = () => {} }) {
    this.emit = emit; this.onDoorbell = onDoorbell; this.onTimerDone = onTimerDone; this.onMotion = onMotion; this.log = log;
    this.subs = new Map();         // a live view in progress: Home Assistant's messages for it
    this.ws = null; this.states = {}; this.nextId = 1; this.timer = null; this.stopped = false; this.last = ''; this.ready = false;
    this.waiting = new Map();      // answers to things asked of Home Assistant
    this.labels = new Map();       // timer -> { label, reminder }: what a timer he started is for
    this.finished = new Map();     // timer -> { label, reminder, at }: rung and not yet put away
  }

  start() {
    this.stopped = false;
    const env = loadHaEnv();
    if (!env.url || !env.token) { this.emit('home', { available: false }); this.timer = setTimeout(() => this.start(), 60000); this.timer.unref?.(); return; }   // look again later: the token can be saved at any time
    this.env = env;
    let ws;
    try { ws = new WebSocket(env.url.replace(/^http/, 'ws').replace(/\/$/, '') + '/api/websocket'); } catch (e) { this.retry(); return; }
    this.ws = ws; this.ready = false;
    ws.on('message', (raw) => { let m; try { m = JSON.parse(String(raw)); } catch { return; } if (this.ws === ws) this.onMessage(m); });
    ws.on('close', () => { if (this.ws === ws) { this.ws = null; for (const fn of this.subs.values()) { try { fn({ type: 'error', code: 'closed', message: 'Home Assistant went away' }); } catch {} } this.subs.clear(); this.emit('home', { available: false }); this.retry(); } });
    ws.on('error', () => {});
  }
  retry() { if (this.stopped) return; clearTimeout(this.timer); this.timer = setTimeout(() => this.start(), RETRY_MS); this.timer.unref?.(); }
  stop() { this.stopped = true; clearTimeout(this.timer); const ws = this.ws; this.ws = null; try { ws?.close(); } catch {} }
  send(msg) { const id = this.nextId++; this.ws?.send(JSON.stringify({ id, ...msg })); return id; }
  /** Ask Home Assistant something and wait for its answer. */
  call(msg, timeoutMs = 8000) {
    return new Promise((resolve) => {
      if (!this.ws || this.ws.readyState !== 1) { resolve({ success: false, error: { message: 'not connected' } }); return; }
      const id = this.send(msg); const t = setTimeout(() => { this.waiting.delete(id); resolve({ success: false, error: { message: 'no answer' } }); }, timeoutMs);
      this.waiting.set(id, (m) => { clearTimeout(t); resolve(m); });
    });
  }

  onMessage(m) {
    if (m.type === 'auth_required') { this.ws.send(JSON.stringify({ type: 'auth', access_token: this.env.token })); return; }
    if (m.type === 'auth_invalid') { this.log('home: Home Assistant refused the token'); this.stopped = false; try { this.ws.close(); } catch {} return; }
    if (m.type === 'auth_ok') { this.statesId = this.send({ type: 'get_states' }); this.send({ type: 'subscribe_events', event_type: 'state_changed' }); this.send({ type: 'subscribe_events', event_type: 'timer.finished' }); return; }
    if (m.type === 'result' && this.waiting.has(m.id)) { const w = this.waiting.get(m.id); this.waiting.delete(m.id); w(m); return; }
    if (m.type === 'event' && this.subs.has(m.id)) { try { this.subs.get(m.id)(m.event); } catch {} return; }
    if (m.type === 'event' && m.event?.event_type === 'timer.finished') { this.rang(m.event.data?.entity_id); return; }
    if (m.type === 'result' && m.id === this.statesId && m.success) { this.states = Object.fromEntries((m.result ?? []).map(s => [s.entity_id, s])); this.ready = true; this.report(); return; }
    if (m.type === 'event' && m.event?.event_type === 'state_changed') {
      const { entity_id: id, new_state: now, old_state: was } = m.event.data ?? {};
      if (!id) return;
      if (now) this.states[id] = now; else delete this.states[id];
      if (!this.ready) return;
      if (id.startsWith('event.') && now && was && !BAD.has(was.state) && now.state !== was.state && this.isDoorbell(now)) this.doorbell(id, now).catch(e => this.log(`home: doorbell ${e?.message ?? e}`));
      // Movement at a camera, just now (the very first one after Home Assistant starts counts too).
      if (id.startsWith('event.') && now && now.state !== was?.state && this.isMotion(now) && Math.abs(Date.now() - Date.parse(now.state)) < 60000) { const cam = this.cameraFor(id); if (cam) this.onMotion(cam, { at: Date.parse(now.state) }); }
      // The same news by the slow road: about once a minute Home Assistant asks the camera's maker what last
      // happened. It arrives a minute late, and it is all there is when the instant report does not come.
      // (A live view someone opened is also "activity"; only movement and a ring at the door count.)
      if (/^sensor\..+_last_activity$/.test(id) && now && now.state !== was?.state && ['motion', 'ding'].includes(now.attributes?.category)) {
        const at = Date.parse(now.attributes?.created_at ?? now.state); const key = id.slice(7).replace(/_last_activity$/, '');
        if (Date.now() - at < 4 * 60000) { const cam = this.cameras().find(c => c.key === key); if (cam) this.onMotion(cam, { at }); }
      }
      if (/^(climate|weather|sun|timer)\./.test(id) || /pm2_?5|air_quality/.test(id) || now?.attributes?.device_class === 'pm25') this.report();
    }
  }

  report() {
    const home = summarise(this.states);
    home.timers = [...runningTimers(this.states, this.labels), ...[...this.finished].map(([id, f]) => ({ id, label: f.label, reminder: f.reminder, state: 'done', endsAt: f.at, leftMs: 0, totalMs: null }))];
    const key = JSON.stringify(home);
    if (key === this.last) return; this.last = key;
    this.emit('home', { available: true, ...home });
  }

  // ---- timers: kept in Home Assistant, so the agent and the Home Assistant app see the same ones ----

  /** His own timers there ("Desk timer 1", ...). Made the first time one is needed, never before. */
  async ownTimers() {
    const mine = () => Object.values(this.states).filter(s => s.entity_id.startsWith('timer.') && /^Desk timer \d+$/.test(s.attributes?.friendly_name ?? '')).sort((a, b) => a.entity_id.localeCompare(b.entity_id));
    let list = mine();
    if (!list.some(t => t.state === 'idle') && list.length < 4) {
      const made = await this.call({ type: 'timer/create', name: `Desk timer ${list.length + 1}`, duration: '00:05:00', restore: true, icon: 'mdi:timer-outline' });
      if (!made.success) { this.log(`home: could not make a timer: ${made.error?.message ?? 'refused'}`); return list; }
      for (let i = 0; i < 20 && mine().length === list.length; i++) await new Promise(r => setTimeout(r, 150));   // it appears as a new thing a moment later
      list = mine();
    }
    return list;
  }

  /** Start a timer for `ms`. Returns { ok, id } or { ok: false, reason }. */
  async startTimer(ms, { label = null, reminder = false } = {}) {
    if (!this.ready) return { ok: false, reason: 'no house' };
    const free = (await this.ownTimers()).find(t => t.state === 'idle');
    if (!free) return { ok: false, reason: 'all in use' };
    const r = await this.call({ type: 'call_service', domain: 'timer', service: 'start', service_data: { duration: asHms(ms) }, target: { entity_id: free.entity_id } });
    if (!r.success) return { ok: false, reason: r.error?.message ?? 'refused' };
    this.labels.set(free.entity_id, { label, reminder }); this.finished.delete(free.entity_id); this.last = ''; this.report();
    return { ok: true, id: free.entity_id };
  }

  /** Stop the running timers (all of them, or one). Returns how many were stopped. */
  async cancelTimers(id = null) {
    const running = runningTimers(this.states, this.labels).filter(t => !id || t.id === id);
    for (const t of running) { await this.call({ type: 'call_service', domain: 'timer', service: 'cancel', target: { entity_id: t.id } }); this.labels.delete(t.id); }
    return running.length;
  }

  timersNow() { return runningTimers(this.states, this.labels); }

  /** A timer ran out. */
  rang(id) {
    if (!id) return;
    const what = this.labels.get(id) ?? { label: /^Desk timer \d+$/.test(this.states[id]?.attributes?.friendly_name ?? '') ? null : (this.states[id]?.attributes?.friendly_name ?? null), reminder: false };
    this.labels.delete(id); this.finished.set(id, { ...what, at: Date.now() });
    if (this.finished.size > 6) this.finished.delete(this.finished.keys().next().value);
    const t = setTimeout(() => this.putAway(id), 5 * 60000); t.unref?.();          // nobody came: it goes by itself after five minutes
    this.last = ''; this.report(); this.onTimerDone({ id, ...what });
  }
  /** The owner has seen it. */
  putAway(id) { if (this.finished.delete(id)) { this.last = ''; this.report(); } }

  // ---- cameras: looked through, never recorded ----

  isMotion(s) { const a = s.attributes ?? {}; return a.device_class === 'motion' || a.event_type === 'motion' || /_motion$/.test(s.entity_id); }
  /** The cameras Home Assistant has: [{ entity, key, title }]. "camera.front_live_view" is key "front", title "Front". */
  cameras() {
    if (readPrefs().homeCameras !== true) return [];
    return Object.values(this.states).filter(s => s.entity_id.startsWith('camera.') && s.state !== 'unavailable' && !/last_recording/.test(s.entity_id)).map((s) => {
      const key = s.entity_id.slice(7).replace(/_live_view$|_camera$/, '');
      return { entity: s.entity_id, key, title: String(s.attributes?.friendly_name ?? key).replace(/\s+(live view|camera)$/i, '').trim() || key };
    });
  }
  cameraFor(eventId) { const key = eventId.slice(6).replace(/_motion$/, ''); return this.cameras().find(c => c.key === key) ?? null; }
  /** What a page needs to know to open a live view (which helper servers to use). */
  async rtcConfig(entity) { const r = await this.call({ type: 'camera/webrtc/get_client_config', entity_id: entity }); return r.success ? r.result : null; }
  /**
   * Start a live view: the page's offer goes to Home Assistant, which does the hand-shake with the camera's
   * maker. `onEvent` gets Home Assistant's messages (session, answer, candidate, error). Returns { ok, stop }.
   */
  async rtcOffer(entity, offer, onEvent) {
    if (!this.ws || this.ws.readyState !== 1) return { ok: false, reason: 'no house' };
    const id = this.nextId++; this.subs.set(id, onEvent);
    const answered = new Promise((resolve) => { const t = setTimeout(() => { this.waiting.delete(id); resolve({ success: false, error: { message: 'no answer' } }); }, 15000); this.waiting.set(id, (m) => { clearTimeout(t); resolve(m); }); });
    this.ws.send(JSON.stringify({ id, type: 'camera/webrtc/offer', entity_id: entity, offer }));
    const r = await answered;
    if (!r.success) { this.subs.delete(id); return { ok: false, reason: r.error?.message ?? 'refused' }; }
    return { ok: true, stop: () => { if (this.subs.delete(id) && this.ws?.readyState === 1) this.send({ type: 'unsubscribe_events', subscription: id }); } };
  }
  rtcCandidate(entity, session, candidate) { return this.call({ type: 'camera/webrtc/candidate', entity_id: entity, session_id: session, candidate }); }

  isDoorbell(s) { const a = s.attributes ?? {}; return a.device_class === 'doorbell' || a.event_type === 'ding' || /_ding$/.test(s.entity_id); }

  /** One still from a camera, as Home Assistant has it (for a battery camera: from its last recording). Kept in memory only. */
  async still(entity) {
    if (readPrefs().homeCameras !== true) return null;
    try {
      const res = await fetch(`${this.env.url.replace(/\/$/, '')}/api/camera_proxy/${entity}`, { headers: { authorization: `Bearer ${this.env.token}` }, signal: AbortSignal.timeout(8000) });
      if (!res.ok) return null;
      const b = Buffer.from(await res.arrayBuffer()); return b.length > 1000 && b.length < 4 * 1024 * 1024 && b[0] === 0xff && b[1] === 0xd8 ? b : null;
    } catch { return null; }
  }

  /** A press on a doorbell: say where, and bring the picture from that door's camera if it has one. */
  async doorbell(id, state) {
    const base = id.replace(/^event\./, '').replace(/_ding$/, '');
    const where = String(state.attributes?.friendly_name ?? nice(base)).replace(/\s*ding$/i, '').trim() || 'the door';
    const cam = readPrefs().homeCameras !== true ? null : Object.keys(this.states).filter(k => k.startsWith('camera.') && k.includes(base)).sort((a, b) => (/live/.test(b) ? 1 : 0) - (/live/.test(a) ? 1 : 0))[0];
    const picture = cam ? await this.still(cam) : null;
    this.onDoorbell({ title: where, text: `Someone is at ${/door|gate|porch|garage/i.test(where) ? `the ${where.toLowerCase()}` : where}.`, picture });
  }
}
