(() => {
  const ROWS = ["qwertyuiop", "asdfghjkl;'", "zxcvbnm,./"];
  const mirrorOf = (key, online) => {
    const row = ROWS.find((r) => r.includes(key)); if (!row) return key;
    const keys = [...row].filter((k) => online.includes(k)); const i = keys.indexOf(key);
    return i < 0 ? key : keys[keys.length - 1 - i];
  };
  const makeBot = (skip) => {
    const e = window.batchot, s = e.state; const holding = new Map(); const ignored = new Map();
    return (frames) => {
      if (s.phase === 'Overflow') { holding.clear(); if (skip < 1 && frames % 2 === 0) { const k = s.keys[frames % s.keys.length] || 'd'; e.keyDown(k); e.keyUp(k); } return; }
      if (s.phase !== 'Playing') { holding.clear(); return; }
      const mirror = (s.fx.mirror || 0) > 0;
      for (const [key, sess] of holding) if (sess.status !== 'streaming' || sess.via !== key) { e.keyUp(key); holding.delete(key); }
      for (const sess of s.sessions) {
        if (sess.fixture) continue;
        if (sess.status !== 'waiting' && sess.status !== 'asking') continue;
        const turn = sess.turns[sess.turn]; const ask = sess.status === 'asking' ? (turn.asks || [])[sess.asked] : null;
        if (turn.mode === 'trap' || (ask && ask.trap)) continue;
        const id = sess.id + ':' + sess.turn; if (!ignored.has(id)) ignored.set(id, Math.random() < skip); if (ignored.get(id)) continue;
        const key = mirror ? mirrorOf(sess.key, s.keys) : sess.key; if (s.held[key]) continue;
        e.keyDown(key);
        if (sess.status === 'streaming' && sess.via === key) holding.set(key, sess); else e.keyUp(key);
      }
    };
  };
  // Fast-forward with a bot until stop(state).
  window.ff = (skip, stop, maxSeconds = 900) => new Promise((resolve) => {
    const e = window.batchot, s = e.state; const bot = makeBot(skip); let frames = 0;
    const chunk = () => {
      for (let i = 0; i < 240; i++) {
        frames++; e.frame(1 / 60); bot(frames);
        if (stop(s) || frames > maxSeconds * 60) return resolve({ phase: s.phase, level: s.level, t: +s.t.toFixed(1), score: Math.round(s.score), keys: s.keys.length, sessions: s.sessions.length });
      }
      setTimeout(chunk, 0);
    };
    chunk();
  });
  // Real-time bot.
  window.rt = (skip) => { if (window.__rt) clearInterval(window.__rt); const bot = makeBot(skip); let f = 0; window.__rt = setInterval(() => bot(++f), 8); };
})();
