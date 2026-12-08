import './fixture.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { Voice } from '../../bridge/src/voice.mjs';

test('the wake name cannot prime an end-of-command event after a long pause', () => {
  const voice = new Voice({ emit() {}, local: {ready: true}, source: () => ({ stop() {} }) });
  voice.start({ chunks: [Buffer.alloc(1600)], rest: '', checkedSpeechMs: 400, onPi: true });
  const rec = voice.rec;
  rec.vadTail = 2;
  voice.onVad(0.95);
  voice.onVad(0.95);
  for (let i = 0; i < 325; i++) voice.onVad(0.01);
  assert.equal(rec.vadHeard, false);
  assert.equal(rec.heardSpeech, false);
  for (let i = 0; i < 5; i++) voice.recFrame(rec, Buffer.alloc(1600), 0.2, true);
  assert.equal(rec.stage, 'listening');
  for (let i = 0; i < 8; i++) voice.onVad(0.92);
  assert.equal(rec.vadHeard, true);
  assert.equal(rec.vadQuietMs, 0);
  voice.cancel();
});
