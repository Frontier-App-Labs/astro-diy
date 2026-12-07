import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {once} from 'node:events';
import {randomBytes,randomUUID} from 'node:crypto';
import {WebSocketServer} from 'ws';
const dir=await mkdtemp(path.join(os.tmpdir(),'astro-services-'));
process.env.ASTRO_FACE_CONFIG_DIR=dir;
const {Home}=await import('../bridge/src/home.mjs');
const {createGateway,SCOPES}=await import('../bridge/src/gateway.mjs');
after(()=>rm(dir,{recursive:true,force:true}));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(test){for(let i=0;i<80;i++){if(test())return;await sleep(40)}throw Error('local fixture timed out')}
async function mock(t){
 const server=new WebSocketServer({host:'127.0.0.1',port:0});await once(server,'listening');
 t.after(()=>{for(const client of server.clients)client.terminate();return new Promise(r=>server.close(r))});
 return server;
}
test('user-configured Home Assistant calls the local fixture and updates its state',async(t)=>{
 const service=await mock(t),secret=randomBytes(24).toString('hex');
 await writeFile(path.join(dir,'ha.env'),'ASTRO_HA_URL=http://127.0.0.1:'+service.address().port+'\nASTRO_HA_TOKEN='+secret+'\n',{mode:0o600});
 const sent=[];let received;
 service.on('connection',ws=>{
  ws.send(JSON.stringify({type:'auth_required'}));
  ws.on('message',raw=>{
    const m=JSON.parse(String(raw));sent.push(m.type);
    if(m.type==='auth'){assert.equal(m.access_token,secret);ws.send(JSON.stringify({type:'auth_ok'}));return;}
    const result=m.type==='get_states'?[{entity_id:'climate.sample',state:'heat',attributes:{current_temperature:21}}]:{};
    ws.send(JSON.stringify({id:m.id,type:'result',success:true,result}));
  });
 });
 const house=new Home({emit:(n,x)=>{if(n==='home'&&x.available)received=x}});t.after(()=>house.stop());house.start();
 await until(()=>Boolean(received));assert.equal(received.climate.inside,21);assert.equal(sent.includes('get_states'),true);
 assert.equal(house.cameras().length,0);
 house.stop();
});
test('official OpenClaw client opens a configured gateway and requests only the operator scopes',async(t)=>{
 const service=await mock(t),secret=randomBytes(24).toString('hex');
 await writeFile(path.join(dir,'gateway.env'),'OPENCLAW_GATEWAY_URL=ws://127.0.0.1:'+service.address().port+'\nOPENCLAW_GATEWAY_TOKEN='+secret+'\n',{mode:0o600});
 let connected=null,hello=null,error=null;
 service.on('connection',ws=>{
  ws.send(JSON.stringify({type:'event',event:'connect.challenge',payload:{nonce:randomUUID(),ts:Date.now()}}));
  ws.on('message',raw=>{
   const m=JSON.parse(String(raw));
   if(m.method==='connect'){
    connected=m.params;
    ws.send(JSON.stringify({type:'res',id:m.id,ok:true,payload:{
      type:'hello-ok',protocol:m.params.maxProtocol,server:{version:'fixture',connId:'fixture'},
      features:{methods:[],events:[]},snapshot:{presence:[],health:{},stateVersion:{presence:0,health:0},uptimeMs:100},
      auth:{role:'operator',scopes:SCOPES},policy:{maxPayload:1048576,maxBufferedBytes:1048576,tickIntervalMs:30000}
    }}));
   }
  });
 });
 const gw=createGateway({onHelloOk:x=>hello=x,onConnectError:e=>error=e});
 t.after(()=>gw.client.stopAndWait({timeoutMs:700}).catch(()=>{}));gw.client.start();
 await until(()=>Boolean(hello||error));if(error)throw error;
 assert.equal(connected.client.displayName,'Astro Face');
 assert.deepEqual(connected.scopes,SCOPES);assert.equal(connected.role,'operator');assert.ok(connected.device.signature);
 assert.equal(connected.auth.token,secret);assert.equal(hello.server.version,'fixture');
 await gw.client.stopAndWait({timeoutMs:700});
});
