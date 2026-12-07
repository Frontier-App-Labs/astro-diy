// Gateway broadcasts and question.list can include every conversation on the gateway.
// Only transport metadata can establish ownership. User text and tool arguments cannot.
export function matchesConversation(payload, sessionKey, activeRunId = null, event = '') {
  if (typeof sessionKey !== 'string' || !sessionKey || !payload || typeof payload !== 'object') return false;
  const p = payload;
  const envelopes = [p, p.request, p.approval, p.approval?.request, p.metadata,
    p.request?.metadata, p.approval?.metadata, p.source, p.request?.source, p.approval?.source];
  const sessions = envelopes.flatMap(x => [x?.sessionKey, x?.sourceSessionKey]).filter(x => x != null);
  if (event === 'sessions.changed') sessions.push(...[p.key, p.session?.key, p.row?.key].filter(x => x != null));
  if (sessions.length) return sessions.every(key => key === sessionKey);
  const runs = envelopes.flatMap(x => [x?.runId, x?.clientRunId]).filter(x => x != null);
  return typeof activeRunId === 'string' && activeRunId !== '' && runs.length > 0 && runs.every(id => id === activeRunId);
}

// A global snapshot has no run subscription. Each retained row must explicitly identify its session.
export function sessionQuestions(result, key) {
  return (Array.isArray(result?.questions) ? result.questions : []).filter(q => matchesConversation(q, key));
}

// Save only the expected response fields. A subscription acknowledgement can contain a global snapshot.
export function recordingResult(method, result, key) {
  switch (method) {
    case 'question.list': return { questions: sessionQuestions(result, key) };
    case 'taskSuggestions.list': return { suggestions: (Array.isArray(result?.suggestions) ? result.suggestions : []).filter(s => matchesConversation(s, key)) };
    case 'progressCard.get': return { card: matchesConversation(result?.card, key) ? result.card : null };
    case 'sessions.create': return { key: result?.key };
    case 'sessions.messages.subscribe': return result?.key === key ? { key } : {};
    case 'chat.send': return { runId: result?.runId };
    default: return {};
  }
}
