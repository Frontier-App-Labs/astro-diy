// Symbols are his blocks, not a font and not emoji: a few rectangles on an 8 x 8 grid.
const NS = 'http://www.w3.org/2000/svg';
const SHAPES = {
  search: [[1, 1, 4, 1], [1, 4, 4, 4], [1, 2, 1, 3], [4, 2, 4, 3], [5, 5, 6, 6]],
  read: [[1, 1, 6, 1], [1, 3, 6, 3], [1, 5, 4, 5]],
  run: [[1, 1, 2, 2], [3, 3, 4, 4], [1, 5, 2, 6], [5, 6, 7, 6]],
  write: [[1, 6, 6, 6], [5, 1, 6, 2], [3, 3, 4, 4], [1, 5, 2, 5]],
  recall: [[1, 1, 6, 1], [1, 6, 6, 6], [1, 2, 1, 5], [6, 2, 6, 5], [3, 3, 4, 4]],
  make: [[1, 1, 6, 1], [1, 6, 6, 6], [1, 2, 1, 5], [6, 2, 6, 5], [2, 4, 3, 5], [4, 3, 5, 5]],
  other: [[2, 2, 5, 5]],
  keyboard: [[0, 1, 1, 2], [3, 1, 4, 2], [6, 1, 7, 2], [1, 5, 6, 6]],
  speaker: [[0, 2, 2, 5], [4, 1, 4, 6], [6, 0, 6, 7]],
  muted: [[0, 2, 2, 5], [4, 3, 7, 4]],
  mic: [[3, 0, 4, 3], [1, 3, 1, 5], [6, 3, 6, 5], [2, 5, 5, 5], [3, 6, 4, 7]],
  back: [[0, 3, 1, 4], [2, 2, 7, 5], [1, 2, 1, 2], [1, 5, 1, 5]],                    // delete: a block with a point to the left
  timer: [[1, 0, 6, 0], [2, 1, 5, 2], [3, 3, 4, 4], [2, 5, 5, 6], [1, 7, 6, 7]],     // an hourglass
  stop: [[1, 1, 6, 6]],
  wait: [[0, 3, 1, 4], [3, 3, 4, 4], [6, 3, 7, 4]],                          // three dots: he is thinking it over
  failed: [[1, 1, 2, 2], [5, 1, 6, 2], [3, 3, 4, 4], [1, 5, 2, 6], [5, 5, 6, 6]],   // a cross: it did not work
  down: [[3, 0, 4, 7], [2, 6, 5, 6], [1, 5, 6, 5], [0, 4, 7, 4]],            // an arrow pointing down: put it away
  close: [[1, 1, 2, 2], [5, 1, 6, 2], [3, 3, 4, 4], [1, 5, 2, 6], [5, 5, 6, 6]],
  shift: [[3, 0, 4, 7], [2, 1, 5, 1], [1, 2, 6, 2], [0, 3, 7, 3]],           // an arrow pointing up: a capital letter
  send: [[0, 3, 7, 4], [5, 1, 5, 6], [6, 2, 6, 5]],                          // an arrow pointing away: off it goes
  camera: [[0, 2, 7, 2], [0, 6, 7, 6], [0, 3, 0, 5], [7, 3, 7, 5], [3, 3, 4, 5], [2, 0, 4, 1]],
};
export function glyph(name) {
  const svg = document.createElementNS(NS, 'svg'); svg.setAttribute('viewBox', '-0.4 -0.4 8.8 8.8'); svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('class', 'glyph');
  for (const [c0, r0, c1, r1] of SHAPES[name] ?? SHAPES.other) {
    const r = document.createElementNS(NS, 'rect');
    r.setAttribute('x', c0 - 0.2); r.setAttribute('y', r0 - 0.2); r.setAttribute('width', c1 - c0 + 1.4); r.setAttribute('height', r1 - r0 + 1.4); r.setAttribute('rx', 0.32);
    svg.appendChild(r);
  }
  return svg;
}
export function block({ label, icon, text, className = '' }) {
  const b = document.createElement('button'); b.type = 'button'; b.className = `block ${text ? '' : 'square'} ${className}`.trim(); b.setAttribute('aria-label', label);
  if (icon) b.appendChild(glyph(icon));
  if (text) { const s = document.createElement('span'); s.textContent = text; b.appendChild(s); }
  return b;
}
