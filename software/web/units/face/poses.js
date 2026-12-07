// Every face he can make, as blocks on his 16 x 14 grid.
// A block is [firstColumn, firstRow, lastColumn, lastRow], inclusive, in cells.
// Eyes are written for the LEFT eye inside its own 4 x 4 box (columns 0-3, rows 0-3); the right
// eye is the same shape twelve columns along unless a pose says otherwise.
export const EYE = {
  open: [[0, 0, 3, 3]],                                   // his
  lid: [[0, 2, 3, 2]],                                    // his blink
  laugh: [[0, 2, 3, 2], [1, 1, 2, 1]],                    // his: a brow over a lid
  tall: [[0, -1, 3, 3]],                                  // listening
  brow: [[0, 0, 3, 3], [0, -1.75, 3, -2.5]],
  sayso: [[0, 0.6, 3, 3], [0, -1.15, 3, -1.9]],             // waiting for your say-so: both brows up and the eyes a little narrowed, as if to say "may I?"
  lowered: [[0, 1.6, 3, 3]],                              // stopped: eyes lowered, the top half gone, as he lets it go              // waiting on you: one brow up (blocks overhang their cells by a quarter, so this bar is drawn 0.75 of a cell thick, one cell above the eye)
  keen: [[-0.25, -0.8, 3.25, 2.7]],                       // attentive: a little larger and lifted, the moment he has your request
  narrow: [[0, 1, 3, 2]],                                 // working
  squint: [[0, 1.3, 3, 3]],                               // thinking it over: the top comes down
  turned: [[0.9, 0, 3, 3]],                               // thinking: the eye on the side he has turned to, seen a little side-on
  turnedSquint: [[0.9, 1.3, 3, 3]],
  peek: [[0, 1, 3, 2]],                                   // a lid lifting while he wakes the model
  low: [[0, 2, 3, 3]],                                    // after trouble
  shut: [[0, 3, 3, 3]],                                   // asleep: lids resting lower than a blink
  hollow: [[0, 0, 3, 0], [0, 3, 3, 3], [0, 1, 0, 2], [3, 1, 3, 2]],   // away: no signal
  // dizzy: the hollow ring with one side missing; the gap goes round
  spin0: [[0, 3, 3, 3], [0, 1, 0, 2], [3, 1, 3, 2]],
  spin1: [[0, 0, 3, 0], [0, 3, 3, 3], [0, 1, 0, 2]],
  spin2: [[0, 0, 3, 0], [0, 1, 0, 2], [3, 1, 3, 2]],
  spin3: [[0, 0, 3, 0], [0, 3, 3, 3], [3, 1, 3, 2]],
};

export const MOUTH = {
  flat: [[2, 12, 13, 12]],                                // his
  smile: [[3, 12, 12, 12], [2, 11, 2, 11], [13, 11, 13, 11]],   // his
  laugh: [[1, 10, 14, 10], [2, 11, 13, 13]],              // his: lip over jaw
  short: [[5, 12, 10, 12]],
  mid: [[4, 12, 11, 12]],                                 // attentive
  tiny: [[6, 12, 9, 12]],
  thinkLeft: [[2, 12, 7, 12]],
  thinkRight: [[8, 12, 13, 12]],
  work: [[6, 12, 9, 12]],
  ask: [[8, 12, 10, 12]],
  wave: [[2, 12, 5, 12], [6, 11, 9, 11], [10, 12, 13, 12]],
};

/** Thinking: a small mouth pushed toward the side he is looking (side -1 left, 1 right); smaller and further over on a "hmm". */
export function thinkMouth(side, hmm) { return hmm ? [[6.6 + side * 1.7, 12, 9.1 + side * 1.7, 12]] : [[5.5 + side * 0.9, 12, 9.5 + side * 0.9, 12]]; }
/** An eye written for the left box, mirrored for the right one (so "the outer edge" stays the outer edge). */
export const mirrored = (shape) => shape.map(([c0, r0, c1, r1]) => [3 - c1, r0, 3 - c0, r1]);

/**
 * Talking. `open` 0..1 is how far his jaw has dropped; `wide` 0..1 runs from round ("oo") through open
 * ("ah", 0.5) to wide ("ee"). Shut is his own flat mouth pressed a little shorter; wide open is the lip
 * over jaw of his laugh. Always the same two blocks, so one shape flows into the next.
 */
export function talkMouth(open, wide = 0.5) {
  const o = Math.max(0, Math.min(1, open)), w = Math.max(0, Math.min(1, wide));
  const settle = Math.min(1, o * 1.7);                                   // the width is reached before the jaw is fully down
  const half = 4 + (2.4 + 2.9 * w - 4) * settle;                         // shut: 8 cells; "oo": 4.8; "ee": 10.6
  const tall = 1 + o * (2.6 - 1.0 * w + 0.7 * (1 - Math.abs(w - 0.5) * 2));    // round opens tall, wide stays shallow, "ah" is the biggest
  const top = 12 - 0.3 * (tall - 1);
  const k = Math.max(0, Math.min(1, (o - 0.45) / 0.3)) * Math.max(0, Math.min(1, (w - 0.3) / 0.3));   // lip over jaw, as in his laugh, for a wide open mouth
  return [[8 - half - 0.45 * k, top, 8 + half + 0.45 * k - 1, top], [8 - half + 0.3 * k, top, 8 + half - 0.3 * k - 1, top + tall - 1]];
}
/** Listening: a short bar that widens with the owner's voice (level 0..1). */
export function listenMouth(level) { const w = Math.max(0, Math.min(1, level)) * 2.5; return [[6 - w, 12, 9 + w, 12]]; }

export const RIGHT_EYE_COLUMN = 12;
