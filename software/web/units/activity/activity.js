// What he is doing, in words a person uses.
//   mountActivity: one line under him while he waits or something is wrong.
//   mountFeed:     the jobs themselves (a search, a page, a command): the one in hand in a card
//                  whose words change in place, the ones before it listed under it.
//   mountStrip:    the same in a single line, for the views where he is small.
import { glyph } from '../../core/glyphs.js';

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const clock = (s) => s >= 3600 ? `${Math.floor(s / 3600)} h ${String(Math.floor((s % 3600) / 60)).padStart(2, '0')} min` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;   // past an hour: hours and minutes
const solid = (t) => !/\s/.test(t);     // an address or a file name: never broken in the middle, cut with an ellipsis instead
/** The tail of his thinking, starting at a word, short enough to take in at a glance. */
function tail(text, max = 96) { const t = text.replace(/\s+/g, ' ').trim(); if (t.length <= max) return t; const cut = t.slice(-max); const i = cut.indexOf(' '); return '… ' + (i > 0 && i < 24 ? cut.slice(i + 1) : cut); }
const KEEP_MS = 2000;                   // a waiting line that has appeared stays long enough to be read

export function mountActivity(root, { onRetry = null } = {}) {
  let key = null; let secondsEl = null; let shownAt = 0; let waiting = false;
  /** Returns whether there is a line on show. */
  /** Returns whether there is a line on show. `replaced`: something else now says what he is doing (a job), so the line goes at once. */
  return function update(line, now = Date.now(), replaced = false) {
    if (!line) {
      if (key !== null && waiting && !replaced && !/^wait:Waiting for your/.test(key) && now - shownAt < KEEP_MS) return true;   // a wait on you is over once answered
      if (key !== null) { key = null; root.replaceChildren(); }
      return false;
    }
    if (line.tone === 'wait') {
      const k = `wait:${line.text}:${line.note ?? ''}`;
      if (k !== key) { if (!key?.startsWith('wait:' + line.text)) shownAt = now; key = k; waiting = true; const row = el('div', 'line'); row.append(el('span', null, line.text), secondsEl = el('span', 'seconds')); root.replaceChildren(row); if (line.note) root.append(el('span', 'note', line.note)); }
      secondsEl.textContent = clock(line.seconds);
      return true;
    }
    waiting = false;
    if (line.tone === 'thought') {
      const text = tail(line.text); const k = `thought:${text}`;
      if (k !== key) { key = k; root.replaceChildren(el('div', 'thought', text)); }
      return true;
    }
    const k = `plain:${line.text}:${line.retry ?? ''}`;
    if (k !== key) {
      key = k; shownAt = now; const row = el('div', 'line', line.text);
      if (line.retry && onRetry) { const b = el('button', 'block again', 'Ask again'); b.type = 'button'; b.setAttribute('aria-label', 'Ask the same thing again'); const text = line.retry; b.addEventListener('click', () => onRetry(text)); row.append(b); }   // the failure can be answered: the same request, sent again
      root.replaceChildren(row);
    }
    return true;
  };
}

export function mountFeed(root) {
  // One place for "now" (the card), and under it the record (the rows). The card shows the job in hand; when no job is
  // running it shows what he is doing instead (Thinking it over, Writing it up) with its clock, from the moment the last
  // job ends. A job that was quick stays on the card in its past tense until it has had MIN_MS there, so none is missed.
  // Every other job is a row: running ones live (present tense, blue tile, parallel ones included), finished ones in the
  // past tense, failures with their own mark. Rows are whole: one that does not fit is not drawn.
  const mark = el('span', 'mark'); const verb = el('span', 'verb'); const what = el('span', 'what'); const secs = el('span', 'seconds'); const txt = el('div', 'txt'); txt.append(verb, what);
  const card = el('div', 'now off'); card.append(mark, txt, secs);
  const past = el('div', 'past'); root.append(card, past);
  const rows = new Map(); let cardKey = null; let pastKey = ''; let cardId = null; let cardAt = 0; let shownJob = null; const waiting = [];
  const MIN_MS = 2500;
  const slide = (node, d) => { if (d && node.animate) node.animate([{ transform: `translateY(${d}px)` }, { transform: 'none' }], { duration: 300, easing: 'cubic-bezier(0.2, 0.9, 0.25, 1)' }); };
  const words = (j) => j.failed ? `${j.failedVerb} ${j.what}` : j.live ? `${j.verb} ${j.what}` : `${j.past} ${j.what}`;
  function update(work, wait = null, now = Date.now()) {
    const job = work?.job ?? null; const just = work?.just ?? null; const all = work ? [...(work.job ? [work.job] : []), ...(work.before ?? [])] : [];
    const top = new Map([...rows].map(([id, n]) => [id, n.offsetTop]));
    const t = performance.now(); let show = job ?? null;
    // a job that came while another was still having its time waits its turn
    if (show && cardId !== null && show.id !== cardId && shownJob && !shownJob.wait && t - cardAt < MIN_MS) { if (!waiting.some(w => w.id === show.id)) { waiting.push(show); if (waiting.length > 3) waiting.shift(); } show = shownJob; }
    else if (show && waiting.length && t - cardAt >= MIN_MS) { const next = waiting.shift(); if (next.id !== show.id) show = next; }
    if (!show && just && cardId === just.id && t - cardAt < MIN_MS) show = just;               // a quick job keeps its time, in its past tense
    if (!show && waiting.length && t - cardAt >= MIN_MS) show = waiting.shift();
    if (show && !show.wait) { const fresh = all.find(x => x.id === show.id); if (fresh) show = fresh; }   // as it now stands
    if (!show && wait) show = { wait: true, id: 'wait', text: wait.text, seconds: wait.seconds };
    if (!work) { waiting.length = 0; show = null; }
    if (show && show.id !== cardId) { cardId = show.id; cardAt = t; } if (!show) cardId = null;
    shownJob = show;
    const k = show ? (show.wait ? `wait:${show.text}` : `${show.live ? 'live' : 'done'}:${show.id}:${show.what}:${show.failed}`) : null;
    if (k !== cardKey) {
      const had = cardKey !== null; cardKey = k;
      card.className = `now${show ? '' : ' off'}${show && (show.wait || !show.live) ? ' just' : ''}${show?.failed ? ' failed' : ''}${show?.wait ? ' wait' : ''}`;
      if (show?.wait) { mark.replaceChildren(glyph('wait')); verb.textContent = show.text; what.textContent = ''; what.classList.remove('solid'); }
      else if (show) { mark.replaceChildren(glyph(show.failed ? 'failed' : show.kind)); verb.textContent = show.failed ? show.failedVerb : show.live ? show.verb : show.past; what.textContent = show.what; what.classList.toggle('solid', solid(show.what)); }
      if (had && show && txt.animate) txt.animate([{ opacity: 0.25 }, { opacity: 1 }], { duration: 200, easing: 'ease-out' });
    }
    // the clock: the wait's own, or a job's once it has run five seconds
    const sec = show?.wait ? show.seconds : show?.live && show.startedAt && now - show.startedAt > 5000 ? Math.floor((now - show.startedAt) / 1000) : null;
    const st = sec === null || sec === undefined ? '' : clock(sec); if (secs.textContent !== st) secs.textContent = st;
    // the record: every job but the one on the card
    const list = all.filter(x => !show || show.wait || x.id !== show.id);
    const pk = list.map(b => `${b.id}:${b.live}:${b.failed}`).join('|');
    if (pk !== pastKey) {
      pastKey = pk; const want = new Set(list.map(b => b.id));
      for (const [id, n] of rows) if (!want.has(id)) { n.remove(); rows.delete(id); }
      list.forEach((b, i) => {
        let n = rows.get(b.id);
        if (!n) { n = el('div', 'row'); n.append(el('span', 'mark'), el('span', 'what')); rows.set(b.id, n); n._fresh = true; }
        const sig = `${b.live}:${b.failed}`;
        if (n._sig !== sig) { n._sig = sig; n.className = `row${b.live ? ' live' : ''}${b.failed ? ' failed' : ''}`; n.firstChild.replaceChildren(glyph(b.failed ? 'failed' : b.kind)); const w = n.lastChild; w.textContent = words(b); w.className = 'what'; }
        if (past.children[i] !== n) past.insertBefore(n, past.children[i] ?? null);
      });
    }
    for (const [id, n] of rows) {
      if (n._fresh) { n._fresh = false; if (n.animate) n.animate([{ opacity: 0, transform: 'translateY(-14px)' }, { opacity: 1, transform: 'none' }], { duration: 300, easing: 'cubic-bezier(0.2, 0.9, 0.25, 1)' }); continue; }   // the job that has just left the card drops into the top of the list
      const from = top.get(id); if (from !== undefined) slide(n, from - n.offsetTop);
    }
    // whole rows only
    const limit = past.getBoundingClientRect().bottom; const host = past.parentNode?.getBoundingClientRect();
    const bottom = host ? Math.min(limit, host.bottom) : limit;
    for (const n of past.children) { n.style.visibility = ''; }
    for (const n of past.children) { if (n.getBoundingClientRect().bottom > bottom + 1) n.style.visibility = 'hidden'; }
  }
  update.past = past;
  return update;
}

export function mountStrip(root) {
  const mark = el('span', 'mark'); const text = el('span', 'text'); const secs = el('span', 'seconds'); const plan = el('span', 'plan'); const bar = el('span', 'bar'); const fill = el('i'); bar.append(fill);
  root.append(mark, text, secs, plan, bar);
  let key = null;
  return function update(strip) {
    if (!strip) { if (key !== null) { key = null; root.classList.add('empty'); } return false; }
    const k = `${strip.kind}:${strip.text}:${strip.plan ? `${strip.plan.done}/${strip.plan.total}/${(strip.plan.steps ?? []).findIndex(x => x.status === 'in_progress')}` : ''}`;
    if (k !== key) {
      key = k; root.classList.remove('empty');
      mark.replaceChildren(...(strip.kind ? [glyph(strip.kind)] : [])); mark.hidden = !strip.kind;
      text.textContent = strip.text;
      const p = strip.plan; plan.hidden = bar.hidden = !p;
      if (p) {
        // The same three states as the plan's own blocks: done filled, the one in hand white, to do outlined.
        const st = p.steps ?? []; let here = st.findIndex(x => x.status === 'in_progress'); if (here < 0) here = st.findIndex(x => x.status !== 'completed'); const finished = here < 0;
        plan.textContent = finished ? `All ${p.total} done` : `Step ${here + 1} of ${p.total}`;
        if (p.total <= 12) { bar.className = 'bar blocks'; bar.replaceChildren(...st.map((x, i) => el('i', finished || x.status === 'completed' ? 'done' : i === here ? 'doing' : 'todo'))); }
        else { bar.className = 'bar'; fill.className = 'done'; fill.style.width = `${Math.round((p.done / p.total) * 100)}%`; bar.replaceChildren(fill, ...(finished ? [] : [el('i', 'doing')])); }
      }
    }
    secs.textContent = strip.seconds === null || strip.seconds === undefined ? '' : clock(strip.seconds);
    return true;
  };
}
