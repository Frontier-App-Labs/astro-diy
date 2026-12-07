import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { initialState, reduce } from '../bridge/src/reducer.mjs';

const dir = await mkdtemp(path.join(tmpdir(), 'astro-scope-'));
process.env.ASTRO_FACE_CONFIG_DIR = dir;
const { Live } = await import('../bridge/src/live.mjs');
const own = 'sample-current', other = 'sample-other', turn = 'sample-turn';
const local = (s, name, data = {}) => reduce(s, { type: 'local', name, ...data, at: 1 });
const gateway = (s, event, payload) => reduce(s, { type: 'gateway', event, payload, at: 2 });
const ready = () => local(initialState(), 'hello', { sessionKey: own });
const active = () => local(local(ready(), 'send', { text: 'Sample', idempotencyKey: 'sample-id' }), 'send-ack', { runId: turn });
const text = 'OUTSIDE-SAMPLE';
function question(id, context, message) {
  return { id, status: 'pending', ...context, questions: [{ questionId: 'choice', question: message, options: [] }] };
}
const list = { questions: [
  question('visible', { sessionKey: own }, 'Own sample'), question('foreign', { sessionKey: other, runId: turn }, text),
  question('unscoped', {}, text), question('run-without-session', { runId: turn }, text),
], extra: text };
after(() => rm(dir, { recursive: true, force: true }));

test('approvals require consistent session metadata, or an already known run', () => {
  for (const kind of ['exec','plugin','openclaw']) {
    const event = kind + '.approval.requested';
    for (const state of [initialState(), ready(), active()]) {
      for (const context of [{}, { runId: 'some-other-turn' }, { request: { sessionKey: other }, runId: turn },
        { sessionKey: own, request: { metadata: { sessionKey: other } } },
        { sessionKey: own, approval: { source: { sessionKey: other } } },
        { sessionKey: other, request: { sessionKey: own } }]) {
        assert.equal(gateway(state, event, { id: 'a', ...context, request: { title: text, ...context.request } }).approvals.length, 0);
      }
    }
    const ours = gateway(active(), event, { id: 'own-id', request: { metadata: { sessionKey: own }, title: 'Own approval' } });
    assert.equal(ours.approvals[0].title, 'Own approval');
    for (const ctx of [{}, { runId: turn, request: { sessionKey: other } }]) {
      assert.equal(gateway(ours, kind + '.approval.resolved', { id: 'own-id', ...ctx }).approvals.length, 1);
    }
    assert.equal(gateway(ours, kind + '.approval.resolved', { id: 'own-id', sessionKey: own }).approvals.length, 0);
    assert.equal(gateway(ready(), event, { id: 'a', request: { runId: turn } }).approvals.length, 0);
    assert.equal(gateway(active(), event, { id: 'a', request: { runId: turn } }).approvals.length, 1);
  }
});

test('unattributed questions, chat, tools, and unsolicited messages never establish a conversation or run', () => {
  const records = [['chat', { state: 'delta', deltaText: text }], ['session.message', { message: { role: 'assistant', content: text } }],
    ['question.requested', question('q', {}, text)], ['agent', { stream: 'tool', data: { phase: 'start', name: text, toolCallId: 'synthetic' } }]];
  for (const state of [initialState(), ready(), active()]) for (const [event, p] of records) for (const ctx of [{}, { sessionKey: other, runId: turn }, { runId: 'different' }]) {
    const s = gateway(state, event, { ...p, ...ctx }); assert.ok(!JSON.stringify(s).includes(text)); assert.equal(s.run?.runId, state.run?.runId);
  }
  const q = question('q', { runId: turn }, 'Sessionless question on our active turn');
  assert.equal(gateway(ready(), 'question.requested', q).questions.length, 0);
  const ours = gateway(active(), 'question.requested', q);
  assert.equal(ours.questions[0].id, 'q');
  assert.equal(gateway(ours, 'question.resolved', { id:'q', sessionKey:other, runId:turn }).questions.length, 1);
  const changed = local(ours, 'hello', { sessionKey: other });
  assert.equal(changed.questions.length, 0); assert.equal(changed.run, null); assert.equal(changed.messages.length, 0);
  assert.equal(gateway(changed, 'question.requested', q).questions.length, 0);
});

test('live reconnect shows only the correct pending questions and refuses to answer unknown IDs', async () => {
  await writeFile(path.join(dir, 'session.json'), JSON.stringify({ key: own }), { mode: 0o600 });
  const live = Object.create(Live.prototype);
  Object.assign(live, { state: initialState(), onState() {}, log() {}, speaker: { stop() {} } });
  const rpc = [];
  live.request = async (method) => { rpc.push(method); if (method === 'question.list') return list; if (method === 'progressCard.get') return { card: { sessionKey: other, note: text } }; return {}; };
  await live.onHello({});
  assert.deepEqual(live.state.questions.map(q => q.id), ['visible']);
  assert.ok(!JSON.stringify(live.state).includes(text));
  assert.equal((await live.answer('foreign', {})).ok, false); assert.ok(!rpc.includes('question.resolve'));
  assert.equal((await live.answer('visible', {})).ok, true); assert.ok(rpc.includes('question.resolve'));
  const calls = [];
  live.speakRunId = turn; live.speaker = { feed: (...a) => calls.push(a), stop: () => calls.push('stop') }; live.state = active();
  for (const state of ['delta','final','aborted']) live.onEvent({ event:'chat', payload: { runId:turn, sessionKey:other, state, deltaText:text } });
  assert.deepEqual(calls, []); assert.equal(live.speakRunId, turn);
});

test('recorder writes only this conversation from mixed broadcast events, questions, and suggestions', { timeout: 15000 }, async t => {
  const server = new WebSocketServer({ host:'127.0.0.1', port:0 }); await once(server, 'listening');
  t.after(() => { for (const c of server.clients) c.terminate(); return new Promise(r => server.close(r)); });
  const recorder = await mkdtemp(path.join(tmpdir(), 'astro-record-test-')); t.after(() => rm(recorder, { recursive:true, force:true }));
  await writeFile(path.join(recorder,'gateway.env'), 'OPENCLAW_GATEWAY_URL=ws://127.0.0.1:' + server.address().port + '\nOPENCLAW_GATEWAY_TOKEN=' + randomUUID() + '\n', { mode:0o600 });
  let events = 0;
  server.on('connection', ws => {
    ws.send(JSON.stringify({ type:'event', event:'connect.challenge', payload:{ nonce:randomUUID(), ts:Date.now() } }));
    ws.on('message', raw => {
      const m = JSON.parse(String(raw)); let reply = {};
      if (m.method === 'connect') reply = { type:'hello-ok', protocol:m.params.maxProtocol, server:{ version:'test', connId:'sample' },
        features:{ methods:[], events:[] }, snapshot:{ presence:[], health:{}, stateVersion:{ presence:0,health:0 }, uptimeMs:1 },
        auth:{ role:'operator', scopes:m.params.scopes }, policy:{ maxPayload:1048576, maxBufferedBytes:1048576, tickIntervalMs:30000 } };
      if (m.method === 'sessions.create' || m.method === 'sessions.messages.subscribe') reply = { key:own, extra:text };
      if (m.method === 'chat.send') reply = { runId:turn };
      if (m.method === 'question.list') reply = list;
      if (m.method === 'progressCard.get') reply = { card:{ sessionKey:other, note:text } };
      if (m.method === 'taskSuggestions.list') reply = { suggestions:[{ sessionKey:own, title:'Our suggestion' }, { sessionKey:other, title:text }, { title:text }], extra:text };
      ws.send(JSON.stringify({ type:'res', id:m.id, ok:true, payload:reply }));
      if (m.method === 'chat.send') setTimeout(() => {
        for (const [event,payload] of [['exec.approval.requested',{id:'own-approval', request:{sessionKey:own,title:'Our approval'}}],
          ['question.requested',question('own-run',{runId:turn},'Our run-only event')],
          ['question.requested',question('foreign-event',{sessionKey:other,runId:turn},text)], ['question.requested',question('anonymous',{},text)],
          ['plugin.approval.requested',{id:'conflicting',sessionKey:own,request:{sessionKey:other,title:text}}]]) {
          ws.send(JSON.stringify({ type:'event', event, payload, seq:++events }));
        }
      }, 10);
    });
  });
  await promisify(execFile)(process.execPath, [fileURLToPath(new URL('../bridge/bin/record.mjs',import.meta.url)), '--name=sample','--message=Sample','--timeout=0.5'],
    { env:{ ...process.env, ASTRO_FACE_CONFIG_DIR:recorder }, timeout:10000 });
  const raw = await readFile(path.join(recorder,'recorded','sample.jsonl'), 'utf8');
  assert.doesNotMatch(raw, /OUTSIDE-SAMPLE/);
  const rows = raw.trim().split('\n').map(x=>JSON.parse(x));
  assert.deepEqual(rows.filter(x=>x.kind==='event').map(x=>x.payload.id), ['own-approval','own-run']);
  assert.deepEqual(rows.find(x=>x.kind==='res' && x.method==='question.list').result.questions.map(q=>q.id), ['visible']);
  assert.match(raw, /Our suggestion/);
});
