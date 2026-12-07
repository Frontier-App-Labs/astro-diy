#!/usr/bin/env node
// Start the bridge. Writes its PID next to the port so it can be stopped by its own handle.
//   node bin/serve.mjs [--port=4173] [--no-live] [--linger=90]   (linger: end by itself this many seconds after the last window closes)
import fs from 'node:fs';
import path from 'node:path';
import { startServer } from '../src/server.mjs';
import { CONFIG_DIR, ensureDir } from '../src/store.mjs';
const arg = (n, d) => { const a = process.argv.find(x => x.startsWith(`--${n}=`)); return a ? a.slice(n.length + 3) : d; };
const live = process.argv.includes('--live') && !process.argv.includes('--no-live');
ensureDir();
let bye = () => {};
const { port, stop } = await startServer({ port: Number(arg('port', process.env.ASTRO_FACE_PORT ?? 4173)), live, linger: Number(arg('linger', 0)), onUnused: () => bye(), log: (m) => console.log(new Date().toISOString().slice(11, 19), m) });
const pidFile = path.join(CONFIG_DIR, `bridge-${port}.pid`);
fs.writeFileSync(pidFile, String(process.pid), { mode: 0o600 });
console.log(`astro-face bridge on http://127.0.0.1:${port}/  live=${live}  pid ${process.pid}`);
bye = async () => { try { fs.unlinkSync(pidFile); } catch {} await stop(); process.exit(0); };
process.on('SIGINT', bye); process.on('SIGTERM', bye);
