import './fixture.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { matchWake, DEFAULT_WAKE_PHRASE } from '../../bridge/src/voice.mjs';
import { LocalHearing } from '../../bridge/src/hear.mjs';
import { initialState } from '../../bridge/src/reducer.mjs';

test('the public UI and local worker share the Astro default and accept a bare or prefixed name', () => {
  assert.equal(DEFAULT_WAKE_PHRASE, 'Hey Astro');
  assert.equal(initialState().wake.phrase,DEFAULT_WAKE_PHRASE);
  assert.equal(new LocalHearing().phrase,DEFAULT_WAKE_PHRASE);
  for (const text of ['ASTRO.', 'Hey Astro!', 'Hey, Astro', 'okay Astro']) assert.deepEqual(matchWake(text),{matched:true,rest:''});
  assert.equal(matchWake('Astro, what time is it?').rest,'What time is it?');
});

test('nearby words and other names do not trigger Astro; custom names still work', () => {
  for(const text of ['Hey Astra','Astros','Astrology','Astronaut','aster','I asked Astro','go Astros','Astro’s','Hey Robin','Robin','Did you say Hey Astro?']) assert.equal(matchWake(text).matched,false,text);
  assert.equal(matchWake('Robin','Hey Robin').matched,true);
  assert.equal(matchWake('Hey Marvin','Hey Marvin').matched,true);
});
