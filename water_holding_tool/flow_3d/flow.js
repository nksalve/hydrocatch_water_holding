/* CutSheetRX — Flow view: 3D field with simulated rain.
   Loaded only when the Flow button is pressed. Self-contained: it adds its own
   overlay, styles and 3D engine, and removes them all on close.
   v3: water physics on the graphics card (falls back to the simple model), flow-following
   water, storm sky, outlet flow labels, tap-to-ride, and clip recording. */
(function () {
  "use strict";
  if (window.FlowView) return;

  var THREE_URL = "./three.min.js";
  var ORBIT_URL = "./OrbitControls.js";
  var IN = 0.0254, FT = 0.3048, ACRE = 4046.8564224;

  function loadScript(src) {
    return new Promise(function (res, rej) {
      if (document.querySelector('script[data-flow-src="' + src + '"]')) return res();
      var s = document.createElement("script"); s.src = src; s.async = false; s.dataset.flowSrc = src;
      s.onload = res; s.onerror = function () { rej(new Error("Couldn't load " + src)); };
      document.head.appendChild(s);
    });
  }
  function loadEngine() {
    if (window.THREE && window.THREE.OrbitControls) return Promise.resolve();
    return loadScript(THREE_URL).then(function () { return loadScript(ORBIT_URL); });
  }

  var CSS = `
  .fv { position: fixed; inset: 0; z-index: 5000; background: #0e1411; color: var(--ink, #1d211e); font-family: var(--sans, system-ui, sans-serif); }
  .fv canvas.fv-gl { position: absolute; inset: 0; width: 100%; height: 100%; display: block; touch-action: none; }
  .fv-top { position: absolute; top: calc(10px + env(safe-area-inset-top, 0px)); left: 12px; right: 12px; display: flex; justify-content: space-between; gap: 8px; pointer-events: none; }
  .fv-top > * { pointer-events: auto; }
  .fv-back, .fv-chip { background: var(--panel, #f5f5f1); color: var(--ink, #1d211e); border: 1px solid var(--rule, #d3d6cd); border-radius: 8px; box-shadow: 0 4px 14px rgba(0,0,0,.35); }
  .fv-back { display: flex; align-items: center; gap: 6px; padding: 8px 12px; font: 600 13px var(--sans, system-ui); cursor: pointer; }
  .fv-back svg { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 2.4; stroke-linecap: round; stroke-linejoin: round; }
  .fv-chip { padding: 7px 11px; font: 12px var(--mono, ui-monospace, monospace); font-variant-numeric: tabular-nums; text-align: right; line-height: 1.45; }
  .fv-chip b { font-weight: 600; color: #1e73ff; }
  .fv-panel { position: absolute; left: 12px; bottom: calc(12px + env(safe-area-inset-bottom, 0px)); width: 300px; max-height: calc(100% - 90px); overflow-y: auto; box-sizing: border-box;
    background: var(--panel, #f5f5f1); border: 1px solid var(--rule, #d3d6cd); border-radius: 10px; box-shadow: 0 6px 24px rgba(0,0,0,.4); padding: 12px 14px; display: grid; gap: 11px; }
  .fv-row { display: flex; gap: 6px; align-items: center; }
  .fv-play { flex: 1; display: flex; align-items: center; justify-content: center; gap: 7px; padding: 10px 8px; border-radius: 6px; border: 0; background: #1e73ff; color: #fff; font: 700 14px var(--sans, system-ui); cursor: pointer; white-space: nowrap; min-width: 0; }
  .fv-play svg { width: 16px; height: 16px; fill: currentColor; }
  .fv-btn { padding: 9px 12px; border-radius: 6px; border: 1px solid var(--rule, #d3d6cd); background: var(--field, #fff); color: var(--ink, #1d211e); font: 600 13px var(--sans, system-ui); cursor: pointer; }
  .fv-cap { font: 600 10.5px var(--sans, system-ui); text-transform: uppercase; letter-spacing: .07em; color: var(--muted, #59615a); margin: 0; }
  .fv-sl { display: grid; grid-template-columns: 1fr auto; gap: 2px 10px; align-items: center; font-size: 12.5px; }
  .fv-sl output { font: 12px var(--mono, monospace); color: var(--muted, #59615a); }
  .fv-sl input { grid-column: 1 / -1; width: 100%; margin: 0; accent-color: #1e73ff; }
  .fv-seg { display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; border: 1px solid var(--rule, #d3d6cd); border-radius: 6px; overflow: hidden; }
  .fv-seg button { border: 0; padding: 7px 4px; background: var(--field, #fff); color: var(--ink, #1d211e); font: 600 12px var(--sans, system-ui); cursor: pointer; }
  .fv-seg button + button { border-left: 1px solid var(--rule, #d3d6cd); }
  .fv-seg button[aria-pressed="true"] { background: #1e73ff; color: #fff; }
  .fv-seg button:disabled { opacity: .4; cursor: default; }
  .fv-time { height: 4px; border-radius: 2px; background: var(--rule, #d3d6cd); overflow: hidden; }
  .fv-time span { display: block; height: 100%; width: 0; background: #1e73ff; }
  .fv-more { display: grid; gap: 11px; }
  .fv-hide { justify-self: start; background: none; border: 0; padding: 0; color: var(--muted, #59615a); font: 600 12px var(--sans, system-ui); cursor: pointer; }
  .fv-min .fv-more { display: none; }
  .fv-ico { display: flex; align-items: center; justify-content: center; width: 37px; padding: 0; height: 38px; flex: none; }
  .fv-ico svg { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
  .fv-ico[hidden] { display: none; }
  .fv-ico[aria-expanded="true"] { border-color: #1e73ff; color: #1e73ff; }
  .fv-rec svg { fill: #d92c2c; stroke: none; }
  .fv-rec.on { border-color: #d92c2c; }
  .fv-rec.on svg { animation: fvPulse 1s ease-in-out infinite; }
  .fv-rec.ready { border-color: #1e73ff; color: #1e73ff; }
  .fv-rec.ready svg { fill: none; stroke: currentColor; }
  @keyframes fvPulse { 50% { opacity: .35; } }
  .fv-info { width: 22px; height: 22px; flex: none; padding: 0; border-radius: 50%; border: 1.5px solid var(--muted, #59615a); background: none; color: var(--muted, #59615a); font: italic 700 12px Georgia, serif; cursor: pointer; }
  .fv-tip { font-size: 12px; line-height: 1.45; color: var(--ink, #1d211e); border-top: 1px solid var(--rule, #d3d6cd); padding-top: 8px; }
  .fv-tip p { margin: 0 0 6px; } .fv-tip p:last-child { margin: 0; color: var(--muted, #59615a); }
  .fv-det { display: grid; gap: 10px; }
  .fv-det summary { cursor: pointer; font: 600 12px var(--sans, system-ui); color: var(--muted, #59615a); }
  .fv-det[open] { display: grid; gap: 10px; }
  .fv-note { font-size: 11px; color: var(--muted, #59615a); margin: 0; }
  .fv-load { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; color: #cfe0ff; font: 600 14px var(--sans, system-ui); }
  .fv-outs { position: absolute; inset: 0; overflow: hidden; pointer-events: none; }
  .fv-out { position: absolute; left: 0; top: 0; padding: 3px 7px; border-radius: 6px; background: rgba(12,22,34,.82); color: #fff; font: 600 11.5px var(--mono, ui-monospace, monospace);
    font-variant-numeric: tabular-nums; white-space: nowrap; will-change: transform; box-shadow: 0 2px 8px rgba(0,0,0,.35); }
  .fv-out::after { content: ""; position: absolute; left: 50%; bottom: -5px; margin-left: -5px; border: 5px solid transparent; border-bottom: 0; border-top-color: rgba(12,22,34,.82); }
  @media (max-width: 640px), (pointer: coarse) and (max-width: 900px) {
    .fv-panel { left: 0; right: 0; bottom: 0; width: auto; border-radius: 14px 14px 0 0; max-height: 52%; padding-bottom: calc(12px + env(safe-area-inset-bottom, 0px)); }
    .fv-btn, .fv-seg button { font-size: 14px; }
  }`;

  function el(html) { var d = document.createElement("div"); d.innerHTML = html.trim(); return d.firstChild; }

  // ---------------- build a coarser grid for the simulation ----------------
  function prepare(src, maxDim) {
    var W = src.W, H = src.H, f = Math.max(1, Math.ceil(Math.max(W, H) / (maxDim || 200)));
    var w = Math.floor(W / f), h = Math.floor(H / f), n = w * h;
    var zEx = new Float32Array(n), zDe = new Float32Array(n), mask = new Uint8Array(n);
    for (var j = 0; j < h; j++) for (var i = 0; i < w; i++) {
      var se = 0, sd = 0, ne = 0, nd = 0, ins = 0, cnt = 0;
      for (var b = 0; b < f; b++) for (var a = 0; a < f; a++) {
        var k = (j * f + b) * W + (i * f + a), e = src.ex[k];
        cnt++;
        if (e === e) { se += e; ne++; }
        if (src.sec[k] >= 0) { ins++; var d = src.design[k]; if (d === d) { sd += d; nd++; } }
      }
      var c = j * w + i;
      zEx[c] = ne ? se / ne : NaN;
      zDe[c] = nd ? sd / nd : zEx[c];
      mask[c] = ins * 2 >= cnt ? 1 : 0;
    }
    // fill any holes so the mesh is solid
    for (var pass = 0; pass < 4; pass++) for (var c2 = 0; c2 < n; c2++) {
      if (zEx[c2] === zEx[c2]) continue;
      var x = c2 % w, y = (c2 / w) | 0, s = 0, m = 0;
      [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (o) {
        var xx = x + o[0], yy = y + o[1]; if (xx < 0 || yy < 0 || xx >= w || yy >= h) return;
        var v = zEx[yy * w + xx]; if (v === v) { s += v; m++; }
      });
      if (m) { zEx[c2] = s / m; if (!(zDe[c2] === zDe[c2])) zDe[c2] = zEx[c2]; }
    }
    for (c2 = 0; c2 < n; c2++) { if (!(zEx[c2] === zEx[c2])) zEx[c2] = 0; if (!(zDe[c2] === zDe[c2])) zDe[c2] = zEx[c2]; if (!mask[c2]) zDe[c2] = zEx[c2]; }

    // Smooth terrain surface (Laplacian filter) to eliminate 30m grid terracing and create a silky-smooth 3D mesh
    var smEx = new Float32Array(n);
    for (var pass = 0; pass < 2; pass++) {
      for (var sy = 0; sy < h; sy++) {
        for (var sx = 0; sx < w; sx++) {
          var ci = sy * w + sx;
          var val = zEx[ci] * 4;
          var div = 4;
          if (sx > 0) { val += zEx[ci - 1]; div++; }
          if (sx < w - 1) { val += zEx[ci + 1]; div++; }
          if (sy > 0) { val += zEx[ci - w]; div++; }
          if (sy < h - 1) { val += zEx[ci + w]; div++; }
          smEx[ci] = val / div;
        }
      }
      zEx.set(smEx);
    }
    if (!src.hasDesign) {
      zDe.set(zEx);
    }
    var lo = Infinity, hi = -Infinity, acres = 0;
    for (c2 = 0; c2 < n; c2++) if (mask[c2]) { lo = Math.min(lo, zEx[c2], zDe[c2]); hi = Math.max(hi, zEx[c2], zDe[c2]); acres++; }
    var dx = src.cell * f;
    var box = null;
    if (src.minX !== undefined) {   // web-mercator box from the first to the last cell centre, for the satellite photo
      var step = f * src.cm;
      box = [src.minX + step / 2, src.maxY - (h - 0.5) * step, src.minX + (w - 0.5) * step, src.maxY - step / 2];
    }
    return { w: w, h: h, n: n, dx: dx, zEx: zEx, zDe: zDe, mask: mask, lo: lo, hi: hi, acres: acres * dx * dx / ACRE, hasDesign: !!src.hasDesign, box: box };
  }

  function simStats(S) {
    var G = S.G, A = G.dx * G.dx, vol = 0, wet = 0, deep = 0, out = 0;
    for (var i = 0; i < S.n; i++) {
      if (G.mask[i]) { var d = S.depth[i]; vol += d * A; if (d > 0.0254) wet++; if (d > deep) deep = d; }
      else out += S.outCell[i] * A;
    }
    var fieldA = G.acres * ACRE;
    return { onField: vol / fieldA / IN, out: out / fieldA / IN, rain: S.rainFell / IN, wetAc: wet * A / ACRE, deepFt: deep / FT };
  }

  // ---------------- fallback model: simple routing (Manning flow between cells), on the processor ----------------
  function CpuSim(G) {
    this.G = G; this.n = G.n; this.kind = "cpu";
    this.depth = new Float32Array(G.n);
    this.outCell = new Float32Array(G.n);   // depth of water that has left through each cell outside the field
    this.fe = new Float32Array(G.n);  // volume moved east this step (m3), signed
    this.fs = new Float32Array(G.n);  // volume moved south this step
    this.vx = new Float32Array(G.n); this.vy = new Float32Array(G.n);
    this.z = G.zEx; this.reset();
  }
  CpuSim.prototype.setSurface = function (z) { this.z = z; };
  CpuSim.prototype.reset = function () {
    this.depth.fill(0); this.vx.fill(0); this.vy.fill(0); this.outCell.fill(0);
    this.t = 0; this.rainFell = 0; this.dt = 2; this.maxV = 0.1;
  };
  CpuSim.prototype.advance = function (P, target, spd) {
    var steps = 0, budget = performance.now() + (spd > 1000 ? 38 : 22);
    while (this.t < target && steps < 1500 && performance.now() < budget) { this.step(P); steps++; }
  };
  CpuSim.prototype.step = function (P) {
    var G = this.G, w = G.w, h = G.h, dx = G.dx, A = dx * dx, z = this.z, d = this.depth, fe = this.fe, fs = this.fs, mask = G.mask;
    var fast = P.speed > 1000, dt = Math.max(0.5, Math.min(fast ? 40 : 15, (fast ? 0.9 : 0.4) * dx / Math.max(0.05, this.maxV)));
    var raining = this.t < P.stormSec, rain = raining ? P.rainIn * IN / 3600 * dt : 0, soak = P.soakIn * IN / 3600 * dt;
    var nMan = 0.035, maxV = 0, i, x, y;
    for (i = 0; i < this.n; i++) {
      if (!mask[i]) continue;
      d[i] += rain;
      if (d[i] > 0 && soak) d[i] -= Math.min(d[i], soak);
    }
    if (raining) this.rainFell += rain;
    fe.fill(0); fs.fill(0);
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) {
      i = y * w + x;
      if (x < w - 1) fe[i] = pair(i, i + 1);
      if (y < h - 1) fs[i] = pair(i, i + w);
    }
    function pair(a, b) {
      var Ha = z[a] + d[a], Hb = z[b] + d[b], dH = Ha - Hb;
      if (dH === 0) return 0;
      var hf = Math.max(Ha, Hb) - Math.max(z[a], z[b]);
      if (hf <= 1e-5) return 0;
      var up = dH > 0 ? a : b, S = Math.abs(dH) / dx;
      var v = Math.min(3, Math.pow(hf, 2 / 3) * Math.sqrt(S) / nMan);
      if (v > maxV) maxV = v;
      var vol = Math.min(v * hf * dx * dt, d[up] * A * 0.2, Math.abs(dH) * A * 0.25);   // never overshoot level
      return dH > 0 ? vol : -vol;
    }
    for (i = 0; i < this.n; i++) {
      var o = fe[i]; if (o) { d[i] -= o / A; d[i + 1] += o / A; }
      o = fs[i]; if (o) { d[i] -= o / A; d[i + w] += o / A; }
    }
    for (i = 0; i < this.n; i++) {
      x = i % w;
      var east = fe[i] + (x > 0 ? fe[i - 1] : 0), south = fs[i] + (i >= w ? fs[i - w] : 0), hh = Math.max(d[i], 0.002);
      this.vx[i] = east / 2 / (hh * dx * dt); this.vy[i] = south / 2 / (hh * dx * dt);
      if (!mask[i]) { if (d[i] > 0) this.outCell[i] += d[i]; d[i] = 0; }   // left the field
      else if (d[i] < 0) d[i] = 0;
    }
    this.maxV = maxV; this.t += dt; this.dt = dt;
  };
  CpuSim.prototype.stats = function () { return simStats(this); };
  CpuSim.prototype.dispose = function () {};

  // ---------------- main model: shallow water with momentum, stepped on the graphics card ----------------
  // Each cell keeps its depth and the flow across its east and south edges, so water speeds up, backs up
  // behind high ground, overtops it and spreads. (Local-inertial scheme, Bates et al. 2010.)
  var SIM_VERT = "in vec3 position;\nvoid main() { gl_Position = vec4(position.xy, 0.0, 1.0); }";
  var SIM_FRAG = [
    "precision highp float; precision highp sampler2D;",
    "uniform sampler2D uS, uT; uniform float uDt, uDx, uRain, uSoak, uReset; uniform ivec2 uSize;",
    "out vec4 o;",
    "const float G = 9.81, N2 = 0.035 * 0.035;",
    "float face(float q, float za, float da, float zb, float db) {",   // new flow from cell a to cell b (m2/s)
    "  float ea = za + da, eb = zb + db, hf = max(ea, eb) - max(za, zb);",
    "  if (hf <= 1e-4) return 0.0;",
    "  float qn = (q - G * hf * uDt * (eb - ea) / uDx) / (1.0 + G * uDt * N2 * abs(q) / pow(hf, 7.0 / 3.0));",
    "  float qmax = hf * min(sqrt(G * hf), 3.0);",                    // no faster than the wave speed
    "  qn = clamp(qn, -qmax, qmax);",
    "  float lim = (qn > 0.0 ? da : db) * uDx / (4.0 * uDt);",        // a cell can never give away more than it holds
    "  return clamp(qn, -lim, lim);",
    "}",
    "void main() {",
    "  if (uReset > 0.5) { o = vec4(0.0); return; }",
    "  ivec2 c = ivec2(gl_FragCoord.xy);",
    "  vec4 s = texelFetch(uS, c, 0); vec2 t = texelFetch(uT, c, 0).xy;",
    "  float qE = 0.0, qS = 0.0, qW = 0.0, qN = 0.0;",
    "  if (c.x < uSize.x - 1) { ivec2 e = c + ivec2(1, 0); qE = face(s.y, t.x, s.x, texelFetch(uT, e, 0).x, texelFetch(uS, e, 0).x); }",
    "  if (c.y < uSize.y - 1) { ivec2 e = c + ivec2(0, 1); qS = face(s.z, t.x, s.x, texelFetch(uT, e, 0).x, texelFetch(uS, e, 0).x); }",
    "  if (c.x > 0) { ivec2 e = c - ivec2(1, 0); vec4 a = texelFetch(uS, e, 0); qW = face(a.y, texelFetch(uT, e, 0).x, a.x, t.x, s.x); }",
    "  if (c.y > 0) { ivec2 e = c - ivec2(0, 1); vec4 a = texelFetch(uS, e, 0); qN = face(a.z, texelFetch(uT, e, 0).x, a.x, t.x, s.x); }",
    "  float d = s.x + (qW - qE + qN - qS) * uDt / uDx, gone = s.w;",
    "  if (t.y > 0.5) { d += uRain; d = max(0.0, d - min(max(d, 0.0), uSoak)); }",
    "  else { gone += max(d, 0.0); d = 0.0; }",                        // outside the field: the water has left
    "  o = vec4(d, qE, qS, gone);",
    "}"].join("\n");

  function GpuSim(G, renderer, THREE) {
    this.G = G; this.n = G.n; this.kind = "gpu"; this.r = renderer; this.T = THREE;
    this.depth = new Float32Array(G.n); this.outCell = new Float32Array(G.n);
    this.vx = new Float32Array(G.n); this.vy = new Float32Array(G.n);
    this.buf = new Float32Array(G.n * 4);
    var opt = { type: THREE.FloatType, format: THREE.RGBAFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false, stencilBuffer: false, generateMipmaps: false };
    this.a = new THREE.WebGLRenderTarget(G.w, G.h, opt); this.b = new THREE.WebGLRenderTarget(G.w, G.h, opt);
    this.tData = new Float32Array(G.n * 4);
    this.tTex = new THREE.DataTexture(this.tData, G.w, G.h, THREE.RGBAFormat, THREE.FloatType);
    this.mat = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: SIM_VERT, fragmentShader: SIM_FRAG, depthTest: false, depthWrite: false,
      uniforms: { uS: { value: null }, uT: { value: this.tTex }, uDt: { value: 1 }, uDx: { value: G.dx }, uRain: { value: 0 }, uSoak: { value: 0 }, uReset: { value: 0 }, uSize: { value: [G.w, G.h] } } });
    this.scene = new THREE.Scene(); this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat); this.quad.frustumCulled = false; this.scene.add(this.quad);
    this.z = G.zEx; this.setSurface(G.zEx); this.reset();
  }
  GpuSim.prototype.setSurface = function (z) {
    this.z = z; var G = this.G, t = this.tData;
    for (var i = 0; i < this.n; i++) { t[i * 4] = z[i] - G.lo; t[i * 4 + 1] = G.mask[i]; }
    this.tTex.needsUpdate = true;
  };
  GpuSim.prototype.pass = function () {
    var u = this.mat.uniforms; u.uS.value = this.a.texture;
    this.r.setRenderTarget(this.b); this.r.render(this.scene, this.cam);
    var s = this.a; this.a = this.b; this.b = s;
  };
  GpuSim.prototype.reset = function () {
    var u = this.mat.uniforms; u.uReset.value = 1; this.pass(); this.pass(); u.uReset.value = 0;
    this.r.setRenderTarget(null);
    this.depth.fill(0); this.vx.fill(0); this.vy.fill(0); this.outCell.fill(0);
    this.t = 0; this.rainFell = 0; this.hmax = 0; this.broken = false;
  };
  GpuSim.prototype.advance = function (P, target, spd, cap) {
    var u = this.mat.uniforms, dx = this.G.dx;
    var dt = Math.max(0.2, Math.min(6, 0.45 * dx / Math.sqrt(9.81 * (this.hmax * 1.3 + 0.01))));   // stay inside the wave-speed limit
    var n = 0; u.uDt.value = dt; u.uSoak.value = P.soakIn * IN / 3600 * dt;
    while (this.t < target && n < cap) {
      var raining = this.t < P.stormSec, rain = raining ? P.rainIn * IN / 3600 * dt : 0;
      u.uRain.value = rain; this.pass();
      this.t += dt; if (raining) this.rainFell += rain; n++;
    }
    this.r.setRenderTarget(null);
    if (n) this.read();
  };
  GpuSim.prototype.read = function () {
    var G = this.G, w = G.w, n = this.n, b = this.buf, d = this.depth, hm = 0, bad = false;
    this.r.readRenderTargetPixels(this.a, 0, 0, G.w, G.h, b);
    for (var i = 0; i < n; i++) {
      var v = b[i * 4];
      if (!(v >= 0 && v < 100)) { bad = true; v = 0; }
      d[i] = v; this.outCell[i] = b[i * 4 + 3];
      if (v > hm && G.mask[i]) hm = v;
    }
    for (i = 0; i < n; i++) {
      var hh = Math.max(d[i], 0.002);
      this.vx[i] = (b[i * 4 + 1] + (i % w > 0 ? b[i * 4 - 3] : 0)) / 2 / hh;
      this.vy[i] = (b[i * 4 + 2] + (i >= w ? b[(i - w) * 4 + 2] : 0)) / 2 / hh;
    }
    this.hmax = hm; if (bad) this.broken = true;
  };
  GpuSim.prototype.stats = function () { return simStats(this); };
  GpuSim.prototype.dispose = function () { this.a.dispose(); this.b.dispose(); this.tTex.dispose(); this.mat.dispose(); this.quad.geometry.dispose(); };
  // run a few steps of rain and make sure the water all comes back accounted for
  GpuSim.prototype.selfTest = function () {
    try {
      var G = this.G, P = { rainIn: 2, stormSec: 1e9, soakIn: 0 }, inField = 0, sum = 0;
      this.reset(); this.advance(P, 40, 300, 6);
      for (var i = 0; i < this.n; i++) { if (G.mask[i]) { inField++; sum += this.depth[i]; } else sum += this.outCell[i]; }
      var want = this.rainFell * inField, ok = !this.broken && want > 0 && Math.abs(sum - want) / want < 0.02;
      this.reset();
      return ok;
    } catch (e) { return false; }
  };

  // ---------------- view ----------------
  var view = null;

  function open(src) {
    if (view) close();
    var style = document.createElement("style"); style.textContent = CSS; style.id = "fvStyle"; document.head.appendChild(style);
    var root = el('<div class="fv" role="dialog" aria-label="Flow view"><div class="fv-load">Loading 3D…</div></div>');
    document.body.appendChild(root);
    view = { root: root, style: style, running: false, raf: 0 };
    loadEngine().then(function () { build(src); }).catch(function (e) {
      root.querySelector(".fv-load").innerHTML = "The 3D engine didn't load. Check your connection.<br><br><button class='fv-btn' id='fvErrBack'>Back to map</button>";
      root.querySelector("#fvErrBack").onclick = close;
    });
  }

  function build(src) {
    var THREE = window.THREE, root = view.root;
    var phone = window.matchMedia("(max-width: 640px), (pointer: coarse) and (max-width: 900px)").matches;
    root.innerHTML = "";
    var renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.domElement.className = "fv-gl";
    root.appendChild(renderer.domElement);
    // the graphics-card model needs WebGL2 with float render targets; anything else gets the simple model
    var gpuOK = renderer.capabilities.isWebGL2 && renderer.extensions.has("EXT_color_buffer_float");
    var G = prepare(src, gpuOK ? (phone ? 176 : 256) : 200);

    var canRec = !!(window.MediaRecorder && HTMLCanvasElement.prototype.captureStream);
    var ui = el(`<div>
      <div class="fv-outs" id="fvOuts"></div>
      <div class="fv-top">
        <button type="button" class="fv-back" id="fvBack"><svg viewBox="0 0 24 24"><path d="M15 6l-6 6 6 6"/></svg>Map</button>
        <div class="fv-chip" id="fvChip"></div>
      </div>
      <div class="fv-panel" id="fvPanel">
        <div class="fv-row">
          <button type="button" class="fv-play" id="fvPlay"><svg viewBox="0 0 24 24"><path d="M7 5v14l12-7z"/></svg><span>Start rain</span></button>
          <button type="button" class="fv-btn fv-ico" id="fvReset" aria-label="Reset" title="Reset"><svg viewBox="0 0 24 24"><path d="M4 12a8 8 0 1 0 2.4-5.7"/><path d="M4 4v4h4"/></svg></button>
          <button type="button" class="fv-btn fv-ico fv-rec" id="fvRec" aria-label="Record a clip" title="Record a clip"${canRec ? "" : " hidden"}><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="7"/></svg></button>
          <button type="button" class="fv-btn fv-ico" id="fvGear" aria-label="Settings" title="Settings" aria-expanded="true"><svg viewBox="0 0 24 24"><path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/></svg></button>
          <button type="button" class="fv-info" id="fvInfo" aria-label="How Flow works">i</button>
        </div>
        <div class="fv-time"><span id="fvTime"></span></div>
        <div class="fv-more">
          <div class="fv-seg" id="fvSurf"><button type="button" data-s="ex" aria-pressed="true">Existing</button><button type="button" data-s="de" aria-pressed="false">Design</button></div>
          <div class="fv-sl"><label for="fvRain">Rain</label><output id="fvRainOut"></output><input type="range" id="fvRain" min="0.25" max="4" step="0.25" value="2"></div>
          <div class="fv-sl"><label for="fvLen">Storm length</label><output id="fvLenOut"></output><input type="range" id="fvLen" min="15" max="180" step="15" value="60"></div>
          <div class="fv-sl"><label for="fvEx">Height stretch</label><output id="fvExOut"></output><input type="range" id="fvEx" min="1" max="60" step="1" value="2"></div>
          <div class="fv-seg" id="fvSpeed"><button type="button" data-v="60">Slow</button><button type="button" data-v="300" aria-pressed="true">Normal</button><button type="button" data-v="2000">Fast</button></div>
          <details class="fv-det"><summary>More</summary>
            <div class="fv-sl"><label for="fvSoak">Soaks in</label><output id="fvSoakOut"></output><input type="range" id="fvSoak" min="0" max="1.5" step="0.05" value="0.3"></div>
            <div class="fv-seg" id="fvGround"><button type="button" data-g="photo" aria-pressed="true">Satellite</button><button type="button" data-g="elev" aria-pressed="false">Elevation</button></div>
            <div class="fv-seg" id="fvEdge"><button type="button" data-e="open" aria-pressed="true">Edge drains</button><button type="button" data-e="real" aria-pressed="false">Edge holds</button></div>
          </details>
        </div>
        <div class="fv-tip" id="fvTip" hidden>
          <p>Drag to spin, pinch or scroll to zoom. <b>Tap the ground</b> to ride the water from that spot to where it leaves.</p>
          <p>Moving streaks show which way water runs; longer and brighter means faster.</p>
          <p>Labels at the edge show the <b>peak flow</b> leaving at each outlet.</p>
          <p>After the rain it keeps running until water stops leaving the field. Whatever is left is sitting in low spots with no way out but soaking in.</p>
          <p><b>Design</b> runs the same storm on your cut/fill design.</p>
          <p><b>Edge drains</b>: water can leave anywhere along your line. <b>Edge holds</b>: the ground outside your line holds it back, like a levee.</p>
          <p>A simple model for seeing where water goes, not an engineering design.</p>
        </div>
      </div></div>`);
    while (ui.firstChild) root.appendChild(ui.firstChild);
    var $ = function (id) { return root.querySelector("#" + id); };
    if (!G.hasDesign) $("fvSurf").querySelector('[data-s="de"]').disabled = true;

    // --- scene ---
    var scene = new THREE.Scene();
    var camera = new THREE.PerspectiveCamera(45, 1, 1, 1e6);
    var controls = new THREE.OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true; controls.maxPolarAngle = Math.PI * 0.49;
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.toneMapping = THREE.NoToneMapping;
    var spanM = Math.max(G.w, G.h) * G.dx;
    // overcast sky dome; also used as the reflection the water picks up
    function skyMesh(radius) {
      var g = new THREE.SphereGeometry(radius, 32, 16), pos = g.attributes.position, col = new Float32Array(pos.count * 3);
      var top = new THREE.Color(0x6f8296), mid = new THREE.Color(0xb9c4cc), low = new THREE.Color(0x8a9284), c = new THREE.Color();
      for (var k = 0; k < pos.count; k++) {
        var yy = pos.getY(k) / radius;
        if (yy > 0) c.copy(mid).lerp(top, Math.pow(yy, 0.6)); else c.copy(mid).lerp(low, Math.min(1, -yy * 4));
        col[k * 3] = c.r; col[k * 3 + 1] = c.g; col[k * 3 + 2] = c.b;
      }
      g.setAttribute("color", new THREE.BufferAttribute(col, 3));
      return new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }));
    }
    var envScene = new THREE.Scene(); envScene.add(skyMesh(100));
    var sunGlow = new THREE.Mesh(new THREE.SphereGeometry(6, 16, 8), new THREE.MeshBasicMaterial({ color: 0xfff4dc }));
    sunGlow.position.set(-55, 60, -45); envScene.add(sunGlow);
    var pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(envScene, 0.02).texture;
    var sky = skyMesh(spanM * 20); sky.renderOrder = -1; scene.add(sky);
    var fogClear = new THREE.Color(0xaeb8bf), fogStorm = new THREE.Color(0x6f787e);
    scene.fog = new THREE.Fog(0xaeb8bf, spanM * 3, spanM * 12);
    var hemi = new THREE.HemisphereLight(0xdfe8ee, 0x56604a, 0.55); scene.add(hemi);
    var sun = new THREE.DirectionalLight(0xfff2dd, 1.1); sun.position.set(-1, 1.2, -0.8); scene.add(sun);

    var w = G.w, h = G.h, dx = G.dx, P = { rainIn: 2, stormSec: 3600, soakIn: 0.3, speed: 300, ex: 2, surf: "ex", edge: "open", ground: "photo" };
    var ox = -(w - 1) * dx / 2, oz = -(h - 1) * dx / 2;
    function gridGeom() {
      var g = new THREE.PlaneGeometry((w - 1) * dx, (h - 1) * dx, w - 1, h - 1);
      g.rotateX(-Math.PI / 2);
      return g;
    }
    // terrain
    var tGeo = gridGeom(), tPos = tGeo.attributes.position, tCol = new Float32Array(G.n * 3), tBase = new Float32Array(G.n * 3), wet = new Float32Array(G.n);
    tGeo.setAttribute("color", new THREE.BufferAttribute(tCol, 3));
    var tMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });
    var terrain = new THREE.Mesh(tGeo, tMat);
    scene.add(terrain);
    var photo = null;
    if (src.photoDataUrl) {
      var qImg = new Image();
      qImg.onload = function () {
        var tex = new THREE.Texture(qImg);
        tex.needsUpdate = true;
        tex.encoding = THREE.sRGBEncoding;
        tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
        photo = tex;
        if (P.ground === "photo" && view) setSurface();
      };
      qImg.src = src.photoDataUrl;
    } else if (G.box) (function () {
      var R = 20037508.342789244, bw = G.box[2] - G.box[0], bh = G.box[3] - G.box[1];
      var z0 = Math.max(10, Math.min(19, Math.floor(Math.log2(1600 * 2 * R / (256 * Math.max(bw, bh))))));
      // step down until Esri actually has photos at that zoom (rural areas stop short of 19)
      var cx = (G.box[0] + G.box[2]) / 2, cy = (G.box[1] + G.box[3]) / 2;
      (function pick(z) {
        if (z <= 15) { build(z); return; }
        var n = Math.pow(2, z), tx = Math.floor((cx + R) / (2 * R) * n), ty = Math.floor((R - cy) / (2 * R) * n);
        fetch("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tilemap/" + z + "/" + ty + "/" + tx + "/1/1")
          .then(function (r) { return r.json(); })
          .then(function (j) { if (j && j.data && !j.data[0]) pick(z - 1); else build(z); })
          .catch(function () { build(z); });
      })(z0);
      function build(z) {
      var tileM = 2 * R / Math.pow(2, z), ppm = 256 / tileM;
      var cw = Math.max(1, Math.round(bw * ppm)), ch = Math.max(1, Math.round(bh * ppm));
      var cv = document.createElement("canvas"); cv.width = cw; cv.height = ch;
      var ctx = cv.getContext("2d"); ctx.fillStyle = "#6b705c"; ctx.fillRect(0, 0, cw, ch);
      var tx0 = Math.floor((G.box[0] + R) / tileM), tx1 = Math.floor((G.box[2] + R) / tileM);
      var ty0 = Math.floor((R - G.box[3]) / tileM), ty1 = Math.floor((R - G.box[1]) / tileM);
      var left = (tx1 - tx0 + 1) * (ty1 - ty0 + 1), ok = 0;
      function done() {
        if (--left > 0) return;
        if (!ok) return;
        var tex = new THREE.CanvasTexture(cv);
        tex.encoding = THREE.sRGBEncoding; tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
        photo = tex; if (P.ground === "photo" && view) setSurface();
      }
      for (var ty = ty0; ty <= ty1; ty++) for (var tx = tx0; tx <= tx1; tx++) (function (tx, ty) {
        var img = new Image(); img.crossOrigin = "anonymous";
        img.onload = function () {
          var x = (tx * tileM - R - G.box[0]) * ppm, y = (G.box[3] - (R - ty * tileM)) * ppm;
          ctx.drawImage(img, x, y, 256 * (tileM * ppm / 256), 256 * (tileM * ppm / 256)); ok++; done();
        };
        img.onerror = done;
        img.src = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/" + z + "/" + ty + "/" + tx;
      })(tx, ty);
      }
    })();
    // water
    var wGeo = gridGeom(), wPos = wGeo.attributes.position, wCol = new Float32Array(G.n * 4), wFlow = new Float32Array(G.n * 2);
    wGeo.setAttribute("color", new THREE.BufferAttribute(wCol, 4));
    wGeo.setAttribute("aFlow", new THREE.BufferAttribute(wFlow, 2));
    // ripple texture: tileable little waves, carried along by the current and roughened while it rains
    function rippleTexture() {
      var N = 256, c = document.createElement("canvas"); c.width = c.height = N;
      var ctx = c.getContext("2d"), img = ctx.createImageData(N, N), hgt = new Float32Array(N * N), TAU = Math.PI * 2;
      var waves = []; for (var k = 0; k < 14; k++) waves.push([1 + Math.floor(Math.random() * 9), 1 + Math.floor(Math.random() * 9) * (Math.random() < 0.5 ? -1 : 1), Math.random() * TAU, 1 / (1 + k * 0.35)]);
      for (var y = 0; y < N; y++) for (var x = 0; x < N; x++) {
        var v = 0; waves.forEach(function (wv) { v += Math.sin(TAU * (wv[0] * x + wv[1] * y) / N + wv[2]) * wv[3]; });
        hgt[y * N + x] = v;
      }
      for (y = 0; y < N; y++) for (x = 0; x < N; x++) {
        var l = hgt[y * N + (x + N - 1) % N], r = hgt[y * N + (x + 1) % N], u = hgt[((y + N - 1) % N) * N + x], dn = hgt[((y + 1) % N) * N + x];
        var nx = (l - r) * 0.5, ny = (u - dn) * 0.5, nz = 1, len = Math.sqrt(nx * nx + ny * ny + nz * nz), o = (y * N + x) * 4;
        img.data[o] = (nx / len * 0.5 + 0.5) * 255; img.data[o + 1] = (ny / len * 0.5 + 0.5) * 255; img.data[o + 2] = (nz / len * 0.5 + 0.5) * 255; img.data[o + 3] = 255;
      }
      ctx.putImageData(img, 0, 0);
      var tex = new THREE.CanvasTexture(c); tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(spanM / 10, spanM / 10);
      return tex;
    }
    var ripples = rippleTexture();
    var wMat = new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      roughness: 0.03, metalness: 0.25, normalMap: ripples, normalScale: new THREE.Vector2(0.25, 0.25), envMapIntensity: 2.4 });
    // the ripples ride the current (flow map), and raindrops ring the surface while it rains
    var WU = { uTime: { value: 0 }, uRainK: { value: 0 } };
    wMat.onBeforeCompile = function (sh) {
      var chunk = THREE.ShaderChunk.normal_fragment_maps, a = "vec3 mapN = texture2D( normalMap, vUv ).xyz * 2.0 - 1.0;", b = "mapN.xy *= normalScale;", pars = "#include <normalmap_pars_fragment>";
      if (chunk.indexOf(a) < 0 || chunk.indexOf(b) < 0 || sh.vertexShader.indexOf("#include <begin_vertex>") < 0 || sh.fragmentShader.indexOf(pars) < 0) return;   // unknown engine build: keep the plain water
      sh.uniforms.uTime = WU.uTime; sh.uniforms.uRainK = WU.uRainK;
      sh.vertexShader = "attribute vec2 aFlow;\nvarying vec2 vFlow;\n" + sh.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n vFlow = aFlow;");
      var fn = [
        "varying vec2 vFlow; uniform float uTime; uniform float uRainK;",
        "vec3 fvFlowN(vec2 uv) {",
        "  float t = uTime * 0.45, p1 = fract(t), p2 = fract(t + 0.5);",
        "  vec3 n1 = texture2D(normalMap, uv - vFlow * p1).xyz, n2 = texture2D(normalMap, uv + vec2(0.37, 0.61) - vFlow * p2).xyz;",
        "  return mix(n1, n2, abs(1.0 - 2.0 * p1));",
        "}",
        "vec2 fvHash(vec2 p) { p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3))); return fract(sin(p) * 43758.5453); }",
        "vec2 fvRing(vec2 p, float t) {",
        "  vec2 g = floor(p), f = fract(p), hsh = fvHash(g);",
        "  float tt = t * 1.3 + hsh.x * 10.0, ph = fract(tt);",
        "  vec2 d = f - (0.3 + 0.4 * fvHash(g + floor(tt)));",
        "  float r = length(d), e = r - ph * 0.3;",
        "  return d / max(r, 1e-3) * sin(e * 70.0) * smoothstep(0.05, 0.0, abs(e)) * (1.0 - ph);",
        "}",
        "vec2 fvRings(vec2 uv) {",
        "  vec2 p = uv * 5.0; float fade = clamp(1.0 - 2.5 * max(fwidth(p.x), fwidth(p.y)), 0.0, 1.0);",
        "  if (fade <= 0.0) return vec2(0.0);",
        "  return (fvRing(p, uTime) + fvRing(p * 1.9 + 7.3, uTime + 3.1)) * fade;",
        "}"].join("\n");
      var mine = chunk.replace(a, "vec3 mapN = fvFlowN( vUv ) * 2.0 - 1.0;").replace(b, b + (phone ? "" : "\n\tmapN.xy += fvRings( vUv ) * uRainK;"));
      sh.fragmentShader = sh.fragmentShader.replace("#include <normal_fragment_maps>", mine).replace(pars, pars + "\n" + fn);
    };
    var water = new THREE.Mesh(wGeo, wMat);
    water.renderOrder = 2; scene.add(water);
    // falling rain
    var NR = phone ? 800 : 2200, rPos = new Float32Array(NR * 6), rGeo = new THREE.BufferGeometry(), rTop = Math.max(40, spanM * 0.25);
    rGeo.setAttribute("position", new THREE.BufferAttribute(rPos, 3));
    var rainLines = new THREE.LineSegments(rGeo, new THREE.LineBasicMaterial({ color: 0xdfe9f2, transparent: true, opacity: 0.32, depthWrite: false }));
    rainLines.visible = false; scene.add(rainLines);
    function dropAt(k, anyHeight) {
      var x = (Math.random() - 0.5) * (w - 1) * dx, z2 = (Math.random() - 0.5) * (h - 1) * dx, y = anyHeight ? Math.random() * rTop : rTop;
      rPos[k * 6] = x; rPos[k * 6 + 1] = y; rPos[k * 6 + 2] = z2; rPos[k * 6 + 3] = x + 0.4; rPos[k * 6 + 4] = y + 3.5; rPos[k * 6 + 5] = z2 + 0.25;
    }
    for (var kr = 0; kr < NR; kr++) dropAt(kr, true);
    function fallRain(real) {
      var fall = real * 45, base = Y(G.lo);
      for (var k = 0; k < NR; k++) {
        rPos[k * 6 + 1] -= fall; rPos[k * 6 + 4] -= fall; rPos[k * 6] += fall * 0.1; rPos[k * 6 + 3] += fall * 0.1;
        if (rPos[k * 6 + 1] < base) dropAt(k, false);
      }
      rGeo.attributes.position.needsUpdate = true;
    }
    // flow streaks: short bright dashes that ride the moving water; longer and brighter where it runs faster
    var NP = phone ? 1800 : 3500, TRAIL = 9, pAt = new Float32Array(NP * 2), pLife = new Float32Array(NP), pHist = new Float32Array(NP * TRAIL * 3);
    var pPos = new Float32Array(NP * (TRAIL - 1) * 2 * 3), pCol = new Float32Array(NP * (TRAIL - 1) * 2 * 4);
    var pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute("position", new THREE.BufferAttribute(pPos, 3));
    pGeo.setAttribute("color", new THREE.BufferAttribute(pCol, 4));
    var specks = new THREE.LineSegments(pGeo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false }));
    specks.renderOrder = 3; scene.add(specks);
    var speed = new Float32Array(G.n), vRef = 0.05;

    var STOPS = [[0, [33, 64, 154]], [.2, [44, 123, 182]], [.4, [94, 186, 166]], [.55, [171, 221, 164]], [.7, [254, 224, 139]], [.85, [244, 109, 67]], [1, [165, 0, 38]]];
    function ramp(t) {
      var k = 0; while (k < STOPS.length - 2 && t > STOPS[k + 1][0]) k++;
      var a = STOPS[k], b = STOPS[k + 1], f = (t - a[0]) / (b[0] - a[0]);
      return [a[1][0] + (b[1][0] - a[1][0]) * f, a[1][1] + (b[1][1] - a[1][1]) * f, a[1][2] + (b[1][2] - a[1][2]) * f];
    }
    // pick the model: graphics card if it passes a quick check, otherwise the simple one
    var sim = null;
    if (gpuOK) { try { sim = new GpuSim(G, renderer, THREE); if (!sim.selfTest()) { sim.dispose(); sim = null; } } catch (e) { sim = null; } }
    if (!sim) sim = new CpuSim(G);
    view.mode = sim.kind;
    function toCpu() {   // the graphics-card model misbehaved on this device: carry on with the simple one
      try { sim.dispose(); } catch (e) {}
      sim = new CpuSim(G); view.mode = "cpu"; sim.setSurface(simSurface(zDisp())); restart();
    }
    function zDisp() { return P.surf === "de" ? G.zDe : G.zEx; }
    function Y(z) { return (z - G.lo) * P.ex; }
    function setSurface() {
      var z = zDisp();
      sim.setSurface(simSurface(z)); dirs = null; endRide(true);
      var span = Math.max(0.15, G.hi - G.lo), usePhoto = P.ground === "photo" && photo;
      for (var i = 0; i < G.n; i++) {
        tPos.setY(i, Y(z[i]));
        var c;
        if (usePhoto) c = G.mask[i] ? [255, 255, 255] : [150, 150, 150];   // photo shows through; outside the field a little darker
        else {
          c = ramp(Math.max(0, Math.min(1, (z[i] - G.lo) / span)));
          if (!G.mask[i]) { var gr = (c[0] + c[1] + c[2]) / 3; c = [gr * 0.55 + 40, gr * 0.55 + 42, gr * 0.55 + 40]; }
        }
        tBase[i * 3] = Math.pow(c[0] / 255, 2.2); tBase[i * 3 + 1] = Math.pow(c[1] / 255, 2.2); tBase[i * 3 + 2] = Math.pow(c[2] / 255, 2.2);
      }
      tMat.map = usePhoto ? photo : null; tMat.needsUpdate = true;
      tPos.needsUpdate = true; tGeo.computeVertexNormals();
      paintGround(true);
      drawWater();
    }
    // ground that has had water on it stays dark, like wet soil
    function paintGround(all) {
      for (var i = 0; i < G.n; i++) {
        var k = 1 - 0.3 * wet[i];
        tCol[i * 3] = tBase[i * 3] * k; tCol[i * 3 + 1] = tBase[i * 3 + 1] * k; tCol[i * 3 + 2] = tBase[i * 3 + 2] * k;
      }
      tGeo.attributes.color.needsUpdate = true;
    }
    function simSurface(z) {
      if (P.edge !== "open") return z;
      var s = new Float32Array(z);
      for (var i = 0; i < G.n; i++) {
        if (G.mask[i]) continue;
        var x = i % w, y = (i / w) | 0, lowest = Infinity;
        for (var dy = -1; dy <= 1; dy++) for (var dxx = -1; dxx <= 1; dxx++) {
          var xx = x + dxx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
          var j = yy * w + xx; if (G.mask[j] && z[j] < lowest) lowest = z[j];
        }
        if (lowest < Infinity) s[i] = Math.min(z[i], lowest - 0.05);   // a free outfall all the way around
      }
      return s;
    }
    function drawWater() {
      var d = sim.depth, z = sim.z, vx = sim.vx, vy = sim.vy, wetCh = false;
      for (var i = 0; i < G.n; i++) {
        var dep = d[i];
        if (dep > 0.006 && G.mask[i]) {
          wPos.setY(i, Y(z[i] + dep) + 0.02);
          var t = Math.min(1, dep / 0.15);   // 0–6 in
          var a = Math.min(1, (dep - 0.006) / 0.02);   // a thin sheet is faint; by an inch it reads as water
          var s = speed[i], fast = Math.min(1, s / (vRef * 1.6)), foam = fast * fast * 0.22;   // quick water whitens a little
          // blue: light where shallow, deep blue where it's deep (linear color)
          wCol[i * 4] = 0.06 - 0.05 * t + foam; wCol[i * 4 + 1] = 0.30 - 0.24 * t + foam; wCol[i * 4 + 2] = 0.62 - 0.38 * t + foam * 0.8; wCol[i * 4 + 3] = 0.22 + 0.70 * a;
          if (s > 1e-4) { var k = Math.min(1.5, s / vRef) * 0.3 / s; wFlow[i * 2] = vx[i] * k; wFlow[i * 2 + 1] = -vy[i] * k; }
          else { wFlow[i * 2] = 0; wFlow[i * 2 + 1] = 0; }
        } else { wPos.setY(i, Y(z[i]) - 0.3); wCol[i * 4 + 3] = 0; wFlow[i * 2] = 0; wFlow[i * 2 + 1] = 0; }
        if (G.mask[i] && wet[i] < 1) { var wv = Math.min(1, dep / 0.004); if (wv > wet[i] + 0.02) { wet[i] = wv; wetCh = true; } }
      }
      wPos.needsUpdate = true; wGeo.attributes.color.needsUpdate = true; wGeo.attributes.aFlow.needsUpdate = true;
      if (wetCh) paintGround();
      if ((drawWater.n = (drawWater.n || 0) + 1) % 2 === 0 || !view.running) wGeo.computeVertexNormals();
    }
    // specks
    function measureSpeed() {   // where the water is really moving
      var hi = 0;
      for (var i = 0; i < G.n; i++) {
        var s = G.mask[i] && sim.depth[i] > 0.006 ? Math.hypot(sim.vx[i], sim.vy[i]) : 0;
        speed[i] = s; if (s > hi) hi = s;
      }
      vRef = Math.max(0.01, vRef * 0.9 + hi * 0.5 * 0.1);
    }
    function spawn(k) {
      for (var tries = 0; tries < 14; tries++) {
        var x = Math.random() * (w - 1), y = Math.random() * (h - 1), i = (y | 0) * w + (x | 0);
        if (speed[i] > vRef * 0.12 && Math.random() < Math.min(1, speed[i] / vRef + 0.15)) {
          pAt[k * 2] = x; pAt[k * 2 + 1] = y; pLife[k] = 30 + Math.random() * 60;
          for (var q = 0; q < TRAIL; q++) { pHist[(k * TRAIL + q) * 3] = x; pHist[(k * TRAIL + q) * 3 + 1] = y; pHist[(k * TRAIL + q) * 3 + 2] = 0; }
          return true;
        }
      }
      pLife[k] = 0; return false;
    }
    var pMoved = new Float32Array(NP);
    function moveSpecks(real) {
      real = Math.min(0.1, real || 0.016);
      measureSpeed();
      var seg = 0;
      for (var k = 0; k < NP; k++) {
        var alive = pLife[k] > 0 || spawn(k);
        var base = k * TRAIL * 3;
        if (alive) {
          var x = pAt[k * 2], y = pAt[k * 2 + 1], i = (y | 0) * w + (x | 0), s = speed[i];
          if (s < vRef * 0.05) { pLife[k] = 0; alive = false; }
          else {
            var step = Math.min(1.2, s / vRef) * 22 * real;   // cells per second, so direction and relative speed read clearly at any frame rate
            x += sim.vx[i] / s * step; y += sim.vy[i] / s * step; pLife[k] -= real * 30; pMoved[k] += step;
            var j = (y | 0) * w + (x | 0);
            if (x < 0 || y < 0 || x >= w - 1 || y >= h - 1 || !G.mask[j] || sim.depth[j] < 0.004) { pLife[k] = 0; alive = false; }
            else {
              pAt[k * 2] = x; pAt[k * 2 + 1] = y;
              if (pMoved[k] >= 0.8) { pHist.copyWithin(base + 3, base, base + (TRAIL - 1) * 3); pMoved[k] = 0; }   // lay down a new trail point every ~cell
              pHist[base] = x; pHist[base + 1] = y; pHist[base + 2] = Math.min(1, s / vRef);
            }
          }
        }
        for (var q = 0; q < TRAIL - 1; q++, seg++) {
          var o = seg * 6, c = seg * 8;
          if (!alive) { pPos[o + 1] = pPos[o + 4] = -1e5; pCol[c + 3] = pCol[c + 7] = 0; continue; }
          var a0 = base + q * 3, a1 = base + (q + 1) * 3, bright = pHist[base + 2];
          for (var e2 = 0; e2 < 2; e2++) {
            var src2 = e2 ? a1 : a0, gx = pHist[src2], gy = pHist[src2 + 1], ci = (gy | 0) * w + (gx | 0);
            pPos[o + e2 * 3] = ox + gx * dx; pPos[o + e2 * 3 + 2] = oz + gy * dx; pPos[o + e2 * 3 + 1] = Y(sim.z[ci] + sim.depth[ci]) + 0.12;
            var fade = 1 - (q + e2) / (TRAIL - 1);
            pCol[c + e2 * 4] = 0.85 + 0.15 * bright; pCol[c + e2 * 4 + 1] = 0.95; pCol[c + e2 * 4 + 2] = 1; pCol[c + e2 * 4 + 3] = fade * (0.5 + 0.5 * bright);
          }
        }
      }
      pGeo.attributes.position.needsUpdate = true; pGeo.attributes.color.needsUpdate = true;
    }

    // --- outlet flow: where the water leaves, and the most it ran at once ---
    var MET = src.units === "m";
    var outs = { prev: new Float32Array(G.n), prevT: 0, peak: new Float32Array(G.n), lab: new Int32Array(G.n), list: [], els: [] };
    var OUT_MAX = phone ? 3 : 5, outBox = $("fvOuts"), vTmp = new THREE.Vector3();
    for (var ko = 0; ko < OUT_MAX; ko++) { var oe = document.createElement("div"); oe.className = "fv-out"; oe.hidden = true; outBox.appendChild(oe); outs.els.push(oe); }
    function fmtFlow(m3s) {
      if (MET) { return m3s >= 1 ? m3s.toFixed(m3s < 10 ? 2 : 1) + " m³/s" : Math.round(m3s * 1000) + " L/s"; }
      var c = m3s * 35.3147; return (c < 10 ? c.toFixed(1) : Math.round(c)) + " cfs";
    }
    function resetOutlets() { outs.prev.fill(0); outs.peak.fill(0); outs.prevT = 0; outs.list = []; outs.els.forEach(function (e) { e.hidden = true; }); }
    function updateOutlets() {
      var oc = sim.outCell, dtS = sim.t - outs.prevT;
      if (dtS < 120) return;   // rate averaged over two minutes of storm, so it reads steady
      var A = dx * dx, mx = 0, total = 0, i;
      for (i = 0; i < G.n; i++) { var v = oc[i]; if (v > mx) mx = v; total += v; }
      if (mx > 0) {
        var thr = mx * 0.03, lab = outs.lab, stack = [], found = [];
        lab.fill(-1);
        for (i = 0; i < G.n; i++) {
          if (oc[i] <= thr || lab[i] >= 0) continue;
          var id = found.length, c = { vol: 0, rate: 0, pk: 0, sx: 0, sy: 0, cells: [] };
          stack.push(i); lab[i] = id;
          while (stack.length) {   // neighbours leaving water together are one outlet
            var q = stack.pop(), qx = q % w, qy = (q / w) | 0, ov = oc[q];
            c.cells.push(q); c.vol += ov; c.rate += ov - outs.prev[q]; c.sx += qx * ov; c.sy += qy * ov; if (outs.peak[q] > c.pk) c.pk = outs.peak[q];
            for (var dy = -1; dy <= 1; dy++) for (var dxx = -1; dxx <= 1; dxx++) {
              var xx = qx + dxx, yy = qy + dy; if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
              var j = yy * w + xx; if (lab[j] < 0 && oc[j] > thr) { lab[j] = id; stack.push(j); }
            }
          }
          c.pk = Math.max(c.pk, c.rate * A / dtS);
          for (var m = 0; m < c.cells.length; m++) outs.peak[c.cells[m]] = c.pk;
          c.gx = c.sx / c.vol; c.gy = c.sy / c.vol;
          found.push(c);
        }
        found.sort(function (a, b) { return b.vol - a.vol; });
        outs.list = found.filter(function (c) { return c.vol >= total * 0.05 && c.pk * 35.3147 >= 0.05; }).slice(0, OUT_MAX);
      }
      outs.prev.set(oc); outs.prevT = sim.t;
    }
    function placeOutlets() {
      var r = renderer.domElement, W = r.clientWidth, H = r.clientHeight, zd = zDisp();
      for (var k = 0; k < OUT_MAX; k++) {
        var e = outs.els[k], c = outs.list[k];
        if (!c) { e.hidden = true; continue; }
        var ci = Math.round(c.gy) * w + Math.round(c.gx);
        vTmp.set(ox + c.gx * dx, Y(zd[ci]), oz + c.gy * dx).project(camera);
        if (vTmp.z > 1 || vTmp.z < -1) { e.hidden = true; continue; }
        c.px = (vTmp.x * 0.5 + 0.5) * W; c.py = (-vTmp.y * 0.5 + 0.5) * H;
        var txt = fmtFlow(c.pk); if (e.textContent !== txt) e.textContent = txt;
        e.hidden = false;
        e.style.transform = "translate(" + c.px.toFixed(1) + "px," + c.py.toFixed(1) + "px) translate(-50%,-135%)";
      }
    }

    // --- ride the water: tap the ground and follow that drop to where it leaves ---
    var dirs = null, ride = null, rayc = new THREE.Raycaster(), ndc = new THREE.Vector2();
    var marker = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), new THREE.MeshBasicMaterial({ color: 0xbfefff, fog: false }));
    marker.visible = false; marker.renderOrder = 5; scene.add(marker);
    var pathLine = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.75, depthTest: false, fog: false }));
    pathLine.visible = false; pathLine.renderOrder = 4; pathLine.frustumCulled = false; scene.add(pathLine);
    // which way every cell drains, filling low spots to their spill point so every path reaches an outlet
    function drainDirs() {
      var z = sim.z, n = G.n, next = new Int32Array(n).fill(-1), done = new Uint8Array(n), hk = [], hi = [], i, j;
      function push(k, v) {
        hk.push(k); hi.push(v); var c = hk.length - 1;
        while (c > 0) { var p = (c - 1) >> 1; if (hk[p] <= hk[c]) break; var a = hk[p]; hk[p] = hk[c]; hk[c] = a; a = hi[p]; hi[p] = hi[c]; hi[c] = a; c = p; }
      }
      function pop() {
        var k = hk[0], v = hi[0], lk = hk.pop(), lv = hi.pop();
        if (hk.length) {
          hk[0] = lk; hi[0] = lv; var c = 0, len = hk.length;
          for (;;) {
            var l = c * 2 + 1, r = l + 1, m = c;
            if (l < len && hk[l] < hk[m]) m = l; if (r < len && hk[r] < hk[m]) m = r; if (m === c) break;
            var a = hk[m]; hk[m] = hk[c]; hk[c] = a; a = hi[m]; hi[m] = hi[c]; hi[c] = a; c = m;
          }
        }
        return [k, v];
      }
      function around(c, fn) {
        var x = c % w, y = (c / w) | 0;
        for (var dy = -1; dy <= 1; dy++) for (var dxx = -1; dxx <= 1; dxx++) {
          if (!dxx && !dy) continue; var xx = x + dxx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue; fn(yy * w + xx);
        }
      }
      for (i = 0; i < n; i++) {
        if (G.mask[i]) continue;
        done[i] = 1; var edge = false; around(i, function (q) { if (G.mask[q]) edge = true; });
        if (edge) push(z[i], i);
      }
      while (hk.length) {
        var t = pop(), k0 = t[0], c0 = t[1];
        around(c0, function (q) { if (done[q]) return; done[q] = 1; next[q] = c0; push(Math.max(z[q], k0), q); });
      }
      return next;
    }
    function gridPoint(gx, gy, out, lift) {
      var ci = Math.max(0, Math.min(h - 1, Math.round(gy))) * w + Math.max(0, Math.min(w - 1, Math.round(gx)));
      return out.set(ox + gx * dx, Y(zDisp()[ci] + (G.mask[ci] ? sim.depth[ci] : 0)) + (lift || 0), oz + gy * dx);
    }
    function startRide(cell) {
      if (!G.mask[cell]) return;
      if (!dirs) dirs = drainDirs();
      var px = [], py = [], c = cell, guard = 0;
      while (c >= 0 && guard++ < G.n) { px.push(c % w); py.push((c / w) | 0); if (!G.mask[c]) break; c = dirs[c]; }
      if (px.length < 5) return;
      for (var pass = 0; pass < 3; pass++) for (var k = 1; k < px.length - 1; k++) {   // round off the stair-steps
        px[k] = (px[k - 1] + px[k] * 2 + px[k + 1]) / 4; py[k] = (py[k - 1] + py[k] * 2 + py[k + 1]) / 4;
      }
      var len = [0]; for (k = 1; k < px.length; k++) len.push(len[k - 1] + Math.hypot(px[k] - px[k - 1], py[k] - py[k - 1]) * dx);
      var L = len[len.length - 1], pts = new Float32Array(px.length * 3), v = new THREE.Vector3();
      for (k = 0; k < px.length; k++) { gridPoint(px[k], py[k], v, 0.3); pts[k * 3] = v.x; pts[k * 3 + 1] = v.y; pts[k * 3 + 2] = v.z; }
      pathLine.geometry.dispose(); pathLine.geometry = new THREE.BufferGeometry(); pathLine.geometry.setAttribute("position", new THREE.BufferAttribute(pts, 3));
      pathLine.visible = true; marker.visible = true;
      var saved = ride ? { pos: ride.savePos, tgt: ride.saveTgt } : { pos: camera.position.clone(), tgt: controls.target.clone() };
      ride = { px: px, py: py, len: len, L: L, t: 0, dur: Math.max(3.5, Math.min(12, L / (spanM * 0.2))), phase: "go", hold: 0,
               savePos: saved.pos, saveTgt: saved.tgt, look: controls.target.clone(), dir: new THREE.Vector3(0, 0, 1), fromPos: null, fromLook: null };
      controls.enabled = false;
    }
    function rideAt(s, out, lift) {
      var r = ride, len = r.len, k = 1; s = Math.max(0, Math.min(r.L, s));
      while (k < len.length - 1 && len[k] < s) k++;
      var f = (s - len[k - 1]) / Math.max(1e-6, len[k] - len[k - 1]);
      return gridPoint(r.px[k - 1] + (r.px[k] - r.px[k - 1]) * f, r.py[k - 1] + (r.py[k] - r.py[k - 1]) * f, out, lift);
    }
    // hand the view straight back: where the camera is now if the user grabbed it, or where it started if the ride ran out
    function endRide(grab) {
      if (!ride) return;
      if (grab) controls.target.copy(ride.look);
      else { camera.position.copy(ride.savePos); controls.target.copy(ride.saveTgt); }
      marker.visible = false; pathLine.visible = false; ride = null;
      controls.enabled = true; controls.update();
    }
    var vA = new THREE.Vector3(), vB = new THREE.Vector3(), vP = new THREE.Vector3(), vC = new THREE.Vector3();
    function stepRide(real) {
      var r = ride;
      if (r.phase === "go") {
        r.t += real; var u = Math.min(1, r.t / r.dur), e = u * u * (3 - 2 * u), s = e * r.L;
        var back = Math.max(dx * 10, spanM * 0.2), ahead = back * 0.5;
        rideAt(s, vP, 0.25); rideAt(s + ahead, vA, 0); rideAt(s - back, vB, 0);
        vC.set(vA.x - vB.x, 0, vA.z - vB.z); if (vC.lengthSq() > 1e-6) r.dir.lerp(vC.normalize(), 1 - Math.exp(-real * 3)).normalize();
        vC.copy(vP).addScaledVector(r.dir, -back); vC.y = vP.y + back * 0.85;
        camera.position.lerp(vC, 1 - Math.exp(-real * 2.6));
        r.look.lerp(vA, 1 - Math.exp(-real * 4)); camera.lookAt(r.look);
        marker.position.copy(vP); marker.scale.setScalar(Math.max(dx * 0.35, camera.position.distanceTo(vP) * 0.012));
        if (u >= 1) r.phase = "hold";
      } else if (r.phase === "hold") {
        r.hold += real; camera.lookAt(r.look);
        if (r.hold > 0.8) { r.phase = "back"; r.t = 0; r.fromPos = camera.position.clone(); r.fromLook = r.look.clone(); marker.visible = false; pathLine.visible = false; }
      } else {
        r.t += real; var ub = Math.min(1, r.t / 1.0), eb = ub * ub * (3 - 2 * ub);
        camera.position.lerpVectors(r.fromPos, r.savePos, eb); r.look.lerpVectors(r.fromLook, r.saveTgt, eb); camera.lookAt(r.look);
        if (ub >= 1) endRide(false);
      }
    }
    // a clean tap starts a ride; any drag, pinch or scroll is left to the normal 3D controls
    var tap = null, touches = 0, glEl = renderer.domElement;
    // touching the view during a ride pauses it and hands the 3D controls back at once, so a drag or pinch works
    // as always; if it turns out to be just a tap, the camera glides back to where the ride started
    function onDownCap(e) {
      if (e.target !== glEl || !ride) return;
      if (!ride.paused) { ride.paused = { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId, n: 0 }; controls.target.copy(ride.look); controls.enabled = true; marker.visible = false; pathLine.visible = false; }
      ride.paused.n++; tap = { block: true };
    }
    function onUpCap(e) {
      if (!ride || !ride.paused) return;
      var g = ride.paused, wasTap = g.n === 1 && g.id === e.pointerId && performance.now() - g.t < 350 && Math.hypot(e.clientX - g.x, e.clientY - g.y) < 8;
      if (wasTap) { controls.enabled = false; ride.paused = null; ride.phase = "back"; ride.t = 0; ride.fromPos = camera.position.clone(); ride.fromLook = controls.target.clone(); ride.look.copy(controls.target); }
      else { ride.look.copy(controls.target); endRide(true); }
    }
    function onDown(e) {
      touches++;
      if (tap && tap.block) return;
      tap = touches === 1 && (e.button === 0 || e.pointerType !== "mouse") ? { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId } : null;
    }
    function onUp(e) {
      touches = Math.max(0, touches - 1);
      var t = tap; if (touches === 0 || !(t && t.block)) tap = null;
      if (!t || t.block || t.id !== e.pointerId || touches > 0) return;
      if (performance.now() - t.t > 350 || Math.hypot(e.clientX - t.x, e.clientY - t.y) > 8) return;
      var r = glEl.getBoundingClientRect();
      ndc.set((e.clientX - r.left) / r.width * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      rayc.setFromCamera(ndc, camera);
      var hit = rayc.intersectObject(terrain, false)[0]; if (!hit) return;
      var gx = Math.round((hit.point.x - ox) / dx), gy = Math.round((hit.point.z - oz) / dx);
      if (gx < 0 || gy < 0 || gx >= w || gy >= h) return;
      startRide(gy * w + gx);
    }
    function onCancel() { touches = Math.max(0, touches - 1); tap = null; }
    function onWheel() { if (ride) { if (!ride.paused) controls.target.copy(ride.look); else ride.look.copy(controls.target); endRide(true); } }
    root.addEventListener("pointerdown", onDownCap, true);
    root.addEventListener("pointerup", onUpCap, true); root.addEventListener("pointercancel", onUpCap, true);
    glEl.addEventListener("pointerdown", onDown);
    glEl.addEventListener("pointerup", onUp);
    glEl.addEventListener("pointercancel", onCancel);
    glEl.addEventListener("wheel", onWheel, { passive: true });

    // --- clip recording: one button, replays the storm and saves a short video ---
    var rec = null;
    function recState(s) {
      var b = $("fvRec"); b.classList.toggle("on", s === "on"); b.classList.toggle("ready", s === "ready");
      b.querySelector("svg").innerHTML = s === "on" ? '<rect x="6" y="6" width="12" height="12" rx="2"/>' : s === "ready" ? '<path d="M12 4v11M7 9l5-5 5 5M5 19h14"/>' : '<circle cx="12" cy="12" r="7"/>';
      var t = s === "on" ? "Stop recording" : s === "ready" ? "Save clip" : "Record a clip"; b.title = t; b.setAttribute("aria-label", t);
    }
    function startRec() {
      var long = Math.max(glEl.width, glEl.height), sc = Math.min(1, 1280 / long);
      var cv = document.createElement("canvas"); cv.width = Math.round(glEl.width * sc / 2) * 2; cv.height = Math.round(glEl.height * sc / 2) * 2;
      var mime = ["video/mp4;codecs=avc1.640028", "video/mp4;codecs=avc1.42E01F", "video/mp4;codecs=avc1", "video/webm;codecs=vp9", "video/webm", "video/mp4"].filter(function (m) { try { return MediaRecorder.isTypeSupported(m); } catch (e) { return false; } })[0];
      var mr;
      try { mr = new MediaRecorder(cv.captureStream(30), mime ? { mimeType: mime, videoBitsPerSecond: 6e6 } : undefined); } catch (e) { $("fvRec").hidden = true; return; }
      rec = { cv: cv, ctx: cv.getContext("2d"), mr: mr, chunks: [], mime: mr.mimeType || mime || "video/webm", t0: performance.now(), doneAt: 0, file: null };
      mr.ondataavailable = function (e) { if (e.data && e.data.size) rec && rec.chunks.push(e.data); };
      mr.onstop = function () {
        if (!rec || !view) return;
        var ext = /mp4/.test(rec.mime) ? "mp4" : "webm", blob = new Blob(rec.chunks, { type: rec.mime.split(";")[0] });
        controls.autoRotate = false;
        if (!blob.size) { rec = null; recState(""); return; }
        var file; try { file = new File([blob], "CutSheetRX-rain." + ext, { type: blob.type }); } catch (e) { file = null; }
        rec.blob = blob; rec.name = "CutSheetRX-rain." + ext; rec.file = file; rec.mr = null;
        // phones hand the clip to the share sheet, which needs a tap; everything else just downloads it
        if (file && navigator.canShare && navigator.canShare({ files: [file] }) && phone) recState("ready");
        else { saveClip(); rec = null; recState(""); }
      };
      restart(); setPlaying(true);
      controls.autoRotate = true; controls.autoRotateSpeed = 0.5;
      mr.start(); recState("on");
    }
    function saveClip() {
      var a = document.createElement("a"), url = URL.createObjectURL(rec.blob);
      a.href = url; a.download = rec.name; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 20000);
    }
    function stopRec() { if (rec && rec.mr && rec.mr.state !== "inactive") { try { rec.mr.stop(); } catch (e) { rec = null; recState(""); } } }
    function recFrame() {   // copy the 3D view plus the labels into the clip
      var c = rec.ctx, W = rec.cv.width, H = rec.cv.height, k = W / glEl.clientWidth;
      c.drawImage(glEl, 0, 0, W, H);
      c.textBaseline = "middle"; c.font = "600 " + Math.round(12 * k) + "px ui-monospace, Menlo, Consolas, monospace";
      for (var i = 0; i < outs.list.length; i++) {
        var o = outs.list[i]; if (outs.els[i].hidden) continue;
        var txt = fmtFlow(o.pk), tw = c.measureText(txt).width, bw = tw + 14 * k, bh = 20 * k, x = o.px * k - bw / 2, y = o.py * k - bh * 1.35;
        c.fillStyle = "rgba(12,22,34,.82)"; c.fillRect(x, y, bw, bh);
        c.fillStyle = "#fff"; c.fillText(txt, x + 7 * k, y + bh / 2);
      }
      var s = sim.stats(), pad = 14 * k;
      c.font = "700 " + Math.round(17 * k) + "px system-ui, -apple-system, Segoe UI, sans-serif"; c.shadowColor = "rgba(0,0,0,.6)"; c.shadowBlur = 6 * k;
      c.fillStyle = "#fff"; c.fillText("CutSheet", pad, pad + 8 * k); var cw = c.measureText("CutSheet").width;
      c.fillStyle = "#7fd3a4"; c.fillText("RX", pad + cw, pad + 8 * k);
      c.font = "600 " + Math.round(12 * k) + "px system-ui, -apple-system, Segoe UI, sans-serif"; c.fillStyle = "#fff";
      c.fillText(dep(s.rain) + " rain · " + fmtClock(sim.t), pad, pad + 28 * k);
      c.shadowBlur = 0;
      var now = performance.now();
      if (view.settled && !rec.doneAt) rec.doneAt = now + 1500;
      if ((rec.doneAt && now > rec.doneAt) || now - rec.t0 > 60000) stopRec();
    }
    $("fvRec").onclick = function () {
      if (!rec) startRec();
      else if (rec.mr) stopRec();
      else {   // clip is ready: share it, or download if sharing isn't available
        var r = rec; rec = null; recState("");
        navigator.share({ files: [r.file] }).catch(function (e) { if (!e || e.name !== "AbortError") { rec = r; saveClip(); rec = null; } });
      }
    };

    // camera framing
    function frame() {
      var span = Math.max(w, h) * dx;
      var r = root.getBoundingClientRect(), tall = r.height > r.width * 1.2;
      camera.position.set(-span * 0.15, span * (tall ? 1.0 : 0.55), span * (tall ? 1.25 : 0.85));
      controls.target.set(0, Y((G.lo + G.hi) / 2), tall ? span * 0.12 : 0); controls.update();
    }
    function resize() {
      var r = root.getBoundingClientRect(); renderer.setSize(r.width, r.height, false);
      camera.aspect = r.width / Math.max(1, r.height); camera.updateProjectionMatrix();
    }
    window.addEventListener("resize", resize);

    // --- controls ---
    function fmtClock(sec) { var m = Math.floor(sec / 60), hh = Math.floor(m / 60); return hh + ":" + String(m % 60).padStart(2, "0"); }
    // shown units follow the main page's Imperial / Metric switch (sim still works in inches internally)
    function dep(inches) { return MET ? (inches * 25.4).toFixed(inches * 25.4 < 10 ? 1 : 0) + " mm" : inches.toFixed(2) + " in"; }
    function area(ac) { return MET ? (ac * 0.4046856).toFixed(1) + " ha" : ac.toFixed(1) + " ac"; }
    function labels() {
      $("fvRainOut").textContent = dep(P.rainIn) + "/hr";
      $("fvLenOut").textContent = fmtClock(P.stormSec) + " (" + dep(P.rainIn * P.stormSec / 3600) + " total)";
      $("fvSoakOut").textContent = dep(P.soakIn) + "/hr";
      $("fvExOut").textContent = P.ex + "×";
    }
    function chip() {
      var s = sim.stats(), raining = sim.t < P.stormSec;
      var over = MET ? "25 mm" : "1 in";
      $("fvChip").innerHTML = view.settled ? "Done running off <b>" + fmtClock(sim.t) + "</b> · " + dep(s.rain) + " fell<br>" +
        "Ran off: <b>" + dep(s.out) + "</b> · soaked " + dep(Math.max(0, s.rain - s.out - s.onField)) + "<br>" +
        "Stuck in low spots: <b>" + area(s.wetAc) + "</b> over " + over + " · deepest " + dep(s.deepFt * 12) :
        (raining ? "Raining " : "Running off ") + "<b>" + fmtClock(sim.t) + "</b> · " + dep(s.rain) + " fell<br>" +
        "Over " + over + ": <b>" + area(s.wetAc) + "</b> · deepest " + dep(s.deepFt * 12) + "<br>" +
        "Ran off: " + dep(s.out) + " · on field " + dep(s.onField);
      $("fvTime").style.width = (view.settled ? 100 : Math.min(95, sim.t / (P.stormSec * 2) * 100)) + "%";
      return s;
    }
    function setPlaying(on) {
      view.running = on;
      $("fvPlay").querySelector("span").textContent = on ? "Pause" : view.settled ? "Rain again" : (sim.t > 0 ? "Resume" : "Start rain");
      $("fvPlay").querySelector("svg").innerHTML = on ? '<path d="M7 5h4v14H7zM13 5h4v14h-4z"/>' : '<path d="M7 5v14l12-7z"/>';
    }
    function restart() {
      sim.reset(); view.settled = false; view.chk = null; for (var k = 0; k < NP; k++) pLife[k] = 0;
      wet.fill(0); paintGround(); resetOutlets(); drawWater(); moveSpecks(); chip();
    }
    $("fvPlay").onclick = function () { if (view.settled) restart(); setPlaying(!view.running); };
    $("fvReset").onclick = function () { restart(); setPlaying(false); };
    if (src.qgisMode) {
      $("fvBack").textContent = "Reset Camera";
      $("fvBack").onclick = function () { camera.position.set(0, spanM * 0.65, spanM * 0.9); controls.target.set(0, 0, 0); controls.update(); };
    } else {
      $("fvBack").onclick = close;
    }
    $("fvGear").onclick = function () { var min = $("fvPanel").classList.toggle("fv-min"); $("fvGear").setAttribute("aria-expanded", min ? "false" : "true"); };
    $("fvInfo").onclick = function () { $("fvTip").hidden = !$("fvTip").hidden; };
    $("fvRain").oninput = function () { P.rainIn = +this.value; labels(); };
    $("fvLen").oninput = function () { P.stormSec = +this.value * 60; labels(); };
    $("fvSoak").oninput = function () { P.soakIn = +this.value; labels(); };
    $("fvEx").oninput = function () { P.ex = +this.value; labels(); setSurface(); };
    function seg(id, attr, fn) {
      root.querySelectorAll("#" + id + " button").forEach(function (b) {
        b.onclick = function () {
          root.querySelectorAll("#" + id + " button").forEach(function (x) { x.setAttribute("aria-pressed", x === b ? "true" : "false"); });
          fn(b.getAttribute(attr));
        };
      });
    }
    seg("fvSurf", "data-s", function (v) { P.surf = v; restart(); setSurface(); chip(); setPlaying(false); });
    seg("fvSpeed", "data-v", function (v) { P.speed = +v; });
    seg("fvGround", "data-g", function (v) { P.ground = v; setSurface(); });
    seg("fvEdge", "data-e", function (v) { P.edge = v; restart(); setSurface(); chip(); setPlaying(false); });
    window.addEventListener("keydown", onKey);
    function onKey(e) { if (e.key === "Escape") close(); }
    view.cleanup = function () {
      window.removeEventListener("resize", resize); window.removeEventListener("keydown", onKey);
      root.removeEventListener("pointerdown", onDownCap, true); root.removeEventListener("pointerup", onUpCap, true); root.removeEventListener("pointercancel", onUpCap, true);
      if (rec && rec.mr) { var m = rec.mr; rec = null; try { m.onstop = null; m.stop(); } catch (e) {} }
      try { sim.dispose(); } catch (e) {}
      controls.dispose(); renderer.dispose(); tGeo.dispose(); wGeo.dispose(); pGeo.dispose(); rGeo.dispose(); ripples.dispose(); pmrem.dispose(); if (photo) photo.dispose();
      marker.geometry.dispose(); pathLine.geometry.dispose();
    };

    // --- loop ---
    var last = performance.now(), stormK = 0, stepCap = phone ? 64 : 160, fogCol = new THREE.Color();
    function loop(now) {
      view.raf = requestAnimationFrame(loop);
      var real = Math.min(0.1, (now - last) / 1000); last = now;
      var raining = false;
      if (view.running) {
        var after = sim.t >= P.stormSec, spd = after ? Math.max(P.speed * 3, 1500) : P.speed;   // once the rain quits, fast-forward the drain-off
        sim.advance(P, sim.t + real * spd, spd, stepCap);
        if (sim.broken) { toCpu(); setPlaying(true); }
        drawWater(); var st = chip(); updateOutlets();
        raining = sim.t < P.stormSec;
        if (raining) fallRain(real);
        if (after) {   // run until the water stops moving: what's left is sitting in low spots with no way out but soaking in
          var of = st.out;
          if (!view.chk) view.chk = { t: sim.t, v: of };
          else if (sim.t - view.chk.t >= 1200) {   // less than ~0.003 in leaving in 20 min = done running off
            if (of - view.chk.v < 0.003 || sim.t > P.stormSec + 72 * 3600) { view.settled = true; chip(); setPlaying(false); }
            else view.chk = { t: sim.t, v: of };
          }
        }
      }
      rainLines.visible = raining;
      // the sky darkens for the storm and clears when it passes
      stormK += ((raining ? 1 : 0) - stormK) * (1 - Math.exp(-real * 1.6));
      sun.intensity = 1.1 - 0.6 * stormK; hemi.intensity = 0.55 - 0.1 * stormK;
      sky.material.color.setScalar(1 - 0.42 * stormK);
      scene.fog.color.copy(fogCol.copy(fogClear).lerp(fogStorm, stormK)); scene.fog.near = spanM * (3 - 1.6 * stormK); scene.fog.far = spanM * (12 - 5 * stormK);
      wMat.envMapIntensity = 2.4 - 1.0 * stormK;
      var ns = 0.5 + 0.5 * stormK; wMat.normalScale.set(ns, ns);
      WU.uTime.value += real; WU.uRainK.value = stormK * 0.9;
      ripples.offset.x += real * 0.05; ripples.offset.y += real * 0.03;   // water never sits perfectly still
      if (view.running || sim.t > 0) moveSpecks(real);   // keep the current moving even while paused
      if (ride && !ride.paused) stepRide(real); else controls.update();
      renderer.render(scene, camera);
      placeOutlets();
      if (rec && rec.mr) recFrame();
    }

    labels(); setSurface(); resize(); frame(); chip(); setPlaying(false);
    view.raf = requestAnimationFrame(loop);
  }

  function close() {
    if (!view) return;
    cancelAnimationFrame(view.raf);
    if (view.cleanup) try { view.cleanup(); } catch (e) {}
    view.root.remove(); if (view.style) view.style.remove();
    view = null;
  }

  window.FlowView = { open: open, close: close, mode: function () { return view && view.mode; } };
})();
