// Tout le calcul d'image se fait ici (GPU WebGL2 avec repli CPU), pour que l'écran reste fluide.
importScripts('engine.js', 'gpu.js');
// Photo lue presque entière, page finale à environ 260 points par pouce sur une feuille A4.
const SOURCE = 4032, MAX = 3000;

let bmpCache = { key: null, bmp: null };
let cpuCache = { key: null, warped: null, sharpened: null, lightMap: null };

function clearCache() {
  if (bmpCache.bmp) { try { bmpCache.bmp.close(); } catch {} }
  bmpCache = { key: null, bmp: null };
  cpuCache = { key: null, warped: null, sharpened: null, lightMap: null };
  if (self.GPU) GPU.clear();
}

async function getBitmap(blob, key) {
  if (key && bmpCache.key === key && bmpCache.bmp) return { bmp: bmpCache.bmp, owned: false };
  let bmp = await createImageBitmap(blob);
  const side = Math.max(bmp.width, bmp.height);
  if (side > SOURCE) {
    const k = SOURCE / side, w = Math.round(bmp.width * k), h = Math.round(bmp.height * k);
    const c = new OffscreenCanvas(w, h), x = c.getContext('2d');
    x.imageSmoothingQuality = 'high';
    x.drawImage(bmp, 0, 0, w, h);
    bmp.close();
    bmp = await createImageBitmap(c);
  }
  if (key) {
    if (bmpCache.bmp) { try { bmpCache.bmp.close(); } catch {} }
    bmpCache = { key, bmp };
    return { bmp, owned: false };
  }
  return { bmp, owned: true };
}

function bitmapToData(bmp, maxSide) {
  const k = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * k), h = Math.round(bmp.height * k);
  const c = new OffscreenCanvas(w, h), x = c.getContext('2d', { willReadFrequently: true });
  x.imageSmoothingQuality = 'high';
  x.drawImage(bmp, 0, 0, w, h);
  return { data: x.getImageData(0, 0, w, h).data, w, h };
}

function canvasOf(im) {
  const c = new OffscreenCanvas(im.w, im.h);
  c.getContext('2d').putImageData(new ImageData(im.data, im.w, im.h), 0, 0);
  return c;
}

const jpeg = (c, quality) => c.convertToBlob({ type: 'image/jpeg', quality });
const quadStr = (q) => q.map((p) => p.x.toFixed(4) + ',' + p.y.toFixed(4)).join(';');

async function makeThumb(srcCanvas, w, h) {
  const k = Math.min(1, 1200 / Math.max(w, h));
  const t = new OffscreenCanvas(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k)));
  const x = t.getContext('2d');
  x.imageSmoothingQuality = 'high';
  x.drawImage(srcCanvas, 0, 0, t.width, t.height);
  return jpeg(t, 0.86);
}

function runCpuFilter(bmp, key, quad, qKey, filter, rot, maxSide) {
  const wKey = key ? `${key}|${qKey}|${maxSide}` : null;
  let warped;
  if (wKey && cpuCache.key === wKey && cpuCache.warped) {
    warped = cpuCache.warped;
  } else {
    const src = bitmapToData(bmp, maxSide < MAX ? Math.round(maxSide * 1.3) : SOURCE);
    warped = Engine.warp(src.data, src.w, src.h, quad, maxSide);
    if (wKey) cpuCache = { key: wKey, warped, sharpened: null, lightMap: null };
  }
  let filtered;
  if (filter === 'original' || !Engine.filters.includes(filter)) {
    filtered = warped;
  } else if (wKey && cpuCache.key === wKey) {
    if (!cpuCache.sharpened) cpuCache.sharpened = Engine.sharpen(warped, 1.3);
    if (!cpuCache.lightMap) cpuCache.lightMap = Engine.lightMap(cpuCache.sharpened);
    filtered = Engine.filterPrepared(cpuCache.sharpened, filter, cpuCache.lightMap, false);
  } else {
    filtered = Engine.filter(warped, filter);
  }
  const im = Engine.rotate(filtered, rot || 0);
  return { canvas: canvasOf(im), w: im.w, h: im.h };
}

function drawTo2d(srcCanvas, w, h) {
  const c = new OffscreenCanvas(w, h);
  c.getContext('2d').drawImage(srcCanvas, 0, 0, w, h);
  return c;
}

const OPS = {
  clearCache() { clearCache(); return true; },
  live({ data, w, h, taken }) {
    const r = Engine.detect(data, w, h, { precise: false });
    if (r.found) { r.sig = Engine.signature(data, w, h, r.quad); if (taken) r.same = Engine.alike(r.sig, taken); }
    return r;
  },
  async detect({ blob, key }) {
    const { bmp, owned } = await getBitmap(blob, key);
    try {
      const im = bitmapToData(bmp, 1600);
      return Engine.detect(im.data, im.w, im.h);
    } finally { if (owned) bmp.close(); }
  },
  async process({ blob, key, quad, filter, rot, max, skipThumb }) {
    const { bmp, owned } = await getBitmap(blob, key);
    try {
      const maxSide = max || MAX, qKey = quadStr(quad);
      let c, w, h;
      const gRes = self.GPU ? GPU.render(bmp, key, quad, qKey, filter, rot || 0, maxSide) : null;
      if (gRes) {
        w = gRes.w; h = gRes.h;
        c = drawTo2d(gRes.canvas, w, h);
      } else {
        const res = runCpuFilter(bmp, key, quad, qKey, filter, rot || 0, maxSide);
        c = res.canvas; w = res.w; h = res.h;
      }
      const out = await jpeg(c, 0.88);
      const thumb = skipThumb ? null : await makeThumb(c, w, h);
      return { out, thumb, w, h };
    } finally { if (owned) bmp.close(); }
  },
  async rotateFast({ blob, turns }) {
    const t = ((turns || 1) % 4 + 4) % 4;
    const bmp = await createImageBitmap(blob);
    try {
      const W = (t & 1) ? bmp.height : bmp.width, H = (t & 1) ? bmp.width : bmp.height;
      const c = new OffscreenCanvas(W, H), x = c.getContext('2d');
      x.translate(W / 2, H / 2);
      x.rotate(t * Math.PI / 2);
      x.drawImage(bmp, -bmp.width / 2, -bmp.height / 2);
      const out = await jpeg(c, 0.90);
      const thumb = await makeThumb(c, W, H);
      return { out, thumb, w: W, h: H };
    } finally { bmp.close(); }
  },
  async previews({ blob, key, quad, rot }) {
    const { bmp, owned } = await getBitmap(blob, key);
    try {
      const qKey = quadStr(quad), o = {};
      let usedGpu = false;
      if (self.GPU) {
        for (const f of Engine.filters) {
          const gRes = GPU.render(bmp, key, quad, qKey, f, rot || 0, 260);
          if (!gRes) { usedGpu = false; break; }
          usedGpu = true;
          o[f] = await jpeg(drawTo2d(gRes.canvas, gRes.w, gRes.h), 0.8);
        }
      }
      if (!usedGpu) {
        const src = bitmapToData(bmp, 700);
        const warped = Engine.warp(src.data, src.w, src.h, quad, 260);
        const sh = Engine.sharpen(warped, 1.3);
        const lm = Engine.lightMap(sh);
        for (const f of Engine.filters) {
          const fl = f === 'original' ? warped : Engine.filterPrepared(sh, f, lm, false);
          o[f] = await jpeg(canvasOf(Engine.rotate(fl, rot || 0)), 0.8);
        }
      }
      return o;
    } finally { if (owned) bmp.close(); }
  },
};

onmessage = async ({ data: { id, op, arg } }) => {
  try { postMessage({ id, ok: await OPS[op](arg) }); }
  catch (e) { postMessage({ id, err: String((e && e.message) || e) }); }
};
