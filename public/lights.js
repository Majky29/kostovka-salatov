/* Zavesená reťaz farebných svetielok pod hlavičkou (prekreslí sa pri zmene šírky). */
(function () {
  'use strict';
  const el = document.getElementById('lights');
  if (!el) return;
  const COLORS = ['#ff4d4d', '#ffd54a', '#45d16b', '#4fa8ff', '#ff7ad9', '#ff9f43'];
  const SPAN = 110; // vzdialenosť medzi úchytmi
  const SAG = 12; // prehnutie drôtu

  function draw() {
    const w = Math.max(320, el.clientWidth || window.innerWidth);
    const n = Math.ceil(w / SPAN);
    let wire = 'M0 2';
    let bulbs = '';
    let c = 0;
    for (let i = 0; i < n; i++) {
      const x0 = i * SPAN;
      const x1 = x0 + SPAN;
      wire += ` Q${x0 + SPAN / 2} ${2 + SAG * 2} ${x1} 2`;
      for (const t of [0.25, 0.5, 0.75]) {
        // bod na kvadratickej krivke (prehnutie)
        const x = x0 + SPAN * t;
        const y = 2 + 2 * (1 - t) * t * SAG * 2;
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
    el.innerHTML = `<svg viewBox="0 0 ${w} 30" preserveAspectRatio="xMinYMin meet" xmlns="http://www.w3.org/2000/svg">
      <path class="wire" d="${wire}"/>${bulbs}</svg>`;
  }
  let t;
  window.addEventListener('resize', () => { clearTimeout(t); t = setTimeout(draw, 150); });
  draw();
})();
