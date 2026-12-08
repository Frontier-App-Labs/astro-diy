import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import test from 'node:test';
import { LocalHearing } from '../../bridge/src/hear.mjs';
import { Voice } from '../../bridge/src/voice.mjs';
import { initialState, reduce } from '../../bridge/src/reducer.mjs';
import { sceneFor } from '../../web/core/view.js';

function harness() {
  let state=initialState();
  const local=(name,fields,at=0)=>{state=reduce(state,{type:'local',name,...fields,at});};
  const event=(event,payload,at)=>{state=reduce(state,{type:'gateway',event,payload:{sessionKey:'example-desk',...payload},at});};
  const view=(at,reading=false)=>sceneFor(state,{reading},at);
  local('hello',{sessionKey:'example-desk'});local('connection',{status:'online'});local('send',{idempotencyKey:'example',text:'A question.'});
  local('send-ack',{idempotencyKey:'example',runId:'alpha'},10);
  return {local,event,view,get state(){return state;}};
}

test('a long silent request does not create a model load event or an ETA', () => {
  const h=harness();
  assert.doesNotMatch(h.view(200000,true).strip.text,/loading|starting.*model/i);
  h.event('chat',{state:'status',runId:'alpha',phase:'preparing_context'},100);
  assert.equal(h.state.run.phase,'preparing');
  h.event('agent',{stream:'run_status',runId:'alpha',data:{phase:'starting_model'}},200);
  assert.equal(h.view(50000).below.text,'Starting the reply model');
  assert.equal(h.view(50000).below.note,null);
  h.event('agent',{stream:'lifecycle',runId:'alpha',data:{phase:'model',model:'example-model'}},900);
  assert.equal(h.state.run.phase,'model-wait');
  assert.equal(h.state.run.modelWaitMs,700);
  assert.match(h.view(901,true).strip.text,/respond/);
  h.event('chat',{state:'status',runId:'alpha',phase:'starting_model'},902);
  assert.equal(h.state.run.phase,'model-wait');
  h.event('agent',{stream:'thinking',runId:'alpha',data:{delta:'Example.'}},904);
  assert.equal(h.state.run.phase,'thinking');
  h.event('chat',{state:'final',runId:'alpha',message:{content:'Done.'}},910);
  assert.equal(h.state.run,null);
});

test('status frames distinguish a slot wait, unspecified wait and response wait', () => {
  const h=harness();
  for(const [source,reason,caption] of [
    ['chat','slot','Waiting for the model to be available'],
    ['agent',undefined,'Waiting for the model'],
    ['chat','response','Waiting for the model to respond'],
  ]){
    const status={phase:'waiting_for_model',waitReason:reason};
    h.event(source,source==='chat'?{state:'status',runId:'alpha',...status}:{stream:'run_status',runId:'alpha',data:status},25);
    assert.equal(h.view(100).below.text,caption);
  }
  h.event('chat',{sessionKey:'other-example',runId:'alpha',state:'status',phase:'starting_model'},110);
  assert.equal(h.state.run.phase,'model-wait');
  h.event('agent',{runId:'another-run',stream:'run_status',data:{phase:'starting_model'}},111);
  assert.equal(h.state.run.phase,'model-wait');
  h.local('voice',{status:'listening'},120);assert.equal(h.view(121,true).strip.text,'Listening');
  h.local('voice',{status:'transcribing'},125);assert.equal(h.view(126).below.text,'Working out what you said');
  const offline={status:'offline',detail:'reconnecting'};h.local('connection',offline,130);
  assert.equal(h.state.run,null);
});

test('optional wake-model worker distinguishes loading, ready and retry with no audio or network', t => {
  t.mock.getter(LocalHearing,'installed',()=>true);
  const children=[];let s=initialState(),voice;
  const update=(name,details)=>{s=reduce(s,{type:'local',name,...details,at:1});};
  update('connection',{status:'online'});
  const hearing=new LocalHearing({onReadyChange:()=>voice?.reportDetector(),spawnWorker:(_cmd,_args,opts)=>{
    assert.equal(opts.env.ASTRO_HEAR_REPORT_LOADING,'1');
    const child=new EventEmitter();for(const key of ['stdin','stdout','stderr'])child[key]=new PassThrough();
    child.kill=()=>{child.emit('close',0);return true;};children.push(child);return child;
  }});
  voice=new Voice({local:hearing,emit:update,source:()=>({stop(){}})});
  voice.wake.on=true;voice.report();hearing.start();t.after(()=>hearing.stop());
  assert.equal(s.wake.loadingModel,undefined);
  children[0].stdout.write('{"loadingModel":true}\n');
  assert.equal(s.wake.loadingModel,true);assert.equal(s.wake.detector,'unavailable');
  assert.equal(sceneFor(s,{},20).below.text,'Loading the local wake-word model');
  children[0].stdout.write('{"ready":true}\n');
  assert.equal(s.wake.loadingModel,undefined);
  hearing.setPhrase('Hello Example');children[1].stdout.write('{"loadingModel":true}\n');
  children[1].emit('close',1);
  assert.equal(hearing.status().state,'retrying');assert.equal(s.wake.loadingModel,undefined);
});
