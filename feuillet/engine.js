// Moteur d'image de Feuillet : détection de la feuille, redressement, filtres.
// Sans dépendance ; utilisé par worker.js et par les tests Node.
(function (g) {
  'use strict';

  // ---------- Réduction par moyenne ----------
  function shrink(src, w, h, maxSide) {
    const k = Math.min(1, maxSide / Math.max(w, h));
    const W = Math.max(1, Math.round(w * k)), H = Math.max(1, Math.round(h * k));
    const out = new Float32Array(W * H * 3);
    const x0s = new Int32Array(W), x1s = new Int32Array(W), sxs = new Int32Array(W);
    for (let x = 0; x < W; x++) {
      const x0 = Math.floor(x * w / W), x1 = Math.max(x0 + 1, Math.floor((x + 1) * w / W));
      x0s[x] = x0; x1s[x] = x1; sxs[x] = Math.max(1, ((x1 - x0) >> 2));
    }
    for (let y = 0; y < H; y++) {
      const y0 = Math.floor(y * h / H), y1 = Math.max(y0 + 1, Math.floor((y + 1) * h / H));
      const sy = Math.max(1, ((y1 - y0) >> 2));
      const rowOut = y * W * 3;
      for (let x = 0; x < W; x++) {
        const x0 = x0s[x], x1 = x1s[x], sx = sxs[x];
        let r = 0, v = 0, b = 0, n = 0;
        for (let yy = y0; yy < y1; yy += sy) {
          const rowIn = yy * w;
          for (let xx = x0; xx < x1; xx += sx) {
            const i = (rowIn + xx) << 2;
            r += src[i]; v += src[i + 1]; b += src[i + 2]; n++;
          }
        }
        const inv = 1 / n, o = rowOut + x * 3;
        out[o] = r * inv; out[o + 1] = v * inv; out[o + 2] = b * inv;
      }
    }
    return { d: out, w: W, h: H };
  }

  function blur(im) {
    const { d, w, h } = im, n = d.length, t = new Float32Array(n), o = new Float32Array(n);
    const s = w * 3;
    // Passe horizontale (noyau [1, 4, 6, 4, 1] / 16 déroulé)
    for (let y = 0; y < h; y++) {
      const row = y * s;
      for (let x = 0; x < w; x++) {
        const i0 = row + (x > 1 ? x - 2 : 0) * 3;
        const i1 = row + (x > 0 ? x - 1 : 0) * 3;
        const i2 = row + x * 3;
        const i3 = row + (x + 1 < w ? x + 1 : w - 1) * 3;
        const i4 = row + (x + 2 < w ? x + 2 : w - 1) * 3;
        t[i2] = (d[i0] + 4 * d[i1] + 6 * d[i2] + 4 * d[i3] + d[i4]) * 0.0625;
        t[i2 + 1] = (d[i0 + 1] + 4 * d[i1 + 1] + 6 * d[i2 + 1] + 4 * d[i3 + 1] + d[i4 + 1]) * 0.0625;
        t[i2 + 2] = (d[i0 + 2] + 4 * d[i1 + 2] + 6 * d[i2 + 2] + 4 * d[i3 + 2] + d[i4 + 2]) * 0.0625;
      }
    }
    // Passe verticale
    for (let y = 0; y < h; y++) {
      const r0 = (y > 1 ? y - 2 : 0) * s;
      const r1 = (y > 0 ? y - 1 : 0) * s;
      const r2 = y * s;
      const r3 = (y + 1 < h ? y + 1 : h - 1) * s;
      const r4 = (y + 2 < h ? y + 2 : h - 1) * s;
      for (let i = 0; i < s; i++) {
        o[r2 + i] = (t[r0 + i] + 4 * t[r1 + i] + 6 * t[r2 + i] + 4 * t[r3 + i] + t[r4 + i]) * 0.0625;
      }
    }
    return { d: o, w, h };
  }

  // Efface le texte (fermeture : maximum puis minimum) en gardant les bords de la feuille.
  // Fenêtre de 9 pixels obtenue en deux passes de 3 (écarts 1 puis 3) : 2 tampons en ping-pong.
  function eraseText(im) {
    const { w, h } = im, s = w * 3, n = h * s;
    let src = im.d, dst = new Float32Array(n), tmp = new Float32Array(n);
    const runH = (isMax, gap) => {
      const g3 = gap * 3, lim = w - gap;
      for (let y = 0; y < h; y++) {
        const row = y * s;
        for (let x = 0; x < w; x++) {
          const i = row + x * 3;
          const p = x >= gap ? i - g3 : row;
          const q = x < lim ? i + g3 : row + s - 3;
          if (isMax) {
            let v0 = src[i], a0 = src[p], b0 = src[q]; if (a0 > v0) v0 = a0; if (b0 > v0) v0 = b0; dst[i] = v0;
            let v1 = src[i + 1], a1 = src[p + 1], b1 = src[q + 1]; if (a1 > v1) v1 = a1; if (b1 > v1) v1 = b1; dst[i + 1] = v1;
            let v2 = src[i + 2], a2 = src[p + 2], b2 = src[q + 2]; if (a2 > v2) v2 = a2; if (b2 > v2) v2 = b2; dst[i + 2] = v2;
          } else {
            let v0 = src[i], a0 = src[p], b0 = src[q]; if (a0 < v0) v0 = a0; if (b0 < v0) v0 = b0; dst[i] = v0;
            let v1 = src[i + 1], a1 = src[p + 1], b1 = src[q + 1]; if (a1 < v1) v1 = a1; if (b1 < v1) v1 = b1; dst[i + 1] = v1;
            let v2 = src[i + 2], a2 = src[p + 2], b2 = src[q + 2]; if (a2 < v2) v2 = a2; if (b2 < v2) v2 = b2; dst[i + 2] = v2;
          }
        }
      }
      if (src === im.d) { src = dst; dst = tmp; } else { const z = src; src = dst; dst = z; }
    };
    const runV = (isMax, gap) => {
      for (let y = 0; y < h; y++) {
        const r = y * s, rp = (y >= gap ? y - gap : 0) * s, rq = (y + gap < h ? y + gap : h - 1) * s;
        if (isMax) {
          for (let i = 0; i < s; i++) {
            let v = src[r + i]; const a = src[rp + i], b = src[rq + i];
            if (a > v) v = a; if (b > v) v = b; dst[r + i] = v;
          }
        } else {
          for (let i = 0; i < s; i++) {
            let v = src[r + i]; const a = src[rp + i], b = src[rq + i];
            if (a < v) v = a; if (b < v) v = b; dst[r + i] = v;
          }
        }
      }
      const z = src; src = dst; dst = z;
    };
    runH(true, 1); runH(true, 3); runV(true, 1); runV(true, 3);
    runH(false, 1); runH(false, 3); runV(false, 1); runV(false, 3);
    return { d: src, w, h };
  }

  // Gradient : on garde, pour chaque pixel, le canal de couleur le plus contrasté.
  function gradient(im) {
    const { d, w, h } = im, s = w * 3;
    const gx = new Float32Array(w * h), gy = new Float32Array(w * h), mag = new Float32Array(w * h);
    for (let y = 1; y < h - 1; y++) {
      const row = y * w, rM = (y - 1) * s, r0 = y * s, rP = (y + 1) * s;
      for (let x = 1; x < w - 1; x++) {
        const p = row + x, xm = (x - 1) * 3, x0 = x * 3, xp = (x + 1) * 3;
        const tl = rM + xm, tc = rM + x0, tr = rM + xp;
        const ml = r0 + xm, mr = r0 + xp;
        const bl = rP + xm, bc = rP + x0, br = rP + xp;

        let dx = d[tr] + 2 * d[mr] + d[br] - d[tl] - 2 * d[ml] - d[bl];
        let dy = d[bl] + 2 * d[bc] + d[br] - d[tl] - 2 * d[tc] - d[tr];
        let best = dx * dx + dy * dy, bx = dx, by = dy;

        dx = d[tr + 1] + 2 * d[mr + 1] + d[br + 1] - d[tl + 1] - 2 * d[ml + 1] - d[bl + 1];
        dy = d[bl + 1] + 2 * d[bc + 1] + d[br + 1] - d[tl + 1] - 2 * d[tc + 1] - d[tr + 1];
        let m = dx * dx + dy * dy;
        if (m > best) { best = m; bx = dx; by = dy; }

        dx = d[tr + 2] + 2 * d[mr + 2] + d[br + 2] - d[tl + 2] - 2 * d[ml + 2] - d[bl + 2];
        dy = d[bl + 2] + 2 * d[bc + 2] + d[br + 2] - d[tl + 2] - 2 * d[tc + 2] - d[tr + 2];
        m = dx * dx + dy * dy;
        if (m > best) { best = m; bx = dx; by = dy; }

        gx[p] = bx; gy[p] = by; mag[p] = Math.sqrt(best);
      }
    }
    return { gx, gy, mag, w, h };
  }

  // Contraste relatif au voisinage : fait ressortir un bord pâle (feuille blanche sur table blanche)
  // et calme les zones chargées de texte.
  function localContrast(G) {
    const { w, h, mag } = G, w1 = w + 1, S = new Float64Array(w1 * (h + 1)), R = Math.round(Math.max(w, h) / 22);
    for (let y = 0; y < h; y++) {
      let s = 0; const row = y * w, s0 = y * w1, s1 = (y + 1) * w1;
      for (let x = 0; x < w; x++) { s += mag[row + x]; S[s1 + x + 1] = S[s0 + x + 1] + s; }
    }
    const gx = new Float32Array(w * h), gy = new Float32Array(w * h), m = new Float32Array(w * h);
    const ggx = G.gx, ggy = G.gy;
    for (let y = 0; y < h; y++) {
      const y0 = y > R ? y - R : 0, y1 = y + R + 1 < h ? y + R + 1 : h, dy = y1 - y0;
      const r0 = y0 * w1, r1 = y1 * w1, row = y * w;
      for (let x = 0; x < w; x++) {
        const x0 = x > R ? x - R : 0, x1 = x + R + 1 < w ? x + R + 1 : w, p = row + x;
        const mean = (S[r1 + x1] - S[r0 + x1] - S[r1 + x0] + S[r0 + x0]) / ((x1 - x0) * dy);
        const k = 30 / (mean + 3);
        gx[p] = ggx[p] * k; gy[p] = ggy[p] * k; m[p] = mag[p] * k;
      }
    }
    return { gx, gy, mag: m, w, h };
  }

  function percentile(arr, q) {
    let max = 0; for (let i = 0; i < arr.length; i++) if (arr[i] > max) max = arr[i];
    if (!max) return 0;
    const H = new Uint32Array(512), scale = 511 / max;
    for (let i = 0; i < arr.length; i++) H[(arr[i] * scale) | 0]++;
    let n = 0; const lim = q * arr.length;
    for (let i = 0; i < 512; i++) { n += H[i]; if (n >= lim) return i / 511 * max; }
    return max;
  }

  // ---------- Droites candidates (Hough guidé par l'orientation) ----------
  const NT = 120; // pas de 1,5°
  const COS = new Float32Array(NT), SIN = new Float32Array(NT);
  for (let t = 0; t < NT; t++) { COS[t] = Math.cos(t * Math.PI / NT); SIN[t] = Math.sin(t * Math.PI / NT); }

  function findLines(G, thr, maxLines) {
    const { gx, gy, mag, w, h } = G, R = Math.ceil(Math.hypot(w, h)), NR = R + 1; // rho de -R à R, pas 2
    const acc = new Float32Array(NT * NR), cap = thr * 3, invCap = 1 / cap, invPi = NT / Math.PI;
    for (let y = 1; y < h - 1; y++) {
      const row = y * w;
      for (let x = 1; x < w - 1; x++) {
        const p = row + x, m = mag[p]; if (m < thr) continue;
        let a = Math.atan2(gy[p], gx[p]); if (a < 0) a += Math.PI;
        const t0 = Math.round(a * invPi), v = (m < cap ? m : cap) * invCap;
        for (let k = -2; k <= 2; k++) {
          const t = (t0 + k + NT) % NT, r = Math.round((x * COS[t] + y * SIN[t] + R) * 0.5);
          acc[t * NR + r] += v * (k === 0 ? 1 : (k === -1 || k === 1) ? 0.8 : 0.4);
        }
      }
    }
    const minV = 0.08 * Math.min(w, h);
    // Chevauchement ±12° autour de 45° : permet de détecter les feuilles très inclinées.
    const isH = (t) => t >= 22 && t <= 98;
    const isV = (t) => t <= 38 || t >= 82;
    const pick = (okT, count) => {
      const cands = [];
      for (let t = 0; t < NT; t++) {
        if (!okT(t)) continue;
        const base = t * NR;
        for (let r = 0; r < NR; r++) {
          const v = acc[base + r];
          if (v > minV) cands.push(base + r);
        }
      }
      cands.sort((i, j) => acc[j] - acc[i]);
      const killed = new Uint8Array(NT * NR), lines = [];
      for (let idx = 0; idx < cands.length && lines.length < count; idx++) {
        const bi = cands[idx];
        if (killed[bi]) continue;
        const t = (bi / NR) | 0, r = bi - t * NR;
        lines.push({ nx: COS[t], ny: SIN[t], r: r * 2 - R });
        for (let dt = -4; dt <= 4; dt++) {
          let tt = t + dt, rr = r;
          if (tt < 0 || tt >= NT) { tt = (tt + NT) % NT; rr = NR - 1 - r; }
          const rLo = rr > 3 ? rr - 3 : 0, rHi = rr + 3 < NR ? rr + 3 : NR - 1, base = tt * NR;
          for (let rx = rLo; rx <= rHi; rx++) killed[base + rx] = 1;
        }
      }
      return lines;
    };
    const count = maxLines || 26;
    return { H: pick(isH, count), V: pick(isV, count) };
  }

  function cross(a, b) {
    const D = a.nx * b.ny - a.ny * b.nx; if (Math.abs(D) < 1e-6) return null;
    return { x: (a.r * b.ny - b.r * a.ny) / D, y: (a.nx * b.r - b.nx * a.r) / D };
  }

  // Part d'un côté réellement portée par un contour, de même sens tout du long
  // (le bord d'une feuille va toujours du clair au foncé ; une ligne de texte, non).
  function support(G, ax, ay, bx, by, thr, strong) {
    const { gx, gy, mag, w, h } = G, dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy); if (L < 8) return 0;
    const nx = -dy / L, ny = dx / L, invStrong = 1 / (strong || 5 * thr);
    const w1 = w - 1, h1 = h - 1;
    let pos = 0, neg = 0, seen = 0;
    for (let i = 0; i < 26; i++) {
      const f = (i + 0.5) / 26, x = ax + dx * f, y = ay + dy * f;
      if (x < 1 || y < 1 || x >= w1 || y >= h1) continue; // hors de la photo : on ne juge pas
      seen++;
      let best = 0;
      for (let k = -2; k <= 2; k++) {
        const X = Math.round(x + nx * k), Y = Math.round(y + ny * k);
        if (X < 1 || Y < 1 || X >= w1 || Y >= h1) continue;
        const p = Y * w + X, mp = mag[p]; if (mp < thr) continue;
        const dot = (gx[p] * nx + gy[p] * ny) / mp;
        if (dot > -0.86 && dot < 0.86) continue;
        const ratio = mp * invStrong, v = 0.6 + 0.4 * (ratio < 1 ? ratio : 1);
        if (v > (best < 0 ? -best : best)) best = dot > 0 ? v : -v;
      }
      if (best > 0) pos += best; else neg -= best;
    }
    const out = 1 - seen / 26; // la partie invisible compte comme un bord de photo
    return (pos > neg ? pos : neg) / 26 + out * 0.5;
  }

  // Part d'un côté où la teinte change vraiment d'un bord à l'autre. Autour d'une ligne de texte, c'est le même papier.
  function stepAcross(im, ax, ay, bx, by) {
    const { d, w, h } = im, dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy);
    const nx = -dy / L, ny = dx / L, nx6 = nx * 6, ny6 = ny * 6, nx18 = nx * 18, ny18 = ny * 18;
    let pos = 0, neg = 0, n = 0;
    for (let i = 0; i < 26; i++) {
      const t = (i + 0.5) / 26, x = ax + dx * t, y = ay + dy * t;
      const Xp = Math.round(x + nx6), Yp = Math.round(y + ny6);
      const Xq = Math.round(x - nx6), Yq = Math.round(y - ny6);
      if (Xp < 0 || Yp < 0 || Xp >= w || Yp >= h || Xq < 0 || Yq < 0 || Xq >= w || Yq >= h) continue;
      const p = (Yp * w + Xp) * 3, q = (Yq * w + Xq) * 3;
      const Xpp = Math.round(x + nx18), Ypp = Math.round(y + ny18);
      const Xqq = Math.round(x - nx18), Yqq = Math.round(y - ny18);
      const pp = (Xpp < 0 || Ypp < 0 || Xpp >= w || Ypp >= h) ? -1 : (Ypp * w + Xpp) * 3;
      const qq = (Xqq < 0 || Yqq < 0 || Xqq >= w || Yqq >= h) ? -1 : (Yqq * w + Xqq) * 3;
      let best = 0, abest = 0;
      for (let c = 0; c < 3; c++) {
        const dp = d[p + c], dq = d[q + c], m = (dp > dq ? dp : dq) + 8, invM = 1 / m;
        const jump = (dp - dq) * invM;
        const s1 = pp < 0 ? 0 : (d[pp + c] - dp) * invM;
        const s2 = qq < 0 ? 0 : (dq - d[qq + c]) * invM;
        let slope = 0;
        if (s1 * s2 > 0) slope = (s1 < 0 ? -s1 : s1) < (s2 < 0 ? -s2 : s2) ? s1 : s2;
        const r = jump - slope, ar = r < 0 ? -r : r;
        if (ar > abest) { abest = ar; best = r; }
      }
      n++; if (best > 0.018) pos++; else if (best < -0.018) neg++;
    }
    return n > 4 ? (pos > neg ? pos : neg) / n : 1;
  }

  // Où se trouve le texte : traits présents sur la photo mais disparus une fois le texte effacé.
  function inkMap(raw, G, lim) {
    const cells = [], size = 8, rw = raw.w, rh = raw.h, rmag = raw.mag, gmag = G.mag;
    for (let y = 0; y < rh; y += size) for (let x = 0; x < rw; x += size) {
      let n = 0;
      const y1 = y + size < rh ? y + size : rh, x1 = x + size < rw ? x + size : rw;
      for (let j = y; j < y1; j++) {
        const row = j * rw;
        for (let i = x; i < x1; i++) {
          const p = row + i, rm = rmag[p];
          if (rm > lim && gmag[p] < rm * 0.35) n++;
        }
      }
      if (n > 5) cells.push({ x: x + size / 2, y: y + size / 2, n });
    }
    return cells.length > rw * rh / (size * size) * 0.5 ? [] : cells; // partout : c'est une table à motifs, pas du texte
  }
  function inkOutside(ink, q) {
    let out = 0, all = 0;
    const x0 = q[0].x, y0 = q[0].y, x1 = q[1].x, y1 = q[1].y, x2 = q[2].x, y2 = q[2].y, x3 = q[3].x, y3 = q[3].y;
    const dx0 = x1 - x0, dy0 = y1 - y0, dx1 = x2 - x1, dy1 = y2 - y1, dx2 = x3 - x2, dy2 = y3 - y2, dx3 = x0 - x3, dy3 = y0 - y3;
    for (let i = 0; i < ink.length; i++) {
      const c = ink[i], cx = c.x, cy = c.y;
      all += c.n;
      if (dx0 * (cy - y0) - dy0 * (cx - x0) < 0 ||
          dx1 * (cy - y1) - dy1 * (cx - x1) < 0 ||
          dx2 * (cy - y2) - dy2 * (cx - x2) < 0 ||
          dx3 * (cy - y3) - dy3 * (cx - x3) < 0) out += c.n;
    }
    return all ? out / all : 0;
  }

  // Une fois le texte effacé, l'intérieur d'une feuille est presque uni, contrairement à une table rayée.
  function plainInside(G, q, thr) {
    let n = 0, c = 0;
    const gw = G.w, gh = G.h, gmag = G.mag;
    const x0 = q[0].x, y0 = q[0].y, x1 = q[1].x, y1 = q[1].y, x2 = q[2].x, y2 = q[2].y, x3 = q[3].x, y3 = q[3].y;
    for (let i = 1; i < 24; i++) {
      const v = 0.06 + 0.88 * i / 24, v1 = 1 - v;
      const lx = x0 * v1 + x3 * v, ly = y0 * v1 + y3 * v;
      const rx = x1 * v1 + x2 * v, ry = y1 * v1 + y2 * v;
      for (let j = 1; j < 16; j++) {
        const u = 0.06 + 0.88 * j / 16;
        const X = Math.round(lx + (rx - lx) * u), Y = Math.round(ly + (ry - ly) * u);
        if (X < 1 || Y < 1 || X >= gw - 1 || Y >= gh - 1) continue;
        n++; if (gmag[Y * gw + X] > thr) c++;
      }
    }
    return n > 0 && c / n < 0.38;
  }

  // Part de texte juste à l'intérieur d'un côté : une feuille a une marge vide, un bloc de texte non.
  function busyInside(raw, a, b, lim) {
    const { mag, w, h } = raw, dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy);
    const nx = -dy / L, ny = dx / L, w1 = w - 1, h1 = h - 1;
    let n = 0, c = 0;
    for (let i = 0; i < 26; i++) {
      const t = 0.08 + 0.84 * i / 25, px = a.x + dx * t, py = a.y + dy * t;
      for (let k = 5; k <= 9; k += 2) {
        const X = Math.round(px + nx * k), Y = Math.round(py + ny * k);
        if (X < 1 || Y < 1 || X >= w1 || Y >= h1) continue;
        n++; if (mag[Y * w + X] > lim) c++;
      }
    }
    return n ? c / n : 0;
  }

  const FULL = () => [{ x: 0.04, y: 0.04 }, { x: 0.96, y: 0.04 }, { x: 0.96, y: 0.96 }, { x: 0.04, y: 0.96 }];

  // Distance couleur par rapport à la teinte moyenne du pourtour (secours pour fonds colorés / enveloppes).
  function bgDistanceIm(im) {
    const { d, w, h } = im;
    const rs = [], gs = [], bs = [];
    for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) {
      if (x >= 4 && x < w - 4 && y >= 4 && y < h - 4) continue;
      const i = (y * w + x) * 3;
      rs.push(d[i]); gs.push(d[i + 1]); bs.push(d[i + 2]);
    }
    rs.sort((a, b) => a - b); gs.sort((a, b) => a - b); bs.sort((a, b) => a - b);
    const mid = rs.length >> 1, br = rs[mid] || 0, bg = gs[mid] || 0, bb = bs[mid] || 0;
    const out = new Float32Array(d.length);
    for (let i = 0; i < d.length; i += 3) {
      const dist = Math.min(255, Math.hypot(d[i] - br, d[i + 1] - bg, d[i + 2] - bb) * 1.4);
      out[i] = out[i + 1] = out[i + 2] = dist;
    }
    return { d: out, w, h };
  }

  // Renvoie les 4 coins (haut-gauche, haut-droit, bas-droit, bas-gauche) entre 0 et 1.
  function detect(rgba, w, h, opt) {
    const precise = !opt || opt.precise !== false;
    const maxLines = precise ? 26 : 18;
    const im = blur(blur(shrink(rgba, w, h, 300))), raw = gradient(im);
    // Les bords se cherchent sur l'image sans texte ; l'original sert à vérifier les marges.
    const clean = blur(eraseText(im)), G = gradient(clean);
    // Plafonné : un texte très noir ne doit pas masquer le bord pâle d'une feuille sur table claire.
    const thr = Math.min(30, Math.max(14, percentile(G.mag, 0.86) * 0.7));
    const lim = Math.max(45, percentile(raw.mag, 0.97) * 0.3);
    const ink = inkMap(raw, G, lim);
    let r = search(G, thr, thr, 5 * thr, raw, lim, clean, ink, maxLines);
    if (r.bestS < 0.75) { // bords peu visibles : deuxième essai en contraste relatif
      const L = localContrast(G), t = Math.max(24, percentile(L.mag, 0.84) * 0.8), r2 = search(L, t, t * 0.6, t * 1.6, raw, lim, clean, ink, maxLines);
      if (r2.bestS > r.bestS) r = r2;
    }
    if (precise && r.bestS < 0.5) { // secours : distance couleur par rapport au bord de la photo
      const B = gradient(bgDistanceIm(clean)), tb = Math.min(30, Math.max(12, percentile(B.mag, 0.86) * 0.7));
      const r3 = search(B, tb, tb * 0.7, tb * 4, raw, lim, clean, ink, maxLines);
      if (r3.bestS > r.bestS) r = r3;
    }
    return finish(rgba, w, h, r, precise);
  }

  function search(G, thr, low, strong, raw, lim, clean, ink, maxLines) {
    const W = G.w, Hh = G.h, { H, V } = findLines(G, thr, maxLines);
    const edge = (o) => Object.assign(o, { edge: true });
    H.push(edge({ nx: 0, ny: 1, r: 0 }), edge({ nx: 0, ny: 1, r: Hh - 1 }));
    V.push(edge({ nx: 1, ny: 0, r: 0 }), edge({ nx: 1, ny: 0, r: W - 1 }));
    const nH = H.length, nV = V.length;

    // Pré-calcul des nH × nV intersections (au lieu de les recalculer dans 4 boucles imbriquées)
    const ix = new Float32Array(nH * nV), iy = new Float32Array(nH * nV), ok = new Uint8Array(nH * nV);
    const minX = -0.1 * W, maxX = 1.1 * W, minY = -0.1 * Hh, maxY = 1.1 * Hh;
    for (let i = 0; i < nH; i++) {
      const ha = H[i];
      for (let k = 0; k < nV; k++) {
        const vb = V[k], D = ha.nx * vb.ny - ha.ny * vb.nx;
        if (D > -1e-6 && D < 1e-6) continue;
        const px = (ha.r * vb.ny - vb.r * ha.ny) / D, py = (ha.nx * vb.r - vb.nx * ha.r) / D;
        if (px < minX || px > maxX || py < minY || py > maxY) continue;
        const idx = i * nV + k;
        ix[idx] = px; iy[idx] = py; ok[idx] = 1;
      }
    }

    // Cache paresseux des scores d'arêtes : chaque segment est partagé par ~26 quadrilatères
    const hScore = new Float32Array(nH * nV * nV).fill(-1);
    const vScore = new Float32Array(nV * nH * nH).fill(-1);
    const scoreH = (hi, vk, vl) => {
      if (H[hi].edge) return 0.58;
      const a = vk < vl ? vk : vl, b = vk < vl ? vl : vk;
      const key = (hi * nV + a) * nV + b;
      let v = hScore[key];
      if (v < 0) {
        const ia = hi * nV + a, ib = hi * nV + b;
        v = support(G, ix[ia], iy[ia], ix[ib], iy[ib], low, strong);
        if (v > 0.3) { const st = stepAcross(clean, ix[ia], iy[ia], ix[ib], iy[ib]); v *= 0.3 + 0.7 * st * st; }
        hScore[key] = v;
      }
      return v;
    };
    const scoreV = (vk, hi, hj) => {
      if (V[vk].edge) return 0.58;
      const a = hi < hj ? hi : hj, b = hi < hj ? hj : hi;
      const key = (vk * nH + a) * nH + b;
      let v = vScore[key];
      if (v < 0) {
        const ia = a * nV + vk, ib = b * nV + vk;
        v = support(G, ix[ia], iy[ia], ix[ib], iy[ib], low, strong);
        if (v > 0.3) { const st = stepAcross(clean, ix[ia], iy[ia], ix[ib], iy[ib]); v *= 0.3 + 0.7 * st * st; }
        vScore[key] = v;
      }
      return v;
    };

    const invWH = 1 / (W * Hh);
    let best = null, bestS = 0;
    for (let i = 0; i < nH; i++) {
      const eHi = H[i].edge ? 1 : 0, rowI = i * nV;
      for (let j = i + 1; j < nH; j++) {
        const eHij = eHi + (H[j].edge ? 1 : 0), rowJ = j * nV;
        for (let k = 0; k < nV; k++) {
          const ik = rowI + k, jk = rowJ + k;
          if (!ok[ik] || !ok[jk]) continue;
          const e3 = eHij + (V[k].edge ? 1 : 0);
          for (let l = k + 1; l < nV; l++) {
            const il = rowI + l, jl = rowJ + l;
            if (!ok[il] || !ok[jl]) continue;
            if (e3 + (V[l].edge ? 1 : 0) > 2) continue;

            // 4 coins : a=(i,k), b=(i,l), d=(j,l), e=(j,k) ; arêtes : top=H[i], right=V[l], bottom=H[j], left=V[k]
            let ax = ix[ik], ay = iy[ik], bx = ix[il], by = iy[il], dx = ix[jl], dy = iy[jl], ex = ix[jk], ey = iy[jk];
            let hTop = i, hBot = j, vLeft = k, vRight = l;
            if (ay + by > dy + ey) {
              let tx = ax, ty = ay; ax = ex; ay = ey; ex = tx; ey = ty;
              tx = bx; ty = by; bx = dx; by = dy; dx = tx; dy = ty;
              hTop = j; hBot = i;
            }
            if (ax + ex > bx + dx) {
              let tx = ax, ty = ay; ax = bx; ay = by; bx = tx; by = ty;
              tx = ex; ty = ey; ex = dx; ey = dy; dx = tx; dy = ty;
              vLeft = l; vRight = k;
            }

            // Aire signée (vérifie aussi la taille min et le sens horaire)
            const area = ((ax * by - bx * ay) + (bx * dy - dx * by) + (dx * ey - ex * dy) + (ex * ay - ax * ey)) * 0.5 * invWH;
            if (area < 0.1) continue;
            const areaF = 0.55 + 0.45 * Math.sqrt(area < 1 ? area : 1);
            if (areaF <= bestS) continue;

            // Vérification géométrique en ligne (angles, convexité, longueurs) sans allocation
            const e0x = bx - ax, e0y = by - ay, l0 = Math.hypot(e0x, e0y); if (l0 < 10) continue;
            const e1x = dx - bx, e1y = dy - by, l1 = Math.hypot(e1x, e1y); if (l1 < 10) continue;
            const e2x = ex - dx, e2y = ey - dy, l2 = Math.hypot(e2x, e2y); if (l2 < 10) continue;
            const e3x = ax - ex, e3y = ay - ey, l3 = Math.hypot(e3x, e3y); if (l3 < 10) continue;
            if ((l0 < l2 ? l0 / l2 : l2 / l0) <= 0.45 || (l1 < l3 ? l1 / l3 : l3 / l1) <= 0.45) continue;
            // Sommet 0 (e3 -> e0) : ux=-e3x, uy=-e3y, vx=e0x, vy=e0y
            if (e0x * (-e3y) - e0y * (-e3x) <= 0 || Math.abs((-e3x * e0x - e3y * e0y) / (l3 * l0)) > 0.6) continue;
            if (e1x * (-e0y) - e1y * (-e0x) <= 0 || Math.abs((-e0x * e1x - e0y * e1y) / (l0 * l1)) > 0.6) continue;
            if (e2x * (-e1y) - e2y * (-e1x) <= 0 || Math.abs((-e1x * e2x - e1y * e2y) / (l1 * l2)) > 0.6) continue;
            if (e3x * (-e2y) - e3y * (-e2x) <= 0 || Math.abs((-e2x * e3x - e2y * e3y) / (l2 * l3)) > 0.6) continue;

            let sum = 0, min = 1, real = 0;
            let v = scoreH(hTop, vLeft, vRight);
            sum += v; if (v < min) min = v; if (!H[hTop].edge && v > 0.55) real++;
            if (((sum + 3) * 0.25) * (0.6 + 0.4 * min) * areaF <= bestS) continue;

            v = scoreV(vRight, hTop, hBot);
            sum += v; if (v < min) min = v; if (!V[vRight].edge && v > 0.55) real++;
            if (((sum + 2) * 0.25) * (0.6 + 0.4 * min) * areaF <= bestS) continue;

            v = scoreH(hBot, vLeft, vRight);
            sum += v; if (v < min) min = v; if (!H[hBot].edge && v > 0.55) real++;
            if (((sum + 1) * 0.25) * (0.6 + 0.4 * min) * areaF <= bestS) continue;

            v = scoreV(vLeft, hTop, hBot);
            sum += v; if (v < min) min = v; if (!V[vLeft].edge && v > 0.55) real++;
            if (real < 2) continue;

            let S = (sum * 0.25) * (0.6 + 0.4 * min) * areaF;
            if (S <= bestS) continue;

            const q = [{ x: ax, y: ay }, { x: bx, y: by }, { x: dx, y: dy }, { x: ex, y: ey }];
            const through = (H[i].edge && H[j].edge) || (V[k].edge && V[l].edge);
            if (through && (area < 0.5 || !plainInside(G, q, thr))) continue;
            let busy = 0;
            for (let s = 0; s < 4; s++) busy += busyInside(raw, q[s], q[(s + 1) & 3], lim) * 0.25;
            S *= (1 - 0.6 * busy) * (1 - 0.6 * inkOutside(ink, q));
            if (S > bestS) { bestS = S; best = { q, L: [H[hTop], V[vRight], H[hBot], V[vLeft]] }; }
          }
        }
      }
    }
    return { best, bestS, W, Hh };
  }

  function finish(rgba, w, h, { best, bestS, W, Hh }, precise) {
    if (!best || bestS < 0.42) return { quad: FULL(), found: false, score: bestS };
    let quad = best.q.map((p) => ({ x: (p.x + 0.5) / W, y: (p.y + 0.5) / Hh }));
    if (precise) quad = refine(rgba, w, h, quad, best.L.map((l) => !!l.edge));
    const c01 = (v) => Math.min(1.08, Math.max(-0.08, v)); // un coin peut tomber hors de la photo
    if (precise) { // léger retrait, pour ne pas garder un liseré de table
      const mx = quad.reduce((t, p) => t + p.x / 4, 0), my = quad.reduce((t, p) => t + p.y / 4, 0);
      quad = quad.map((p) => ({ x: p.x + (mx - p.x) * 0.007, y: p.y + (my - p.y) * 0.007 }));
    }
    return { quad: quad.map((p) => ({ x: c01(p.x), y: c01(p.y) })), found: true, score: bestS };
  }

  // Recale chaque côté directement sur rgba en 3 canaux RGB + pic parabolique sous-pixel.
  function refine(rgba, w, h, quad, skip) {
    const k = Math.min(1, 1000 / Math.max(w, h));
    const W = Math.max(1, Math.round(w * k)), H = Math.max(1, Math.round(h * k));
    const sx = w / W, sy = h / H, w1 = w - 1, h1 = h - 1;
    const rgb = (x, y, out, idx) => {
      const X = Math.round(x), Y = Math.round(y);
      if (X < 0 || Y < 0 || X >= W || Y >= H) { out[idx] = -1; return; }
      const cx = (X + 0.5) * sx, cy = (Y + 0.5) * sy;
      let ar = 0, ag = 0, ab = 0;
      for (let dy = -1; dy <= 1; dy++) {
        let yy = Math.round(cy + dy * sy); if (yy < 0) yy = 0; else if (yy > h1) yy = h1;
        const wy = dy === 0 ? 2 : 1, row = yy * w;
        for (let dx = -1; dx <= 1; dx++) {
          let xx = Math.round(cx + dx * sx); if (xx < 0) xx = 0; else if (xx > w1) xx = w1;
          const i = (row + xx) << 2, wt = wy * (dx === 0 ? 2 : 1);
          ar += wt * rgba[i]; ag += wt * rgba[i + 1]; ab += wt * rgba[i + 2];
        }
      }
      out[idx] = ar * 0.0625; out[idx + 1] = ag * 0.0625; out[idx + 2] = ab * 0.0625;
    };
    const P = quad.map((p) => ({ x: p.x * W, y: p.y * H })), lines = [];
    const buf = new Float32Array(23 * 3);
    for (let s = 0; s < 4; s++) {
      const a = P[s], b = P[(s + 1) & 3], L = Math.hypot(b.x - a.x, b.y - a.y);
      const nx = -(b.y - a.y) / L, ny = (b.x - a.x) / L, base = { nx, ny, r: nx * a.x + ny * a.y };
      if (skip[s]) { lines.push(base); continue; }
      const prof = [];
      let sr = 0, sg = 0, sb = 0;
      for (let i = 0; i < 48; i++) {
        const f = 0.05 + 0.9 * i / 47, x = a.x + (b.x - a.x) * f, y = a.y + (b.y - a.y) * f;
        for (let m = -11; m <= 11; m++) rgb(x + nx * m, y + ny * m, buf, (m + 11) * 3);
        const dr = new Float32Array(19), dg = new Float32Array(19), db = new Float32Array(19);
        for (let j = 0; j < 19; j++) {
          const u = j * 3, v = (j + 4) * 3;
          if (buf[u] < 0 || buf[v] < 0) continue;
          const rj = buf[v] - buf[u], gj = buf[v + 1] - buf[u + 1], bj = buf[v + 2] - buf[u + 2];
          dr[j] = rj; dg[j] = gj; db[j] = bj;
          sr += rj; sg += gj; sb += bj;
        }
        prof.push({ f, dr, dg, db });
      }
      const norm = Math.hypot(sr, sg, sb);
      if (norm < 1e-3) { lines.push(base); continue; }
      const ur = sr / norm, ug = sg / norm, ub = sb / norm;
      let pts = [];
      const row = new Float32Array(19);
      for (let i = 0; i < prof.length; i++) {
        const p = prof[i];
        let bk = -1, bv = 2.5;
        for (let j = 0; j < 19; j++) {
          const val = p.dr[j] * ur + p.dg[j] * ug + p.db[j] * ub;
          row[j] = val;
          if (val > bv) { bv = val; bk = j; }
        }
        if (bk >= 0) {
          let sub = bk;
          if (bk > 0 && bk < 18) {
            const y0 = row[bk - 1], y1 = row[bk], y2 = row[bk + 1], denom = y0 - 2 * y1 + y2;
            if (denom < -1e-6) sub += Math.max(-0.5, Math.min(0.5, 0.5 * (y0 - y2) / denom));
          }
          pts.push({ t: p.f, o: sub - 9 });
        }
      }
      if (pts.length < 14) { lines.push(base); continue; }
      let m = 0, c = 0;
      for (let it = 0; it < 4; it++) {
        let st = 0, so = 0, stt = 0, sto = 0; const n = pts.length;
        for (let i = 0; i < n; i++) { const p = pts[i]; st += p.t; so += p.o; stt += p.t * p.t; sto += p.t * p.o; }
        const D = n * stt - st * st; if (Math.abs(D) < 1e-9) break;
        m = (n * sto - st * so) / D; c = (so - m * st) / n;
        const res = pts.map((p) => Math.abs(p.o - m * p.t - c)).sort((x, y) => x - y), lim = Math.max(1, res[res.length >> 1] * 2.5);
        const keep = pts.filter((p) => Math.abs(p.o - m * p.t - c) <= lim); if (keep.length < 12) break; pts = keep;
      }
      const A = { x: a.x + nx * c, y: a.y + ny * c }, B = { x: b.x + nx * (m + c), y: b.y + ny * (m + c) };
      const l = Math.hypot(B.x - A.x, B.y - A.y), mx = -(B.y - A.y) / l, my = (B.x - A.x) / l;
      lines.push({ nx: mx, ny: my, r: mx * A.x + my * A.y });
    }
    const q = [cross(lines[3], lines[0]), cross(lines[0], lines[1]), cross(lines[1], lines[2]), cross(lines[2], lines[3])];
    for (let i = 0; i < 4; i++) if (!q[i] || Math.hypot(q[i].x - P[i].x, q[i].y - P[i].y) > 30) return quad;
    return q.map((p) => ({ x: (p.x + 0.5) / W, y: (p.y + 0.5) / H }));
  }

  // ---------- Redressement ----------
  function homography(q, W, H) { // rectangle (W,H) vers quadrilatère
    const [p0, p1, p2, p3] = q, dx1 = p1.x - p2.x, dx2 = p3.x - p2.x, dy1 = p1.y - p2.y, dy2 = p3.y - p2.y;
    const sx = p0.x - p1.x + p2.x - p3.x, sy = p0.y - p1.y + p2.y - p3.y, D = dx1 * dy2 - dx2 * dy1 || 1e-9;
    const g1 = (sx * dy2 - dx2 * sy) / D, h1 = (dx1 * sy - sx * dy1) / D;
    return [(p1.x - p0.x + g1 * p1.x) / W, (p3.x - p0.x + h1 * p3.x) / H, p0.x,
      (p1.y - p0.y + g1 * p1.y) / W, (p3.y - p0.y + h1 * p3.y) / H, p0.y, g1 / W, h1 / H];
  }

  // Estime le vrai ratio largeur/hauteur d'un rectangle vu en perspective 3D (méthode Zhang).
  function perspectiveAspect(q, imgW, imgH) {
    if (!imgW || !imgH) return 0;
    const cx = imgW * 0.5, cy = imgH * 0.5;
    const m1x = q[0].x - cx, m1y = q[0].y - cy;
    const m2x = q[1].x - cx, m2y = q[1].y - cy;
    const m3x = q[3].x - cx, m3y = q[3].y - cy;
    const m4x = q[2].x - cx, m4y = q[2].y - cy;
    // Produits vectoriels homogènes : det([a, b, c])
    const det = (ax, ay, bx, by, cx0, cy0) => ax * (by - cy0) + bx * (cy0 - ay) + cx0 * (ay - by);
    const d2 = det(m2x, m2y, m4x, m4y, m3x, m3y);
    const d3 = det(m3x, m3y, m4x, m4y, m2x, m2y);
    if (Math.abs(d2) < 1e-3 || Math.abs(d3) < 1e-3) return 0;
    const k2 = det(m1x, m1y, m4x, m4y, m3x, m3y) / d2;
    const k3 = det(m1x, m1y, m4x, m4y, m2x, m2y) / d3;
    const dk2 = k2 - 1, dk3 = k3 - 1;
    if (Math.abs(dk2) < 0.04 || Math.abs(dk3) < 0.04) return 0;
    const ux = k2 * m2x - m1x, uy = k2 * m2y - m1y;
    const vx = k3 * m3x - m1x, vy = k3 * m3y - m1y;
    const f2 = -(ux * vx + uy * vy) / (dk2 * dk3);
    const diag2 = imgW * imgW + imgH * imgH;
    if (!(f2 > diag2 * 0.15 && f2 < diag2 * 25)) return 0;
    const ar = Math.sqrt((ux * ux + uy * uy + dk2 * dk2 * f2) / (vx * vx + vy * vy + dk3 * dk3 * f2));
    return (ar > 0.3 && ar < 3.3) ? ar : 0;
  }

  function outSize(q, maxSide, imgW, imgH) {
    const L = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    let W = Math.max(L(q[0], q[1]), L(q[3], q[2])), H = Math.max(L(q[0], q[3]), L(q[1], q[2]));
    const ar = perspectiveAspect(q, imgW, imgH);
    if (ar > 0) {
      if (ar >= 1) W = Math.max(W, H * ar); else H = Math.max(H, W / ar);
    }
    const r = Math.max(W, H) / Math.min(W, H); // rétablit le format A4 exact si très proche de √2
    if (r > 1.28 && r < 1.52) { if (H >= W) H = W * Math.SQRT2; else W = H * Math.SQRT2; }
    const k = Math.min(1, maxSide / Math.max(W, H));
    return { W: Math.max(8, Math.round(W * k)), H: Math.max(8, Math.round(H * k)) };
  }

  function warp(src, w, h, quad, maxSide) {
    const q = quad.map((p) => ({ x: p.x * w, y: p.y * h })), { W, H } = outSize(q, maxSide, w, h);
    const m = homography(q, W, H), out = new Uint8ClampedArray(W * H * 4);
    const m0 = m[0], m1 = m[1], m2 = m[2], m3 = m[3], m4 = m[4], m5 = m[5], m6 = m[6], m7 = m[7];
    const wMax = w - 1.001, hMax = h - 1.001, w4 = w << 2;
    for (let y = 0, o = 0; y < H; y++) {
      const Y = y + 0.5;
      let numX = m0 * 0.5 + m1 * Y + m2;
      let numY = m3 * 0.5 + m4 * Y + m5;
      let den = m6 * 0.5 + m7 * Y + 1;
      for (let x = 0; x < W; x++, o += 4, numX += m0, numY += m3, den += m6) {
        const z = 1 / den;
        let u = numX * z - 0.5, v = numY * z - 0.5;
        if (u < 0) u = 0; else if (u > wMax) u = wMax;
        if (v < 0) v = 0; else if (v > hMax) v = hMax;
        const iu = u | 0, iv = v | 0, fu = u - iu, fv = v - iv, fu1 = 1 - fu, fv1 = 1 - fv;
        const i = (iv * w + iu) << 2, j = i + w4;
        const a = fu1 * fv1, b = fu * fv1, c = fu1 * fv, d = fu * fv;
        out[o] = src[i] * a + src[i + 4] * b + src[j] * c + src[j + 4] * d;
        out[o + 1] = src[i + 1] * a + src[i + 5] * b + src[j + 1] * c + src[j + 5] * d;
        out[o + 2] = src[i + 2] * a + src[i + 6] * b + src[j + 2] * c + src[j + 6] * d;
        out[o + 3] = 255;
      }
    }
    return { data: out, w: W, h: H };
  }

  function rotate(im, turns) {
    turns = ((turns % 4) + 4) % 4; if (!turns) return im;
    const { data, w, h } = im, s = new Uint32Array(data.buffer, data.byteOffset, w * h);
    const W = turns === 2 ? w : h, H = turns === 2 ? h : w, o = new Uint32Array(W * H);
    if (turns === 1) {
      for (let y = 0; y < h; y++) { const row = y * w, col = W - 1 - y; for (let x = 0; x < w; x++) o[x * W + col] = s[row + x]; }
    } else if (turns === 2) {
      const last = W * H - 1;
      for (let i = 0; i <= last; i++) o[last - i] = s[i];
    } else {
      for (let y = 0; y < h; y++) { const row = y * w; for (let x = 0; x < w; x++) o[(H - 1 - x) * W + y] = s[row + x]; }
    }
    return { data: new Uint8ClampedArray(o.buffer), w: W, h: H };
  }

  // Empreinte : encre par case (24 x 32), une fois retirée la répartition générale.
  const SW = 24, SH = 32;
  function signature(rgba, w, h, quad) {
    const im = warp(rgba, w, h, quad, 256), o = new Float32Array(SW * SH), data = im.data, iw = im.w, ih = im.h;
    for (let r = 0; r < SH; r++) {
      const y0 = Math.floor(r * ih / SH), y1 = Math.floor((r + 1) * ih / SH);
      for (let c = 0; c < SW; c++) {
        const x0 = Math.floor(c * iw / SW), x1 = Math.floor((c + 1) * iw / SW);
        let sum = 0, n = 0;
        for (let y = y0; y < y1; y++) { const row = y * iw; for (let x = x0; x < x1; x++) { sum += data[((row + x) << 2) + 1]; n++; } }
        o[r * SW + c] = n ? sum / n : 0;
      }
    }
    const out = new Array(SW * SH);
    for (let r = 0; r < SH; r++) {
      const y0 = r > 3 ? r - 3 : 0, y1 = r + 3 < SH ? r + 3 : SH - 1;
      for (let c = 0; c < SW; c++) {
        const x0 = c > 3 ? c - 3 : 0, x1 = c + 3 < SW ? c + 3 : SW - 1;
        let sum = 0, n = 0;
        for (let y = y0; y <= y1; y++) { const row = y * SW; for (let x = x0; x <= x1; x++) { sum += o[row + x]; n++; } }
        out[r * SW + c] = o[r * SW + c] - sum / n;
      }
    }
    return out;
  }
  // Meilleure ressemblance en tolérant un petit décalage, car le contour bouge un peu d'une image à l'autre.
  function alike(a, b) {
    let sa = 0, sb = 0;
    for (let i = 0; i < a.length; i++) { sa += a[i] * a[i]; sb += b[i] * b[i]; }
    const blankA = Math.sqrt(sa / a.length) < 2, blankB = Math.sqrt(sb / b.length) < 2;
    if (blankA || blankB) return blankA && blankB ? 1 : 0;
    let best = -1;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      let ab = 0, aa = 1e-6, bb = 1e-6;
      for (let r = 3; r < SH - 3; r++) {
        const ra = r * SW, rb = (r + dy) * SW + dx;
        for (let c = 3; c < SW - 3; c++) { const x = a[ra + c], y = b[rb + c]; ab += x * y; aa += x * x; bb += y * y; }
      }
      const sc = ab / Math.sqrt(aa * bb);
      if (sc > best) best = sc;
    }
    return best;
  }

  // Netteté : renforce les traits, sans toucher au grain du papier. Uint8Array = 4× moins de RAM.
  function sharpen(im, amount) {
    const { data, w, h } = im, len = w * h, out = new Uint8ClampedArray(data), L = new Uint8Array(len);
    for (let i = 0, j = 0; i < len; i++, j += 4) L[i] = (data[j] * 77 + data[j + 1] * 151 + data[j + 2] * 28) >> 8;
    for (let y = 1; y < h - 1; y++) {
      const row = y * w, rM = row - w, rP = row + w;
      for (let x = 1; x < w - 1; x++) {
        const p = row + x;
        const m = (L[rM + x - 1] + L[rM + x + 1] + L[rP + x - 1] + L[rP + x + 1] +
          ((L[rM + x] + L[rP + x] + L[p - 1] + L[p + 1]) << 1) + (L[p] << 2)) * 0.0625;
        let d = L[p] - m; if (d > -3 && d < 3) continue;
        d *= amount; const i = p << 2;
        out[i] = data[i] + d; out[i + 1] = data[i + 1] + d; out[i + 2] = data[i + 2] + d;
      }
    }
    return { data: out, w, h };
  }

  // ---------- Filtres ----------
  // Carte de l'éclairage : teinte du papier dans chaque zone, lissée. Diviser par elle efface les ombres.
  function lightMap(im) {
    const { data, w, h } = im, cell = Math.max(8, Math.round(Math.max(w, h) / 64));
    const gw = Math.ceil(w / cell), gh = Math.ceil(h / cell), map = new Float32Array(gw * gh * 3);
    const h0 = new Uint32Array(64), h1 = new Uint32Array(64), h2 = new Uint32Array(64), step = cell > 24 ? 2 : 1;
    for (let gy = 0; gy < gh; gy++) {
      const y0 = gy * cell, y1 = y0 + cell < h ? y0 + cell : h;
      for (let gx = 0; gx < gw; gx++) {
        const x0 = gx * cell, x1 = x0 + cell < w ? x0 + cell : w;
        h0.fill(0); h1.fill(0); h2.fill(0);
        let n = 0;
        for (let y = y0; y < y1; y += step) {
          const row = y * w;
          for (let x = x0; x < x1; x += step) {
            const i = (row + x) << 2;
            h0[data[i] >> 2]++; h1[data[i + 1] >> 2]++; h2[data[i + 2] >> 2]++; n++;
          }
        }
        const thr = n * 0.2, base = (gy * gw + gx) * 3;
        let s = 0, v = 63; for (; v > 0; v--) { s += h0[v]; if (s >= thr) break; } map[base] = v * 4 + 2;
        s = 0; v = 63; for (; v > 0; v--) { s += h1[v]; if (s >= thr) break; } map[base + 1] = v * 4 + 2;
        s = 0; v = 63; for (; v > 0; v--) { s += h2[v]; if (s >= thr) break; } map[base + 2] = v * 4 + 2;
      }
    }
    const pass = (src, mode) => {
      const o = new Float32Array(src.length);
      for (let y = 0; y < gh; y++) {
        const y0 = y > 0 ? y - 1 : 0, y1 = y + 1 < gh ? y + 1 : gh - 1;
        for (let x = 0; x < gw; x++) {
          const x0 = x > 0 ? x - 1 : 0, x1 = x + 1 < gw ? x + 1 : gw - 1, dst = (y * gw + x) * 3;
          if (mode === 0) { // max
            let a0 = 0, a1 = 0, a2 = 0;
            for (let Y = y0; Y <= y1; Y++) for (let X = x0; X <= x1; X++) {
              const p = (Y * gw + X) * 3;
              if (src[p] > a0) a0 = src[p]; if (src[p + 1] > a1) a1 = src[p + 1]; if (src[p + 2] > a2) a2 = src[p + 2];
            }
            o[dst] = a0; o[dst + 1] = a1; o[dst + 2] = a2;
          } else if (mode === 1) { // min
            let a0 = 999, a1 = 999, a2 = 999;
            for (let Y = y0; Y <= y1; Y++) for (let X = x0; X <= x1; X++) {
              const p = (Y * gw + X) * 3;
              if (src[p] < a0) a0 = src[p]; if (src[p + 1] < a1) a1 = src[p + 1]; if (src[p + 2] < a2) a2 = src[p + 2];
            }
            o[dst] = a0; o[dst + 1] = a1; o[dst + 2] = a2;
          } else { // avg
            let a0 = 0, a1 = 0, a2 = 0, n = 0;
            for (let Y = y0; Y <= y1; Y++) for (let X = x0; X <= x1; X++) {
              const p = (Y * gw + X) * 3;
              a0 += src[p]; a1 += src[p + 1]; a2 += src[p + 2]; n++;
            }
            const inv = 1 / n;
            o[dst] = a0 * inv; o[dst + 1] = a1 * inv; o[dst + 2] = a2 * inv;
          }
        }
      }
      return o;
    };
    let m = pass(pass(pass(map, 0), 1), 2);
    for (let c = 0; c < 3; c++) {
      const v = []; for (let i = c; i < m.length; i += 3) v.push(m[i]); v.sort((a, b) => a - b);
      const floor = Math.max(40, v[Math.floor(v.length * 0.8)] * 0.42);
      for (let i = c; i < m.length; i += 3) if (m[i] < floor) m[i] = floor;
    }
    return { m, gw, gh, cell };
  }

  function makeCurve(lo, hi, gamma) {
    const t = new Uint8ClampedArray(1400);
    for (let i = 0; i < 1400; i++) t[i] = 255 * Math.pow(Math.min(1, Math.max(0, (i / 1000 - lo) / (hi - lo))), gamma);
    return t;
  }
  const T_MAGIQUE = makeCurve(0.16, 0.93, 1.1);
  const T_DOUX = makeCurve(0, 1.03, 1);
  const T_GRIS = makeCurve(0.12, 0.95, 1.1);

  function flatPrep(w, lm) {
    const { gw, cell } = lm, gw1 = gw - 1;
    const x0 = new Int32Array(w), x1 = new Int32Array(w), fx = new Float32Array(w);
    for (let x = 0; x < w; x++) {
      let g0 = (x + 0.5) / cell - 0.5;
      if (g0 < 0) g0 = 0; else if (g0 > gw1) g0 = gw1;
      const a = g0 | 0;
      x0[x] = a * 3; x1[x] = (a < gw1 ? a + 1 : gw1) * 3; fx[x] = g0 - a;
    }
    return { x0, x1, fx, row: new Float32Array(gw * 3) };
  }

  function interpRow(lm, y, row) {
    const { m, gw, gh, cell } = lm, gh1 = gh - 1;
    let gy = (y + 0.5) / cell - 0.5;
    if (gy < 0) gy = 0; else if (gy > gh1) gy = gh1;
    const a = gy | 0, b = a < gh1 ? a + 1 : gh1, f = gy - a, f1 = 1 - f;
    const n = gw * 3, ra = a * n, rb = b * n;
    for (let i = 0; i < n; i++) row[i] = m[ra + i] * f1 + m[rb + i] * f;
  }

  const FILTERS = {
    original: (im) => im,
    magique(im, lm, inplace) {
      const { data, w, h } = im, out = inplace ? data : new Uint8ClampedArray(data.length);
      const map = lm || lightMap(im), { x0, x1, fx, row } = flatPrep(w, map), T = T_MAGIQUE;
      for (let y = 0; y < h; y++) {
        interpRow(map, y, row);
        const yOff = y * w * 4;
        for (let x = 0; x < w; x++) {
          const i = yOff + (x << 2), p = x0[x], q = x1[x], t = fx[x], u = 1 - t;
          const r = data[i] / (row[p] * u + row[q] * t);
          const v = data[i + 1] / (row[p + 1] * u + row[q + 1] * t);
          const b = data[i + 2] / (row[p + 2] * u + row[q + 2] * t);
          const l = r * 0.3 + v * 0.59 + b * 0.11;
          let cr = l + (r - l) * 1.25; if (cr < 0) cr = 0; else if (cr > 1.39) cr = 1.39;
          let cv = l + (v - l) * 1.25; if (cv < 0) cv = 0; else if (cv > 1.39) cv = 1.39;
          let cb = l + (b - l) * 1.25; if (cb < 0) cb = 0; else if (cb > 1.39) cb = 1.39;
          out[i] = T[(cr * 1000) | 0]; out[i + 1] = T[(cv * 1000) | 0]; out[i + 2] = T[(cb * 1000) | 0]; out[i + 3] = 255;
        }
      }
      return { data: out, w, h };
    },
    doux(im, lm, inplace) {
      const { data, w, h } = im, out = inplace ? data : new Uint8ClampedArray(data.length);
      const map = lm || lightMap(im), { x0, x1, fx, row } = flatPrep(w, map), T = T_DOUX;
      for (let y = 0; y < h; y++) {
        interpRow(map, y, row);
        const yOff = y * w * 4;
        for (let x = 0; x < w; x++) {
          const i = yOff + (x << 2), p = x0[x], q = x1[x], t = fx[x], u = 1 - t;
          let r = data[i] / (row[p] * u + row[q] * t); if (r > 1.39) r = 1.39;
          let v = data[i + 1] / (row[p + 1] * u + row[q + 1] * t); if (v > 1.39) v = 1.39;
          let b = data[i + 2] / (row[p + 2] * u + row[q + 2] * t); if (b > 1.39) b = 1.39;
          out[i] = T[(r * 1000) | 0]; out[i + 1] = T[(v * 1000) | 0]; out[i + 2] = T[(b * 1000) | 0]; out[i + 3] = 255;
        }
      }
      return { data: out, w, h };
    },
    gris(im, lm, inplace) {
      const { data, w, h } = im, out = inplace ? data : new Uint8ClampedArray(data.length);
      const map = lm || lightMap(im), { x0, x1, fx, row } = flatPrep(w, map), T = T_GRIS;
      for (let y = 0; y < h; y++) {
        interpRow(map, y, row);
        const yOff = y * w * 4;
        for (let x = 0; x < w; x++) {
          const i = yOff + (x << 2), p = x0[x], q = x1[x], t = fx[x], u = 1 - t;
          let l = (data[i] / (row[p] * u + row[q] * t)) * 0.3 +
            (data[i + 1] / (row[p + 1] * u + row[q + 1] * t)) * 0.59 +
            (data[i + 2] / (row[p + 2] * u + row[q + 2] * t)) * 0.11;
          if (l > 1.39) l = 1.39;
          const c = T[(l * 1000) | 0];
          out[i] = out[i + 1] = out[i + 2] = c; out[i + 3] = 255;
        }
      }
      return { data: out, w, h };
    },
    nb(im, lm, inplace) { // seuil local, avec image intégrale Uint32Array (2× moins de RAM que Float64Array)
      const { data, w, h } = im, L = new Uint8ClampedArray(w * h), out = inplace ? data : new Uint8ClampedArray(data.length);
      const map = lm || lightMap(im), { x0, x1, fx, row } = flatPrep(w, map);
      const w1 = w + 1, S = new Uint32Array(w1 * (h + 1));
      for (let y = 0; y < h; y++) {
        interpRow(map, y, row);
        const yOff = y * w * 4, lRow = y * w, s0 = y * w1, s1 = (y + 1) * w1;
        let acc = 0;
        for (let x = 0; x < w; x++) {
          const i = yOff + (x << 2), p = x0[x], q = x1[x], t = fx[x], u = 1 - t;
          let l = (data[i] / (row[p] * u + row[q] * t)) * 0.3 +
            (data[i + 1] / (row[p + 1] * u + row[q + 1] * t)) * 0.59 +
            (data[i + 2] / (row[p + 2] * u + row[q + 2] * t)) * 0.11;
          if (l > 1.05) l = 1.05;
          const lv = (240 * l) | 0;
          L[lRow + x] = lv;
          acc += lv;
          S[s1 + x + 1] = S[s0 + x + 1] + acc;
        }
      }
      const R = Math.max(6, Math.round(Math.max(w, h) / 90));
      for (let y = 0; y < h; y++) {
        const y0 = y > R ? y - R : 0, y1 = y + R + 1 < h ? y + R + 1 : h, dy = y1 - y0;
        const r0 = y0 * w1, r1 = y1 * w1, lRow = y * w, oRow = y * w * 4;
        for (let x = 0; x < w; x++) {
          const x0i = x > R ? x - R : 0, x1i = x + R + 1 < w ? x + R + 1 : w;
          const mean = (S[r1 + x1i] - S[r0 + x1i] - S[r1 + x0i] + S[r0 + x0i]) / ((x1i - x0i) * dy);
          let T = mean * 0.86; if (T > 205) T = 205; if (T < 95) T = 95;
          const c = (L[lRow + x] - T) * 9 + 128, i = oRow + (x << 2);
          out[i] = out[i + 1] = out[i + 2] = c; out[i + 3] = 255;
        }
      }
      return { data: out, w, h };
    },
  };

  function filter(im, name, lm, inplace) {
    if (name === 'original' || !FILTERS[name]) return im;
    const sh = sharpen(im, 1.3);
    return FILTERS[name](sh, lm, true);
  }
  function filterPrepared(sh, name, lm, inplace) {
    if (name === 'original' || !FILTERS[name]) return sh;
    return FILTERS[name](sh, lm, !!inplace);
  }

  g.Engine = {
    detect, signature, alike, warp, rotate, sharpen, lightMap, homography, outSize,
    filter, filterPrepared, filters: Object.keys(FILTERS), full: FULL,
  };
  if (typeof module !== 'undefined') module.exports = g.Engine;
})(typeof self !== 'undefined' ? self : globalThis);
