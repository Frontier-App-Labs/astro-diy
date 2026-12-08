import './fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as settle } from 'node:timers/promises';
import { Voice } from '../../bridge/src/voice.mjs';
import { writePrefs } from '../../bridge/src/store.mjs';

function candidate(voice) {
  return voice.wake.burst = {
    chunks: [Buffer.alloc(1600)], state: 'open', ms: 300, speechMs: 200, silenceMs: 100,
    sum: 0.1, count: 2, ended: true, after: [], resumed: false,
  };
}

test('local mode never sends candidate room audio to the speech service while the worker is missing or recovering', async () => {
  let uploads = 0;
  const v = new Voice({ local: {ready: false}, emit() {}, source() { throw Error('unexpected microphone'); },
    transcribe() { uploads++; return Promise.resolve(''); } });
  v.check(candidate(v), true);
  await settle();
  assert.equal(uploads, 0);
  assert.equal(v.wake.burst, null);
  assert.deepEqual(v.hearing().checks, []);
});

test('optional diagnostics keep rejected text and unrecognized classifier values out of both log and health', async () => {
  writePrefs({debug:true});
  const logs = [];
  const secret = 'synthetic private test content';
  const v = new Voice({local: {ready:true, async ask() { return {text: secret, reason: 'other-words', confuser:secret}; }},
    emit() {}, log(line) { logs.push(line); }, source() { throw Error('unexpected microphone'); }});
  v.check(candidate(v), true);
  await settle();
  const health = v.hearing();
  assert.equal(health.checks[0].reason, 'other-words');
  assert.equal('confuser' in health.checks[0], false);
  assert.match(logs.join('\n'), /finished in/);
  assert.equal(JSON.stringify([health, logs]).includes(secret), false);
});
