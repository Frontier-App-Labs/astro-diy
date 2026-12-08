import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync,statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

test('setup records the chosen wake location and spoken notices only with consent', t => {
  const dir=mkdtempSync(path.join(tmpdir(),'astro-voice-setup-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const cfg=fileURLToPath(new URL('../../bin/configure',import.meta.url));
  const run=(key,input)=>spawnSync('python3',[cfg,key],{input,encoding:'utf8',env:{...process.env,ASTRO_FACE_CONFIG_DIR:dir}});
  const prefs=()=>JSON.parse(readFileSync(path.join(dir,'prefs.json')));
  assert.equal(run('wake','y\n\n\n').status,0);assert.deepEqual(prefs(),{wake:true,localWake:true,wakePhrase:'Hey Astro'});
  assert.equal(run('wake','y\nunknown\n').status,1);assert.equal(prefs().localWake,true);
  assert.equal(run('wake','y\nservice\nHey Astro\n').status,0);assert.equal(prefs().localWake,false);
  assert.equal(run('acknowledge','y\n').status,0);assert.equal(prefs().acknowledge,true);
  assert.equal(run('vad','n\n').status,0);assert.equal(prefs().vad,false);
  assert.equal(run('wake','n\n').status,0);assert.equal(prefs().wake,false);
  assert.equal(statSync(path.join(dir,'prefs.json')).mode&0o077,0);
});
