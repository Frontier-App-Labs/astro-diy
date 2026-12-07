import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { WebSocket } from 'ws';

test('web preview and terminal replay keep private recordings out of their defaults', { timeout: 10000 }, async t => {
  const config = await mkdtemp(path.join(os.tmpdir(), 'astro-preview-privacy-'));
  t.after(() => rm(config, { recursive: true, force: true }));
  process.env.ASTRO_FACE_CONFIG_DIR = config;
  const marker = 'Synthetic recording for explicit replay only';
  const fixture = await readFile(new URL('../scenarios/scripted/welcome.jsonl', import.meta.url), 'utf8');
  await mkdir(path.join(config, 'recorded'));
  await writeFile(path.join(config, 'recorded', 'example.jsonl'), fixture.replaceAll('This is the offline Astro demo.', marker));
  const { startServer } = await import('../bridge/src/server.mjs');
  const app = await startServer({ port: 0, live: false, log() {} });
  t.after(() => app.stop());
  const base = 'http://127.0.0.1:' + app.port;
  assert.deepEqual((await (await fetch(base + '/api/scenarios')).json()).map(s => s.name), ['welcome', 'workbench']);
  const ws = new WebSocket(base.replace('http:', 'ws:') + '/ws?scenario=example', { origin: base });
  const [message] = await once(ws, 'message');
  assert.equal(JSON.parse(message).type, 'error');
  ws.terminate();
  const replay = fileURLToPath(new URL('../bridge/bin/replay.mjs', import.meta.url));
  const cli = (...args) => promisify(execFile)(process.execPath, [replay, ...args]);
  const plain = (await cli()).stdout;
  assert.match(plain, /== welcome/);
  assert.match(plain, /== workbench/);
  assert.match(plain, /activity completed\s+sample_check/);
  assert.ok(!plain.includes('example') && !plain.includes(marker));
  assert.ok((await cli('--recorded', 'example')).stdout.includes(marker));
  await assert.rejects(cli('--recorded'), /Name the private recording/);
});

test('stopping a synthetic run clears its activity on screen', { timeout: 10000 }, async t => {
  const { startServer } = await import('../bridge/src/server.mjs');
  const app = await startServer({ port: 0, live: false, log() {} });
  t.after(() => app.stop());
  const base = 'http://127.0.0.1:' + app.port;
  const ws = new WebSocket(base.replace('http:', 'ws:') + '/ws?scenario=workbench&voice=0', { origin: base });
  try {
    await new Promise((resolve, reject) => {
      let stopped = false;
      const timeout = setTimeout(() => reject(Error('Preview stayed busy after Stop')), 6500);
      ws.on('error', reject);
      ws.on('message', raw => {
        const s = JSON.parse(raw).state;
        if (!stopped && s?.activity.some(a => a.status === 'running')) {
          stopped = true;
          ws.send(JSON.stringify({ type: 'abort', id: 1 }));
        } else if (stopped && s && !s.run && s.lastOutcome?.kind === 'aborted') {
          clearTimeout(timeout);
          resolve();
        }
      });
    });
  } finally { ws.terminate(); }
});
