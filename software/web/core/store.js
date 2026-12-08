// The page's line to the bridge: one WebSocket, the latest state, and commands that get an answer.
export class Store {
  constructor() { this.state = null; this.listeners = new Set(); this.handlers = new Map(); this.pending = new Map(); this.nextId = 1; this.offset = 0; this.linked = false; this.retry = 400; this.connect(); }
  connect() {
    const ws = new WebSocket(`ws://${location.host}/ws${location.search}`); this.ws = ws;
    ws.onopen = () => { this.retry = 400; };   // the old snapshot stays stale until this socket sends its own
    ws.onmessage = (e) => {
      if (ws !== this.ws || ws.readyState !== 1) return;
      const m = JSON.parse(e.data);
      if (m.type === 'state') { this.linked = true; this.state = m.state; this.offset = m.now - Date.now(); this.born = m.born ?? m.now; this.emit(); }
      else if (m.type === 'result') { const p = this.pending.get(m.id); if (p) { this.pending.delete(m.id); p(m); } }
      else for (const fn of this.handlers.get(m.type) ?? []) fn(m);
    };
    ws.onclose = () => { if (ws !== this.ws) return; this.linked = false; this.emit(); for (const p of this.pending.values()) p({ ok: false, reason: 'bridge closed' }); this.pending.clear(); setTimeout(() => this.connect(), this.retry); this.retry = Math.min(4000, this.retry * 1.6); };
    ws.onerror = () => {};
  }
  /** Keep the last layout during a local reconnect, but an old snapshot cannot confirm live capture. */
  displayState(lostAt) {
    if (this.linked || !this.state) return this.state;
    return { ...this.state, connection: { ...this.state.connection, status: 'local', since: lostAt },
      voice: { ...this.state.voice, status: 'off', level: 0, speaking: false } };
  }
  /** The bridge's clock, so "how long ago" is right whatever this page's clock says. */
  now() { return Date.now() + this.offset; }
  /** Other messages from the bridge (the live view's hand-shake). Returns a function that stops listening. */
  on(type, fn) { if (!this.handlers.has(type)) this.handlers.set(type, new Set()); this.handlers.get(type).add(fn); return () => this.handlers.get(type)?.delete(fn); }
  subscribe(fn) { this.listeners.add(fn); if (this.state) fn(this.state); return () => this.listeners.delete(fn); }
  emit() { for (const fn of this.listeners) fn(this.state); }
  command(type, data = {}) {
    return new Promise((resolve) => {
      if (!this.linked || !this.ws || this.ws.readyState !== 1) { resolve({ ok: false, reason: 'not connected' }); return; }
      const id = this.nextId++; this.pending.set(id, resolve); this.ws.send(JSON.stringify({ type, id, ...data }));
      setTimeout(() => { if (this.pending.delete(id)) resolve({ ok: false, reason: 'no answer' }); }, 15000);
    });
  }
}
