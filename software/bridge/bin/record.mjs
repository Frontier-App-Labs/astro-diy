#!/usr/bin/env node
// Record what the real gateway sends for one turn, as a scenario the app can replay.
//   node bin/record.mjs --name=plain-reply --message="Say hello in one short sentence."
//   options: --timeout=240 (seconds)  --abort-after=6  --answer-first-option  --goal
// Output: the private configuration directory under recorded/<name>.jsonl, one JSON object per line: { t, kind, ... } where t is
// milliseconds since the message was sent. Never publish recordings. Message text can contain personal information.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createGateway, describeConnectError } from '../src/gateway.mjs';
import { matchesConversation, recordingResult } from '../src/session-scope.mjs';
import { CONFIG_DIR } from '../src/store.mjs';

const arg = (n, d) => { const a = process.argv.find(x => x.startsWith(`--${n}=`)); return a ? a.slice(n.length + 3) : d; };
const flag = (n) => process.argv.includes(`--${n}`);
const name = arg('name'); const message = arg('message');
if (!name || !message) { console.error('usage: record.mjs --name=<scenario> --message="..."'); process.exit(2); }
const timeoutMs = Number(arg('timeout', 240)) * 1000;
const abortAfter = arg('abort-after') ? Number(arg('abort-after')) * 1000 : null;
if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(name)) throw new Error('Use a short scenario name made of lowercase letters, digits, hyphens or underscores.');
const outDir = path.join(CONFIG_DIR, 'recorded');
fs.mkdirSync(outDir, { recursive: true, mode: 0o700 });
const outFile = path.join(outDir, `${name}.jsonl`);
const sessionFile = path.join(CONFIG_DIR, 'dev-session.json');

const SECRET_KEY = /token|secret|password|apikey|api_key|authorization|cookie|privatekey/i;
function scrub(o, depth = 0) {
  if (depth > 12) return '[deep]';
  if (Array.isArray(o)) return o.map(x => scrub(x, depth + 1));
  if (o && typeof o === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(o)) out[k] = SECRET_KEY.test(k) && typeof v !== 'boolean' && typeof v !== 'number' ? '[removed]' : scrub(v, depth + 1);
    return out;
  }
  return o;
}
const lines = []; let t0 = null;
const rec = (kind, data) => { lines.push(JSON.stringify({ t: t0 === null ? null : Date.now() - t0, kind, ...scrub(data) })); };
const counts = {};
let runId = null; let finished = null; let sessionKey = null; let hello = null;
const done = new Promise(res => { finished = res; });

const gw = createGateway({
  onHelloOk: (h) => { hello = h; },
  onConnectError: (e) => { console.log('connect error:', JSON.stringify(describeConnectError(e))); finished('connect-error'); },
  onEvent: (evt) => {
    const p = evt.payload ?? {};
    if (!['agent','chat','session.message','session.tool','question.requested','question.resolved',
      'exec.approval.requested','exec.approval.resolved','plugin.approval.requested','plugin.approval.resolved',
      'openclaw.approval.requested','openclaw.approval.resolved','progressCard.changed'].includes(evt.event)) return;
    if (!matchesConversation(p, sessionKey, runId, evt.event)) return;
    const label = evt.event + (p.stream ? `:${p.stream}` : '') + (p.state ? `:${p.state}` : '') + (p.data?.phase ? `:${p.data.phase}` : '');
    counts[label] = (counts[label] ?? 0) + 1;
    rec('event', { event: evt.event, seq: evt.seq, payload: p });
    if (evt.event === 'chat' && runId && p.runId === runId && ['final', 'aborted', 'error'].includes(p.state)) setTimeout(() => finished(`chat:${p.state}`), 4000);
    if (evt.event === 'question.requested' && flag('answer-first-option')) answer(p).catch(e => rec('note', { note: 'answer failed', message: String(e?.message ?? e) }));
  },
});
async function req(method, params, opts) {
  rec('req', { method, params });
  try { const r = await gw.client.request(method, params, opts); rec('res', { method, ok: true, result: recordingResult(method, r, sessionKey) }); return r; }
  catch (e) { rec('res', { method, ok: false, error: { message: 'Gateway request failed.' } }); throw e; }
}
async function answer(q) {
  const answers = {};
  for (const item of q.questions ?? []) answers[item.questionId] = [item.options?.[0]?.value ?? item.options?.[0]?.label ?? 'yes'];
  await new Promise(r => setTimeout(r, 3500)); // a person takes a moment
  await req('question.resolve', { id: q.id, answers: { answers } });
}
gw.client.start();
const started = Date.now();
while (!hello) { if (Date.now() - started > 25000) { console.log('no hello in 25 s'); process.exit(3); } await new Promise(r => setTimeout(r, 100)); }
const defaults = hello.snapshot?.sessionDefaults ?? {};
rec('note', { note: 'hello', server: hello.server?.version, protocol: hello.protocol, scopes: hello.auth?.scopes,  featureCount: hello.features?.methods?.length });

// One conversation of our own for building and testing, so the owner's main one stays clean.
try { sessionKey = JSON.parse(fs.readFileSync(sessionFile, 'utf8')).key; } catch {}
if (!sessionKey) {
  const created = await req('sessions.create', { agentId: defaults.defaultAgentId, label: 'Astro desk (dev)' });
  sessionKey = created.key;
  fs.writeFileSync(sessionFile, JSON.stringify({ key: sessionKey, createdAt: new Date().toISOString() }), { mode: 0o600 });
}
await req('sessions.messages.subscribe', { key: sessionKey, includeApprovals: true });
t0 = Date.now();
const params = { sessionKey, message, idempotencyKey: crypto.randomUUID(), deliver: false };
if (flag('goal')) params.intent = { kind: 'session-goal-start', version: 1, issuedAtMs: Date.now() };
const ack = await req('chat.send', params);
runId = ack.runId;
if (abortAfter) setTimeout(() => req('chat.abort', { sessionKey, runId }).catch(() => {}), abortAfter);
const timer = setTimeout(() => finished('timeout'), timeoutMs);
const why = await done; clearTimeout(timer);
for (const [m, p] of [['progressCard.get', { sessionKey }], ['question.list', {}], ['taskSuggestions.list', { sessionKey }]]) { try { await req(m, p); } catch {} }
rec('note', { note: 'end', why, counts });
fs.writeFileSync(outFile, lines.join('\n') + '\n', { mode: 0o600, flag: 'wx' });
await gw.client.stopAndWait({ timeoutMs: 2000 }).catch(() => {});
console.log(`${name}: ${why} after ${((Date.now() - t0) / 1000).toFixed(1)} s, ${lines.length} lines -> ${path.relative(process.cwd(), outFile)}`);
console.log('event counts:', JSON.stringify(counts));
process.exit(0);
