// The bridge's front door. Serves app/web on 127.0.0.1 and one WebSocket:
//   /ws                      live: the real agent, one shared state for every window
//   /ws?scenario=<name>      a recording or script played through the same state logic
//   options: &speed=2 (scenarios)  &autoplay=0 (wait for the first send before playing)
// Nothing here listens on anything but 127.0.0.1.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { Live } from './live.mjs';
import { initialState, reduce } from './reducer.mjs';
import { listScenarios, loadScenario } from './scenario.mjs';
import { Camera } from './camera.mjs';
import { Speaker } from './speech.mjs';
import { CONFIG_DIR } from './store.mjs';
import { DEFAULT_WAKE_PHRASE } from './voice.mjs';

const WEB = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'web');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webp': 'image/webp', '.ico': 'image/x-icon' };
const SEND_EVERY_MS = 40;

function serveFile(res, file) {
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404, { 'content-type': 'text/plain' }); res.end('not found'); return; }
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(data);
  });
}

/** One viewer of one state stream; coalesces updates so a fast stream cannot flood the page. */
class Viewer {
  constructor(ws) { this.ws = ws; this.pending = null; this.timer = null; this.last = 0; }
  push(state) {
    if (!this.pending) this.born = Date.now();     // when the oldest change waiting to be sent happened
    this.pending = state;
    if (this.timer) return;
    const wait = Math.max(0, SEND_EVERY_MS - (Date.now() - this.last));
    this.timer = setTimeout(() => {
      this.timer = null; this.last = Date.now();
      if (this.ws.readyState === 1 && this.pending) this.ws.send(JSON.stringify({ type: 'state', now: Date.now(), born: this.born, state: this.pending }));
      this.pending = null;
    }, wait);
  }
}

/**
 * Plays a scenario with its recorded timing into a private state. So that a recording shows what
 * the owner would really see, he "speaks" his reply in silence (same sentences, same timing) and
 * a tap on him is answered by a stand-in for the microphone that hears the scenario's own request.
 */
export class ScenarioRun {
  constructor(name, { speed = 1, autoplay = true, voice = true, camera = false, home = false, timers = 0, watch = null, onState }) {
    this.sc = loadScenario(name); this.speed = speed; this.onState = onState; this.timers = []; this.state = initialState(); this.hearing = null; this.voiceId = 0;
    this.turnNumber = 0; this.activeTurn = null; this.pending = [];
    this.speaker = voice ? new Speaker({ silent: true, emit: (n, d) => this.local(n, d) }) : null;
    this.local('connection', { status: 'online' });
    this.local('speech', { status: 'off', muted: false, available: Boolean(this.speaker) });
    this.local('wake', { on: true, phrase: DEFAULT_WAKE_PHRASE, available: true });
    if (timers) this.sampleTimers = [{ id: 'timer.sample_1', label: 'Pasta', reminder: false, state: 'active', endsAt: Date.now() + 462000, leftMs: null, totalMs: 600000 }, ...(timers > 1 ? [{ id: 'timer.sample_2', label: null, reminder: false, state: 'done', endsAt: Date.now(), leftMs: 0, totalMs: null }] : [])];
    if (timers && !home) this.local('home', { available: true, timers: this.sampleTimers });
    if (home) this.local('home', { available: true, timers: this.sampleTimers ?? [], climate: { name: 'Thermostat', inside: 68, target: 70, mode: 'heat', doing: 'heating', humidity: 41 }, weather: { is: 'Partly cloudy', outside: 36, unit: '°F' }, air: { pm25: 7, is: 'Good' }, night: false });   // sample values, for looking at the readouts
    if (camera) { this.camera = new Camera({ emit: (n, d) => this.local(n, d) }); this.camera.found = { kind: 'fake', device: 'test picture' }; this.local('device', { camera: true }); }
    if (watch) this.timers.push(setTimeout(() => this.local('watch', { status: 'live', id: 1, camera: String(watch).slice(0, 20), title: String(watch).slice(0, 1).toUpperCase() + String(watch).slice(1, 20), reason: 'motion', demo: true }), 1400));   // a stand-in picture: no camera is asked for anything
    if (autoplay) this.timers.push(setTimeout(() => this.play(), 600));
  }
  step(input, at) {
    const before = this.state;
    this.state = reduce(this.state, { ...input, at }); this.onState(this.state);
    if (this.speaker && input.type === 'gateway' && input.event === 'chat') {
      const st = input.payload?.state;
      if (st === 'delta') this.speaker.feed(this.state.reply.text);
      else if (st === 'final') { const last = this.state.messages.findLast(m => m.role === 'assistant' && m.runId === input.payload?.runId); this.speaker.feed(last?.text ?? before.reply.text, { final: true }); }
      else if (st === 'aborted' || st === 'error') this.speaker.stop();
    }
  }
  play(textOverride, picture = false) {
    const original = this.sc.steps.find(({input}) => input?.name === 'send')?.input;
    const queued = Boolean(this.activeTurn);
    if (queued && this.pending.length >= 32) return false;
    const turn = { id: `preview-${++this.turnNumber}`, original: this.sc.steps.find(({input}) => input?.name === 'send-ack')?.input.runId };
    if (!queued) this.activeTurn = turn;
    const hello = this.sc.steps.find(({input}) => input?.name === 'hello')?.input;
    if (!this.state.sessionKey && hello?.sessionKey) this.local('hello', { sessionKey: hello.sessionKey, agentId: hello.agentId });
    if (original) this.local('send', { text: textOverride ?? original.text, idempotencyKey: turn.id, picture });
    if (queued) this.pending.push(turn);
    else this.playSteps(turn);
    return true;
  }

  playSteps(turn, from = 0, offset = 0) {
    this.stop();
    this.activeTurn = turn;
    this.waitingAt = null;
    if (!from) {
      if (this.turnNumber === 1) this.speaker?.begin();
      else this.speaker?.open();
    }
    for (let i = from; i < this.sc.steps.length; i++) {
      const { t, input, wait } = this.sc.steps[i];
      const delay = (t - offset) / this.speed;
      if (wait) {
        this.timers.push(setTimeout(() => { this.waitingAt = { index: i + 1, t }; }, delay));
        return;
      }
      if (input.name === 'send') continue;
      let event = input;
      if (input.name === 'send-ack' || input.name === 'send-failed') event = { ...input, idempotencyKey: turn.id, runId: turn.id };
      if (input.payload?.runId && input.payload.runId === turn.original) {
        const payload = { ...input.payload, runId: turn.id };
        const id = payload.message?.__openclaw?.id;
        if (id) payload.message = { ...payload.message, __openclaw: { ...payload.message.__openclaw, id: `${turn.id}:${id}` } };
        event = { ...input, payload };
      }
      this.timers.push(setTimeout(() => this.step(event, Date.now()), delay));
    }
    this.timers.push(setTimeout(() => this.nextTurn(), (this.sc.durationMs - offset) / this.speed));
  }

  nextTurn() {
    this.activeTurn = null;
    this.waitingAt = null;
    const next = this.pending.shift();
    if (next) this.playSteps(next);
  }

  abort() {
    this.stop();
    this.speaker?.stop();
    if (this.activeTurn) this.step({ type: 'gateway', event: 'chat', payload: { state: 'aborted', sessionKey: this.state.sessionKey, runId: this.activeTurn.id } }, Date.now());
    this.nextTurn();
  }

  answered(id, text = null) {
    this.local('question-answered', { id, text }); this.step({ type: 'gateway', event: 'question.resolved', payload: { id, sessionKey: this.state.sessionKey } }, Date.now());
    if (this.waitingAt) { const w = this.waitingAt; this.playSteps(this.activeTurn, w.index, w.t); }
  }
  local(name, data) { this.state = reduce(this.state, { type: 'local', name, ...data, at: Date.now() }); this.onState(this.state); }
  /** A tap on him: listens for a few seconds (or until the next tap), then "hears" the scenario's own request. */
  voiceToggle() {
    if (this.hearing) { this.hearing.finish(); return; }
    this.speaker?.stop();
    const id = ++this.voiceId; const t0 = Date.now();
    const wobble = setInterval(() => { const t = Date.now() - t0; this.local('voice', { status: 'listening', id, level: t < 500 ? 0.03 : Math.abs(Math.sin(t / 110)) * 0.8, speaking: t >= 500 }); }, 60);
    const h = { id, timers: [wobble], finish: () => {
      if (this.hearing !== h) return; clearInterval(wobble); clearTimeout(auto);
      this.local('voice', { status: 'transcribing', id });
      h.timers.push(setTimeout(() => { if (this.hearing !== h) return; this.hearing = null; this.local('voice', { status: 'heard', id, text: this.sc.steps.find(x => x.input.type === 'local' && x.input.name === 'send')?.input.text ?? 'Are you there?' }); }, 900));
    } };
    const auto = setTimeout(h.finish, 3200); h.timers.push(auto);
    this.hearing = h; this.local('voice', { status: 'listening', id, level: 0 });
  }
  voiceCancel() { const h = this.hearing; this.hearing = null; if (h) for (const t of h.timers) { clearTimeout(t); clearInterval(t); } this.local('voice', { status: 'off', detail: 'cancelled' }); }
  stop() { for (const t of this.timers) clearTimeout(t); this.timers = []; }
  end() { this.stop(); this.activeTurn = null; this.pending = []; this.voiceCancel(); this.speaker?.stop(); }
}

export function startServer({ port = Number(process.env.ASTRO_FACE_PORT ?? 4173), live = false, log = console.log, linger = 0, onUnused = null } = {}) {
  const viewers = new Set(); const perfLog = []; const scenarioRuns = new Set();
  const liveSide = live ? new Live({ onState: (s) => { for (const v of viewers) v.push(s); }, log }) : null;
  // The microphone may listen for the wake phrase only while a window is open to show that it is.
  // With `linger`, the bridge itself ends a while after the last window closes: closing him closes everything.
  let lingerTimer = null;
  const present = () => {
    liveSide?.voice.setPresent(viewers.size > 0);
    clearTimeout(lingerTimer);
    if (linger > 0 && viewers.size === 0) lingerTimer = setTimeout(() => { log('no window open: closing'); onUnused?.(); }, linger * 1000);
  };

  // A browser must be on this bridge's actual loopback origin before it
  // may issue commands. This also bounds which Host values can reach assets.
  function permitted(req, needsOrigin = false) {
    const host = String(req.headers.host || '').toLowerCase();
    const port = server.address()?.port;
    const suffix = port === 80 ? '' : ':' + port;
    if (!port || !['127.0.0.1' + suffix, 'localhost' + suffix].includes(host)) return false;
    const origin = req.headers.origin;
    return origin ? origin === 'http://' + host : !needsOrigin;
  }
  const server = http.createServer((req, res) => {
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('X-Frame-Options','DENY');
    if (!permitted(req, req.method === 'POST')) { res.writeHead(403); res.end(); return; }
    if (!['GET','HEAD','POST'].includes(req.method)) { res.writeHead(405); res.end(); return; }
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname === '/api/scenarios') { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(listScenarios().map(s => ({ name: s.name, kind: s.kind })))); return; }
    if (url.pathname === '/api/perf') {   // the page's own frame-time report when opened with ?debug (kept in memory only)
      if (req.method === 'POST') { let b = ''; req.on('data', c => { if (b.length < 4000) b += c; }); req.on('end', () => { try { perfLog.push(JSON.parse(b)); if (perfLog.length > 120) perfLog.shift(); } catch {} res.writeHead(204); res.end(); }); return; }
      res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(perfLog)); return;
    }
    if (url.pathname === '/api/close-window' && req.method === 'POST') {   // the Close block: ends the app's own window, by the PID its launcher wrote
      if (!liveSide) { res.writeHead(204); res.end(); return; }   // a preview has no window of its own: its Close must never end the owner's real one
      try {
        const pid = Number(fs.readFileSync(path.join(CONFIG_DIR, 'window.pid'), 'utf8').trim());
        const cmd = fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8');
        if (pid > 1 && cmd.split('\0').includes('--user-data-dir=' + path.join(CONFIG_DIR, 'window'))) process.kill(pid, 'SIGTERM');
      } catch {}
      res.writeHead(204); res.end(); return;
    }
    if (url.pathname.startsWith('/api/look/')) {   // the picture he is holding, straight from memory (live, or a scenario's stand-in)
      const id = Number(/^\/api\/look\/(\d+)\.jpg$/.exec(url.pathname)?.[1]);
      const pic = [liveSide?.camera, ...[...scenarioRuns].map(r => r.camera)].map(c => c?.picture).find(p => p && p.id === id);
      if (!pic) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { 'content-type': 'image/jpeg', 'cache-control': 'no-store' }); res.end(pic.jpeg); return;
    }
    if (url.pathname === '/api/health') { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ ok: true, live: Boolean(liveSide), connection: liveSide?.state.connection.status ?? null, ...(url.searchParams.has('hearing') && liveSide ? { hearing: liveSide.voice.hearing() } : {}) })); return; }
    let rel; try { rel = decodeURIComponent(url.pathname); } catch { res.writeHead(400); res.end(); return; }
    if (rel.includes('\0')) { res.writeHead(400); res.end(); return; }
    if (rel === '/' && !liveSide && !url.searchParams.has('scenario')) { res.writeHead(302, {location: '/?scenario=welcome'}); res.end(); return; }
    if (rel === '/') rel = '/index.html';
    if (rel === '/plain') rel = '/plain.html';
    const file = path.join(WEB, rel);
    if (!file.startsWith(WEB + path.sep)) { res.writeHead(403); res.end(); return; }
    serveFile(res, file);
  });

  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 64 * 1024, verifyClient: ({req}) => permitted(req, true) });
  wss.on('connection', (ws, req) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const scenario = url.searchParams.get('scenario');
    const viewer = new Viewer(ws);
    let run = null;
    if (scenario) {
      try {
        run = new ScenarioRun(scenario, { speed: Math.max(0.1, Number(url.searchParams.get('speed') ?? 1)), autoplay: url.searchParams.get('autoplay') !== '0', voice: url.searchParams.get('voice') !== '0', camera: url.searchParams.get('camera') === '1', home: url.searchParams.get('home') === '1', timers: Number(url.searchParams.get('timers') ?? 0), watch: url.searchParams.get('watch'), onState: (s) => viewer.push(s) });
        scenarioRuns.add(run);
      } catch (e) { ws.send(JSON.stringify({ type: 'error', message: String(e.message) })); ws.close(); return; }
    } else if (liveSide) { viewers.add(viewer); viewer.push(liveSide.state); present(); }
    else { ws.send(JSON.stringify({ type: 'error', message: 'live mode is off; open with ?scenario=<name>' })); ws.close(); return; }

    ws.on('message', async (raw) => {
      let m; try { m = JSON.parse(String(raw)); } catch { return; }
      const reply = (r) => { if (m.id !== undefined && ws.readyState === 1) ws.send(JSON.stringify({ ...r, type: 'result', id: m.id })); };   // the command's own id last: an answer may carry an id of its own (a recording, a picture)
      if (run) {
        if (m.type === 'send') { if (String(m.text ?? '').trim()) { const pic = run.camera?.take(); const ok = run.play(String(m.text).trim(), Boolean(pic)); reply(ok ? { ok: true } : { ok: false, reason: 'preview queue full' }); } else reply({ ok: false, reason: 'empty' }); }
        else if (m.type === 'look') reply(run.camera ? await run.camera.look() : { ok: false, reason: 'no camera' });
        else if (m.type === 'look-cancel') { run.camera?.putAway(); reply({ ok: true }); }
        else if (m.type === 'watch-close') { run.local('watch', { status: 'none' }); reply({ ok: true }); }
        else if (m.type === 'timer-dismiss') { run.local('home', { ...run.state.home, timers: run.state.home.timers.filter(t => t.id !== m.timerId) }); reply({ ok: true }); }
        else if (m.type === 'abort') { run.abort(); reply({ ok: true }); }
        else if (m.type === 'voice-toggle') { run.voiceToggle(); reply({ ok: true }); }
        else if (m.type === 'voice-cancel') { run.voiceCancel(); reply({ ok: true }); }
        else if (m.type === 'mute') { if (run.speaker) run.speaker.setMuted(Boolean(m.muted)); else run.local('speech', { muted: Boolean(m.muted) }); reply({ ok: true }); }
        else if (m.type === 'hush') { run.speaker?.stop(); reply({ ok: true }); }
        else if (m.type === 'wake') { run.local('wake', { on: Boolean(m.on), phrase: DEFAULT_WAKE_PHRASE, available: true, switched: true }); reply({ ok: true }); }
        else if (m.type === 'answer') { run.answered(m.questionId, m.text); reply({ ok: true }); }
        else if (m.type === 'replay') { const ok = run.play(); reply(ok ? { ok: true } : { ok: false, reason: 'preview queue full' }); }
        else if (m.type === 'local') { run.local(m.name, m.data ?? {}); reply({ ok: true }); }   // lets a test put the page in any state
        return;
      }
      if (m.type === 'send') reply(await liveSide.send(m.text, { voiceId: m.voiceId }));
      else if (m.type === 'voice-toggle') { liveSide.speaker.stop(); reply(liveSide.voice.toggle()); }   // he stops talking when you start
      else if (m.type === 'mute') { liveSide.speaker.setMuted(Boolean(m.muted)); reply({ ok: true }); }
      else if (m.type === 'hush') { liveSide.speaker.stop(); reply({ ok: true }); }
      else if (m.type === 'wake') { liveSide.voice.setWake(Boolean(m.on)); reply({ ok: true }); }
      else if (m.type === 'look') reply(await liveSide.camera.look());
      else if (m.type === 'look-cancel') { liveSide.camera.putAway(); reply({ ok: true }); }
      else if (m.type === 'watch-offer') reply(await liveSide.watchOffer(viewer, m.watch, m.offer, (msg) => { if (ws.readyState === 1) ws.send(JSON.stringify(msg)); }));
      else if (m.type === 'watch-candidate') reply(await liveSide.watchCandidate(viewer, m.watch, m.candidate));
      else if (m.type === 'watch-close') { liveSide.closeWatch(m.why === 'failed' ? 'failed' : 'tap'); reply({ ok: true }); }
      else if (m.type === 'timer-dismiss') { liveSide.home.putAway(String(m.timerId ?? '')); liveSide.speaker.stop(); reply({ ok: true }); }
      else if (m.type === 'timer-cancel') { reply({ ok: true, stopped: await liveSide.home.cancelTimers(String(m.timerId ?? '')) }); }
      else if (m.type === 'say') reply({ ok: liveSide.speaker.say(m.text ?? '', typeof m.voice === 'string' ? m.voice.slice(0, 40) : null) });   // a voice to try, or a sound check
      else if (m.type === 'voice-stop') reply(liveSide.voice.stop());
      else if (m.type === 'voice-cancel') { reply(liveSide.voice.cancel()); liveSide.local('voice', { status: 'off' }); }
      else if (m.type === 'abort') reply(await liveSide.abort());
      else if (m.type === 'answer') reply(await liveSide.answer(m.questionId, m.answers, typeof m.text === 'string' ? m.text : null));
    });
    ws.on('close', () => { viewers.delete(viewer); liveSide?.watchGone(viewer); if (run) { run.end(); run.camera?.stop(); scenarioRuns.delete(run); } present(); });
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => { liveSide?.start(); present(); resolve({ server, live: liveSide, port: server.address().port, stop: async () => { clearTimeout(lingerTimer); await liveSide?.stop(); wss.close(); server.close(); } }); });
  });
}
