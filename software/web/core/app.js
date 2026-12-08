// Puts it together. The glass is his alone: the visor holds only his face. Everything else lives
// in the dark around it, each thing in a place kept for it: beside him in landscape, above and
// below him in portrait. At rest he fills the screen; when there is something to show he pulls
// back to make room, so nothing ever covers him.
import { FACE, HIM, visorPath } from './geometry.js';
import { block } from './glyphs.js';
import { Clock, Spring, SPRINGS } from './spring.js';
import { Store } from './store.js';
import { faceFor, sceneFor } from './view.js';
import { mountActivity, mountFeed, mountStrip } from '../units/activity/activity.js';
import { mountHouse, mountTimers } from '../units/activity/house.js';
import { mountWatch } from '../units/activity/watch.js';
import { mountChat } from '../units/chat/chat.js';
import { KEYS_HEIGHT, mountKeys } from '../units/chat/keys.js';
import { Face } from '../units/face/face.js';
import { mountTasks } from '../units/tasks/tasks.js';
import { mountCaptions } from '../units/voice/captions.js';
import { mountVoice } from '../units/voice/voice.js';

const NS = 'http://www.w3.org/2000/svg';
const q = new URLSearchParams(location.search);
const reduced = q.get('reduced') === '1' || matchMedia('(prefers-reduced-motion: reduce)').matches;
const debug = q.has('debug');
if (reduced) document.documentElement.classList.add('reduced');
const $ = (id) => document.getElementById(id);
const svg = $('glass');
const mk = (n, a = {}) => { const e = document.createElementNS(NS, n); for (const k in a) e.setAttribute(k, a[k]); svg.appendChild(e); return e; };
const glassPath = mk('path', { fill: '#016afa' });
const face = new Face(svg, { reducedMotion: reduced });
const dimPath = mk('path', { class: 'dim' });
const ring = mk('path', { class: 'ring' });

const store = new Store();
const SLEEP_MS = 10 * 60000; const OSK = KEYS_HEIGHT;   // room for his own keyboard when no real one is connected
const local = { composer: false, reading: false, awakeAt: Date.now(), dismissedRead: 0, tappedAt: 0 };
let wasAsleep = false;
const ui = {
  touch() { local.awakeAt = Date.now(); },
  setComposer(open) { local.composer = open; ui.touch(); },
  asleep() { return wasAsleep; },
  composing() { return local.composer; },
  noteMute() { local.mutedAt = store.now(); },
};

const you = $('you'), caption = $('caption'), said = $('said'), feed = $('feed'), strip = $('strip'), houseIn = $('house-in'), houseOut = $('house-out'), timersEl = $('timers'), tracker = $('tracker'), card = $('card'), reading = $('reading'), composer = $('composer'), tools = $('tools'), senses = $('senses'), faceButton = $('touch-face'), stop = $('stop');
const chat = mountChat({ reading, composer, card, store, ui });
const status = mountActivity(caption, { onRetry: (text) => { store.command('send', { text }); ui.touch(); } });
const feedView = mountFeed(feed);
const stripView = mountStrip(strip);
const house = mountHouse(houseIn, houseOut);
const timers = mountTimers(timersEl, store, ui);
const trail = $('trail'); const watchEl = $('watch'); const watch = mountWatch(watchEl, store, ui);
const keysEl = $('keys'); const keyboard = mountKeys(keysEl, { field: chat.field, onSend: () => chat.submit(), ui });
const captions = mountCaptions(said);
const tasks = mountTasks(tracker);
const leave = block({ label: 'Close him and go back to the desktop', icon: 'close', className: 'zone' }); leave.id = 'leave'; $('stage').append(leave);
const readBtn = block({ label: 'Show the conversation in writing', icon: 'read' });
const keys = block({ label: 'Type to him', icon: 'keyboard' });
tools.append(readBtn, keys);
const voice = mountVoice({ faceButton, controls: senses, store, ui });
leave.addEventListener('click', () => { fetch('/api/close-window', { method: 'POST' }).catch(() => {}); });
readBtn.addEventListener('click', () => { local.reading = !local.reading; if (!local.reading) local.dismissedRead = Date.now(); ui.touch(); });
keys.addEventListener('click', () => { if (local.composer) chat.close(); else chat.open(); });
{ const sq = document.createElement('i'); sq.className = 'sq'; const t = document.createElement('span'); t.textContent = 'Stop'; stop.append(sq, t); stop.setAttribute('aria-label', 'Stop him'); }
stop.addEventListener('click', () => { store.command('abort'); store.command('hush'); ui.touch(); });
faceButton.addEventListener('pointerdown', () => { face.press(true); const up = () => { face.press(false); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); }; addEventListener('pointerup', up); addEventListener('pointercancel', up); }, { passive: true });
addEventListener('pointerdown', (e) => { ui.touch(); local.tappedAt = store.now(); const b = e.target.closest?.('.block'); if (b) { b.classList.add('down'); const up = () => { b.classList.remove('down'); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); }; addEventListener('pointerup', up); addEventListener('pointercancel', up); } }, { passive: true });   // a control answers the finger the moment it lands
// A touch screen has no pointer to show. A mouse gets its arrow while it moves, and for a moment after.
{ const root = document.documentElement; let t = null; root.classList.add('nocursor'); let at = '';
  addEventListener('pointermove', (e) => { const here = `${e.screenX},${e.screenY}`; if (e.pointerType !== 'mouse' || here === at) return; at = here;   // the browser also reports a 'move' when the page changes under a still pointer
    root.classList.remove('nocursor'); clearTimeout(t); t = setTimeout(() => root.classList.add('nocursor'), 2500); }, { passive: true }); }
addEventListener('keydown', (e) => {
  ui.touch();
  const letter = e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && (e.key !== ' ' || local.composer);
  // A key pressed while the field is not in use opens it, and the key itself lands in it: nothing typed is thrown away.
  if (letter && document.activeElement !== chat.field) { e.preventDefault(); if (!local.composer) chat.open(); chat.insert(e.key); chat.field.focus(); }
  else if (e.key === 'Escape' && local.reading) { local.reading = false; local.dismissedRead = Date.now(); }
  else if (e.key === 'Escape' && !local.composer && store.state && (store.state.run || store.state.speech.status === 'speaking')) { store.command('abort'); store.command('hush'); }   // Escape is Stop when nothing else is open
});

/** Two lines at most, ended at a whole word with three dots, never part way through one. */
function fitWords(host, span, text, note) {
  const noteEl = host.querySelector('.note'); noteEl.textContent = note; span.textContent = text;
  const lh = parseFloat(getComputedStyle(host).lineHeight) || 30; const fits = () => host.scrollHeight <= lh * 2 + 3;
  if (fits()) return; let words = text.split(/\s+/);
  while (words.length > 1 && !fits()) { words = words.slice(0, -1); span.textContent = words.join(' ').replace(/[,.;:]$/, '') + '…'; }
  let t = span.textContent.replace(/…$/, ''); while (!fits() && t.length > 4) { t = t.slice(0, Math.floor(t.length * 0.9)); span.textContent = t + '…'; }   // one word longer than the line: cut it, never past the edge
}
const box = (el, r) => { el.style.left = `${Math.round(r.x)}px`; el.style.top = `${Math.round(r.y)}px`; el.style.width = r.w === undefined ? '' : `${Math.round(r.w)}px`; el.style.height = r.h === undefined ? '' : `${Math.round(r.h)}px`; };
const show = (el, on) => el.classList.toggle('off', !on);
const count = (el) => [...el.children].filter(c => !c.hidden).length;

// ---- his visor: always his true shape, and it moves on springs like everything else ----
const visor = { x: new Spring(0, ...SPRINGS.place), y: new Spring(0, ...SPRINGS.place), w: new Spring(100, ...SPRINGS.place), h: new Spring(100, ...SPRINGS.place), drawn: '', sized: '' };
function visorRect(W, H, scene, osk) {
  const mode = scene.mode; const R = HIM.ratio; const card = scene.card;
  if (W > H) {
    if (mode === 'rest' && !scene.timers.length) { const h = H - 48, w = h / R; return { x: (W - w) / 2, y: 24, w, h }; }                 // he fills the screen
    if (mode === 'talk' || mode === 'rest') {
      if (card?.kind === 'pairing' || card?.kind === 'heard') { const h = H - 336 - (scene.field ? 108 : 0), w = h / R; return { x: (W - w) / 2, y: 24, w, h }; }   // with the field open the card sits above it, so he makes room for both   // first meeting, and what he heard: the card lies under him, wide enough to read in a line or two                             // first meeting: its card lies under him, wide enough for the command
      const full = H - 204;                                                                                                               // room all round him (also at rest while a timer runs: it needs the corner)
      // He pulls back further for what needs more room: a card that needs you, a plan, the field under him.
      const h = scene.field ? full - 112 : card?.tall || scene.room ? 521 : full; const w = h / R;   // one pulled-back size, so he does not change again when a card follows a plan
      return { x: (W - w) / 2, y: scene.field ? 88 : 88 + (full - h) / 2, w, h };
    }
    const w = osk || mode === 'watch' ? 230 : 330; return { x: (W - w) / 2, y: osk || mode === 'watch' ? 8 : 14, w, h: w * R };                            // small, above the writing
  }
  if (mode === 'read' || mode === 'type' || mode === 'watch') { const w = Math.round(W * (mode === 'watch' ? 0.52 : 0.6)); return { x: (W - w) / 2, y: 8, w, h: w * R }; }
  const w = mode === 'talk' && (scene.room || card?.tall) ? 440 : W - 28, h = w * R;   // with a plan under him he pulls back here too, for its rows
  return { x: (W - w) / 2, y: mode === 'talk' ? (card?.tall ? 66 : scene.room ? 146 : Math.round((H - h) * 0.42)) : Math.round((H - h) * 0.38), w, h };   // with nothing to list under him he sits lower, his words under him in the middle of the glass                 // in talk he rises: his words, and the plan, go under him
}

/** Where everything sits. Nothing is ever placed on the glass. One margin (24, or 16 on the narrow side) all round. */
function layout(W, H, scene, osk, nTools, nSenses, nTimers) {
  const land = W > H; const mode = scene.mode; const V = visorRect(W, H, scene, osk);
  const T = land ? 84 : 56; const g = land ? 12 : 11; const L = { land, V, T };
  const toolsW = nTools * T + (nTools - 1) * g, sensesW = Math.max(T, nSenses * T + (nSenses - 1) * g);
  L.face = { cx: V.x + V.w / 2 + FACE.offsetX * V.w, cy: V.y + V.h / 2 + FACE.offsetY * V.w, cell: HIM.pitch * V.w };
  const reads = mode === 'read' || mode === 'type';
  if (land) {
    const B = 24; const Hv = osk ? H - OSK.landscape : H;
    L.leave = { x: 12, y: 12 };
    L.timers = { x: 108, y: 14, w: Math.max(200, V.x - 108 - 14) };                  // timers: top left, beside the way out, in every view (they are yours, like the task under them)
    const underTimers = nTimers ? 14 + (timersEl.offsetHeight || nTimers * 68) + 12 : 0;
    L.tools = { x: B, y: H - T - B }; L.senses = { x: W - B - sensesW, y: H - T - B };
    L.stop = { x: W - B - sensesW, y: H - T - B - T - 48, w: sensesW };                // Stop: the right edge, a clear 4 mm above his senses (with his keys up: the right edge, level with the field)
    const colField = Math.min(940, W - 2 * (B + Math.max(toolsW, sensesW) + 24));
    if (mode === 'rest') {                                                             // the house, one readout each side of him
      L.houseIn = { x: B, y: Math.max(Math.round(H * 0.34), underTimers + 8), w: V.x - B - 20 };
      L.houseOut = { x: V.x + V.w + 20, y: Math.round(H * 0.34), w: W - B - (V.x + V.w + 20) };
    } else if (mode === 'talk') {
      const colW = Math.round(V.x - 54);
      L.you = { x: Math.min(V.x, (W - 620) / 2), y: V.y - 76, w: Math.max(V.w, 620) };   // above him: what you said
      L.below = { x: V.x - 36, y: V.y + V.h + 12, w: V.w + 72 };                       // below him: his words
      L.left = { x: B, y: 108, w: colW, h: H - 108 - (T + B + 24) };                   // beside him, left: the task
      const leftTop = Math.max(108, underTimers);
      L.left = { x: B, y: leftTop, w: colW, h: H - leftTop - (T + B + 24) };            // (lower when timers are showing above it)
      L.right = { x: W - B - colW, y: 96, w: colW, h: L.stop.y - 20 - 96 };            // beside him, right: what he is doing
      if (scene.card) L.card = scene.card.kind === 'pairing' ? { x: (W - 940) / 2, w: 940, bottom: B } : scene.card.kind === 'heard' ? { x: (W - 800) / 2, w: 800, bottom: scene.field ? B + T + 16 : B } : scene.card.side === 'left' ? { x: L.left.x, y: L.left.y, w: colW, max: L.left.h } : { x: L.right.x, y: 12, w: colW, max: L.stop.y - 12 - 12 };   // on his side the corner above is free, so a card there starts at the top
      if (scene.field) L.composer = { x: (W - colField) / 2, y: H - T - B, w: colField };   // typing on a real keyboard: the field under him, between the corner blocks
    } else if (mode === 'watch') {                                                     // a camera: the picture under him, as large as the screen allows between the corner blocks
      const top = V.y + V.h + 12; const bar = 42; const h = H - top - B - bar + 8;
      const w = Math.min(W - 2 * (B + Math.max(toolsW, sensesW) + 20), Math.round((h * 16) / 9)); L.watch = { x: (W - w) / 2, y: top, w, h: Math.round((w * 9) / 16) + bar };
    } else if (reads) {
      const colW = colField; const colX = (W - colW) / 2; const top = V.y + V.h + 8;
      L.strip = { x: colX, y: top, w: colW }; const text = top + 46;                   // one line under him: what he is doing
      if (mode === 'type') { const fy = Hv - T - (osk ? 10 : B); L.composer = { x: colX, y: fy, w: colW }; L.reading = { x: colX, y: text, w: colW, h: fy - 12 - text }; L.card = { x: colX, w: colW, bottom: H - fy + 12 }; }
      else { L.reading = { x: colX, y: text, w: colW, h: H - B - text }; L.card = { x: colX, w: colW, bottom: B }; }
      if (osk) {
        L.stop = { x: W - B - sensesW, y: L.composer.y, w: sensesW }; L.tools = null; L.senses = null;
        L.keys = { x: B - 3, y: H - OSK.landscape + 4, w: W - 2 * B + 6, h: OSK.landscape - 4 - 8 };
        const cx = V.x + V.w + 16; L.card = { x: cx, y: 12, w: colX + colW - cx, max: V.h };   // beside his small face, so the whole visor and the line under it stay in view
      }
    }
  } else {
    const side = 16; const Hv = osk ? H - OSK.portrait : H; const rowY = Hv - T - (osk ? 8 : 20); const stopW = 100;
    L.leave = { x: 4, y: 4 };
    L.timers = { x: 68, y: 4, w: W - 68 - side };                                    // timers: a row along the top
    L.tools = { x: side, y: rowY }; L.senses = { x: W - side - sensesW, y: rowY };
    L.stop = { x: (side + toolsW + W - side - sensesW) / 2 - stopW / 2, y: rowY, w: stopW };   // between them
    if (mode === 'rest') {                                                             // the house, above him
      const half = (W - side * 2) / 2;                                                 // on his own margins, under the way out, so both readouts line up with him and with the blocks below
      L.houseIn = { x: side, y: Math.max(64, V.y - 132), w: half - 8 }; L.houseOut = { x: side + half + 8, y: L.houseIn.y, w: half - 8 };   // just over his head (three lines and a gap), clear of the timers' row above
    } else if (mode === 'talk') {
      const y0 = V.y + V.h + 12;
      if (V.y > 120) L.right = { x: side, y: V.y - 10 - 76, w: W - side * 2, h: 76 };  // right over his head: the job in hand (room for two lines)
      L.you = { x: side, y: y0, w: W - side * 2 };                                     // below him: the conversation
      L.below = { x: side, y: y0 + 54, w: W - side * 2 };
      L.left = { x: side, y: y0 + 54 + 64, w: W - side * 2, h: rowY - 12 - (y0 + 118) };   // room for the line under him with a button in it (Ask again)   // under the conversation: the plan, with the steps either side of the one in hand
      const cardTop = y0 + (scene.card?.tall ? 94 : 0);
      L.card = scene.card?.tall ? { x: side, w: W - side * 2, y: cardTop, max: rowY - 28 - cardTop } : { x: side, w: W - side * 2, bottom: H - rowY + 28, max: rowY - 28 - cardTop };   // one that needs you sits right under the line saying so   // never taller than the room under him, and under his line when it is he who waits
      if (scene.field) { L.tools = null; L.senses = null; }
    } else if (mode === 'watch') {
      const w = W - side * 2; L.watch = { x: side, y: V.y + V.h + 14, w, h: Math.round((w * 9) / 16) + 34 };
    } else if (reads) {
      const y0 = V.y + V.h + 8; L.strip = { x: side, y: y0, w: W - side * 2 }; const text = y0 + 32;
      if (mode === 'type') { if (osk) L.keys = { x: 0, y: H - OSK.portrait + 4, w: W, h: 240 }; L.tools = null; L.senses = null; L.reading = { x: side, y: text, w: W - side * 2, h: rowY - 12 - text }; L.card = { x: side, w: W - side * 2, bottom: H - rowY + 12 }; }
      else { L.reading = { x: side, y: text, w: W - side * 2, h: rowY - 12 - text }; L.card = { x: side, w: W - side * 2, bottom: H - rowY + 12 }; }
    }
    // With the field open it has the bottom row, and Stop keeps its row: at the left end, the field beside it.
    if (mode === 'type' || scene.field) { const sw = scene.stop ? stopW + g : 0; L.stop = { x: side, y: rowY, w: stopW }; L.composer = { x: side + sw, y: rowY, w: W - side * 2 - sw }; }
  }
  return L;
}

let cache = { key: '', L: null }; let lastSize = ''; let replyLen = 0; let spoken = null; let workGoneAt = 0; let lostAt = 0; let lastCard = ''; let planDone = null; let roomUntil = 0; let failedSeen = 0; let speakingNow = false; let spokeEndedAt = 0;
const clock = new Clock();
function frame(nowPerf) {
  const now = store.now();
  // Lost touch with his own program on the Pi (it restarts in a moment): keep what was on screen and say so, with a clock.
  if (!store.linked && store.state && !lostAt) lostAt = now; if (store.linked) lostAt = 0;
  const s = store.displayState(lostAt);
  const W = innerWidth, H = innerHeight; const land = W > H;
  document.documentElement.classList.toggle('tall', !land);
  const busy = Boolean(s?.run) || (s && s.voice.status !== 'off') || s?.speech.status === 'speaking' || Boolean(s?.questions.length) || Boolean(s?.home?.timers?.some(t => t.state === 'done'));   // a timer that has run out keeps him awake until it is seen
  if (busy) ui.touch();
  const osk = local.composer && Boolean(s) && !s.device.keyboard && q.get('keyboard') !== '1';   // his own keyboard is up: typing, and no real keyboard connected
  if (s) { if (s.speech.status === 'speaking' || s.speech.status === 'paused') speakingNow = true; else if (speakingNow) { speakingNow = false; spokeEndedAt = now; } }
  const view = { spokeEndedAt, mutedAt: local.mutedAt, thoughts: q.get('thoughts') === '1', typing: local.composer, ownKeys: osk, longDraft: chat.tall, reading: local.reading, dismissedRead: now - local.dismissedRead < 60000 && local.dismissedRead > 0, touchedAt: local.tappedAt, asleep: !busy && !local.composer && !local.reading && Date.now() - local.awakeAt > SLEEP_MS };
  wasAsleep = view.asleep;
  const scene = sceneFor(lostAt ? store.state : s, view, lostAt || now);
  if (lostAt) {
    // Keep the last question, draft and task layout while the bridge reconnects.
    const notice = { tone: 'wait', text: 'Reconnecting to Astro', seconds: Math.floor((now - lostAt) / 1000) };
    if (scene.mode === 'watch' || scene.mode === 'rest') scene.mode = 'talk';
    scene.watch = scene.house = scene.card = null;
    scene.stop = false;
    if (scene.mode === 'talk') scene.below = notice;
    else scene.strip = notice;
  }
  const w0 = scene.work; const planOpen = scene.mode === 'talk' && Boolean(w0) && ((Boolean(w0.plan) && w0.plan.done < w0.plan.total) || Boolean(w0.job || w0.just || w0.before?.length));   // a plan with steps to do, or jobs to list, takes room; a finished plan alone folds to its count
  if (planOpen) roomUntil = nowPerf + 340; scene.room = planOpen || nowPerf < roomUntil;                                   // held a moment after it goes: the plan fades at its own width, then he grows
  const [fs, fo] = faceFor(s, view, now);
  if (fs === 'working') fo.look = land ? [1.9, 0.2] : [0, -1.4];       // toward where his work is listed
  if (fs === 'asking') fo.look = land && !(scene.mode === 'type' && !osk) ? [1.9, 0.2] : [0, 1.5];   // toward the card that holds what he is waiting for
  // His keyboard gives way to anything new that needs you (a question with its choices needs the room); a draft is kept.
  const cardId = scene.card ? `${scene.card.kind}:${scene.card.id ?? scene.card.question?.id ?? scene.card.approval?.id ?? ''}` : '';
  if (cardId !== lastCard) { lastCard = cardId; if (cardId && osk && !chat.answering) chat.close(); }
  const stepsDone = scene.work?.plan?.done ?? null;                    // a step finished: he marks it with a blink
  if (stepsDone !== null && planDone !== null && stepsDone > planDone) face.blink(nowPerf);
  planDone = stepsDone;

  // --- where things go (worked out again only when the arrangement changes) ---
  const nTools = count(tools), nSenses = count(senses); const nTimers = Math.min(3, scene.timers.length);
  const key = `${W}x${H}:${scene.mode}:${osk}:${scene.card ? `${scene.card.kind}${scene.card.side}${scene.card.tall}` : ''}:${scene.field}:${scene.stop}:${scene.room}:${nTools}:${nSenses}:${nTimers}:${Math.round(timersEl.offsetHeight / 8)}`;
  let resized = false;
  if (cache.key !== key) {
    const L = layout(W, H, scene, osk, nTools, nSenses, nTimers); const V = L.V;
    const first = lastSize !== `${W}x${H}`; lastSize = `${W}x${H}`; svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    for (const k of ['x', 'y', 'w', 'h']) { visor[k].set(V[k]); if (first || reduced) visor[k].jump(V[k]); }
    visor.drawn = ''; resized = first;
    cache = { key, L };
  }
  const L = cache.L;

  // --- him ---
  face.set(fs, fo, nowPerf); face.place(L.face, resized);                          // on a new screen size he is inside his visor in the same frame
  if (s?.voice.status === 'listening') face.level(s.voice.level); else if (s?.speech.status === 'speaking' && !s.speech.mouth) face.level(s.speech.level);   // loudness alone, from a bridge that sends no mouth track
  // What his mouth does for a sentence arrives once, with the moment its sound starts; from there he keeps time himself.
  const sp = s?.speech; const utter = sp?.status === 'speaking' && sp.mouth && sp.startedAt ? `${sp.startedAt}/${sp.measuredMouth ? 1 : 0}` : null;
  if (utter !== spoken) { spoken = utter; face.speak(utter ? sp.mouth : null, utter ? nowPerf + (sp.startedAt - store.now()) : 0); }
  // His mouth moves with real sound. Only when he has no voice (muted, or the speech service is away) does it move with the words as they arrive.
  if (s?.reply.streaming && s.reply.text.length !== replyLen) { replyLen = s.reply.text.length; if (!(s.speech.available && !s.speech.muted)) face.pulse(); }
  clock.advance(nowPerf, [...face.all, visor.x, visor.y, visor.w, visor.h]); face.render(nowPerf);
  const vd = `${visor.x.x.toFixed(1)},${visor.y.x.toFixed(1)},${visor.w.x.toFixed(1)},${visor.h.x.toFixed(1)}`;
  if (vd !== visor.drawn) {
    const sized = `${visor.w.x.toFixed(1)},${visor.h.x.toFixed(1)}`; const t = `translate(${visor.x.x.toFixed(1)} ${visor.y.x.toFixed(1)})`;
    if (sized !== visor.sized) { visor.sized = sized; const d = visorPath(visor.w.x, visor.h.x); for (const p of [glassPath, dimPath, ring]) p.setAttribute('d', d); }
    for (const p of [glassPath, dimPath, ring]) p.setAttribute('transform', t);
    visor.drawn = vd;
  }
  svg.classList.toggle('asleep', view.asleep);
  const lvl = s?.voice.status === 'listening' ? s.voice.level : 0;
  ring.style.opacity = s?.voice.status === 'listening' ? String(Math.min(1, 0.3 + lvl * 1.2)) : '0'; ring.setAttribute('stroke-width', (5 + lvl * 16).toFixed(1));

  // --- around him ---
  const talk = scene.mode === 'talk'; const rest = scene.mode === 'rest'; const reads = scene.mode === 'read' || scene.mode === 'type';
  // His words and yours keep their distance from the visor as it is drawn this frame, so nothing is ever written across him while he moves.
  const chin = visor.y.x + visor.h.x;
  if (L.you) box(you, { ...L.you, y: L.land ? visor.y.x - 76 : chin + 12 }); show(you, talk && Boolean(scene.above) && !view.asleep);
  const youKey = `${scene.above}|${scene.undone}|${scene.queued ?? 0}`;
  const youFit = `${youKey}|${Math.round(you.offsetWidth)}`;
  if (youFit !== you._text) { you._text = youFit; if (scene.above) { fitWords(you, you.querySelector('.text'), scene.above, scene.undone ? ` · ${scene.undone}` : scene.queued ? ` · then ${scene.queued === 1 ? 'your next one' : `${scene.queued} more`}` : ''); you.classList.toggle('undone', Boolean(scene.undone)); } }
  if (L.below) { const r = { ...L.below, y: chin + 12 + (L.land ? 0 : 54) }; box(caption, r); box(said, r); }
  const saying = captions(talk ? scene.below : null, now);
  const cardOn = Boolean(scene.card) && Boolean(L.card);
  // His work: the jobs and the plan arrive and leave together.
  const work = talk ? scene.work : null;
  // What he is doing now when no job runs goes in the job's own place (the card), from the moment the last job ends.
  const st0 = scene.work?.plan?.steps; const waitLine = work && !work.job && !work.stopped && s?.run ? (scene.below?.tone === 'wait' ? { text: scene.below.text, seconds: scene.below.seconds } : { text: st0?.length && st0.every(x => x.status === 'completed') ? 'Writing it up' : s.run.phase === 'waking' ? 'Waking the model' : 'Thinking it over', seconds: Math.floor((now - s.run.startedAt) / 1000) }) : null;
  if (work) { workGoneAt = 0; feedView(work, null, now); tasks({ plan: work.plan }); }   // the card shows jobs; what he is doing between them is said once, by the line under him else if (!workGoneAt) workGoneAt = nowPerf; else if (nowPerf - workGoneAt > 450) feedView(null);
  feed.classList.toggle('stopped', Boolean(work?.stopped)); tracker.classList.toggle('stopped', Boolean(work?.stopped)); trail.classList.toggle('stopped', Boolean(work?.stopped));
  // A job that fails: he winces, once.
  const failedNow = s ? s.activity.filter(a => a.isError).length : 0; if (failedNow > failedSeen && s?.run) face.wince(nowPerf); failedSeen = failedNow;
  // A column is placed only while it is on show: one that is leaving keeps the shape it had, so its words are never re-wrapped as they fade.
  const feedOn = Boolean(work) && Boolean(L.right) && Boolean(work.job || work.just || work.before.length) && !(L.land && cardOn && scene.card.side === 'right');
  // Portrait: the record of what he has done sits in the room under the conversation when there is no plan there.
  const pastHome = L.land ? feed : trail; if (feedView.past.parentNode !== pastHome) pastHome.append(feedView.past);
  const trailOn = !L.land && Boolean(work) && !work.plan && !cardOn && Boolean(L.left) && work.before.length > 0;
  const lineOn = status(talk && !saying ? scene.below : null, now, Boolean(scene.work?.job) && !lostAt);   // in landscape the card says it; in portrait the line under him says it too, the card being far above   // a job starting takes the place of the waiting line in the same frame
  show(said, talk && saying); show(caption, talk && !saying && lineOn);
  if (trailOn) box(trail, L.left); show(trail, trailOn);
  const planOn = Boolean(work?.plan) && Boolean(L.left) && !(cardOn && (!L.land || scene.card.side === 'left'));
  if (feedOn) box(feed, L.right); show(feed, feedOn);
  if (planOn) box(tracker, L.left); show(tracker, planOn);
  // When he is small, one line under him says what he is doing.
  if (L.strip) box(strip, L.strip); show(strip, reads && Boolean(L.strip) && stripView(reads ? scene.strip : null));
  // At rest, the house.
  if (L.watch) box(watchEl, L.watch); show(watchEl, watch(scene.mode === 'watch' && L.watch ? scene.watch : null));
  const [inOn, outOn] = house(scene.house);
  if (L.houseIn) { box(houseIn, L.houseIn); box(houseOut, L.houseOut); }
  show(houseIn, rest && inOn && Boolean(L.houseIn)); show(houseOut, rest && outOn && Boolean(L.houseOut));
  houseIn.classList.toggle('faint', view.asleep); houseOut.classList.toggle('faint', view.asleep);
  box(timersEl, L.timers); show(timersEl, timers(scene.timers.slice(0, 3), now) > 0); timersEl.classList.toggle('faint', view.asleep);
  const grow = L.composer ? Math.max(0, (composer.offsetHeight || L.T) - L.T) : 0;      // the field has grown upward by this much
  const readOn = reads && Boolean(L.reading) && L.reading.h - grow > 44;
  if (L.reading) box(reading, { ...L.reading, h: Math.max(0, L.reading.h - grow) }); show(reading, readOn);
  if (L.composer) box(composer, { x: L.composer.x, y: L.composer.y - grow, w: L.composer.w }); show(composer, (scene.mode === 'type' || scene.field) && Boolean(L.composer));
  if (L.keys) box(keysEl, L.keys); show(keysEl, keyboard(osk && scene.mode === 'type' && Boolean(L.keys))); chat.ownKeys(osk);
  if (L.card) { card.style.maxHeight = L.card.max ? `${Math.round(L.card.max)}px` : ''; card.style.left = `${Math.round(L.card.x)}px`; card.style.width = `${Math.round(L.card.w)}px`; card.style.top = L.card.y === undefined ? '' : `${Math.round(L.card.y)}px`; card.style.bottom = L.card.bottom === undefined ? '' : `${Math.round(L.card.bottom + grow)}px`; }
  show(card, cardOn);
  if (L.tools) box(tools, L.tools); show(tools, Boolean(L.tools)); tools.toggleAttribute('inert', !L.tools); tools.classList.toggle('faint', view.asleep);
  if (L.senses) box(senses, L.senses); show(senses, Boolean(L.senses)); senses.toggleAttribute('inert', !L.senses); senses.classList.toggle('faint', view.asleep);
  box(leave, L.leave); leave.classList.toggle('faint', view.asleep);
  box(stop, L.stop); stop.classList.toggle('off', !scene.stop); stop.toggleAttribute('inert', !scene.stop);
  chat.update(s, scene, now);
  if (readOn && cardOn && L.card.bottom !== undefined) reading.style.height = `${Math.max(60, L.reading.h - grow - card.offsetHeight - 14)}px`;
  readBtn.setAttribute('aria-pressed', String(scene.mode === 'read')); keys.setAttribute('aria-pressed', String(local.composer)); keys.classList.toggle('live', !local.composer && chat.draft);   // a small light: something written is waiting in the field
  box(faceButton, { x: L.V.x + L.V.w * 0.08, y: L.V.y + L.V.h * 0.06, w: L.V.w * 0.84, h: L.V.h * 0.88 });   // the whole visor is the button
  voice(s);
  if (debug) perf(nowPerf, s, fs, scene);
  requestAnimationFrame(frame);
}

// ?debug: frame times and the state name, for measuring on the real panel.
const samples = []; let lastT = null; let hud = null; let sentAt = 0; let seenRev = -1; const eventMs = [];
function perf(t, s, fs, scene) {
  // From something happening in the bridge to the frame that draws it (the glass shows it one refresh later).
  if (s && s.rev !== seenRev) { seenRev = s.rev; eventMs.push(Date.now() - store.born); if (eventMs.length > 400) eventMs.shift(); }
  if (lastT !== null) { samples.push(t - lastT); if (samples.length > 600) samples.shift(); } lastT = t;
  const stats = () => { const a = [...samples].sort((x, y) => x - y); const at = (p) => a[Math.min(a.length - 1, Math.floor(p * a.length))] ?? 0; return { n: a.length, fpsMedian: +(1000 / at(0.5)).toFixed(1), p95: +at(0.95).toFixed(1), worst: +(a[a.length - 1] ?? 0).toFixed(1), over33: a.filter(x => x > 33.4).length }; };
  window.__astro = { frames: samples, face: fs, mode: scene.mode, stats, store, eventMs };
  if (!hud) { hud = document.createElement('div'); hud.style.cssText = 'position:fixed;right:8px;top:4px;font:600 13px monospace;color:#fff;opacity:.6;pointer-events:none;z-index:9'; document.body.appendChild(hud); }
  if (samples.length % 25 === 0) { const st = stats(); hud.textContent = `${fs} · ${scene.mode} · ${st.fpsMedian} fps · worst ${st.worst} ms · >33ms ${st.over33}/${st.n}`; }
  if (t - sentAt > 2000) { sentAt = t; fetch('/api/perf', { method: 'POST', body: JSON.stringify({ at: Date.now(), face: fs, mode: scene.mode, phase: s?.run?.phase ?? 'idle', size: [innerWidth, innerHeight, devicePixelRatio], ...stats() }) }).catch(() => {}); }
}
// ?say=... (with a scenario): plays the caption of a spoken sentence without any sound, for looking at it.
if (q.get('say')) {
  let armed = false;
  store.subscribe(() => {
    if (armed) return; armed = true;
    store.command('local', { name: 'speech', data: { available: true } });
    const text = q.get('say');
    setTimeout(() => store.command('local', { name: 'speech', data: { status: 'speaking', available: true, text, level: 0.5, startedAt: store.now(), durationMs: Math.max(1800, text.length * 62) } }), Number(q.get('sayAt') ?? 1200));
  });
}
requestAnimationFrame(frame);
