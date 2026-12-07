// Things he does himself, at once, without waking the model: timers and reminders.
// Only short, plain requests are taken here; anything else goes to the agent as usual.
const WORDS = { zero: 0, a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const UNIT = { s: 1000, m: 60000, h: 3600000 };
const NUM = `(?:\\d+(?:\\.\\d+)?|${Object.keys(WORDS).join('|')})(?:[ -](?:one|two|three|four|five|six|seven|eight|nine))?`;
const value = (w) => { const t = w.toLowerCase().split(/[ -]/); return t.reduce((n, x) => n + (x in WORDS ? WORDS[x] : Number(x)), 0); };

/** "10 minutes", "an hour and a half", "1 hour 30 minutes", "90 seconds", "half an hour" -> ms, and the text with the duration taken out. */
export function takeDuration(text) {
  let rest = text; let ms = 0; let found = false;
  rest = rest.replace(/\bhalf an? hour\b/gi, () => { ms += 30 * 60000; found = true; return ' '; });
  rest = rest.replace(/\b(?:a )?quarter of an hour\b/gi, () => { ms += 15 * 60000; found = true; return ' '; });
  const re = new RegExp(`\\b(${NUM})\\s*-?\\s*(seconds?|secs?|minutes?|mins?|hours?|hrs?)\\b(\\s+and\\s+a\\s+half)?`, 'gi');
  rest = rest.replace(re, (all, n, unit, half) => { const u = UNIT[unit[0].toLowerCase()]; const v = value(n); if (!Number.isFinite(v)) return all; ms += v * u + (half ? u / 2 : 0); found = true; return ' '; });
  return found && ms >= 1000 && ms <= 24 * 3600000 ? { ms: Math.round(ms), rest: rest.replace(/\s+/g, ' ').trim() } : null;
}

/** 90000 -> "1 minute 30 seconds" */
export function sayDuration(ms) {
  const s = Math.round(ms / 1000); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  const part = (n, w) => (n ? `${n} ${w}${n === 1 ? '' : 's'}` : null);
  return [part(h, 'hour'), part(m, 'minute'), h ? null : part(sec, 'second')].filter(Boolean).join(' ') || '0 seconds';
}

/** null, or { kind: 'start', ms, label, reminder } | { kind: 'cancel' } | { kind: 'left' } */
export function parseTimer(message) {
  const text = String(message ?? '').replace(/[.!?]+$/g, '').replace(/\s+/g, ' ').trim();
  if (!text || text.split(' ').length > 16) return null;
  const low = text.toLowerCase();
  if (/\b(cancel|stop|clear|delete|end|kill)\b.*\b(timers?|countdown|reminders?)\b/.test(low)) return { kind: 'cancel' };
  if (/\bhow (long|much (time|longer))\b.*\b(left|remaining|to go)\b/.test(low) || /\b(time|long) (is )?(left|remaining) on\b.*\btimer\b/.test(low) || /\bhow('s| is) (the|my) timer\b/.test(low)) return { kind: 'left', explicit: /\b(timer|countdown|reminder)\b/.test(low) };   // explicit: it names the timer (otherwise it is only his to answer while one is running)
  const reminder = /^(?:please )?remind me\b/.test(low);
  if (!reminder && !/\b(timer|countdown)\b/.test(low)) return null;
  const d = takeDuration(text); if (!d) return null;
  let label = null;
  if (reminder) { const m = /\bto\s+(.+)$/i.exec(d.rest) ?? /\babout\s+(.+)$/i.exec(d.rest); label = m ? m[1].trim() : null; }
  else {
    const bare = d.rest.replace(/\b(set|start|begin|make|create|put|can you|could you|please|me|another|on|in|of)\b/gi, ' ').replace(/\s+/g, ' ').trim();
    const m = /\b(?:called|named|labell?ed)\s+(.+)$/i.exec(bare)                        // "... called laundry"
      ?? /.*\bfor\s+(?:the\s+|my\s+)?([a-z][\w' ]*)$/i.exec(bare.replace(/\b(a|an|the)?\s*(timer|countdown)\b/gi, ' ').replace(/\s+/g, ' ').trim())   // "... for the pasta"
      ?? /\b(?:a|an|the|my)\s+([a-z][\w']*(?: [a-z][\w']*)?)\s+timer\b/i.exec(bare);  // "a pasta timer"
    label = m ? m[1].replace(/\b(timer|countdown|please|for)\b/gi, '').replace(/\s+/g, ' ').trim() : null;
  }
  if (label && (label.length > 40 || label.length < 2)) label = null;
  return { kind: 'start', ms: d.ms, label: label ? label[0].toUpperCase() + label.slice(1) : null, reminder };
}

/**
 * "Show me the front", "what's going on in the garage", "put the camera away".
 * `cameras` = [{ key, title, entity }]. Returns { kind: 'open', camera } | { kind: 'close' } | null.
 * Only short requests, or ones that say "camera": "show me the front page of the paper" is for the agent.
 */
/** Which camera a request names, if any: by its own name, or by the usual words for a door or a yard. */
function cameraNamed(t, cameras) {
  const has = (word) => new RegExp(`\\b${String(word).toLowerCase().replace(/[_-]+/g, ' ').replace(/[^a-z0-9 ]/g, '')}\\b`).test(t);
  return cameras.find(c => has(c.key) || has(c.title)) ?? (/\b(front door|the door|doorbell|porch)\b/.test(t) ? cameras.find(c => /front|door/.test(c.key)) : null) ?? (/\b(back yard|backyard|yard|garden)\b/.test(t) ? cameras.find(c => /back|yard|garden/.test(c.key)) : null) ?? null;
}

/**
 * A question about what a camera shows ("what do you see on the front camera", "is there a parcel at the front door",
 * "is the garage door open"): the agent answers it, so it gets a still from that camera with the question.
 * "Show me the garage" is not one of these: that puts the live view on screen (parseWatch).
 */
export function parseCameraAsk(message, cameras) {
  const t = String(message ?? '').toLowerCase().replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim(); const n = t.split(' ').length;
  if (n < 3 || n > 24 || /\bfront page\b/.test(t)) return null;
  const asks = /\bwhat (do|can|did) you see\b/.test(t) || /\b(describe|tell me what)\b/.test(t) || /\bwhat(s|'s| is| was) (on|in|at|outside)\b/.test(t)
    || /^(is|are|was|were|did|do|does|can you see|any)\b/.test(t) || /\b(is|are) (there|anyone|anybody|someone|somebody)\b/.test(t) || /\bhow many\b/.test(t);
  if (!asks) return null;
  const hit = cameraNamed(t, cameras);
  // A door or a yard is also just a place: without the word camera, only a question about what is there counts.
  if (!hit) return null;
  if (!/\b(camera|cameras|cam)\b/.test(t) && !/\b(see|there|anyone|anybody|someone|somebody|people|person|parcels?|packages?|delivery|cars?|trucks?|vans?|open|closed|shut|snow|rain|raining|snowing)\b/.test(t)) return null;
  return hit;
}

export function parseWatch(message, cameras) {
  const t = String(message ?? '').toLowerCase().replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim(); const n = t.split(' ').length;
  const saysCamera = /\b(camera|cameras|cam|live view)\b/.test(t);
  if (n > 12 || (n > 7 && !saysCamera) || /\bfront page\b/.test(t)) return null;
  if (saysCamera && (/\b(close|hide|dismiss|stop showing|turn off|take down)\b/.test(t) || /\bput\b.*\baway\b/.test(t))) return { kind: 'close' };
  const asks = /\b(show|see|look at|pull up|bring up|put up|view|check|watch)\b/.test(t) || (saysCamera && /\bopen\b/.test(t)) || /\bwhat(s|'s| is) (happening|going on)\b/.test(t) || /\bwho(s|'s| is) (at|in|out)\b/.test(t);   // "open the garage" alone is about the door, not the camera
  if (!asks) return null;
  const has = (word) => new RegExp(`\\b${String(word).toLowerCase().replace(/[_-]+/g, ' ').replace(/[^a-z0-9 ]/g, '')}\\b`).test(t);
  const hit = cameras.find(c => has(c.key) || has(c.title)) ?? (/\b(front door|the door|doorbell)\b/.test(t) ? cameras.find(c => /front|door/.test(c.key)) : null) ?? (/\b(back yard|yard|garden)\b/.test(t) ? cameras.find(c => /back|yard|garden/.test(c.key)) : null);
  return hit ? { kind: 'open', camera: hit } : null;
}

/** A word to stop him ("stop", "never mind", "be quiet"), when that is all that was said. */
export function parseStop(message) {
  const t = String(message ?? '').toLowerCase().replace(/[^a-z' ]+/g, ' ').replace(/\s+/g, ' ').trim();
  return /^(ok |okay |please )?(stop|stop it|stop talking|stop that|be quiet|quiet|hush|shut up|never ?mind|cancel|cancel that|that's enough|thats enough|that is enough|enough|that'll do)( please| now| thanks| thank you)?$/.test(t);
}
