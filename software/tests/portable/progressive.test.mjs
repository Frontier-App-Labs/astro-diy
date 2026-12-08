import './fixture.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { progressiveWav } from '../../bridge/src/progressive.mjs';

function wavHeader(size) {
  const header = Buffer.alloc(44);
  header.write('RIFF'); header.writeUInt32LE(36 + size, 4);
  header.write('WAVEfmt ', 8); header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); header.writeUInt16LE(1, 22);
  header.writeUInt32LE(24000, 24); header.writeUInt32LE(48000, 28);
  header.writeUInt16LE(2, 32); header.writeUInt16LE(16, 34);
  header.write('data', 36); header.writeUInt32LE(size, 40);
  return header;
}

test('waits for transfer headroom and emits the exact samples once', async () => {
  const pcm = Buffer.alloc(96000);
  for (let i = 0; i < pcm.length; i++) pcm[i] = i % 251;
  const stream = progressiveWav(wavHeader(pcm.length), 0);
  stream.append(pcm.subarray(0, 16000));
  assert.equal(stream.ready(100), false);
  stream.append(pcm.subarray(16000, 48000));
  assert.equal(stream.ready(2000), false);
  assert.equal(stream.ready(1100), false);
  stream.append(pcm.subarray(48000, 68000));
  assert.equal(stream.ready(1200), true);
  const parts = [];
  const consume = (async () => { for await (const chunk of stream.chunks()) parts.push(chunk); })();
  stream.append(pcm.subarray(68000));
  stream.finish();
  await consume;
  assert.deepEqual(Buffer.concat(parts), pcm);
});

test('rejects a truncated stream and limits allocations for untrusted sizes', async () => {
  const header = wavHeader(96000), stream = progressiveWav(header, 0);
  stream.append(Buffer.from([12, 34]));
  assert.throws(() => stream.finish(), /incomplete WAV/);
  await assert.rejects(stream.chunks().next(), /incomplete WAV/);
  header.writeUInt32LE(0xffffffff, 40);
  assert.equal(progressiveWav(header, 0), null);
  assert.equal(progressiveWav(header.subarray(0, 12), 0), null);
});

test('a prefetch failure retries a queued sentence before it is heard', { timeout: 5000 }, async context => {
  const { Speaker } = await import('../../bridge/src/speech.mjs');
  const { setTimeout: wait } = await import('node:timers/promises');
  const wav = Buffer.concat([wavHeader(96000), Buffer.alloc(96000)]);
  let secondAttempts = 0;
  context.mock.method(globalThis, 'fetch', async (_url, options) => {
    const { input } = JSON.parse(options.body);
    if (input === 'First.' || ++secondAttempts > 1) return new Response(wav);
    async function* interrupted() {
      yield wav.subarray(0, 8000);
      await wait(70);
      yield wav.subarray(8000, 52000);
      throw new Error('interrupted during prefetch');
    }
    return { ok: true, body: interrupted() };
  });
  const played = [];
  const ended = Promise.withResolvers();
  const speaker = new Speaker({ emit: (_name, event) => { if (event.status === 'off') ended.resolve(); } });
  speaker.play = async (_audio, _generation, text) => {
    played.push(text);
    if (text === 'First.') await wait(700);
  };
  speaker.enqueue('First.');
  speaker.enqueue('Second.');
  await ended.promise;
  assert.deepEqual(played, ['First.', 'Second.']);
  assert.equal(secondAttempts, 2);
});

test('a mid-sentence stall holds the mouth and player together through resume, stop and failure', { timeout: 12000 }, async t => {
  const { Speaker } = await import('../../bridge/src/speech.mjs');
  const { mkdtemp, writeFile, readFile, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { createHash } = await import('node:crypto');
  const { setTimeout: wait } = await import('node:timers/promises');
  const folder = await mkdtemp(join(tmpdir(), 'astro-player-'));
  const receipt = join(folder, 'receipt');
  // Consume the same pw-play stdin in an actual, pausable child without using a speaker or storing audio.
  await writeFile(join(folder, 'pw-play'), '#!/bin/sh\nexec sha256sum > "$ASTRO_TEST_RECEIPT"\n', { mode: 0o700 });
  const originalPath = process.env.PATH, originalReceipt = process.env.ASTRO_TEST_RECEIPT;
  process.env.PATH = folder + ':' + originalPath;
  process.env.ASTRO_TEST_RECEIPT = receipt;
  t.after(async () => {
    process.env.PATH = originalPath;
    if (originalReceipt === undefined) delete process.env.ASTRO_TEST_RECEIPT; else process.env.ASTRO_TEST_RECEIPT = originalReceipt;
    await rm(folder, { recursive: true, force: true });
  });
  const pcm = Buffer.alloc(96000, 17);
  const hash = createHash('sha256').update(pcm).digest('hex');
  for (const action of ['automatic', 'user', 'stop', 'failure']) {
    const stalled = Promise.withResolvers(), events = [];
    const speaker = new Speaker({ emit: (_, event) => {
      events.push({ ...event, observedAt: Date.now() });
      if (event.status === 'paused') stalled.resolve();
    }});
    const song = progressiveWav(wavHeader(pcm.length), Date.now() - 80);
    song.append(pcm.subarray(0, 12000));
    song.append(pcm.subarray(12000, 24000));
    assert.ok(song.ready(Date.now()));
    const playing = speaker.play(song, speaker.generation, 'A delayed sentence.');
    try {
      await stalled.promise;
      assert.equal(speaker.bufferWholeReply, true);
      const first = events[0], paused = events.at(-1);
      assert.ok(paused.observedAt - first.startedAt <= 550, 'clock stops within the first half-second of PCM');
      await wait(450); // longer than the remaining 150 ms headroom
      if (action === 'failure') {
        song.finish(new Error('connection closed'));
        await playing; // a SIGSTOP-ed child must still exit when the transfer fails
        continue;
      }
      if (action === 'stop') {
        speaker.stop();
        song.append(pcm.subarray(24000)); song.finish();
        await playing;
        assert.equal(events.at(-1).status, 'off');
        assert.equal(events.filter(e => e.status === 'speaking').length, 1);
        continue;
      }
      if (action === 'user') assert.ok(speaker.pause()); // user starts talking while the network has it held
      song.append(pcm.subarray(24000)); song.finish();
      if (action === 'user') {
        assert.equal(events.at(-1).status, 'paused', 'completion cannot override the user hold');
        assert.ok(speaker.resume());
      }
      const resumed = events.at(-1);
      assert.equal(resumed.status, 'speaking');
      assert.ok(resumed.measuredMouth);
      assert.ok(Math.abs((resumed.observedAt - resumed.startedAt) - (paused.observedAt - first.startedAt)) < 30);
      await playing;
      assert.equal((await readFile(receipt, 'utf8')).split(' ')[0], hash);
    } finally { speaker.stop(); }
  }
});
