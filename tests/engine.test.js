// Scènes synthétiques : feuille posée de travers, ombre, texte. Vérifie coins, filtres et vitesse.
const E = require('../feuillet/engine.js');
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
function scene({ w, h, quad, paper, table, shadow, text, grain }) {
  const d = new Uint8ClampedArray(w * h * 4), q = quad.map(([x, y]) => [x * w, y * h]);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let inside = true; const s = [];
    for (let i = 0; i < 4; i++) { const a = q[i], b = q[(i + 1) % 4], L = Math.hypot(b[0] - a[0], b[1] - a[1]); const c = ((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])) / L; s.push(c); if (c < 0) inside = false; }
    let c = inside ? paper : table;
    if (inside && text) { const u = s[3] / (s[3] + s[1]), v = s[0] / (s[0] + s[2]); if (u > .12 && u < .85 && v > .1 && v < .9 && (v * 40) % 1 < .4 && (u * 60) % 1 < .6) c = [40, 40, 60]; }
    const k = (shadow ? (x + y * .6 > w * .75 ? .55 : 1) : 1) * (inside ? 1 : 1 + (grain === 1e9 ? .012 : .12) * Math.sin(y / (grain === 1e9 ? 70 : grain || 9) + Math.sin(x / 90))), n = (rnd() - .5) * 14, i = (y * w + x) * 4;
    for (let j = 0; j < 3; j++) d[i + j] = c[j] * k + n; d[i + 3] = 255;
  }
  return d;
}
const Q1 = [[.18, .12], [.84, .17], [.88, .86], [.11, .82]], Q2 = [[.3, .2], [.9, .28], [.78, .9], [.12, .74]];
const cases = {
  'bureau foncé': { quad: Q1, paper: [235, 232, 225], table: [90, 60, 40] },
  'ombre + texte': { quad: Q1, paper: [235, 232, 225], table: [110, 80, 60], shadow: true, text: true },
  'bois veiné': { quad: [[.187, .115], [.813, .135], [.887, .885], [.1, .85]], paper: [243, 239, 230], table: [126, 88, 58], shadow: true, text: true, grain: 11 },
  'table claire': { quad: Q2, paper: [240, 240, 238], table: [198, 192, 182], text: true },
  'blanc sur blanc': { quad: Q1, paper: [238, 237, 234], table: [226, 225, 222], text: true, grain: 1e9 },
  'blanc sur blanc, travers': { quad: Q2, paper: [228, 228, 226], table: [240, 240, 238], text: true, grain: 1e9 },
  'blanc sur blanc, ombre': { quad: Q1, paper: [240, 240, 238], table: [230, 229, 226], text: true, shadow: true, grain: 1e9 },
  'bureau coloré isoluminant': { quad: Q1, paper: [215, 215, 215], table: [242, 200, 210], text: true, grain: 1e9 },
  'feuille tournée': { quad: Q2, paper: [230, 230, 230], table: [60, 70, 90], text: true, shadow: true },
  'feuille très inclinée': { quad: [[.45, .10], [.88, .35], [.55, .90], [.12, .65]], paper: [235, 235, 232], table: [80, 75, 70], text: true },
};
let fail = 0; const check = (n, ok, x) => { console.log((ok ? 'OK   ' : 'ÉCHEC') + ' ' + n + (x ? '  ' + x : '')); if (!ok) fail++; };
for (const [n, c] of Object.entries(cases)) {
  const w = 1200, h = 1600, d = scene({ w, h, ...c }), t = Date.now(), r = E.detect(d, w, h), ms = Date.now() - t;
  const err = Math.max(...r.quad.map((p, i) => Math.hypot((p.x - c.quad[i][0]) * w, (p.y - c.quad[i][1]) * h)));
  check('détection, ' + n, r.found && err < 12, `erreur max ${err.toFixed(1)} px sur 1600, score ${r.score.toFixed(2)}, ${ms} ms`);
  if (c.shadow) {
    const im = E.warp(d, w, h, r.quad, 1600);
    const stat = (o) => { let white = 0, dark = 0, n = im.w * im.h; for (let i = 0; i < o.data.length; i += 4) { if (o.data[i] > 235) white++; if (o.data[i] < 90) dark++; } return [white / n, dark / n]; };
    for (const f of ['magique', 'gris', 'nb']) { const t = Date.now(), [a, b] = stat(E.filter(im, f)); check(`filtre ${f}, ${n}`, a > .7 && b > .08 && b < .25, `blanc ${(a * 100).toFixed(0)} %, encre ${(b * 100).toFixed(0)} %, ${Date.now() - t} ms`); }
  }
}
let good = 0, tot = 0; const rate = [];
for (let k = 0; k < 24; k++) {
  const j = () => (rnd() - .5) * .12, q = (k % 2 ? Q1 : Q2).map(([a, b]) => [a + j(), b + j()]), p = 225 + rnd() * 18, gap = (6 + rnd() * 14) * (k % 3 ? -1 : 1);
  const r = E.detect(scene({ w: 900, h: 1200, quad: q, paper: [p, p, p - 2], table: [p + gap, p + gap, p + gap - 3], text: k % 4 !== 0, shadow: k % 5 === 0, grain: 1e9 }), 900, 1200);
  const err = Math.max(...r.quad.map((c, i) => Math.hypot((c.x - q[i][0]) * 900, (c.y - q[i][1]) * 1200))); tot++; if (err < 15) good++; else rate.push(k + ':' + err.toFixed(0) + '/' + gap.toFixed(0) + '/' + r.score.toFixed(2));
}
check('série claire : 24 feuilles sur fond presque identique', good >= 21, good + '/' + tot + ' ' + rate.join(' '));
// Feuille qui dépasse de la photo : on attend les côtés visibles et les bords de la photo.
for (const [n, q, want] of [['en bas', [[.1, .08], [.9, .1], [.97, 1.2], [.02, 1.2]], [1, 1]], ['en haut et en bas', [[.09, -.1], [.93, -.1], [.97, 1.15], [.03, 1.15]], [0, 1]]]) {
  const r = E.detect(scene({ w: 900, h: 1200, quad: q, paper: [205, 208, 214], table: [70, 60, 55], text: true }), 900, 1200), ys = r.quad.map((p) => p.y);
  const side = (a, b, y) => a[0] + (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]);
  const ex = Math.max(...[[0, 0, 3], [1, 1, 2], [2, 1, 2], [3, 0, 3]].map(([i, a, b]) => Math.abs(r.quad[i].x - side(q[a], q[b], r.quad[i].y))));
  check('feuille coupée ' + n, r.found && ex < .03 && Math.abs(ys[0] - (want[0] ? .08 : 0)) < .03 && ys[2] > .95 && ys[3] > .95, r.quad.map((p) => p.x.toFixed(2) + ',' + p.y.toFixed(2)).join(' | ') + ' score ' + r.score.toFixed(2));
}
const blank = scene({ w: 600, h: 800, quad: [[2, 2], [3, 2], [3, 3], [2, 3]], paper: [0, 0, 0], table: [150, 150, 150] });
check('pas de feuille : aucun faux contour', !E.detect(blank, 600, 800).found);
const im = { data: new Uint8ClampedArray(2 * 3 * 4).map((_, i) => i), w: 2, h: 3 };
check('4 quarts de tour = image de départ', Buffer.from(E.rotate(E.rotate(im, 1), 3).data).equals(Buffer.from(im.data)));
const live = scene({ w: 320, h: 426, ...cases['ombre + texte'] }); let t = Date.now(); for (let i = 0; i < 20; i++) E.detect(live, 320, 426, { precise: false }); console.log('détection en direct :', (Date.now() - t) / 20, 'ms par image');
process.exit(fail ? 1 : 0);
