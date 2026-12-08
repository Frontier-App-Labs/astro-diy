import './fixture.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate as tick } from 'node:timers/promises';
import { Voice } from '../../bridge/src/voice.mjs';
import { Speaker } from '../../bridge/src/speech.mjs';
import { Live } from '../../bridge/src/live.mjs';
import { initialState } from '../../bridge/src/reducer.mjs';

function frame(level, mark=0) {
  const f=Buffer.alloc(1600); const a=Math.round(level*32768);
  for(let i=2;i<f.length;i+=2) f.writeInt16LE(i%4?a:-a,i); f.writeInt16LE(mark,0);return f;
}
function rig(t,{local=true,clean=true,decode=null}={}) {
  const live=Object.create(Live.prototype), checks=[], signals=[], chimes=[], uploads=[], events=[];
  live.state={...initialState(),sessionKey:"test-session"};live.onState=()=>{};live.log=()=>{};live.requests=new Map();
  const emit=(n,data)=>{events.push([n,data]);live.local(n,data)};
  const worker=local?{ready:true,ask:async(kind,pcm)=>{
    assert.equal(kind,'q');checks.push(pcm);if(decode) return decode(pcm);
    let target=0;for(let i=0;i<pcm.length;i+=1600){const m=pcm.readInt16LE(i);if(m===2)return {text:'kitty'};if(m===1)target++;}
    return {text:target>=3?'astro':'kitty',prefixEndMs:250};
  }}:null;
  const voice=live.voice=new Voice({emit,local:worker,source:()=>({stop(){}}),transcribe:async(...args)=>{uploads.push(args);return 'wrong';}});
  t.after(()=>{voice.cancel();voice.setPresent(false);live.speaker.stop();});
  voice.wake.on=true;voice.wake.phrase='Hey Astro';voice.mic={stop(){}};voice.clean=clean;
  const sp=live.speaker=new Speaker({emit,silent:true});sp.open();
  // Actual pause/resume/stop/queue semantics, with signals routed to a virtual player.
  sp.wakeChime=()=>{chimes.push(true);};
  voice.overlapPlayer=()=>sp.playing;
  voice.onOverlap=()=>sp.pause();voice.onOverlapEnd=()=>sp.resume();
  const q=frame(.001),talk=frame(.022,1),other=frame(.040,2);
  function play(text='First sentence.'){
    const p={child:{kill(sig){signals.push(sig);return true;}},timer:null,holds:new Set(),wordless:false,begun:Date.now()-1300,pausedAt:0,heldMs:0,said:{text,durationMs:5000}};
    sp.playing=p;live.local('speech',{status:'speaking',...p.said});voice.ownSince-=1500;return p;
  }
  async function feed(...frames){for(const f of frames){voice.onFrame(f);await tick();}}
  const chat=(state,runId,text)=>live.onEvent({event:'chat',payload:{sessionKey:'test-session',runId,state,message:{content:text}}});
  return {live,voice,sp,signals,events,chimes,uploads,checks,worker,play,feed,q,talk,other,chat};
}

test('150 ms echo-clean name pauses within two frames, stops the reply once, and permits the next turn',async(t)=>{
  const r=rig(t);const {live,voice,sp,talk,q}=r;
  live.local('send',{idempotencyKey:'A',text:'old request'});live.local('send-ack',{idempotencyKey:'A',runId:'A'});live.speakRunId='A';
  r.play();sp.queue.push({text:'old next sentence'});
  await r.feed(talk,talk);assert.ok(sp.playing?.pausedAt);assert.equal(r.checks.length,0);
  await r.feed(talk,...Array(7).fill(q));
  assert.equal(voice.rec?.stage,'listening');assert.deepEqual(r.signals,['SIGSTOP','SIGCONT','SIGTERM']);
  assert.equal(sp.queue.length,0);assert.equal(r.checks.length,1);assert.equal(r.chimes.length,0);assert.equal(r.uploads.length,0);
  const gen=sp.generation;
  await r.feed(q,q);assert.equal(sp.generation,gen);
  r.chat('delta','A','The old answer is changing. ');r.chat('delta','A','This revised answer must stay quiet. ');
  r.chat('final','A','The rewritten answer is still visible.');
  assert.equal(sp.playing,null);assert.equal(sp.queue.length,0);assert.equal(sp.generation,gen);
  assert.ok(live.state.messages.some(m=>m.text==='The rewritten answer is still visible.'));
  voice.cancel();r.chat('delta','B','Next reply can speak. ');await tick();assert.ok(sp.playing||sp.queue.length);
});
test('ordinary words resume the held player, and a later addressed name can still interrupt',async(t)=>{
  const r=rig(t);r.play();await r.feed(r.other,r.other,r.other,...Array(6).fill(r.q));
  assert.equal(r.checks.length,1);assert.equal(r.voice.rec,null);
  assert.ok(!r.sp.playing.pausedAt);assert.deepEqual(r.signals,['SIGSTOP','SIGCONT']);
  r.voice.over.nextAt=0;r.voice.ownSince-=1500;
  await r.feed(r.talk,r.talk,r.talk,...Array(6).fill(r.q));assert.equal(r.voice.rec?.stage,'listening');
  assert.equal(r.uploads.length,0);
});
test('raw or remote-only self-audio, early playback, and an isolated click do not trigger recognition',async(t)=>{
  for(const [clean,local] of [[false,true],[true,false],[true,true]]){
    const r=rig(t,{clean,local});r.play();
    if(clean&&local)r.voice.ownSince=Date.now();
    await r.feed(...Array(22).fill(r.talk),...Array(10).fill(r.q));
    assert.equal(r.checks.length,0);assert.equal(r.uploads.length,0);assert.equal(r.signals.length,0);assert.equal(r.voice.rec,null);
    r.voice.ownSince=Date.now()-1500;await r.feed(r.talk,...Array(9).fill(r.q));assert.equal(r.signals.length,0);
  }
});
test('the wake blip is not stopped or replayed by the next level report',async(t)=>{
  const r=rig(t);let blips=0;
  r.sp.wakeChime=()=>{blips++;r.live.local('speech',{status:'speaking',text:null});};
  r.voice.start({chunks:[],rest:'',onPi:true});
  await r.feed(r.q,r.q,r.q);assert.equal(blips,1);assert.equal(r.sp.generation,0);
});
test('a wake during outstanding synthesis cancels late playback even before a "speaking" event',async(t)=>{
  const r=rig(t);const gate=Promise.withResolvers();let played=0;r.sp.fetchAudio=()=>gate.promise;
  r.sp.silent=false;Object.defineProperty(r.sp,'available',{value:true});r.sp.play=async()=>{played++;};
  r.live.local('send',{idempotencyKey:'queued',text:'first'});r.live.speakRunId='queued';
  r.sp.enqueue('the pending audio');assert.ok(r.sp.playing);assert.equal(r.live.state.speech.status,'off');
  r.voice.start({chunks:[],rest:'',onPi:true});
  gate.resolve({rate:16000,channels:1,pcm:Buffer.alloc(3200)});await tick();await tick();
  assert.equal(played,0);assert.equal(r.sp.playing,null);assert.equal(r.chimes.length,0);
});
test('a name decoded after the overlap window expired cannot interrupt a resumed reply',async(t)=>{
  const deferred=Promise.withResolvers();const r=rig(t,{decode:()=>deferred.promise});r.play();
  await r.feed(r.talk,r.talk,r.talk,...Array(8).fill(r.q));assert.equal(r.checks.length,1);
  r.voice.overlapWait();r.voice.overlapWait();assert.deepEqual(r.signals,['SIGSTOP','SIGCONT']);
  deferred.resolve({text:'astro'});await tick();assert.equal(r.voice.rec,null);assert.equal(r.sp.playing.pausedAt,0);
});

test('two false pauses within ten seconds leave a local-only path for the next addressed name',async(t)=>{
  const r=rig(t);r.play('There is rain in the afternoon.');
  for(let n=0;n<2;n++){
    await r.feed(r.other,r.other,r.other,...Array(7).fill(r.q));
    assert.ok(!r.sp.playing.pausedAt);r.voice.over.nextAt=0;r.voice.ownSince-=1500;
  }
  assert.deepEqual(r.signals,['SIGSTOP','SIGCONT','SIGSTOP','SIGCONT']);
  const starts=r.voice.over.attempts;assert.equal(starts.length,2);assert.ok(starts[1]-starts[0]<10000);
  await r.feed(r.other,r.other,r.other,...Array(7).fill(r.q));
  assert.equal(r.signals.length,4);assert.equal(r.voice.rec,null);
  r.voice.over.nextAt=0;
  await r.feed(r.talk,r.talk,r.talk,...Array(7).fill(r.q));
  assert.equal(r.voice.rec?.stage,'listening');assert.deepEqual(r.signals,['SIGSTOP','SIGCONT','SIGSTOP','SIGCONT','SIGTERM']);
  assert.equal(r.chimes.length,0);assert.equal(r.uploads.length,0);
});
test('unpaused checks reject output containing a similar name, and results crossing a player change',async(t)=>{
  const deferred=Promise.withResolvers();const r=rig(t,{decode:()=>deferred.promise});
  const p=r.play('They called her Astrow.');r.voice.over.attempts=[Date.now()-500,Date.now()-20];
  await r.feed(r.talk,r.talk,r.talk,...Array(9).fill(r.q));assert.equal(r.checks.length,0);
  p.said.text='The forecast is clear.';
  await r.feed(r.talk,r.talk,r.talk,...Array(6).fill(r.q));assert.equal(r.checks.length,1);assert.equal(r.signals.length,0);
  r.play('Astro is the name.');deferred.resolve({text:'astro'});await tick();
  assert.equal(r.voice.rec,null);assert.equal(r.signals.length,0);
});
test('remaining echo confined to the pre-pause frames cannot confirm a name',async(t)=>{
  const r=rig(t,{decode:async()=>({text:'astro'})});r.play();
  await r.feed(frame(.014,1),r.talk,r.talk,...Array(8).fill(r.q));
  assert.equal(r.voice.rec,null);assert.equal(r.signals.at(-1),'SIGCONT');assert.equal(r.uploads.length,0);
});
