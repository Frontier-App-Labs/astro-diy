// From the bridge's state (what is true) to the view (what he shows).
const TOOL_KIND = { web_search: 'search', search: 'search', web_fetch: 'read', fetch: 'read', read: 'read', browser: 'read' };
const STOPPED_KEEP_MS = 20000;   // after Stop, what he had done stays on screen, dimmed, this long
const LONG_REPLY = 100;   // characters: what his caption holds whole at either size (two lines in landscape, three in portrait)
const HOLD_MS = 1200;     // a job that has just ended still counts as the job in hand for this long: his working face is held long enough to read, and a job that follows takes its place without him dropping back to thinking

/** A job in words: what he is doing, what he did, and what to say if it failed. */
export function describeActivity(a) {
  const d = (a.detail ?? '').trim();
  const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };
  switch (a.name) {
    case 'web_search': return { kind: 'search', verb: 'Searching', past: 'Searched', failedVerb: 'Couldn’t search', what: d.replace(/^for\s+/i, '').replace(/^["“”'‘’]+|["“”'‘’]+$/g, '').trim() || 'the web' };   // the query itself, from its first moment (it can arrive as: for "…")
    case 'web_fetch': return { kind: 'read', verb: 'Reading', past: 'Read', failedVerb: 'Couldn’t open', what: host(d) || 'a page' };
    case 'exec': case 'bash': case 'shell': return { kind: 'run', verb: 'Running', past: 'Ran', failedVerb: 'Couldn’t run', what: d || 'a command' };
    case 'read': return { kind: 'read', verb: 'Reading', past: 'Read', failedVerb: 'Couldn’t open', what: d.split('/').pop() || 'a file' };
    case 'write': case 'edit': return { kind: 'write', verb: 'Writing', past: 'Wrote', failedVerb: 'Couldn’t write', what: d.split('/').pop() || 'a file' };
    case 'memory_search': case 'memory_get': return { kind: 'recall', verb: 'Remembering', past: 'Remembered', failedVerb: 'Couldn’t recall', what: d || 'what he knows' };
    case 'image': case 'generate_image': return { kind: 'make', verb: 'Drawing', past: 'Drew', failedVerb: 'Couldn’t draw', what: d || 'a picture' };
    default: return { kind: 'other', verb: 'Using', past: 'Used', failedVerb: 'Couldn’t use', what: String(a.name ?? 'a tool').replace(/[_-]+/g, ' ') };
  }
}

/** The job in hand: one that is running, or one that ended a moment ago with nothing after it yet. */
function jobInHand(s, now) {
  const list = s.activity; const running = [...list].reverse().find(x => x.status === 'running');
  if (running) return running;
  const last = list[list.length - 1];
  return s.run && last && last.endedAt && now - last.endedAt < HOLD_MS ? last : null;
}

// The gateway can reconnect while the Pi continues capturing a request.
function listeningDuringReconnect(s) {
  const c = s.connection.status;
  return s.voice.status === 'listening' && (c === 'connecting' || c === 'offline');
}

export function faceFor(s, ui, now) {
  if (!s) return ['away', {}];
  const c = s.connection.status;
  if (c === 'pairing') return ['pairing', {}];
  if (listeningDuringReconnect(s)) return ['listening', {}];
  if (c !== 'online') return ['away', {}];
  if (s.voice.status === 'listening') return ['listening', {}];
  if (s.voice.status === 'transcribing') return ['thinking', {}];
  if (s.voice.status === 'heard') return ['heard', {}];
  if (s.look.status === 'taking') return ['listening', {}];   // eyes wide: he is looking
  if (s.questions.length) return ['asking', {}];
  if (s.speech.status === 'speaking' && s.speech.text) return ['talking', {}];   // a sound with no words (the chime) is not him talking
  if (s.speech.status === 'paused') return ['attentive', {}];                      // talked over: he has stopped mid-sentence to listen
  if (s.approvals.length) return ['asking', { sayso: true }];                                   // waiting for your say-so is waiting on you, the same as a question
  if (s.watch?.status === 'live' && !ui.typing && !s.run) return ['attentive', { look: [0, 1.5] }];   // looking down at the camera's picture with you
  const run = s.run;
  if (run) {
    const job = jobInHand(s, now);
    switch (run.phase) {
      case 'sending': case 'queued': case 'preparing': case 'model-wait': return ['attentive', {}];
      case 'waking': return now - run.phaseSince > 3000 ? ['waking', {}] : ['attentive', {}];
      case 'thinking': { const st = s.plan?.steps ?? []; const writing = st.length > 0 && st.every(x => x.status === 'completed');   // every step done and he is putting it into words: head down, not gazing off
        return job ? ['working', { tool: TOOL_KIND[job.name] ?? 'other' }] : writing ? ['working', { tool: 'write' }] : ['thinking', {}]; }
      case 'working': return ['working', { tool: TOOL_KIND[job?.name] ?? 'other' }];
      case 'replying': return ['talking', {}];
      case 'asking': return ['asking', {}];
      default: return ['attentive', {}];
    }
  }
  const o = s.lastOutcome;
  if (o) {
    const age = now - o.at;
    // How it ended shows on his face once he has finished saying it: counted from when his voice stopped, not from when the text arrived.
    const after = ui.spokeEndedAt && ui.spokeEndedAt > o.at ? now - ui.spokeEndedAt : age;
    const lastMsg = s.messages[s.messages.length - 1]; const asked = lastMsg?.role === 'assistant' && /\?[\s"”’)]*$/.test(String(lastMsg.text ?? ''));
    if (o.kind === 'ok' && asked && after < 20000) return ['asking', {}];                                                         // his answer ended in a question: he waits for yours
    if (o.kind === 'ok' && after < 1400) return ['pleased', { big: s.activity.length >= 3 || (s.plan?.steps.length ?? 0) >= 3 }];   // his whole laugh when a long job is done
    if (o.kind === 'aborted' && age < STOPPED_KEEP_MS) return ['stopped', {}];                                                    // held as long as the word is on screen
    if (o.kind === 'error' && age < 300000) return ['trouble', {}];                                                              // as long as the failure and Ask again are on screen
    if (o.kind === 'ok' && after < 10000) return ['idle', { smile: true }];
  }
  if (ui.asleep) return ['asleep', {}];
  return ['idle', {}];
}

/**
 * What is on screen around him. He is always in the middle, and nothing is ever on his glass.
 *   above:   your words
 *   below:   his words as he says them, or one line about what he is waiting for
 *   work:    while he works: the job in hand, the ones before it, and the plan. The two leave together.
 *   strip:   the same in one line, for the views where he is small (the conversation in writing, typing)
 *   house:   at rest, the house at a glance
 *   timers:  running timers and ones that have just run out, in every view
 *   card:    something that needs you; `side` says which side of him it belongs to, `tall` that it needs room
 *   mode:    rest (just him) | talk (him, with things around) | read (him small, the conversation in writing) | type
 *   field:   in talk, the typing field is open under him (a real keyboard is in use)
 */
export function sceneFor(s, ui, now) {
  const scene = { mode: 'rest', above: null, undone: null, below: null, work: null, strip: null, house: null, timers: s?.home?.timers ?? [], card: null, stop: false, watch: null, field: false };
  if (!s) { scene.below = { tone: 'plain', text: 'Starting up' }; scene.mode = 'talk'; return scene; }
  const c = s.connection;
  const localLoading = s.wake.on && s.wake.loadingModel === true ? 'Loading the local wake-word model' : null;
  if (c.status === 'pairing') { scene.card = { kind: 'pairing', requestId: c.pairingRequestId, side: 'right', tall: true }; scene.mode = 'talk'; return scene; }
  if (listeningDuringReconnect(s)) {
    scene.below = { tone: 'plain', text: 'Listening · Gateway reconnecting' };
    scene.strip = { text: scene.below.text, seconds: null };
    scene.mode = ui.typing ? 'type' : ui.reading ? 'read' : 'talk';
    return scene;
  }
  if (c.status !== 'online') {
    const text = c.status === 'not-set-up' ? 'Not set up yet: the gateway address is missing' : c.status === 'auth-problem' ? 'The gateway would not let me in. Trying again' : c.status === 'local' ? 'Getting myself back together. One moment' : 'Can’t reach the gateway. Trying again';
    scene.below = c.status === 'not-set-up' ? { tone: 'plain', text } : { tone: 'wait', text, seconds: Math.max(0, Math.floor((now - (c.since ?? now)) / 1000)), note: localLoading };
    scene.strip = { text: scene.below.text, seconds: scene.below.seconds ?? null };
    scene.mode = ui.typing ? 'type' : ui.reading ? 'read' : 'talk'; return scene;
  }
  const run = s.run; const sp = s.speech; const v = s.voice; const o = s.lastOutcome;
  const canSpeak = sp.available && !sp.muted; const speaking = sp.status === 'speaking';
  const users = s.messages.filter(m => m.role === 'user');
  const queuedN = users.filter(m => m.state === 'queued').length;
  const lastUser = users.find(m => m.id === run?.userId) ?? users.at(-1);
  const recent = o && now - o.at < 9000;
  const job = run ? jobInHand(s, now) : null;
  const steps = s.plan?.steps ?? []; const done = steps.filter(x => x.status === 'completed').length;
  const working = Boolean(run) && run.phase !== 'replying' && !speaking;      // work is shown while he works, and leaves when he starts to answer
  const secs = run ? Math.floor((now - run.startedAt) / 1000) : 0;

  // --- below him: one line, or his words ---
  if (v.status === 'heard') scene.below = null;                                    // the card says what he heard; nothing older under him
  else if (v.status === 'listening') scene.below = { tone: 'plain', text: 'Listening' };
  else if (v.status === 'transcribing') scene.below = { tone: 'plain', text: 'Working out what you said' };
  else if (v.status === 'error') scene.below = { tone: 'plain', text: 'Couldn’t hear that: the speech service didn’t answer' };
  else if (v.status === 'off' && v.detail === 'heard nothing' && now - v.since < 2500) scene.below = { tone: 'plain', text: 'Didn’t catch anything' };
  else if (speaking && sp.text) scene.below = { tone: 'said', text: sp.text, startedAt: sp.startedAt, durationMs: sp.durationMs };
  // Waiting on you is its own state, said in words in every layout, with its own clock.
  else if (s.questions.length) scene.below = { tone: 'wait', text: 'Waiting for your answer', seconds: Math.max(0, Math.floor((now - (s.questions[0].seenAt ?? s.questions[0].askedAt ?? now)) / 1000)), note: null };   // counted from the moment the question reached this screen
  else if (s.approvals.length) scene.below = { tone: 'wait', text: 'Waiting for your say-so', seconds: Math.max(0, Math.floor((now - (s.approvals[0].seenAt ?? s.approvals[0].askedAt ?? now)) / 1000)), note: null };
  else if (!run && localLoading) scene.below = { tone: 'plain', text: localLoading };
  else if (!run && c.back && now - c.since < 2200) scene.below = { tone: 'plain', text: 'Back' };
  else if (!run && ui.mutedAt && now - ui.mutedAt < 3000) scene.below = { tone: 'plain', text: sp.muted ? 'I’ll stay quiet. My answers will be written' : 'I’ll speak again' };
  else if (!run && s.wake.since && now - s.wake.since < 4500) scene.below = { tone: 'plain', text: s.wake.on ? `Say “${s.wake.phrase}” and I’ll listen` : 'I’ll only listen when you tap me' };
  else if (run) {
    if (run.phase === 'waking') scene.below = { tone: 'wait', text: 'Starting the reply model', seconds: Math.max(0, Math.floor((now - run.phaseSince) / 1000)), note: null };
    else if (run.phase === 'model-wait') scene.below = { tone: 'wait', text: run.modelWaitReason === 'slot' ? 'Waiting for the model to be available' : run.modelWaitReason === 'response' ? 'Waiting for the model to respond' : 'Waiting for the model', seconds: Math.max(0, Math.floor((now - run.phaseSince) / 1000)), note: null };
    else if (run.phase === 'thinking' && !job) {
      // His raw thoughts are the model talking to itself, tool names and all: shown only if asked for.
      if (ui.thoughts && s.thinking.active && s.thinking.text) scene.below = { tone: 'thought', text: s.thinking.text };
      else if (steps.length && done === steps.length) scene.below = { tone: 'wait', text: 'Writing it up', seconds: secs, note: null };
      else if (s.activity.length || now - run.phaseSince > 6000) scene.below = { tone: 'wait', text: 'Thinking it over', seconds: secs, note: null };   // between jobs at once; before the first one, after a moment
    } else if (run.phase === 'replying' && s.reply.text) scene.below = { tone: 'stream', text: s.reply.text };
  } else if (o?.kind === 'error' && now - o.at < 300000) scene.below = { tone: 'plain', text: o.detail === 'connection lost' ? 'Lost the connection part way.' : 'Couldn’t get an answer.', retry: lastUser?.text ?? null };   // stays until the next request (five minutes at most), with a way to ask again
  else if (o?.kind === 'aborted' && now - o.at < 2500) scene.below = { tone: 'plain', text: 'Stopped' };
  else if (o?.kind === 'ok' && now - o.at < 20000) { const last = s.messages[s.messages.length - 1]; if (last?.role === 'assistant') scene.below = { tone: 'stream', text: last.text, done: true }; }

  // --- cards: something needs the owner ---
  if (v.status === 'heard') scene.card = { kind: 'heard', id: v.id, text: v.text, since: v.since, side: 'left', tall: false, withPicture: s.look.status === 'ready' };   // your side: it is your words
  else if (s.questions.length) scene.card = { kind: 'question', question: s.questions[0], more: s.questions.length - 1, side: 'right', tall: true };
  else if (s.approvals.length) scene.card = { kind: 'approval', approval: s.approvals[0], more: s.approvals.length - 1, side: 'right', tall: true };
  else if (s.look.status !== 'none' && !run) scene.card = { kind: 'look', look: s.look, side: 'right', tall: true };   // a picture he is holding, waiting for what you want to know about it

  // --- above him: what you said ---
  const spokeLately = speaking && o && now - o.at < 180000;
  // A request that failed or was stopped stays as a quiet line with a hollow mark until the next one (or until he sleeps).
  if (lastUser && !run && o && (o.kind === 'error' || o.kind === 'aborted') && v.status === 'off') { if (!ui.asleep) { scene.above = lastUser.text; scene.undone = o.kind === 'aborted' ? 'stopped' : 'did not finish'; } }
  else if (lastUser && (run || recent || spokeLately) && v.status === 'off') { scene.above = lastUser.text; scene.queued = queuedN; }

  // --- his work: the job in hand, the ones before it, the plan ---
  if (working && (s.activity.length || steps.length)) {
    const jobs = [...s.activity].reverse().slice(0, 6).map(a => ({ id: a.id, live: a === job || a.status === 'running', failed: Boolean(a.isError), startedAt: a.startedAt ?? null, endedAt: a.endedAt ?? null, ...describeActivity(a) }));   // every running job is live, parallel ones too
    const before = jobs.filter(j => !(job && j.id === job.id));
    // `just`: the job that ended a moment ago, for where there is room for one line only (it says what was done, briefly, then goes)
    scene.work = { job: job ? jobs.find(j => j.id === job.id) : null, before, just: !job && before[0]?.endedAt ? before[0] : null, plan: steps.length ? { steps, done, total: steps.length } : null };
  }
  const stoppedAt = !run && o?.kind === 'aborted' && now - o.at < STOPPED_KEEP_MS && v.status === 'off' && !speaking ? o : null;
  if (stoppedAt && (s.activity.length || steps.length)) {
    const jobs = [...s.activity].reverse().slice(0, 6).map(a => ({ id: a.id, live: false, failed: Boolean(a.isError), startedAt: a.startedAt ?? null, endedAt: a.endedAt ?? null, ...describeActivity(a) }));
    scene.work = { job: null, before: jobs, just: null, plan: steps.length ? { steps, done, total: steps.length } : null, stopped: true };
  }
  if (stoppedAt && !scene.card) scene.below = { tone: 'plain', text: steps.length && done < steps.length ? `Stopped at step ${done + 1} of ${steps.length}` : 'Stopped', retry: lastUser?.text ?? null };
  // The same in one line, for when he is small: no run is ever on screen without a line saying what he is doing.
  if (run) {
    const j = scene.work?.job;
    const text = j ? `${j.verb} ${j.what}` : scene.below?.tone === 'wait' ? scene.below.text : run.phase === 'replying' ? (canSpeak ? 'Answering' : 'Writing his answer') : run.phase === 'asking' ? 'Waiting for your answer' : run.phase === 'waking' ? 'Starting the reply model' : steps.length && done === steps.length ? 'Writing it up' : 'Thinking it over';
    scene.strip = { text, kind: j?.kind ?? null, seconds: j ? null : scene.below?.tone === 'wait' ? scene.below.seconds : secs, plan: steps.length ? { done, total: steps.length, steps } : null };
    if (['listening', 'transcribing'].includes(v.status) && scene.below?.tone === 'plain') scene.strip = { text: scene.below.text, seconds: null };
  } else if (scene.below?.tone === 'plain') scene.strip = { text: scene.below.text, seconds: null };
  scene.stop = Boolean(run) || speaking;

  // --- at rest: the house at a glance ---
  if (s.home?.available && (s.home.climate || s.home.weather)) scene.house = s.home;

  // --- which arrangement ---
  const somethingOn = Boolean(run || scene.below || scene.card || scene.above || v.status !== 'off');
  // With no voice, a reply is something to read as it arrives. A short one (three lines or so) goes where his spoken words
  // would, and he stays large; the conversation in writing opens only for more than that.
  const long = (t) => (t?.length ?? 0) > LONG_REPLY;
  const lastMsg = s.messages[s.messages.length - 1];
  const mustRead = Boolean(run && run.phase === 'replying' && !canSpeak && long(s.reply.text)) || Boolean(!run && !canSpeak && o?.kind === 'ok' && now - o.at < 45000 && !ui.dismissedRead && lastMsg?.role === 'assistant' && long(lastMsg.text));
  const writing = ui.reading || (mustRead && !scene.card);
  // Typing on a real keyboard needs only the field, so he stays large with the field under him. His own keyboard takes
  // half the screen, and a draft longer than a line needs room too: then he is small, above the writing.
  scene.mode = ui.typing && (ui.ownKeys || ui.longDraft || writing) ? 'type' : writing ? 'read' : (somethingOn || ui.typing) ? 'talk' : 'rest';
  scene.field = ui.typing && scene.mode === 'talk';
  if (scene.mode === 'read' || scene.mode === 'type') { scene.below = null; scene.above = null; scene.work = null; } else scene.strip = null;
  if (scene.mode !== 'rest') scene.house = null;
  // A house camera takes the screen (he makes room and looks at it with you), except while you are typing.
  if (s.watch?.status === 'live' && !ui.typing) { scene.watch = s.watch; scene.mode = 'watch'; scene.above = scene.below = scene.work = scene.strip = scene.house = scene.card = null; }
  return scene;
}
