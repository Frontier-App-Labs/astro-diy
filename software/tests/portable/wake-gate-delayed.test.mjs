import './fixture.mjs';
import { setImmediate as tick } from 'node:timers/promises';
import assert from 'node:assert/strict';
import test from 'node:test';
import {Voice} from '../../bridge/src/voice.mjs';
const q=Buffer.alloc(1600);const tone=(tag)=>{const f=Buffer.alloc(1600);for(let i=2;i<f.length;i+=2)f.writeInt16LE(i%4?1300:-1300,i);f.writeInt16LE(tag,0);return f;};
for(const lag of [0,100,150,200,300,600])test(`a fresh name survives a pending TV rejection delayed by ${lag} ms`,async()=>{
 let now=0,secondAt=null,release=null,calls=0,wakes=0;
 const v=new Voice({emit(){},local:{ready:true,async ask(_,pcm){
  calls++;if(calls===2){secondAt=now;return new Promise(r=>{release=r;});}
  let names=0;for(let o=0;o<pcm.length;o+=1600){const tag=pcm.readInt16LE(o);if(tag===2)break;if(tag===1&&++names>=3)return {text:'astro'};}return {text:''};
 }},source(){throw Error('mic')},transcribe(){throw Error('network')}});
 v.wake.on=true;v.wake.phrase='Hey Astro';v.start=()=>{wakes++};
 async function feed(frame){now+=50;v.onFrame(frame);if(release&&now-secondAt>=lag){release({text:''});release=null;}await tick();}
 for(let i=0;i<600;i++)await feed(q);
 while(calls<2){await feed(tone(2));assert.ok(now<33000);}
 for(let i=0;i<3;i++)await feed(q);
 for(let i=0;i<7;i++)await feed(tone(1));
 for(let i=0;i<16;i++)await feed(q);
 assert.equal(wakes,1);assert.equal(calls,3);
});
