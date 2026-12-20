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
  players: [], // [{id, name, saladNum}]
  revealStep: 0, // koľko miest (od posledného) je odhalených
  authorsRevealed: false,
});

async function loadMeta(store) {
  return (await store.get('meta', { type: 'json' })) || emptyMeta();
}

async function listKeys(store, prefix) {
  const { blobs } = await store.list({ prefix });
  return blobs.map((b) => b.key);
}

async function loadVoters(store, meta) {
  // Všetci, ktorí môžu hlasovať: hráči (aj keď sa ešte neprihlásili) a diváci.
  const claimKeys = new Set(await listKeys(store, 'claim/'));
  const voters = meta.players.map((p) => ({
    id: p.id,
    name: p.name,
    kind: 'player',
    saladNum: p.saladNum,
    claimed: claimKeys.has('claim/' + p.id),
  }));
  for (const key of await listKeys(store, 'spect/')) {
    const s = await store.get(key, { type: 'json' });
    if (s) voters.push({ id: s.id, name: s.name, kind: 'spectator', saladNum: null, claimed: true });
  }
  return voters;
}

async function loadAllVotes(store) {
  const votes = {};
  for (const key of await listKeys(store, 'votes/')) {
    const v = await store.get(key, { type: 'json' });
    if (v) votes[key.slice('votes/'.length)] = v.scores || {};
  }
  return votes;
}

const saladNums = (meta) => meta.players.map((p) => p.saladNum).sort((a, b) => a - b);

// Výsledky zoradené od víťaza. Remíza: priemer, potom počet desiatok, deviatok, ...
export function computeResults(meta, votes) {
  const rows = meta.players.map((p) => {
    const scores = [];
    for (const [voterId, s] of Object.entries(votes)) {
      if (voterId === p.id) continue; // vlastný šalát sa nepočíta
      const v = s[p.saladNum];
      if (Number.isInteger(v)) scores.push(v);
    }
    const sum = scores.reduce((a, b) => a + b, 0);
    const counts = Array.from({ length: 11 }, (_, i) => scores.filter((x) => x === i).length);
    return {
      saladNum: p.saladNum,
      author: p.name,
      avg: scores.length ? sum / scores.length : 0,
      votes: scores.length,
      tens: counts[10],
      counts,
    };
  });
  rows.sort((a, b) => {
    if (b.avg !== a.avg) return b.avg - a.avg;
    for (let k = 10; k >= 1; k--) if (b.counts[k] !== a.counts[k]) return b.counts[k] - a.counts[k];
    return 0;
  });
  // Miesto; pri úplnej zhode majú šaláty rovnaké miesto.
  rows.forEach((r, i) => {
    const prev = rows[i - 1];
    const same = prev && prev.avg === r.avg && prev.counts.every((c, k) => c === r.counts[k]);
    r.place = same ? prev.place : i + 1;
  });
  return rows.map(({ counts, ...r }) => ({ ...r, avg: Math.round(r.avg * 100) / 100 }));
}

// Odhalené miesta pre verejnosť: posledných `revealStep` miest, autori len ak authorsRevealed.
function publicReveal(meta, results) {
  const n = Math.min(meta.revealStep, results.length);
  const shown = results.slice(results.length - n);
  return shown.map((r) => ({
    place: r.place,
    saladNum: r.saladNum,
    avg: r.avg,
    votes: r.votes,
    tens: r.tens,
    author: meta.authorsRevealed ? r.author : null,
  }));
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
  for (const prefix of ['claim/', 'spect/', 'votes/', 'tok/']) {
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
    if (me) myScores = ((await store.get('votes/' + me.voterId, { type: 'json' })) || {}).scores || {};
    let reveal = [];
    if (meta.status === 'closed' && meta.revealStep > 0) {
      reveal = publicReveal(meta, computeResults(meta, await loadAllVotes(store)));
    }
    return json({
      status: meta.status,
      players: meta.players.map((p) => ({ id: p.id, name: p.name, claimed: claimKeys.has('claim/' + p.id) })),
      salads: saladNums(meta),
      me: me && { id: me.voterId, kind: me.kind, name: me.name, saladNum: me.saladNum },
      myScores,
      reveal,
      revealTotal: meta.players.length,
      authorsRevealed: meta.authorsRevealed,
    });
  }

  if (path === '/claim' && method === 'POST') {
    const { playerId } = await readBody(req);
    const meta = await loadMeta(store);
    const player = meta.players.find((p) => p.id === playerId);
    if (!player) return err('Taký hráč neexistuje.', 404);
    if (await store.get('claim/' + player.id, { type: 'json' }))
      return err('Toto meno už je použité na inom telefóne. Požiadaj organizátora o odomknutie.', 409);
    const token = randomId();
    await store.setJSON('claim/' + player.id, { token });
    await store.setJSON('tok/' + token, { voterId: player.id, kind: 'player', name: player.name, saladNum: player.saladNum });
    return json({ token });
  }

  if (path === '/spectator' && method === 'POST') {
    const { name } = await readBody(req);
    const clean = String(name || '').trim().slice(0, 40);
    if (!clean) return err('Zadaj meno.');
    const id = 's_' + randomId(6);
    const token = randomId();
    await store.setJSON('spect/' + id, { id, name: clean, token });
    await store.setJSON('tok/' + token, { voterId: id, kind: 'spectator', name: clean, saladNum: null });
    return json({ token });
  }

  if (path === '/vote' && method === 'POST') {
    const me = await identify(store, req);
    if (!me) return err('Nie si prihlásený.', 401);
    const meta = await loadMeta(store);
    if (meta.status !== 'open') return err('Hodnotenie teraz nie je otvorené.', 409);
    const { saladNum, score } = await readBody(req);
    if (!saladNums(meta).includes(saladNum)) return err('Taký šalát neexistuje.');
    if (saladNum === me.saladNum) return err('Vlastný šalát nehodnotíš.');
    if (!(Number.isInteger(score) && score >= 1 && score <= 10)) return err('Známka musí byť 1 až 10.');
    const key = 'votes/' + me.voterId;
    const cur = (await store.get(key, { type: 'json' })) || { scores: {} };
    cur.scores[saladNum] = score;
    await store.setJSON(key, cur);
    return json({ ok: true, myScores: cur.scores });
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
    const nums = saladNums(meta);
    const progress = voters.map((v) => {
      const s = votes[v.id] || {};
      const expected = nums.filter((n) => n !== v.saladNum);
      return { ...v, done: expected.filter((n) => Number.isInteger(s[n])).length, expected: expected.length };
    });
    // Známky sú tajné až do uzavretia, aj pre organizátora (ktorý je zvyčajne tiež hráč).
    const results = meta.status === 'closed' ? computeResults(meta, votes) : null;
    return json({ meta, progress, results });
  }

  if (path === '/admin/players' && method === 'POST') {
    const meta = await loadMeta(store);
    const { players } = await readBody(req);
    if (!Array.isArray(players)) return err('Chýba zoznam hráčov.');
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
      cleaned.push({ id: existing ? existing.id : 'p_' + randomId(6), name, saladNum });
    }
    // Odstránení hráči: zmazať ich prihlásenie a známky.
    for (const old of meta.players) {
      if (!cleaned.some((p) => p.id === old.id)) await releaseClaim(store, old.id, true);
    }
    // Aktualizovať meno/číslo v tokenoch prihlásených hráčov.
    for (const p of cleaned) {
      const claim = await store.get('claim/' + p.id, { type: 'json' });
      if (claim) await store.setJSON('tok/' + claim.token, { voterId: p.id, kind: 'player', name: p.name, saladNum: p.saladNum });
    }
    meta.players = cleaned;
    await store.setJSON('meta', meta);
    return json({ ok: true, meta });
  }

  if (path === '/admin/unlock' && method === 'POST') {
    const { voterId } = await readBody(req);
    await releaseClaim(store, String(voterId || ''), false);
    return json({ ok: true });
  }

  if (path === '/admin/remove-spectator' && method === 'POST') {
    const { voterId } = await readBody(req);
    const s = await store.get('spect/' + voterId, { type: 'json' });
    if (s) {
      await store.delete('tok/' + s.token);
      await store.delete('spect/' + voterId);
      await store.delete('votes/' + voterId);
    }
    return json({ ok: true });
  }

  if (path === '/admin/status' && method === 'POST') {
    const { status } = await readBody(req);
    if (!['setup', 'open', 'closed'].includes(status)) return err('Neplatný stav.');
    const meta = await loadMeta(store);
    if (status === 'open' && meta.players.length < 2) return err('Najprv zadaj aspoň dvoch hráčov.');
    meta.status = status;
    if (status !== 'closed') {
      meta.revealStep = 0;
      meta.authorsRevealed = false;
    }
    await store.setJSON('meta', meta);
    return json({ ok: true, meta });
  }

  if (path === '/admin/reveal' && method === 'POST') {
    const { step, authors } = await readBody(req);
    const meta = await loadMeta(store);
    if (meta.status !== 'closed') return err('Najprv uzavri hodnotenie.', 409);
    if (Number.isInteger(step)) meta.revealStep = Math.max(0, Math.min(step, meta.players.length));
    if (typeof authors === 'boolean') meta.authorsRevealed = authors;
    await store.setJSON('meta', meta);
    return json({ ok: true, meta });
  }

  if (path === '/admin/reset' && method === 'POST') {
    const { keepPlayers } = await readBody(req);
    const meta = await loadMeta(store);
    await wipeGame(store);
    if (keepPlayers) {
      const fresh = emptyMeta();
      fresh.players = meta.players;
      await store.setJSON('meta', fresh);
    }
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
  if (alsoVotes) await store.delete('votes/' + voterId);
}
