// Everything secret lives in ~/.config/astro-diy/ with mode 600 and never leaves this module
// except to be handed to the gateway client. Nothing here is ever logged.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const CONFIG_DIR = process.env.ASTRO_FACE_CONFIG_DIR || path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'astro-diy');
const IDENTITY_FILE = path.join(CONFIG_DIR, 'device.json');
const TOKENS_FILE = path.join(CONFIG_DIR, 'device-tokens.json');
const ENV_FILE = path.join(CONFIG_DIR, 'gateway.env');
const SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex'); // Ed25519 SubjectPublicKeyInfo header

export function ensureDir() {
  fs.mkdirSync(CONFIG_DIR, { recursive: true, mode: 0o700 });
}

function writePrivate(file, text) {
  ensureDir();
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, text, { mode: 0o600 });
  fs.renameSync(tmp, file);
}

/** Gateway address and the shared secret the owner saved with bin/configure gateway. */
export function loadGatewayEnv() {
  const out = { url: null, secret: null };
  if (!fs.existsSync(ENV_FILE)) return out;
  for (const line of fs.readFileSync(ENV_FILE, 'utf8').split('\n')) {
    const i = line.indexOf('=');
    if (i < 0) continue;
    const k = line.slice(0, i).trim();
    const v = line.slice(i + 1).trim();
    if (k === 'OPENCLAW_GATEWAY_URL') out.url = v || null;
    if (k === 'OPENCLAW_GATEWAY_TOKEN') out.secret = v || null;
  }
  return out;
}

function rawPublicKey(publicKeyPem) {
  const der = crypto.createPublicKey(publicKeyPem).export({ type: 'spki', format: 'der' });
  return der.subarray(SPKI_PREFIX.length); // 32 bytes
}

/** This Pi's identity for the gateway. Created once; the gateway pairs this exact key. */
export function loadOrCreateDeviceIdentity() {
  if (fs.existsSync(IDENTITY_FILE)) return JSON.parse(fs.readFileSync(IDENTITY_FILE, 'utf8'));
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const publicKeyPem = publicKey.export({ type: 'spki', format: 'pem' });
  const privateKeyPem = privateKey.export({ type: 'pkcs8', format: 'pem' });
  const deviceId = crypto.createHash('sha256').update(rawPublicKey(publicKeyPem)).digest('hex');
  const identity = { deviceId, publicKeyPem, privateKeyPem };
  writePrivate(IDENTITY_FILE, JSON.stringify(identity));
  return identity;
}

function readTokens() {
  try { return JSON.parse(fs.readFileSync(TOKENS_FILE, 'utf8')); } catch { return {}; }
}

export function hasDeviceToken(deviceId, role = 'operator') {
  return Boolean(readTokens()[`${deviceId}:${role}`]?.token);
}

/** The callbacks the official client needs from its host (stored locally alongside the pairing credentials). */
export const hostDeps = {
  signDevicePayload: (privateKeyPem, payload) =>
    crypto.sign(null, Buffer.from(payload, 'utf8'), crypto.createPrivateKey(privateKeyPem)).toString('base64url'),
  publicKeyRawBase64UrlFromPem: (pem) => rawPublicKey(pem).toString('base64url'),
  loadDeviceAuthToken: ({ deviceId, role }) => {
    const row = readTokens()[`${deviceId}:${role}`];
    return row?.token ? { token: row.token, scopes: row.scopes ?? [] } : null;
  },
  storeDeviceAuthToken: ({ deviceId, role, token, scopes, expectedToken }) => {
    const all = readTokens();
    const key = `${deviceId}:${role}`;
    const existing = all[key]?.token ?? null;
    if (expectedToken !== undefined && expectedToken !== existing) return; // someone newer already wrote
    all[key] = { token, scopes: scopes ?? [], storedAt: new Date().toISOString() };
    writePrivate(TOKENS_FILE, JSON.stringify(all));
  },
  clearDeviceAuthToken: ({ deviceId, role, expectedToken }) => {
    const all = readTokens();
    const key = `${deviceId}:${role}`;
    if (!all[key]) return;
    if (typeof expectedToken === 'string' && all[key].token !== expectedToken) return;
    delete all[key];
    writePrivate(TOKENS_FILE, JSON.stringify(all));
  },
};

// Small preferences the owner sets from the screen (his voice muted, the wake phrase on or off).
const PREFS_FILE = path.join(CONFIG_DIR, 'prefs.json');
export function readPrefs() { try { return JSON.parse(fs.readFileSync(PREFS_FILE, 'utf8')); } catch { return {}; } }
export function writePrefs(change) { try { writePrivate(PREFS_FILE, JSON.stringify({ ...readPrefs(), ...change })); } catch {} }
