import './fixture.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate as step } from 'node:timers/promises';
import { Speaker } from '../../bridge/src/speech.mjs';
import { Live } from '../../bridge/src/live.mjs';
import { initialState } from '../../bridge/src/reducer.mjs';

function heldSpeaker() {
  const held = Promise.withResolvers(), said = [];
  const speaker = new Speaker({ silent: true, emit() {} });
  // Exercise the regular queue and prefetch. No network calls or physical speaker.
  speaker.play = async (_audio, _gen, text) => {
    said.push(text);
    if (said.length === 1) await held.promise;
  };
  return { speaker, held, said };
}

const notice = "There's more in the chat.";

test('a stalled player bounds a 100,000-sentence reply and Live keeps its complete text', async () => {
  const { speaker, held, said } = heldSpeaker();
  const live = Object.create(Live.prototype);
  Object.assign(live, { speaker, state: { ...initialState(), sessionKey: "bounded-audio-test" }, log() {}, onState() {}, requests: new Map() });
  const local = (name, fields) => live.apply({ type: 'local', name, ...fields });
  const chat = (state, text) => live.onEvent({ event: 'chat', payload: { sessionKey: 'bounded-audio-test', runId: 'huge', state, message: { content: text } } });
  local('send', { idempotencyKey: 'u1', text: 'Read it aloud' });
  local('send-ack', { idempotencyKey: 'u1', runId: 'huge' });
  const sentences = Array.from({ length: 100000 }, (_, i) => 'Sentence ' + i + '.');
  const delta = sentences.join(' ');
  chat('delta', delta);
  await step();
  assert.equal(speaker.queue.length, 65);
  assert.equal(speaker.queue.filter(x => x.audio).length, 1);
  assert.equal(speaker.queue.filter(x => x.overflow).length, 1);
  held.resolve();
  await step();
  const full = delta + ' Here is the last line.';
  chat('final', full);
  await step();
  assert.equal(live.state.messages.at(-1).text, full);
  assert.deepEqual(said, [...sentences.slice(0, 65), notice]);

  speaker.open();
  speaker.feed('Next reply.', { final: true });
  await step();
  assert.equal(said.at(-1), 'Next reply.');
});

test('large standalone replies, one long token and repeated timer sounds have a fixed ceiling', async () => {
  const { speaker, held, said } = heldSpeaker();
  // A large terminated sentence, which used to go to TTS in one request.
  speaker.sayAll('x'.repeat(210000) + '. An ending.');
  await step();
  assert.equal(speaker.queue.length, 65);
  assert.equal(speaker.queue.slice(0, 64).every(item => item.text.length === 420), true);
  for (let i = 0; i < 1000; i++) {
    speaker.sayAll('An additional reply.');
    assert.equal(speaker.say('Preview.'), false);
  }
  // No device access. The first spoken sentence remains held by the fixture.
  speaker.silent = false;
  for (let i = 0; i < 1000; i++) speaker.chime();
  assert.equal(speaker.queue.length, 66);
  assert.equal(speaker.queue.filter(x => x.timerChime).length, 1);
  assert.equal(speaker.queue.filter(x => x.overflow).length, 1);
  speaker.stop();
  held.resolve();
  await step();
  assert.equal(speaker.queue.length, 0);
  assert.equal(speaker.playing, null);
  assert.equal(said.length, 1);
});

test('ordinary streaming, abbreviations, a voice preview and another reply preserve their original order', async () => {
  const { speaker, held, said } = heldSpeaker();
  speaker.begin();
  speaker.feed('I found your requested book, and');
  speaker.feed('I found your requested book, and Dr. Lee has it. It is ready', { final: true });
  assert.equal(speaker.say('Preview.'), true);
  speaker.open();
  speaker.feed('New reply.', { final: true });
  speaker.sayAll('Last reply. Goodbye.');
  held.resolve();
  await step();
  assert.deepEqual(said, ['I found your requested book,', 'and Dr. Lee has it.', 'It is ready', 'Preview.', 'New reply.', 'Last reply.', 'Goodbye.']);
});

test('Stop aborts stalled prefetches and new speech can start without replaying old text', async () => {
  const speaker = new Speaker({ silent: true, emit() {} });
  Object.defineProperty(speaker, 'available', { value: true });
  speaker.silent = false;
  const waiting = [];
  speaker.fetchAudio = (_text, _voice, _ready, signal) => new Promise((resolve, reject) => {
    waiting.push(signal);
    signal.addEventListener('abort', () => reject(signal.reason), { once: true });
  });
  const said = [];
  speaker.play = async (_audio, _gen, text) => { said.push(text); };
  speaker.sayAll('Some words. '.repeat(1000));
  assert.equal(waiting.length, 2);
  speaker.stop();
  assert.ok(waiting.every(x => x.aborted));
  speaker.silent = true;
  speaker.feed('Some words. Late final words after Stop.', { final: true });
  assert.equal(speaker.playing, null);
  speaker.begin();
  speaker.feed('A fresh start.', { final: true });
  await step();
  assert.deepEqual(said, ['A fresh start.']);
  assert.equal(speaker.downloads.size, 0);
});

test('a long reply speaks in full when the player keeps up', async () => {
  const { speaker, held, said } = heldSpeaker();
  held.resolve();
  speaker.begin();
  let text = '';
  const wanted = [];
  for (let i = 0; i < 250; i++) {
    const line = 'Sentence ' + i + '.';
    text += line + ' ';
    wanted.push(line);
    speaker.feed(text);
    await step();
  }
  speaker.feed(text, { final: true });
  await step();
  assert.deepEqual(said, wanted);
});
