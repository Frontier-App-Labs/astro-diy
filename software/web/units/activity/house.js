// The house at a glance, while he is resting: how warm it is inside and what the heating is doing,
// and what it is like outside. Two quiet readouts, one each side of him. Real values only: when
// Home Assistant has nothing to say about something, that thing is not shown.
import { glyph } from '../../core/glyphs.js';

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const deg = (n) => `${Math.round(n)}°`;

function readout(root) {
  const big = el('b'); const label = el('span', 'label'); const sub = el('span', 'sub'); const sub2 = el('span', 'sub'); root.append(big, label, sub, sub2);
  let key = null;
  return (r) => { const k = r ? `${r.big}|${r.label}|${r.sub}|${r.sub2}` : null; if (k === key) return Boolean(r); key = k; if (r) { big.textContent = r.big; label.textContent = r.label; sub.textContent = r.sub ?? ''; sub.hidden = !r.sub; sub2.textContent = r.sub2 ?? ''; sub2.hidden = !r.sub2; } return Boolean(r); };
}

export function mountHouse(insideRoot, outsideRoot) {
  const inside = readout(insideRoot), outside = readout(outsideRoot);
  /** Returns [inside shown, outside shown]. */
  return function update(house) {
    const c = house?.climate, w = house?.weather, a = house?.air;
    let heat = null;
    if (c && c.inside !== null) {
      const to = c.target !== null ? deg(c.target) : null;
      heat = c.doing === 'heating' ? `Heating${to ? ` to ${to}` : ''}` : c.doing === 'cooling' ? `Cooling${to ? ` to ${to}` : ''}` : c.mode === 'off' ? 'Heating is off' : to ? `Set to ${to}` : null;
    }
    return [inside(c && c.inside !== null ? { big: deg(c.inside), label: 'Inside', sub: heat, sub2: a ? `Air ${a.is.toLowerCase()}` : null } : null), outside(w && w.outside !== null ? { big: deg(w.outside), label: 'Outside', sub: w.is } : null)];
  };
}

/** m:ss, or h:mm:ss for a long one. */
const clock = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60; return h ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`; };

/**
 * Timers: one block each in the corner, counting down, in every view. A timer that has run out
 * turns to the colour that means he needs you, and a tap puts it away.
 */
export function mountTimers(root, store, ui) {
  const chips = new Map();
  return function update(timers, now) {
    const want = new Set(timers.map(t => t.id));
    for (const [id, c] of chips) if (!want.has(id)) { c.node.remove(); chips.delete(id); }
    timers.forEach((t, i) => {
      let c = chips.get(t.id);
      if (!c) {
        const node = el('button', 'timer'); node.type = 'button'; const mark = el('span', 'mark'); mark.append(glyph('timer')); const time = el('b'); const label = el('span', 'label');
        const txt = el('span', 'txt'); txt.append(time, label); node.append(mark, txt); c = { node, time, label, text: '', key: '' }; chips.set(t.id, c);
        node.addEventListener('click', () => { if (c.done) store.command('timer-dismiss', { timerId: t.id }); ui.touch(); });
      }
      const done = t.state === 'done'; c.done = done;
      const key = `${done}:${t.label}:${t.reminder}`;
      if (key !== c.key) { c.key = key; c.node.classList.toggle('done', done); c.label.textContent = t.label ?? ''; c.label.hidden = !t.label; c.node.setAttribute('aria-label', done ? `Time is up${t.label ? `: ${t.label}` : ''}. Tap to put it away` : `Timer${t.label ? ` for ${t.label}` : ''}`); }
      const text = done ? (t.reminder ? 'Reminder' : 'Time’s up') : clock(t.state === 'paused' ? (t.leftMs ?? 0) : (t.endsAt ?? now) - now);
      if (text !== c.text) { c.text = text; c.time.textContent = text; }
      if (root.children[i] !== c.node) root.insertBefore(c.node, root.children[i] ?? null);
    });
    root.classList.toggle('many', timers.length > 1);
    return timers.length;
  };
}
