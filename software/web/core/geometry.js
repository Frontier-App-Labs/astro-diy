// Face geometry, in units of the visor's width W unless noted.
export const HIM = {
  ratio: 0.78785,            // visor height / width
  cols: 16, rows: 14,
  pitch: 0.02899,            // one grid cell
  originX: 0.27612,          // left edge of column 0, from the visor's left
  originY: 0.22154,          // top edge of row 0, from the visor's top (0.28119 of the height)
  overhang: 0.277,           // a block overhangs its cells by this much of a cell on each side
  corner: 0.32,              // block corner radius, in cells
  // The outline: four shallow arcs joined by round corners.
  ax: 0.12673, sv: 0.06374, sh: 0.01818, ay: 0.19114, fillet: 0.16643,
};

/** The size his visor would be if fitted to this box's short side. */
export function fitVisor(w, h) { return Math.min(w, h / HIM.ratio); }

const arcRadius = (chord, sagitta) => (chord * chord / 4 + sagitta * sagitta) / (2 * sagitta);

/** The pieces of his outline for a box: big shallow arcs on each side, joined by round corners that meet them smoothly. */
function outline(w, h) {
  const u = fitVisor(w, h);
  const ax = HIM.ax * u, sv = HIM.sv * u, sh = HIM.sh * u, ay = HIM.ay * u, r = HIM.fillet * u;
  const rt = arcRadius(w - 2 * ax, sv), rs = arcRadius(h - 2 * ay, sh);
  // Top arc: circle centred (w/2, rt). Right arc: circle centred (w - rs, h/2). The corner is the
  // circle of radius r that touches both from inside.
  const ct = [w / 2, rt], cs = [w - rs, h / 2];
  const r1 = rt - r, r2 = rs - r; const dx = cs[0] - ct[0], dy = cs[1] - ct[1]; const d = Math.hypot(dx, dy);
  const a = (r1 * r1 - r2 * r2 + d * d) / (2 * d); const k = Math.sqrt(Math.max(0, r1 * r1 - a * a));
  const px = ct[0] + (a * dx) / d, py = ct[1] + (a * dy) / d;
  const cands = [[px + (k * dy) / d, py - (k * dx) / d], [px - (k * dy) / d, py + (k * dx) / d]];
  const f = cands.sort((m, n) => Math.hypot(m[0] - w, m[1]) - Math.hypot(n[0] - w, n[1]))[0];   // the one nearest the top-right corner
  const pt = [ct[0] + ((f[0] - ct[0]) * rt) / r1, ct[1] + ((f[1] - ct[1]) * rt) / r1];           // where the corner meets the top arc
  const ps = [cs[0] + ((f[0] - cs[0]) * rs) / r2, cs[1] + ((f[1] - cs[1]) * rs) / r2];           // where it meets the side arc
  return { u, r, rt, rs, pt, ps };
}

/** His outline, built from his numbers, for a box of any shape. Corners stay his at true scale. */
export function visorPath(w, h) {
  const { r, rt, rs, pt, ps } = outline(w, h);
  const f = (n) => n.toFixed(2);
  const [tx, ty] = pt, [sx, sy] = ps;
  return `M ${f(w - tx)} ${f(ty)} A ${f(rt)} ${f(rt)} 0 0 1 ${f(tx)} ${f(ty)} A ${f(r)} ${f(r)} 0 0 1 ${f(sx)} ${f(sy)} `
    + `A ${f(rs)} ${f(rs)} 0 0 1 ${f(sx)} ${f(h - sy)} A ${f(r)} ${f(r)} 0 0 1 ${f(tx)} ${f(h - ty)} `
    + `A ${f(rt)} ${f(rt)} 0 0 1 ${f(w - tx)} ${f(h - ty)} A ${f(r)} ${f(r)} 0 0 1 ${f(w - sx)} ${f(h - sy)} `
    + `A ${f(rs)} ${f(rs)} 0 0 1 ${f(w - sx)} ${f(sy)} A ${f(r)} ${f(r)} 0 0 1 ${f(w - tx)} ${f(ty)} Z`;
}

/** How far inside the box the glass starts at a point: top inset at horizontal position x, side inset at vertical position y. */
export function topInset(w, h, x) {
  const { r, rt, pt, ps } = outline(w, h); const d = Math.abs(x - w / 2);
  if (d <= pt[0] - w / 2) return rt - Math.sqrt(Math.max(0, rt * rt - d * d));
  return Math.min(ps[1], pt[1] + (d - (pt[0] - w / 2)) * 1.1 + r * 0.08);   // over the corner: a safe, slightly generous estimate
}
export function sideInset(w, h, y) {
  const { rs, ps } = outline(w, h); const d = Math.abs(y - h / 2);
  if (d <= h / 2 - ps[1]) return rs - Math.sqrt(Math.max(0, rs * rs - d * d));
  return w - ps[0] + (d - (h / 2 - ps[1])) * 0.9;
}

/** Size of the whole face block in cells: 16 x 14. His face sits a little right of and below the visor's centre. */
export const FACE = { cols: 16, rows: 14, offsetX: 0.0080, offsetY: 0.0305 }; // offsets in W
