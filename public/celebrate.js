/* Oslava víťaza: konfety, ohňostroj, potlesk (syntetizovaný) a voliteľná vlastná skladba.
   Použitie: Celebration.run({ confetti, fireworks, applause, applauseUrl, music, musicUrl, musicStart, musicLength, quiet }) */
(function () {
  'use strict';

  const COLORS = ['#ff4d4d', '#ffd54a', '#45d16b', '#4fa8ff', '#ff7ad9', '#ff9f43', '#ffffff', '#d9a441'];
  const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let ctx = null; // AudioContext
  let running = null;

  function audio() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  function noiseBuffer(ac, seconds) {
    const buf = ac.createBuffer(1, Math.floor(ac.sampleRate * seconds), ac.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }

  // Tlmený výbuch ohňostroja (hlboké "bum", bez praskania).
  function pop(volume) {
    const ac = audio();
    if (!ac) return;
    const t = ac.currentTime;
    // šum cez dolnú priepusť = rachot výbuchu
    const src = ac.createBufferSource();
    src.buffer = noiseBuffer(ac, 1.2);
    const lp = ac.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(700, t);
    lp.frequency.exponentialRampToValueAtTime(120, t + 0.9);
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(volume, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.001, t + 1.1);
    src.connect(lp).connect(g).connect(ac.destination);
    src.start(t);
    // hlboký úder
    const o = ac.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(90 + Math.random() * 30, t);
    o.frequency.exponentialRampToValueAtTime(40, t + 0.5);
    const og = ac.createGain();
    og.gain.setValueAtTime(volume * 0.8, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + 0.6);
    o.connect(og).connect(ac.destination);
    o.start(t);
    o.stop(t + 0.65);
  }

  // Potlesk: veľa krátkych tlesknutí s náhodným časovaním, nábeh a doznenie.
  function applause(seconds) {
    const ac = audio();
    if (!ac) return;
    const t0 = ac.currentTime + 0.05;
    const master = ac.createGain();
    master.gain.setValueAtTime(0.0001, t0);
    master.gain.exponentialRampToValueAtTime(0.9, t0 + 0.8);
    master.gain.setValueAtTime(0.9, t0 + seconds - 1.8);
    master.gain.exponentialRampToValueAtTime(0.0001, t0 + seconds);
    master.connect(ac.destination);
    const clap = noiseBuffer(ac, 0.06);
    const claps = Math.floor(seconds * 38);
    for (let i = 0; i < claps; i++) {
      const s = ac.createBufferSource();
      s.buffer = clap;
      const bp = ac.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1000 + Math.random() * 1500;
      bp.Q.value = 1.2;
      const g = ac.createGain();
      const t = t0 + Math.random() * seconds;
      const v = 0.12 + Math.random() * 0.2;
      g.gain.setValueAtTime(v, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
      s.connect(bp).connect(g).connect(master);
      s.start(t);
    }
  }

  // Nahraté zvuky sa prehrávajú cez WebAudio, aby skladba a potlesk začali presne naraz.
  const buffers = new Map(); // url -> Promise<AudioBuffer|null>
  let voices = []; // bežiace zdroje {src, gain}
  function load(url) {
    if (!url) return Promise.resolve(null);
    if (!buffers.has(url)) {
      const ac = audio();
      buffers.set(url, !ac ? Promise.resolve(null) : fetch(url)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error('HTTP ' + r.status))))
        .then((data) => new Promise((res, rej) => ac.decodeAudioData(data, res, rej)))
        .catch(() => { buffers.delete(url); return null; }));
    }
    return buffers.get(url);
  }
  // Načíta súbory vopred (televízor to volá po uzavretí súťaže), aby oslava začala bez čakania.
  function preload(urls) { (urls || []).forEach((u) => load(u)); }
  function startBuffer(buf, at, offset, length, fade) {
    const ac = audio();
    const src = ac.createBufferSource();
    src.buffer = buf;
    const g = ac.createGain();
    src.connect(g).connect(ac.destination);
    const off = Math.min(Math.max(0, offset || 0), Math.max(0, buf.duration - 0.1));
    const len = Math.min(length || buf.duration, buf.duration - off);
    g.gain.setValueAtTime(1, at);
    if (fade && len > fade + 0.5) {
      g.gain.setValueAtTime(1, at + len - fade);
      g.gain.linearRampToValueAtTime(0.0001, at + len);
    }
    src.start(at, off, len);
    const v = { src, gain: g };
    voices.push(v);
    src.onended = () => { voices = voices.filter((x) => x !== v); };
  }
  let playToken = 0;
  async function playSounds(o) {
    const token = ++playToken;
    const [music, clap] = await Promise.all([
      o.music && o.musicUrl ? load(o.musicUrl) : null,
      o.applause && o.applauseUrl ? load(o.applauseUrl) : null,
    ]);
    if (token !== playToken) return; // medzitým zastavené
    const ac = audio();
    if (!ac) return;
    const at = ac.currentTime + 0.08;
    if (music) startBuffer(music, at, o.musicStart, o.musicLength, 3);
    if (clap) startBuffer(clap, at, 0, music ? Math.min(clap.duration, o.musicLength || clap.duration) : 0, music ? 2 : 0);
    else if (o.applause) applause(Math.min(o.musicLength && music ? o.musicLength : 8, 8)); // zabudovaný potlesk
  }
  function stopMusic() {
    playToken++;
    for (const v of voices) { try { v.src.stop(); } catch { /* už skončil */ } }
    voices = [];
  }

  // ---------- vizuálne efekty na plátne ----------
  // Na televízore kresliť v základnom rozlíšení a s menej iskrami (slabší výkon).
  const lite = () => document.body.classList.contains('tv-mode');
  const scale = () => (lite() ? 1 : Math.min(2, window.devicePixelRatio || 1));
  function canvas() {
    const c = document.createElement('canvas');
    c.className = 'celebrate-canvas';
    Object.assign(c.style, { position: 'fixed', inset: '0', width: '100%', height: '100%', pointerEvents: 'none', zIndex: 50 });
    document.body.appendChild(c);
    const fit = () => { c.width = window.innerWidth * scale(); c.height = window.innerHeight * scale(); };
    fit();
    window.addEventListener('resize', fit);
    c._cleanup = () => { window.removeEventListener('resize', fit); c.remove(); };
    return c;
  }

  function run(opts) {
    const o = Object.assign({ confetti: true, fireworks: true, applause: true, music: false, duration: 9 }, opts || {});
    stop();
    stopMusic();
    // Efekty trvajú rovnako dlho ako nastavená skladba.
    if (!o.quiet && o.music && o.musicUrl && o.musicLength) o.duration = Math.max(o.duration, o.musicLength);
    if (!o.quiet && ((o.music && o.musicUrl) || o.applause)) playSounds(o);
    if (reduceMotion || (!o.confetti && !o.fireworks)) return;

    const c = canvas();
    const g = c.getContext('2d');
    const W = () => c.width;
    const Hh = () => c.height;
    const dpr = scale();
    const pieces = [];
    const sparks = [];
    const end = performance.now() + o.duration * 1000;

    if (o.confetti) {
      const n = Math.min(260, Math.floor(window.innerWidth / 5));
      for (let i = 0; i < n; i++) {
        pieces.push({
          x: Math.random() * W(), y: -Math.random() * Hh() * 0.8,
          w: (6 + Math.random() * 6) * dpr, h: (8 + Math.random() * 8) * dpr,
          vy: (2 + Math.random() * 3) * dpr, vx: (Math.random() - 0.5) * 1.5 * dpr,
          rot: Math.random() * Math.PI, vr: (Math.random() - 0.5) * 0.25,
          sway: Math.random() * Math.PI * 2,
          color: COLORS[Math.floor(Math.random() * COLORS.length)],
        });
      }
    }
    let nextBurst = performance.now() + 150;
    const burst = () => {
      const x = W() * (0.15 + Math.random() * 0.7);
      const y = Hh() * (0.12 + Math.random() * 0.35);
      const color = ['#e53935', '#fbc02d', '#43a047', '#1e88e5', '#d81b60', '#fb8c00'][Math.floor(Math.random() * 6)];
      const n = lite() ? 45 : 70;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + Math.random() * 0.1;
        const sp = (2.5 + Math.random() * 3.5) * dpr;
        sparks.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 1, color });
      }
      if (!o.quiet) pop(0.7);
    };

    let raf;
    const frame = (now) => {
      g.clearRect(0, 0, W(), Hh());
      if (o.fireworks && now < end - 2500 && now >= nextBurst) { burst(); nextBurst = now + 450 + Math.random() * 650; }
      for (const s of sparks) {
        s.x += s.vx; s.y += s.vy; s.vy += 0.05 * dpr; s.vx *= 0.985; s.vy *= 0.985; s.life -= 0.012;
        if (s.life <= 0) continue;
        g.fillStyle = s.color;
        g.globalAlpha = Math.max(0, s.life) * 0.25;
        g.beginPath(); g.arc(s.x, s.y, 7 * dpr, 0, Math.PI * 2); g.fill();
        g.globalAlpha = Math.max(0, s.life);
        g.beginPath(); g.arc(s.x, s.y, 3.2 * dpr, 0, Math.PI * 2); g.fill();
      }
      for (let i = sparks.length - 1; i >= 0; i--) if (sparks[i].life <= 0) sparks.splice(i, 1);
      g.globalAlpha = 1;
      for (const p of pieces) {
        p.sway += 0.05; p.x += p.vx + Math.sin(p.sway) * 0.8 * dpr; p.y += p.vy; p.rot += p.vr;
        if (p.y > Hh() + 20 && now < end - 2500) { p.y = -20; p.x = Math.random() * W(); }
        g.save(); g.translate(p.x, p.y); g.rotate(p.rot);
        g.fillStyle = p.color;
        g.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * Math.abs(Math.cos(p.sway)));
        g.restore();
      }
      const alive = sparks.length || pieces.some((p) => p.y < Hh() + 20);
      if (now < end || alive) raf = requestAnimationFrame(frame);
      else stop();
    };
    raf = requestAnimationFrame(frame);
    running = { stop: () => { cancelAnimationFrame(raf); c._cleanup(); } };
  }

  // Vírenie bubna pred vyhlásením víťaza: rýchle údery na malý bubon so zosilnením,
  // na konci úder do činelu. Syntetizované, bez nahratého súboru.
  function drumRoll(seconds) {
    const ac = audio();
    if (!ac) return;
    const t0 = ac.currentTime + 0.05;
    const noise = noiseBuffer(ac, 0.5);
    const hit = (t, vol) => {
      const src = ac.createBufferSource();
      src.buffer = noise;
      src.playbackRate.value = 0.9 + Math.random() * 0.2;
      const bp = ac.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1800 + Math.random() * 300;
      bp.Q.value = 0.8;
      const g = ac.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
      src.connect(bp).connect(g).connect(ac.destination);
      src.start(t, Math.random() * 0.3, 0.1);
      // telo bubna
      const o = ac.createOscillator();
      o.type = 'triangle';
      o.frequency.setValueAtTime(190, t);
      o.frequency.exponentialRampToValueAtTime(120, t + 0.06);
      const og = ac.createGain();
      og.gain.setValueAtTime(vol * 0.35, t);
      og.gain.exponentialRampToValueAtTime(0.001, t + 0.07);
      o.connect(og).connect(ac.destination);
      o.start(t);
      o.stop(t + 0.08);
    };
    const rate = 22; // úderov za sekundu
    const n = Math.floor(seconds * rate);
    for (let i = 0; i < n; i++) {
      const k = i / n;
      hit(t0 + i / rate + (Math.random() - 0.5) * 0.006, 0.08 + 0.42 * k * k);
    }
    // záverečný úder: bubon + činel
    const tEnd = t0 + seconds;
    hit(tEnd, 0.7);
    const b = ac.createOscillator();
    b.type = 'sine';
    b.frequency.setValueAtTime(110, tEnd);
    b.frequency.exponentialRampToValueAtTime(45, tEnd + 0.5);
    const bg = ac.createGain();
    bg.gain.setValueAtTime(0.6, tEnd);
    bg.gain.exponentialRampToValueAtTime(0.001, tEnd + 0.7);
    b.connect(bg).connect(ac.destination);
    b.start(tEnd);
    b.stop(tEnd + 0.75);
    const cs = ac.createBufferSource();
    cs.buffer = noiseBuffer(ac, 2.5);
    const hp = ac.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 5000;
    const cg = ac.createGain();
    cg.gain.setValueAtTime(0.0001, tEnd);
    cg.gain.exponentialRampToValueAtTime(0.35, tEnd + 0.01);
    cg.gain.exponentialRampToValueAtTime(0.001, tEnd + 2.3);
    cs.connect(hp).connect(cg).connect(ac.destination);
    cs.start(tEnd);
  }

  function stop() {
    if (running) { running.stop(); running = null; }
  }

  // Odomknutie zvuku pri prvom dotyku/klávese (prehliadače inak zvuk blokujú).
  const unlock = () => { audio(); };
  window.addEventListener('pointerdown', unlock, { once: true });
  window.addEventListener('keydown', unlock, { once: true });

  window.Celebration = { run, stop, stopMusic, preload, drumRoll };
})();
