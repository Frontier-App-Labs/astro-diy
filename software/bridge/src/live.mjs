// The live side of the bridge: keeps one gateway connection, one conversation, one state.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Camera } from './camera.mjs';
import { Echo } from './echo.mjs';
import { createGateway, describeConnectError } from './gateway.mjs';
import { Home } from './home.mjs';
import { parseCameraAsk, parseStop, parseWatch, parseTimer, sayDuration } from './intents.mjs';
import { initialState, reduce, stripReasoning } from './reducer.mjs';
import { matchesConversation, sessionQuestions } from './session-scope.mjs';
import { CONFIG_DIR, readPrefs } from './store.mjs';
import { Speaker } from './speech.mjs';
import { Voice, DEFAULT_WAKE_PHRASE } from './voice.mjs';
import { LocalHearing, LocalVad } from './hear.mjs';
import { debugLog } from './debug.mjs';

const SESSION_FILE = path.join(CONFIG_DIR, 'session.json');
const RETRY_PAIRING_MS = 8000;
const SPOKEN_ACK_MS = 6000;

function textOf(message) {
  if (!message) return '';
  if (typeof message.content === 'string') return message.content;
  if (Array.isArray(message.content)) return message.content.filter(b => b?.type === 'text' && typeof b.text === 'string').map(b => b.text).join('');
  return typeof message.text === 'string' ? message.text : '';
}

export class Live {
  constructor({ onState, sessionLabel = 'Desk', log = () => {} } = {}) {
    this.state = initialState();
    this.onState = onState ?? (() => {});
    this.sessionLabel = sessionLabel;
    this.log = log;
    this.gw = null;
    this.stopped = false;
    this.retryTimer = null;
    this.sentVoiceIds = new Set();
    this.requests = new Map();
    this.echo = new Echo({ log, onChange: () => this.voice?.reopen() }); if (readPrefs().echoCancel === true) this.echo.start(); else log('echo: switched off in prefs.json (echoCancel: false); he cannot be talked over');
    // His name heard on the Pi itself; "localWake": false in prefs.json leaves it to the speech service as before.
    const prefs0 = readPrefs();
    this.hearing = prefs0.localWake === true ? new LocalHearing({ log, onReadyChange: () => this.voice?.reportDetector(), phrase: String(prefs0.wakePhrase || DEFAULT_WAKE_PHRASE) }) : null;
    this.hearing?.start();
    // The Pi's talk detector, for telling sooner when you have finished; "vad": false in prefs.json goes by loudness alone.
    this.vad = prefs0.vad === true && LocalVad.installed ? new LocalVad({ log }) : null;
    this.vad?.start();
    this.voice = new Voice({ emit: (name, data) => this.local(name, data), log, echo: this.echo, local: this.hearing, vad: this.vad });
    this.speaker = new Speaker({ emit: (name, data) => this.local(name, data), log, echo: this.echo });
    if (prefs0.acknowledge === true) { const t = setTimeout(() => this.speaker.prepareAck(String(readPrefs().ackPhrase || 'On it.')), 4000); t.unref?.(); }
    this.voice.overlapPlayer = () => readPrefs().bargeIn !== false ? this.speaker.playing : null;
    this.voice.onOverlap = () => readPrefs().bargeIn !== false && this.speaker.pause();   // talked over: he holds his sentence
    this.voice.onOverlapEnd = () => { this.speaker.resume(); };                          // not for him: he carries on
    this.camera = new Camera({ emit: (name, data) => this.local(name, data), log });
    // The house: what to show at a glance, and the doorbell. He says who is where and holds the door's picture.
    this.watching = null; this.watchSeq = Date.now(); this.quiet = new Map(); this.moved = new Map();   // a camera on screen; and cameras that have just been shown (so one walk across the yard is one pop-up)
    this.home = new Home({ emit: (name, data) => this.local(name, data), log, onMotion: (cam) => this.motion(cam), onDoorbell: ({ title, text, picture }) => {
      if (picture) this.camera.hold(picture, title); else this.local('look', { status: 'failed', title, detail: text });
      if (!this.state.run) this.speaker.say(text);
    }, onTimerDone: ({ label, reminder }) => {                                  // a timer ran out: a chime, and he says what it was
      const text = reminder && label ? `Reminder: ${label[0].toLowerCase()}${label.slice(1)}.` : label ? `The ${label[0].toLowerCase()}${label.slice(1)} timer is done.` : 'Time’s up.';
      this.speaker.chime(); this.local('note', { role: 'assistant', text });
      if (!this.speaker.muted) this.speaker.say(text);
    } });
    this.speakRunId = null;   // only replies to something sent from this screen are spoken
    this.watchers = [];
  }

  apply(input) {
    this.state = reduce(this.state, { ...input, at: input.at ?? Date.now() });
    this.onState(this.state);
  }

  local(name, data = {}) {
    this.apply({ type: 'local', name, ...data });
    if (this.pendingAck && ((name === 'speech' && (data.muted || (data.status === 'speaking' && data.text))) ||
        (name === 'voice' && data.status === 'listening') || (name === 'connection' && data.status !== 'online'))) this.cancelAck();
    if (name === 'connection') debugLog(this.log, `connection: ${data.status}`);
    if (name === 'voice' && data.status && data.status !== this.lastVoiceStatus) { this.lastVoiceStatus = data.status; debugLog(this.log, `voice: ${data.status}${data.viaWake ? ' (woken by his name)' : ''}`); }
    if (name === 'speech' && data.status) this.voice.hold(data.status === 'speaking', { paused: data.status === 'paused' });   // he must not wake himself
    if (name === 'voice' && data.status === 'listening' && data.viaWake && data.id !== this.chimedFor) {
      this.chimedFor = data.id;   // subsequent 50 ms level reports and synchronous speech events are the same wake
      const playing = Boolean(this.speaker.playing || this.speaker.queue?.length || ['speaking', 'paused'].includes(this.state.speech.status));
      const run = this.state.run;
      for (const key of [this.speakRunId, run?.runId, run?.userId]) this.rememberHushed(key);
      if (run || this.speakRunId || playing) { this.cancelAck(); this.speaker.stop(); }
      if (!playing && readPrefs().wakeChime === true) this.speaker.wakeChime();
    }
  }

  // Only the interrupted reply stays quiet; the transcript and future replies proceed normally.
  rememberHushed(key) {
    if (!key) return;
    const ids = this.hushedReplies ??= new Set(); ids.add(key);
    if (ids.size > 128) ids.delete(ids.values().next().value);
  }

  start() {
    this.stopped = false;
    this.local('speech', { muted: this.speaker.muted, status: 'off', available: this.speaker.available });
    this.voice.report();
    if (readPrefs().localCamera === true) this.camera.watch().catch(() => {});
    this.home.start();
    this.watchDevice();
    this.connect();
  }

  /** Is a physical keyboard connected? (When none is, he shows his own keys. The desktop's on-screen keyboard is not used: it is drawn under a full-screen window.) */
  watchDevice() {
    const keyboard = () => { try { return fs.readdirSync('/dev/input/by-id').some(n => n.endsWith('-event-kbd')); } catch { return false; } };
    this.local('device', { keyboard: keyboard() });
    const poll = setInterval(() => { const k = keyboard(); if (k !== this.state.device.keyboard) this.local('device', { keyboard: k }); }, 4000);
    this.watchers.push(() => clearInterval(poll));
    const patient = setInterval(() => { try { this.patience(); } catch (e) { this.log(`patience: ${e?.message ?? e}`); } }, 5000);
    this.watchers.push(() => clearInterval(patient));
  }

  connect() {
    clearTimeout(this.retryTimer);
    if (this.stopped) return;
    this.local('connection', { status: 'connecting' });
    let gw;
    try {
      gw = createGateway({
        onHelloOk: (hello) => { this.onHello(hello).catch(e => this.log(`after hello: ${e?.message ?? e}`)); },
        onEvent: (evt) => this.onEvent(evt),
        onConnectError: (err) => this.onConnectError(describeConnectError(err)),
        onReconnectPaused: (info) => this.onConnectError({ detailCode: info.detailCode, message: info.reason }),
        onClose: () => { if (this.state.connection.status === 'online') this.local('connection', { status: 'connecting', detail: 'reconnecting' }); },
      });
    } catch (e) {
      this.local('connection', { status: 'not-set-up', detail: String(e?.message ?? e) });
      return;
    }
    this.gw = gw;
    gw.client.start();
  }

  onConnectError(e) {
    if (e.detailCode === 'PAIRING_REQUIRED') {
      this.local('connection', { status: 'pairing', pairingRequestId: e.requestId ?? this.state.connection.pairingRequestId, detail: 'waiting for approval on the gateway' });
      // The client pauses on this error; keep the request alive by trying again with the same key.
      this.restartSoon(RETRY_PAIRING_MS);
    } else if (e.detailCode && /^AUTH_|PAIRING_|DEVICE_/.test(e.detailCode)) {
      this.local('connection', { status: 'auth-problem', detail: e.detailCode });
      this.restartSoon(30000);
    } else {
      this.local('connection', { status: 'connecting', detail: e.message ?? 'cannot reach the agent' });
    }
  }

  restartSoon(ms) {
    clearTimeout(this.retryTimer);
    const old = this.gw;
    this.retryTimer = setTimeout(async () => {
      try { await old?.client.stopAndWait({ timeoutMs: 1500 }); } catch {}
      this.connect();
    }, ms);
  }

  async request(method, params, opts) { return this.gw.client.request(method, params, opts); }

  async onHello(hello) {
    const defaults = hello.snapshot?.sessionDefaults ?? {};
    const agentId = defaults.defaultAgentId ?? 'main';
    let key = null;
    try { key = JSON.parse(fs.readFileSync(SESSION_FILE, 'utf8')).key; } catch {}
    if (process.env.ASTRO_FACE_SESSION === 'main') key = defaults.mainSessionKey ?? key;
    if (!key) {
      const created = await this.request('sessions.create', { agentId, label: this.sessionLabel });
      key = created.key;
      fs.writeFileSync(SESSION_FILE, JSON.stringify({ key, createdAt: new Date().toISOString() }), { mode: 0o600 });
    }
    if (typeof key !== 'string' || !key) throw new Error('Gateway did not select a conversation.');
    if (this.state.sessionKey && this.state.sessionKey !== key) { this.speaker.stop(); this.speakRunId = null; this.cancelAck(); this.requests?.clear(); this.hushedReplies?.clear(); this.waited = null; }
    this.local('hello', { sessionKey: key, agentId });
    await this.request('sessions.subscribe', {});
    await this.request('sessions.messages.subscribe', { key, includeApprovals: true });
    this.local('connection', { status: 'online' });
    // Catch up: history, anything waiting on the operator, the current plan.
    try {
      const h = await this.request('chat.history', { sessionKey: key, limit: 60, maxBytes: 262144, toolResultMaxChars: 500 });
      const messages = (h.messages ?? []).map((m, i) => ({ id: m.__openclaw?.id ?? `h:${i}`, role: m.role, text: m.role === 'assistant' ? stripReasoning(textOf(m)).trim() : textOf(m), at: m.timestamp ?? null, runId: null, state: 'ok' }))
        .filter(m => (m.role === 'user' || m.role === 'assistant') && m.text.trim());
      if (this.state.sessionKey === key) this.local('history', { messages });
    } catch (e) { this.log(`history: ${e?.message ?? e}`); }
    try { const q = await this.request('question.list', {}); for (const rec of sessionQuestions(q, key)) if (this.state.sessionKey === key && rec.status === 'pending') this.apply({ type: 'gateway', event: 'question.requested', payload: rec }); } catch {}
    try { const c = await this.request('progressCard.get', { sessionKey: key }); if (this.state.sessionKey === key && matchesConversation(c.card, key)) this.local('progress-card', { card: c.card }); } catch {}
  }

  onEvent(evt) {
    if (evt.event === 'tick' || evt.event === 'health' || evt.event === 'presence') return;
    const before = this.state;
    const p = evt.payload ?? {};
    if (!matchesConversation(p, before.sessionKey, before.run?.runId, evt.event)) return;
    this.apply({ type: 'gateway', event: evt.event, payload: p });
    // One line per request, numbers only: how it was asked, how long to his first word, how long in all, how it ended.
    if (evt.event === 'chat' && p.runId) {
      const turn = before.messages.find(m => m.role === 'user' && (m.runId === p.runId || m.id === `u:${p.runId}`));
      const req = this.requests.get(turn?.id);
      if (p.state === 'delta' && req && !req.firstAt) req.firstAt = Date.now();
      if (['final', 'aborted', 'error'].includes(p.state) && before.run?.runId === p.runId) {
        const r = req ?? { at: before.run.startedAt ?? Date.now(), via: 'unasked', firstAt: 0 }; const sec = (ms) => (ms / 1000).toFixed(1);
        this.log(`request (${r.via}${r.still ? ', with a camera still' : ''}): ${r.firstAt ? `first word after ${sec(r.firstAt - r.at)} s, ` : ''}${p.state} after ${sec(Date.now() - r.at)} s, ${before.activity.length} jobs, ${String(before.reply.text ?? '').length} characters, said ${this.waited?.n ?? 0} time(s) he was still on it`);
        this.requests.delete(turn?.id);
      }
    }
    if (p.runId && this.state.run?.runId === p.runId && this.hushedReplies?.has(this.state.run.userId)) this.rememberHushed(p.runId);
    const hushed = this.hushedReplies?.has(p.runId);
    if (hushed && evt.event === 'chat' && this.speakRunId === p.runId && ['final', 'aborted', 'error'].includes(p.state)) this.speakRunId = null;
    // A reply the agent starts by itself is spoken like any other.
    if (evt.event === 'chat' && !hushed && p.runId && !this.speakRunId && this.state.run?.runId === p.runId && (p.state === 'delta' || p.state === 'status')) { this.speaker.open(); this.speakRunId = p.runId; }
    // A reply that arrived whole from somewhere other than the run on screen: said after whatever he is saying now.
    if (evt.event === 'session.message' && this.state.messages !== before.messages) { const added = this.state.messages.findLast(m => m.role === 'assistant' && !before.messages.includes(m)); if (added && !this.hushedReplies?.has(added.runId)) this.speaker.sayAll(added.text); }
    if (evt.event === 'chat' && !hushed && this.speakRunId && evt.payload?.runId === this.speakRunId) {
      const st = evt.payload.state;
      if (st === 'delta') { const t = this.state.reply.text, b = before.reply.text; if (b && !t.startsWith(b.slice(0, 40))) { this.speaker.stop(); this.speaker.open(); this.log('speech: what he had begun turned out to be reasoning; started again from the answer'); } this.speaker.feed(t); }
      else if (st === 'final') { const last = this.state.messages.findLast(m => m.role === 'assistant' && m.runId === p.runId); this.speaker.feed(last?.text ?? before.reply.text, { final: true }); this.speakRunId = null; }
      else if (st === 'aborted' || st === 'error') { this.speaker.stop(); this.speakRunId = null; }
    }
    if (evt.event === 'progressCard.changed' && evt.payload?.sessionKey === this.state.sessionKey) {
      const key = this.state.sessionKey;
      this.request('progressCard.get', { sessionKey: key }).then(c => { if (this.state.sessionKey === key && matchesConversation(c.card, key)) this.local('progress-card', { card: c.card }); }).catch(() => {});
    }
  }

  /**
   * A long job is not left in silence: after half a minute without a word from him he says he is still on it, and
   * again every minute and a quarter, three times at most. Not while he is asking you something, listening or answering.
   * `patience: false` in prefs.json turns it off.
   */
  patience() {
    const s = this.state; const run = s.run; const now = Date.now();
    if (!run) { this.waited = null; return; }
    if (this.hushedReplies?.has(run.runId) || this.hushedReplies?.has(run.userId)) return;
    if (!this.waited || this.waited.key !== (run.runId ?? run.startedAt)) this.waited = { key: run.runId ?? run.startedAt, lastAt: now, n: 0 };
    const w = this.waited;
    if (s.speech.status === 'speaking' || s.speech.status === 'paused') { w.lastAt = now; return; }
    if (s.voice.status !== 'off' || s.questions.length || s.approvals.length || run.phase === 'replying' || run.phase === 'asking') return;
    if (w.n >= 3 || now - w.lastAt < (w.n === 0 ? 30000 : 75000)) return;
    if (this.speaker.muted || !this.speaker.available || readPrefs().patience === false) return;
    w.lastAt = now; w.n++;
    this.speaker.say(run.phase === 'waking' ? 'Still waiting for the reply model to start.' :
      run.phase === 'model-wait' ? (run.modelWaitReason === 'slot' ? 'Still waiting for the model to be available.' : 'Still waiting for the model to respond.') : w.n === 1 ? 'Still working on it.' : w.n === 2 ? 'Still on it.' : 'This one is taking a while. Still going.');
  }

  // ---- what the owner can do from the screen ----

  async send(text, { voiceId } = {}) {
    const message = String(text ?? '').replace(/\s+/g, ' ').trim();
    if (!message) return { ok: false, reason: 'empty' };
    if (voiceId !== undefined && voiceId !== null) {            // one utterance, one message
      if (this.sentVoiceIds.has(voiceId)) return { ok: false, reason: 'already sent' };
      this.sentVoiceIds.add(voiceId); if (this.sentVoiceIds.size > 200) this.sentVoiceIds.delete(this.sentVoiceIds.values().next().value);
    }
    // A word to stop him is obeyed here and now: he falls silent, whatever he was doing is stopped, and nothing is sent.
    if (parseStop(message)) { this.speaker.stop(); this.local('note', { role: 'user', text: message }); if (this.state.run) await this.abort(); return { ok: true, local: true }; }
    // A camera he puts on screen himself, at once: the model is not woken for it.
    // A question about what a camera shows goes to the agent with a still from that camera (checked first: "what do you see" is not "show me").
    const asked = this.home.ready ? parseCameraAsk(message, this.home.cameras()) : null;
    const cam = this.home.ready && !asked ? parseWatch(message, this.home.cameras()) : null;
    if (cam) {
      const said = cam.kind === 'close' ? (this.watching ? (this.closeWatch('asked'), 'Put away.') : 'No camera is showing.') : (await this.openWatch(cam.camera, 'asked')) ? `Here is the ${cam.camera.title.toLowerCase()}.` : `I can't reach the ${cam.camera.title.toLowerCase()} camera.`;
      this.local('note', { role: 'user', text: message }); this.local('note', { role: 'assistant', text: said });
      if (!this.speaker.muted) { this.speaker.begin(); this.speaker.say(said); }
      return { ok: true, local: true };
    }
    // A timer or a reminder he does himself, at once: the model is not woken for it.
    const timer = parseTimer(message);
    if (timer && this.home.ready && (timer.kind !== 'left' || timer.explicit || this.home.timersNow().length)) { const said = await this.timer(timer); if (said) { this.local('note', { role: 'user', text: message }); this.local('note', { role: 'assistant', text: said }); if (!this.speaker.muted) { this.speaker.begin(); this.speaker.say(said); } return { ok: true, local: true }; } }
    if (this.state.connection.status !== 'online') return { ok: false, reason: 'offline' };
    const key = this.state.sessionKey;
    const idempotencyKey = crypto.randomUUID(); const busy = Boolean(this.state.run);
    if (!busy) this.speaker.begin();   // while he is still answering, the new request waits its turn and he finishes what he is saying
    // A picture he is holding goes with the next thing said, once, and is not kept afterwards.
    const still = asked ? await this.home.still(asked.entity) : null;
    if (this.state.sessionKey !== key) return { ok: false, reason: 'Conversation changed.' };
    const picture = still ? { jpeg: still } : this.camera.take();
    const wire = still ? `${message}\n\n(Attached: a still from the ${asked.title} camera, from its most recent recording, not a live view.)` : message;
    const userId = `u:${idempotencyKey}`;
    const req = { at: Date.now(), via: voiceId !== undefined && voiceId !== null ? 'spoken' : 'typed', firstAt: 0, still: Boolean(still) };
    this.requests.set(userId, req);
    if (this.requests.size > 200) this.requests.delete(this.requests.keys().next().value);
    this.local('send', { text: message, idempotencyKey, picture: Boolean(picture) });
    // Start the clock at submission, but do not claim the request until the gateway accepts it.
    const waiting = !busy && this.state.run?.userId === userId && req.via === 'spoken' && readPrefs().acknowledge === true
      ? { userId, generation: this.speaker.generation, due: performance.now() + SPOKEN_ACK_MS } : null;
    if (waiting) { this.cancelAck(); this.pendingAck = waiting; }
    try {
      const attachments = picture ? [{ type: 'image', mimeType: 'image/jpeg', fileName: 'what-he-sees.jpg', origin: 'file', content: picture.jpeg.toString('base64'), sizeBytes: picture.jpeg.length, ...(picture.width ? { width: picture.width, height: picture.height } : {}) }] : undefined;
      const ack = await this.request('chat.send', { sessionKey: key, message: wire, idempotencyKey, deliver: false, ...(attachments ? { attachments } : {}) });
      if (this.state.sessionKey !== key) return { ok: false, reason: 'Conversation changed.' };
      if (this.hushedReplies?.has(userId)) this.rememberHushed(ack.runId);
      if (this.state.run?.userId === `u:${idempotencyKey}`) this.speakRunId = ack.runId ?? null;   // a request that waits its turn is spoken when its run starts (it is taken up like one he starts himself)
      this.local('send-ack', { runId: ack.runId, idempotencyKey });
      this.scheduleAck(userId);
      return { ok: true };
    } catch (e) {
      if (this.state.sessionKey !== key) return { ok: false, reason: 'Conversation changed.' };
      this.local('send-failed', { idempotencyKey, detail: describeConnectError(e).message }); this.log(`request (${req.via}): could not be sent`); this.requests.delete(userId);
      if (this.pendingAck?.userId === userId) this.cancelAck();
      return { ok: false, reason: 'failed' };
    }
  }

  cancelAck() { clearTimeout(this.ackTimer); this.ackTimer = null; this.pendingAck = null; }

  scheduleAck(userId) {
    const ack = this.pendingAck;
    if (!ack || ack.userId !== userId) return;   // a queued or obsolete send was acknowledged
    this.ackTimer = setTimeout(() => {
      if (this.pendingAck !== ack) return;
      this.cancelAck();   // one opportunity per spoken turn; never queue it behind a real answer
      const s = this.state, r = s.run;
      if (this.stopped || s.connection.status !== 'online' || r?.userId !== userId ||
          this.speaker.generation !== ack.generation || this.hushedReplies?.has(userId) ||
          s.voice.status !== 'off' || s.speech.status !== 'off' || s.speech.muted || this.speaker.muted ||
          s.questions.length || s.approvals.length || s.reply.text.trim() || r.firstTextAt != null ||
          s.activity.length || s.plan?.steps?.length || !['queued', 'thinking', 'sending', 'waking', 'model-wait'].includes(r.phase) ||
          readPrefs().acknowledge !== true) return;
      if (r.phase === 'waking') this.speaker.acknowledge('model-start');
      else if (r.phase === 'model-wait') this.speaker.acknowledge('model-wait');
      else this.speaker.acknowledge();
    }, Math.max(0, Math.ceil(ack.due - performance.now())));
    this.ackTimer.unref?.();
  }

  // ---- a house camera on screen (live view; nothing is recorded or kept) ----

  /** Something moved in front of a camera. */
  motion(cam, { at = Date.now() } = {}) {
    if (at <= (this.moved.get(cam.entity) ?? 0) + 20000) return;                          // the same movement, reported a second time by the slow road
    this.moved.set(cam.entity, at);
    if (readPrefs().motionPopups !== true) return;
    if (Date.now() < (this.quiet.get(cam.entity) ?? 0)) return;
    if (this.watching) { if (this.watching.cam.entity === cam.entity) this.watchFor(45000); return; }   // already looking: stay a little longer; another camera waits its turn
    this.openWatch(cam, 'motion', at).catch(e => this.log(`watch: ${e?.message ?? e}`));
  }
  watchFor(ms) { const w = this.watching; if (!w) return; clearTimeout(w.timer); w.timer = setTimeout(() => this.closeWatch('time'), ms); w.timer.unref?.(); }
  async openWatch(cam, reason, at = null) {
    const config = await this.home.rtcConfig(cam.entity);
    if (!config) return false;
    if (this.watching) this.closeWatch('replaced');
    const id = this.watchSeq++;
    this.watching = { id, cam, reason, sessions: new Map(), timer: null };
    this.watchFor(reason === 'motion' ? 45000 : 120000);
    this.local('watch', { status: 'live', id, camera: cam.key, title: cam.title, reason, at, config: config.configuration ?? null, dataChannel: config.dataChannel ?? null });
    return true;
  }
  /** why: tap | time | asked | replaced | failed. After a tap the same camera keeps quiet for three minutes. */
  closeWatch(why = 'tap') {
    const w = this.watching; if (!w) return;
    this.watching = null; clearTimeout(w.timer);
    for (const s of w.sessions.values()) { try { s.stop?.(); } catch {} }
    this.quiet.set(w.cam.entity, Date.now() + (why === 'tap' ? 180000 : 60000));
    this.local('watch', { status: 'none' });
  }
  /** A page offers to receive the live view. `send` passes Home Assistant's replies back to that page. */
  async watchOffer(viewer, id, offer, send) {
    const w = this.watching; if (!w || w.id !== id || typeof offer !== 'string') return { ok: false, reason: 'not showing' };
    w.sessions.get(viewer)?.stop?.();
    const sess = { stop: null, session: null }; w.sessions.set(viewer, sess);
    const r = await this.home.rtcOffer(w.cam.entity, offer, (ev) => { if (ev.type === 'session') sess.session = ev.session_id; send({ type: 'watch-rtc', id, event: ev }); });
    if (!r.ok) { w.sessions.delete(viewer); return r; }
    sess.stop = r.stop; if (this.watching !== w) r.stop();
    return { ok: true };
  }
  async watchCandidate(viewer, id, candidate) {
    const w = this.watching; const sess = w?.id === id ? w.sessions.get(viewer) : null;
    if (!sess?.session || !candidate) return { ok: false, reason: 'not ready' };
    const r = await this.home.rtcCandidate(w.cam.entity, sess.session, candidate); return { ok: Boolean(r.success) };
  }
  /** A page has gone: its live view is ended. */
  watchGone(viewer) { const s = this.watching?.sessions.get(viewer); if (s) { try { s.stop?.(); } catch {} this.watching.sessions.delete(viewer); } }

  /** Does what was asked about a timer and returns what he says back, or null to leave it to the agent. */
  async timer(t) {
    const name = (x) => (x.label ? (x.reminder ? `The reminder to ${x.label[0].toLowerCase()}${x.label.slice(1)}` : `The ${x.label[0].toLowerCase()}${x.label.slice(1)} timer`) : 'The timer');
    if (t.kind === 'start') {
      const r = await this.home.startTimer(t.ms, { label: t.label, reminder: t.reminder });
      if (!r.ok) return r.reason === 'all in use' ? 'All my timers are in use. Cancel one first.' : null;
      const d = sayDuration(t.ms);
      return t.reminder && t.label ? `I’ll remind you in ${d} to ${t.label[0].toLowerCase()}${t.label.slice(1)}.` : t.label ? `${t.label} timer, ${d}. Starting now.` : `${d[0].toUpperCase()}${d.slice(1)}. Starting now.`;
    }
    if (t.kind === 'cancel') { const n = await this.home.cancelTimers(); return n === 0 ? 'No timer is running.' : n === 1 ? 'Timer cancelled.' : `${n} timers cancelled.`; }
    if (t.kind === 'left') {
      const list = this.home.timersNow(); if (!list.length) return 'No timer is running.';
      return list.map(x => `${name(x)} has ${sayDuration(Math.max(0, (x.endsAt ?? Date.now()) - Date.now()))} left.`).join(' ');
    }
    return null;
  }

  async abort() {
    this.cancelAck(); this.speaker.stop();
    if (!this.state.run) return { ok: false, reason: 'nothing running' };
    try { await this.request('chat.abort', { sessionKey: this.state.sessionKey, ...(this.state.run.runId ? { runId: this.state.run.runId } : {}) }); return { ok: true }; }
    catch (e) { return { ok: false, reason: describeConnectError(e).message }; }
  }

  async answer(id, answers, text = null) {
    if (!this.state.questions.some(q => q.id === id)) return { ok: false, reason: 'Question is not pending in this conversation.' };
    const key = this.state.sessionKey;
    try { await this.request('question.resolve', { id, answers: { answers } }); if (this.state.sessionKey === key) this.local('question-answered', { id, text }); return { ok: true }; }
    catch (e) { return { ok: false, reason: describeConnectError(e).message }; }
  }

  async stop() {
    this.stopped = true;
    clearTimeout(this.retryTimer);
    this.voice.cancel(); this.voice.setPresent(false);
    this.speaker.stop(); this.camera.stop(); this.home.stop(); this.echo.stop(); this.hearing?.stop(); this.vad?.stop(); this.cancelAck();
    for (const w of this.watchers) w();
    this.watchers = [];
    try { await this.gw?.client.stopAndWait({ timeoutMs: 1500 }); } catch {}
  }
}
