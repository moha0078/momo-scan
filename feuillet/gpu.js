// Accélération WebGL2 (warp, netteté, filtres, rotation) sur OffscreenCanvas.
// Repli automatique sur Engine (CPU) si WebGL2 est absent ou si l'image dépasse MAX_TEXTURE_SIZE.
(function (g) {
  'use strict';

  const VS = `#version 300 es
void main() {
  vec2 p = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
  gl_Position = vec4(p, 0.0, 1.0);
}`;

  const FS_WARP = `#version 300 es
precision highp float;
uniform sampler2D uSrc;
uniform vec2 uSrcSize;
uniform vec3 uM0;
uniform vec3 uM1;
uniform vec2 uM2;
out vec4 oColor;
void main() {
  float X = gl_FragCoord.x;
  float Y = gl_FragCoord.y;
  float z = 1.0 / (uM2.x * X + uM2.y * Y + 1.0);
  vec2 uv = vec2((uM0.x * X + uM0.y * Y + uM0.z) * z / uSrcSize.x,
                 (uM1.x * X + uM1.y * Y + uM1.z) * z / uSrcSize.y);
  oColor = vec4(texture(uSrc, uv).rgb, 1.0);
}`;

  const FS_COPY = `#version 300 es
precision mediump float;
uniform sampler2D uTex;
uniform vec2 uOutSize;
out vec4 oColor;
void main() {
  oColor = texture(uTex, gl_FragCoord.xy / uOutSize);
}`;

  const FS_NB_LUMA = `#version 300 es
precision highp float;
uniform sampler2D uWarped;
uniform sampler2D uLight;
uniform vec2 uTexSize;
uniform vec2 uOutSize;
uniform vec2 uLightScale;
out vec4 oColor;
const vec3 LUMA = vec3(0.3, 0.59, 0.11);
float lumAt(vec2 uv) { return dot(texture(uWarped, uv).rgb, LUMA); }
void main() {
  vec2 uv = gl_FragCoord.xy / uOutSize;
  vec2 px = 1.0 / uTexSize;
  vec3 c = texture(uWarped, uv).rgb;
  float lc = dot(c, LUMA);
  float m = (
    lumAt(uv + vec2(-px.x, -px.y)) + lumAt(uv + vec2(px.x, -px.y)) +
    lumAt(uv + vec2(-px.x,  px.y)) + lumAt(uv + vec2(px.x,  px.y)) +
    2.0 * (lumAt(uv + vec2(0.0, -px.y)) + lumAt(uv + vec2(0.0, px.y)) +
           lumAt(uv + vec2(-px.x, 0.0)) + lumAt(uv + vec2(px.x, 0.0))) +
    4.0 * lc
  ) * 0.0625;
  float d = lc - m;
  if (abs(d) >= 3.0 / 255.0) c = clamp(c + vec3(d * 1.3), 0.0, 1.0);
  vec3 light = max(texture(uLight, uv * uLightScale).rgb, vec3(0.05));
  float flatL = dot(c / light, LUMA);
  float lv = (240.0 / 255.0) * min(1.05, flatL);
  oColor = vec4(lv, lv, lv, 1.0);
}`;

  const FS_BOX_BLUR = `#version 300 es
precision mediump float;
uniform sampler2D uTex;
uniform vec2 uDir;
uniform vec2 uOutSize;
uniform int uRad;
out vec4 oColor;
void main() {
  vec2 uv = gl_FragCoord.xy / uOutSize;
  float sum = 0.0;
  for (int k = -32; k <= 32; k++) {
    if (k < -uRad || k > uRad) continue;
    sum += texture(uTex, uv + uDir * float(k)).r;
  }
  float v = sum / float(uRad * 2 + 1);
  oColor = vec4(v, v, v, 1.0);
}`;

  const FS_FILTER = `#version 300 es
precision highp float;
uniform sampler2D uWarped;
uniform sampler2D uLight;
uniform sampler2D uBlur;
uniform vec2 uTexSize;
uniform vec2 uOutSize;
uniform vec2 uLightScale;
uniform int uMode;
uniform int uRot;
out vec4 oColor;
const vec3 LUMA = vec3(0.3, 0.59, 0.11);
float lumAt(vec2 uv) { return dot(texture(uWarped, uv).rgb, LUMA); }
void main() {
  vec2 uOut = vec2(gl_FragCoord.x / uOutSize.x, 1.0 - gl_FragCoord.y / uOutSize.y);
  vec2 uv = uOut;
  if (uRot == 1) uv = vec2(uOut.y, 1.0 - uOut.x);
  else if (uRot == 2) uv = vec2(1.0 - uOut.x, 1.0 - uOut.y);
  else if (uRot == 3) uv = vec2(1.0 - uOut.y, uOut.x);

  vec3 c = texture(uWarped, uv).rgb;
  if (uMode == 0) {
    oColor = vec4(c, 1.0);
    return;
  }
  vec2 px = 1.0 / uTexSize;
  float lc = dot(c, LUMA);
  float m = (
    lumAt(uv + vec2(-px.x, -px.y)) + lumAt(uv + vec2(px.x, -px.y)) +
    lumAt(uv + vec2(-px.x,  px.y)) + lumAt(uv + vec2(px.x,  px.y)) +
    2.0 * (lumAt(uv + vec2(0.0, -px.y)) + lumAt(uv + vec2(0.0, px.y)) +
           lumAt(uv + vec2(-px.x, 0.0)) + lumAt(uv + vec2(px.x, 0.0))) +
    4.0 * lc
  ) * 0.0625;
  float d = lc - m;
  if (abs(d) >= 3.0 / 255.0) c = clamp(c + vec3(d * 1.3), 0.0, 1.0);

  vec3 light = max(texture(uLight, uv * uLightScale).rgb, vec3(0.05));
  vec3 fl = c / light;
  vec3 res;
  if (uMode == 1) { // magique
    float l = dot(fl, LUMA);
    vec3 sat = max(vec3(0.0), vec3(l) + (fl - vec3(l)) * 1.25);
    res = pow(clamp((sat - 0.16) / (0.93 - 0.16), 0.0, 1.0), vec3(1.1));
  } else if (uMode == 2) { // doux
    res = clamp(fl / 1.03, 0.0, 1.0);
  } else if (uMode == 3) { // gris
    float l = dot(fl, LUMA);
    float g = pow(clamp((l - 0.12) / (0.95 - 0.12), 0.0, 1.0), 1.1);
    res = vec3(g);
  } else { // nb
    float lv = (240.0 / 255.0) * min(1.05, dot(fl, LUMA));
    float mean = texture(uBlur, uv).r;
    float T = clamp(mean * 0.86, 95.0 / 255.0, 205.0 / 255.0);
    float g = clamp((lv - T) * 9.0 + 0.5, 0.0, 1.0);
    res = vec3(g);
  }
  oColor = vec4(res, 1.0);
}`;

  const MODES = { original: 0, magique: 1, doux: 2, gris: 3, nb: 4 };

  let state = null, failed = false;

  function compile(gl, type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      const err = gl.getShaderInfoLog(s);
      gl.deleteShader(s);
      throw new Error('Shader: ' + err);
    }
    return s;
  }

  function link(gl, vs, fsSrc, uniforms) {
    const fs = compile(gl, gl.FRAGMENT_SHADER, fsSrc);
    const p = gl.createProgram();
    gl.attachShader(p, vs);
    gl.attachShader(p, fs);
    gl.linkProgram(p);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      const err = gl.getProgramInfoLog(p);
      gl.deleteProgram(p);
      throw new Error('Program: ' + err);
    }
    const u = {};
    for (const name of uniforms) u[name] = gl.getUniformLocation(p, name);
    return { p, u };
  }

  function makeTex(gl) {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255]));
    return t;
  }

  function init() {
    if (failed) return null;
    if (state) return state.gl.isContextLost() ? (reset(), init()) : state;
    if (typeof OffscreenCanvas === 'undefined') { failed = true; return null; }
    try {
      const canvas = new OffscreenCanvas(1, 1);
      const gl = canvas.getContext('webgl2', {
        alpha: false, antialias: false, depth: false, stencil: false,
        preserveDrawingBuffer: true, premultipliedAlpha: false,
      });
      if (!gl) { failed = true; return null; }
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      const maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE) || 2048;
      const vs = compile(gl, gl.VERTEX_SHADER, VS);
      const progs = {
        warp: link(gl, vs, FS_WARP, ['uSrc', 'uSrcSize', 'uM0', 'uM1', 'uM2']),
        copy: link(gl, vs, FS_COPY, ['uTex', 'uOutSize']),
        nbLuma: link(gl, vs, FS_NB_LUMA, ['uWarped', 'uLight', 'uTexSize', 'uOutSize', 'uLightScale']),
        blur: link(gl, vs, FS_BOX_BLUR, ['uTex', 'uDir', 'uOutSize', 'uRad']),
        filter: link(gl, vs, FS_FILTER, ['uWarped', 'uLight', 'uBlur', 'uTexSize', 'uOutSize', 'uLightScale', 'uMode', 'uRot']),
      };
      gl.deleteShader(vs);
      const texSrc = makeTex(gl), texWarped = makeTex(gl), texSmall = makeTex(gl);
      const texLight = makeTex(gl), texBlurA = makeTex(gl), texBlurB = makeTex(gl);
      const fbo = gl.createFramebuffer();
      state = {
        canvas, gl, maxTex, progs, fbo,
        texSrc, texWarped, texSmall, texLight, texBlurA, texBlurB,
        srcKey: null, srcW: 0, srcH: 0,
        warpKey: null, wW: 0, wH: 0,
        lightKey: null, lightScaleX: 1, lightScaleY: 1,
        nbKey: null,
      };
      return state;
    } catch {
      failed = true;
      return null;
    }
  }

  function reset() {
    if (!state) return;
    try {
      const { gl } = state;
      [state.texSrc, state.texWarped, state.texSmall, state.texLight, state.texBlurA, state.texBlurB].forEach((t) => gl.deleteTexture(t));
      gl.deleteFramebuffer(state.fbo);
      Object.values(state.progs).forEach(({ p }) => gl.deleteProgram(p));
    } catch {}
    state = null;
  }

  function allocTex(gl, tex, w, h) {
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  }

  function bindFbo(gl, fbo, tex, w, h) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('FBO incomplete');
    gl.viewport(0, 0, w, h);
  }

  function ensureLightMap(s, warpKey) {
    if (warpKey && s.lightKey === warpKey) return;
    const { gl, progs, fbo, texWarped, texSmall, texLight, wW, wH } = s;
    const k = Math.min(1, 512 / Math.max(wW, wH));
    const sW = Math.max(8, Math.round(wW * k)), sH = Math.max(8, Math.round(wH * k));
    allocTex(gl, texSmall, sW, sH);
    bindFbo(gl, fbo, texSmall, sW, sH);
    gl.useProgram(progs.copy.p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texWarped);
    gl.uniform1i(progs.copy.u.uTex, 0);
    gl.uniform2f(progs.copy.u.uOutSize, sW, sH);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    const buf = new Uint8ClampedArray(sW * sH * 4);
    gl.readPixels(0, 0, sW, sH, gl.RGBA, gl.UNSIGNED_BYTE, buf);
    const lm = g.Engine.lightMap({ data: buf, w: sW, h: sH });
    const rgba = new Uint8Array(lm.gw * lm.gh * 4);
    for (let i = 0, j = 0; i < lm.m.length; i += 3, j += 4) {
      rgba[j] = Math.min(255, Math.max(1, Math.round(lm.m[i])));
      rgba[j + 1] = Math.min(255, Math.max(1, Math.round(lm.m[i + 1])));
      rgba[j + 2] = Math.min(255, Math.max(1, Math.round(lm.m[i + 2])));
      rgba[j + 3] = 255;
    }
    gl.bindTexture(gl.TEXTURE_2D, texLight);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, lm.gw, lm.gh, 0, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
    s.lightScaleX = sW / (lm.gw * lm.cell);
    s.lightScaleY = sH / (lm.gh * lm.cell);
    s.lightKey = warpKey;
  }

  function ensureNbBlur(s, warpKey) {
    if (warpKey && s.nbKey === warpKey) return;
    const { gl, progs, fbo, texWarped, texLight, texBlurA, texBlurB, wW, wH } = s;
    const scale = Math.max(W_SCALE(wW, wH), 1);
    const bW = Math.max(16, Math.round(wW / scale)), bH = Math.max(16, Math.round(wH / scale));
    const R = Math.max(6, Math.round(Math.max(wW, wH) / 90));
    const rSmall = Math.min(32, Math.max(2, Math.round(R / scale)));

    allocTex(gl, texBlurA, bW, bH);
    allocTex(gl, texBlurB, bW, bH);

    // Passe 1 : luminance corrigée à résolution réduite
    bindFbo(gl, fbo, texBlurA, bW, bH);
    gl.useProgram(progs.nbLuma.p);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texWarped); gl.uniform1i(progs.nbLuma.u.uWarped, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, texLight); gl.uniform1i(progs.nbLuma.u.uLight, 1);
    gl.uniform2f(progs.nbLuma.u.uTexSize, wW, wH);
    gl.uniform2f(progs.nbLuma.u.uOutSize, bW, bH);
    gl.uniform2f(progs.nbLuma.u.uLightScale, s.lightScaleX, s.lightScaleY);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // Passe 2 : flou boîte horizontal
    bindFbo(gl, fbo, texBlurB, bW, bH);
    gl.useProgram(progs.blur.p);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texBlurA); gl.uniform1i(progs.blur.u.uTex, 0);
    gl.uniform2f(progs.blur.u.uDir, 1 / bW, 0);
    gl.uniform2f(progs.blur.u.uOutSize, bW, bH);
    gl.uniform1i(progs.blur.u.uRad, rSmall);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // Passe 3 : flou boîte vertical -> texBlurA
    bindFbo(gl, fbo, texBlurA, bW, bH);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texBlurB); gl.uniform1i(progs.blur.u.uTex, 0);
    gl.uniform2f(progs.blur.u.uDir, 0, 1 / bH);
    gl.uniform2f(progs.blur.u.uOutSize, bW, bH);
    gl.uniform1i(progs.blur.u.uRad, rSmall);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    s.nbKey = warpKey;
  }

  const W_SCALE = (w, h) => Math.max(w, h) > 1000 ? 4 : 2;

  function render(bmp, key, quad, quadKey, filterName, rot, maxSide) {
    const s = init();
    if (!s) return null;
    const { gl, progs, fbo, maxTex } = s;
    const srcW = bmp.width, srcH = bmp.height;
    const q = quad.map((p) => ({ x: p.x * srcW, y: p.y * srcH }));
    const { W, H } = g.Engine.outSize(q, maxSide, srcW, srcH);
    if (Math.max(srcW, srcH, W, H) > maxTex) return null;

    try {
      // Upload source seulement si nouvelle image
      if (!key || s.srcKey !== key || s.srcW !== srcW || s.srcH !== srcH) {
        gl.bindTexture(gl.TEXTURE_2D, s.texSrc);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, bmp);
        s.srcKey = key || null;
        s.srcW = srcW; s.srcH = srcH;
        s.warpKey = null; s.lightKey = null; s.nbKey = null;
      }

      // Redressement (homographie) seulement si quad ou taille a changé
      const warpKey = key ? `${key}|${quadKey}|${maxSide}` : null;
      if (!warpKey || s.warpKey !== warpKey || s.wW !== W || s.wH !== H) {
        const m = g.Engine.homography(q, W, H);
        allocTex(gl, s.texWarped, W, H);
        bindFbo(gl, fbo, s.texWarped, W, H);
        gl.useProgram(progs.warp.p);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, s.texSrc); gl.uniform1i(progs.warp.u.uSrc, 0);
        gl.uniform2f(progs.warp.u.uSrcSize, srcW, srcH);
        gl.uniform3f(progs.warp.u.uM0, m[0], m[1], m[2]);
        gl.uniform3f(progs.warp.u.uM1, m[3], m[4], m[5]);
        gl.uniform2f(progs.warp.u.uM2, m[6], m[7]);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        s.warpKey = warpKey; s.wW = W; s.wH = H;
        s.lightKey = null; s.nbKey = null;
      }

      const mode = MODES[filterName] !== undefined ? MODES[filterName] : 0;
      if (mode !== 0) ensureLightMap(s, warpKey);
      if (mode === 4) ensureNbBlur(s, warpKey);

      // Rendu final (netteté + filtre + rotation) sur le canvas WebGL2
      const turns = ((rot || 0) % 4 + 4) % 4;
      const outW = (turns & 1) ? H : W, outH = (turns & 1) ? W : H;
      if (s.canvas.width !== outW || s.canvas.height !== outH) {
        s.canvas.width = outW;
        s.canvas.height = outH;
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, outW, outH);
      gl.useProgram(progs.filter.p);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, s.texWarped); gl.uniform1i(progs.filter.u.uWarped, 0);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, s.texLight); gl.uniform1i(progs.filter.u.uLight, 1);
      gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, s.texBlurA); gl.uniform1i(progs.filter.u.uBlur, 2);
      gl.uniform2f(progs.filter.u.uTexSize, W, H);
      gl.uniform2f(progs.filter.u.uOutSize, outW, outH);
      gl.uniform2f(progs.filter.u.uLightScale, s.lightScaleX, s.lightScaleY);
      gl.uniform1i(progs.filter.u.uMode, mode);
      gl.uniform1i(progs.filter.u.uRot, turns);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      if (gl.getError() !== gl.NO_ERROR) throw new Error('WebGL error');
      return { canvas: s.canvas, w: outW, h: outH };
    } catch {
      reset();
      return null;
    }
  }

  function clear() {
    if (!state) return;
    state.srcKey = state.warpKey = state.lightKey = state.nbKey = null;
  }

  g.GPU = { render, clear };
})(typeof self !== 'undefined' ? self : globalThis);
