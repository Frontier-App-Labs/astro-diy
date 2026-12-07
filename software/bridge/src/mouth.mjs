// The shapes his mouth makes for one sentence, worked out before he says it.
//
// Two things are known about a sentence. The sound says when his mouth is open, how far, where
// the pauses fall and where the hisses are. The words say which vowels come, in which order:
// round for "oo", wide for "ee", open for "ah". So the sound gives the timing and the words give
// the shape. The result is two strings of digits, one character for every 20 ms:
//   open  0 lips together .. 9 jaw fully dropped
//   wide  0 round .. 9 wide
// A recorded scenario has no sound, so there the timing is made from the words as well.

export const STEP_MS = 20;

const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const digits = (a) => a.map((v) => String(Math.round(clamp(v) * 9))).join('');
const quantile = (a, p) => { const b = [...a].sort((x, y) => x - y); return b.length ? b[Math.min(b.length - 1, Math.floor(p * b.length))] : 0; };

/** How wide a group of vowel letters is said: 0 round, 0.5 open, 1 wide. English spelling is loose, and so is this. */
function widthOf(group) {
  if (/^(oo|ou|ow|u|ue|ew|o|oa|oe|oh)$/.test(group)) return /^(oo|u|ue|ew)$/.test(group) ? 0.1 : 0.22;
  if (/^(a|au|aw|ah|aa)$/.test(group)) return 0.5;
  if (/^(ee|ea|ie|i|y|ey|ei)$/.test(group)) return 0.92;
  if (/^(e|ai|ay)$/.test(group)) return 0.74;
  if (/[ou]/.test(group)) return 0.25;
  return 0.6;
}

/** The vowels of a sentence, phrase by phrase: [[{ wide, first, lips }], ...]. `first` starts a word; `lips` follows m, b or p. */
export function syllablesOf(text) {
  const phrases = String(text ?? '').toLowerCase().split(/[,.;:!?()\n—–]+/);
  const out = [];
  for (const phrase of phrases) {
    const list = [];
    for (const token of phrase.split(/[^a-z0-9']+/).filter(Boolean)) {
      if (/^\d+$/.test(token)) { for (let i = 0; i < Math.min(4, token.length); i++) list.push({ wide: i % 2 ? 0.75 : 0.45, first: i === 0, lips: false }); continue; }
      let word = token.replace(/[^a-z]/g, ''); if (!word) continue;
      if (word.length > 3 && /[^aeiouy]e$/.test(word) && /[aeiouy]/.test(word.slice(0, -1))) word = word.slice(0, -1);   // the silent e
      const groups = [...word.matchAll(/[aeiouy]+/g)];
      if (!groups.length) { list.push({ wide: 0.6, first: true, lips: /^[mbp]/.test(word) }); continue; }
      groups.forEach((g, i) => list.push({ wide: widthOf(g[0]), first: i === 0, lips: /[mbp]/.test(word[g.index - 1] ?? '') }));
    }
    if (list.length) out.push(list);
  }
  return out;
}

/**
 * From loudness (E, one value per step) and the share of hiss in each step (H), and the words.
 * Returns { step, open, wide }.
 */
function shape(E, H, text) {
  const n = E.length; const ref = Math.max(0.004, quantile(E, 0.95));
  const open = new Array(n).fill(0); const hiss = new Array(n).fill(false);
  for (let i = 0; i < n; i++) {
    const r = E[i] / ref; hiss[i] = r > 0.05 && H[i] > 0.25;
    let o = r < 0.06 ? 0 : clamp((r - 0.06) / 0.9) ** 0.8;       // a stressed syllable opens further than a passing one
    if (hiss[i]) o = clamp(o, 0.14, 0.24);                    // s, sh, f: teeth nearly together
    open[i] = o;
  }
  // He shuts quickly but not in one step, and one loud step does not fling his mouth open.
  for (let i = 1; i < n; i++) open[i] = Math.min(Math.max(open[i], open[i - 1] - 0.34), open[i - 1] + 0.55);

  // Stretches of speech between pauses (a pause is 120 ms shut).
  const segs = []; let start = -1; let last = -1;
  for (let i = 0; i < n; i++) {
    if (open[i] > 0.02) { if (start < 0) start = i; last = i; }
    else if (start >= 0 && i - last >= 6) { segs.push([start, last + 1]); start = -1; }
  }
  if (start >= 0) segs.push([start, last + 1]);

  // The words give the order of the vowels. When he pauses where the punctuation is, each stretch
  // gets its own phrase; otherwise the whole sentence is laid along all of the sound.
  const syl = syllablesOf(text); const wide = new Array(n).fill(0.5);
  const lay = (frames, list) => {
    if (!list.length || !frames.length) return;
    const total = frames.reduce((a, f) => a + open[f], 0) || 1; let cum = 0; let was = -1;
    for (const f of frames) {
      const k = Math.min(list.length - 1, Math.floor(((cum + open[f] / 2) / total) * list.length)); cum += open[f];
      wide[f] = list[k].wide;
      if (k !== was && list[k].lips && f > 0 && open[f - 1] < 0.4) { open[f - 1] = 0; if (f > 1 && open[f - 2] < 0.3) open[f - 2] = 0; }   // m, b, p: lips together first, where the sound agrees
      was = k;
    }
  };
  const framesOf = ([a, b]) => { const f = []; for (let i = a; i < b; i++) f.push(i); return f; };
  if (segs.length === syl.length) segs.forEach((s, i) => lay(framesOf(s), syl[i]));
  else lay(segs.flatMap(framesOf), syl.flat());
  // One vowel flows into the next.
  const smooth = wide.slice();
  for (let i = 0; i < n; i++) { let s = 0, c = 0; for (let j = Math.max(0, i - 2); j <= Math.min(n - 1, i + 2); j++) { s += wide[j]; c++; } smooth[i] = s / c; }
  for (let i = 0; i < n; i++) if (hiss[i]) smooth[i] = 0.45 + 0.5 * smooth[i];   // a hiss pulls the lips wider, from wherever they were
  return { step: STEP_MS, open: digits(open), wide: digits(smooth) };
}

/** A band of the sound around `f0` Hz (a plain two-pole filter). */
function band(x, rate, f0, q) {
  const w = (2 * Math.PI * Math.min(f0, rate * 0.45)) / rate, a = Math.sin(w) / (2 * q), c = Math.cos(w);
  const b0 = a, a0 = 1 + a, a1 = -2 * c, a2 = 1 - a; const y = new Float32Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) { const v = (b0 * x[i] - b0 * x2 - a1 * y1 - a2 * y2) / a0; x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v; }
  return y;
}

/** For speech about to be played: `pcm` is 16-bit sound, `text` the sentence it says. */
export function mouthTrack(pcm, rate, channels, text) {
  const n = Math.floor(pcm.length / (2 * channels)); if (n < rate * 0.05) return null;
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) { let v = 0; for (let c = 0; c < channels; c++) v += pcm.readInt16LE((i * channels + c) * 2); x[i] = v / (32768 * channels); }
  const hi = band(x, rate, 6000, 0.9);
  const hop = Math.round((rate * STEP_MS) / 1000), win = Math.round(hop * 1.5); const E = [], H = [];
  for (let s = 0; s < n; s += hop) {
    let e = 0, h = 0; const end = Math.min(n, s + win);
    for (let i = s; i < end; i++) { e += x[i] * x[i]; h += hi[i] * hi[i]; }
    E.push(Math.sqrt(e / Math.max(1, end - s))); H.push(e > 0 ? h / e : 0);
  }
  return shape(E, H, text);
}

/** For a recorded scenario, where there is no sound: the same shapes, timed from the words alone. */
export function mouthTrackFromText(text, durationMs) {
  const n = Math.max(1, Math.round(durationMs / STEP_MS)); const E = new Array(n).fill(0), H = new Array(n).fill(0);
  const syl = syllablesOf(text); const total = syl.reduce((a, p) => a + p.length, 0);
  if (!total) { for (let i = 2; i < n - 2; i++) E[i] = 0.5 + 0.5 * Math.abs(Math.sin(i / 4.2)); return shape(E, H, text); }
  const pause = syl.length > 1 ? Math.min(10, Math.max(6, Math.floor((n * 0.14) / (syl.length - 1)))) : 0;
  const per = Math.max(3, (n - pause * (syl.length - 1) - 4) / total);
  let t = 2;
  for (const phrase of syl) {
    for (const s of phrase) {
      const len = per * (s.first ? 1.08 : 0.94);
      for (let k = 0; k < len; k++) {
        const u = k / len; const env = u < 0.22 ? 0.25 + 0.75 * (u / 0.22) : u < 0.6 ? 1 : 1 - ((u - 0.6) / 0.4) * 0.8;
        const i = Math.floor(t + k); if (i < n) E[i] = Math.max(E[i], env * (s.first ? 1 : 0.78) * (s.wide < 0.3 ? 0.86 : 1));
      }
      if (s.first) { const i = Math.floor(t); if (i < n) E[i] *= 0.25; }             // a word starts from nearly shut
      if (s.lips) { const i = Math.floor(t); if (i < n) E[i] = 0; if (i > 0) E[i - 1] = 0; }
      t += len;
    }
    t += pause;
  }
  return shape(E, H, text);
}
