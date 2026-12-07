import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import net from 'node:net';
import { once } from 'node:events';
import { mkdtemp, writeFile, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

test('full-screen scenario starts an isolated offline bridge and refuses a live port', { timeout:15000, skip:process.platform!=='linux' }, async t => {
  const base = await mkdtemp(path.join(tmpdir(),'astro-window-'));
  t.after(()=>rm(base,{recursive:true,force:true}));
  const live = createServer((req,res) => { res.setHeader('Content-Type','application/json'); res.end(JSON.stringify({ok:true, live:true})); });
  live.listen(0,'127.0.0.1'); await once(live,'listening'); t.after(()=>new Promise(r=>live.close(r)));
  const reserve=net.createServer(); reserve.listen(0,'127.0.0.1'); await once(reserve,'listening');
  const port=reserve.address().port; await new Promise(r=>reserve.close(r));
  // Stand-in for the kiosk browser. No display, microphone, gateway, or paired account is used.
  await writeFile(path.join(base,'chromium'),'#!/bin/sh\nprintf "%s\\n" "$@" > "$LAUNCH_ARGS"\n',{mode:0o700});
  const config=path.join(base,'device'); const args=path.join(base,'args');
  const env={...process.env, PATH:base+path.delimiter+process.env.PATH, ASTRO_FACE_CONFIG_DIR:config,
    ASTRO_FACE_PORT:String(live.address().port), ASTRO_PREVIEW_PORT:String(port), LAUNCH_ARGS:args };
  const script=fileURLToPath(new URL('../bin/astro',import.meta.url));
  const run=(name, overrides={})=>promisify(execFile)(script,[name],{env:{...env,...overrides},timeout:10000});
  await assert.rejects(run('../scenario'), /Unknown bundled scenario/);
  await assert.rejects(run('welcome',{ASTRO_PREVIEW_PORT:String(live.address().port)}), /Could not open the requested mode/);
  await assert.rejects(readFile(args), { code:'ENOENT' });
  const pidfile=path.join(config,'preview','bridge-'+port+'.pid');
  t.after(async()=>{ try {process.kill(Number(await readFile(pidfile,'utf8')), 'SIGTERM')} catch {} });
  await run('workbench');
  const health=await (await fetch('http://127.0.0.1:'+port+'/api/health')).json(); assert.equal(health.live,false);
  const launch=await readFile(args,'utf8');
  assert.ok(launch.includes('--app=http://127.0.0.1:'+port+'/?scenario=workbench'));
  assert.ok(launch.includes('--user-data-dir='+path.join(config,'preview','window')));
  assert.deepEqual(await readdir(config), ['preview']);
  // Shut down while its disposable runtime directory is still available.
  process.kill(Number(await readFile(pidfile,'utf8')), 'SIGTERM');
});
