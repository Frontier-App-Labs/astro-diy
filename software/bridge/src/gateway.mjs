// One place that knows how to connect to the owner's OpenClaw gateway.
import { createRequire } from 'node:module';
import { GatewayClient } from '@openclaw/gateway-client';
import { PROTOCOL_VERSION } from '@openclaw/gateway-protocol/version';
import { hasDeviceToken, hostDeps, loadGatewayEnv, loadOrCreateDeviceIdentity } from './store.mjs';

const require = createRequire(import.meta.url);
const pkg = require('../../package.json');

// Decided before the first pairing, because adding a scope later needs a new approval from the operator.
// No admin scope, ever.
export const SCOPES = ['operator.read', 'operator.write', 'operator.approvals', 'operator.questions'];
// Only what the app actually renders. Not part of what gets paired, so this list can grow.
export const CAPS = ['tool-events', 'session-scoped-events', 'approvals', 'task-suggestions'];

/** Details of a refused connect, without anything secret. */
export function describeConnectError(err) {
  const details = err?.details ?? err?.error?.details ?? err?.cause?.details ?? null;
  return {
    code: err?.gatewayCode ?? err?.code ?? err?.error?.code ?? null,
    detailCode: details?.code ?? null,
    requestId: details?.requestId ?? null,
    reason: details?.reason ?? null,
    nextStep: details?.recommendedNextStep ?? null,
    message: String(err?.message ?? err ?? '').slice(0, 300),
  };
}

export function createGateway({ onEvent, onHelloOk, onConnectError, onReconnectPaused, onClose, onGap } = {}) {
  const env = loadGatewayEnv();
  if (!env.url) throw new Error('No gateway address: run bin/configure gateway');
  const identity = loadOrCreateDeviceIdentity();
  // Once this Pi holds its own device token, the shared secret is no longer sent.
  const paired = hasDeviceToken(identity.deviceId, 'operator');
  const client = new GatewayClient({
    url: env.url,
    token: paired ? undefined : (env.secret ?? undefined),
    minProtocol: PROTOCOL_VERSION,
    maxProtocol: PROTOCOL_VERSION,
    clientName: 'gateway-client',
    mode: 'backend',
    clientDisplayName: (process.env.ASTRO_DEVICE_NAME || 'Astro Face').slice(0, 80),
    clientVersion: pkg.version ?? '0.1.0',
    platform: process.platform,
    deviceFamily: 'raspberry-pi',
    role: 'operator',
    scopes: SCOPES,
    caps: CAPS,
    deviceIdentity: identity,
    hostDeps,
    onEvent, onHelloOk, onConnectError, onReconnectPaused, onClose, onGap,
  });
  return { client, deviceId: identity.deviceId, paired, hasSecret: Boolean(env.secret), url: env.url };
}
