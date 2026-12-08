// Turns the gateway's event stream into one small state object the face can draw from.
// Pure: reduce(state, input) -> state. No I/O, no clocks (every input carries its own time).
//
// Inputs:
//   { type: 'gateway', event, payload, at }      an event frame from the gateway (or a recording)
//   { type: 'local', name, ...data, at }         something the bridge itself did or learned
//
// Normalize gateway messages into the state rendered by the local face.

import { matchesConversation } from './session-scope.mjs';

export const PHASES = ['idle', 'sending', 'queued', 'preparing', 'waking', 'model-wait', 'thinking', 'working', 'replying', 'asking'];

// Tools that are the agent's own housekeeping, not something worth showing as activity.
const HOUSEKEEPING = new Set(['tool_describe', 'dispatch_action', 'progress_card', 'update_plan', 'ask_user', 'tool_search']);
const INNER_CALL = /^tool_call:([^:]+):/;
const THINKING_TAIL = 900;
const MAX_ACTIVITY = 40;
const MAX_MESSAGES = 200;

export function initialState() {
  return {
    connection: { status: 'offline', detail: null, pairingRequestId: null, since: null },
    agent: { id: null, name: null, model: null, provider: null },
    sessionKey: null,
    run: null,            // { runId, userId, phase, startedAt, phaseSince, modelSeenAt, firstTextAt, modelWaitMs, toolCount }
    thinking: { text: '', active: false },
    reply: { text: '', streaming: false, messageId: null },
    activity: [],         // newest last: { id, name, title, detail, status, startedAt, endedAt, isError }
    plan: null,           // { revision, steps: [{ step, status }], note, updatedAt }
    goal: null,           // { objective, status }
    questions: [],        // pending: { id, items: [{ questionId, header, question, options: [{ label, value }], multiSelect, allowOther }], askedAt, expiresAt }
    approvals: [],        // pending, display only: { id, kind, title, askedAt }
    messages: [],         // { id, role: 'user' | 'assistant', text, at, runId, state: 'ok' | 'aborted' | 'error' | 'sending' }
    lastOutcome: null,    // { kind: 'ok' | 'aborted' | 'error', at, detail }
    voice: { status: 'off', level: 0, speaking: false, id: null, text: null, detail: null, since: null }, // off | listening | transcribing | heard | error
    speech: { status: 'off', muted: false, level: 0, text: null, startedAt: null, durationMs: 0, available: false },   // his own voice, and the sentence being spoken
    wake: { on: false, phrase: 'Hey Astro', available: false, since: null },   // listening for the phrase; `since` is when it was last switched
    home: { available: false, climate: null, weather: null, air: null, night: false, timers: [] },   // the house at a glance, from Home Assistant when the owner has allowed it
    look: { status: 'none', id: null, title: null, width: 0, height: 0, detail: null, since: null },   // a picture he has taken and is holding: none | taking | ready | failed
    watch: { status: 'none', id: null, camera: null, title: null, reason: null, since: null, config: null, dataChannel: null, demo: false },   // a house camera shown live: none | live. reason: motion | asked
    device: { osk: false, keyboard: false, camera: false, mic: true },
    rev: 0,
  };
}

const outerId = (toolCallId) => { const m = INNER_CALL.exec(toolCallId ?? ''); return m ? m[1] : toolCallId; };

/**
 * The model's private reasoning sometimes arrives inside its answer instead of beside it. None of it may be shown or
 * spoken. Handled here, where every reply's text is put together:
 *   <think> ... </think>   (also <thinking>, <reasoning>, <analysis>, and the ◁think▷ spelling): the block is removed;
 *   an opening mark with no end yet: everything from it on is held back until the end arrives;
 *   an end mark with no opening (the template dropped it): everything before the last end mark was reasoning.
 * Text with no marks at all is left alone: it cannot be told from an answer.
 */
const THINK = '(?:think|thinking|thought|reasoning|analysis)';
const BLOCK = new RegExp(`<${THINK}\\b[^>]*>[\\s\\S]*?<\\/${THINK}\\s*>|◁${THINK}▷[\\s\\S]*?◁\\/${THINK}▷`, 'gi');
const OPEN = new RegExp(`<${THINK}\\b[^>]*>|◁${THINK}▷`, 'i');
const CLOSE = new RegExp(`<\\/${THINK}\\s*>|◁\\/${THINK}▷`, 'gi');
const PART = /<\/?[a-z]{0,9}$|◁\/?[a-z]{0,9}$/i;   // the start of a mark that has not all arrived yet
export function stripReasoning(text, streaming = false) {
  let t = String(text ?? ''); if (!/[<◁]/.test(t)) return t;
  t = t.replace(BLOCK, '');
  let last = -1, m; CLOSE.lastIndex = 0; while ((m = CLOSE.exec(t))) last = m.index + m[0].length;
  if (last >= 0) t = t.slice(last);
  const o = OPEN.exec(t); if (o) t = t.slice(0, o.index);
  if (streaming) t = t.replace(PART, '');
  return t.replace(/^\s+/, '');
}

function textOf(message) {
  if (!message) return '';
  if (typeof message.content === 'string') return message.content;
  if (Array.isArray(message.content)) return message.content.filter(b => b?.type === 'text' && typeof b.text === 'string').map(b => b.text).join('');
  return typeof message.text === 'string' ? message.text : '';
}

function setPhase(s, phase, at) {
  if (!s.run || s.run.phase === phase) return;
  s.run = { ...s.run, phase, phaseSince: at };
}

function detailFor(name, args) {
  if (!args || typeof args !== 'object') return null;
  if (typeof args.query === 'string') return args.query;
  if (typeof args.url === 'string') return args.url;
  if (typeof args.path === 'string') return args.path;
  if (typeof args.command === 'string') return args.command;
  return null;
}

function upsertActivity(s, id, patch) {
  const i = s.activity.findIndex(a => a.id === id);
  if (i >= 0) s.activity = s.activity.map((a, k) => (k === i ? { ...a, ...patch } : a));
  else s.activity = [...s.activity, { id, name: null, title: null, detail: null, status: 'running', startedAt: null, endedAt: null, isError: false, ...patch }].slice(-MAX_ACTIVITY);
}

/** Is this reply already in the conversation? (the same row, or the same words among the last few) */
function hasReply(s, id, text, runId) {
  const norm = (t) => String(t).replace(/\s+/g, ' ').trim(); const want = norm(text);
  const same = (a, b) => a === b || (Math.min(a.length, b.length) >= 20 && (a.startsWith(b) || b.startsWith(a)));   // a reply cut short is stored a little longer or shorter than it was shown
  return s.messages.slice(-8).some(x => x.role === 'assistant' && ((id && x.id === id) || ((!runId || !x.runId || runId === x.runId) && same(norm(x.text), want))));
}

// Keep the reply to an earlier turn ahead of requests submitted while it was in progress.
function addReply(s, message) {
  const owner = s.messages.findIndex(m => m.role === 'user' && (m.id === s.run?.userId && s.run?.runId === message.runId || message.runId && m.runId === message.runId));
  const index = owner < 0 ? -1 : s.messages.findIndex((m, i) => i > owner && m.role === 'user' && !m.answer);
  const messages = s.messages.slice();
  messages.splice(index < 0 ? messages.length : index, 0, message);
  s.messages = messages.slice(-MAX_MESSAGES);
}

function startTurn(s, userId, runId, phase, at) {
  s.run = { runId, userId, phase, startedAt: at, phaseSince: at, modelSeenAt: null, firstTokenAt: null, firstTextAt: null, modelWaitMs: null, toolCount: 0, unasked: !userId };
  s.thinking = { text: '', active: false };
  s.reply = { text: '', streaming: false, messageId: null };
  s.activity = [];
  s.plan = null;
  s.lastOutcome = null;
}

function endRun(s, kind, at, detail = null) {
  const run = s.run;
  s.run = null;
  if (run?.runId) s.doneRuns = [...(s.doneRuns ?? []), run.runId].slice(-8);   // rows of a run that has ended here bring nothing new
  s.thinking = { ...s.thinking, active: false };
  s.reply = { ...s.reply, streaming: false };
  s.activity = s.activity.map(a => (a.status === 'running' ? { ...a, status: kind === 'ok' ? 'completed' : 'stopped', endedAt: at } : a));
  s.lastOutcome = { kind, at, detail, runId: run?.runId ?? null };
}

// The gateway describes request phases. It does not report whether weights are resident.
function onRunStatus(s, d, at) {
  if (!s.run || s.run.firstTokenAt != null || ['replying', 'asking', 'working'].includes(s.run.phase)) return;
  if (d.phase === 'waiting_for_model') {
    s.run = { ...s.run, modelWaitReason: ['slot', 'response'].includes(d.waitReason) ? d.waitReason : null };
    setPhase(s, 'model-wait', at);
  } else if (d.phase === 'starting_model' && s.run.phase !== 'model-wait' && s.run.modelSeenAt == null) {
    s.run = { ...s.run, modelStartAt: s.run.modelStartAt ?? at };
    setPhase(s, 'waking', at);
  } else if (String(d.phase ?? '').startsWith('preparing') && s.run.modelStartAt == null && s.run.modelSeenAt == null && s.run.phase !== 'model-wait') {
    setPhase(s, 'preparing', at);
  }
}

function onAgent(s, p, at) {
  const d = p.data ?? {};
  switch (p.stream) {
    case 'run_status':
      onRunStatus(s, d, at);
      break;
    case 'lifecycle':
      if (d.phase === 'model' && d.model) {
        s.agent = { ...s.agent, model: d.model, provider: d.provider ?? s.agent.provider };
        if (s.run) {
          if (s.run.modelSeenAt == null) s.run = { ...s.run, modelSeenAt: at,
            modelWaitMs: s.run.modelStartAt == null ? null : Math.max(0, at - s.run.modelStartAt) };
          if (!['replying', 'asking'].includes(s.run.phase) && !(s.run.phase === 'working' && s.activity.some(a => a.status === 'running'))) {
            if (s.run.firstTokenAt != null || s.run.phase === 'working') setPhase(s, 'thinking', at);
            else { s.run = { ...s.run, modelWaitReason: 'response' }; setPhase(s, 'model-wait', at); }
          }
        }
      }
      break;
    case 'thinking':
      if (d.phase === 'persisted') { s.thinking = { ...s.thinking, active: false }; break; }
      if (s.run && !s.run.firstTokenAt) s.run = { ...s.run, firstTokenAt: at };
      s.thinking = { text: String(d.text ?? (s.thinking.text + (d.delta ?? ''))).slice(-THINKING_TAIL), active: true };
      if (s.run && s.run.phase !== 'asking') setPhase(s, 'thinking', at);
      break;
    case 'assistant': {
      if (s.run && !s.run.firstTokenAt) s.run = { ...s.run, firstTokenAt: at };
      if (s.run && !s.run.firstTextAt) s.run = { ...s.run, firstTextAt: at };
      // chat:delta carries the same text; the reply is assembled there. This only moves the phase.
      s.thinking = { ...s.thinking, active: false };
      setPhase(s, 'replying', at);
      break;
    }
    case 'item': {
      if (d.kind !== 'tool') break;
      const id = outerId(d.toolCallId ?? d.itemId);
      if (d.name === 'ask_user') { if (d.phase === 'start') setPhase(s, 'asking', at); break; }
      if (HOUSEKEEPING.has(d.name)) break;
      if (d.phase === 'start') {
        upsertActivity(s, id, { name: d.name, title: d.title ?? d.name, detail: d.meta ?? null, status: 'running', startedAt: at });   // the moment it reached the Pi: the gateway's own clock may differ, and a recording's is from another day
        if (s.run) { s.run = { ...s.run, toolCount: (s.run.toolCount ?? 0) + (INNER_CALL.test(d.toolCallId ?? '') ? 0 : 1) }; setPhase(s, 'working', at); }
      } else if (d.phase === 'end' && !INNER_CALL.test(d.toolCallId ?? '')) {
        upsertActivity(s, id, { status: d.status === 'completed' ? 'completed' : (d.status ?? 'completed'), endedAt: at });
        if (s.run && s.run.phase === 'working' && !s.activity.some(a => a.status === 'running')) setPhase(s, 'thinking', at);
      }
      break;
    }
    case 'tool': {
      if (HOUSEKEEPING.has(d.name)) break;
      const id = outerId(d.toolCallId);
      if (d.phase === 'start') { const detail = detailFor(d.name, d.args); if (detail) upsertActivity(s, id, { name: d.name, detail }); }
      else if (d.phase === 'result' && d.isError) upsertActivity(s, id, { isError: true });
      break;
    }
    case 'plan':
      if (Array.isArray(d.steps)) s.plan = { revision: s.plan?.revision ?? null, note: s.plan?.note ?? null, steps: d.steps.map(x => ({ step: String(x.step ?? ''), status: x.status ?? 'pending' })), updatedAt: at };
      break;
    default:
      break;
  }
}

function onChat(s, p, at) {
  switch (p.state) {
    case 'status':
      onRunStatus(s, p, at);
      break;
    case 'delta': {
      const full = textOf(p.message); const was = s.reply.raw ?? s.reply.text;
      const raw = full && full.length >= was.length ? full : was + (p.deltaText ?? '');
      const text = stripReasoning(raw, true);                      // what may be shown and said; the rest is kept only to find where it ends
      s.reply = { text, raw, streaming: true, messageId: s.reply.messageId };
      if (!text) break;                                            // nothing but reasoning so far: he is still thinking
      if (s.run && !s.run.firstTextAt) s.run = { ...s.run, firstTextAt: at, firstTokenAt: s.run.firstTokenAt ?? at };
      setPhase(s, 'replying', at);
      break;
    }
    case 'final': {
      const text = stripReasoning(textOf(p.message) || s.reply.raw || s.reply.text).trim();
      if (text && !hasReply(s, p.message?.__openclaw?.id, text, p.runId)) addReply(s, { id: p.message?.__openclaw?.id ?? `a:${p.runId}`, role: 'assistant', text, at, runId: p.runId ?? null, state: 'ok' });
      s.reply = { text: '', streaming: false, messageId: null };
      endRun(s, 'ok', at);
      break;
    }
    case 'aborted': {
      if (s.reply.text) addReply(s, { id: `a:${p.runId}`, role: 'assistant', text: s.reply.text, at, runId: p.runId ?? null, state: 'aborted' });
      s.reply = { text: '', streaming: false, messageId: null };
      endRun(s, 'aborted', at);
      break;
    }
    case 'error': {
      if (s.reply.text) addReply(s, { id: `a:${p.runId}`, role: 'assistant', text: s.reply.text, at, runId: p.runId ?? null, state: 'error' });
      s.reply = { text: '', streaming: false, messageId: null };
      endRun(s, 'error', at, p.errorMessage ?? p.error?.message ?? null);
      break;
    }
    default:
      break;
  }
}

function onGateway(s, event, p, at) {
  if (!matchesConversation(p, s.sessionKey, s.run?.runId, event)) return;
  if (p.runId && ['chat', 'agent'].includes(event)) {
    if (s.doneRuns?.includes(p.runId)) return;
    const turn = s.messages.find(m => m.role === 'user' && (m.runId === p.runId || m.id === `u:${p.runId}`));
    if (!s.run && turn && turn.state === 'queued') {
      s.messages = s.messages.map(m => m === turn ? { ...m, state: 'ok' } : m);
      startTurn(s, turn.id, p.runId, 'queued', at);
    }
    if (turn && s.run?.userId === turn.id && !s.run.runId) s.run = { ...s.run, runId: p.runId };
    if (turn && s.run && s.run.userId !== turn.id && s.run.runId !== p.runId) return;
  }
  switch (event) {
    case 'chat':
      // A reply nobody asked for just now (the agent following up, a reminder it set, a helper's result)
      // is a reply all the same: it becomes the run on screen and is shown like any other.
      if (!s.run && p.runId && (p.state === 'delta' || p.state === 'status')) s.run = { runId: p.runId, phase: 'queued', startedAt: at, phaseSince: at, modelSeenAt: null, firstTokenAt: null, firstTextAt: null, modelWaitMs: null, toolCount: 0, unasked: true };
      if (!s.run || !p.runId || !s.run.runId || p.runId === s.run.runId) onChat(s, p, at);
      break;
    case 'session.message': {
      // Every row of the conversation is announced here. One that did not come through the run on
      // screen (said while he was busy with something else, or with no run at all) is added from this.
      const m = p.message; if (!m || m.role !== 'assistant') break;
      const text = stripReasoning(textOf(m)).trim(); if (!text) break;
      const rid = p.runId ?? p.clientRunId ?? null;
      if (s.run && (!rid || !s.run.runId || rid === s.run.runId)) break;       // the reply being written on screen: its own events bring it
      if (rid && (s.doneRuns ?? []).includes(rid)) break;                      // a run that was shown here and has ended (finished, or stopped part way)
      if (hasReply(s, m.__openclaw?.id, text, rid)) break;
      addReply(s, { id: m.__openclaw?.id ?? `r:${at}`, role: 'assistant', text, at, runId: rid, state: 'ok' });
      if (!s.run) s.lastOutcome = { kind: 'ok', at, detail: null, runId: rid };
      break;
    }
    case 'agent': if (s.run && (!p.runId || !s.run.runId || p.runId === s.run.runId)) onAgent(s, p, at); break;
    case 'session.tool': if (s.run) onAgent(s, { ...p, stream: p.stream ?? 'tool' }, at); break;
    case 'question.requested':
      if (typeof p.id === 'string' && p.id) {
        s.questions = [...s.questions.filter(q => q.id !== p.id), {
          id: p.id, askedAt: p.createdAtMs ?? at, seenAt: at, expiresAt: p.expiresAtMs ?? null,
          items: (p.questions ?? []).map(q => ({ questionId: q.questionId, header: q.header ?? null, question: q.question ?? '', multiSelect: Boolean(q.multiSelect), allowOther: Boolean(q.isOther), options: (q.options ?? []).map(o => ({ label: o.label, value: o.value ?? o.label, description: o.description ?? null })) })),
        }];
        setPhase(s, 'asking', at);
      }
      break;
    case 'question.resolved':
      s.questions = s.questions.filter(q => q.id !== p.id);
      if (s.run && s.run.phase === 'asking' && !s.questions.length) setPhase(s, 'thinking', at);
      break;
    case 'exec.approval.requested': case 'plugin.approval.requested': case 'openclaw.approval.requested': {
      const r = p.request ?? {};
      s.approvals = [...s.approvals.filter(a => a.id !== p.id), { id: p.id, kind: event.split('.')[0], title: r.command ?? r.title ?? r.description ?? 'A step needs your approval', askedAt: p.createdAtMs ?? at, seenAt: at }];
      break;
    }
    case 'exec.approval.resolved': case 'plugin.approval.resolved': case 'openclaw.approval.resolved':
      s.approvals = s.approvals.filter(a => a.id !== p.id);
      break;
    case 'sessions.changed': {
      const row = p.session ?? p.row ?? null;
      if (row && (row.key ?? p.sessionKey ?? p.key) === s.sessionKey && row.goal !== undefined) s.goal = row.goal ? { objective: row.goal.objective ?? '', status: row.goal.status ?? 'active' } : null;
      break;
    }
    default:
      break;
  }
}

function onLocal(s, input) {
  const at = input.at;
  switch (input.name) {
    case 'connection':
      s.connection = { status: input.status, detail: input.detail ?? null, pairingRequestId: input.pairingRequestId ?? null, since: s.connection.status === input.status ? (s.connection.since ?? at) : at,
        back: input.status === 'online' && ['connecting', 'auth-problem'].includes(s.connection.status) && Boolean(s.connection.wasOnline), wasOnline: s.connection.wasOnline || input.status === 'online' };   // `back`: he had been online, lost it, and has it again
      if (input.status !== 'online' && s.run) endRun(s, 'error', at, 'connection lost');
      break;
    case 'hello':
      if (s.sessionKey && input.sessionKey && s.sessionKey !== input.sessionKey) {
        const clean = initialState();
        for (const k of ['agent', 'run', 'thinking', 'reply', 'activity', 'plan', 'goal', 'questions', 'approvals', 'messages', 'lastOutcome', 'voice', 'speech']) s[k] = clean[k];
        s.doneRuns = [];
      }
      s.sessionKey = input.sessionKey ?? s.sessionKey;
      s.agent = { ...s.agent, id: input.agentId ?? s.agent.id, name: input.agentName ?? s.agent.name };
      break;
    case 'history':
      s.messages = (input.messages ?? []).slice(-MAX_MESSAGES);
      break;
    case 'send': {
      if (s.voice.status === 'heard') s.voice = { status: 'off', level: 0, speaking: false, id: null, text: null, detail: null, since: at };
      const userId = `u:${input.idempotencyKey}`;
      s.messages = [...s.messages, { id: userId, role: 'user', text: input.text, at, runId: input.idempotencyKey, state: s.run ? 'queued' : 'ok', picture: Boolean(input.picture) }].slice(-MAX_MESSAGES);
      if (input.picture) s.look = { status: 'none', id: null, title: null, width: 0, height: 0, detail: null, since: at };
      if (!s.run) startTurn(s, userId, null, 'sending', at);
      break;
    }
    case 'send-ack': {
      const userId = input.idempotencyKey ? `u:${input.idempotencyKey}` : s.run?.userId;
      if (!userId) break;
      s.messages = s.messages.map(m => m.id === userId ? { ...m, runId: input.runId ?? m.runId } : m);
      if (s.run?.userId === userId) {
        s.run = { ...s.run, runId: input.runId ?? s.run.runId };
        if (s.run.phase === 'sending') setPhase(s, 'queued', at);
      }
      break;
    }
    case 'send-failed': {
      const userId = input.idempotencyKey ? `u:${input.idempotencyKey}` : s.run?.userId;
      s.messages = s.messages.map(m => m.id === userId ? { ...m, state: 'error' } : m);
      if (s.run?.userId === userId) endRun(s, 'error', at, input.detail ?? 'could not send');
      break;
    }
    case 'progress-card':
      if (input.card) s.plan = { revision: input.card.revision ?? null, note: input.card.markdown ?? null, steps: Array.isArray(input.card.steps) ? input.card.steps.map(x => ({ step: String(x.step ?? ''), status: x.status ?? 'pending' })) : (s.plan?.steps ?? []), updatedAt: input.card.updatedAt ?? at };
      break;
    case 'question-answered':
      s.questions = s.questions.filter(q => q.id !== input.id);
      if (input.text) s.messages = [...s.messages, { id: `q:${input.id}`, role: 'user', text: String(input.text).slice(0, 400), at, runId: null, state: 'ok', answer: true }].slice(-MAX_MESSAGES);   // what you answered stays on screen as a line of yours
      break;
    case 'voice': {
      const v = s.voice;
      if (input.status === 'listening') s.voice = { status: 'listening', level: input.level ?? 0, speaking: Boolean(input.speaking), id: input.id, text: null, detail: null, since: v.status === 'listening' && v.id === input.id ? v.since : at };
      else if (input.status === 'transcribing') s.voice = { status: 'transcribing', level: 0, speaking: false, id: input.id, text: null, detail: null, since: at };
      else if (input.status === 'heard') s.voice = { status: 'heard', level: 0, speaking: false, id: input.id, text: input.text, detail: null, since: at };
      else if (input.status === 'error') s.voice = { status: 'error', level: 0, speaking: false, id: input.id ?? null, text: null, detail: input.detail ?? null, since: at };
      else s.voice = { status: 'off', level: 0, speaking: false, id: null, text: null, detail: input.detail ?? null, since: at };
      break;
    }
    case 'speech': {
      const sp = { ...s.speech };
      if (input.status) sp.status = input.status;
      if (input.muted !== undefined) sp.muted = Boolean(input.muted);
      if (input.available !== undefined) sp.available = Boolean(input.available);
      if (input.level !== undefined) sp.level = input.level; else if (input.status === 'off') sp.level = 0;
      if (input.text !== undefined) { sp.text = input.text; sp.startedAt = input.startedAt ?? null; sp.durationMs = input.durationMs ?? 0; sp.mouth = input.mouth ?? null; }   // mouth: what his mouth does for this sentence (see mouth.mjs)
      s.speech = sp;
      break;
    }
    case 'note':   // something said and answered here, without the agent (a timer, say)
      s.messages = [...s.messages, { id: `n:${at}:${s.messages.length}`, role: input.role === 'user' ? 'user' : 'assistant', text: String(input.text ?? '').slice(0, 600), at, runId: null, state: 'ok', local: true }].slice(-MAX_MESSAGES);
      if (input.role !== 'user') s.lastOutcome = { kind: 'ok', at, detail: null, runId: null, local: true };
      else if (s.voice.status === 'heard') s.voice = { status: 'off', level: 0, speaking: false, id: null, text: null, detail: null, since: at };
      break;
    case 'home':
      s.home = { available: Boolean(input.available), climate: input.climate ?? null, weather: input.weather ?? null, air: input.air ?? null, night: Boolean(input.night), timers: Array.isArray(input.timers) ? input.timers.slice(0, 6) : [] };
      break;
    case 'look':
      s.look = { status: input.status ?? 'none', id: input.id ?? null, title: input.title ?? null, width: input.width ?? 0, height: input.height ?? 0, detail: input.detail ?? null, since: at };
      break;
    case 'watch':
      s.watch = input.status === 'live'
        ? { status: 'live', id: input.id ?? null, camera: input.camera ?? null, title: input.title ?? null, reason: input.reason ?? 'asked', at: input.at ?? null, since: at, config: input.config ?? null, dataChannel: input.dataChannel ?? null, demo: Boolean(input.demo) }
        : { status: 'none', id: null, camera: null, title: null, reason: null, since: at, config: null, dataChannel: null, demo: false };
      break;
    case 'wake':
      s.wake = { on: Boolean(input.on), phrase: input.phrase ?? s.wake.phrase, available: Boolean(input.available), since: input.switched ? at : s.wake.since };
      if (input.loadingModel === true) s.wake.loadingModel = true;
      if (input.detector != null) s.wake.detector = ['local', 'remote'].includes(input.detector) ? input.detector : 'unavailable';
      break;
    case 'device':
      s.device = { ...s.device, ...Object.fromEntries(Object.entries(input).filter(([k]) => ['osk', 'keyboard', 'camera', 'mic'].includes(k))) };
      break;
    default:
      break;
  }
}

export function reduce(state, input) {
  const s = { ...state };
  if (input.type === 'gateway') onGateway(s, input.event, input.payload ?? {}, input.at);
  else if (input.type === 'local') onLocal(s, input);
  s.rev = state.rev + 1;
  return s;
}
