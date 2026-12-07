// A house camera, live, in the space under him.
//
// Home Assistant does the hand-shake with the camera's maker, through the bridge (which holds the
// token); this page only receives the picture. Nothing is recorded or kept. A touch anywhere on the
// picture puts it away. In a recorded scenario a stand-in picture is drawn and no camera is asked.
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };

export function mountWatch(root, store, ui) {
  const frame = el('button', 'frame'); frame.type = 'button'; frame.setAttribute('aria-label', 'Put the camera away');
  const video = el('video'); video.autoplay = true; video.muted = true; video.playsInline = true; video.disablePictureInPicture = true;
  const canvas = el('canvas'); canvas.width = 640; canvas.height = 360;
  const wait = el('span', 'wait');
  const bar = el('div', 'bar'); const dot = el('i', 'live'); const name = el('b'); const why = el('span', 'why'); const hint = el('span', 'hint', 'Touch the picture to put it away');
  bar.append(dot, name, why, hint); frame.append(video, canvas, wait); root.append(frame, bar);
  let cur = null;                                          // { id, pc, off, timer, raf }
  const close = (reason) => store.command('watch-close', { why: reason });
  frame.addEventListener('click', () => { ui.touch(); close('tap'); });

  function end() {
    if (!cur) return;
    try { cur.pc?.close(); } catch {}
    cur.off?.(); clearTimeout(cur.timer); cancelAnimationFrame(cur.raf); video.srcObject = null; cur = null;
    root.classList.remove('playing', 'failed', 'standin');
  }
  function fail(me) {
    if (cur !== me || root.classList.contains('failed')) return;
    root.classList.add('failed'); wait.textContent = 'The camera did not answer'; clearTimeout(me.timer);
    me.timer = setTimeout(() => { if (cur === me) close('failed'); }, 3500);
  }
  /** For a recorded scenario: a plain moving picture (a figure crossing a yard), so the view can be judged without a camera. */
  function standIn(me) {
    root.classList.add('standin', 'playing'); const g = canvas.getContext('2d'); const t0 = performance.now();
    const draw = (t) => {
      if (cur !== me) return; const s = (t - t0) / 1000;
      g.fillStyle = '#2a2f3a'; g.fillRect(0, 0, 640, 360); g.fillStyle = '#3b4252'; g.fillRect(0, 210, 640, 150); g.fillStyle = '#4c566a'; g.fillRect(60, 90, 150, 120); g.fillRect(430, 60, 170, 150);
      const x = ((s * 70) % 760) - 60; g.fillStyle = '#d8dee9'; g.fillRect(x, 170 + Math.sin(s * 6) * 3, 26, 70); g.fillRect(x + 3, 146 + Math.sin(s * 6) * 3, 20, 20);
      g.fillStyle = 'rgba(255,255,255,.75)'; g.font = '600 15px sans-serif'; g.fillText('stand-in picture', 16, 344);
      me.raf = requestAnimationFrame(draw);
    };
    me.raf = requestAnimationFrame(draw);
  }
  async function begin(w) {
    const me = cur = { id: w.id, pc: null, off: null, timer: null, raf: 0 };
    root.classList.remove('playing', 'failed', 'standin');
    const title = String(w.title ?? 'Camera'); name.textContent = title;
    const mins = w.at ? Math.round((store.now() - w.at) / 60000) : 0;                     // the news can be a minute old (see the bridge's home.mjs)
    why.textContent = w.reason !== 'motion' ? 'Live' : mins < 1 ? 'Something moved' : mins === 1 ? 'Something moved a minute ago' : `Something moved ${mins} minutes ago`;
    wait.textContent = `Opening the ${title.toLowerCase()} camera`;
    if (w.demo) { standIn(me); return; }
    try {
      const pc = me.pc = new RTCPeerConnection(w.config ?? {});
      pc.addTransceiver('audio', { direction: 'recvonly' }); pc.addTransceiver('video', { direction: 'recvonly' });
      if (w.dataChannel) pc.createDataChannel(w.dataChannel);
      const stream = new MediaStream(); video.srcObject = stream;
      pc.ontrack = (ev) => { if (ev.track.kind === 'video') { stream.addTrack(ev.track); video.play().catch(() => {}); } };
      let session = false; const held = [];
      const pass = (c) => store.command('watch-candidate', { watch: w.id, candidate: c });
      pc.onicecandidate = (ev) => { if (!ev.candidate) return; const c = { candidate: ev.candidate.candidate, sdpMid: ev.candidate.sdpMid, sdpMLineIndex: ev.candidate.sdpMLineIndex }; if (session) pass(c); else held.push(c); };
      me.off = store.on('watch-rtc', (m) => {
        if (cur !== me || m.id !== w.id) return; const ev = m.event ?? {};
        if (ev.type === 'session') { session = true; for (const c of held.splice(0)) pass(c); }
        else if (ev.type === 'answer') pc.setRemoteDescription({ type: 'answer', sdp: ev.answer }).catch(() => fail(me));
        else if (ev.type === 'candidate' && ev.candidate) pc.addIceCandidate(ev.candidate).catch(() => {});
        else if (ev.type === 'error') fail(me);
      });
      pc.onconnectionstatechange = () => { if (cur === me && pc.connectionState === 'failed') fail(me); };
      video.onplaying = () => { if (cur === me) { root.classList.add('playing'); clearTimeout(me.timer); } };
      const offer = await pc.createOffer(); await pc.setLocalDescription(offer);
      me.timer = setTimeout(() => fail(me), 15000);       // no picture in fifteen seconds: say so, then go
      const r = await store.command('watch-offer', { watch: w.id, offer: offer.sdp });
      if (cur === me && !r.ok) fail(me);
    } catch { fail(me); }
  }
  /** w: the camera to show (the state's `watch`), or null. Returns whether it is showing. */
  return function update(w) {
    if (!w) { if (cur) end(); return false; }
    if (!cur || cur.id !== w.id) { end(); begin(w); }
    return true;
  };
}
