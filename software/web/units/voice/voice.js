// Voice: tap him to talk, tap again (or pause) to finish; or say his name. The speaker block mutes
// his voice; the microphone block turns listening for his name on and off; the camera block (there
// only when a camera is connected) has him take a look.
import { block, glyph } from '../../core/glyphs.js';

export function mountVoice({ faceButton, controls, store, ui }) {
  const speaker = block({ label: 'Mute his voice', icon: 'speaker' });
  const wake = block({ label: 'Stop listening for his name', icon: 'mic' }); wake.hidden = true;
  const eye = block({ label: 'Take a look through the camera', icon: 'camera' }); eye.hidden = true;   // there only when a camera is
  controls.append(speaker, wake, eye);
  eye.addEventListener('click', () => { store.command('look'); ui.touch(); });
  let muted = null; let lastTap = 0; let wakeKey = null;
  speaker.addEventListener('click', () => { store.command('mute', { muted: !muted }); ui.noteMute?.(); ui.touch(); });   // said in one line under him, as the listening switch is
  wake.addEventListener('click', () => { store.command('wake', { on: !store.state?.wake.on }); ui.touch(); });
  faceButton.addEventListener('click', () => {
    const now = Date.now(); if (now - lastTap < 350) return; lastTap = now;   // a double tap is one tap
    ui.touch();
    if (ui.asleep()) return;                                                   // the first tap only wakes him
    store.command('voice-toggle');
  });
  return function update(s) {
    if (!s) return;
    if (s.speech.muted !== muted) {
      muted = s.speech.muted; speaker.replaceChildren(glyph(muted ? 'muted' : 'speaker')); speaker.classList.toggle('dim', muted);
      speaker.setAttribute('aria-label', muted ? 'Let him speak' : 'Mute his voice');
    }
    // The microphone block is the mark that he is listening for his name, and the one tap that ends it.
    const k = `${s.wake.on}:${s.wake.available}:${s.wake.detector}:${s.wake.phrase}:${s.connection.status}`;
    if (k !== wakeKey) {
      wakeKey = k; wake.hidden = !s.wake.available;
      const detector = s.wake.detector;
      const hears = s.wake.available && s.wake.on && s.connection.status !== 'local' &&
        (detector === 'local' || ((detector === 'remote' || detector == null) && s.connection.status === 'online'));
      wake.classList.toggle('live', hears); wake.classList.toggle('dim', !hears);
      wake.setAttribute('aria-label', s.wake.on ? `Stop listening for “${s.wake.phrase}”` : `Listen for “${s.wake.phrase}”`);
    }
    if (eye.hidden === s.device.camera) eye.hidden = !s.device.camera;
    const listening = s.connection.status !== 'local' && s.voice.status === 'listening';
    faceButton.setAttribute('aria-label', listening ? 'Finish talking' : 'Talk to him');
  };
}
