import test, {after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, readdir, rm, stat} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import {WebSocket} from 'ws';

const scratch=await mkdtemp(path.join(os.tmpdir(),'astro-diy-test-'));
process.env.ASTRO_FACE_CONFIG_DIR=scratch;
const {startServer}=await import('../bridge/src/server.mjs');
const {loadScenario,listScenarios}=await import('../bridge/src/scenario.mjs');
const {initialState,reduce,stripReasoning}=await import('../bridge/src/reducer.mjs');
const {Voice,matchWake,wavFromPcm}=await import('../bridge/src/voice.mjs');
const {Home,summarise}=await import('../bridge/src/home.mjs');
const {Camera}=await import('../bridge/src/camera.mjs');
const {parseTimer}=await import('../bridge/src/intents.mjs');
const {loadOrCreateDeviceIdentity,readPrefs,writePrefs,loadGatewayEnv}=await import('../bridge/src/store.mjs');
const {SCOPES,createGateway}=await import('../bridge/src/gateway.mjs');
const {speakable}=await import('../bridge/src/speech.mjs');
const {mouthTrackFromText}=await import('../bridge/src/mouth.mjs');
after(()=>rm(scratch,{recursive:true,force:true}));

test('packaged scenarios are original, offline, and terminate',()=>{
 const rows=listScenarios();assert.deepEqual(rows.map(x=>x.name),['welcome','workbench']);
 for(const row of rows){
   assert.equal(row.kind,'scripted');
   const {steps}=loadScenario(row.name);
   let state=initialState();for(const {t,input} of steps)state=reduce(state,{...input,at:t+1});
   assert.equal(state.run,null);assert.equal(state.messages.at(-1).role,'assistant');
   assert.ok(state.messages[0].text);assert.ok(state.messages.at(-1).text.length>10);
 }
});

test('loopback HTTP and WebSocket serve the kiosk, enforce origin and replay offline',async(t)=>{
 const app=await startServer({port:0,live:false,log:()=>{}});
 t.after(async()=>{await app.stop()});
 assert.equal(app.server.address().address,'127.0.0.1');
 const base='http://127.0.0.1:'+app.port;
 assert.equal((await fetch(base,{redirect:'manual'})).headers.get('location'),'/?scenario=welcome');
 for(const url of ['/?scenario=welcome','/plain','/core/app.js','/units/face/face.js','/core/fonts/AtkinsonHyperlegibleNext-latin.woff2']){
   const r=await fetch(base+url);assert.equal(r.status,200);assert.ok((await r.arrayBuffer()).byteLength>10);
 }
 assert.equal((await (await fetch(base+'/api/health')).json()).live,false);
 assert.equal(await new Promise((resolve,reject)=>http.get(base+'/api/health',{headers:{Host:'foreign.invalid'}},r=>{r.resume();resolve(r.statusCode)}).on('error',reject)),403);
 assert.equal((await fetch(base+'/api/close-window',{method:'POST',headers:{Origin:'https://foreign.invalid'}})).status,403);
 assert.equal((await fetch(base+'/api/close-window',{method:'POST',headers:{Origin:base}})).status,204);
 assert.equal((await fetch(base+'/package-lock.json')).status,404);
 const target='ws://127.0.0.1:'+app.port+'/ws?scenario=welcome&speed=24';
 for(const origin of [undefined,'https://foreign.invalid']){
   await new Promise((resolve,reject)=>{
     const socket=new WebSocket(target,{origin});socket.on('error',()=>{});
     socket.on('unexpected-response',(_,r)=>{try{assert.equal(r.statusCode,401);r.resume();socket.terminate();resolve()}catch(e){reject(e)}});
     socket.on('open',()=>{socket.close();reject(Error('unapproved browser origin'))});
   });
 }
 const reply=await new Promise((resolve,reject)=>{
   const socket=new WebSocket(target,{origin:base});
   const timer=setTimeout(()=>{socket.terminate();reject(Error('no final replay frame'))},8000);
   socket.on('error',reject);
   socket.on('message',raw=>{
     const last=JSON.parse(String(raw)).state?.messages.at(-1);if(last?.role!=='assistant')return;
     clearTimeout(timer);socket.close();resolve(last.text);
   });
 });
 assert.match(reply,/offline Astro demo/);
});

test('new installation has no paired identity, remote account, microphone or camera feed',async()=>{
 assert.deepEqual(loadGatewayEnv(),{url:null,secret:null});
 assert.throws(()=>createGateway(),/No gateway address/);
 assert.deepEqual(await readdir(scratch),[]);
 const v=new Voice({emit:()=>{},source:()=>{throw Error('microphone opened without permission')}});
 v.setPresent(true);assert.equal(v.wake.on,false);assert.equal(v.wakeAvailable,false);assert.equal(v.mic,null);
 assert.equal(v.start().ok,false);assert.deepEqual(await new Camera({emit:()=>{}}).look(),{ok:false,reason:'no camera'});
 const home=new Home({emit:()=>{}});home.states={'camera.sample':{entity_id:'camera.sample',state:'idle',attributes:{}}};
 assert.deepEqual(home.cameras(),[]);assert.equal(await home.still('camera.sample'),null);
 const live=await startServer({port:0,live:true,log:()=>{}});
 try{
   assert.equal(live.live.camera.poll ?? null,null);
   assert.equal(live.live.echo.child,null);assert.equal(live.live.home.ws,null);assert.equal(live.live.voice.mic,null);
   assert.equal(live.live.speaker.available,false);assert.equal(live.live.state.connection.status,'not-set-up');
 }finally{await live.stop()}
 assert.deepEqual(await readdir(scratch),[]);
});

test('local operator credentials are generated on demand, with private file modes',async()=>{
 const one=loadOrCreateDeviceIdentity(),two=loadOrCreateDeviceIdentity();
 assert.equal(one.deviceId,two.deviceId);
 assert.equal((await stat(path.join(scratch,'device.json'))).mode & 0o777,0o600);
 assert.equal(SCOPES.includes('operator.admin'),false);
 writePrefs({wake:false});assert.equal(readPrefs().wake,false);
 assert.equal((await stat(path.join(scratch,'prefs.json'))).mode & 0o777,0o600);
});

test('local logic handles assistant replies, household readings and audio without a service',()=>{
 assert.equal(parseTimer('set a 3 minute timer').ms,180000);
 const room=summarise({'climate.sample':{entity_id:'climate.sample',state:'heat',attributes:{current_temperature:20}}});
 assert.equal(room.climate.inside,20);
 assert.equal(matchWake('Hey Astro, what time is it?').matched,true);
 assert.equal(wavFromPcm(Buffer.alloc(64)).toString('ascii',0,4),'RIFF');
 assert.ok(speakable('**Hello**').includes('Hello'));
 assert.ok(mouthTrackFromText('Hello Astro.',900));
 assert.equal(stripReasoning('<think>hidden</think>Hello').trim(),'Hello');
});
