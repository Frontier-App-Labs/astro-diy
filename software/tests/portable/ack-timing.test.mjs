import assert from 'node:assert/strict';
import test from 'node:test';
import { initialState } from '../../bridge/src/reducer.mjs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

// Give the bridge a private preferences directory before its first import.
const dir = await mkdtemp(path.join(tmpdir(), 'astro-ack-'));
await writeFile(path.join(dir,'prefs.json'), JSON.stringify({acknowledge:true}));
const previous = process.env.ASTRO_FACE_CONFIG_DIR;
process.env.ASTRO_FACE_CONFIG_DIR = dir;
const { Live } = await import('../../bridge/src/live.mjs');
if (previous == null) delete process.env.ASTRO_FACE_CONFIG_DIR; else process.env.ASTRO_FACE_CONFIG_DIR = previous;
test.after(() => rm(dir,{recursive:true,force:true}));

function rig(t) {
  t.mock.timers.enable({apis:['setTimeout','Date'],now:10000});
  t.mock.method(performance,'now',()=>Date.now()-10000);
  const said=[], wire=[];
  const live=Object.create(Live.prototype);
  live.state=initialState();live.state.connection.status='online';live.state.sessionKey='fixture:test';
  live.home={ready:false};live.camera={take:()=>null};live.voice={hold(){}};
  live.sentVoiceIds=new Set();live.requests=new Map();live.log=()=>{};live.onState=()=>{};
  live.speaker={generation:0,muted:false,begin(){this.generation++;},stop(){this.generation++;},open(){},feed(){},
    acknowledge(variant='generic'){said.push([Date.now()-10000,variant]);},wakeChime(){}};
  live.request=async(method,params)=>{
    if(method==='chat.abort')return {};
    assert.equal(method,'chat.send');
    const gate=Promise.withResolvers();wire.push({...params,...gate});return gate.promise;
  };
  const send=(spoken=true)=>live.send('Please check the weather.',spoken?{voiceId:wire.length+1}:{});
  const accept=async(p,i=wire.length-1)=>{wire[i].resolve({runId:wire[i].idempotencyKey});assert.equal((await p).ok,true);};
  const chat=(state,text='')=>live.onEvent({event:'chat',payload:{runId:wire[0].idempotencyKey,state,message:{content:text}}});
  const tick=ms=>t.mock.timers.tick(ms);
  return {live,said,wire,send,accept,tick,chat};
}

test('a genuinely quiet spoken turn receives one acknowledgment after six seconds',async(t)=>{
  const r=rig(t);await r.accept(r.send());r.tick(5999);assert.deepEqual(r.said,[]);
  r.tick(1);assert.deepEqual(r.said,[[6000,'generic']]);r.tick(60000);assert.equal(r.said.length,1);
});
test('a fast answer does not get an acknowledgment, even if synthesis has not started',async(t)=>{
  const r=rig(t);await r.accept(r.send());r.tick(2600);r.chat('delta','A real answer');r.tick(9000);assert.deepEqual(r.said,[]);
});
test('queued and typed requests never get the spoken acknowledgment',async(t)=>{
  const r=rig(t);await r.accept(r.send(false));await r.accept(r.send(true));r.tick(9000);assert.deepEqual(r.said,[]);
});
test('a slow dispatch is acknowledged only after acceptance, without restarting the clock',async(t)=>{
  const r=rig(t);const p=r.send();r.tick(6900);assert.deepEqual(r.said,[]);await r.accept(p);
  r.tick(1);assert.equal(r.said.length,1);assert.ok(r.said[0][0]>=6900);
});
for(const [phase,want] of [['waking','model-start'],['model-wait','model-wait'],['thinking','generic']]){
  test(`selects the latest model status at the deadline (${phase})`,async(t)=>{
    const r=rig(t);await r.accept(r.send());
    r.tick(400);
    r.live.onEvent({event:'chat',payload:{runId:r.wire[0].idempotencyKey,state:'status',phase:'starting_model'}});
    assert.equal(r.live.state.run.phase,'waking');
    r.tick(5000);
    // Model-wait is the gateway reducer's phase after it reports that the model is waiting.
    r.live.state={...r.live.state,run:{...r.live.state.run,phase}};
    r.tick(600);assert.deepEqual(r.said,[[6000,want]]);
  });
}
for(const stop of ['abort','hush','muted','failed','final','disconnect','voice','already-spoken','working','question']){
  test(`suppresses the generic and model-specific acknowledgment after ${stop}`,async(t)=>{
    const r=rig(t);const p=r.send();
    if(stop==='failed'){r.wire[0].reject(new Error('fixture rejection'));assert.equal((await p).ok,false);}
    else {
      await r.accept(p);r.tick(700);
      r.live.onEvent({event:'chat',payload:{runId:r.wire[0].idempotencyKey,state:'status',phase:'starting_model'}});
      if(stop==='abort')await r.live.abort();
      if(stop==='hush')r.live.speaker.stop();
      if(stop==='muted'){r.live.local('speech',{status:'off',muted:true});r.live.local('speech',{status:'off',muted:false});}
      if(stop==='final')r.chat('final','Completed.');
      if(stop==='disconnect')r.live.local('connection',{status:'connecting'});
      if(stop==='voice'){r.live.local('voice',{status:'listening',id:2});r.live.local('voice',{status:'off'});}
      if(stop==='already-spoken'){r.live.local('speech',{status:'speaking',text:'The startup is in progress.'});r.live.local('speech',{status:'off'});}
      if(stop==='working')r.live.onEvent({event:'agent',payload:{runId:r.wire[0].idempotencyKey,stream:'item',data:{kind:'tool',phase:'start',name:'web_search',toolCallId:'abc'}}});
      if(stop==='question')r.live.onEvent({event:'question.requested',payload:{sessionKey:'fixture:test',id:'q',items:[{text:'Which?'}]}});
    }
    r.tick(9000);assert.deepEqual(r.said,[]);
  });
}
