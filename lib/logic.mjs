// Herná logika koštovky. Nezávisí od Netlify, dostáva "store" s metódami
// get(key, {type:'json'}), setJSON(key, value), delete(key), list({prefix}).

const MAX_SALADS = 30;

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });

const err = (message, status = 400) => json({ error: message }, status);

const randomId = (len = 16) => {
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
};

async function sha256(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
}

const emptyMeta = () => ({
  status: 'setup', // setup | open | closed
  players: [], // [{id, name, saladNum}] – tí, čo priniesli šalát
  spectators: [], // [{id, name}] – diváci, ktorých zadal organizátor
  revealStep: 0, // koľko miest (od posledného) je odhalených na televízore
  settings: { ...DEFAULT_SETTINGS },
  music: null, // {name, type, size} nahratej skladby
  applauseFile: null, // {name, type, size} nahratého potlesku
});
// Nahrávateľné zvuky: kľúč v úložisku = názov, pole v meta.
const SOUNDS = { music: 'music', applause: 'applauseFile' };

// Oslava pri odhalení víťaza (zapína/vypína organizátor).
const DEFAULT_SETTINGS = {
  confetti: true,
  fireworks: true,
  applause: true,
  music: true,
  musicStart: 0, // od ktorej sekundy hrať skladbu
  musicLength: 30, // koľko sekúnd hrať
  guessing: false, // hádanie, kto priniesol ktorý šalát
  stats: true, // štatistiky na konci
  revealMode: 'single', // single = po jednom až po víťaza, podium = po jednom po 4. miesto, potom celý stupeň víťazov naraz
};
const MAX_MUSIC = 4.5 * 1024 * 1024;
const MAX_PHOTO = 2.5 * 1024 * 1024;

async function loadMeta(store) {
  const meta = (await store.get('meta', { type: 'json' })) || emptyMeta();
  if (!Array.isArray(meta.spectators)) meta.spectators = [];
  meta.settings = { ...DEFAULT_SETTINGS, ...(meta.settings || {}) };
  if (meta.music === undefined) meta.music = null;
  if (meta.applauseFile === undefined) meta.applauseFile = null;
  return meta;
}

// Všetci hodnotitelia v poradí: hráči, potom diváci.
const allVoters = (meta) => [
  ...meta.players.map((p) => ({ id: p.id, name: p.name, kind: 'player', saladNum: p.saladNum, organizer: !!p.organizer, noTaste: !!p.noTaste })),
  ...meta.spectators.map((p) => ({ id: p.id, name: p.name, kind: 'spectator', saladNum: null, organizer: !!p.organizer })),
];

async function listKeys(store, prefix) {
  const { blobs } = await store.list({ prefix });
  return blobs.map((b) => b.key);
}

// Celkový prehľad: kto dal ktorému šalátu koľko bodov (len odoslané hodnotenia).
async function buildMatrix(store, meta, votes, results) {
  const voters = (await loadVoters(store, meta)).filter((v) => votes[v.id]);
  const salads = [...meta.players].sort((a, b) => a.saladNum - b.saladNum)
    .map((p) => ({ saladNum: p.saladNum, author: p.name, ...pick(results.find((r) => r.saladNum === p.saladNum)) }));
  return {
    salads,
    rows: voters.map((v) => ({ id: v.id, name: v.name, kind: v.kind, saladNum: v.saladNum, scores: votes[v.id] })),
  };
}
const pick = (r) => (r ? { total: r.total, place: r.place, drop: r.drop } : {});

async function loadVoters(store, meta) {
  const claimKeys = new Set(await listKeys(store, 'claim/'));
  return allVoters(meta).map((v) => ({ ...v, claimed: claimKeys.has('claim/' + v.id) }));
}

async function loadGallery(store) {
  return (await store.get('gallery', { type: 'json' })) || [];
}

// Tipy autorov: každý šalát (aj vlastný, aby sa nič neprezradilo) a každé meno najviac raz.
function checkGuesses(meta, guesses) {
  if (!guesses || typeof guesses !== 'object') return { error: 'Chýbajú tipy.' };
  const byId = Object.fromEntries(meta.players.map((p) => [p.id, p]));
  const clean = {};
  const used = {};
  for (const n of saladNums(meta)) {
    const g = guesses[n];
    if (!byId[g]) return { error: `Vyber, kto priniesol šalát č. ${n}.` };
    if (used[g]) return { error: `${byId[g].name} je vybraný pri šalátoch č. ${used[g]} aj ${n}. Každé meno môže byť len raz.` };
    used[g] = n;
    clean[n] = g;
  }
  return { clean };
}

async function loadAllGuesses(store) {
  const out = {};
  for (const key of await listKeys(store, 'guesses/')) {
    const g = await store.get(key, { type: 'json' });
    if (g) out[key.slice('guesses/'.length)] = g.guesses || {};
  }
  return out;
}

// Zábavné štatistiky po vyhodnotení.
export function computeStats(meta, votes, guesses) {
  const voters = allVoters(meta);
  const byId = Object.fromEntries(voters.map((v) => [v.id, v]));
  const round = (x) => Math.round(x * 100) / 100;
  const out = {};
  if (meta.settings.stats) {
    // Prísnosť: priemer známok, ktoré dal ostatným (bez vlastného šalátu).
    const raters = Object.entries(votes).map(([id, s]) => {
      const v = byId[id];
      if (!v) return null;
      const given = Object.entries(s).filter(([n]) => Number(n) !== v.saladNum).map(([, x]) => x);
      return given.length ? { name: v.name, avg: round(given.reduce((a, b) => a + b, 0) / given.length) } : null;
    }).filter(Boolean);
    if (raters.length) {
      raters.sort((a, b) => a.avg - b.avg);
      out.strictest = raters[0];
      out.generous = raters[raters.length - 1];
    }
    // Spornosť šalátu: rozptyl známok od ostatných.
    const salads = meta.players.map((p) => {
      const sc = Object.entries(votes).filter(([id]) => id !== p.id).map(([, s]) => s[p.saladNum]).filter(Number.isInteger);
      if (sc.length < 2) return null;
      const avg = sc.reduce((a, b) => a + b, 0) / sc.length;
      const sd = Math.sqrt(sc.reduce((a, b) => a + (b - avg) ** 2, 0) / sc.length);
      return { saladNum: p.saladNum, author: p.name, min: Math.min(...sc), max: Math.max(...sc), sd: round(sd) };
    }).filter(Boolean);
    if (salads.length) {
      salads.sort((a, b) => b.sd - a.sd);
      out.controversial = salads[0];
      out.unanimous = salads[salads.length - 1];
    }
    // Vlastný šalát: kto si dal najmenej / kto sa preceňoval najviac oproti ostatným.
    const own = meta.players.map((p) => {
      const mine = votes[p.id] && votes[p.id][p.saladNum];
      if (!Number.isInteger(mine)) return null;
      const others = Object.entries(votes).filter(([id]) => id !== p.id).map(([, s]) => s[p.saladNum]).filter(Number.isInteger);
      const avg = others.length ? others.reduce((a, b) => a + b, 0) / others.length : mine;
      return { name: p.name, saladNum: p.saladNum, own: mine, othersAvg: round(avg), gap: round(mine - avg) };
    }).filter(Boolean);
    if (own.length) {
      out.selfCritic = [...own].sort((a, b) => a.own - b.own || a.gap - b.gap)[0];
      out.selfFan = [...own].sort((a, b) => b.gap - a.gap)[0];
    }
  }
  if (guesses) {
    const authorOf = Object.fromEntries(meta.players.map((p) => [p.saladNum, p.id]));
    const board = Object.entries(guesses).map(([id, g]) => {
      const v = byId[id];
      if (!v || v.organizer) return null; // organizátor sa v tipovaní nezobrazuje
      const all = Object.entries(g).filter(([n]) => authorOf[n] !== undefined);
      const tips = all.filter(([n]) => Number(n) !== v.saladNum); // tip na vlastný šalát sa nepočíta (ten je na Tabuli hanby)
      const nameOf = Object.fromEntries(meta.players.map((p) => [p.id, p.name]));
      const tipMap = Object.fromEntries(all.map(([n, pid]) => [n, { name: nameOf[pid] || '?', ok: authorOf[n] === pid, own: Number(n) === v.saladNum }]));
      return { name: v.name, kind: v.kind, saladNum: v.saladNum ?? null, correct: tips.filter(([n, pid]) => authorOf[n] === pid).length, total: tips.length, tips: tipMap };
    }).filter(Boolean).sort((a, b) => (b.total ? b.correct / b.total : 0) - (a.total ? a.correct / a.total : 0) || b.correct - a.correct || a.name.localeCompare(b.name));
    out.detectives = board;
    // Ktorý šalát uhádlo najviac / najmenej ľudí (tip autora na vlastný šalát sa nepočíta, ten ho pozná).
    const bySalad = meta.players.map((p) => {
      let ok = 0, total = 0;
      for (const [id, g] of Object.entries(guesses)) {
        const v = byId[id];
        if (!v || v.organizer || id === p.id || !g[p.saladNum]) continue;
        total++;
        if (g[p.saladNum] === p.id) ok++;
      }
      return total ? { saladNum: p.saladNum, author: p.name, ok, total } : null;
    }).filter(Boolean).sort((a, b) => a.saladNum - b.saladNum);
    // Kto nespoznal vlastný šalát (tipol na svoj šalát niekoho iného).
    const nameOfP = Object.fromEntries(meta.players.map((p) => [p.id, p.name]));
    const ownTips = meta.players.filter((p) => guesses[p.id] && guesses[p.id][p.saladNum] && !p.organizer);
    if (ownTips.length) out.ownMissed = ownTips.filter((p) => guesses[p.id][p.saladNum] !== p.id)
      .map((p) => ({ name: p.name, saladNum: p.saladNum, guessed: nameOfP[guesses[p.id][p.saladNum]] || '?' }));
    if (bySalad.length) {
      const hi = Math.max(...bySalad.map((x) => x.ok)), lo = Math.min(...bySalad.map((x) => x.ok));
      out.mostGuessed = bySalad.filter((x) => x.ok === hi);
      if (lo !== hi) out.leastGuessed = bySalad.filter((x) => x.ok === lo);
    }
  }
  return out;
}

async function loadHistory(store) {
  return (await store.get('history', { type: 'json' })) || [];
}

async function loadAllVotes(store) {
  const votes = {};
  for (const key of await listKeys(store, 'votes/')) {
    const v = await store.get(key, { type: 'json' });
    if (v && v.submitted) votes[key.slice('votes/'.length)] = v.scores || {};
  }
  return votes;
}

const saladNums = (meta) => meta.players.map((p) => p.saladNum).sort((a, b) => a - b);

// Výsledky zoradené od víťaza. Body = súčet všetkých známok (vlastný šalát nikto nehodnotí).
// Remíza: viac desiatok, potom deviatok, ...
export function computeResults(meta, votes) {
  const noTasters = new Set(meta.players.filter((p) => p.noTaste).map((p) => p.id));
  const rows = meta.players.map((p) => {
    // Počíta sa aj známka autora za vlastný šalát, takže každý šalát má rovnako veľa známok.
    // Potom sa škrtne jedna najvyššia a jedna najnižšia (ak sú aspoň 3 známky).
    const all = [];
    for (const [voterId, s] of Object.entries(votes)) {
      if (noTasters.has(voterId)) continue;
      const v = s[p.saladNum];
      if (Number.isInteger(v)) all.push({ voterId, v });
    }
    const scores = all.map((x) => x.v);
    let kept = scores;
    let drop = null;
    if (all.length >= 3) {
      const sorted = [...all].sort((a, b) => a.v - b.v);
      drop = { lo: sorted[0].voterId, hi: sorted[sorted.length - 1].voterId };
      kept = sorted.slice(1, -1).map((x) => x.v);
    }
    const counts = Array.from({ length: 11 }, (_, i) => kept.filter((x) => x === i).length);
    return {
      saladNum: p.saladNum,
      author: p.name,
      drop,
      total: kept.reduce((a, b) => a + b, 0),
      max: scores.length ? Math.max(...scores) : 0,
      min: scores.length ? Math.min(...scores) : 0,
      counts,
    };
  });
  const cmp = (a, b) => {
    if (b.total !== a.total) return b.total - a.total;
    for (let k = 10; k >= 1; k--) if (b.counts[k] !== a.counts[k]) return b.counts[k] - a.counts[k];
    return 0;
  };
  rows.sort(cmp);
  // Miesto; pri úplnej zhode majú šaláty rovnaké miesto.
  rows.forEach((r, i) => {
    r.place = i > 0 && cmp(rows[i - 1], r) === 0 ? rows[i - 1].place : i + 1;
  });
  return rows.map(({ counts, ...r }) => r);
}

// Odhalené miesta: posledných `revealStep` miest.
function publicReveal(meta, results) {
  const n = Math.min(meta.revealStep, results.length);
  return results.slice(results.length - n);
}

async function identify(store, req) {
  const token = req.headers.get('x-token');
  if (!token || !/^[0-9a-f]{32}$/.test(token)) return null;
  return await store.get('tok/' + token, { type: 'json' });
}

async function checkAdmin(store, req) {
  const pin = req.headers.get('x-admin-pin') || '';
  const auth = await store.get('admin', { type: 'json' });
  if (!auth) return 'nopin';
  return (await sha256(auth.salt + pin)) === auth.hash ? 'ok' : 'bad';
}

async function readBody(req) {
  try {
    return await req.json();
  } catch {
    return {};
  }
}

async function wipeGame(store) {
  for (const prefix of ['claim/', 'votes/', 'guesses/', 'tok/']) {
    for (const key of await listKeys(store, prefix)) await store.delete(key);
  }
  await store.setJSON('meta', emptyMeta());
}

export async function handle(req, store) {
  const url = new URL(req.url);
  const path = url.pathname.replace(/^\/api/, '').replace(/\/$/, '') || '/';
  const method = req.method;

  // ---------- Verejné (hráči a diváci) ----------

  if (path === '/state' && method === 'GET') {
    const meta = await loadMeta(store);
    const me = await identify(store, req);
    const claimKeys = new Set(await listKeys(store, 'claim/'));
    let myScores = {};
    let mySubmitted = false;
    let myGuesses = null;
    if (me) {
      const mine = (await store.get('votes/' + me.voterId, { type: 'json' })) || {};
      myScores = mine.scores || {};
      mySubmitted = !!mine.submitted;
      const g = await store.get('guesses/' + me.voterId, { type: 'json' });
      myGuesses = g ? g.guesses : null;
    }
    const voteKeys = new Set(await listKeys(store, 'votes/'));
    const submittedCount = voteKeys.size;
    let reveal = [];
    let matrix = null;
    let stats = null;
    if (meta.status === 'closed' && meta.revealStep > 0) {
      const votes = await loadAllVotes(store);
      const results = computeResults(meta, votes);
      reveal = publicReveal(meta, results);
      // Celkový prehľad a štatistiky až po odhalení víťaza.
      if (meta.revealStep >= meta.players.length) {
        matrix = await buildMatrix(store, meta, votes, results);
        if (meta.settings.stats || meta.settings.guessing) stats = computeStats(meta, votes, meta.settings.guessing ? await loadAllGuesses(store) : null);
      }
    }
    return json({
      status: meta.status,
      players: allVoters(meta).map((v) => ({ id: v.id, name: v.name, spectator: v.kind === 'spectator', noTaste: v.noTaste || undefined, claimed: claimKeys.has('claim/' + v.id), submitted: voteKeys.has('votes/' + v.id) })),
      salads: saladNums(meta),
      me: me && { id: me.voterId, kind: me.kind, name: me.name, saladNum: me.saladNum, organizer: allVoters(meta).some((v) => v.id === me.voterId && v.organizer) },
      myScores,
      mySubmitted,
      myGuesses,
      stats,
      reveal,
      revealStep: meta.revealStep,
      revealTotal: meta.players.length,
      matrix,
      voterCount: meta.players.filter((p) => !p.noTaste).length + meta.spectators.length,
      settings: meta.settings,
      music: meta.music ? { name: meta.music.name, v: meta.music.v } : null,
      applauseFile: meta.applauseFile ? { name: meta.applauseFile.name, v: meta.applauseFile.v } : null,
      submittedCount,
    });
  }

  if ((path === '/music' || path === '/applause') && method === 'GET') {
    const kind = path.slice(1);
    const meta = await loadMeta(store);
    const info = meta[SOUNDS[kind]];
    const data = info && (await store.get(kind, { type: 'arrayBuffer' }));
    if (!data) return err('Žiadny súbor.', 404);
    return new Response(data, {
      headers: { 'content-type': info.type || 'audio/mpeg', 'cache-control': 'public, max-age=86400' },
    });
  }

  if (path === '/gallery' && method === 'GET') {
    return json({ photos: await loadGallery(store) });
  }

  {
    const m = path.match(/^\/photo\/([a-z0-9]{8,32})(\/thumb)?$/);
    if (m && method === 'GET') {
      const data = await store.get('photo/' + m[1] + (m[2] ? '/thumb' : ''), { type: 'arrayBuffer' });
      if (!data) return err('Fotka neexistuje.', 404);
      return new Response(data, { headers: { 'content-type': 'image/jpeg', 'cache-control': 'public, max-age=31536000, immutable' } });
    }
  }

  if (path === '/history' && method === 'GET') {
    return json({ history: await loadHistory(store) });
  }

  if (path === '/claim' && method === 'POST') {
    const { playerId } = await readBody(req);
    const meta = await loadMeta(store);
    const player = allVoters(meta).find((p) => p.id === playerId);
    if (!player) return err('Taký hráč neexistuje.', 404);
    if (player.noTaste) return err('Tento hráč nekoštuje, nehodnotí.', 409);
    if (await store.get('claim/' + player.id, { type: 'json' }))
      return err('Toto meno už je použité na inom telefóne. Požiadaj organizátora o odomknutie.', 409);
    const token = randomId();
    await store.setJSON('claim/' + player.id, { token });
    await store.setJSON('tok/' + token, { voterId: player.id, kind: player.kind, name: player.name, saladNum: player.saladNum });
    return json({ token });
  }

  if (path === '/submit' && method === 'POST') {
    const me = await identify(store, req);
    if (!me) return err('Nie si prihlásený.', 401);
    const meta = await loadMeta(store);
    if (meta.status !== 'open') return err('Hodnotenie teraz nie je otvorené.', 409);
    if (await store.get('votes/' + me.voterId, { type: 'json' }))
      return err('Hodnotenie už si odoslal, platí to, čo si poslal.', 409);
    const { scores, guesses } = await readBody(req);
    if (!scores || typeof scores !== 'object') return err('Chýbajú známky.');
    // Ak je hádanie zapnuté, tipy autorov sa posielajú spolu so známkami.
    let cleanGuesses = null;
    // Organizátor (pripravoval šaláty, vie čí sú) netipuje.
    const isOrganizer = allVoters(meta).some((v) => v.id === me.voterId && v.organizer);
    if (meta.settings.guessing && !isOrganizer && !(await store.get('guesses/' + me.voterId, { type: 'json' }))) {
      if (!guesses) return err('Doplň tipy, kto priniesol ktorý šalát.');
      const g = checkGuesses(meta, guesses);
      if (g.error) return err(g.error);
      cleanGuesses = g.clean;
    }
    // Hodnotí sa aj vlastný šalát (pre zábavu), do súčtu sa ale nepočíta.
    const expected = saladNums(meta);
    const clean = {};
    for (const n of expected) {
      const v = scores[n];
      if (!(Number.isInteger(v) && v >= 1 && v <= 10)) return err(`Ohodnoť šalát č. ${n} známkou 1 až 10.`);
      clean[n] = v;
    }
    if (cleanGuesses) await store.setJSON('guesses/' + me.voterId, { guesses: cleanGuesses, at: Date.now() });
    await store.setJSON('votes/' + me.voterId, { scores: clean, submitted: true, at: Date.now() });
    return json({ ok: true, myScores: clean, myGuesses: cleanGuesses });
  }

  // Hádanie autorov: {guesses: {saladNum: playerId}}. Odoslať sa dá raz, len kým je hodnotenie otvorené.
  if (path === '/guess' && method === 'POST') {
    const me = await identify(store, req);
    if (!me) return err('Nie si prihlásený.', 401);
    const meta = await loadMeta(store);
    if (!meta.settings.guessing) return err('Hádanie je vypnuté.', 409);
    if (allVoters(meta).some((v) => v.id === me.voterId && v.organizer)) return err('Organizátor autorov netipuje.', 409);
    if (meta.status !== 'open') return err('Hádať sa dá len počas hodnotenia.', 409);
    if (await store.get('guesses/' + me.voterId, { type: 'json' })) return err('Tipy už si odoslal.', 409);
    const { guesses } = await readBody(req);
    if (!guesses || typeof guesses !== 'object') return err('Chýbajú tipy.');
    const { clean, error } = checkGuesses(meta, guesses);
    if (error) return err(error);
    await store.setJSON('guesses/' + me.voterId, { guesses: clean, at: Date.now() });
    return json({ ok: true, myGuesses: clean });
  }

  // Televízor odhaľuje výsledky po uzavretí hodnotenia (bez PIN-u, kroky len dopredu/dozadu).
  if (path === '/reveal' && method === 'POST') {
    const { step } = await readBody(req);
    const meta = await loadMeta(store);
    if (meta.status !== 'closed') return err('Hodnotenie ešte nie je uzavreté.', 409);
    if (!Number.isInteger(step)) return err('Neplatný krok.');
    const total = meta.players.length;
    let next = Math.max(0, Math.min(step, total));
    // Režim stupňa víťazov: top 3 sa odhalí naraz (dopredu skok na koniec, dozadu späť pred top 3).
    const podiumFrom = Math.max(0, total - 3);
    if (meta.settings.revealMode === 'podium' && next > podiumFrom && next < total) {
      next = next > meta.revealStep ? total : podiumFrom;
    }
    meta.revealStep = next;
    await store.setJSON('meta', meta);
    return json({ ok: true, revealStep: meta.revealStep });
  }

  // ---------- Organizátor ----------

  if (path === '/admin/init' && method === 'POST') {
    if (await store.get('admin', { type: 'json' })) return err('PIN už je nastavený.', 409);
    const { pin } = await readBody(req);
    if (!/^\d{4,8}$/.test(String(pin || ''))) return err('PIN musí mať 4 až 8 číslic.');
    const salt = randomId(8);
    await store.setJSON('admin', { salt, hash: await sha256(salt + pin) });
    return json({ ok: true });
  }

  if (path.startsWith('/admin/')) {
    const auth = await checkAdmin(store, req);
    if (auth === 'nopin') return json({ error: 'PIN ešte nie je nastavený.', needInit: true }, 401);
    if (auth !== 'ok') return err('Nesprávny PIN.', 401);
  }

  if (path === '/admin/state' && method === 'GET') {
    const meta = await loadMeta(store);
    const voters = await loadVoters(store, meta);
    const votes = await loadAllVotes(store);
    const guessKeys = new Set(await listKeys(store, 'guesses/'));
    const progress = voters.map((v) => {
      // Ak organizátor pridal šalát po odoslaní, tomuto hodnotiteľovi známka chýba.
      const missing = votes[v.id] ? saladNums(meta).filter((n) => !Number.isInteger(votes[v.id][n])) : [];
      return { ...v, submitted: !!votes[v.id], missing, guessed: guessKeys.has('guesses/' + v.id) };
    });
    // Známky sú tajné až do uzavretia, aj pre organizátora (ktorý je zvyčajne tiež hráč).
    const results = meta.status === 'closed' ? computeResults(meta, votes) : null;
    const matrix = results ? await buildMatrix(store, meta, votes, results) : null;
    return json({ meta, progress, results, matrix });
  }

  if (path === '/admin/players' && method === 'POST') {
    const meta = await loadMeta(store);
    const { players, spectators = [] } = await readBody(req);
    if (!Array.isArray(players) || !Array.isArray(spectators)) return err('Chýba zoznam hráčov.');
    if (spectators.length > 50) return err('Najviac 50 divákov.');
    if (players.length > MAX_SALADS) return err(`Najviac ${MAX_SALADS} šalátov.`);
    const cleaned = [];
    const seenNums = new Set();
    const seenNames = new Set();
    for (const p of players) {
      const name = String(p.name || '').trim().slice(0, 40);
      const saladNum = Number(p.saladNum);
      if (!name) return err('Každý hráč musí mať meno.');
      if (!Number.isInteger(saladNum) || saladNum < 1 || saladNum > 99) return err(`Neplatné číslo šalátu pri hráčovi ${name}.`);
      if (seenNums.has(saladNum)) return err(`Číslo šalátu ${saladNum} je použité dvakrát.`);
      if (seenNames.has(name.toLowerCase())) return err(`Meno ${name} je použité dvakrát.`);
      seenNums.add(saladNum);
      seenNames.add(name.toLowerCase());
      // Zachovať id existujúceho hráča, aby mu ostalo prihlásenie aj známky.
      const existing = meta.players.find((x) => x.id === p.id);
      cleaned.push({ id: existing ? existing.id : 'p_' + randomId(6), name, saladNum, ...(p.organizer ? { organizer: true } : {}), ...(p.noTaste ? { noTaste: true } : {}) });
    }
    const cleanedSpect = [];
    for (const p of spectators) {
      const name = String(p.name || '').trim().slice(0, 40);
      if (!name) continue;
      if (seenNames.has(name.toLowerCase())) return err(`Meno ${name} je použité dvakrát.`);
      seenNames.add(name.toLowerCase());
      const existing = meta.spectators.find((x) => x.id === p.id);
      cleanedSpect.push({ id: existing ? existing.id : 's_' + randomId(6), name, ...(p.organizer ? { organizer: true } : {}) });
    }
    // Odstránení hráči a diváci: zmazať ich prihlásenie a známky.
    const keep = new Set([...cleaned, ...cleanedSpect].map((p) => p.id));
    for (const old of allVoters(meta)) {
      if (!keep.has(old.id)) await releaseClaim(store, old.id, true);
    }
    for (const p of cleaned) {
      if (p.noTaste) await releaseClaim(store, p.id, true); // nekoštuje: žiadne prihlásenie ani známky
    }
    meta.players = cleaned;
    meta.spectators = cleanedSpect;
    // Aktualizovať meno/číslo v tokenoch prihlásených.
    for (const v of allVoters(meta)) {
      const claim = await store.get('claim/' + v.id, { type: 'json' });
      if (claim) await store.setJSON('tok/' + claim.token, { voterId: v.id, kind: v.kind, name: v.name, saladNum: v.saladNum });
    }
    await store.setJSON('meta', meta);
    return json({ ok: true, meta });
  }

  if (path === '/admin/unlock' && method === 'POST') {
    const { voterId } = await readBody(req);
    await releaseClaim(store, String(voterId || ''), false);
    return json({ ok: true });
  }

  // História minulých ročníkov: [{year, entries: [{name, points|null}]}], poradie = poradie v zozname.
  if (path === '/admin/history' && method === 'POST') {
    const { history } = await readBody(req);
    if (!Array.isArray(history) || history.length > 100) return err('Neplatná história.');
    const clean = [];
    const years = new Set();
    for (const h of history) {
      const year = Number(h.year);
      if (!Number.isInteger(year) || year < 1990 || year > 2100) return err(`Neplatný rok: ${h.year}`);
      if (years.has(year)) return err(`Ročník ${year} je zadaný dvakrát.`);
      years.add(year);
      const entries = [];
      for (const e of Array.isArray(h.entries) ? h.entries.slice(0, 50) : []) {
        const name = String(e.name || '').trim().slice(0, 60);
        if (!name) continue;
        const pts = e.points === '' || e.points == null ? null : Number(e.points);
        if (pts !== null && !(Number.isFinite(pts) && pts >= 0 && pts <= 100000)) return err(`Neplatné body pri ${name} (${year}).`);
        entries.push({ name, points: pts });
      }
      clean.push({ year, entries });
    }
    clean.sort((a, b) => b.year - a.year);
    await store.setJSON('history', clean);
    return json({ ok: true, history: clean });
  }

  // Uloží výsledky uzavretej súťaže ako ročník do histórie (prepíše rovnaký rok).
  if (path === '/admin/history-save-current' && method === 'POST') {
    const { year } = await readBody(req);
    const y = Number(year);
    if (!Number.isInteger(y) || y < 1990 || y > 2100) return err('Neplatný rok.');
    const meta = await loadMeta(store);
    if (meta.status !== 'closed') return err('Najprv uzavri súťaž.', 409);
    const results = computeResults(meta, await loadAllVotes(store));
    const history = (await loadHistory(store)).filter((h) => h.year !== y);
    history.push({ year: y, entries: results.map((r) => ({ name: r.author, points: r.total })) });
    history.sort((a, b) => b.year - a.year);
    await store.setJSON('history', history);
    return json({ ok: true, history });
  }

  if (path === '/admin/settings' && method === 'POST') {
    const { settings } = await readBody(req);
    if (!settings || typeof settings !== 'object') return err('Chýbajú nastavenia.');
    const meta = await loadMeta(store);
    const next = { ...meta.settings };
    for (const k of ['confetti', 'fireworks', 'applause', 'music', 'guessing', 'stats']) if (typeof settings[k] === 'boolean') next[k] = settings[k];
    if (settings.revealMode !== undefined) {
      if (!['single', 'podium'].includes(settings.revealMode)) return err('Neplatný spôsob vyhodnotenia.');
      next.revealMode = settings.revealMode;
    }
    if (settings.musicStart !== undefined) {
      const v = Number(settings.musicStart);
      if (!(Number.isFinite(v) && v >= 0 && v <= 3600)) return err('Neplatný začiatok skladby.');
      next.musicStart = v;
    }
    if (settings.musicLength !== undefined) {
      const v = Number(settings.musicLength);
      if (!(Number.isFinite(v) && v >= 3 && v <= 300)) return err('Dĺžka skladby musí byť 3 až 300 sekúnd.');
      next.musicLength = v;
    }
    meta.settings = next;
    await store.setJSON('meta', meta);
    return json({ ok: true, settings: next });
  }

  // Nahratie vlastnej skladby (telo požiadavky = súbor). Hrá sa len u vás na televízore.
  if ((path === '/admin/music' || path === '/admin/applause') && method === 'POST') {
    const kind = path.slice('/admin/'.length);
    const type = (req.headers.get('content-type') || '').split(';')[0];
    if (!type.startsWith('audio/')) return err('Nahraj zvukový súbor (napr. MP3).');
    const data = await req.arrayBuffer();
    if (!data.byteLength) return err('Súbor je prázdny.');
    if (data.byteLength > MAX_MUSIC) return err('Súbor je príliš veľký (najviac 4,5 MB). Skús kratšiu ukážku.');
    const name = decodeURIComponent(req.headers.get('x-file-name') || kind).slice(0, 100);
    await store.set(kind, data);
    const meta = await loadMeta(store);
    meta[SOUNDS[kind]] = { name, type, size: data.byteLength, v: Date.now() };
    await store.setJSON('meta', meta);
    return json({ ok: true, [kind]: meta[SOUNDS[kind]] });
  }

  if ((path === '/admin/music' || path === '/admin/applause') && method === 'DELETE') {
    const kind = path.slice('/admin/'.length);
    await store.delete(kind);
    const meta = await loadMeta(store);
    meta[SOUNDS[kind]] = null;
    await store.setJSON('meta', meta);
    return json({ ok: true });
  }

  // Galéria: fotku (už zmenšenú v prehliadači) pošle admin ako telo požiadavky, náhľad zvlášť.
  if (path === '/admin/photo' && method === 'POST') {
    const year = Number(req.headers.get('x-year'));
    if (!Number.isInteger(year) || year < 1990 || year > 2100) return err('Neplatný rok.');
    const type = (req.headers.get('content-type') || '').split(';')[0];
    if (type !== 'image/jpeg') return err('Fotka musí byť JPEG.');
    const data = await req.arrayBuffer();
    if (!data.byteLength || data.byteLength > MAX_PHOTO) return err('Fotka je príliš veľká.');
    const id = randomId(8);
    await store.set('photo/' + id, data);
    const photos = await loadGallery(store);
    photos.push({ id, year, w: Number(req.headers.get('x-w')) || null, h: Number(req.headers.get('x-h')) || null, at: Date.now(), thumb: false });
    await store.setJSON('gallery', photos);
    return json({ ok: true, id });
  }
  {
    const m = path.match(/^\/admin\/photo\/([a-z0-9]{8,32})(\/thumb)?$/);
    if (m && method === 'POST' && m[2]) {
      const photos = await loadGallery(store);
      const ph = photos.find((p) => p.id === m[1]);
      if (!ph) return err('Fotka neexistuje.', 404);
      const data = await req.arrayBuffer();
      if (!data.byteLength || data.byteLength > 600 * 1024) return err('Náhľad je príliš veľký.');
      await store.set('photo/' + ph.id + '/thumb', data);
      ph.thumb = true;
      await store.setJSON('gallery', photos);
      return json({ ok: true });
    }
    if (m && method === 'DELETE' && !m[2]) {
      await store.delete('photo/' + m[1]);
      await store.delete('photo/' + m[1] + '/thumb');
      await store.setJSON('gallery', (await loadGallery(store)).filter((p) => p.id !== m[1]));
      return json({ ok: true });
    }
  }

  // Úplné odstránenie z hry: zmizne zo zoznamu, odhlási sa a zmažú sa jeho známky.
  // Ak priniesol šalát, vypadne z hry aj jeho šalát.
  if (path === '/admin/remove' && method === 'POST') {
    const { voterId } = await readBody(req);
    const meta = await loadMeta(store);
    if (!allVoters(meta).some((v) => v.id === voterId)) return err('Taký hodnotiteľ neexistuje.', 404);
    await releaseClaim(store, voterId, true);
    meta.players = meta.players.filter((p) => p.id !== voterId);
    meta.spectators = meta.spectators.filter((p) => p.id !== voterId);
    meta.revealStep = Math.min(meta.revealStep, meta.players.length);
    await store.setJSON('meta', meta);
    return json({ ok: true });
  }

  // Vymaže odoslané hodnotenie jedného hodnotiteľa (napr. keď sa zaň niekto vydával). Môže hodnotiť znova.
  if (path === '/admin/clear-votes' && method === 'POST') {
    const { voterId } = await readBody(req);
    const meta = await loadMeta(store);
    if (!allVoters(meta).some((v) => v.id === voterId)) return err('Taký hodnotiteľ neexistuje.', 404);
    await store.delete('votes/' + voterId);
    return json({ ok: true });
  }

  if (path === '/admin/status' && method === 'POST') {
    const { status } = await readBody(req);
    if (!['setup', 'open', 'closed'].includes(status)) return err('Neplatný stav.');
    const meta = await loadMeta(store);
    if (status === 'open' && meta.players.length < 2) return err('Najprv zadaj aspoň dvoch hráčov.');
    meta.status = status;
    if (status !== 'closed') meta.revealStep = 0;
    await store.setJSON('meta', meta);
    return json({ ok: true, meta });
  }

  // Reštart: zmaže známky a prihlásenia, hráči ostanú a hodnotenie sa hneď otvorí.
  if (path === '/admin/restart' && method === 'POST') {
    const meta = await loadMeta(store);
    await wipeGame(store);
    const fresh = emptyMeta();
    fresh.players = meta.players;
    fresh.spectators = meta.spectators;
    fresh.settings = meta.settings;
    fresh.music = meta.music;
    fresh.applauseFile = meta.applauseFile;
    fresh.status = meta.players.length >= 2 ? 'open' : 'setup';
    await store.setJSON('meta', fresh);
    return json({ ok: true });
  }

  if (path === '/admin/reset' && method === 'POST') {
    const { keepPlayers } = await readBody(req);
    const meta = await loadMeta(store);
    await wipeGame(store);
    // Nastavenia oslavy a nahratá skladba ostávajú aj po úplnom vymazaní.
    const fresh = emptyMeta();
    fresh.settings = meta.settings;
    fresh.music = meta.music;
    fresh.applauseFile = meta.applauseFile;
    if (keepPlayers) {
      fresh.players = meta.players;
      fresh.spectators = meta.spectators;
    }
    await store.setJSON('meta', fresh);
    return json({ ok: true });
  }

  return err('Nenájdené.', 404);
}

async function releaseClaim(store, voterId, alsoVotes) {
  const claim = await store.get('claim/' + voterId, { type: 'json' });
  if (claim) {
    await store.delete('tok/' + claim.token);
    await store.delete('claim/' + voterId);
  }
  if (alsoVotes) {
    await store.delete('votes/' + voterId);
    await store.delete('guesses/' + voterId);
  }
}
