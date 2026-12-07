// Turns a recording (app/scenarios/recorded/*.jsonl) into the same inputs the live gateway
// produces, so a scenario and a live turn go through identical code.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { CONFIG_DIR } from './store.mjs';
export const SCENARIO_DIRS = [path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'scenarios', 'scripted'), path.join(CONFIG_DIR, 'recorded')];

export function listScenarios() {
  const out = [];
  for (const dir of SCENARIO_DIRS) {
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir).sort()) if (f.endsWith('.jsonl')) out.push({ name: f.slice(0, -6), file: path.join(dir, f), kind: path.basename(dir) });
  }
  return out;
}

/** Recording lines -> [{ t (ms from send), input }] in order. */
export function loadScenario(name) {
  const found = listScenarios().find(s => s.name === name);
  if (!found) throw new Error(`no scenario named ${name}`);
  const rows = fs.readFileSync(found.file, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l));
  const steps = [];
  let sessionKey = null; let lastT = 0;
  for (const r of rows) {
    const t = r.t ?? 0; lastT = Math.max(lastT, t);
    if (r.kind === 'res' && r.method === 'sessions.messages.subscribe' && r.ok) sessionKey = r.result?.key ?? sessionKey;
    else if (r.kind === 'req' && r.method === 'chat.send') {
      steps.push({ t: 0, input: { type: 'local', name: 'hello', sessionKey: r.params.sessionKey ?? sessionKey, agentId: 'main' } });
      steps.push({ t: 0, input: { type: 'local', name: 'send', text: r.params.message, idempotencyKey: r.params.idempotencyKey } });
    } else if (r.kind === 'res' && r.method === 'chat.send') steps.push({ t, input: r.ok ? { type: 'local', name: 'send-ack', runId: r.result?.runId } : { type: 'local', name: 'send-failed', detail: r.error?.message } });
    else if (r.kind === 'res' && r.method === 'progressCard.get' && r.ok) steps.push({ t, input: { type: 'local', name: 'progress-card', card: r.result?.card ?? null } });
    else if (r.kind === 'event') steps.push({ t, input: { type: 'gateway', event: r.event, payload: r.payload } });
    else if (r.kind === 'local') steps.push({ t, input: { type: 'local', ...r.input } });
    else if (r.kind === 'wait') steps.push({ t, wait: r.for ?? 'answer' });   // scripted only: nothing more happens until the owner answers
  }
  return { name, kind: found.kind, steps, durationMs: lastT };
}
