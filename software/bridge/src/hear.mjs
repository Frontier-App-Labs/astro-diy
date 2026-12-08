// The Pi uses one Vosk model for wake detection and offline request transcription.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONFIG_DIR } from './store.mjs';
import { DEFAULT_WAKE_PHRASE } from './wake-name.mjs';

const HOME = path.join(CONFIG_DIR, 'hear');
const PYTHON = path.join(HOME, 'env', 'bin', 'python');
const SCRIPT = fileURLToPath(new URL('../../hear/hear.py', import.meta.url));
const NEEDS = [PYTHON, path.join(HOME, 'vosk-model-small-en-us-0.15', 'am', 'final.mdl')];

const WORKER_RETRY_MS = 5000;
const WORKER_RETRY_MAX_MS = 60000;

export class LocalHearing {
  constructor({ log = () => {}, phrase = DEFAULT_WAKE_PHRASE, spawnWorker = spawn, onReadyChange = () => {} } = {}) {
    this.log = log; this.phrase = phrase; this.spawnWorker = spawnWorker; this.onReadyChange = onReadyChange;
    this.child = null; this.ready = false; this.loadingModel = false; this.waiting = []; this.out = '';
    this.retryTimer = null; this.retryAt = 0; this.retryDelay = WORKER_RETRY_MS;
    this.restarts = 0; this.stopped = false;
  }

  static get installed() { return NEEDS.every((p) => existsSync(p)); }

  start() {
    if (this.child || this.stopped || this.retryTimer) return false;
    if (!LocalHearing.installed) { this.retry(); return false; }
    const began = performance.now();
    let readySince = null;
    const child = this.spawnWorker(PYTHON, [SCRIPT], { stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, ASTRO_HEAR_HOME: HOME, ASTRO_HEAR_REPORT_LOADING: '1', ASTRO_HEAR_PROMPT: this.phrase } });
    this.child = child; this.ready = false; this.out = '';
    child.stdin.on('error', () => {});
    child.stderr.resume(); // Worker errors may include local paths.
    const queue = this.waiting = [];
    const startupTimer = setTimeout(() => {
      if (this.child === child && !this.ready) {
        this.log('hearing: local model startup timed out after 15 seconds');
        child.kill('SIGKILL');
      }
    }, 15000);
    startupTimer.unref();
    child.stdout.on('data', (d) => {
      if (child !== this.child) return;
      this.out += d; let i;
      while ((i = this.out.indexOf('\n')) >= 0) {
        const line = this.out.slice(0, i); this.out = this.out.slice(i + 1);
        let msg; try { msg = JSON.parse(line); } catch { continue; }
        if (msg.loadingModel === true && !this.ready) { this.loadingModel = true; this.onReadyChange(); continue; }
        if (msg.ready) { clearTimeout(startupTimer); this.ready = true; this.loadingModel = false; this.onReadyChange(); readySince = performance.now(); this.log(`hearing: his name is now heard on the Pi (model ready in ${((performance.now() - began) / 1000).toFixed(1)} s)`); continue; }
        const w = queue.shift(); if (!w) continue;
        clearTimeout(w.timer);
        if (w.done) continue;                      // it had already given up on this one
        w.done = true; if (msg.error) w.reject(new Error(`the Pi's hearing: ${msg.error}`)); else w.resolve(msg);
      }
    });
    child.on('error', () => {});
    const stopAtExit = () => { try { child.kill('SIGTERM'); } catch {} };
    process.once('exit', stopAtExit);
    child.on('close', (code) => {
      clearTimeout(startupTimer);
      process.off('exit', stopAtExit);
      for (const w of queue.splice(0)) { clearTimeout(w.timer); if (!w.done) { w.done = true; w.reject(new Error("the Pi's hearing stopped")); } }
      if (this.child !== child) return;
      this.child = null; const was = this.ready, loading = this.loadingModel; this.ready = false; this.loadingModel = false; if (was || loading) this.onReadyChange();
      if (this.stopped) return;
      this.log(`hearing: the Pi's hearing stopped (code ${code})${was ? '' : ' before it was ready'}; waiting for the local recognizer to restart`);
      if (readySince !== null && performance.now() - readySince >= WORKER_RETRY_MAX_MS) this.retryDelay = WORKER_RETRY_MS;
      this.retry();
    });
    return true;
  }

  retry() {
    const delay = this.retryDelay;
    this.retryDelay = Math.min(delay * 2, WORKER_RETRY_MAX_MS);
    this.retryAt = performance.now() + delay;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      this.restarts++;
      this.start();
    }, delay);
    this.retryTimer.unref?.();
  }

  status() {
    let state = 'idle';
    if (this.stopped) state = 'stopped';
    else if (this.ready) state = 'ready';
    else if (this.child) state = 'starting';
    else if (this.retryTimer) state = 'retrying';
    return { state, loadingModel: this.loadingModel, restarts: this.restarts, retryInMs: this.retryTimer ? Math.max(0, Math.ceil(this.retryAt - performance.now())) : null };
  }

  /** Use 'q' for a name check and 'c' for unrestricted request transcription. */
  ask(kind, pcm, timeoutMs) {
    if (!this.ready || !this.child) return Promise.reject(new Error("the Pi's hearing is not ready"));
    return new Promise((resolve, reject) => {
      const w = { resolve, reject, done: false, timer: null };
      const child = this.child;
      w.timer = setTimeout(() => {
        if (w.done) return;
        w.done = true;
        reject(new Error(`the Pi's hearing took longer than ${timeoutMs / 1000} s`));
        if (this.child === child) child.kill('SIGKILL');
      }, timeoutMs);
      this.waiting.push(w);
      const head = Buffer.alloc(5); head.write(kind === 'c' ? 'c' : 'q', 0, 'ascii'); head.writeUInt32LE(pcm.length, 1);
      this.child.stdin.write(head); this.child.stdin.write(pcm);
    });
  }

  /** Rebuild the vocabulary when the shared wake phrase changes. */
  setPhrase(phrase) { if (phrase === this.phrase) return; this.phrase = phrase; if (this.child) { const c = this.child; this.child = null; this.ready = false; this.loadingModel = false; this.onReadyChange(); try { c.kill('SIGTERM'); } catch {} this.start(); } }

  stop() { this.stopped = true; clearTimeout(this.retryTimer); this.retryTimer = null; const c = this.child; this.child = null; this.ready = false; this.loadingModel = false; this.onReadyChange(); try { c?.kill('SIGTERM'); } catch {} }
}

// Is someone talking right now? app/hear/vad.py runs Silero VAD on each 32 ms of what the microphone hears while he is
// listening to you, so he can tell when you have finished.
const VAD_SCRIPT = fileURLToPath(new URL('../../hear/vad.py', import.meta.url));
const VAD_MODEL = path.join(HOME, 'silero_vad.onnx');
const WINDOW_BYTES = 1024;   // 512 samples of 16 kHz mono 16-bit

export class LocalVad {
  constructor({ log = () => {} } = {}) { this.log = log; this.child = null; this.ready = false; this.pending = Buffer.alloc(0); this.onProb = () => {}; this.restarts = []; this.stopped = false; }
  static get installed() { return existsSync(PYTHON) && existsSync(VAD_MODEL); }
  start() {
    if (this.child || this.stopped || !LocalVad.installed) return false;
    const child = spawn(PYTHON, [VAD_SCRIPT], { stdio: ['pipe', 'pipe', 'ignore'], env: { ...process.env, ASTRO_VAD_MODEL: VAD_MODEL } });
    this.child = child; this.ready = false; this.pending = Buffer.alloc(0);
    child.stdin.on('error', () => {});
    child.stdout.on('data', (d) => {
      let i = 0;
      if (!this.ready) { if (d[0] === 82) { this.ready = true; i = 1; } else return; }   // "R": loaded
      for (; i < d.length; i++) { try { this.onProb(d[i] / 255); } catch {} }
    });
    child.on('error', () => {});
    child.on('exit', (code) => {
      if (this.child !== child) return; this.child = null; this.ready = false;
      if (this.stopped) return;
      this.log(`hearing: the Pi's talk detector stopped (code ${code}); he goes by loudness alone meanwhile`);
      const now = Date.now(); this.restarts = this.restarts.filter((t) => now - t < 600000);
      if (this.restarts.length < 3) { this.restarts.push(now); const t = setTimeout(() => this.start(), 5000); t.unref?.(); }
    });
    process.once('exit', () => { try { child.kill('SIGTERM'); } catch {} });
    return true;
  }
  /** A new utterance: forget the last one. */
  reset() { if (!this.ready) return; this.pending = Buffer.alloc(0); this.child.stdin.write('r'); }
  /** Microphone sound, any length: judged 512 samples at a time. */
  feed(pcm) {
    if (!this.ready) return;
    this.pending = this.pending.length ? Buffer.concat([this.pending, pcm]) : pcm;
    while (this.pending.length >= WINDOW_BYTES) { this.child.stdin.write('a'); this.child.stdin.write(this.pending.subarray(0, WINDOW_BYTES)); this.pending = this.pending.subarray(WINDOW_BYTES); }
  }
  stop() { this.stopped = true; const c = this.child; this.child = null; this.ready = false; try { c?.kill('SIGTERM'); } catch {} }
}
