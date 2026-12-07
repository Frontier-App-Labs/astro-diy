// Optional Linux camera support. Availability is detected on each device.
//
//   USB camera:        appears under /dev/v4l/by-id when plugged in; one frame is read with ffmpeg.
//   Pi camera module:  found once at start with rpicam-hello; one frame is taken with rpicam-still.
//   Stand-in:          ASTRO_FACE_FAKE_CAMERA=1 uses ffmpeg's test picture through the same path,
//                      so everything after "a frame arrived" is proven before a camera exists.
//
// (The Pi has many /dev/video* nodes that are decoders, not cameras, so a camera is recognised by
// what it is, never by the node existing.)
//
// One picture at a time is held, in memory only, until it is sent or put away. Nothing is written
// to disk.
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';

const BY_ID = '/dev/v4l/by-id';
const KEEP_MS = 120000;           // a picture nobody used is forgotten after this
const MAX_BYTES = 4 * 1024 * 1024;

function run(cmd, args, { timeoutMs = 8000, max = MAX_BYTES } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'ignore'] });
    const chunks = []; let size = 0; let done = false;
    const end = (err, out) => { if (done) return; done = true; clearTimeout(timer); if (err) reject(err); else resolve(out); };
    const timer = setTimeout(() => { try { child.kill('SIGKILL'); } catch {} end(new Error('the camera took too long')); }, timeoutMs);
    child.stdout.on('data', (b) => { size += b.length; if (size <= max) chunks.push(b); });
    child.on('error', (e) => end(e));
    child.on('close', (code) => { if (code !== 0 && !chunks.length) end(new Error(`${cmd} ended with ${code}`)); else end(null, Buffer.concat(chunks)); });
  });
}

const isJpeg = (b) => b.length > 1000 && b[0] === 0xff && b[1] === 0xd8;
/** Width and height from a JPEG's own header. */
export function jpegSize(b) {
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) { i++; continue; }
    const m = b[i + 1]; const len = b.readUInt16BE(i + 2);
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { height: b.readUInt16BE(i + 5), width: b.readUInt16BE(i + 7) };
    i += 2 + len;
  }
  return { width: 0, height: 0 };
}

export class Camera {
  /** emit(name, data): 'device' { camera }, 'look' { status: taking | ready | failed | none, id, width, height, detail } */
  constructor({ emit, log = () => {} }) {
    this.emit = emit; this.log = log;
    this.found = null;          // { kind: 'usb' | 'pi' | 'fake', device }
    this.picture = null;        // { id, jpeg, width, height, at }
    this.nextId = Date.now(); this.busy = false;   // never a number an earlier run of the bridge used this.poll = null; this.forget = null;
  }

  get present() { return Boolean(this.found); }

  usbCamera() {
    try { const n = fs.readdirSync(BY_ID).filter(x => x.endsWith('-video-index0')).sort()[0]; return n ? { kind: 'usb', device: `${BY_ID}/${n}` } : null; } catch { return null; }
  }
  piCamera() {
    return new Promise((resolve) => {
      execFile('rpicam-hello', ['--list-cameras'], { timeout: 6000 }, (err, stdout) => resolve(!err && /^\s*\d+\s*:/m.test(String(stdout)) ? { kind: 'pi', device: '0' } : null));
    });
  }

  /** Looks for a camera now and keeps looking: a USB one can be plugged in at any time. */
  async watch() {
    const fake = process.env.ASTRO_FACE_FAKE_CAMERA === '1' ? { kind: 'fake', device: 'test picture' } : null;
    const pi = fake ? null : await this.piCamera();
    const check = () => {
      const now = fake ?? this.usbCamera() ?? pi;
      if (Boolean(now) !== Boolean(this.found) || now?.device !== this.found?.device) { this.found = now; this.emit('device', { camera: Boolean(now) }); if (!now) this.putAway(); }
    };
    check(); this.emit('device', { camera: this.present });
    this.poll = setInterval(check, 4000); this.poll.unref?.();
  }
  stop() { clearInterval(this.poll); clearTimeout(this.forget); this.picture = null; }

  async frame() {
    const c = this.found; if (!c) throw new Error('no camera');
    // The first frames from a camera are dark while it settles, so a later one is kept.
    const tail = ['-vf', "select=gte(n\\,8),scale='min(1280,iw)':-2", '-frames:v', '1', '-q:v', '5', '-f', 'image2pipe', '-vcodec', 'mjpeg', 'pipe:1'];
    if (c.kind === 'pi') return run('rpicam-still', ['-n', '-t', '900', '--width', '1280', '--height', '960', '-q', '82', '-o', '-']);
    if (c.kind === 'fake') return run('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=15', ...tail]);
    return run('ffmpeg', ['-loglevel', 'error', '-f', 'v4l2', '-i', c.device, ...tail]);
  }

  /** Takes one picture and holds it. */
  async look() {
    if (this.busy) return { ok: false, reason: 'busy' };
    if (!this.found) return { ok: false, reason: 'no camera' };
    this.busy = true; const id = this.nextId++;
    this.emit('look', { status: 'taking', id });
    try {
      const jpeg = await this.frame();
      if (!isJpeg(jpeg)) throw new Error('the camera gave no picture');
      this.picture = { id, jpeg, ...jpegSize(jpeg), at: Date.now() };
      clearTimeout(this.forget); this.forget = setTimeout(() => { if (this.picture?.id === id) this.putAway(); }, KEEP_MS); this.forget.unref?.();
      this.emit('look', { status: 'ready', id, width: this.picture.width, height: this.picture.height });
      return { ok: true, id };
    } catch (e) {
      this.log(`camera: ${e?.message ?? e}`);
      this.emit('look', { status: 'failed', id, detail: 'the camera did not answer' });
      return { ok: false, reason: 'failed' };
    } finally { this.busy = false; }
  }

  /** A picture from somewhere else (the camera at the door, say) is held the same way, with a name for where it is from. */
  hold(jpeg, title = null) {
    if (!isJpeg(jpeg)) return false;
    const id = this.nextId++; this.picture = { id, jpeg, ...jpegSize(jpeg), at: Date.now(), title };
    clearTimeout(this.forget); this.forget = setTimeout(() => { if (this.picture?.id === id) this.putAway(); }, KEEP_MS); this.forget.unref?.();
    this.emit('look', { status: 'ready', id, title, width: this.picture.width, height: this.picture.height });
    return true;
  }

  /** The held picture, handed over once (for sending); it is not kept afterwards. */
  take() { const p = this.picture; this.picture = null; clearTimeout(this.forget); if (p) this.emit('look', { status: 'none' }); return p; }
  putAway() { if (!this.picture) { this.emit('look', { status: 'none' }); return; } this.picture = null; clearTimeout(this.forget); this.emit('look', { status: 'none' }); }
}
