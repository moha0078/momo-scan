// Génère les icônes PWA (192 et 512 px) : fond sombre indigo, feuille épurée, viseur et faisceau de scan.
const z = require('zlib'), fs = require('fs'), path = require('path');
const crc = (b) => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xEDB88320 : c >>> 1; } return ~c >>> 0; };
const chunk = (t, d) => {
  const b = Buffer.concat([Buffer.from(t), d]), o = Buffer.alloc(b.length + 8);
  o.writeUInt32BE(d.length); b.copy(o, 4); o.writeUInt32BE(crc(b), b.length + 4);
  return o;
};

const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const sdRoundBox = (px, py, cx, cy, hw, hh, r) => {
  const dx = Math.abs(px - cx) - hw + r, dy = Math.abs(py - cy) - hh + r;
  return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - r;
};

function color(u, v) {
  // Fond sombre dégradé + halo indigo subtil
  const diag = clamp((u * 0.45 + v * 0.85));
  let col = mix([24, 32, 58], [10, 12, 18], diag);
  const glow = Math.exp(-((u - 0.5) ** 2 + (v - 0.34) ** 2) * 5.2);
  col = mix(col, [94, 124, 255], glow * 0.42);

  // Ombre douce sous la feuille
  const dShad = sdRoundBox(u, v, 0.5, 0.525, 0.215, 0.285, 0.045);
  if (dShad < 0.07) {
    const sh = clamp(1 - Math.max(0, dShad) / 0.07);
    col = mix(col, [3, 4, 8], sh * sh * 0.55);
  }

  // Feuille blanche épurée (dans la zone sûre maskable)
  const dPage = sdRoundBox(u, v, 0.5, 0.5, 0.205, 0.275, 0.042);
  if (dPage < 0) {
    let page = mix([248, 250, 255], [228, 234, 248], clamp((v - 0.22) / 0.56));
    // Lignes de texte minimalistes
    const lines = [
      [0.44, 0.37, 0.085, 0.014],
      [0.50, 0.44, 0.145, 0.014],
      [0.50, 0.51, 0.145, 0.014],
      [0.46, 0.58, 0.105, 0.014],
    ];
    for (const [cx, cy, hw, hh] of lines) {
      if (sdRoundBox(u, v, cx, cy, hw, hh, 0.007) < 0) page = [174, 188, 218];
    }
    // Faisceau de scan subtil traversant la feuille
    const beamDist = Math.abs(v - 0.65);
    if (beamDist < 0.07) {
      const bGlow = Math.exp(-((beamDist / 0.025) ** 2));
      page = mix(page, [94, 124, 255], bGlow * 0.45);
      if (beamDist < 0.008) page = mix(page, [96, 165, 250], 0.9);
    }
    col = page;
  }

  // Coins du viseur (4 équerres arrondies en bleu-indigo lumineux)
  const dOuter = sdRoundBox(u, v, 0.5, 0.5, 0.295, 0.355, 0.075);
  const dInner = sdRoundBox(u, v, 0.5, 0.5, 0.262, 0.322, 0.048);
  const inCorner = Math.abs(u - 0.5) > 0.145 && Math.abs(v - 0.5) > 0.205;
  if (inCorner && dOuter <= 0 && dInner >= 0) {
    col = mix([123, 149, 255], [96, 165, 250], clamp((v - 0.15) / 0.7));
  }

  return col;
}

for (const n of [192, 512]) {
  const raw = Buffer.alloc(n * (n * 3 + 1));
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const acc = [0, 0, 0];
    for (let s = 0; s < 4; s++) {
      const c = color((x + (s % 2) * 0.5 + 0.25) / n, (y + (s >> 1) * 0.5 + 0.25) / n);
      acc[0] += c[0] * 0.25; acc[1] += c[1] * 0.25; acc[2] += c[2] * 0.25;
    }
    const off = y * (n * 3 + 1) + 1 + x * 3;
    raw[off] = acc[0]; raw[off + 1] = acc[1]; raw[off + 2] = acc[2];
  }
  const h = Buffer.alloc(13);
  h.writeUInt32BE(n); h.writeUInt32BE(n, 4); h[8] = 8; h[9] = 2;
  fs.writeFileSync(path.join(__dirname, '../feuillet', `icon-${n}.png`), Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', h), chunk('IDAT', z.deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
  ]));
}
console.log('Icônes régénérées (192 & 512 px).');
