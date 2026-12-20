// Petit générateur de PDF : une image JPEG par page (ou deux pour une carte recto verso).
(function (g) {
  'use strict';
  const MM = 72 / 25.4, A4 = [210 * MM, 297 * MM], n2 = (v) => v.toFixed(2);
  const hex = (s) => {
    let o = 'FEFF';
    for (let i = 0; i < s.length; i++) o += s.charCodeAt(i).toString(16).padStart(4, '0');
    return '<' + o.toUpperCase() + '>';
  };

  // images : [{ bytes: Uint8Array, w, h }] ; layout : 'a4' | 'image' | 'carte'
  function makePdf(images, { title = 'Document', layout = 'a4' } = {}) {
    const enc = new TextEncoder(), parts = [], offs = [];
    let len = 0;
    const put = (x) => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); len += b.length; };
    const obj = (n, f) => { offs[n] = len; put(n + ' 0 obj\n'); f(); put('\nendobj\n'); };
    const sheets = [];
    if (layout === 'carte') {
      for (let i = 0; i < images.length; i += 2) {
        sheets.push({ box: A4, items: images.slice(i, i + 2).map((im, k) => {
          const land = im.w >= im.h, W = (land ? 85.6 : 54) * MM, H = W * im.h / im.w; // largeur réelle d'une carte
          return { im: i + k, x: (A4[0] - W) / 2, y: A4[1] - (land ? 45 + k * 75 : 35 + k * 105) * MM - H, W, H };
        }) });
      }
    } else {
      images.forEach((im, i) => {
        const land = im.w > im.h;
        const box = layout === 'image' ? [im.w * 72 / 200, im.h * 72 / 200] : land ? [A4[1], A4[0]] : A4;
        const k = Math.min(box[0] / im.w, box[1] / im.h), W = im.w * k, H = im.h * k;
        sheets.push({ box, items: [{ im: i, x: (box[0] - W) / 2, y: (box[1] - H) / 2, W, H }] });
      });
    }
    const pg = (i) => 4 + i * 2, img = (i) => 4 + sheets.length * 2 + i, total = 4 + sheets.length * 2 + images.length;
    put('%PDF-1.4\n');
    put(new Uint8Array([37, 226, 227, 207, 211, 10]));
    obj(1, () => put('<< /Type /Catalog /Pages 2 0 R >>'));
    obj(2, () => put(`<< /Type /Pages /Count ${sheets.length} /Kids [${sheets.map((_, i) => pg(i) + ' 0 R').join(' ')}] >>`));
    obj(3, () => put(`<< /Title ${hex(title)} /Producer (Momo Scan) >>`));
    sheets.forEach((s, i) => {
      const body = s.items.map((t) => `q ${n2(t.W)} 0 0 ${n2(t.H)} ${n2(t.x)} ${n2(t.y)} cm /I${t.im} Do Q`).join('\n');
      const res = s.items.map((t) => `/I${t.im} ${img(t.im)} 0 R`).join(' ');
      obj(pg(i), () => put(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${n2(s.box[0])} ${n2(s.box[1])}] /Resources << /XObject << ${res} >> >> /Contents ${pg(i) + 1} 0 R >>`));
      obj(pg(i) + 1, () => put(`<< /Length ${body.length} >>\nstream\n${body}\nendstream`));
    });
    images.forEach((im, i) => obj(img(i), () => {
      put(`<< /Type /XObject /Subtype /Image /Width ${im.w} /Height ${im.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${im.bytes.length} >>\nstream\n`);
      put(im.bytes);
      put('\nendstream');
    }));
    const xref = len;
    put(`xref\n0 ${total}\n0000000000 65535 f \n`);
    for (let i = 1; i < total; i++) put(String(offs[i]).padStart(10, '0') + ' 00000 n \n');
    put(`trailer\n<< /Size ${total} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    return parts;
  }
  g.makePdf = makePdf;
  if (typeof module !== 'undefined') module.exports = makePdf;
})(typeof self !== 'undefined' ? self : globalThis);
