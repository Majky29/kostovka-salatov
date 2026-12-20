// Spustenie: node test/logic.test.mjs  (bez Netlify, s úložiskom v pamäti)
import assert from 'node:assert/strict';
import { handle } from '../lib/logic.mjs';

function memStore() {
  const m = new Map();
  return {
    async get(k) { return m.has(k) ? structuredClone(m.get(k)) : null; },
    async setJSON(k, v) { m.set(k, structuredClone(v)); },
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
] }, A);
assert.equal(r.status, 200);
assert.equal((await call('POST', '/admin/players', { players: [{ name: 'A', saladNum: 1 }, { name: 'B', saladNum: 1 }] }, A)).status, 400);
const [mario, jana, peter] = r.data.meta.players;

// Prihlásenie
const tM = (await call('POST', '/claim', { playerId: mario.id })).data.token;
assert.equal((await call('POST', '/claim', { playerId: mario.id })).status, 409);
const tJ = (await call('POST', '/claim', { playerId: jana.id })).data.token;
const tP = (await call('POST', '/claim', { playerId: peter.id })).data.token;
const tS = (await call('POST', '/spectator', { name: 'Babka' })).data.token;

// Hlasovanie pred štartom nejde
assert.equal((await call('POST', '/vote', { saladNum: 2, score: 8 }, { 'x-token': tM })).status, 409);
await call('POST', '/admin/status', { status: 'open' }, A);

const vote = (t, saladNum, score) => call('POST', '/vote', { saladNum, score }, { 'x-token': t });
assert.equal((await vote(tM, 1, 10)).status, 400, 'vlastný šalát');
assert.equal((await vote(tM, 2, 11)).status, 400, 'známka mimo rozsah');
await vote(tM, 2, 5); await vote(tM, 2, 8); // zmena známky
await vote(tM, 3, 8);
await vote(tJ, 1, 9); await vote(tJ, 3, 7);
await vote(tP, 1, 7); await vote(tP, 2, 10);
await vote(tS, 1, 8); await vote(tS, 2, 6); await vote(tS, 3, 10);

// Stav hráča
r = await call('GET', '/state', null, { 'x-token': tM });
assert.deepEqual(r.data.myScores, { 2: 8, 3: 8 });
assert.equal(r.data.me.name, 'Mario');
assert.deepEqual(r.data.reveal, []);

// Organizátor nevidí známky pred uzavretím, ale vidí priebeh
r = await call('GET', '/admin/state', null, A);
assert.equal(r.data.results, null);
assert.deepEqual(r.data.progress.map((p) => [p.name, p.done, p.expected]),
  [['Mario', 2, 2], ['Jana', 2, 2], ['Peter', 2, 2], ['Babka', 3, 3]]);

// Uzavretie a výsledky: Mario 1 = (9+7+8)/3=8, Jana 2 = (8+10+6)/3=8, Peter 3 = (8+7+10)/3=8.33
await call('POST', '/admin/status', { status: 'closed' }, A);
assert.equal((await vote(tM, 2, 1)).status, 409, 'po uzavretí sa nehlasuje');
r = await call('GET', '/admin/state', null, A);
const res = r.data.results;
assert.equal(res[0].saladNum, 3);
// Remíza 8.0: Jana má jednu desiatku, Mario žiadnu -> Jana 2. miesto
assert.deepEqual(res.map((x) => [x.place, x.saladNum]), [[1, 3], [2, 2], [3, 1]]);

// Postupné odhalenie
await call('POST', '/admin/reveal', { step: 1 }, A);
r = await call('GET', '/state');
assert.deepEqual(r.data.reveal.map((x) => [x.place, x.saladNum, x.author]), [[3, 1, null]]);
await call('POST', '/admin/reveal', { step: 3, authors: true }, A);
r = await call('GET', '/state');
assert.equal(r.data.reveal.length, 3);
assert.equal(r.data.reveal[0].author, 'Peter');

// Odomknutie: token prestane platiť, známky ostanú
await call('POST', '/admin/unlock', { voterId: mario.id }, A);
assert.equal((await call('GET', '/state', null, { 'x-token': tM })).data.me, null);
const tM2 = (await call('POST', '/claim', { playerId: mario.id })).data.token;
assert.deepEqual((await call('GET', '/state', null, { 'x-token': tM2 })).data.myScores, { 2: 8, 3: 8 });

// Reset so zachovaním hráčov
await call('POST', '/admin/reset', { keepPlayers: true }, A);
r = await call('GET', '/state');
assert.equal(r.data.status, 'setup');
assert.equal(r.data.players.length, 3);
assert.ok(r.data.players.every((p) => !p.claimed));

console.log('Všetky testy prešli ✓');
