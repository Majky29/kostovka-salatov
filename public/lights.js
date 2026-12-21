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

  // Girlanda sa nakreslí raz do obrázka (tisíce ihličiek ako SVG prvky by slabé zariadenia, napr. televízory, brzdili).
  function garlandImage(w) {
    seed = 7;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const c = document.createElement('canvas');
    c.width = Math.ceil(w * dpr);
    c.height = Math.ceil(H * dpr);
    const g = c.getContext('2d');
    g.scale(dpr, dpr);
    g.lineCap = 'round';
    g.shadowColor = 'rgba(0,0,0,.18)';
    g.shadowOffsetY = 2;
    g.shadowBlur = 2;
    // hrubá vetva
    g.strokeStyle = '#163d27';
    g.lineWidth = 9;
    g.beginPath();
    for (let x = -6; x < w + 6; x += 2.6) {
      const y = EDGE + Math.sin(x / 37) * 1.4;
      if (x === -6) g.moveTo(x, y); else g.lineTo(x, y);
    }
    g.stroke();
    g.shadowColor = 'transparent';
    // ihličie (zadná a predná vrstva)
    const back = [];
    const front = [];
    for (let x = -6; x < w + 6; x += 2.6) {
      const y = EDGE + Math.sin(x / 37) * 1.4;
      for (let k = 0; k < 6; k++) {
        const a = rnd() * Math.PI * 2;
        const len = 6 + rnd() * 6.5;
        const line = [x, y, x + Math.cos(a) * len, y + Math.sin(a) * len * 0.8, GREENS[Math.floor(rnd() * GREENS.length)]];
        (k < 3 ? back : front).push(line);
      }
    }
    for (const [list, width, alpha] of [[back, 1.7, 1], [front, 1.5, 0.95]]) {
      g.lineWidth = width;
      g.globalAlpha = alpha;
      for (const [x1, y1, x2, y2, color] of list) {
        g.strokeStyle = color;
        g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
      }
    }
    g.globalAlpha = 1;
    // šišky a červené bobule
    for (let x = 55; x < w; x += 220) {
      const y = EDGE + 3;
      g.save(); g.translate(x, y); g.rotate(((rnd() * 40 - 20) * Math.PI) / 180);
      g.fillStyle = '#6b4226'; g.beginPath(); g.ellipse(0, 0, 4, 6.5, 0, 0, Math.PI * 2); g.fill();
      g.strokeStyle = '#4a2c18'; g.lineWidth = 1;
      for (const yy of [-2, 1, 4]) { g.beginPath(); g.moveTo(-3, yy); g.lineTo(3, yy); g.stroke(); }
      g.restore();
      for (const [dx, dy, r, col] of [[110, 2, 2.6, '#c62828'], [115, 4, 2.3, '#d32f2f'], [112, -1, 2.1, '#b71c1c']]) {
        g.fillStyle = col; g.beginPath(); g.arc(x + dx, EDGE + dy, r, 0, Math.PI * 2); g.fill();
      }
    }
    return c.toDataURL('image/png');
  }

  function draw() {
    const w = Math.max(320, el.clientWidth || window.innerWidth);
    const n = Math.ceil(w / SPAN);
    const top = EDGE + 3;
    let wire = `M0 ${top}`;
    let caps = '';
    const groups = ['', '', '', '']; // svetielka blikajú v štyroch skupinách (každá je jedna vrstva = lacné blikanie)
    let c = 0;
    for (let i = 0; i < n; i++) {
      const x0 = i * SPAN;
      wire += ` Q${x0 + SPAN / 2} ${top + SAG * 2} ${x0 + SPAN} ${top}`;
      for (const t of [0.25, 0.5, 0.75]) {
        const x = x0 + SPAN * t;
        const y = top + 2 * (1 - t) * t * SAG * 2;
        const color = COLORS[c % COLORS.length];
        const grp = (i * 3 + c * 7) % 4;
        c++;
        caps += `<rect class="cap" x="${(x - 2.2).toFixed(1)}" y="${y.toFixed(1)}" width="4.4" height="4" rx="1"/>`;
        groups[grp] += `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)})">
            <ellipse cx="0" cy="10" rx="7" ry="9" fill="${color}" opacity=".28"/>
            <ellipse cx="0" cy="9.5" rx="3.6" ry="5.6" fill="${color}"/>
            <ellipse cx="-1.1" cy="7.6" rx="1" ry="1.8" fill="#fff" opacity=".7"/></g>`;
      }
    }
    const svg = (cls, body) => `<svg class="${cls}" viewBox="0 0 ${w} ${H}" preserveAspectRatio="xMinYMin meet" xmlns="http://www.w3.org/2000/svg">${body}</svg>`;
    el.innerHTML = `<img class="garland" src="${garlandImage(w)}" alt="">`
      + svg('wire-layer', `<path class="wire" d="${wire}"/>${caps}`)
      + groups.map((b, k) => svg('bulbs g' + k, b)).join('');
  }
  let timer;
  let lastW = 0;
  window.addEventListener('resize', () => {
    clearTimeout(timer);
    timer = setTimeout(() => { if ((el.clientWidth || window.innerWidth) !== lastW) { lastW = el.clientWidth || window.innerWidth; draw(); } }, 150);
  });
  lastW = el.clientWidth || window.innerWidth;
  draw();
})();
