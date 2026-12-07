// The plan: how far along he is, as a row of blocks (or one bar when there are too many steps to
// count), and the steps round the one in hand: the last one done, the one in hand large, the next
// two. Whole rows only; a long plan moves through this window instead of shrinking.
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const COUNTABLE = 12; const ROWS = 4;
const still = () => document.documentElement.classList.contains('reduced') || matchMedia('(prefers-reduced-motion: reduce)').matches;

export function mountTasks(panel) {
  const count = el('h2'); const segs = el('div', 'segs'); const head = el('div', 'head'); head.append(count, segs);
  const list = el('ol'); panel.append(head, list);
  let key = null; let first = -1; let words = null; let room = 0;
  return function update({ plan }) {
    if (!plan) { key = null; return; }
    const k = JSON.stringify(plan.steps); const h = panel.clientHeight;
    if (k === key && Math.abs(h - room) < 2) return; key = k; room = h;   // again when the room it has changes (a timer arrives above it), so no row is ever cut
    const steps = plan.steps; const total = steps.length; const done = steps.filter(s => s.status === 'completed').length;
    // The step in hand, else the next one. Told three ways at once, the same in the blocks and in the rows: done is
    // filled, the one in hand is white and blinks, to do is an outline.
    let here = steps.findIndex(s => s.status === 'in_progress'); if (here < 0) here = steps.findIndex(s => s.status !== 'completed');
    const finished = here < 0; if (finished) here = total - 1;
    const state = (s, i) => finished || s.status === 'completed' ? 'done' : i === here ? 'doing' : 'todo';
    count.textContent = finished ? `All ${total} done` : `Step ${here + 1} of ${total}`;
    if (total <= COUNTABLE) { segs.className = 'segs'; segs.replaceChildren(...steps.map((s, i) => el('i', state(s, i)))); }
    else { segs.className = 'segs long'; const fill = el('i', 'done'); fill.style.width = `${(done / total) * 100}%`; segs.replaceChildren(fill, ...(finished ? [] : [el('i', 'doing')])); }
    panel.classList.toggle('finished', finished);      // nothing left to do: the list folds away and only the count and its blocks stay
    const start = Math.max(0, Math.min(here - 1, total - ROWS));
    const text = JSON.stringify(steps.map(s => s.step)); const moved = text === words && first >= 0 ? start - first : 0; words = text;
    const rowWas = list.firstElementChild?.offsetHeight ?? 0;
    list.replaceChildren(...steps.slice(start, start + ROWS).map((s, j) => { const i = start + j; const li = el('li', `${state(s, i)}${i === here ? ' here' : ''}`); li.append(el('span', 'mark'), el('span', null, s.step)); return li; }));
    first = start;
    while (list.children.length > 2 && list.scrollHeight > list.clientHeight + 1 && !list.lastElementChild.classList.contains('here')) list.lastElementChild.remove();   // whole rows only
    // One step on: every row changes in the same frame (there is never a moment with the finished step still the bright
    // one), and the list then slides up into its new place.
    if (moved > 0 && rowWas && list.animate && !still()) list.animate([{ transform: `translateY(${rowWas}px)` }, { transform: 'none' }], { duration: 300, easing: 'cubic-bezier(0.2, 0.9, 0.25, 1)' });
  };
}
