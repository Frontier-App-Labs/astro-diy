// Each portable test process uses its own preferences without consulting the builder's installation.
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const dir = mkdtempSync(path.join(os.tmpdir(), 'astro-diy-voice-test-'));
process.env.ASTRO_FACE_CONFIG_DIR = dir;
writeFileSync(path.join(dir, 'prefs.json'), JSON.stringify({ wakeChime: true }), { mode: 0o600 });
process.once('exit', () => rmSync(dir, { recursive: true, force: true }));
