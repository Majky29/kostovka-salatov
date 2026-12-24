/* Koštovka šalátov – klient pre hráčov a televízor (/) aj organizátora (/#admin) */
(function () {
  'use strict';

  const app = document.getElementById('app');
  const who = document.getElementById('who');
  const TOKEN_KEY = 'kostovka_token';
  const PIN_KEY = 'kostovka_pin';
  const TV_KEY = 'kostovka_tv';
  const isAdmin = () => location.hash.replace('#', '').startsWith('admin');
  const isHistory = () => location.hash === '#historia';
  const historyLink = '<a class="hist-link" href="#historia">🏆 História výsledkov minulých ročníkov</a>';

  // ---------- pomocné ----------
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const bodov = (n) => (n === 1 ? 'bod' : n >= 2 && n <= 4 ? 'body' : 'bodov');
  const pts = (n) => String(n).replace('.', ',');
  let toastTimer;
  function toast(msg, isError) {
    const t = document.getElementById('toast');
    t.textContent = msg;
    t.className = 'toast' + (isError ? ' error' : '');
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (t.hidden = true), 3200);
  }
  async function api(method, path, body, extraHeaders) {
    const headers = { 'content-type': 'application/json', ...(extraHeaders || {}) };
    const token = localStorage.getItem(TOKEN_KEY);
    if (token) headers['x-token'] = token;
    const res = await fetch('/api' + path, { method, headers, body: body ? JSON.stringify(body) : undefined, cache: 'no-store' });
    let data = {};
    try { data = await res.json(); } catch { /* prázdna odpoveď */ }
    if (!res.ok) { const e = new Error(data.error || 'Chyba ' + res.status); e.status = res.status; e.data = data; throw e; }
    return data;
  }
  const adminApi = (method, path, body) => api(method, '/admin' + path, body, { 'x-admin-pin': localStorage.getItem(PIN_KEY) || '' });

  let pollTimer = null;
  function poll(fn, ms) {
    clearInterval(pollTimer);
    pollTimer = setInterval(() => { if (!document.hidden) fn(); }, ms);
  }

  function qrImg(cell) {
    const qr = qrcode(0, 'M');
    qr.addData(location.origin + '/');
    qr.make();
    return `<img src="${qr.createDataURL(cell || 8, 2)}" alt="QR kód s odkazom na koštovku">`;
  }

  // Spustí oslavu, keď sa práve odhalil víťaz (nie pri obnovení stránky s už odhaleným víťazom).
  const lastStep = { player: null, tv: null };
  function maybeCelebrate(who, s, quiet) {
    const prev = lastStep[who];
    lastStep[who] = s.status === 'closed' ? s.revealStep : 0;
    if (prev === null || !window.Celebration) return;
    if (s.status === 'closed' && s.revealStep >= s.revealTotal && s.revealTotal > 0 && prev < s.revealTotal) {
      const st = s.settings || {};
      Celebration.run({
        confetti: st.confetti, fireworks: st.fireworks && !quiet, applause: st.applause, quiet,
        music: st.music && !!s.music, musicUrl: s.music ? '/api/music?v=' + s.music.v : null,
        applauseUrl: s.applauseFile ? '/api/applause?v=' + s.applauseFile.v : null,
        musicStart: st.musicStart, musicLength: st.musicLength,
      });
    }
  }

  // Stupeň víťazov: 2. vľavo, 1. v strede (najvyšší), 3. vpravo.
  function podiumHtml(top) {
    const order = [top[1], top[0], top[2]];
    const cls = ['p2', 'p1', 'p3'];
    return `<div class="podium">${order.map((r, i) => !r ? '<div class="pod-col"></div>' : `
      <div class="pod-col ${cls[i]}" style="animation-delay:${[0.6, 1.2, 0][i]}s">
        <div class="pod-medal">${placeIcon(r.place)}</div>
        <div class="pod-name">${esc(r.author)}</div>
        <div class="pod-salad">Šalát č. ${r.saladNum}</div>
        <div class="pod-block"><div class="pod-pts">${pts(r.total)}<span> ${bodov(r.total)}</span></div><div class="pod-place">${r.place}</div></div>
      </div>`).join('')}</div>`;
  }

  // Medaily pre stupne víťazov, ostatné miesta číslom.
  const MEDALS = ['🥇', '🥈', '🥉'];
  const placeIcon = (place) => (place >= 1 && place <= 3 ? ['🥇', '🥈', '🥉'][place - 1] : place + '.');

  // Výsledková tabuľka: rows sú odhalené miesta (od víťaza nadol).
  function resultsHtml(rows, total, opts = {}) {
    const sorted = [...rows].sort((a, b) => a.place - b.place);
    const items = sorted.map((r) => `
      <div class="res p${r.place}">
        <div class="place">${placeIcon(r.place)}</div>
        <div class="num">${r.saladNum}</div>
        <div class="grow">
          <div class="res-title">Šalát č. ${r.saladNum} – ${esc(r.author)}</div>
          <div class="muted small">Najvyššia známka: <strong>${r.max}</strong> · Najnižšia: <strong>${r.min}</strong></div>
        </div>
        <div class="avg">${pts(r.total)}<span class="small muted"> ${bodov(r.total)}</span></div>
      </div>`).join('');
    const left = total - rows.length;
    return `<div class="results ${opts.present ? 'present' : ''}">
      ${left > 0 && opts.showLeft !== false ? `<p class="muted center">Zostáva odhaliť ${left} ${left === 1 ? 'miesto' : left < 5 ? 'miesta' : 'miest'}…</p>` : ''}
      ${items}</div>`;
  }

  // Celkový prehľad bodovania: riadky = hodnotitelia, stĺpce = šaláty.
  function matrixHtml(m) {
    if (!m) return '';
    const head = m.salads.map((c) => `<th class="c"><div class="mx-num">${c.saladNum}</div><div class="mx-author">${esc(c.author)}</div></th>`).join('');
    const rows = m.rows.map((r) => `<tr><th class="mx-name">${r.kind === 'spectator' ? '👀 ' : ''}${esc(r.name)}</th>${m.salads.map((c) => {
      const v = r.scores[c.saladNum];
      const cut = c.drop && (c.drop.hi === r.id || c.drop.lo === r.id);
      const own = c.saladNum === r.saladNum;
      return `<td class="c ${own ? 'mx-own' : ''} ${v === 10 && !own ? 'mx-ten' : ''} ${cut ? 'mx-cut' : ''}" title="${cut ? 'Škrtnutá známka' : own ? 'Vlastný šalát' : ''}">${v ?? ''}</td>`;
    }).join('')}</tr>`).join('');
    const totals = m.salads.map((c) => `<td class="c"><strong>${c.total == null ? '' : pts(c.total)}</strong></td>`).join('');
    const places = m.salads.map((c) => `<td class="c">${c.place ? placeIcon(c.place) : ''}</td>`).join('');
    return `<div class="mx-wrap"><table class="mx">
      <thead><tr><th class="mx-name">Hodnotiteľ / Šalát</th>${head}</tr></thead>
      <tbody>${rows}</tbody>
      <tfoot><tr><th class="mx-name">Spolu bodov</th>${totals}</tr><tr><th class="mx-name">Miesto</th>${places}</tr></tfoot>
    </table></div>
    <p class="mx-legend"><span class="mx-cut-key">7</span> škrtnutá najvyššia a najnižšia známka šalátu · <span class="mx-own-key">7</span> vlastný šalát (počíta sa) · <span class="mx-ten-key">10</span> desiatka</p>`;
  }

  // Zábavné štatistiky po vyhodnotení.
  const fmt = (x) => String(Math.round(x * 10) / 10).replace('.', ',');
  function statsHtml(st, matrix) {
    if (!st) return '';
    const tile = (icon, title, main, sub) => `<div class="st-tile"><div class="st-icon">${icon}</div><div class="st-title">${title}</div><div class="st-main">${main}</div><div class="st-sub">${sub}</div></div>`;
    const tiles = [];
    if (st.strictest) tiles.push(tile('🧊', 'Najprísnejší hodnotiteľ', esc(st.strictest.name), `ostatným dával priemerne ${fmt(st.strictest.avg)}`));
    if (st.generous && (!st.strictest || st.generous.name !== st.strictest.name)) tiles.push(tile('🎅', 'Najštedrejší hodnotiteľ', esc(st.generous.name), `ostatným dával priemerne ${fmt(st.generous.avg)}`));
    if (st.controversial) tiles.push(tile('🔥', 'Najspornejší šalát', `Šalát č. ${st.controversial.saladNum} – ${esc(st.controversial.author)}`, `známky od ${st.controversial.min} do ${st.controversial.max}`));
    if (st.unanimous && (!st.controversial || st.unanimous.saladNum !== st.controversial.saladNum)) tiles.push(tile('🤝', 'Najjednotnejší šalát', `Šalát č. ${st.unanimous.saladNum} – ${esc(st.unanimous.author)}`, st.unanimous.min === st.unanimous.max ? `všetci dali ${st.unanimous.min}` : `známky od ${st.unanimous.min} do ${st.unanimous.max}`));
    if (st.selfCritic) tiles.push(tile('🙈', 'Najväčší sebakritik', esc(st.selfCritic.name), `svojmu šalátu dal ${st.selfCritic.own}, ostatní priemerne ${fmt(st.selfCritic.othersAvg)}`));
    if (st.selfFan && st.selfFan.gap > 0 && (!st.selfCritic || st.selfFan.name !== st.selfCritic.name)) tiles.push(tile('😎', 'Najväčší sebavedomec', esc(st.selfFan.name), `svojmu šalátu dal ${st.selfFan.own}, ostatní priemerne ${fmt(st.selfFan.othersAvg)}`));
    let det = '';
    if (st.detectives) {
      const board = st.detectives;
      const cols = matrix ? matrix.salads : [];
      const tipTable = cols.length && board.length ? `<h3 style="margin-top:16px">Kto koho tipoval</h3><div class="mx-wrap"><table class="mx gx">
        <thead><tr><th class="mx-name">Tipujúci / Šalát</th>${cols.map((c) => `<th class="c"><div class="mx-num">${c.saladNum}</div><div class="mx-author">${esc(c.author)}</div></th>`).join('')}<th class="c">Správne</th></tr></thead>
        <tbody>${board.map((d) => `<tr><th class="mx-name">${d.kind === 'spectator' ? '👀 ' : ''}${esc(d.name)}</th>${cols.map((c) => {
          const t = d.tips && d.tips[c.saladNum];
          return t ? (t.own ? `<td class="c gx-own" title="vlastný šalát, nepočíta sa">${t.ok ? '' : '🤦 '}${esc(t.name)}</td>` : `<td class="c ${t.ok ? 'gx-ok' : 'gx-bad'}">${t.ok ? '✅' : '❌'} ${esc(t.name)}</td>`) : '<td class="c"></td>';
        }).join('')}<td class="c"><strong>${d.correct}/${d.total}</strong></td></tr>`).join('')}</tbody></table></div>` : '';
      const sal = (arr) => arr.map((x) => `Šalát č. ${x.saladNum} – ${esc(x.author)}`).join('<br>');
      const gTiles = [];
      if (st.mostGuessed) { const m = st.mostGuessed[0]; gTiles.push(tile('🎯', st.mostGuessed.length > 1 ? 'Najviac uhádnuté šaláty' : 'Najviac uhádnutý šalát', sal(st.mostGuessed), m.ok ? `autora uhádlo ${m.ok} z ${m.total} tipujúcich` : 'nikto neuhádol žiadny šalát')); }
      if (st.leastGuessed) { const m = st.leastGuessed[0]; gTiles.push(tile('🫥', st.leastGuessed.length > 1 ? 'Najmenej uhádnuté šaláty' : 'Najmenej uhádnutý šalát', sal(st.leastGuessed), m.ok ? `autora uhádlo len ${m.ok} z ${m.total} tipujúcich` : `autora neuhádol nikto z ${m.total} tipujúcich`)); }
      if (st.ownMissed) gTiles.push(st.ownMissed.length
        ? tile('🤦', 'Tabuľa hanby', st.ownMissed.map((x) => `${esc(x.name)} <span class="st-sub">(č. ${x.saladNum}, tipol ${esc(x.guessed)})</span>`).join('<br>'), `nespoznal${st.ownMissed.length > 1 ? 'i' : ''} vlastný šalát`)
        : tile('🤦', 'Tabuľa hanby', 'Prázdna', 'každý spoznal svoj šalát'));
      const gGrid = gTiles.length ? `<div class="st-grid" style="margin-bottom:14px">${gTiles.join('')}</div>` : '';
      det = `<div class="st-det">${gGrid}<h3>🕵️ Najlepší detektív (kto najpresnejšie uhádol autorov)</h3>${board.length ? `<ol class="hist-list">${board.map((d, i) => {
        const score = (x) => (x.total ? x.correct / x.total : 0);
        const place = board.findIndex((x) => score(x) === score(d)); // rovnaký výsledok = rovnaké miesto
        return `<li><span class="hist-place">${place < 3 && d.correct > 0 ? MEDALS[place] : place + 1 + '.'}</span><span class="grow">${esc(d.name)}</span><span class="hist-pts">${d.correct} z ${d.total} správne</span></li>`;
      }).join('')}</ol>` : '<p class="muted small">Nikto nehádal.</p>'}${tipTable}</div>`;
    }
    return `<div class="st-grid">${tiles.join('')}</div>${det}`;
  }

  // =====================================================================
  // HRÁČ / DIVÁK
  // =====================================================================
  let pState = null;
  let pLastJson = '';
  let draft = null; // rozpracované známky {saladNum: score}
  let sending = false;
  let confirmSubmit = false;
  // Náhodné poradie mien, nové pri každom načítaní stránky (aby sa nedalo odhadnúť číslo šalátu).
  const shuffleKey = new Map();
  const shuffled = (players) => {
    for (const p of players) if (!shuffleKey.has(p.id)) shuffleKey.set(p.id, Math.random());
    return [...players].sort((a, b) => shuffleKey.get(a.id) - shuffleKey.get(b.id));
  };

  async function playerLoad() {
    try {
      const s = await api('GET', '/state');
      if (!s.me && localStorage.getItem(TOKEN_KEY)) {
        localStorage.removeItem(TOKEN_KEY); // odomknuté alebo reštart súťaže
        draft = null;
        confirmSubmit = false;
        if (s.status === 'open') toast('Organizátor reštartoval súťaž alebo ťa odhlásil. Vyber svoje meno znova.');
      }
      const j = JSON.stringify(s);
      if (j === pLastJson) return;
      // Kým má hráč otvorený výber mena, neprekresľovať (zavrel by sa mu).
      if (pState && document.activeElement && document.activeElement.matches('select[data-guess]') && s.status === pState.status) return;
      pLastJson = j;
      pState = s;
      playerRender();
    } catch (e) {
      if (!pState) app.innerHTML = `<div class="card center"><p>Nepodarilo sa pripojiť. Skúšam znova…</p></div>`;
    }
  }

  function playerRender() {
    const s = pState;
    updateTvBtn();
    who.innerHTML = s.me ? `${s.me.kind === 'spectator' ? '👀 ' : '🧑‍🍳 '}${esc(s.me.name)}` : '';
    if (s.status === 'closed') return playerResults();
    if (!s.me) return playerChoose();
    return playerVote();
  }

  function playerChoose() {
    const s = pState;
    // Stav: voľné meno, práve hodnotí (prihlásený), odoslal.
    const btn = (p) => {
      const state = p.submitted ? 'sent' : p.claimed ? 'busy' : '';
      const label = p.submitted ? '<span class="st-chip sent">odoslané</span>' : p.claimed ? '<span class="st-chip busy">práve hodnotí</span>' : '';
      return `<button data-claim="${p.id}" class="${p.spectator ? 'spect' : ''} ${state ? 'taken ' + state : ''}" ${state ? 'disabled' : ''}>${esc(p.name)}${label}</button>`;
    };
    const parts = shuffled(s.players.filter((p) => !p.spectator && !p.noTaste)).map(btn).join('');
    const specs = shuffled(s.players.filter((p) => p.spectator)).map(btn).join('');
    app.innerHTML = `
      <div class="card">
        <h2>🧑‍🍳 Účastníci</h2>
        ${parts ? `<p class="muted small">Priniesol si šalát? Vyber svoje meno.</p><div class="names">${parts}</div>`
          : '<p class="muted">Organizátor ešte nezadal účastníkov.</p>'}
      </div>
      ${specs ? `<div class="card">
        <h2>👀 Diváci</h2>
        <p class="muted small">Šalát si nepriniesol, ale hodnotíš? Vyber svoje meno.</p>
        <div class="names">${specs}</div>
      </div>` : ''}
      <p class="muted small center">Nevidíš svoje meno? Ozvi sa organizátorovi.</p>
      ${historyLink}`;
    app.querySelectorAll('[data-claim]').forEach((b) => b.addEventListener('click', async () => {
      const name = b.textContent.trim();
      b.disabled = true;
      try {
        const { token } = await api('POST', '/claim', { playerId: b.dataset.claim });
        localStorage.setItem(TOKEN_KEY, token);
        toast('Ahoj, ' + name + '!');
      } catch (e) { toast(e.message, true); }
      pLastJson = '';
      playerLoad();
    }));
  }

  function playerVote() {
    const s = pState;
    const open = s.status === 'open';
    if (s.mySubmitted) { draft = null; return playerSubmitted(); }
    if (draft === null) draft = {};

    const mine = s.salads; // hodnotí sa aj vlastný šalát a počíta sa
    const guessing = s.settings.guessing && !s.myGuesses && !s.me.organizer;
    const done = mine.filter((n) => draft[n]).length;
    const gDone = guessing ? mine.filter((n) => gDraft[n]).length : mine.length;
    const complete = done === mine.length && gDone === mine.length && mine.length > 0;
    const banner = s.status === 'setup'
      ? '<div class="card center"><strong>⏳ Hodnotenie sa ešte nezačalo.</strong><br><span class="muted small">Keď ho organizátor spustí, tlačidlá sa odomknú samé.</span></div>' : '';
    const cards = mine.map((n) => {
      const cur = draft[n];
      const btns = Array.from({ length: 10 }, (_, i) => i + 1)
        .map((v) => `<button data-salad="${n}" data-score="${v}" class="${cur === v ? 'sel' : ''}" ${open ? '' : 'disabled'}>${v}</button>`).join('');
      return `<div class="card salad ${cur ? 'done' : ''}">
        <div class="salad-head"><div class="num">${n}</div>
          <div><strong>Šalát č. ${n}</strong><div class="muted small">${cur ? 'Tvoja známka: <strong>' + cur + '</strong>' : 'Zatiaľ nehodnotené'}</div></div></div>
        <div class="scores">${btns}</div>
        ${guessing ? `<div class="guess-inline"><label class="small muted" for="g${n}">🕵️ Kto ho priniesol?</label>${guessSelect(n, !open)}</div>` : ''}</div>`;
    }).join('');
    app.innerHTML = `
      ${banner}
      <div class="card sticky-progress">
        <div class="row"><strong class="grow">Ohodnotené ${done} z ${mine.length}${guessing ? ` · 🕵️ tipy ${gDone} z ${mine.length}` : ''}</strong>
</div>
        <div class="progress" style="margin-top:8px"><div style="width:${mine.length ? ((done + gDone) / (2 * mine.length)) * 100 : 0}%"></div></div>
      </div>
      ${cards}
      <div class="card">
        <button id="submitBtn" class="big ${confirmSubmit ? 'danger' : ''}" ${open && complete && !sending ? '' : 'disabled'}>${confirmSubmit ? '⚠️ Naozaj odoslať? Ťukni znova' : '📨 Odoslať hodnotenie'}</button>
        ${open && !complete ? `<p class="muted small center" style="margin:8px 0 0">${done < mine.length ? `Najprv ohodnoť všetky šaláty (chýba ${mine.length - done}).` : `Doplň ešte tipy, kto čo priniesol (chýba ${mine.length - gDone}).`}</p>` : ''}
        ${open && complete ? `<p class="muted small center" style="margin:8px 0 0">Po odoslaní sa známky${guessing ? ' ani tipy' : ''} už nedajú zmeniť.</p>` : ''}
      </div>`;
    app.querySelectorAll('[data-score]').forEach((b) => b.addEventListener('click', () => {
      draft[b.dataset.salad] = Number(b.dataset.score);
      confirmSubmit = false;
      playerRender();
    }));
    bindGuessSelects(() => { confirmSubmit = false; });
    document.getElementById('submitBtn').addEventListener('click', () => {
      if (!confirmSubmit) { confirmSubmit = true; playerRender(); return; }
      confirmSubmit = false;
      submitScores();
    });
  }

  async function submitScores() {
    sending = true;
    playerRender();
    try {
      const guessing = pState.settings.guessing && !pState.myGuesses && !pState.me.organizer;
      const r = await api('POST', '/submit', guessing ? { scores: draft, guesses: gDraft } : { scores: draft });
      pState.myScores = r.myScores;
      if (r.myGuesses) { pState.myGuesses = r.myGuesses; gDraft = {}; }
      pState.mySubmitted = true;
      draft = null;
      window.scrollTo(0, 0);
    } catch (e) { toast(e.message, true); }
    sending = false;
    pLastJson = '';
    playerRender();
  }

  function playerSubmitted() {
    const s = pState;
    // Známky a tipy autorov v jednej tabuľke: jeden riadok na šalát.
    const nameOf = Object.fromEntries(s.players.map((p) => [p.id, p.name]));
    const g = s.myGuesses;
    const list = Object.keys(s.myScores).map(Number).sort((a, b) => a - b)
      .map((n) => `<tr><td>Šalát č. ${n}</td><td class="c"><strong>${s.myScores[n]}</strong></td>${g ? `<td class="r"><strong>${esc(nameOf[g[n]] || '?')}</strong></td>` : ''}</tr>`).join('');
    app.innerHTML = `
      <div class="card center sent">
        <div class="sent-icon">✅</div>
        <h2>Hodnotenie odoslané!</h2>
        <p>Ďakujeme. Tvoje známky sú uložené a platia.</p>
        <p class="muted small">Výsledky sa ukážu na televízore po uzavretí súťaže.</p>
      </div>
      ${g ? '' : guessHtml()}
      <div class="card">
        <h2>${g ? 'Tvoje známky a tipy' : 'Tvoje známky'}</h2>
        <table class="my-sum"><tr><th>Šalát</th><th class="c">Známka</th>${g ? '<th class="r">🕵️ Tip autora</th>' : ''}</tr>${list}</table>
        ${g ? '<p class="muted small">Koľko si uhádol, sa dozvieš v štatistikách po vyhodnotení.</p>' : ''}
      </div>
      ${historyLink}`;
    bindGuess();
  }

  // Hádanie autorov: po odoslaní známok tipne, kto priniesol ktorý šalát.
  let gDraft = {};
  let gConfirm = false;
  function guessHtml() {
    const s = pState;
    // Háda každý šalát vrátane svojho a v zozname je aj on sám, aby sa nič neprezradilo.
    const salads = s.salads;
    if (!s.settings.guessing || s.me.organizer || s.status !== 'open' || !salads.length) return '';
    const done = salads.filter((n) => gDraft[n]).length;
    return `<div class="card guess">
      <h2>🕵️ Hádaj, kto priniesol ktorý šalát</h2>
      <p class="muted small">Bonusová hra, do bodov sa nepočíta. Tipuj všetky šaláty, aj ten svoj (aby si sa neprezradil). Každé meno môže byť len raz. Tipy sa dajú odoslať len raz.</p>
      ${salads.map((n) => `<div class="guess-row"><div class="num">${n}</div>${guessSelect(n)}</div>`).join('')}
      <button id="guessBtn" class="big ${gConfirm ? 'danger' : ''}" style="margin-top:12px" ${done === salads.length ? '' : 'disabled'}>${gConfirm ? '⚠️ Naozaj odoslať tipy? Ťukni znova' : '🕵️ Odoslať tipy'}</button>
      ${done < salads.length ? `<p class="muted small center" style="margin:8px 0 0">Chýba ešte ${salads.length - done}.</p>` : ''}
    </div>`;
  }
  // Výber autora: meno použité pri inom šaláte je v ponuke zakázané (každý priniesol jeden šalát).
  function guessSelect(n, disabled) {
    const s = pState;
    const usedAt = {};
    for (const [k, id] of Object.entries(gDraft)) if (Number(k) !== n) usedAt[id] = k;
    const authors = shuffled(s.players.filter((p) => !p.spectator));
    return `<select data-guess="${n}" id="g${n}" class="grow" ${disabled ? 'disabled' : ''}><option value="">– vyber meno –</option>${authors.map((a) =>
      `<option value="${a.id}" ${gDraft[n] === a.id ? 'selected' : ''} ${usedAt[a.id] ? 'disabled' : ''}>${esc(a.name)}${usedAt[a.id] ? ` (už pri č. ${usedAt[a.id]})` : ''}</option>`).join('')}</select>`;
  }
  function bindGuessSelects(onChange) {
    app.querySelectorAll('[data-guess]').forEach((sel) => (sel.onchange = () => {
      if (sel.value) gDraft[sel.dataset.guess] = sel.value; else delete gDraft[sel.dataset.guess];
      onChange();
      const y = window.scrollY;
      playerRender();
      window.scrollTo(0, y);
    }));
  }
  function bindGuess() {
    bindGuessSelects(() => { gConfirm = false; });
    const b = document.getElementById('guessBtn');
    if (b) b.onclick = async () => {
      if (!gConfirm) { gConfirm = true; playerRender(); return; }
      gConfirm = false;
      b.disabled = true;
      try {
        const r = await api('POST', '/guess', { guesses: gDraft });
        pState.myGuesses = r.myGuesses;
        gDraft = {};
        toast('Tipy odoslané. Uvidíme, aký si detektív!');
      } catch (e) { toast(e.message, true); }
      pLastJson = '';
      playerRender();
    };
  }

  function playerResults() {
    const s = pState;
    maybeCelebrate('player', s, true); // na telefónoch len konfety, bez zvuku
    app.innerHTML = `
      <div class="card center">
        <h2>🔒 Súťaž je uzavretá</h2>
        <p class="muted">${s.reveal.length ? (s.reveal.length >= s.revealTotal ? 'Konečné výsledky:' : 'Vyhodnotenie práve prebieha na televízore:') : 'Výsledky sa ukážu na televízore. Tu sa objavia tiež.'}</p>
      </div>
      ${resultsHtml(s.reveal, s.revealTotal, { showLeft: s.reveal.length > 0 })}
      ${s.matrix ? `<div class="card" style="margin-top:14px"><h2>📊 Celkový prehľad bodovania</h2>${matrixHtml(s.matrix)}</div>` : ''}
      ${s.stats ? `<div class="card"><h2>📈 Štatistiky</h2>${statsHtml(s.stats, s.matrix)}</div>` : ''}
      ${historyLink}`;
  }

  // =====================================================================
  // HISTÓRIA VÝSLEDKOV
  // =====================================================================
  const ptsText = (p) => (p == null ? '' : `<span class="hist-pts">${p} ${bodov(p)}</span>`);

  const photoSrc = (p, thumb) => `/api/photo/${p.id}${thumb && p.thumb ? '/thumb' : ''}`;
  const galleryGrid = (photos) => photos.length ? `<div class="gal-grid">${photos.map((p) => `<button class="gal-th" data-photo="${p.id}"><img src="${photoSrc(p, true)}" alt="Fotka z koštovky" loading="lazy"></button>`).join('')}</div>` : '';

  // Prezeranie fotiek na celú obrazovku (šípky, potiahnutie prstom, Esc).
  function openLightbox(photos, idx) {
    const box = document.createElement('div');
    box.className = 'lightbox';
    box.innerHTML = `<img alt="Fotka z koštovky"><button class="lb-x" aria-label="Zavrieť">✕</button>
      ${photos.length > 1 ? '<button class="lb-prev" aria-label="Predchádzajúca">‹</button><button class="lb-next" aria-label="Ďalšia">›</button>' : ''}<div class="lb-count"></div>`;
    document.body.appendChild(box);
    const img = box.querySelector('img');
    const show = () => { img.src = photoSrc(photos[idx]); box.querySelector('.lb-count').textContent = photos.length > 1 ? `${idx + 1} / ${photos.length}` : ''; };
    const go = (d) => { idx = (idx + d + photos.length) % photos.length; show(); };
    const close = () => { box.remove(); document.removeEventListener('keydown', key); };
    const key = (e) => { if (e.key === 'Escape') close(); else if (e.key === 'ArrowLeft') go(-1); else if (e.key === 'ArrowRight') go(1); };
    document.addEventListener('keydown', key);
    box.onclick = (e) => {
      if (e.target.classList.contains('lb-prev')) go(-1);
      else if (e.target.classList.contains('lb-next')) go(1);
      else if (e.target !== img) close();
    };
    let x0 = null;
    box.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; }, { passive: true });
    box.addEventListener('touchend', (e) => { if (x0 === null) return; const dx = e.changedTouches[0].clientX - x0; x0 = null; if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1); });
    show();
  }

  function historyYearHtml(h) {
    const row = (e, i) => `<li><span class="hist-place">${i < 3 ? MEDALS[i] : i + 1 + '.'}</span><span class="grow">${esc(e.name)}</span>${ptsText(e.points)}</li>`;
    const top = h.entries.slice(0, 3).map(row).join('');
    const rest = h.entries.slice(3).map((e, i) => row(e, i + 3)).join('');
    const photos = h.photos || [];
    return `<div class="card hist-year" data-year="${h.year}">
      <div class="hist-head"><span class="hist-yr">${h.year}</span></div>
      ${h.entries.length ? `<ol class="hist-list">${top}</ol>` : photos.length ? '' : '<p class="muted small">Poradie nie je zadané.</p>'}
      ${rest ? `<details><summary>Zobraziť celé poradie (${h.entries.length})</summary><ol class="hist-list">${rest}</ol></details>` : ''}
      ${photos.length ? `<div class="hist-photos"><div class="small muted">📷 Fotky (${photos.length})</div>${galleryGrid(photos)}</div>` : ''}
    </div>`;
  }

  // Prehľad medailistov za celú históriu (miesto podľa poradia v ročníku, ako v zozname nižšie).
  function medalTableHtml(history) {
    const tally = {};
    for (const h of history) h.entries.slice(0, 3).forEach((e, i) => {
      const t = (tally[e.name] ||= { name: e.name, m: [0, 0, 0], years: [] });
      t.m[i]++;
      if (i === 0) t.years.push(h.year);
    });
    const rows = Object.values(tally).sort((a, b) => b.m[0] - a.m[0] || b.m[1] - a.m[1] || b.m[2] - a.m[2] || a.name.localeCompare(b.name, 'sk'));
    if (!rows.length) return '';
    const missing = history.filter((h) => h.entries.length < 3).map((h) => h.year).sort((a, b) => a - b);
    return `<div class="card medal-card"><h3>🏅 Medailisti všetkých čias</h3>
      <table class="medal-table"><thead><tr><th></th><th>Meno</th><th class="c">🥇</th><th class="c">🥈</th><th class="c">🥉</th><th class="c">Spolu</th></tr></thead>
      <tbody>${rows.map((r, i) => {
        const place = rows.findIndex((x) => x.m.join() === r.m.join());
        return `<tr><td class="mt-place">${place + 1}.</td><td><strong>${esc(r.name)}</strong>${r.years.length ? `<div class="mt-years">víťaz ${r.years.sort((a, b) => a - b).join(', ')}</div>` : ''}</td>${r.m.map((n) => `<td class="c ${n ? '' : 'mt-zero'}">${n || '–'}</td>`).join('')}<td class="c"><strong>${r.m[0] + r.m[1] + r.m[2]}</strong></td></tr>`;
      }).join('')}</tbody></table>
      ${missing.length ? `<p class="muted small" style="margin:10px 0 0">Neúplné výsledky: ${missing.join(', ')}. Máte doma staré výsledky? Doplňte ich a tabuľka sa spresní. 😉</p>` : ''}
    </div>`;
  }

  async function historyPage() {
    who.innerHTML = '';
    app.innerHTML = '<p class="muted center">Načítavam…</p>';
    let history = [];
    let photos = [];
    try {
      const [h, g] = await Promise.all([api('GET', '/history'), api('GET', '/gallery').catch(() => ({ photos: [] }))]);
      history = h.history;
      photos = g.photos || [];
    } catch (e) { toast(e.message, true); }
    // Ročníky z histórie aj z galérie (aj rok len s fotkami).
    const years = [...new Set([...history.map((h) => h.year), ...photos.map((p) => p.year)])].sort((a, b) => b - a);
    const list = years.map((y) => ({ ...(history.find((h) => h.year === y) || { year: y, entries: [] }), photos: photos.filter((p) => p.year === y) }));
    app.innerHTML = `
      <a class="hist-back" href="#">← Späť</a>
      <h2 class="hist-title">🏆 História výsledkov</h2>
      ${medalTableHtml(history)}
      ${list.length ? list.map(historyYearHtml).join('') : '<div class="card"><p class="muted">Zatiaľ tu nie sú žiadne ročníky.</p></div>'}`;
    app.querySelector('.hist-back').onclick = (e) => { e.preventDefault(); history_back(); };
    app.querySelectorAll('[data-photo]').forEach((b) => (b.onclick = () => {
      const yp = list.find((h) => h.year === Number(b.closest('[data-year]').dataset.year)).photos;
      openLightbox(yp, yp.findIndex((p) => p.id === b.dataset.photo));
    }));
  }
  const history_back = () => { location.hash = ''; };

  // =====================================================================
  // TELEVÍZOR
  // =====================================================================
  let tState = null;
  let tLastJson = '';
  let tBusy = false;
  let tvView = 'list'; // list | matrix | stats

  async function tvLoad() {
    try {
      const s = await api('GET', '/state');
      const j = JSON.stringify(s);
      if (j === tLastJson) return;
      tLastJson = j;
      tState = s;
      tvRender();
    } catch { /* skúsi pri ďalšom kole */ }
  }

  // Celá obrazovka a ovládanie šípkami na diaľkovom ovládači.
  const fsBtn = () => (document.fullscreenEnabled && !document.fullscreenElement ? '<button id="tvFs" class="secondary">⛶ Celá obrazovka</button>' : '');
  function bindFs() {
    const b = document.getElementById('tvFs');
    if (b) b.onclick = () => document.documentElement.requestFullscreen().catch(() => toast('Tento prehliadač celú obrazovku nepovolil.', true));
  }
  document.addEventListener('fullscreenchange', () => { if (localStorage.getItem(TV_KEY) && tState && !isAdmin() && !isHistory()) tvRender(); });
  const focusKey = (el) => (!el || !app.contains(el) ? null : el.id ? '#' + el.id : el.dataset.view ? `[data-view="${el.dataset.view}"]` : null);
  let tvLastScreen = '';
  function tvAfterRender(screenKey, prevFocus) {
    bindFs();
    if (screenKey !== tvLastScreen) {
      // Nová obrazovka: späť hore a zamerať hlavné tlačidlo (Enter na ovládači ho stlačí).
      tvLastScreen = screenKey;
      window.scrollTo(0, 0);
      const primary = document.getElementById('tvNext') || app.querySelector('[data-view]') || app.querySelector('#tvFs');
      if (primary) primary.focus({ preventScroll: true });
    } else if (prevFocus) {
      const el = app.querySelector(prevFocus);
      if (el) el.focus({ preventScroll: true });
    }
  }

  // Prehľad na televízore: kto ešte nie je prihlásený, kto práve hodnotí a kto už odoslal.
  function tvBoard(s) {
    const voters = s.players.filter((p) => !p.noTaste);
    const groups = [
      ['idle', '🟢 Môžu sa pripojiť', voters.filter((p) => !p.claimed && !p.submitted)],
      ['busy', '🟠 Práve hodnotia', voters.filter((p) => p.claimed && !p.submitted)],
      ['sent', '🔴 Odoslali', voters.filter((p) => p.submitted)],
    ];
    return `<div class="tv-board">${groups.map(([cls, title, list]) => `
      <div class="tv-group g-${cls}"><div class="tv-group-title">${title} <span>${list.length}</span></div>
        <div class="tv-names">${list.length ? list.map((p) => `<span class="tv-name ${cls}${p.spectator ? ' spect' : ''}">${p.spectator ? '👀 ' : ''}${esc(p.name)}</span>`).join('') : '<span class="muted small">nikto</span>'}</div>
      </div>`).join('')}</div>`;
  }

  function tvRender() {
    const s = tState;
    const prevFocus = focusKey(document.activeElement);
    who.innerHTML = '📺 Televízor · <a href="#" id="tvExit" style="color:#fff">ukončiť</a>';
    document.getElementById('tvExit').onclick = (e) => { e.preventDefault(); localStorage.removeItem(TV_KEY); start(); };
    app.className = 'wide tv';
    document.body.classList.add('tv-mode');

    if (s.status !== 'closed') {
      const pct = s.voterCount ? Math.round((s.submittedCount / s.voterCount) * 100) : 0;
      app.innerHTML = `
        <div class="tv-wait">
          <div class="tv-qr qr">${qrImg(10)}<div class="muted">Naskenuj a hodnoť</div></div>
          <div class="tv-info">
            <img src="salat.svg" alt="" class="tv-logo" style="margin:0 0 8px"><h2 class="tv-title">Vianočná koštovka šalátov</h2>
            <p class="tv-status">${s.status === 'open' ? '🗳️ Hodnotí sa…' : '⏳ Čakáme na začiatok'}</p>
            ${s.status === 'open' ? `
              <p class="tv-count"><strong>${s.submittedCount}</strong> z ${s.voterCount} odoslalo hodnotenie</p>
              <div class="progress tv-progress"><div style="width:${pct}%"></div></div>
              ${tvBoard(s)}` : ''}
            <p class="muted">Výsledky sa tu zobrazia po uzavretí súťaže.</p>
            <a class="hist-link" href="#historia" style="text-align:left;padding:0">🏆 História minulých ročníkov</a>
            <div class="row" style="margin-top:14px">${fsBtn()}</div>
          </div>
        </div>`;
      return tvAfterRender('wait', prevFocus);
    }

    const total = s.revealTotal;
    const step = s.revealStep;
    maybeCelebrate('tv', s, false);
    // Skladbu a potlesk načítať vopred, aby pri víťazovi zazneli hneď a naraz.
    if (window.Celebration && s.revealStep < s.revealTotal) {
      const st = s.settings || {};
      Celebration.preload([st.music && s.music && '/api/music?v=' + s.music.v, st.applause && s.applauseFile && '/api/applause?v=' + s.applauseFile.v].filter(Boolean));
    }
    if (step === 0) {
      app.innerHTML = `
        <div class="tv-center">
          <h2 class="tv-title">🔒 Hodnotenie je uzavreté</h2>
          <p class="tv-status">Kto vyhral tohtoročnú koštovku?</p>
          <div class="row" style="justify-content:center"><button id="tvNext" class="tv-btn">🎉 Zobraziť výsledky</button>${fsBtn()}</div>
          <p class="muted small">Šípkami vyber tlačidlo, potvrď OK / Enter</p>
        </div>`;
    } else {
      const done = step >= total;
      const winner = done ? s.reveal.find((r) => r.place === 1) : null;
      const nextPlace = total - step;
      if (!done) tvView = 'list';
      const viewBtns = (cur) => `
        ${cur !== 'list' ? '<button data-view="list" class="tv-btn">🏆 Poradie</button>' : ''}
        ${cur !== 'matrix' && s.matrix ? '<button data-view="matrix" class="tv-btn" style="background:var(--green)">📊 Celkový prehľad</button>' : ''}
        ${cur !== 'stats' && s.stats ? '<button data-view="stats" class="tv-btn" style="background:var(--green-2)">📈 Štatistiky</button>' : ''}`;
      const bindViews = () => app.querySelectorAll('[data-view]').forEach((b) => (b.onclick = () => { tvView = b.dataset.view; tvRender(); }));
      if (done && tvView === 'matrix' && s.matrix) {
        app.innerHTML = `
          <div class="tv-controls">${viewBtns('matrix')}${fsBtn()}</div>
          <h2 class="tv-title center">📊 Celkový prehľad bodovania</h2>
          <div class="present-mx">${matrixHtml(s.matrix)}</div>`;
        bindViews();
        return tvAfterRender('matrix', prevFocus);
      }
      if (done && tvView === 'stats' && s.stats) {
        app.innerHTML = `
          <div class="tv-controls">${viewBtns('stats')}${fsBtn()}</div>
          <h2 class="tv-title center">📈 Štatistiky koštovky</h2>
          <div class="present-st">${statsHtml(s.stats, s.matrix)}</div>`;
        bindViews();
        return tvAfterRender('stats', prevFocus);
      }
      const podiumMode = (s.settings || {}).revealMode === 'podium';
      const podiumNext = podiumMode && nextPlace <= 3;
      const sorted = [...s.reveal].sort((a, b) => a.place - b.place);
      const showPodium = podiumMode && done;
      // Ovládanie je hore a nehýbe sa. Najnovšie odhalené miesto je vždy hneď pod ním,
      // horšie miesta sa posúvajú nadol a môžu zmiznúť pod okrajom obrazovky.
      app.innerHTML = `
        <div class="tv-controls">
          ${!done ? `<button id="tvNext" class="tv-btn" ${podiumNext || nextPlace === 1 ? `data-final="${podiumNext ? 'podium' : 'winner'}"` : ''}>${podiumNext ? '🏆 Odhaliť stupeň víťazov' : nextPlace === 1 ? '🥇 Odhaliť víťaza' : '🎁 Odhaliť ' + nextPlace + '. miesto'}</button>` : ''}
          ${done ? viewBtns('list') : ''}
          <button id="tvBack" class="secondary">↩︎ Späť o krok</button>
          ${fsBtn()}
        </div>
        ${showPodium ? podiumHtml(sorted.slice(0, 3)) : winner ? `<div class="winner">🥇 Víťaz: Šalát č. ${winner.saladNum} – ${esc(winner.author)} 🥇</div>` : ''}
        ${resultsHtml(showPodium ? sorted.slice(3) : s.reveal, showPodium ? sorted.length - 3 : total, { present: true, showLeft: false })}`;
    }
    const next = document.getElementById('tvNext');
    if (next) next.onclick = () => (next.dataset.final ? tvCountdown(next.dataset.final === 'podium' ? '🥁 Na stupni víťazov sú…' : '🥁 A víťazom sa stáva…', () => tvReveal(step + 1)) : tvReveal(step + 1));
    const back = document.getElementById('tvBack');
    if (back) back.onclick = () => tvReveal(step - 1);
    app.querySelectorAll('[data-view]').forEach((b) => (b.onclick = () => { tvView = b.dataset.view; tvRender(); }));
    tvAfterRender('list:' + step, prevFocus);
  }

  // Krátky odpočet 3-2-1 s vírením bubna pred odhalením víťaza (aj stupňa víťazov).
  let tCounting = false;
  function tvCountdown(label, done) {
    if (tCounting || tBusy) return;
    tCounting = true;
    const secs = 3;
    const ov = document.createElement('div');
    ov.className = 'countdown';
    document.body.appendChild(ov);
    if (window.Celebration && Celebration.drumRoll) Celebration.drumRoll(secs);
    let n = secs;
    const tick = () => {
      if (n === 0) { ov.remove(); tCounting = false; done(); return; }
      ov.innerHTML = `<div class="cd-label">${label}</div><div class="cd-num">${n}</div>`;
      n--;
      setTimeout(tick, 1000);
    };
    tick();
  }

  async function tvReveal(step) {
    if (tBusy || tCounting) return;
    tBusy = true;
    try {
      await api('POST', '/reveal', { step });
      tLastJson = '';
      await tvLoad();
    } catch (e) { toast(e.message, true); }
    tBusy = false;
  }

  // Ovládač televízora: šípky presúvajú výber medzi tlačidlami, OK / Enter stlačí vybrané.
  function moveFocus(dir) {
    const items = [...document.querySelectorAll('#app button:not([disabled]), #app a[href], #tvExit')]
      .filter((el) => el.offsetParent !== null);
    if (!items.length) return false;
    const cur = document.activeElement;
    if (!items.includes(cur)) { (document.getElementById('tvNext') || items[0]).focus(); return true; }
    const r0 = cur.getBoundingClientRect();
    const c0 = { x: r0.left + r0.width / 2, y: r0.top + r0.height / 2 };
    let best = null;
    let bestScore = Infinity;
    for (const el of items) {
      if (el === cur) continue;
      const r = el.getBoundingClientRect();
      const c = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      const dx = c.x - c0.x;
      const dy = c.y - c0.y;
      const main = dir === 'left' ? -dx : dir === 'right' ? dx : dir === 'up' ? -dy : dy;
      const side = dir === 'left' || dir === 'right' ? Math.abs(dy) : Math.abs(dx);
      if (main <= 4) continue;
      const score = main + side * 2;
      if (score < bestScore) { bestScore = score; best = el; }
    }
    if (!best) return false;
    best.focus({ preventScroll: true });
    best.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    return true;
  }
  function tvKeys(e) {
    if (!localStorage.getItem(TV_KEY) || isAdmin() || isHistory() || !tState) return;
    const dirs = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };
    if (dirs[e.key]) {
      if (moveFocus(dirs[e.key])) e.preventDefault(); // inak sa stránka normálne posunie
      return;
    }
    const focusedBtn = document.activeElement && document.activeElement.matches('#app button, #app a, #tvExit');
    if ((e.key === 'Enter' || e.key === ' ') && !focusedBtn) {
      // Nič nie je vybrané: Enter stlačí hlavné tlačidlo.
      const primary = document.getElementById('tvNext') || app.querySelector('[data-view]');
      if (primary) { e.preventDefault(); primary.click(); }
    }
    if (e.key === 'PageDown' && tState.status === 'closed' && tState.revealStep < tState.revealTotal) { e.preventDefault(); const nb = document.getElementById('tvNext'); if (nb) nb.click(); }
  }
  document.addEventListener('keydown', tvKeys);

  // =====================================================================
  // ORGANIZÁTOR
  // =====================================================================
  let aState = null;
  let editorDirty = false;
  let resetArmed = false;
  let rowArmed = null; // 'kick:id' / 'clear:id' čaká na potvrdenie druhým klikom
  const armBtn = (action, id, label, title) => {
    const armed = rowArmed === action + ':' + id;
    return `<button class="small ${armed ? 'danger' : 'secondary'}" data-row="${action}" data-id="${id}" title="${title}">${armed ? 'Naozaj? Klikni znova' : label}</button>`;
  };

  async function adminLoad() {
    try {
      aState = await adminApi('GET', '/state');
      adminRender();
    } catch (e) {
      if (e.status === 401) return adminLogin(e.data && e.data.needInit, e.data && !e.data.needInit && localStorage.getItem(PIN_KEY));
      toast(e.message, true);
    }
  }

  function adminLogin(needInit, wasWrong) {
    clearInterval(pollTimer);
    who.textContent = 'Organizátor';
    app.innerHTML = `
      <div class="card" style="max-width:420px;margin:30px auto">
        <h2>${needInit ? 'Nastav si PIN organizátora' : 'Prihlásenie organizátora'}</h2>
        <p class="muted small">${needInit ? 'Zvoľ 4 až 8 číslic. Budeš ho potrebovať na tomto aj inom zariadení.' : wasWrong ? 'Uložený PIN nesedí, zadaj ho znova.' : 'Zadaj svoj PIN.'}</p>
        <div class="row"><input id="pin" type="password" inputmode="numeric" maxlength="8" class="grow" placeholder="PIN" autocomplete="off">
        <button id="pinBtn">${needInit ? 'Uložiť' : 'Prihlásiť'}</button></div>
      </div>`;
    const go = async () => {
      const pin = document.getElementById('pin').value.trim();
      try {
        if (needInit) await api('POST', '/admin/init', { pin });
        localStorage.setItem(PIN_KEY, pin);
        startAdmin();
      } catch (e) { toast(e.message, true); }
    };
    document.getElementById('pinBtn').addEventListener('click', go);
    document.getElementById('pin').addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
    document.getElementById('pin').focus();
  }

  // ---------- oslava víťaza ----------
  let partyDirty = false;
  function renderParty(meta) {
    const el = document.getElementById('a-party');
    if (!el || partyDirty) return;
    const st = meta.settings;
    const chk = (k, label) => `<label class="chk"><input type="checkbox" data-set="${k}" ${st[k] ? 'checked' : ''}> ${label}</label>`;
    el.innerHTML = `
      <h2>🎲 Nastavenia hry</h2>
      <p class="muted small">Zmeny platia hneď, bez nového nasadenia. Nezabudni kliknúť na „Uložiť nastavenia“.</p>
      <div class="chk-grid" style="margin-bottom:14px">
        ${chk('guessing', '🕵️ Hádanie autorov šalátov')}
        ${chk('stats', '📈 Štatistiky po vyhodnotení')}
      </div>
      <h2>🎉 Vyhodnotenie a oslava</h2>
      <div class="mode-pick">
        <label class="chk"><input type="radio" name="revealMode" value="single" ${st.revealMode !== 'podium' ? 'checked' : ''}> <span><strong>Po jednom</strong><br><span class="muted small">Každé miesto zvlášť až po víťaza.</span></span></label>
        <label class="chk"><input type="radio" name="revealMode" value="podium" ${st.revealMode === 'podium' ? 'checked' : ''}> <span><strong>Stupeň víťazov</strong><br><span class="muted small">Po jednom po 4. miesto, potom top 3 naraz.</span></span></label>
      </div>
      <p class="muted small" style="margin:12px 0 8px">Oslava sa spustí na televízore pri odhalení víťaza. Telefóny ukážu len konfety.</p>
      <div class="chk-grid">
        ${chk('confetti', '🎊 Konfety')}
        ${chk('fireworks', '🎆 Ohňostroj so zvukom')}
        ${chk('applause', '👏 Potlesk')}
        ${chk('music', '🎵 Hudba')}
      </div>
      ${soundBox('music', meta.music, '🎵 Skladba', 'Zatiaľ nie je nahratá žiadna skladba. Nahraj si vlastný MP3 súbor (najviac 4,5 MB).', `
        <div class="row" style="margin-top:8px">
          <label class="small">Hrať od sekundy <input type="number" id="mStart" min="0" step="0.5" value="${st.musicStart}" style="width:90px"></label>
          <label class="small">Dĺžka (s) <input type="number" id="mLen" min="3" max="300" value="${st.musicLength}" style="width:80px"></label>
        </div>`)}
      ${soundBox('applause', meta.applauseFile, '👏 Potlesk', 'Bez nahratého súboru hrá zabudovaný potlesk. Môžeš nahrať vlastný (najviac 4,5 MB), prehrá sa celý.', '')}
      <div class="row" style="margin-top:12px">
        <button id="partySave" class="grow">Uložiť nastavenia</button>
        <button id="partyTest" class="secondary">▶️ Vyskúšať</button>
        <button id="partyStop" class="secondary">⏹</button>
      </div>`;
    el.oninput = () => (partyDirty = true);
    const read = () => {
      const settings = { musicStart: Number(el.querySelector('#mStart').value), musicLength: Number(el.querySelector('#mLen').value) };
      el.querySelectorAll('[data-set]').forEach((c) => (settings[c.dataset.set] = c.checked));
      const mode = el.querySelector('input[name="revealMode"]:checked');
      if (mode) settings.revealMode = mode.value;
      return settings;
    };
    el.querySelector('#partySave').onclick = async () => {
      try { await adminApi('POST', '/settings', { settings: read() }); partyDirty = false; toast('Nastavenia uložené.'); } catch (e) { toast(e.message, true); }
      adminLoad();
    };
    el.querySelector('#partyTest').onclick = () => {
      const st2 = read();
      Celebration.run({ ...st2, music: st2.music && !!meta.music, musicUrl: meta.music ? '/api/music?v=' + meta.music.v : null, applauseUrl: meta.applauseFile ? '/api/applause?v=' + meta.applauseFile.v : null });
    };
    el.querySelector('#partyStop').onclick = () => { Celebration.stop(); Celebration.stopMusic(); };
    el.querySelectorAll('[data-sound-up]').forEach((btn) => (btn.onclick = async () => {
      const kind = btn.dataset.soundUp;
      const f = el.querySelector(`[data-sound-file="${kind}"]`).files[0];
      if (!f) return toast('Najprv vyber súbor.', true);
      if (f.size > 4.5 * 1048576) return toast('Súbor je príliš veľký (najviac 4,5 MB).', true);
      toast('Nahrávam…');
      try {
        await adminApi('POST', '/settings', { settings: read() }); // aby sa neprepísali práve zadané hodnoty
        const res = await fetch('/api/admin/' + kind, {
          method: 'POST', body: f,
          headers: { 'content-type': f.type || 'audio/mpeg', 'x-file-name': encodeURIComponent(f.name), 'x-admin-pin': localStorage.getItem(PIN_KEY) || '' },
        });
        const d = await res.json();
        if (!res.ok) throw new Error(d.error || 'Nahrávanie zlyhalo.');
        toast(kind === 'music' ? 'Skladba nahratá.' : 'Potlesk nahratý.');
      } catch (e) { toast(e.message, true); }
      partyDirty = false;
      adminLoad();
    }));
    el.querySelectorAll('[data-sound-del]').forEach((btn) => (btn.onclick = async () => {
      try { await adminApi('DELETE', '/' + btn.dataset.soundDel); toast('Súbor odstránený.'); } catch (e) { toast(e.message, true); }
      partyDirty = false;
      adminLoad();
    }));
  }
  const fileSize = (n) => (n >= 1048576 ? (n / 1048576).toFixed(1).replace('.', ',') + ' MB' : Math.round(n / 1024) + ' kB');
  function soundBox(kind, info, title, emptyText, extra) {
    return `<div class="music-box">
        <div class="small" style="margin-bottom:6px"><strong>${title}</strong></div>
        ${info ? `<div class="row"><span class="grow">📁 <strong>${esc(info.name)}</strong> <span class="muted small">(${fileSize(info.size)})</span></span><button class="secondary small" data-sound-del="${kind}">Odstrániť</button></div>`
          : `<p class="muted small" style="margin:0 0 8px">${emptyText}</p>`}
        <div class="row" style="margin-top:8px"><input type="file" data-sound-file="${kind}" accept="audio/*" class="grow"><button class="secondary" data-sound-up="${kind}">Nahrať</button></div>
        ${extra}
      </div>`;
  }

  // ---------- história v admine ----------
  let histData = null;
  let histDirty = false;
  async function loadHistoryAdmin() {
    try { histData = (await api('GET', '/history')).history; } catch { histData = histData || []; }
    histDirty = false;
    if (aState) adminRender();
  }
  const histToText = (entries) => entries.map((e) => (e.points == null ? e.name : `${e.name}; ${e.points}`)).join('\n');
  const histYearEditor = (h) => `<div class="hist-ed" data-hist>
      <div class="row"><label class="small muted">Rok</label><input type="number" class="h-year" value="${esc(h.year)}" min="1990" max="2100" style="width:110px">
      <span class="grow"></span><button class="secondary small h-del">✕ Odstrániť ročník</button></div>
      <textarea class="h-entries" rows="${Math.max(4, h.entries.length + 1)}" placeholder="Jana; 45&#10;Peter; 40&#10;Mario">${esc(histToText(h.entries))}</textarea></div>`;

  function renderHistoryEditor(meta) {
    const el = document.getElementById('a-history');
    if (!el || histData === null || histDirty) return;
    const year = new Date().getFullYear();
    el.innerHTML = `
      <h2>🏆 História výsledkov</h2>
      <p class="muted small">Každý riadok je jedno miesto, v poradí od víťaza. Body sú nepovinné: <code>Meno; body</code> alebo len <code>Meno</code>. Hráči históriu uvidia cez odkaz na úvodnej stránke.</p>
      ${meta.status === 'closed' ? `<div class="row" style="margin-bottom:12px"><button id="hSaveCurrent" class="grow">💾 Uložiť tohtoročné výsledky ako ročník ${year}</button></div>` : ''}
      <div id="hList">${histData.map(histYearEditor).join('')}</div>
      <div class="row" style="margin-top:10px">
        <button class="secondary" id="hAdd">+ Pridať ročník</button>
        <button id="hSave" class="grow">Uložiť históriu</button>
      </div>`;
    el.oninput = () => (histDirty = true);
    el.onclick = (e) => { if (e.target.classList.contains('h-del')) { e.target.closest('[data-hist]').remove(); histDirty = true; } };
    document.getElementById('hAdd').onclick = () => {
      const years = [...el.querySelectorAll('.h-year')].map((i) => Number(i.value) || 0);
      const y = years.length ? Math.min(...years) - 1 : year - 1;
      document.getElementById('hList').insertAdjacentHTML('beforeend', histYearEditor({ year: y, entries: [] }));
      histDirty = true;
    };
    document.getElementById('hSave').onclick = async () => {
      const history = [...el.querySelectorAll('[data-hist]')].map((d) => ({
        year: Number(d.querySelector('.h-year').value),
        entries: d.querySelector('.h-entries').value.split('\n').map((line) => {
          const [name, pts] = line.split(';').map((x) => (x || '').trim());
          return { name, points: pts === undefined || pts === '' ? null : Number(pts.replace(',', '.')) };
        }).filter((x) => x.name),
      }));
      try {
        histData = (await adminApi('POST', '/history', { history })).history;
        histDirty = false;
        toast('História uložená.');
        renderHistoryEditor(aState.meta);
      } catch (e) { toast(e.message, true); }
    };
    const cur = document.getElementById('hSaveCurrent');
    if (cur) cur.onclick = async () => {
      try {
        histData = (await adminApi('POST', '/history-save-current', { year })).history;
        histDirty = false;
        toast(`Výsledky uložené ako ročník ${year}.`);
        renderHistoryEditor(aState.meta);
      } catch (e) { toast(e.message, true); }
    };
  }

  // ---------- galéria v admine ----------
  let galData = null;
  let galArmed = null;
  let galBusy = false;
  async function loadGalleryAdmin() {
    try { galData = (await api('GET', '/gallery')).photos; } catch { galData = galData || []; }
    renderGallery();
  }
  // Zmenší fotku v prehliadači na JPEG (aby sa šetrilo miesto aj dáta).
  function shrink(file, maxSide, quality) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const k = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
        const c = document.createElement('canvas');
        c.width = Math.round(img.naturalWidth * k);
        c.height = Math.round(img.naturalHeight * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        c.toBlob((b) => (b ? resolve({ blob: b, w: c.width, h: c.height }) : reject(new Error('Fotku sa nepodarilo spracovať.'))), 'image/jpeg', quality);
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error(`Súbor ${file.name} sa nedá otvoriť ako obrázok.`)); };
      img.src = url;
    });
  }
  async function uploadPhoto(file, year) {
    const pin = localStorage.getItem(PIN_KEY) || '';
    const full = await shrink(file, 1600, 0.82);
    const thumb = await shrink(file, 480, 0.72);
    let res = await fetch('/api/admin/photo', { method: 'POST', body: full.blob, headers: { 'content-type': 'image/jpeg', 'x-year': String(year), 'x-w': String(full.w), 'x-h': String(full.h), 'x-admin-pin': pin } });
    const d = await res.json();
    if (!res.ok) throw new Error(d.error || 'Nahrávanie zlyhalo.');
    res = await fetch(`/api/admin/photo/${d.id}/thumb`, { method: 'POST', body: thumb.blob, headers: { 'content-type': 'image/jpeg', 'x-admin-pin': pin } });
    if (!res.ok) throw new Error('Náhľad sa nepodarilo nahrať.');
  }
  function renderGallery() {
    const el = document.getElementById('a-gallery');
    if (!el || galData === null) return;
    const prevYear = el.querySelector('#gYear')?.value;
    const year = prevYear || new Date().getFullYear();
    const years = [...new Set(galData.map((p) => p.year))].sort((a, b) => b - a);
    el.innerHTML = `
      <h2>📷 Galéria</h2>
      <p class="muted small">Fotky sa ukážu v histórii pri danom ročníku, dajú sa pridať aj k minulým rokom. Pred nahratím sa automaticky zmenšia. Stačí pár fotiek na ročník.</p>
      <div class="row">
        <label class="small muted">Rok</label><input type="number" id="gYear" value="${esc(year)}" min="1990" max="2100" style="width:100px">
        <input type="file" id="gFiles" accept="image/*" multiple class="grow">
        <button id="gUp" ${galBusy ? 'disabled' : ''}>${galBusy ? 'Nahrávam…' : 'Nahrať'}</button>
      </div>
      ${years.length ? years.map((y) => `<div class="gal-year"><strong>${y}</strong> <span class="muted small">(${galData.filter((p) => p.year === y).length})</span>
        <div class="gal-grid admin">${galData.filter((p) => p.year === y).map((p) => `<div class="gal-th"><img src="${photoSrc(p, true)}" alt="" loading="lazy">
          <button class="gal-del ${galArmed === p.id ? 'armed' : ''}" data-gdel="${p.id}" title="Odstrániť fotku">${galArmed === p.id ? 'Naozaj?' : '✕'}</button></div>`).join('')}</div></div>`).join('')
        : '<p class="muted small" style="margin-top:10px">Zatiaľ žiadne fotky.</p>'}`;
    el.querySelector('#gUp').onclick = async () => {
      const files = [...el.querySelector('#gFiles').files];
      const y = Number(el.querySelector('#gYear').value);
      if (!files.length) return toast('Najprv vyber fotky.', true);
      if (!Number.isInteger(y) || y < 1990 || y > 2100) return toast('Zadaj platný rok.', true);
      galBusy = true; renderGallery();
      let ok = 0;
      for (const [i, f] of files.entries()) {
        toast(`Nahrávam fotku ${i + 1} z ${files.length}…`);
        try { await uploadPhoto(f, y); ok++; } catch (e) { toast(e.message, true); await new Promise((r) => setTimeout(r, 1500)); }
      }
      galBusy = false;
      if (ok) toast(ok === 1 ? 'Fotka nahratá.' : `Nahratých fotiek: ${ok}.`);
      loadGalleryAdmin();
    };
    el.querySelectorAll('[data-gdel]').forEach((b) => (b.onclick = async () => {
      const id = b.dataset.gdel;
      if (galArmed !== id) {
        galArmed = id; renderGallery();
        setTimeout(() => { if (galArmed === id) { galArmed = null; renderGallery(); } }, 4000);
        return;
      }
      galArmed = null;
      try { await adminApi('DELETE', '/photo/' + id); toast('Fotka odstránená.'); } catch (e) { toast(e.message, true); }
      loadGalleryAdmin();
    }));
  }

  function startAdmin() {
    editorDirty = false;
    galData = null;
    loadHistoryAdmin();
    loadGalleryAdmin();
    app.innerHTML = '<p class="muted center">Načítavam…</p>';
    adminLoad();
    poll(adminLoad, 3000);
  }

  const STATUS_TEXT = { setup: '📝 Príprava', open: '🗳️ Hodnotí sa', closed: '🔒 Uzavreté' };

  function adminRender() {
    const { meta, progress, results, matrix } = aState;
    who.textContent = 'Organizátor';
    app.className = 'wide';

    // Kostra sa vytvorí raz, ďalej sa prekresľujú len jednotlivé časti.
    if (!document.getElementById('a-status')) {
      app.innerHTML = `
        <div class="grid2">
          <div>
            <div class="card" id="a-status"></div>
            <div class="card" id="a-progress"></div>
            <div class="card" id="a-results"></div>
          </div>
          <div>
            <div class="card" id="a-qr"><h2>QR kód pre hráčov</h2><div class="qr">${qrImg(8)}
              <div class="center"><strong>${esc(location.origin + '/')}</strong><br><span class="muted small">Hráči naskenujú kód a vyberú svoje meno. QR kód ukazuje aj televízor.</span></div></div></div>
            <div class="card" id="a-editor"></div>
            <div class="card" id="a-party"></div>
            <div class="card" id="a-history"></div>
            <div class="card" id="a-gallery"></div>
            <div class="card" id="a-reset"></div>
          </div>
        </div>`;
    }

    const claimed = progress.filter((p) => p.claimed);
    const tasters = progress.filter((p) => !p.noTaste);
    const sentCount = progress.filter((p) => p.submitted).length;
    document.getElementById('a-status').innerHTML = `
      <h2>Stav súťaže</h2>
      <p class="status-big">${STATUS_TEXT[meta.status]}</p>
      <div class="row">
        ${meta.status === 'setup' ? '<button data-status="open" class="grow">▶️ Spustiť hodnotenie</button>' : ''}
        ${meta.status === 'open' ? `<button data-status="closed" class="danger grow">🔒 Uzavrieť súťaž</button><button data-status="setup" class="secondary">Pozastaviť</button>` : ''}
        ${meta.status === 'closed' ? '<button data-status="open" class="secondary">Znovu otvoriť hodnotenie</button>' : ''}
      </div>
      ${meta.status !== 'setup' ? `<div class="row" style="margin-top:10px"><button class="${resetArmed === 'restart' ? 'danger' : 'secondary'}" data-reset="restart">${resetArmed === 'restart' ? 'Naozaj reštartovať? Klikni znova' : '🔄 Reštartovať súťaž'}</button>
        <span class="muted small grow">Zmaže všetky známky aj prihlásenia, hráči ostanú a všetci hodnotia odznova.</span></div>` : ''}
      ${meta.status === 'open' ? `<p class="small">Odoslané: <strong>${sentCount}</strong> z ${tasters.length}${claimed.length && claimed.every((p) => p.submitted) ? ' · ✅ všetci prihlásení odoslali' : ''}</p>` : ''}
      ${meta.status === 'closed' ? '<p class="small muted">Výsledky sa odhaľujú na televízore (tlačidlo „📺 Televízor“ vpravo hore alebo adresa /#tv).</p>' : ''}`;

    const rows = progress.map((p) => `<tr>
        <td>${p.kind === 'spectator' ? '👀 ' : ''}${esc(p.name)}${p.organizer ? ' <span title="Organizátor – netipuje autorov">🎩</span>' : ''}${p.saladNum ? ` <span class="muted small">(č. ${p.saladNum})</span>` : ''}</td>
        <td>${p.noTaste ? '<span class="pill off">🚫 nekoštuje</span>' : p.submitted && p.missing && p.missing.length ? `<span class="pill wait" title="Šalát pribudol po odoslaní. Zmaž známky, aby mohol hodnotiť znova.">chýba č. ${p.missing.join(', ')}</span>` : p.submitted ? '<span class="pill ok">odoslané</span>' : p.claimed ? '<span class="pill wait">hodnotí</span>' : '<span class="pill off">neprihlásený</span>'}${meta.settings.guessing && p.guessed ? ' <span class="pill ok" title="Odoslal tipy autorov">🕵️ tipy</span>' : ''}</td>
        <td style="text-align:right"><div class="row" style="justify-content:flex-end;gap:6px">
          ${p.claimed ? armBtn('kick', p.id, '🚪 Vyhodiť', 'Odhlási telefón a uvoľní meno. Odoslané známky ostanú.') : ''}
          ${p.submitted ? armBtn('clear', p.id, '🗑️ Zmazať známky', 'Vymaže odoslané hodnotenie, človek môže hodnotiť znova.') : ''}
          ${armBtn('remove', p.id, '❌ Odstrániť z hry', p.kind === 'player' ? 'Odstráni hráča aj jeho šalát a zmaže jeho známky.' : 'Odstráni diváka a zmaže jeho známky.')}</div>
</td>
      </tr>`).join('');
    document.getElementById('a-progress').innerHTML = `
      <h2>Kto už odoslal</h2>
      ${progress.length ? `<table><tr><th>Meno</th><th>Stav</th><th></th></tr>${rows}</table>` : '<p class="muted">Zatiaľ nikto.</p>'}
      <p class="muted small">Známky sú tajné až do uzavretia súťaže.</p>`;

    const resEl = document.getElementById('a-results');
    const wasOpen = resEl.querySelector('details')?.open;
    resEl.innerHTML = !results
      ? '<h2>Výsledky</h2><p class="muted">Výsledky budú k dispozícii po uzavretí súťaže.</p>'
      : `<h2>Výsledky</h2><details ${wasOpen ? 'open' : ''}><summary>Zobraziť celé poradie (pozor, prezradí víťaza)</summary>
          <div style="margin-top:10px">${resultsHtml(results, results.length, { showLeft: false })}</div>
          <h2 style="margin-top:16px">📊 Celkový prehľad bodovania</h2>${matrixHtml(matrix)}</details>`;

    if (!editorDirty) renderEditor(meta);
    renderHistoryEditor(meta);
    renderParty(meta);
    if (!document.querySelector('#a-gallery h2')) renderGallery();

    document.getElementById('a-reset').innerHTML = `
      <h2>Nová súťaž</h2>
      <p class="muted small">Zmaže všetko vrátane hráčov a vráti súťaž do prípravy (napr. na budúci rok).</p>
      <div class="row">
        <button class="${resetArmed === 'all' ? 'danger' : 'secondary'}" data-reset="all">${resetArmed === 'all' ? 'Naozaj? Klikni znova' : 'Vymazať všetko'}</button>
      </div>`;

    bindAdmin();
  }

  function renderEditor(meta) {
    const rows = (meta.players.length ? meta.players : [{ id: '', name: '', saladNum: 1 }]).map(editorRow).join('');
    document.getElementById('a-editor').innerHTML = `
      <h2>Hráči a šaláty</h2>
      <p class="muted small">Každý, kto priniesol šalát, a číslo jeho šalátu.</p>
      <table id="edTable"><tr><th>Meno</th><th>Číslo šalátu</th><th title="Organizátor pripravuje šaláty, preto netipuje autorov">Organizátor</th><th title="Priniesol šalát, ale nekoštuje: nehodnotí ani netipuje, jeho šalát sa hodnotí">Nekoštuje</th><th></th></tr>${rows}</table>
      <button class="secondary" id="edAdd" style="margin-top:10px">+ Pridať hráča</button>
      <h2 style="margin-top:18px">👀 Diváci</h2>
      <p class="muted small">Hodnotia všetky šaláty, ale žiadny nepriniesli. Ich hlas má rovnakú váhu.</p>
      <table id="spTable"><tr><th>Meno</th><th title="Organizátor pripravuje šaláty, preto netipuje autorov">Organizátor</th><th></th></tr>${(meta.spectators || []).map(spectRow).join('')}</table>
      <p class="muted small">🎩 <strong>Organizátor</strong> (nepovinné) pripravuje a čísluje šaláty, takže vie, čí je ktorý. Hodnotí normálne, ale autorov netipuje a v tabuľke tipovania nie je.<br>🚫 <strong>Nekoštuje</strong> (nepovinné): priniesol šalát, ale sám nehodnotí ani netipuje. Nie je v zozname na prihlásenie, jeho šalát sa hodnotí a tipuje normálne.</p>
      <button class="secondary" id="spAdd" style="margin-top:10px">+ Pridať diváka</button>
      <button id="edSave" class="big" style="margin-top:16px">Uložiť hráčov a divákov</button>
      ${meta.status !== 'setup' ? '<p class="small muted">Pozor: súťaž už beží. Odstránením hráča sa zmažú aj jeho známky.</p>' : ''}`;
  }
  const spectRow = (p) => `<tr data-sid="${esc(p.id)}">
      <td><input type="text" class="sp-name" value="${esc(p.name)}" placeholder="Meno diváka" maxlength="40"></td>
      <td class="c" style="width:1%"><input type="checkbox" class="ed-org" ${p.organizer ? 'checked' : ''} title="Organizátor – netipuje autorov"></td>
      <td style="width:1%"><button class="secondary ed-del" title="Odstrániť">✕</button></td></tr>`;
  const editorRow = (p) => `<tr data-id="${esc(p.id)}">
      <td><input type="text" class="ed-name" value="${esc(p.name)}" placeholder="Meno" maxlength="40"></td>
      <td class="n"><input type="number" class="ed-num" value="${esc(p.saladNum)}" min="1" max="99" inputmode="numeric"></td>
      <td class="c" style="width:1%"><input type="checkbox" class="ed-org" ${p.organizer ? 'checked' : ''} title="Organizátor – netipuje autorov"></td>
      <td class="c" style="width:1%"><input type="checkbox" class="ed-notaste" ${p.noTaste ? 'checked' : ''} title="Nekoštuje – nehodnotí ani netipuje"></td>
      <td><button class="secondary ed-del" title="Odstrániť">✕</button></td></tr>`;

  function bindAdmin() {
    const act = async (fn, okMsg) => {
      try { await fn(); if (okMsg) toast(okMsg); } catch (e) { toast(e.message, true); }
      adminLoad();
    };
    app.querySelectorAll('[data-status]').forEach((b) => (b.onclick = () => act(() => adminApi('POST', '/status', { status: b.dataset.status }))));
    app.querySelectorAll('[data-row]').forEach((b) => (b.onclick = () => {
      const key = b.dataset.row + ':' + b.dataset.id;
      if (rowArmed !== key) {
        rowArmed = key; adminRender();
        setTimeout(() => { if (rowArmed === key) { rowArmed = null; if (aState) adminRender(); } }, 4000);
        return;
      }
      rowArmed = null;
      if (b.dataset.row === 'kick') act(() => adminApi('POST', '/unlock', { voterId: b.dataset.id }), 'Telefón je odhlásený a meno uvoľnené.');
      else if (b.dataset.row === 'clear') act(() => adminApi('POST', '/clear-votes', { voterId: b.dataset.id }), 'Hodnotenie je vymazané.');
      else { editorDirty = false; act(() => adminApi('POST', '/remove', { voterId: b.dataset.id }), 'Odstránený z hry.'); }
    }));
    app.querySelectorAll('[data-reset]').forEach((b) => (b.onclick = () => {
      const kind = b.dataset.reset;
      if (resetArmed !== kind) { resetArmed = kind; adminRender(); setTimeout(() => { resetArmed = false; if (aState) adminRender(); }, 4000); return; }
      resetArmed = false;
      editorDirty = false;
      if (kind === 'restart') act(() => adminApi('POST', '/restart'), 'Súťaž je reštartovaná, všetci hodnotia odznova.');
      else act(() => adminApi('POST', '/reset', { keepPlayers: false }), 'Hotovo, všetko je vymazané.');
    }));

    const ed = document.getElementById('a-editor');
    ed.oninput = () => (editorDirty = true);
    ed.onclick = (e) => {
      if (e.target.classList.contains('ed-del')) { e.target.closest('tr').remove(); editorDirty = true; }
    };
    document.getElementById('edAdd').onclick = () => {
      const nums = [...ed.querySelectorAll('.ed-num')].map((i) => Number(i.value) || 0);
      document.getElementById('edTable').insertAdjacentHTML('beforeend', editorRow({ id: '', name: '', saladNum: Math.max(0, ...nums) + 1 }));
      editorDirty = true;
      const names = ed.querySelectorAll('.ed-name');
      names[names.length - 1].focus();
    };
    document.getElementById('spAdd').onclick = () => {
      document.getElementById('spTable').insertAdjacentHTML('beforeend', spectRow({ id: '', name: '' }));
      editorDirty = true;
      const names = ed.querySelectorAll('.sp-name');
      names[names.length - 1].focus();
    };
    document.getElementById('edSave').onclick = async () => {
      const players = [...ed.querySelectorAll('tr[data-id]')]
        .map((tr) => ({ id: tr.dataset.id || undefined, name: tr.querySelector('.ed-name').value, saladNum: Number(tr.querySelector('.ed-num').value), organizer: tr.querySelector('.ed-org').checked, noTaste: tr.querySelector('.ed-notaste').checked }))
        .filter((p) => p.name.trim());
      const spectators = [...ed.querySelectorAll('tr[data-sid]')]
        .map((tr) => ({ id: tr.dataset.sid || undefined, name: tr.querySelector('.sp-name').value, organizer: tr.querySelector('.ed-org').checked }))
        .filter((p) => p.name.trim());
      try {
        await adminApi('POST', '/players', { players, spectators });
        editorDirty = false;
        toast('Hráči a diváci uložení.');
      } catch (e) { toast(e.message, true); }
      adminLoad();
    };
  }

  // ---------- štart ----------
  // Tlačidlo „Televízor“ v lište: len keď zariadenie nie je prihlásené ako hráč ani ako televízor.
  function updateTvBtn() {
    const b = document.getElementById('tvHeaderBtn');
    if (b) b.hidden = isAdmin() || !!localStorage.getItem(TV_KEY) || !!localStorage.getItem(TOKEN_KEY);
  }

  function start() {
    if (location.hash === '#tv') {
      localStorage.setItem(TV_KEY, '1');
      history.replaceState(null, '', location.pathname + location.search);
    }
    updateTvBtn();
    clearInterval(pollTimer);
    document.body.classList.remove('tv-mode');
    app.className = '';
    app.innerHTML = '<p class="muted center">Načítavam…</p>';
    who.innerHTML = '';
    if (isHistory()) {
      historyPage();
    } else if (isAdmin()) {
      if (localStorage.getItem(PIN_KEY)) startAdmin();
      else adminLoad(); // zistí, či treba PIN nastaviť alebo zadať
    } else if (localStorage.getItem(TV_KEY)) {
      tLastJson = '';
      tvLoad();
      poll(tvLoad, 3000);
    } else {
      pLastJson = '';
      draft = null;
      playerLoad();
      poll(playerLoad, 4000);
    }
  }
  window.addEventListener('hashchange', start);
  start();
})();
