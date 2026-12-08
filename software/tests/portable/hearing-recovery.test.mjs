import './fixture.mjs';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { setImmediate as nextTurn } from 'node:timers/promises';
import test from 'node:test';
import { LocalHearing } from '../../bridge/src/hear.mjs';
import { Voice } from '../../bridge/src/voice.mjs';

function stubWorkers(t) {
  t.mock.getter(LocalHearing, 'installed', () => true);
  const children = [];
  const local = new LocalHearing({ spawnWorker: () => {
    const child = new EventEmitter();
    for (const name of ['stdin', 'stdout', 'stderr']) child[name] = new PassThrough();
    child.kill = () => { child.emit('close', 1); return true; };
    children.push(child);
    return child;
  } });
  t.after(() => local.stop());
  return { local, children };
}

test('a crashing recognizer keeps retrying at bounded intervals and stop cancels deferred work', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { local, children } = stubWorkers(t);
  local.start();
  for (const delay of [5000, 10000, 20000, 40000, 60000, 60000]) {
    const count = children.length;
    children.at(-1).emit('close', 1);
    assert.equal(local.status().state, 'retrying');
    t.mock.timers.tick(delay - 1);
    assert.equal(children.length, count);
    t.mock.timers.tick(1);
    assert.equal(children.length, count + 1);
    assert.equal(local.status().state, 'starting');
  }
  children.at(-1).stdout.write('{"ready":true}\n');
  assert.equal(local.status().state, 'ready');
  assert.equal(local.status().restarts, 6);
  children.at(-1).emit('close', 1);
  local.stop();
  t.mock.timers.tick(120000);
  assert.equal(children.length, 7);
  assert.equal(local.status().state, 'stopped');
});

function stubCapture(t) {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'] });
  t.mock.method(performance, 'now', () => Date.now());
  const streams = [], events = [];
  const voice = new Voice({
    emit: (kind, event) => events.push([kind, event.status]),
    source: (data, gone) => {
      const stream = { data, gone, closed: false, stop() { this.closed = true; } };
      streams.push(stream);
      return stream;
    },
    local: { status: () => ({ state: 'ready', restarts: 0, retryInMs: null }) },
  });
  Object.defineProperty(voice, 'wakeAvailable', { get: () => true });
  t.after(() => { voice.cancel(); voice.setPresent(false); });
  voice.wake.on = true;
  voice.setPresent(true);
  return { streams, voice, events };
}

test('quiet flowing PCM stays open, a stalled capture recovers, and late events are ignored', async t => {
  const { streams, voice } = stubCapture(t);
  const silence = Buffer.alloc(1600);
  const first = streams[0];
  assert.equal(voice.hearing().capture.state, 'waiting-for-data');
  for (let i = 0; i < 4; i++) {
    t.mock.timers.tick(4000);
    first.data(silence);
    await nextTurn();
  }
  assert.equal(voice.hearing().capture.state, 'receiving');
  assert.equal(voice.hearing().capture.stalls, 0);
  assert.equal(streams.length, 1);
  t.mock.timers.tick(6000);
  await nextTurn();
  assert(first.closed);
  assert.deepEqual(voice.hearing().capture, { state: 'retrying', lastDataAgoMs: null, stalls: 1 });
  assert.equal(voice.hearing().localWorker.state, 'ready');
  t.mock.timers.tick(1000);
  assert.equal(streams.length, 2);
  first.data(silence);
  first.gone(new Error('stale child close'));
  assert.equal(voice.hearing().capture.state, 'waiting-for-data');
  streams[1].data(silence);
  assert.equal(voice.hearing().capture.state, 'receiving');
});

test('a close cancels a pending reopen, and a closed stream cannot revive the listener', async t => {
  const { streams, voice } = stubCapture(t);
  t.mock.timers.tick(6000);
  await nextTurn();
  assert.equal(voice.hearing().capture.state, 'retrying');
  voice.setPresent(false);
  t.mock.timers.tick(30000);
  await nextTurn();
  assert.equal(voice.hearing().capture.state, 'closed');
  assert.equal(streams.length, 1);
});

test('a manual-only recording reports a stalled input and never sends a partial command', async t => {
  const { streams, voice, events } = stubCapture(t);
  voice.setPresent(false);
  voice.start();
  t.mock.timers.tick(6000);
  await nextTurn();
  assert.deepEqual(events.filter(([kind]) => kind === 'voice').map(([, status]) => status), ['listening', 'error']);
  assert.equal(voice.rec, null);
  assert(streams.at(-1).closed);
  t.mock.timers.tick(30000);
  assert.equal(streams.length, 2);
  assert.equal(voice.hearing().capture.state, 'closed');
});

test('reopening the capture releases its old exit listener', () => {
  const before = process.listenerCount('exit');
  const v = new Voice({ local: {ready: true}, emit() {}, source: () => ({stop() {}}) });
  v.wake.on = true;
  for (let i=0;i<25;i++) {
    v.setPresent(true);
    assert.equal(process.listenerCount('exit'), before + 1);
    v.setPresent(false);
    assert.equal(process.listenerCount('exit'), before);
  }
});
