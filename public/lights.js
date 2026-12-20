/* Ihličnatá girlanda s reťazou farebných svetielok pod hlavičkou (prekreslí sa pri zmene šírky). */
(function () {
  'use strict';
  const el = document.getElementById('lights');
  if (!el) return;
  const COLORS = ['#ff4d4d', '#ffd54a', '#45d16b', '#4fa8ff', '#ff7ad9', '#ff9f43'];
  const GREENS = ['#173f28', '#1f5a3c', '#24663f', '#2f7d55', '#3a8a5a', '#1a4d33'];
  const H = 46; // výška vrstvy
  const EDGE = 9; // os girlandy = spodný okraj hlavičky
  const SPAN = 110; // vzdialenosť medzi úchytmi svetielok
  const SAG = 11; // prehnutie drôtu

  // Deterministická "náhoda", aby girlanda pri prekreslení nemenila tvar.
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

  function garland(w) {
    seed = 7;
    let back = '';
    let front = '';
    let base = '';
    for (let x = -6; x < w + 6; x += 2.6) {
      const y = EDGE + Math.sin(x / 37) * 1.4;
      base += (base ? ' L' : 'M') + `${x.toFixed(1)} ${y.toFixed(1)}`;
      for (let k = 0; k < 6; k++) {
        const a = rnd() * Math.PI * 2;
        const len = 6 + rnd() * 6.5;
        const x2 = (x + Math.cos(a) * len).toFixed(1);
        const y2 = (y + Math.sin(a) * len * 0.8).toFixed(1);
        const color = GREENS[Math.floor(rnd() * GREENS.length)];
        const line = `<line x1="${x.toFixed(1)}" y1="${y.toFixed(1)}" x2="${x2}" y2="${y2}" stroke="${color}"/>`;
        if (k < 3) back += line; else front += line;
      }
    }
    // pár šišiek a červených bobúľ
    let extra = '';
    for (let x = 55; x < w; x += 220) {
      const y = EDGE + 3;
      extra += `<g transform="translate(${x} ${y}) rotate(${(rnd() * 40 - 20).toFixed(0)})">
        <ellipse rx="4" ry="6.5" fill="#6b4226"/><path d="M-3 -2h6M-3.5 1h7M-3 4h6" stroke="#4a2c18" stroke-width="1"/></g>`;
      extra += `<circle cx="${x + 110}" cy="${EDGE + 2}" r="2.6" fill="#c62828"/><circle cx="${x + 115}" cy="${EDGE + 4}" r="2.3" fill="#d32f2f"/><circle cx="${x + 112}" cy="${EDGE - 1}" r="2.1" fill="#b71c1c"/>`;
    }
    return `<path d="${base}" stroke="#163d27" stroke-width="9" fill="none" stroke-linecap="round"/>
      <g class="needles" stroke-width="1.7" stroke-linecap="round">${back}</g>
      <g class="needles" stroke-width="1.5" stroke-linecap="round" opacity=".95">${front}</g>${extra}`;
  }

  function draw() {
    const w = Math.max(320, el.clientWidth || window.innerWidth);
    const n = Math.ceil(w / SPAN);
    const top = EDGE + 3;
    let wire = `M0 ${top}`;
    let bulbs = '';
    let c = 0;
    for (let i = 0; i < n; i++) {
      const x0 = i * SPAN;
      wire += ` Q${x0 + SPAN / 2} ${top + SAG * 2} ${x0 + SPAN} ${top}`;
      for (const t of [0.25, 0.5, 0.75]) {
        const x = x0 + SPAN * t;
        const y = top + 2 * (1 - t) * t * SAG * 2;
        const color = COLORS[c++ % COLORS.length];
        const d = (1.6 + ((i * 7 + c * 3) % 9) * 0.25).toFixed(2);
        const delay = (((i * 13 + c * 5) % 17) * 0.17).toFixed(2);
        bulbs += `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)})">
          <rect class="cap" x="-2.2" y="0" width="4.4" height="4" rx="1"/>
          <g class="bulb" style="--d:${d}s;--delay:-${delay}s">
            <ellipse cx="0" cy="10" rx="7" ry="9" fill="${color}" opacity=".28"/>
            <ellipse cx="0" cy="9.5" rx="3.6" ry="5.6" fill="${color}"/>
            <ellipse cx="-1.1" cy="7.6" rx="1" ry="1.8" fill="#fff" opacity=".7"/>
          </g></g>`;
      }
    }
    el.innerHTML = `<svg viewBox="0 0 ${w} ${H}" preserveAspectRatio="xMinYMin meet" xmlns="http://www.w3.org/2000/svg">
      ${garland(w)}<path class="wire" d="${wire}"/>${bulbs}</svg>`;
  }
  let timer;
  window.addEventListener('resize', () => { clearTimeout(timer); timer = setTimeout(draw, 150); });
  draw();
})();
