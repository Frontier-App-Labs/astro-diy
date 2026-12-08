import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { initialState, reduce } from '../../bridge/src/reducer.mjs';

const config = await mkdtemp(path.join(tmpdir(), 'astro-preview-turns-'));
const prev = process.env.ASTRO_FACE_CONFIG_DIR; process.env.ASTRO_FACE_CONFIG_DIR = config;
const { ScenarioRun } = await import('../../bridge/src/server.mjs');
const { loadScenario } = await import('../../bridge/src/scenario.mjs');
if (prev == null) delete process.env.ASTRO_FACE_CONFIG_DIR; else process.env.ASTRO_FACE_CONFIG_DIR = prev;
test.after(() => rm(config, {recursive: true, force: true}));

const sessionKey = 'sample-desk';
const local = (s, name, fields) => reduce(s, {type: 'local', name, at: 100, ...fields});
const chat = (s, state, runId, text, scope = sessionKey) => reduce(s, {
  type: 'gateway', event: 'chat', at: 101, payload: {state, runId, sessionKey: scope, message: {content: text}},
});
const send = (s, id) => local(s, 'send', {text: id, idempotencyKey: id});
const ack = (s, key, runId) => local(s, 'send-ack', {idempotencyKey: key, runId});
for (const end of ['final', 'aborted', 'error']) {
  test(`late acknowledgments and a queued failure preserve the active reply when it ends as ${end}`, () => {
    let s = local(initialState(), 'hello', {sessionKey});
    s = send(send(s, 'one'), 'two');
    s = ack(s, 'two', 'run-two'); assert.equal(s.run.userId, 'u:one'); assert.equal(s.run.runId, null);
    s = ack(s, 'one', 'run-one'); s = chat(s, 'delta', 'run-one', 'Same.');
    s = send(s, 'failed'); s = local(s, 'send-failed', {idempotencyKey:'failed', detail:'sample error'});
    assert.equal(s.run.runId,'run-one'); assert.equal(s.reply.text,'Same.');
    s = chat(s, end, 'run-one', 'Same.');
    assert.deepEqual(s.messages.map(m=>m.text), ['one','Same.','two','failed']);
    assert.equal(s.messages[1].state, end === 'final' ? 'ok' : end);
    const foreign = chat(s, 'delta', 'run-two', 'Outside sample', 'another-desk');
    assert.equal(foreign.run, null); assert.equal(foreign.messages[2].state, 'queued');
    const unknown = chat(s, 'delta', 'run-two', 'Missing scope', null);
    assert.equal(unknown.run, null); assert.equal(unknown.reply.text,'');
    s = chat(s,'delta','run-two','Same.'); assert.equal(s.run.userId,'u:two');
    s = chat(s,'final','run-one','Late final.'); assert.equal(s.run.runId,'run-two'); // finished run cannot displace the active turn
    s = chat(s,'final','run-two','Same.');
    assert.deepEqual(s.messages.map(m=>m.text), ['one','Same.','two','Same.','failed']);
  });
}
test('two offline preview submissions keep identical answers with their own request', t => {
  t.mock.timers.enable({apis:['setTimeout','Date'],now:1000});
  const r = new ScenarioRun('welcome', {autoplay:false,voice:false,onState(){}});
  try {
    assert.equal(r.play('One'),true); assert.equal(r.play('Two'),true);
    assert.ok(r.state.run?.userId); assert.equal(r.state.messages[1].state,'queued');
    t.mock.timers.tick(4000); t.mock.timers.tick(4000);
    const m=r.state.messages;
    assert.deepEqual(m.map(x=>x.role),['user','assistant','user','assistant']);
    assert.equal(m[0].text,'One'); assert.equal(m[2].text,'Two'); assert.equal(m[1].text,m[3].text);
    assert.equal(m[0].runId,m[1].runId); assert.equal(m[2].runId,m[3].runId); assert.notEqual(m[0].runId,m[2].runId);
    assert.equal(r.state.run,null);
  } finally { r.end(); }
});
test('Stop before the first preview acknowledgment moves on to the queued request', t => {
  t.mock.timers.enable({apis:['setTimeout','Date'],now:1000});
  const r=new ScenarioRun('workbench',{autoplay:false,voice:false,onState(){}});
  try {
    r.play('One'); r.play('Two'); r.abort(); assert.equal(r.state.lastOutcome?.kind,'aborted');
    t.mock.timers.tick(4000);
    assert.deepEqual(r.state.messages.map(x=>x.role),['user','user','assistant']);
    assert.equal(r.state.messages[1].runId,r.state.messages[2].runId); assert.equal(r.state.run,null);
  } finally { r.end(); }
});
test('the loader associates identifiable responses without exposing private recordings to the preview', async () => {
  const rows = [
    {t:0,kind:'req',method:'chat.send',params:{sessionKey,message:'one',idempotencyKey:'one'}},
    {t:200,kind:'req',method:'chat.send',params:{sessionKey,message:'two',idempotencyKey:'two'}},
    {t:300,kind:'res',method:'chat.send',ok:true,result:{runId:'two'}},
    {t:400,kind:'res',method:'chat.send',ok:false,error:{message:'synthetic rejection'}},
  ];
  await mkdir(path.join(config,'recorded'),{recursive:true});
  await writeFile(path.join(config,'recorded','queue-fixture.jsonl'),rows.map(r=>JSON.stringify(r)).join('\n'));
  assert.throws(()=>loadScenario('queue-fixture'),/no scenario/);
  const {steps}=loadScenario('queue-fixture',{recorded:true});
  assert.deepEqual(steps.filter(x=>x.input.name==='send').map(x=>x.t),[0,200]);
  assert.deepEqual(steps.filter(x=>['send-ack','send-failed'].includes(x.input.name)).map(x=>x.input.idempotencyKey),['two','one']);
});
