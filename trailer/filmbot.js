(() => {
  const mulberry = (a) => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  // A player with human hands: notices things late, holds a few keys at once, misses some.
  window.makeFilmBot = (opt) => {
    const e = window.batchot, s = e.state;
    const o = Object.assign({ react: [0.2, 0.5], maxHolds: 4, skip: 0.05, door: false, doorLow: 0.12, doorHigh: 0.62, shake: true, shakeDelay: 1.4, slow: {}, seed: 7 }, opt || {});
    const holding = new Map(), seen = new Map(), skipped = new Map(), taps = new Map(), darted = new Map();
    const rnd = mulberry(o.seed);
    let frame = 0, doorHold = false;
    const tap = (key) => { if (taps.has(key)) return; e.keyDown(key); taps.set(key, frame + 3); };
    return () => {
      frame++;
      const t = frame / 30;
      for (const [key, until] of taps) if (frame >= until) { e.keyUp(key); taps.delete(key); }
      if (s.phase === 'Overflow') {
        for (const k of holding.keys()) e.keyUp(k); holding.clear();
        if (frame % 2 === 0) { const ks = s.keys.filter((k) => k !== 'esc'); const k = ks[Math.floor(rnd() * ks.length)]; e.keyDown(k); e.keyUp(k); }
        return;
      }
      if (s.phase !== 'Playing') { holding.clear(); return; }
      for (const [key, sess] of holding) if (sess.status !== 'streaming' || sess.via !== key) { e.keyUp(key); holding.delete(key); }
      for (const key of Object.keys(s.nerfed)) { if (!(s.nerfed[key] > 0)) { darted.delete(key); continue; } if (!darted.has(key)) darted.set(key, t); if (o.shake && t - darted.get(key) > o.shakeDelay && frame % 9 === 0) tap(key); }
      if (o.door && t > (o.doorDelay || 0)) {
        const d = s.sessions.find((x) => x.kind === 'door');
        const m = s.meters.find((x) => x.id === 'suspicion'); const v = m ? m.value : 0;
        if (d && !(s.nerfed.esc > 0)) {
          if (!doorHold && v < o.doorLow) { e.keyDown('esc'); doorHold = true; }
          else if (doorHold && v > o.doorHigh) { e.keyUp('esc'); doorHold = false; }
        } else if (doorHold) { e.keyUp('esc'); doorHold = false; }
      }
      for (const sess of s.sessions) {
        if (sess.fixture) continue;
        if (sess.status !== 'waiting' && sess.status !== 'asking') continue;
        const turn = sess.turns[sess.turn]; const ask = sess.status === 'asking' ? (turn.asks || [])[sess.asked] : null;
        if (turn.mode === 'trap' || (ask && ask.trap)) continue;
        const id = sess.id + ':' + sess.turn + ':' + sess.asked;
        if (!seen.has(id)) { seen.set(id, t + (o.slow[sess.kind] || 0) + o.react[0] + rnd() * (o.react[1] - o.react[0])); skipped.set(id, rnd() < o.skip); }
        if (skipped.get(id) || t < seen.get(id)) continue;
        if (s.nerfed[sess.key] > 0 || s.held[sess.key] || taps.has(sess.key)) continue;
        if (holding.size >= o.maxHolds) continue;
        e.keyDown(sess.key);
        if (sess.status === 'streaming' && sess.via === sess.key) holding.set(sess.key, sess); else taps.set(sess.key, frame + 3);
      }
    };
  };
})();
