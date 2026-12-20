// Spustenie: node test/logic.test.mjs  (bez Netlify, s úložiskom v pamäti)
import assert from 'node:assert/strict';
import { handle } from '../lib/logic.mjs';

function memStore() {
  const m = new Map();
  return {
    async get(k) { return m.has(k) ? structuredClone(m.get(k)) : null; },
    async setJSON(k, v) { m.set(k, structuredClone(v)); },
    async set(k, v) { m.set(k, v instanceof ArrayBuffer ? v.slice(0) : v); },
    async delete(k) { m.delete(k); },
    async list({ prefix = '' } = {}) { return { blobs: [...m.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }; },
  };
}

const store = memStore();
async function call(method, path, body, headers = {}) {
  const req = new Request('https://x.test/api' + path, {
    method,
    headers: { 'content-type': 'application/json', ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  const res = await handle(req, store);
  return { status: res.status, data: await res.json() };
}
const A = { 'x-admin-pin': '1234' };

// PIN
assert.equal((await call('GET', '/admin/state', null, A)).data.needInit, true);
assert.equal((await call('POST', '/admin/init', { pin: '1234' })).status, 200);
assert.equal((await call('POST', '/admin/init', { pin: '9999' })).status, 409);
assert.equal((await call('GET', '/admin/state', null, { 'x-admin-pin': '0000' })).status, 401);

// Hráči
let r = await call('POST', '/admin/players', { players: [
  { name: 'Mario', saladNum: 1 }, { name: 'Jana', saladNum: 2 }, { name: 'Peter', saladNum: 3 },
], spectators: [{ name: 'Babka' }, { name: '' }] }, A);
assert.equal(r.status, 200);
assert.equal((await call('POST', '/admin/players', { players: [{ name: 'A', saladNum: 1 }, { name: 'B', saladNum: 1 }] }, A)).status, 400);
const [mario, jana, peter] = r.data.meta.players;
const [babka] = r.data.meta.spectators;
assert.equal(r.data.meta.spectators.length, 1, 'prázdne meno diváka sa ignoruje');
assert.equal((await call('POST', '/admin/players', { players: [{ name: 'Mario', saladNum: 1 }, { name: 'Jana', saladNum: 2 }], spectators: [{ name: 'mario' }] }, A)).status, 400, 'duplicitné meno');
assert.equal((await call('POST', '/spectator', { name: 'Votrelec' })).status, 404, 'diváci sa nepridávajú sami');

// Prihlásenie
const tM = (await call('POST', '/claim', { playerId: mario.id })).data.token;
assert.equal((await call('POST', '/claim', { playerId: mario.id })).status, 409);
const tJ = (await call('POST', '/claim', { playerId: jana.id })).data.token;
const tP = (await call('POST', '/claim', { playerId: peter.id })).data.token;
const tS = (await call('POST', '/claim', { playerId: babka.id })).data.token;
r = await call('GET', '/state', null, { 'x-token': tS });
assert.equal(r.data.me.kind, 'spectator');
assert.equal(r.data.players.filter((p) => p.spectator).length, 1);

const submit = (t, scores) => call('POST', '/submit', { scores }, { 'x-token': t });

// Odoslanie pred štartom nejde
assert.equal((await submit(tM, { 1: 5, 2: 8, 3: 8 })).status, 409);
await call('POST', '/admin/status', { status: 'open' }, A);

assert.equal((await submit(tM, { 2: 8, 3: 8 })).status, 400, 'chýba známka vlastného šalátu');
assert.equal((await submit(tM, { 1: 5, 2: 11, 3: 5 })).status, 400, 'známka mimo rozsah');
r = await call('GET', '/state', null, { 'x-token': tM });
assert.equal(r.data.mySubmitted, false);
assert.equal((await submit(tM, { 1: 1, 2: 8, 3: 8 })).status, 200); // vlastný šalát hodnotí, ale nepočíta sa
assert.equal((await submit(tM, { 1: 1, 2: 1, 3: 1 })).status, 409, 'odoslané hodnotenie sa nedá zmeniť');
assert.equal((await submit(tJ, { 1: 9, 2: 1, 3: 7 })).status, 200);
assert.equal((await submit(tP, { 1: 7, 2: 10, 3: 10 })).status, 200);

r = await call('GET', '/state', null, { 'x-token': tM });
assert.deepEqual(r.data.myScores, { 1: 1, 2: 8, 3: 8 });
assert.equal(r.data.mySubmitted, true);
assert.equal(r.data.me.name, 'Mario');
assert.equal(r.data.submittedCount, 3);
assert.equal(r.data.voterCount, 4);
assert.deepEqual(r.data.reveal, []);

// Organizátor nevidí známky pred uzavretím, ale vidí, kto odoslal
r = await call('GET', '/admin/state', null, A);
assert.equal(r.data.results, null);
assert.deepEqual(r.data.progress.map((p) => [p.name, p.submitted]),
  [['Mario', true], ['Jana', true], ['Peter', true], ['Babka', false]]);
await submit(tS, { 1: 8, 2: 6, 3: 10 });

// Televízor nemôže odhaľovať pred uzavretím
assert.equal((await call('POST', '/reveal', { step: 1 })).status, 409);

// Súčty: šalát 1 (Mario) = 9+7+8 = 24, šalát 2 (Jana) = 8+10+6 = 24, šalát 3 (Peter) = 8+7+10 = 25
await call('POST', '/admin/status', { status: 'closed' }, A);
assert.equal((await submit(tM, { 1: 1, 2: 1, 3: 1 })).status, 409, 'po uzavretí sa neodosiela');
r = await call('GET', '/admin/state', null, A);
const res = r.data.results;
// Remíza 24: Jana má desiatku, Mario nie -> Jana 2. miesto
assert.deepEqual(res.map((x) => [x.place, x.saladNum, x.author, x.total, x.max]),
  [[1, 3, 'Peter', 25, 10], [2, 2, 'Jana', 24, 10], [3, 1, 'Mario', 24, 9]]);
assert.deepEqual(res.map((x) => x.min), [7, 6, 7]);
assert.deepEqual(r.data.matrix.salads.map((x) => [x.saladNum, x.total]), [[1, 24], [2, 24], [3, 25]]);
assert.deepEqual(r.data.matrix.rows.map((x) => x.name), ['Mario', 'Jana', 'Peter', 'Babka']);
assert.deepEqual(r.data.matrix.rows[3].scores, { 1: 8, 2: 6, 3: 10 });
assert.equal(r.data.matrix.rows[0].scores[1], 1, 'vlastná známka je v prehľade');

// Postupné odhalenie na televízore
await call('POST', '/reveal', { step: 1 });
r = await call('GET', '/state');
assert.deepEqual(r.data.reveal.map((x) => [x.place, x.saladNum, x.author]), [[3, 1, 'Mario']]);
assert.equal(r.data.matrix, null, 'prehľad až po odhalení víťaza');
await call('POST', '/reveal', { step: 99 });
r = await call('GET', '/state');
assert.equal(r.data.reveal.length, 3);
assert.equal(r.data.reveal[0].author, 'Peter');
assert.equal(r.data.matrix.rows.length, 4);

// Odomknutie: token prestane platiť, známky ostanú
await call('POST', '/admin/unlock', { voterId: mario.id }, A);
assert.equal((await call('GET', '/state', null, { 'x-token': tM })).data.me, null);
const tM2 = (await call('POST', '/claim', { playerId: mario.id })).data.token;
assert.deepEqual((await call('GET', '/state', null, { 'x-token': tM2 })).data.myScores, { 1: 1, 2: 8, 3: 8 });

// Vymazanie hodnotenia jedného hráča: môže odoslať znova
await call('POST', '/admin/status', { status: 'open' }, A);
assert.equal((await submit(tM2, { 1: 1, 2: 1, 3: 1 })).status, 409);
assert.equal((await call('POST', '/admin/clear-votes', { voterId: mario.id }, A)).status, 200);
assert.equal((await call('POST', '/admin/clear-votes', { voterId: 'nic' }, A)).status, 404);
assert.equal((await call('GET', '/state', null, { 'x-token': tM2 })).data.mySubmitted, false);
assert.equal((await submit(tM2, { 1: 2, 2: 2, 3: 2 })).status, 200);

// Odstránenie z hry (divák aj hráč)
{
  const extra = (await call('POST', '/admin/players', { players: [...(await call('GET', '/admin/state', null, A)).data.meta.players, { name: 'Zlodej', saladNum: 9 }], spectators: [{ id: babka.id, name: 'Babka' }] }, A)).data.meta.players.find((p) => p.name === 'Zlodej');
  const tZ = (await call('POST', '/claim', { playerId: extra.id })).data.token;
  await submit(tZ, { 1: 1, 2: 1, 3: 1, 9: 10 });
  const prog = (await call('GET', '/admin/state', null, A)).data.progress;
  assert.deepEqual(prog.find((p) => p.name === 'Mario').missing, [9], 'nový šalát chýba v starom hodnotení');
  assert.equal((await call('POST', '/admin/remove', { voterId: extra.id }, A)).status, 200);
  r = await call('GET', '/state', null, { 'x-token': tZ });
  assert.equal(r.data.me, null);
  assert.deepEqual(r.data.salads, [1, 2, 3]);
  assert.ok(!r.data.players.some((p) => p.name === 'Zlodej'));
  assert.equal((await call('GET', '/admin/state', null, A)).data.progress.length, 4);
}

// Reštart: hráči ostanú, známky a prihlásenia zmiznú, hodnotenie je otvorené
await call('POST', '/admin/restart', null, A);
r = await call('GET', '/state', null, { 'x-token': tM2 });
assert.equal(r.data.status, 'open');
assert.equal(r.data.me, null);
assert.equal(r.data.submittedCount, 0);
assert.equal(r.data.players.length, 4); // 3 hráči + divák
const tM3 = (await call('POST', '/claim', { playerId: mario.id })).data.token;
assert.equal((await submit(tM3, { 1: 5, 2: 5, 3: 5 })).status, 200, 'po reštarte sa dá hodnotiť znova');

// Reset so zachovaním hráčov
await call('POST', '/admin/reset', { keepPlayers: true }, A);
r = await call('GET', '/state');
assert.equal(r.data.status, 'setup');
assert.equal(r.data.players.length, 4); // 3 hráči + divák
assert.ok(r.data.players.every((p) => !p.claimed));

// História
assert.deepEqual((await call('GET', '/history')).data.history, []);
assert.equal((await call('POST', '/admin/history', { history: [{ year: 2024, entries: [] }, { year: 2024, entries: [] }] }, A)).status, 400);
assert.equal((await call('POST', '/admin/history', { history: [{ year: 2023, entries: [{ name: 'X', points: 'abc' }] }] }, A)).status, 400);
r = await call('POST', '/admin/history', { history: [
  { year: 2024, entries: [{ name: 'Jana', points: '' }, { name: 'Peter' }, { name: '  ' }] },
  { year: 2025, entries: [{ name: 'Mario', points: 40 }, { name: 'Jana', points: 35 }] },
] }, A);
assert.deepEqual(r.data.history.map((h) => h.year), [2025, 2024]);
assert.deepEqual(r.data.history[1].entries, [{ name: 'Jana', points: null }, { name: 'Peter', points: null }]);
assert.equal((await call('POST', '/admin/history-save-current', { year: 2026 }, A)).status, 409, 'súťaž nie je uzavretá');
await call('POST', '/admin/players', { players: [{ name: 'A', saladNum: 1 }, { name: 'B', saladNum: 2 }] }, A);
await call('POST', '/admin/status', { status: 'open' }, A);
await call('POST', '/admin/status', { status: 'closed' }, A);
r = await call('POST', '/admin/history-save-current', { year: 2026 }, A);
assert.deepEqual(r.data.history.map((h) => h.year), [2026, 2025, 2024]);
assert.equal(r.data.history[0].entries.length, 2);
await call('POST', '/admin/reset', {}, A);
assert.equal((await call('GET', '/history')).data.history.length, 3, 'reset nemaže históriu');

// Oslava: nastavenia a skladba
r = await call('GET', '/state');
assert.equal(r.data.settings.confetti, true);
assert.equal(r.data.music, null);
assert.equal((await call('POST', '/admin/settings', { settings: { applause: false, musicStart: 42.5, musicLength: 20 } }, A)).status, 200);
assert.equal((await call('POST', '/admin/settings', { settings: { musicLength: 1 } }, A)).status, 400);
r = await call('GET', '/state');
assert.deepEqual(r.data.settings, { confetti: true, fireworks: true, applause: false, music: true, musicStart: 42.5, musicLength: 20, revealMode: 'single' });
{
  const bytes = new Uint8Array([1, 2, 3, 4, 5]);
  const up = await handle(new Request('https://x.test/api/admin/music', { method: 'POST', headers: { ...A, 'content-type': 'audio/mpeg', 'x-file-name': encodeURIComponent('refrén.mp3') }, body: bytes }), store);
  assert.equal(up.status, 200);
  const bad = await handle(new Request('https://x.test/api/admin/music', { method: 'POST', headers: { ...A, 'content-type': 'text/plain' }, body: 'x' }), store);
  assert.equal(bad.status, 400);
  const res = await handle(new Request('https://x.test/api/music'), store);
  assert.equal(res.headers.get('content-type'), 'audio/mpeg');
  assert.deepEqual([...new Uint8Array(await res.arrayBuffer())], [1, 2, 3, 4, 5]);
  r = await call('GET', '/state');
  assert.equal(r.data.music.name, 'refrén.mp3');
  await call('POST', '/admin/reset', {}, A);
  r = await call('GET', '/state');
  assert.equal(r.data.music.name, 'refrén.mp3', 'skladba ostane po resete');
  assert.equal(r.data.settings.applause, false, 'nastavenia ostanú po resete');
  await handle(new Request('https://x.test/api/admin/music', { method: 'DELETE', headers: A }), store);
  assert.equal((await handle(new Request('https://x.test/api/music'), store)).status, 404);
}

// Režim stupňa víťazov
{
  await call('POST', '/admin/reset', {}, A);
  await call('POST', '/admin/players', { players: [1, 2, 3, 4, 5].map((n) => ({ name: 'H' + n, saladNum: n })) }, A);
  await call('POST', '/admin/settings', { settings: { revealMode: 'podium' } }, A);
  assert.equal((await call('POST', '/admin/settings', { settings: { revealMode: 'zle' } }, A)).status, 400);
  await call('POST', '/admin/status', { status: 'open' }, A);
  await call('POST', '/admin/status', { status: 'closed' }, A);
  const step = async (n) => (await call('POST', '/reveal', { step: n })).data.revealStep;
  assert.equal(await step(1), 1);
  assert.equal(await step(2), 2);
  assert.equal(await step(3), 5, 'tretí klik odhalí celý stupeň víťazov');
  assert.equal(await step(4), 2, 'späť o krok skryje celý stupeň');
  await call('POST', '/admin/settings', { settings: { revealMode: 'single' } }, A);
  assert.equal(await step(3), 3);
  assert.equal(await step(4), 4);
}

console.log('Všetky testy prešli ✓');
