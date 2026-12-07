// His spoken words, captioned under him as he says them: a few lines at a time, each word turning
// bright as the sound reaches it, the lines moving up as he goes on.
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };

/** The end of a long piece of writing, starting at a sentence or a word. */
function tailOf(text, max) {
  const t = text.replace(/[*_`#>]/g, '').replace(/\s+/g, ' ').trim(); if (t.length <= max) return t;
  const cut = t.slice(-max); const s = cut.search(/[.!?]\s/); if (s >= 0 && s < max * 0.5) return cut.slice(s + 2);
  const i = cut.indexOf(' '); return '… ' + cut.slice(i + 1);
}

export function mountCaptions(root) {
  const roll = el('div', 'roll'); root.append(roll);
  let key = null; let words = []; let weights = []; let total = 0; let shift = 0; let litTo = -1;
  const move = (y) => { if (y !== shift) { shift = y; roll.style.transform = y ? `translateY(${-y}px)` : ''; } };
  /** Keeps the line being spoken in view: on the first line until it is done, then the lines move up. */
  const follow = (index) => {
    const w = words[Math.max(0, index)]; if (!w) return;
    const lineH = parseFloat(getComputedStyle(root).lineHeight) || 40; const lines = Math.max(1, Math.round(root.clientHeight / lineH));
    const line = Math.round(w.offsetTop / lineH); const last = Math.round(roll.offsetHeight / lineH) - 1;
    move(Math.max(0, Math.min(last - (lines - 1), line - (lines > 2 ? 1 : 0))) * lineH);
  };
  return function update(below, now) {
    if (!below || (below.tone !== 'said' && below.tone !== 'stream')) { if (key !== null) { key = null; roll.replaceChildren(); words = []; move(0); } return false; }
    if (below.tone === 'stream') {
      const text = tailOf(below.text, below.done ? 150 : 110); const k = `stream:${text}`;
      if (k !== key) { key = k; root.className = `zone said ${below.done ? 'done' : 'arriving'}`; const span = el('span', 'w lit', text); roll.replaceChildren(span); words = []; litTo = -1; const lineH = parseFloat(getComputedStyle(root).lineHeight) || 40;
        if (below.done) {            // at rest: what fits, starting at a sentence (else at a word, with three dots), never part way down a line
          let t = text; const over = () => roll.offsetHeight > root.clientHeight + 2;
          while (over()) { const cut = t.search(/[.!?]\s/); if (cut < 0 || cut + 2 >= t.length) break; t = t.slice(cut + 2); span.textContent = t; }
          while (over() && /\s/.test(t)) { t = t.replace(/^\S+\s+/, ''); span.textContent = `… ${t}`; }
          move(0);
        } else move(Math.max(0, Math.round((roll.offsetHeight - root.clientHeight) / lineH)) * lineH);   // arriving: the last lines, moved by whole lines
      }
      return true;
    }
    const k = `said:${below.text}`;
    if (k !== key) {
      key = k; root.className = 'zone said'; litTo = -1;
      const parts = below.text.split(/\s+/).filter(Boolean);
      words = parts.map((w) => el('span', 'w', w)); weights = parts.map((w) => w.length + (/[.,;:!?]$/.test(w) ? 3 : 1)); total = weights.reduce((a, b) => a + b, 0);
      const frag = document.createDocumentFragment(); words.forEach((w, i) => { frag.append(w); if (i < words.length - 1) frag.append(' '); });
      roll.replaceChildren(frag); move(0);
    }
    // light the words that have been spoken
    const p = below.durationMs > 0 ? Math.max(0, Math.min(1, (now - below.startedAt) / below.durationMs)) : 1;
    let acc = 0; const upTo = p * total; let last = -1;
    for (let i = 0; i < words.length; i++) { const lit = acc < upTo; if (lit) last = i; if (lit !== words[i]._lit) { words[i]._lit = lit; words[i].classList.toggle('lit', lit); } acc += weights[i]; }
    if (last !== litTo) { litTo = last; follow(last); }
    return true;
  };
}
