// His own keyboard, for when no real one is connected. (The desktop's on-screen keyboard is drawn
// underneath a full-screen window, so it cannot be used here.) Keys are his blocks. A key answers
// the moment the finger lands; the field keeps the caret the whole time.
import { glyph } from '../../core/glyphs.js';

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const LETTERS = [['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'], ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l'], ['shift', 'z', 'x', 'c', 'v', 'b', 'n', 'm', 'back'], ['123', ',', 'space', '.', 'send']];
// Portrait: the panel is 68.6 mm across, so ten keys in a row cannot each be 7 mm. The top row has nine; P goes to the
// end of the third row, and Delete into the bottom row beside Send. Every key is then 7 mm or more.
const LETTERS_TALL = [['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o'], ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l'], ['shift', 'z', 'x', 'c', 'v', 'b', 'n', 'm', 'p'], ['123', ',', 'space', '.', 'back', 'send']];
const FIGURES_TALL = [['1', '2', '3', '4', '5', '6', '7', '8', '9'], ['0', '-', '/', ':', ';', '(', ')', '$', '@'], ['?', '!', '’', '"', '+', '=', '%', '&'], ['abc', ',', 'space', '.', 'back', 'send']];
const FIGURES = [['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'], ['-', '/', ':', ';', '(', ')', '$', '&', '@'], ['?', '!', '’', '"', '+', '=', '%', 'back'], ['abc', ',', 'space', '.', 'send']];
// Four rows. Each key answers over its whole pitch (no dead gaps): 90 px rows in landscape with an 84 px key drawn in each
// (7 mm), 60 px rows in portrait, where ten keys share all 523 px of the glass.
export const KEYS_HEIGHT = { landscape: 372, portrait: 250 };

export function mountKeys(root, { field, onSend, ui }) {
  let page = 'letters'; let shift = true; let repeat = null; let built = '';
  const sentenceStart = () => { const before = field.value.slice(0, field.selectionStart ?? field.value.length); return before.trim() === '' || /[.!?]\s+$/.test(before); };
  const type = (text) => { const a = field.selectionStart ?? field.value.length, b = field.selectionEnd ?? a; field.setRangeText(text, a, b, 'end'); field.dispatchEvent(new Event('input', { bubbles: true })); };
  const erase = () => { const a = field.selectionStart ?? field.value.length, b = field.selectionEnd ?? a; if (a !== b) field.setRangeText('', a, b, 'end'); else if (a > 0) field.setRangeText('', a - 1, a, 'end'); field.dispatchEvent(new Event('input', { bubbles: true })); };
  function build() {
    const tall = innerHeight > innerWidth; const key = `${page}:${shift}:${tall}`; if (key === built) return; built = key;
    const rows = page === 'letters' ? (tall ? LETTERS_TALL : LETTERS) : (tall ? FIGURES_TALL : FIGURES);
    root.replaceChildren(...rows.map((keys) => {
      const row = el('div', 'row');
      for (const k of keys) {
        const b = el('button', 'key'); b.type = 'button'; b.dataset.key = k; const cap = el('span', 'cap'); b.append(cap);   // the button is the whole pitch; the cap is what is drawn
        if (k === 'shift') { b.classList.add('wide', 'tool'); b.setAttribute('aria-label', 'Capital letter'); b.setAttribute('aria-pressed', String(shift)); cap.append(glyph('shift')); }
        else if (k === 'back') { b.classList.add('wide', 'tool'); b.setAttribute('aria-label', 'Delete'); cap.append(glyph('back')); }
        else if (k === '123' || k === 'abc') { b.classList.add('wide', 'tool'); cap.textContent = k === '123' ? '123' : 'abc'; b.setAttribute('aria-label', k === '123' ? 'Numbers and signs' : 'Letters'); }
        else if (k === 'space') { b.classList.add('space'); b.setAttribute('aria-label', 'Space'); }
        else if (k === 'send') { b.classList.add('wide', 'go'); cap.append(glyph('send'), el('span', null, 'Send')); b.setAttribute('aria-label', 'Send'); }
        else cap.textContent = page === 'letters' && shift ? k.toUpperCase() : k;
        row.append(b);
      }
      return row;
    }));
  }
  function press(k) {
    if (k === 'shift') { shift = !shift; build(); return; }
    if (k === '123') { page = 'figures'; build(); return; }
    if (k === 'abc') { page = 'letters'; build(); return; }
    if (k === 'back') { erase(); }
    else if (k === 'send') { swallowUntil = performance.now() + 600; onSend(); }   // the keys leave on Send: the same touch must not then press whatever was under them
    else if (k === 'space') type(' ');
    else type(page === 'letters' && shift ? k.toUpperCase() : k);
    if (page === 'letters' && k !== 'shift') { const want = sentenceStart(); if (want !== shift) { shift = want; build(); } }   // a capital at the start of a sentence, then small letters
  }
  const stop = () => { clearTimeout(repeat); clearInterval(repeat); repeat = null; };
  // A touch that began on a key is over when the finger lifts. If the keys have gone by then (Send), the browser would
  // hand its click to the control underneath: the speaker or microphone block. That click is dropped.
  let swallowUntil = 0;
  addEventListener('click', (e) => { if (performance.now() < swallowUntil && !root.contains(e.target)) { e.stopPropagation(); e.preventDefault(); } }, true);
  root.addEventListener('pointerdown', (e) => {
    const b = e.target.closest('.key'); if (!b) return;
    e.preventDefault();                                   // the field keeps the caret
    ui.touch(); b.classList.add('down'); const k = b.dataset.key; press(k);
    const now = root.querySelector(`.key[data-key="${CSS.escape(k)}"]`); if (now && now !== b) now.classList.add('down');   // the keys were redrawn (shift): light the new one
    if (k === 'back') { stop(); repeat = setTimeout(() => { repeat = setInterval(erase, 70); }, 420); }   // held: it keeps deleting
    const up = () => { stop(); for (const x of root.querySelectorAll('.key.down')) x.classList.remove('down'); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); };
    addEventListener('pointerup', up); addEventListener('pointercancel', up);
  });
  root.addEventListener('contextmenu', (e) => e.preventDefault());
  field.addEventListener('input', () => { if (!built || page !== 'letters') return; const want = sentenceStart(); if (want !== shift) { shift = want; build(); } });   // letters typed on a real keyboard too: a capital only at the start of a sentence
  let up = false;
  return function update(on) { if (on && !up) { page = 'letters'; shift = sentenceStart(); built = ''; }   // every time they come up: letters, and a capital ready at the start of a sentence
    up = on; if (on) build(); return on; };
}
