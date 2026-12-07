#!/usr/bin/env node
// Connect once and say where this Pi stands with the gateway: paired, or waiting for the owner's
// approval (with the request id to approve). Keeps the request alive while it waits.
//   node bin/pair.mjs [--wait=seconds]     default: wait up to 600 s for the approval
import { createGateway, describeConnectError, SCOPES } from '../src/gateway.mjs';

const waitArg = process.argv.find(a => a.startsWith('--wait='));
const deadline = Date.now() + (waitArg ? Number(waitArg.slice(7)) : 600) * 1000;
let announced = null;

function attempt() {
  return new Promise((resolve) => {
    let settled = false;
    const done = (r) => { if (!settled) { settled = true; resolve(r); } };
    const gw = createGateway({
      onHelloOk: (hello) => done({ ok: true, hello, gw }),
      onConnectError: (err) => done({ ok: false, err: describeConnectError(err), gw }),
      onReconnectPaused: (info) => done({ ok: false, err: { detailCode: info.detailCode, message: info.reason }, gw }),
    });
    gw.client.start();
    setTimeout(() => done({ ok: false, err: { detailCode: 'TIMEOUT', message: 'no answer in 20 s' }, gw }), 20000);
  });
}

for (;;) {
  const r = await attempt();
  if (r.ok) {
    const h = r.hello;
    console.log(`PAIRED. gateway ${h.server?.version ?? '?'}, protocol ${h.protocol}`);
    console.log(`granted scopes: ${(h.auth?.scopes ?? []).join(', ') || '(none)'}`);
    console.log(`device token stored: ${h.auth?.deviceToken ? 'yes' : 'no (already had one or none issued)'}`);
    console.log(`main conversation key present: ${Boolean(h.snapshot?.sessionDefaults?.mainSessionKey)}`);
    const missing = SCOPES.filter(s => !(h.auth?.scopes ?? []).includes(s));
    if (missing.length) console.log(`MISSING scopes: ${missing.join(', ')}`);
    await r.gw.client.stopAndWait({ timeoutMs: 2000 }).catch(() => {});
    process.exit(0);
  }
  await r.gw.client.stopAndWait({ timeoutMs: 1500 }).catch(() => {});
  const e = r.err;
  if (e.detailCode === 'PAIRING_REQUIRED') {
    if (announced !== e.requestId) {
      announced = e.requestId;
      console.log(`WAITING FOR APPROVAL. request id: ${e.requestId ?? '(not given)'}  device: ${r.gw.deviceId.slice(0, 12)}...`);
      console.log(`On the gateway host:  openclaw devices approve ${e.requestId ?? '<requestId>'}`);
    }
  } else {
    console.log(`REFUSED: ${e.code ?? ''} ${e.detailCode ?? ''} ${e.message ?? ''} next: ${e.nextStep ?? '-'}`);
    if (!['TIMEOUT', 'AUTH_RATE_LIMITED'].includes(e.detailCode)) process.exit(2);
  }
  if (Date.now() > deadline) { console.log('STILL WAITING: gave up for now; run again to continue.'); process.exit(3); }
  await new Promise(res => setTimeout(res, 8000));
}
