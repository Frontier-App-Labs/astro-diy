// Run a synthetic script or an explicitly selected private recording through the live reducer.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { CONFIG_DIR } from './store.mjs';
const SCRIPTS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'scenarios', 'scripted');
const RECORDINGS = path.join(CONFIG_DIR, 'recorded');

// The web preview and the default CLI replay only expose the bundled synthetic scripts.
export function listScenarios({ recorded = false } = {}) {
  const dir = recorded ? RECORDINGS : SCRIPTS;
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true })
    .filter(f => f.isFile() && f.name.endsWith('.jsonl')).map(f => f.name).sort()
    .map(f => ({ name: f.slice(0, -6), file: path.join(dir, f), kind: path.basename(dir) }));
}

/** Recording lines -> [{ t (ms from send), input }] in order. */
export function loadScenario(name, options) {
  const found = listScenarios(options).find(s => s.name === name);
  if (!found) throw new Error(`no scenario named ${name}`);
  const rows = fs.readFileSync(found.file, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l));
  const steps = [];
  let sessionKey = null; let lastT = 0; const pendingSends = new Set();
  for (const r of rows) {
    const t = r.t ?? 0; lastT = Math.max(lastT, t);
    if (r.kind === 'res' && r.method === 'sessions.messages.subscribe' && r.ok) sessionKey = r.result?.key ?? sessionKey;
    else if (r.kind === 'req' && r.method === 'chat.send') {
      if (r.params.idempotencyKey) pendingSends.add(r.params.idempotencyKey);
      steps.push({ t, input: { type: 'local', name: 'hello', sessionKey: r.params.sessionKey ?? sessionKey, agentId: 'main' } });
      steps.push({ t, input: { type: 'local', name: 'send', text: r.params.message, idempotencyKey: r.params.idempotencyKey } });
    } else if (r.kind === 'res' && r.method === 'chat.send') {
      // The recorder writes one request per script. If replaying an overlapping export,
      // only use a response whose owning request is identifiable.
      const key = r.idempotencyKey ?? (pendingSends.has(r.result?.runId) ? r.result.runId : pendingSends.size === 1 ? [...pendingSends][0] : null);
      if (!key || !pendingSends.delete(key)) continue;
      steps.push({ t, input: r.ok ? { type: 'local', name: 'send-ack', runId: r.result?.runId, idempotencyKey: key }
        : { type: 'local', name: 'send-failed', detail: r.error?.message, idempotencyKey: key } });
    }
    else if (r.kind === 'res' && r.method === 'progressCard.get' && r.ok) steps.push({ t, input: { type: 'local', name: 'progress-card', card: r.result?.card ?? null } });
    else if (r.kind === 'event') steps.push({ t, input: { type: 'gateway', event: r.event, payload: r.payload } });
    else if (r.kind === 'local') steps.push({ t, input: { type: 'local', ...r.input } });
    else if (r.kind === 'wait') steps.push({ t, wait: r.for ?? 'answer' });   // scripted only: nothing more happens until the owner answers
  }
  return { name, kind: found.kind, steps, durationMs: lastT };
}
