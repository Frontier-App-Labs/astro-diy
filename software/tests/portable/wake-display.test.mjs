import assert from 'node:assert/strict';
import test from 'node:test';
import { initialState, reduce } from '../../bridge/src/reducer.mjs';
import { Store } from '../../web/core/store.js';
import { faceFor, sceneFor } from '../../web/core/view.js';
import { mountVoice } from '../../web/units/voice/voice.js';

const clock = 10000;
const update = (s, name, data) => reduce(s, { type: 'local', name, at: clock, ...data });
function snapshot(connection, voice, detector = 'local') {
  let s = update(initialState(), 'connection', { status: connection });
  s = update(s, 'wake', { on: true, available: true, phrase: 'Hey Astro', detector });
  return update(s, 'voice', { status: voice, id: 7, level: 0.8, speaking: true });
}

test('a new listening event shows the face and caption while the gateway reconnects', () => {
  for (const connection of ['offline', 'connecting']) {
    const s = snapshot(connection, 'listening');
    assert.equal(faceFor(s, {}, clock)[0], 'listening');
    assert.match(sceneFor(s, {}, clock).below.text, /Listening.*Gateway reconnecting/);
    assert.match(sceneFor(s, { reading: true }, clock).strip.text, /Listening/);
    const end = update(s, 'voice', { status: 'off' });
    assert.equal(faceFor(end, {}, clock)[0], 'away');
    assert.match(sceneFor(end, {}, clock).below.text, /reach the gateway/);
  }
});
test('pairing, setup and local bridge warnings take precedence', () => {
  for (const [status,face] of [['local','away'], ['pairing','pairing'], ['not-set-up','away'], ['auth-problem','away']]) {
    const s = snapshot(status, 'listening'), scene = sceneFor(s, {}, clock);
    assert.equal(faceFor(s, {}, clock)[0], face);
    if (status === 'pairing') assert.equal(scene.card.kind,'pairing');
    else assert.doesNotMatch(scene.below.text,/Listening/);
  }
});
test('a local socket reconnect cannot replay an old listening face or level',async(t) => {
  const sockets = [];
  class FakeSocket {
    constructor() { this.readyState=0; sockets.push(this); }
    open() { this.readyState=1; this.onopen(); }
    snapshot(s) { this.onmessage({data:JSON.stringify({type:'state',state:s,now:clock})}); }
    close() { this.readyState=3; this.onclose(); }
  }
  const oldSocket=globalThis.WebSocket, oldLocation=globalThis.location;
  t.after(()=>{globalThis.WebSocket=oldSocket;if(oldLocation===undefined)delete globalThis.location;else globalThis.location=oldLocation;});
  globalThis.WebSocket=FakeSocket;globalThis.location={host:'fixture.invalid',search:''};
  t.mock.timers.enable({apis:['setTimeout']});
  const store = new Store(), first = sockets[0];
  first.open();first.snapshot(snapshot('online','listening'));assert.equal(store.linked,true);
  first.close();t.mock.timers.tick(400);
  const second=sockets[1];second.open();
  first.snapshot(snapshot('online','listening')); // late event from the old socket
  const stale=store.displayState(clock);assert.equal(store.linked,false);
  assert.equal(stale.connection.status,'local');assert.equal(stale.voice.status,'off');
  assert.equal(stale.voice.level,0);assert.equal(stale.voice.speaking,false);
  assert.equal(faceFor(stale, {},clock)[0],'away');
  assert.equal((await store.command('voice-toggle')).ok,false);
  second.snapshot(snapshot('connecting','listening'));
  assert.equal(store.linked,true);assert.equal(faceFor(store.displayState(clock),{},clock)[0],'listening');
});
test('the lamp follows local detector readiness and never lights on a stale snapshot',t=>{
  class El {
    constructor() { this.attrs={};this.children=[];this.classes=new Set();this.classList={toggle:(s,on)=>on?this.classes.add(s):this.classes.delete(s)}; }
    addEventListener() {} appendChild(c){this.children.push(c);} append(...cs){this.children.push(...cs);}
    replaceChildren(...cs){this.children=cs;} setAttribute(k,v){this.attrs[k]=v;}
  }
  const doc=globalThis.document;t.after(()=>{if(doc===undefined)delete globalThis.document;else globalThis.document=doc;});
  globalThis.document={createElement:()=>new El(),createElementNS:()=>new El()};
  const faceButton=new El(),controls=new El();const render=mountVoice({faceButton,controls,store:{},ui:{}});
  const lamp=controls.children[1]; const lit=()=>lamp.classes.has('live');
  for(const [connection,detector,expected] of [
    ['connecting','local',true],['connecting','unavailable',false],
    ['online','unavailable',false],['online','remote',true],['connecting','remote',false],
    ['connecting','local',true],['local','local',false],['online',null,true],['connecting',null,false],
  ]) {
    const s=snapshot(connection,'listening',detector);render(s);assert.equal(lit(),expected,`${connection}/${detector}`);
    if(connection==='local')assert.equal(faceButton.attrs['aria-label'],'Talk to him');
  }
  let s=snapshot('connecting','listening');s=update(s,'wake',{on:false,available:true,detector:'local'});render(s);assert.equal(lit(),false);
});
