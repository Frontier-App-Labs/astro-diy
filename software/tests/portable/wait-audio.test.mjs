import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const tmp=mkdtempSync(path.join(os.tmpdir(),'astro-notices-'));
const previous=process.env.ASTRO_FACE_CONFIG_DIR;
process.env.ASTRO_FACE_CONFIG_DIR=tmp;
writeFileSync(path.join(tmp,'prefs.json'),JSON.stringify({acknowledge:true}));
const { Speaker }=await import('../../bridge/src/speech.mjs');
test.after(()=>{rmSync(tmp,{recursive:true,force:true}); if(previous===undefined)delete process.env.ASTRO_FACE_CONFIG_DIR;else process.env.ASTRO_FACE_CONFIG_DIR=previous;});

test('wait notices use only previously rendered audio and do not queue behind an answer', async () => {
  const sp = new Speaker({ silent:true, emit(){} });
  sp.silent=false;
  Object.defineProperty(sp,'available',{value:true});
  const prepared=[], played=[];
  sp.fetchAudio=async text=>{prepared.push(text); return {durationMs:200};};
  sp.next=()=>played.push(sp.queue.shift().text);
  assert.equal(sp.acknowledge('model-start'),false);
  await Promise.all([sp.prepareAck('Just a moment.'),sp.prepareAck('Just a moment.')]);
  await sp.prepareAck('Just a moment.');
  assert.equal(prepared.length,3);
  assert.equal(sp.acknowledge(),true);
  assert.equal(sp.acknowledge('model-start'),true);
  assert.equal(sp.acknowledge('model-wait'),true);
  assert.deepEqual(played,['Just a moment.','Waiting for the reply model to start.','Waiting for the reply model to respond.']);
  sp.queue.push({text:'real reply'}); assert.equal(sp.acknowledge(),false);
  sp.queue.length=0; sp.playing={}; assert.equal(sp.acknowledge('model-start'),false);
  sp.playing=null; sp.muted=true; assert.equal(sp.acknowledge(),false);
  assert.equal(sp.queue.length,0);
});

test('a missing specific clip cannot produce an unrelated or late notice', async () => {
  const sp = new Speaker({silent:true,emit(){}});
  sp.silent=false; Object.defineProperty(sp,'available',{value:true});
  sp.fetchAudio=async text=>{if(text.includes('start'))throw Error('unavailable');return {};};
  await sp.prepareAck();
  assert.equal(sp.acknowledge('model-start'),false);
  assert.equal(sp.queue.length,0);
});
