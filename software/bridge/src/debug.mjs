// Optional diagnostic events contain timings, counts and status only.
import { readPrefs } from './store.mjs';

let cached = { at: 0, on: false };
export function debugOn() {
  const now = Date.now();
  if (now - cached.at > 2000) { let on = false; try { on = readPrefs().debug === true; } catch {} cached = { at: now, on }; }
  return cached.on;
}

/** A debug line through the ordinary log, only while debugging is on. */
export function debugLog(log, text) { if (debugOn()) log(`debug ${text}`); }
