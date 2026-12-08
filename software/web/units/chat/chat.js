// Talking to him from the screen: the reading column, the field, and the cards that need the owner.
import { block } from '../../core/glyphs.js';

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
// What he heard waits long enough to be read before it goes: 2.5 s, longer for a longer request (4.5 s at most), and
// not at all while a finger is on the card.
const heardHold = (text) => Math.min(4500, 2500 + Math.max(0, String(text ?? '').length - 40) * 30);
const TAKE_BACK_MS = 1500;   // a tapped answer waits this long before it is sent

/** Safe, small formatting: paragraphs, list items, bold and inline code. Never innerHTML. */
function inline(parent, text) {
  const re = /(\*\*([^*]+)\*\*|`([^`]+)`)/g; let last = 0; let m;
  while ((m = re.exec(text))) {
    if (m.index > last) parent.append(text.slice(last, m.index));
    if (m[2] !== undefined) parent.append(el('strong', null, m[2])); else parent.append(el('code', null, m[3]));
    last = m.index + m[0].length;
  }
  if (last < text.length) parent.append(text.slice(last));
}
function renderBlock(text) {
  const lines = text.split('\n').filter(l => l.trim());
  const p = el('p');
  for (const raw of lines) {
    const line = raw.replace(/^\s{0,3}#{1,6}\s+/, '');
    const item = /^\s*(?:[-*•]|\d+[.)])\s+(.*)$/.exec(line);
    if (item) { const s = el('span', 'item'); inline(s, item[1]); p.append(s); }
    else { if (p.childNodes.length && !(p.lastChild.classList?.contains('item'))) p.append(' '); const s = /^\s{0,3}#{1,6}\s+/.test(raw) ? el('strong') : document.createDocumentFragment(); inline(s, line); p.append(s); }
  }
  return p;
}
/** Renders text into a node, redoing only the last paragraph when the text has simply grown. */
function fill(node, text) {
  const blocks = text.split(/\n{2,}/).filter(b => b.trim());
  const prev = node._blocks ?? [];
  let same = 0; while (same < prev.length - 1 && same < blocks.length && prev[same] === blocks[same]) same++;
  while (node.childNodes.length > same) node.lastChild.remove();
  for (let i = same; i < blocks.length; i++) node.append(renderBlock(blocks[i]));
  node._blocks = blocks;
}

export function mountChat({ reading, composer, card, store, ui }) {
  // ---- reading column ----
  let shown = []; let live = null; let pinned = true;
  // The writing follows the reply only while it is left at its end. A finger on it holds it (even a small drag must
  // move it), and it stays where it is left; it follows again when you return to the end or a new exchange begins.
  let held = false; const atEnd = () => reading.scrollHeight - reading.scrollTop - reading.clientHeight < 12;
  reading.addEventListener('scroll', () => { if (!held) pinned = atEnd(); ui.touch(); }, { passive: true });
  let heldFrom = 0; let heldAtEnd = false;
  for (const ev of ['touchstart', 'pointerdown']) reading.addEventListener(ev, () => { if (held) return; held = true; heldAtEnd = pinned || atEnd(); heldFrom = reading.scrollTop; pinned = false; }, { passive: true });
  // Let go: a touch that did not move it leaves it following as before; a drag leaves it where it was put (after the glide has had a moment).
  for (const ev of ['touchend', 'touchcancel', 'pointerup', 'pointercancel']) addEventListener(ev, () => { if (!held) return; held = false; if (heldAtEnd && Math.abs(reading.scrollTop - heldFrom) < 4) pinned = true; else setTimeout(() => { if (!held) pinned = atEnd(); }, 350); }, { passive: true });
  reading.addEventListener('wheel', () => { pinned = false; setTimeout(() => { pinned = atEnd(); }, 200); }, { passive: true });
  const stick = () => { if (pinned) reading.scrollTop = reading.scrollHeight; };
  // A mark at the edge of the writing: where you are in it, when there is more than fits. Drawn by hand so it is his, not the browser's.
  const mark = el('i'); mark.id = 'reading-mark'; reading.parentNode.append(mark);
  const placeMark = () => {
    const more = reading.scrollHeight - reading.clientHeight; const on = more > 24 && !reading.classList.contains('off');
    if (!on) { if (mark.style.opacity !== '0') mark.style.opacity = '0'; return; }
    const b = reading.getBoundingClientRect(); const track = b.height - 56; const h = Math.max(28, Math.round(track * (reading.clientHeight / reading.scrollHeight)));
    mark.style.cssText = `opacity:1;left:${Math.round(b.right + 6)}px;top:${Math.round(b.top + 28 + (track - h) * (reading.scrollTop / more))}px;height:${h}px`;
  };

  function renderMessages(s) {
    const msgs = s.messages.slice(-60);
    const key = (m) => `${m.id}:${m.text.length}:${m.state}`;   // (a request stops waiting its turn when its run starts)
    // Rebuild only when the list is not simply the old one plus more.
    const prefix = shown.length <= msgs.length && shown.every((k, i) => k === key(msgs[i]));
    if (!prefix) { reading.replaceChildren(); shown = []; live = null; }
    for (let i = shown.length; i < msgs.length; i++) {
      const m = msgs[i];
      if (live) { live.remove(); live = null; }
      if (m.role === 'user') reading.append(el('div', `you${m.picture ? ' pictured' : ''}${m.state === 'queued' ? ' queued' : m.state === 'error' ? ' failed' : ''}`, m.text));
      else { const d = el('div', `him${m.state === 'aborted' ? ' cut' : m.state === 'error' ? ' failed' : ''}`); fill(d, m.text); reading.append(d); }
      shown.push(key(m));
    }
    // The reply as it arrives.
    if (s.reply.text) {
      if (!live) live = el('div', 'him');
      // the answer being written keeps its place, before anything sent while he was writing it
      const turn = msgs.findIndex(m => m.id === s.run?.userId);
      const qi = turn >= 0 ? msgs.findIndex((m, i) => i > turn && m.role === 'user' && !m.answer) : -1; const before = qi >= 0 ? reading.children[qi] : null;
      if (before && before !== live) { if (live.nextSibling !== before) reading.insertBefore(live, before); } else if (!before && live !== reading.lastChild) reading.append(live);
      fill(live, s.reply.text);
    }
    else if (live) { live.remove(); live = null; }
    stick();
  }

  // ---- the field ----
  const field = el('textarea'); field.rows = 1; field.placeholder = 'Say something'; field.setAttribute('aria-label', 'Message'); field.enterKeyHint = 'send'; field.autocapitalize = 'sentences';
  const sendBtn = block({ label: 'Send', icon: 'send', className: 'send' }); const closeBtn = block({ label: 'Put the field away', icon: 'down', className: 'quiet' });   // not the cross: that one closes him
  composer.append(field, sendBtn, closeBtn);
  let answerMode = null;   // { id, questionId, opened } when the field is answering a question (`opened`: the field was opened for it)
  let stash = '';          // a draft set aside while the field is used for an answer
  let ownKeys = false; let grown = ''; let tall = false; let wasBlank = null;
  // The field wraps and grows upward to three lines; after that it scrolls inside itself, fading at the top.
  function grow() {
    field.style.height = 'auto';
    const cs = getComputedStyle(field); const full = field.scrollHeight; const max = Math.round(parseFloat(cs.lineHeight) * 3 + parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom));
    field.style.height = `${Math.min(full, max)}px`;
    if (full > max && (field.selectionEnd ?? 0) >= field.value.length) field.scrollTop = field.scrollHeight;
    field.classList.toggle('over', field.scrollTop > 2); tall = field.offsetHeight > parseFloat(cs.minHeight) + 4;
  }
  const endAnswer = () => { const a = answerMode; answerMode = null; field.placeholder = 'Say something'; field.value = stash; stash = ''; cardKey = null; return a; };
  async function submit() {
    const text = field.value.replace(/\s+/g, ' ').trim(); if (!text) return;
    field.value = '';
    if (answerMode) { const a = endAnswer(); if (a.opened) api.close(); await store.command('answer', { questionId: a.id, answers: { [a.questionId]: [text] }, text }); }
    else { pinned = true; if (ownKeys) api.close(); await store.command('send', { text }); }   // sent from his keys: they and the field leave, and he comes back to full size for the answer
    ui.touch();
  }
  field.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); } else if (e.key === 'Escape') { e.stopPropagation(); api.close(); } });
  field.addEventListener('input', () => ui.touch());
  field.addEventListener('scroll', () => field.classList.toggle('over', field.scrollTop > 2), { passive: true });
  sendBtn.addEventListener('click', () => { submit(); field.focus(); });
  closeBtn.addEventListener('click', () => api.close());

  // ---- cards ----
  let heardHeld = false; let heardPaused = 0; let heardLastNow = 0;
  card.addEventListener('pointerdown', () => { heardHeld = true; }, { passive: true });
  for (const ev of ['pointerup', 'pointercancel']) addEventListener(ev, () => { heardHeld = false; }, { passive: true });   // a finger on the card holds what he heard
  let cardKey = null; let heardSent = new Set(); let timerBar = null; let heardFor = null; let collected = {}; let said = [];
  function renderCard(s, scene, now) {
    const c = scene.card;
    if (answerMode && !(c?.kind === 'question' && c.question.id === answerMode.id)) { const a = endAnswer(); if (a.opened) api.close(); }   // the question went away while it was being answered
    if (!c) { if (cardKey !== null) { cardKey = null; card.replaceChildren(); timerBar = null; heardFor = null; } return; }
    if (c.kind === 'heard') {
      if (heardHeld) heardPaused += now - (heardLastNow || now); heardLastNow = now;
      const left = Math.max(0, 1 - (now - c.since - heardPaused) / heardHold(c.text));
      if (cardKey !== `heard:${c.id}`) {
        cardKey = `heard:${c.id}`; heardFor = c; heardPaused = 0; heardLastNow = 0;
        const slab = el('div', 'slab calm'); const t = el('div', 'timer'); timerBar = el('i'); t.append(timerBar);
        const row = el('div', 'row'); const cancel = block({ label: 'Do not send', text: 'Cancel', className: 'quiet' }); const edit = block({ label: 'Change it before sending', text: 'Change', className: 'quiet' });
        cancel.addEventListener('click', () => { heardSent.add(c.id); store.command('voice-cancel'); });
        edit.addEventListener('click', () => { heardSent.add(c.id); store.command('voice-cancel'); api.open(c.text); });
        row.append(cancel, edit); slab.append(el('h2', null, c.withPicture ? 'I heard, about the picture' : 'I heard'), el('div', 'heard', c.text), t, row); card.replaceChildren(slab);
      }
      if (timerBar) timerBar.style.transform = `scaleX(${left.toFixed(3)})`;
      if (left <= 0 && !heardSent.has(c.id)) { heardSent.add(c.id); pinned = true; store.command('send', { text: c.text, voiceId: c.id }); }   // once
      return;
    }
    if (c.kind === 'question') {
      const q = c.question; const idx = q.items.findIndex(i => !(i.questionId in collected)); const item = q.items[Math.max(0, idx)];
      const typing = Boolean(answerMode);   // you chose to type the answer: the card steps back to the question alone
      const k = `q:${q.id}:${item?.questionId}:${typing}`;
      if (cardKey === k) return; cardKey = k;
      if (!item) return;
      const slab = el('div', `slab${typing ? ' brief' : ''}`); const choices = el('div', 'choices');
      if (typing) { slab.append(el('h2', null, 'He is asking'), el('div', 'q', item.question)); card.replaceChildren(slab); return; }
      const answer = async (value, label) => {
        collected[item.questionId] = [value]; said.push(label ?? String(value));
        if (q.items.every(i => i.questionId in collected)) { const answers = collected; collected = {}; const text = said.join(', '); said = []; await store.command('answer', { questionId: q.id, answers, text }); }
        else { cardKey = null; }
        ui.touch();
      };
      // The choice lights and the others dim; a bar runs out and it is sent. Until then a second touch takes it back,
      // and a touch on another choice picks that one instead.
      let picked = null; let going = null;
      const unpick = () => { clearTimeout(going); going = null; if (picked) picked.classList.remove('chosen'); picked = null; slab.classList.remove('picked'); };
      for (const o of item.options) {
        const b = block({ label: o.label, text: o.label }); b.append(el('i', 'run'));   // the bar that runs out along the chosen answer
        b.addEventListener('click', () => {
          const again = picked === b; unpick(); if (again) return;
          picked = b; b.classList.add('chosen'); void slab.offsetWidth; slab.classList.add('picked');
          going = setTimeout(() => { going = null; answer(o.value, o.label); }, TAKE_BACK_MS);
        });
        choices.append(b);
      }
      if (item.allowOther || !item.options.length) { const b = block({ label: 'Type a different answer', text: 'Something else', className: 'quiet' }); b.addEventListener('click', () => { stash = field.value; answerMode = { id: q.id, questionId: item.questionId, opened: !ui.composing() }; field.placeholder = 'Your answer'; api.open(''); }); choices.append(b); }
      const h2 = el('h2'); h2.append(el('span', 'label', c.more > 0 ? `He is asking (1 of ${c.more + 1})` : 'He is asking'), el('span', 'take', 'Touch again to undo'));
      slab.append(h2, el('div', 'q', item.question), choices); card.replaceChildren(slab);
      return;
    }
    if (c.kind === 'look') {
      const k = `look:${c.look.status}:${c.look.id}`; if (cardKey === k) return; cardKey = k;
      const slab = el('div', 'slab calm'); const away = block({ label: 'Put the picture away', text: 'Put it away' });
      away.addEventListener('click', () => { store.command('look-cancel'); ui.touch(); });
      if (c.look.status === 'taking') slab.append(el('h2', null, 'Taking a look'));
      else if (c.look.status === 'failed') { const row = el('div', 'row'); row.append(away); slab.append(el('h2', null, 'I could not see'), el('div', 'q', 'The camera did not answer.'), row); }
      else {
        const pic = el('img', 'seen'); pic.alt = 'What he sees'; pic.src = `/api/look/${c.look.id}.jpg`; if (c.look.width) { pic.width = c.look.width; pic.height = c.look.height; }
        const ask = block({ label: 'Ask him what he sees', text: 'What do you see?' });
        ask.addEventListener('click', () => { pinned = true; store.command('send', { text: 'What do you see?' }); ui.touch(); });
        const row = el('div', 'row stack'); row.append(ask, away);
        slab.append(el('h2', null, 'This is what I see'), pic, el('p', 'small', 'Tap me and ask about it, or:'), row);
      }
      card.replaceChildren(slab); return;
    }
    if (c.kind === 'pairing') {
      const k = `pair:${c.requestId}`; if (cardKey === k) return; cardKey = k;
      const slab = el('div', 'slab');
      const cmd = el('div', 'mono'); cmd.append(el('span', null, 'openclaw devices approve'), ' ', el('span', null, c.requestId ?? ''));   // the command breaks before the long number, never inside a word
      slab.append(el('h2', null, 'First meeting'), el('div', 'q', 'Approve me on the gateway:'), cmd, el('p', 'small', 'I keep asking until you do. Nothing else is needed here.'));
      card.replaceChildren(slab); return;
    }
    if (c.kind === 'approval') {
      const k = `appr:${c.approval.id}`; if (cardKey === k) return; cardKey = k;
      const slab = el('div', 'slab');
      // Plain words first, then the exact thing in a quieter voice that breaks only at spaces (so 2025-* stays whole).
      // "Waiting for your say-so" is said once, under him, not here as well.
      const what = el('div', 'cmd'); String(c.approval.title).slice(0, 220).split(/(\s+)/).forEach(t => what.append(/^\s+$/.test(t) ? ' ' : el('span', null, t)));
      slab.append(el('h2', null, c.more > 0 ? `Before he goes on (1 of ${c.more + 1})` : 'Before he goes on'), el('div', 'q', c.approval.kind === 'exec' ? 'He wants to run this on the gateway:' : 'He wants to do this:'), what, el('p', 'small', 'Allow or refuse it on the gateway.'));
      card.replaceChildren(slab);
    }
  }

  const api = {
    update(s, scene, now) {
      if (s) renderMessages(s); renderCard(s, scene, now); placeMark();
      const gk = `${field.value.length}:${field.clientWidth}:${innerWidth}`; if (gk !== grown) { grown = gk; grow(); }
      const blank = field.value.trim() === ''; if (blank !== wasBlank) { wasBlank = blank; composer.classList.toggle('blank', blank); document.getElementById('keys')?.classList.toggle('blank', blank); }   // nothing to send: Send is dim
    },
    open(text) { ui.setComposer(true); if (text !== undefined) field.value = text; requestAnimationFrame(() => { field.focus(); field.setSelectionRange(field.value.length, field.value.length); }); },
    close() { if (answerMode) endAnswer(); field.blur(); ui.setComposer(false); },
    /** Puts text in at the caret (at the end when the field is not in use yet): the key that opens the field is not lost. */
    insert(text) { if (document.activeElement === field) { const a = field.selectionStart ?? field.value.length, b = field.selectionEnd ?? a; field.setRangeText(text, a, b, 'end'); } else field.value += text; field.dispatchEvent(new Event('input', { bubbles: true })); },
    get focused() { return document.activeElement === field; },
    get answering() { return Boolean(answerMode); },
    get draft() { return field.value.trim() !== ''; },          // something written and not sent
    get tall() { return tall; },                                // the draft runs past one line
    field, submit,
    /** With his own keyboard in use the desktop's one is not asked for, and its Send is the only Send. */
    ownKeys(on) { const want = on ? 'none' : 'text'; if (field.inputMode !== want) field.inputMode = want; if (on !== ownKeys) { ownKeys = on; composer.classList.toggle('own', on); } },
  };
  return api;
}
