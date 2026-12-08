#!/usr/bin/env node
// Run a scenario through the reducer and print what the face would have been told, and when.
//   npm run replay -- workbench
//   npm run replay -- --recorded <private-recording-name>
import { initialState, reduce } from '../src/reducer.mjs';
import { listScenarios, loadScenario } from '../src/scenario.mjs';
const args = process.argv.slice(2);
const recorded = args[0] === '--recorded';
if (recorded) args.shift();
if (recorded && !args.length) {
  console.error('Name the private recording to replay.');
  process.exit(2);
}
const names = args.length ? args : listScenarios().map(s => s.name);
for (const name of names) {
  const sc = loadScenario(name, { recorded });
  let s = initialState(); let lastPhase = null; const seenAct = new Map(); let lastPlan = ''; let lastQ = 0;
  console.log(`\n== ${name} (${sc.kind}, ${(sc.durationMs / 1000).toFixed(1)} s, ${sc.steps.length} inputs) ==`);
  const T = (t) => `${(t / 1000).toFixed(1).padStart(6)}s`;
  for (const { t, input } of sc.steps) {
    s = reduce(s, { ...input, at: t });
    const phase = s.run ? s.run.phase : `idle${s.lastOutcome ? ` (${s.lastOutcome.kind})` : ''}`;
    if (phase !== lastPhase) { console.log(`${T(t)}  phase -> ${phase}${s.run?.modelWaitMs != null && phase === 'model-wait' ? `  [starting_model to model event: ${s.run.modelWaitMs} ms]` : ''}`); lastPhase = phase; }
    for (const a of s.activity) { const k = `${a.status}`; if (seenAct.get(a.id) !== k) { seenAct.set(a.id, k); console.log(`${T(t)}    activity ${a.status.padEnd(9)} ${a.name}: ${String(a.detail ?? a.title).slice(0, 70)}`); } }
    const plan = s.plan ? s.plan.steps.map(x => ({ completed: '✓', in_progress: '▶', pending: '·' }[x.status] ?? '?')).join('') : '';
    if (plan !== lastPlan) { lastPlan = plan; console.log(`${T(t)}    plan ${plan}  ${s.plan ? s.plan.steps.map(x => x.step).join(' | ').slice(0, 90) : ''}`); }
    if (s.questions.length !== lastQ) { lastQ = s.questions.length; console.log(`${T(t)}    questions waiting: ${lastQ}${lastQ ? `  "${s.questions[0].items[0]?.question}" [${s.questions[0].items[0]?.options.map(o => o.label).join(' / ')}]` : ''}`); }
  }
  const last = s.messages[s.messages.length - 1];
  console.log(`  messages: ${s.messages.map(m => `${m.role}(${m.text.length} chars${m.state !== 'ok' ? `, ${m.state}` : ''})`).join(', ')}`);
  console.log(`  last reply starts: "${(last?.text ?? '').slice(0, 90).replace(/\n/g, ' ')}"`);
  console.log(`  end: run=${s.run ? s.run.phase : 'none'}, outcome=${s.lastOutcome?.kind}, thinking tail ${s.thinking.text.length} chars, activity ${s.activity.length}, still running ${s.activity.filter(a => a.status === 'running').length}`);
}
