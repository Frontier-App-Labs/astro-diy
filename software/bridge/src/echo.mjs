// Hearing while he speaks.
//
// The microphone hears his own voice from the speaker, so until now he stopped listening for his
// name whenever he spoke. PipeWire (the Pi's sound system) has an echo canceller: given what is
// being played, it takes that out of what the microphone hears. Here it is asked for a pair of
// devices of our own, "astro_ec_sink" (he speaks into it; it plays on the ordinary speaker) and
// "astro_ec_source" (the microphone without his voice). They exist only while this bridge runs, are
// used only by it, and never become the desktop's default devices. If the canceller cannot be had,
// everything works as before: plain devices, and he does not listen while he speaks.
import { spawn, spawnSync } from 'node:child_process';

// media.class .../Internal: his two devices are for him alone. As ordinary devices they showed up in the desktop's own
// sound settings, and the top bar's volume control lost its slider while they existed.
// node.latency: without it the canceller's 10 ms blocks pull the whole sound system down to 256-sample steps (5 ms),
// which this Pi misses several times a second whenever it is busy, and every miss is a crackle in his voice.
const ARGS = `{ library.name = aec/libspa-aec-webrtc monitor.mode = false node.latency = 1024/48000
  capture.props = { node.name = astro_ec_capture node.passive = true }
  source.props = { node.name = astro_ec_source media.class = Audio/Source/Internal node.description = "Astro: microphone without his own voice" priority.session = 1 priority.driver = 1 }
  sink.props = { node.name = astro_ec_sink media.class = Audio/Sink/Internal node.description = "Astro: his voice" priority.session = 1 priority.driver = 1 }
  playback.props = { node.name = astro_ec_playback node.passive = true } }`;

export class Echo {
  constructor({ log = () => {}, onChange = () => {} } = {}) { this.log = log; this.onChange = onChange; this.child = null; this.on = false; this.stopped = false; this.timer = null; }

  start() {
    if (this.child || this.stopped) return;
    let child;
    try { child = spawn('pw-cli', ['-m', 'load-module', 'libpipewire-module-echo-cancel', ARGS], { stdio: ['pipe', 'ignore', 'ignore'] }); } catch (e) { this.log(`echo: ${e?.message ?? e}`); return; }
    this.child = child;                                  // its input is kept open: when the bridge goes, it sees the end of it and goes too
    child.on('error', () => {});
    child.on('exit', () => { if (this.child !== child) return; this.child = null; const was = this.on; this.on = false; if (was) { this.log('echo: the canceller stopped; back to the plain microphone'); this.onChange(false); } if (!this.stopped) { clearTimeout(this.timer); this.timer = setTimeout(() => this.start(), 30000); this.timer.unref?.(); } });
    const check = (n) => {
      if (this.child !== child) return;
      const r = spawnSync('pw-cli', ['ls', 'Node'], { encoding: 'utf8', timeout: 3000 });
      if (/astro_ec_source/.test(r.stdout ?? '') && /astro_ec_sink/.test(r.stdout ?? '')) { this.on = true; this.onChange(true); return; }
      if (n < 8) { const t = setTimeout(() => check(n + 1), 500); t.unref?.(); } else { this.log('echo: the canceller did not come up; using the plain microphone'); try { child.kill('SIGTERM'); } catch {} }
    };
    const t = setTimeout(() => check(0), 700); t.unref?.();
    process.once('exit', () => { try { child.kill('SIGTERM'); } catch {} });
  }
  stop() { this.stopped = true; clearTimeout(this.timer); const c = this.child; this.child = null; this.on = false; try { c?.kill('SIGTERM'); } catch {} }
  /** Which device to record from, and which to play into (null: the ordinary one). */
  get source() { return this.on ? 'astro_ec_source' : null; }
  get sink() { return this.on ? 'astro_ec_sink' : null; }
}
