import './fixture.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate as tick } from 'node:timers/promises';
import { Voice } from '../../bridge/src/voice.mjs';

// Each 50 ms frame has controlled RMS and a tiny in-band tag for the fake decoder.
function signal(ms, rms, tag=0) {
  const f=Buffer.alloc(1600); const amp=Math.round(rms*32768);
  for(let i=0;i<f.length;i+=2) f.writeInt16LE(i%4===0?amp:-amp,i);
  f.writeInt16LE(tag,0);
  return Array(ms/50).fill(f);
}
const name=(ms,rms=.05)=>signal(ms,rms,1),other=(ms,rms=.05)=>signal(ms,rms,2),quiet=ms=>signal(ms,.001);
function listener(remote=false) {
  const calls=[];let wakes=0;const v=new Voice({
    emit(){},source(){throw Error('physical microphone opened')},
    async transcribe(b) { assert.ok(remote,'unexpected remote wake request'); calls.push(b); return 'other words'; },
    local:remote?null:{ready:true,async ask(kind,pcm){
      assert.equal(kind,'q');calls.push(pcm);
      let names=0;
      for(let i=0;i<pcm.length;i+=1600){
        const tag=pcm.readInt16LE(i);
        if(tag===2)break; // old dialogue before the target makes this an invalid prefix
        if(tag===1 && ++names===3)return {text:'astro',prefixEndMs:300};
      }
      return {text:''};
    }},
  });
  v.wake.on=true;v.wake.phrase='Hey Astro';
  v.start=()=>{wakes++};
  return {v,calls,wakes:()=>wakes,async feed(...runs){
    for(const frames of runs)for(const frame of frames) {v.onFrame(frame);await tick();}
  }};
}

test('quiet, short name reaches the local checker after the room settles',async()=>{
  const t=listener();await t.feed(quiet(3000),name(200,.009),quiet(450));
  assert.equal(t.wakes(),1);assert.equal(t.calls.length,1);
});
test('name just above steady background can open the local wake path',async()=>{
  const t=listener();await t.feed(signal(30000,.040),name(350,.075),signal(900,.040));
  assert.equal(t.wakes(),1);
});
test('a 150 ms break after rejected TV permits a same-volume fresh name',async()=>{
  const t=listener();await t.feed(quiet(30000),other(3200));assert.equal(t.v.wake.burst?.state,'ignored');
  await t.feed(quiet(150),name(350),quiet(600));assert.equal(t.wakes(),1);
});
test('a short repeat after the local negative still wakes',async()=>{
  const t=listener();await t.feed(quiet(3000),other(150),quiet(300),name(200),quiet(450));
  assert.equal(t.wakes(),1);assert.equal(t.calls.length,2);
});
test('a name in already rejected continuous speech does not restart at equal volume',async()=>{
  const t=listener();await t.feed(quiet(30000),other(3200));const n=t.calls.length;
  await t.feed(name(350),quiet(600));assert.equal(t.wakes(),0);assert.equal(t.calls.length,n);
});
test('the quieter trigger leaves remote-only and self-speech gates unchanged',async()=>{
  const remote=listener(true);await remote.feed(quiet(3000),name(200,.009),quiet(900));assert.equal(remote.calls.length,0);
  const own=listener();await own.feed(quiet(3000));own.v.own=true;
  await own.feed(name(200,.009),quiet(900));assert.equal(own.calls.length,0);
});
test('a single 50 ms impact is too short for a name check',async()=>{
  const t=listener();await t.feed(quiet(3000),other(50,.12),quiet(900));assert.equal(t.calls.length,0);
});
