/* ═══════════════════════════════════════════════════════════════════
   EDEN HERO: a live rebuild of the 1:22 shot from the Eden lyric video.
   An eclipse sits on the horizon, flowers open along the waterline, and
   red ink rises off the corona. The ink is a real fluid sim, so the
   cursor stirs it; clicks bloom ink, and the water ripples.

   The intro plays once per browser session, then the same scene keeps
   running as the home page background.
   Debug: ?edenT=<seconds> simulates to that moment and freezes there.
   Add &edenUI=0 to keep the page UI hidden (used for the poster still).
   ═══════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  const hero = document.getElementById('hero');
  if (!hero) return;
  const body = document.body, root = document.documentElement;
  const Q = new URLSearchParams(location.search);
  const DBG_T = Q.has('edenT') ? Math.max(0, parseFloat(Q.get('edenT')) || 0) : null;
  const DBG_UI = Q.get('edenUI') !== '0';
  const REDUCE = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  if (DBG_T !== null && !DBG_UI) body.classList.add('eden-poster');
  const PLAY_INTRO = DBG_T !== null || (body.classList.contains('eden-intro') && !REDUCE);

  // Intro timeline (seconds of scene time)
  const TL = { line0: 0.2, line1: 2.4, arc0: 0.8, arc1: 3.3, ink0: 3.05, fl0: 3.5, ui0: 5.6, end: 6.6 };

  // Palette (from the Eden renderer)
  const REDC = [1.0, 0.09, 0.06], HOTC = [1.0, 0.32, 0.17], SMOKE = [0.20, 0.11, 0.15];
  const FLOWER = [0.68, 0.06, 0.05];

  const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const rnd = Math.random;
  function mulberry(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

  // ── UI hand-off ──────────────────────────────────────────────────
  let uiShown = false;
  const skipBtn = document.createElement('button');
  skipBtn.id = 'eden-skip'; skipBtn.type = 'button'; skipBtn.textContent = 'Skip intro';
  function showUI() {
    if (uiShown) return;
    uiShown = true;
    if (DBG_T !== null && !DBG_UI) return;
    body.classList.remove('eden-intro');
    root.style.overflow = '';
    try { sessionStorage.setItem('edenIntroSeen', '1'); } catch (e) { }
  }

  // ── Canvas + GL ──────────────────────────────────────────────────
  const cvs = document.createElement('canvas');
  cvs.id = 'eden-canvas'; cvs.setAttribute('aria-hidden', 'true');
  hero.insertBefore(cvs, hero.firstChild);
  const gl = cvs.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, premultipliedAlpha: false, preserveDrawingBuffer: DBG_T !== null, powerPreference: 'high-performance' });
  function fail(why) {
    if (window.console) console.warn('[eden-hero] static fallback:', why);
    cvs.remove(); hero.classList.add('eden-static'); skipBtn.remove(); showUI();
  }
  if (!gl) { fail('no webgl2'); return; }
  if (!gl.getExtension('EXT_color_buffer_float')) { fail('no float render targets'); return; }

  // ── Shaders ──────────────────────────────────────────────────────
  const VS = `#version 300 es
in vec2 aPos; out vec2 vUv;
void main(){ vUv = aPos*0.5+0.5; gl_Position = vec4(aPos,0.,1.); }`;
  const HEAD = `#version 300 es
precision highp float; precision highp sampler2D;
in vec2 vUv; out vec4 o;
float hash(vec2 p){ vec3 p3 = fract(vec3(p.xyx)*0.1031); p3 += dot(p3, p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
`;
  const NB = `
  float L = texture(SRC, vUv - vec2(uTx.x,0.)).C_;
  float R = texture(SRC, vUv + vec2(uTx.x,0.)).C_;
  float T = texture(SRC, vUv + vec2(0.,uTx.y)).C_;
  float B = texture(SRC, vUv - vec2(0.,uTx.y)).C_;`;
  const nb = (src, c) => NB.replace(/SRC/g, src).replace(/C_/g, c);

  const FS = {
    curl: HEAD + `uniform sampler2D uVel; uniform vec2 uTx;
void main(){
  float L = texture(uVel, vUv - vec2(uTx.x,0.)).y, R = texture(uVel, vUv + vec2(uTx.x,0.)).y;
  float T = texture(uVel, vUv + vec2(0.,uTx.y)).x, B = texture(uVel, vUv - vec2(0.,uTx.y)).x;
  o = vec4(0.5*(R - L - T + B), 0., 0., 1.); }`,
    vort: HEAD + `uniform sampler2D uVel, uCurl; uniform vec2 uTx; uniform float uK, uDt;
void main(){` + nb('uCurl', 'x') + `
  float C = texture(uCurl, vUv).x;
  vec2 f = 0.5*vec2(abs(T)-abs(B), abs(R)-abs(L));
  f /= length(f) + 1e-4; f *= uK*C; f.y *= -1.;
  vec2 v = texture(uVel, vUv).xy + f*uDt;
  o = vec4(clamp(v, -1500., 1500.), 0., 1.); }`,
    div: HEAD + `uniform sampler2D uVel; uniform vec2 uTx;
void main(){
  float L = texture(uVel, vUv - vec2(uTx.x,0.)).x, R = texture(uVel, vUv + vec2(uTx.x,0.)).x;
  float T = texture(uVel, vUv + vec2(0.,uTx.y)).y, B = texture(uVel, vUv - vec2(0.,uTx.y)).y;
  vec2 C = texture(uVel, vUv).xy;
  if (vUv.x - uTx.x < 0.) L = -C.x; if (vUv.x + uTx.x > 1.) R = -C.x;
  if (vUv.y + uTx.y > 1.) T = -C.y; if (vUv.y - uTx.y < 0.) B = -C.y;
  o = vec4(0.5*(R - L + T - B), 0., 0., 1.); }`,
    scale: HEAD + `uniform sampler2D uTex; uniform float uK; void main(){ o = uK*texture(uTex, vUv); }`,
    pres: HEAD + `uniform sampler2D uP, uDiv; uniform vec2 uTx;
void main(){` + nb('uP', 'x') + `
  o = vec4((L + R + B + T - texture(uDiv, vUv).x)*0.25, 0., 0., 1.); }`,
    grad: HEAD + `uniform sampler2D uP, uVel; uniform vec2 uTx;
void main(){` + nb('uP', 'x') + `
  o = vec4(texture(uVel, vUv).xy - vec2(R - L, T - B), 0., 1.); }`,
    adv: HEAD + `uniform sampler2D uVel, uSrc, uDye; uniform vec2 uTx;
uniform float uDt, uDiss, uAsp, uHz, uSoft, uT, uBuoy, uAmb; uniform vec3 uMoon;
void main(){
  vec2 c = vUv - uDt*texture(uVel, vUv).xy*uTx;
  vec4 r = texture(uSrc, c) / (1. + uDiss*uDt);
#ifdef VEL
  vec3 d = texture(uDye, vUv).rgb;
  r.y += uBuoy*dot(d, vec3(0.6, 0.3, 0.1))*uDt;
  vec2 q = vUv*vec2(uAsp, 1.)*2.5;
  r.xy += uAmb*uDt*vec2(sin(q.y*3.1 + uT*0.31 + sin(q.x*1.7 - uT*0.2)), cos(q.x*2.3 - uT*0.27 + sin(q.y*2.1 + uT*0.15)));
#endif
  vec2 m = vUv - uMoon.xy; m.x *= uAsp;
  float k = smoothstep(uMoon.z - uSoft, uMoon.z + uSoft, length(m)) * smoothstep(uHz - uSoft, uHz + uSoft, vUv.y);
  o = vec4(r.xyz*k, 1.); }`,
    splat: HEAD + `uniform sampler2D uTarget; uniform float uAsp; uniform int uN; uniform vec4 uP[16]; uniform vec4 uC[16];
void main(){
  vec4 b = texture(uTarget, vUv);
  for (int i = 0; i < 16; i++) { if (i >= uN) break;
    vec2 p = vUv - uP[i].xy; p.x *= uAsp;
    b.xyz += exp(-dot(p, p)/uP[i].z)*uC[i].xyz; }
  o = vec4(b.xyz, 1.); }`,
    sky: HEAD + `uniform sampler2D uDye; uniform vec2 uRes; uniform vec4 uG; uniform float uT, uArc, uExpo, uAmp;
uniform vec4 uBead[3]; uniform vec3 uPtr;
const vec3 RING = vec3(1.0, 0.10, 0.06), HOT = vec3(1.0, 0.52, 0.38), BEADC = vec3(1.0, 0.80, 0.68);
vec3 bead(vec2 p, vec4 b, float s){
  vec2 d = (p - b.xy)/s; float d2 = dot(d, d), dd = sqrt(d2);
  float v = exp(-d2/32.)*2. + exp(-dd/22.)*0.55 + exp(-dd/110.)*0.16 + exp(-abs(d.y)/1.7)*exp(-abs(d.x)/380.)*0.65;
  if (b.w > 0.5) { for (int i = 0; i < 2; i++) { float a = i == 0 ? 0.785 : 2.356; float ca = cos(a), sa = sin(a);
    v += exp(-abs(-sa*d.x + ca*d.y)/1.1)*exp(-abs(ca*d.x + sa*d.y)/150.)*0.45; } }
  return v*b.z*BEADC; }
void main(){
  vec2 p = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  vec2 uv = gl_FragCoord.xy/uRes;
  float s = uG.w, R = uG.z;
  vec3 dye = max(texture(uDye, uv).rgb, 0.);
  vec3 haze = 1. - exp(-dye*uExpo);
  haze *= 0.80 + 0.20*hash(floor(p/max(1., 1.5*s)) + floor(uT*24.)*vec2(7.13, 3.71));
  vec2 d = p - uG.xy; float r = length(d);
  float moon = clamp((R - 1.4*s - r)/1.3 + 0.5, 0., 1.), om = 1. - moon;
  float e = (r - R)/s;
  float ang = atan(d.y, d.x); vec2 cs = vec2(cos(ang), sin(ang));
  float nv = vn(cs*5. + vec2(uT*0.12, 0.))*0.6 + vn(cs*13. + vec2(7.3, -uT*0.09))*0.4;
  float mask = om*(0.74 + 0.26*nv);
  if (uArc < 0.999) mask *= clamp((uArc*3.14159265 - abs(atan(d.x, d.y)))/0.025, 0., 1.);
  float core = exp(-(e/1.25)*(e/1.25));
  float eo = max(e, 0.);
  float glow = exp(-eo/6.)*0.5 + exp(-eo/38.)*0.2 + exp(-eo/160.)*0.07;
  vec2 pd = p - uPtr.xy;
  float amp = uAmp*(1. + 0.9*uPtr.z*exp(-dot(pd, pd)/(2.*pow(150.*s, 2.))));
  vec3 col = haze*om + (core*1.2 + glow)*mask*amp*RING + core*mask*HOT*0.30*amp;
  for (int i = 0; i < 3; i++) if (uBead[i].z > 0.) col += bead(p, uBead[i], s);
  o = vec4(col, 1.); }`,
    final: HEAD + `uniform sampler2D uSky, uFl; uniform vec2 uRes; uniform vec4 uG; uniform float uT, uLineW, uRefl; uniform vec4 uRip[8];
const vec3 RED = vec3(0.90, 0.11, 0.10);
vec3 comp(vec2 q){ vec2 uv = vec2(q.x, uRes.y - q.y)/uRes; vec4 f = texture(uFl, uv); return texture(uSky, uv).rgb*(1. - f.a) + f.rgb; }
void main(){
  vec2 p = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  vec2 uv0 = gl_FragCoord.xy/uRes;
  float s = uG.w, hz = uG.y;
  vec4 fl = texture(uFl, uv0);
  vec3 col;
  if (p.y <= hz) {
    col = texture(uSky, uv0).rgb*(1. - fl.a) + fl.rgb;
  } else {
    float dy = p.y - hz;
    float k = min(dy/(160.*s), 1.4);
    float wn = vn(vec2(p.x/(240.*s) + uT*0.35, p.y/(4.*s) - uT*0.6));
    float rx = (4.*sin(0.12*p.y/s - 2.3*uT) + 3.*sin(0.031*p.y/s + 1.1*uT + 2.*wn))*k*s;
    float sy = hz - dy - 2.*sin(0.23*p.y/s - 3.*uT)*k*s;
    float ring = 0.;
    for (int i = 0; i < 8; i++) { vec4 q = uRip[i]; if (q.w <= 0.) continue;
      vec2 dd = p - q.xy; dd.y /= 0.22; float rr = length(dd);
      float rad = q.z*95.*s + 5.*s;
      float w = exp(-pow((rr - rad)/(2.2*s), 2.))*q.w*exp(-q.z*1.0);
      float w2 = exp(-pow((rr - rad*0.6)/(1.8*s), 2.))*q.w*0.55*exp(-q.z*1.4);
      ring += w + w2; rx += (w + w2)*7.*s; }
    vec3 ref = comp(vec2(p.x + rx, sy));
    float fade = 0.55*exp(-dy/(380.*s))*(0.30 + 1.1*wn*wn);
    col = ref*fade*uRefl + RED*ring*0.30*exp(-dy/(500.*s));
    col = col*(1. - fl.a) + fl.rgb;
  }
  float ext = clamp((uLineW - abs(p.x - uG.x))/(40.*s), 0., 1.);
  float lw = 0.9*max(s, 0.75);
  col += exp(-pow((p.y - hz)/lw, 2.))*(0.22 + 0.5*exp(-pow((p.x - uG.x)/(520.*s), 2.)))*ext*RED;
  vec2 vq = (uv0 - 0.5)*vec2(1., 1.1);
  col *= clamp(1. - 0.42*pow(length(vq)*1.3, 2.4), 0., 1.);
  col = clamp(col, 0., 1.) + (hash(gl_FragCoord.xy + fract(uT*7.)*91.) - 0.5)/255.;
  o = vec4(col, 1.); }`
  };
  const MESH_VS = `#version 300 es
in vec2 aPos; in vec4 aCol; in float aF; uniform vec2 uRes; out vec4 vCol; out float vF;
void main(){ vCol = aCol; vF = aF; gl_Position = vec4(aPos.x/uRes.x*2. - 1., 1. - aPos.y/uRes.y*2., 0., 1.); gl_PointSize = aF; }`;
  const MESH_FS = `#version 300 es
precision highp float; in vec4 vCol; in float vF; out vec4 o;
float hash(vec2 p){ vec3 p3 = fract(vec3(p.xyx)*0.1031); p3 += dot(p3, p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
void main(){
  float t = vF > 0.5 ? 0.80 + 0.30*(vn(gl_FragCoord.xy/2.5)*0.55 + vn(gl_FragCoord.xy/9.)*0.45) : 1.;
  o = vec4(vCol.rgb*t*vCol.a, vCol.a); }`;
  const POINT_FS = `#version 300 es
precision highp float; in vec4 vCol; in float vF; out vec4 o;
void main(){ vec2 c = gl_PointCoord*2. - 1.; float a = max(0., 1. - dot(c, c)); o = vec4(vCol.rgb*vCol.a*a*a, 0.); }`;

  function sh(type, src) {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  }
  function prog(vs, fs, attrs) {
    const p = gl.createProgram();
    gl.attachShader(p, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
    (attrs || ['aPos']).forEach((a, i) => gl.bindAttribLocation(p, i, a));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    return { p, u: {} };
  }
  let P;
  try {
    P = {};
    for (const k in FS) if (k !== 'adv') P[k] = prog(VS, FS[k]);
    P.advV = prog(VS, FS.adv.replace('#ifdef VEL', '#define VEL\n#ifdef VEL'));
    P.advD = prog(VS, FS.adv);
    P.mesh = prog(MESH_VS, MESH_FS, ['aPos', 'aCol', 'aF']);
    P.pts = prog(MESH_VS, POINT_FS, ['aPos', 'aCol', 'aF']);
  } catch (e) { fail(e.message); return; }

  let cur = null;
  function use(p) { if (cur !== p) { gl.useProgram(p.p); cur = p; } return p; }
  function U(p, n) { return n in p.u ? p.u[n] : (p.u[n] = gl.getUniformLocation(p.p, n)); }
  function u1(p, n, v) { gl.uniform1f(U(p, n), v); }
  function u2(p, n, a, b) { gl.uniform2f(U(p, n), a, b); }
  function u3(p, n, a, b, c) { gl.uniform3f(U(p, n), a, b, c); }
  function u4(p, n, a, b, c, d) { gl.uniform4f(U(p, n), a, b, c, d); }
  function ti(p, n, unit, t) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(U(p, n), unit); }

  // Fullscreen triangle
  const quadVAO = gl.createVertexArray();
  gl.bindVertexArray(quadVAO);
  const qb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, qb);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  // Mesh/points buffer: x, y, r, g, b, a, f
  const meshVAO = gl.createVertexArray();
  gl.bindVertexArray(meshVAO);
  const mb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, mb);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 28, 0);
  gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 28, 8);
  gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 28, 24);
  gl.bindVertexArray(null);

  // ── Render targets ───────────────────────────────────────────────
  function mkTex(w, h, ifmt, fmt, type, filt) {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filt);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filt);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, ifmt, w, h, 0, fmt, type, null);
    return t;
  }
  function mkFBO(w, h, ifmt, fmt, type, filt) {
    const t = mkTex(w, h, ifmt, fmt, type, filt === undefined ? gl.LINEAR : filt);
    const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
    return { t, f, w, h, tx: [1 / w, 1 / h], free() { gl.deleteTexture(t); gl.deleteFramebuffer(f); } };
  }
  function mkDbl(w, h, ifmt, fmt, type) {
    let a = mkFBO(w, h, ifmt, fmt, type), b = mkFBO(w, h, ifmt, fmt, type);
    return { w, h, tx: a.tx, get r() { return a; }, get wr() { return b; }, swap() { const x = a; a = b; b = x; }, free() { a.free(); b.free(); } };
  }
  const HF = gl.HALF_FLOAT;
  let vel, dye, prs, div, crl, sky, flMS, flRB, flRes;
  let simKey = '';
  function bind(target) {
    if (target) { gl.bindFramebuffer(gl.FRAMEBUFFER, target.f); gl.viewport(0, 0, target.w, target.h); }
    else { gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, cvs.width, cvs.height); }
  }
  function draw(target) { bind(target); gl.bindVertexArray(quadVAO); gl.drawArrays(gl.TRIANGLES, 0, 3); }

  // ── Layout ───────────────────────────────────────────────────────
  let W = 1, H = 1, dpr = 1, G = { cx: 0, hz: 0, R: 1, s: 1 };
  let flowers = [];
  function layout() {
    const nW = Math.max(1, hero.clientWidth), nH = Math.max(1, hero.clientHeight);
    W = nW; H = nH;
    const land = W >= H * 1.05;
    let R, hz;
    if (land) { hz = H * 0.64; R = Math.min(H * 0.39, W * 0.36); }
    else { hz = H * 0.68; R = Math.min(W * 0.43, H * 0.30); }
    G = { cx: W / 2, hz, R, s: R / 420, land };
    // Page text: inside the moon on wide screens, in the sky above it on tall ones.
    // Measure the block, then shrink it if needed so it stays inside the moon / above the ring.
    hero.style.setProperty('--eden-w', (land ? R * 1.6 : W * 0.92).toFixed(1) + 'px');
    hero.style.setProperty('--eden-mark', (land ? Math.min(560, R * 1.0) : Math.min(W * 0.74, 420)).toFixed(1) + 'px');
    placeText();

    dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    if (W * H * dpr * dpr > 3.7e6) dpr = Math.sqrt(3.7e6 / (W * H));
    cvs.width = Math.round(W * dpr); cvs.height = Math.round(H * dpr);

    // Fluid grids: rebuilt only when the shape changes a lot (mobile address bars resize constantly)
    const velH = Math.round(Math.min(170, Math.max(96, H / 6.5)));
    const velW = Math.max(32, Math.round(velH * W / H));
    const dyeH = Math.round(Math.min(720, Math.max(300, H * 0.6)));
    const dyeW = Math.max(64, Math.round(dyeH * W / H));
    const key = velW + 'x' + velH;
    const old = simKey ? simKey.split('x').map(Number) : null;
    if (!old || Math.abs(old[0] - velW) / old[0] > 0.15 || Math.abs(old[1] - velH) / old[1] > 0.15) {
      [vel, dye, prs, div, crl].forEach(x => x && x.free());
      vel = mkDbl(velW, velH, gl.RG16F, gl.RG, HF);
      prs = mkDbl(velW, velH, gl.R16F, gl.RED, HF);
      div = mkFBO(velW, velH, gl.R16F, gl.RED, HF, gl.NEAREST);
      crl = mkFBO(velW, velH, gl.R16F, gl.RED, HF, gl.NEAREST);
      dye = mkDbl(dyeW, dyeH, gl.RGBA16F, gl.RGBA, HF);
      simKey = key;
    }
    // Display targets
    if (sky) sky.free();
    sky = mkFBO(cvs.width, cvs.height, gl.RGBA16F, gl.RGBA, HF);
    if (flMS) { gl.deleteFramebuffer(flMS.f); gl.deleteRenderbuffer(flMS.rb); }
    if (flRes) flRes.free();
    const samples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES));
    const rb = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, rb);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.RGBA8, cvs.width, cvs.height);
    const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, rb);
    flMS = { f, rb, w: cvs.width, h: cvs.height };
    flRes = mkFBO(cvs.width, cvs.height, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE);
    buildFlowers();
  }


  // Page text: measured, then centred (and shrunk if needed) inside the moon, or in the sky above it on tall screens.
  // Re-run whenever the block changes size (logo image loading, countdown hiding, fonts).
  const textWrap = hero.querySelector('.hero-wrap');
  function placeText() {
    if (!textWrap) return;
    const { hz, R, land } = G;
    const bh = textWrap.offsetHeight;
    let ty, kk = 1;
    if (land) {
      kk = bh ? Math.min(1, (R * 0.74) / bh) : 1;               // the block's top stays below ~0.8R, where the moon is still wide
      ty = Math.min(hz - R * 0.46, hz - R * 0.06 - bh * kk / 2);
    } else {
      const top = 70, bot = hz - R - 14;
      kk = bh ? Math.min(1, (bot - top) / bh) : 1;
      ty = (top + bot) / 2;
    }
    hero.style.setProperty('--eden-ty', ty.toFixed(1) + 'px');
    hero.style.setProperty('--eden-k', Math.max(0.55, kk).toFixed(3));
  }
  if (textWrap && 'ResizeObserver' in window) new ResizeObserver(placeText).observe(textWrap);
  window.addEventListener('load', placeText);

  // ── Flowers (the cover's five-petal bloom; geometry ported from eden3.py) ──
  function petalShape(seed) {
    const up = [], lo = [];
    for (let i = 0; i < 16; i++) {
      const s = Math.PI * i / 15, u = (1 - Math.cos(s)) / 2;
      const v = 0.5 * Math.pow(Math.sin(s), 0.52) * Math.pow(u, 0.34) * (1 + 0.07 * Math.sin(5 * s + seed));
      up.push([u, v]);
    }
    const k = 1 + 0.05 * Math.sin(seed * 3);
    for (let i = 14; i >= 1; i--) lo.push([up[i][0], -up[i][1] * k]);
    return up.concat(lo);
  }
  const PET = Array.from({ length: 7 }, (_, k) => petalShape(k * 1.7));
  function FLW(o) {
    const r = mulberry(o.seed * 7919 + 13);
    return Object.assign({ len: [0, 1, 2, 3, 4].map(() => 0.9 + 0.18 * r()), shp: [0, 1, 2, 3, 4].map(() => Math.floor(r() * 7)),
      ph: r() * 6.3, st: Array.from({ length: 9 }, () => (r() - 0.5) * 0.24), na: 0, nv: 0, rip: false }, o);
  }
  function buildFlowers() {
    const prev = flowers;
    const r = mulberry(4);
    const offs = [0.88, 1.38, 1.88, 2.38, 2.88, 3.38];
    const out = [];
    offs.forEach((o, k) => {
      [-1, 1].forEach(sg => {
        const Rf = (44 + r() * 40) * G.s * (G.land ? 1 : 1.25), sy = 0.62 + r() * 0.18, rot = (r() - 0.5) * 0.6, jt = r() * 0.1;
        const x = G.cx + sg * o * G.R;
        if (x < -Rf * 1.3 || x > W + Rf * 1.3) return;
        out.push(FLW({ x, y: G.hz - Rf * 0.38, R: Rf, sy, rot, tb: TL.fl0 + k * 0.34 + (sg > 0 ? 0.13 : 0) + jt, dur: 1.5, seed: 40 + k * 2 + (sg > 0 ? 1 : 0) }));
      });
    });
    // keep spring state and ripple flags across resizes
    out.forEach(f => { const p = prev.find(q => q.seed === f.seed); if (p) { f.na = p.na; f.nv = p.nv; f.rip = p.rip; } });
    flowers = out;
  }

  // Mesh builder
  let VB = new Float32Array(7 * 30000), nv = 0;
  function vtx(x, y, c, a, f) {
    if (nv * 7 + 7 > VB.length) { const n = new Float32Array(VB.length * 2); n.set(VB); VB = n; }
    const i = nv * 7; VB[i] = x; VB[i + 1] = y; VB[i + 2] = c[0]; VB[i + 3] = c[1]; VB[i + 4] = c[2]; VB[i + 5] = a; VB[i + 6] = f; nv++;
  }
  function seg(ax, ay, bx, by, w, c) {
    let dx = bx - ax, dy = by - ay; const l = Math.hypot(dx, dy) || 1; const nx = -dy / l * w / 2, ny = dx / l * w / 2;
    vtx(ax + nx, ay + ny, c, 1, 0); vtx(ax - nx, ay - ny, c, 1, 0); vtx(bx + nx, by + ny, c, 1, 0);
    vtx(bx + nx, by + ny, c, 1, 0); vtx(ax - nx, ay - ny, c, 1, 0); vtx(bx - nx, by - ny, c, 1, 0);
  }
  function disc(x, y, r, sy, c) {
    const n = 14;
    for (let i = 0; i < n; i++) {
      const a0 = i / n * 6.2832, a1 = (i + 1) / n * 6.2832;
      vtx(x, y, c, 1, 0); vtx(x + Math.cos(a0) * r, y + Math.sin(a0) * r * sy, c, 1, 0); vtx(x + Math.cos(a1) * r, y + Math.sin(a1) * r * sy, c, 1, 0);
    }
  }
  const C_OUT = FLOWER.map(v => v * 0.73), C_DARK = FLOWER.map(v => v * 0.16);
  function flowerMesh(f, t) {
    if (t <= f.tb) return;
    const s = G.s, k = dpr;
    const x = (f.x + 3 * s * Math.sin(t * 0.5 + f.ph)) * k, y = (f.y + 1.5 * s * Math.sin(t * 0.9 + f.ph)) * k;
    const rot = f.rot + 0.03 * Math.sin(t * 0.7 + f.ph) + f.na;
    const R = f.R * k;
    const pet = [];
    for (let i = 0; i < 5; i++) {
      const oi = ss(f.tb + i * f.dur * 0.10, f.tb + f.dur * (0.55 + 0.09 * i), t);
      if (oi <= 0) continue;
      const di = ((((i * 72 + 180) % 360) - 180) * Math.PI) / 180;
      const phi = rot - Math.PI / 2 + di * (0.12 + 0.88 * oi);
      const L = R * f.len[i] * (0.35 + 0.65 * oi);
      pet.push({ i, phi, L });
    }
    pet.sort((a, b) => Math.sin(a.phi) - Math.sin(b.phi));
    const polys = pet.map(p => {
      const c = Math.cos(p.phi), sn = Math.sin(p.phi), base = 0.04 * p.L;
      const pts = PET[f.shp[p.i]].map(q => { const px = q[0] * p.L + base, py = q[1] * p.L; return [x + px * c - py * sn, y + (px * sn + py * c) * f.sy]; });
      const cx = 0.5 * p.L + base;
      return { pts, cx: x + cx * c, cy: y + cx * sn * f.sy };
    });
    polys.forEach(P_ => { const n = P_.pts.length; for (let i = 0; i < n; i++) { const a = P_.pts[i], b = P_.pts[(i + 1) % n]; vtx(P_.cx, P_.cy, FLOWER, 1, 1); vtx(a[0], a[1], FLOWER, 1, 1); vtx(b[0], b[1], FLOWER, 1, 1); } });
    const lw = Math.max(0.9, 1.0 * s * k);
    polys.forEach(P_ => { const n = P_.pts.length; for (let i = 0; i < n; i++) { const a = P_.pts[i], b = P_.pts[(i + 1) % n]; seg(a[0], a[1], b[0], b[1], lw, C_OUT); } });
    const sa = ss(f.tb + f.dur * 0.55, f.tb + f.dur, t);
    if (sa > 0) {
      disc(x, y, 0.075 * R, 1, C_DARK);
      for (let j = 0; j < 9; j++) {
        const a = rot - Math.PI / 2 + (j - 4) * 0.30 + f.st[j];
        const ln = R * (0.28 + 0.12 * ((j * 37) % 5) / 4) * sa;
        const c = Math.cos(a), sn = Math.sin(a);
        const mx = x + c * ln * 0.5 - sn * ln * 0.05, my = y + (sn * ln * 0.5 + c * ln * 0.05) * f.sy;
        const ex = x + c * ln, ey = y + sn * ln * f.sy;
        seg(x, y, mx, my, lw, C_DARK); seg(mx, my, ex, ey, lw, C_DARK);
        disc(ex, ey, Math.max(k, 0.03 * R), 1, C_DARK);
      }
    }
  }

  // ── Ash (sparks drifting off the corona) ─────────────────────────
  const NA = 340;
  const ash = Array.from({ length: NA }, () => ({ x: 0, y: 0, vx: 0, vy: 0, life: 0, max: 1, sz: 1, b: 1 }));
  function spawnAsh(a) {
    const th = -Math.PI * (0.03 + 0.94 * rnd());
    const r0 = G.R * (1.0 + 0.25 * rnd() * rnd());
    if (rnd() < 0.3) { a.x = rnd() * W; a.y = rnd() * (G.hz - 20); }
    else { a.x = G.cx + Math.cos(th) * r0; a.y = G.hz + Math.sin(th) * r0; }
    a.vx = (rnd() - 0.5) * 14 * G.s; a.vy = -(6 + 22 * rnd()) * G.s;
    a.max = 2.5 + 5 * rnd(); a.life = a.max; a.sz = 0.8 + 1.8 * rnd() * rnd(); a.b = 0.35 + 0.65 * rnd();
  }
  let ashOn = 0;
  function stepAsh(dt, t) {
    for (const a of ash) {
      if (a.life <= 0) { if (rnd() < ashOn * dt * 1.4) spawnAsh(a); continue; }
      a.life -= dt;
      const n = Math.sin(a.y * 0.011 + t * 0.7 + a.max) + Math.sin(a.x * 0.007 - t * 0.5);
      a.vx += n * 6 * G.s * dt;
      if (ptr.on) {
        const dx = a.x - ptr.x, dy = a.y - ptr.y, d2 = dx * dx + dy * dy, rr = 130 * Math.max(G.s, 0.7);
        if (d2 < rr * rr) { const w = 1 - Math.sqrt(d2) / rr; a.vx += (ptr.vx * 0.9 + dx * 2) * w * dt; a.vy += (ptr.vy * 0.9 + dy * 2) * w * dt; }
      }
      a.vx *= 1 - 0.9 * dt; a.vy = a.vy * (1 - 0.5 * dt) - 3 * G.s * dt;
      a.x += a.vx * dt; a.y += a.vy * dt;
      const mdx = a.x - G.cx, mdy = a.y - G.hz;
      if (a.y > G.hz - 1 || mdx * mdx + mdy * mdy < (G.R - 2) * (G.R - 2)) a.life = 0;
    }
  }
  function ashMesh() {
    const k = dpr;
    for (const a of ash) {
      if (a.life <= 0) continue;
      const u = a.life / a.max, al = Math.sin(Math.PI * u) * a.b;
      const tw = 0.75 + 0.25 * Math.sin(a.x * 0.05 + a.life * 9);
      vtx(a.x * k, a.y * k, HOTC, al * tw, Math.max(1.5, a.sz * 2.2 * k * Math.max(G.s, 0.8)));
    }
  }

  // ── Interaction ──────────────────────────────────────────────────
  const ptr = { x: -1e4, y: -1e4, lx: 0, ly: 0, vx: 0, vy: 0, on: false, moved: false, glow: 0, ripD: 0, col: REDC };
  const ripples = [];
  function addRipple(x, y, amp, tNow) { ripples.push({ x, y: Math.max(y, G.hz + 3), t0: tNow, amp }); if (ripples.length > 8) ripples.shift(); }
  const vS = [], dS = [];
  function addVel(x, y, vx, vy, rad) { vS.push([x / W, 1 - y / H, Math.pow(rad / H, 2), vx * vel.h / H, -vy * vel.h / H]); }
  function addDye(x, y, c, amt, rad) { dS.push([x / W, 1 - y / H, Math.pow(rad / H, 2), c[0] * amt, c[1] * amt, c[2] * amt]); }
  function inUI(el) { return el && el.closest && el.closest('a,button,input,iframe,label,#nav'); }
  window.addEventListener('pointermove', e => {
    const r = hero.getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top;
    if (y < 0 || y > r.height || x < 0 || x > r.width) { ptr.on = false; return; }
    if (!ptr.on) { ptr.lx = x; ptr.ly = y; }
    ptr.x = x; ptr.y = y; ptr.on = true; ptr.moved = true;
  }, { passive: true });
  document.addEventListener('pointerleave', () => { ptr.on = false; });
  hero.addEventListener('pointerdown', e => {
    if (inUI(e.target)) return;
    if (!uiShown && DBG_T === null) { skip(); return; }
    const r = hero.getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top;
    if (y < G.hz - 3) bloom(x, y, 1);
    else addRipple(x, y, 1.3, t);
  });
  function bloom(x, y, k) {
    const s = Math.max(G.s, 0.7);
    for (let i = 0; i < 8; i++) {
      const a = i / 8 * 6.2832 + rnd() * 0.4;
      addVel(x + Math.cos(a) * 8 * s, y + Math.sin(a) * 8 * s, Math.cos(a) * 330 * s * k, Math.sin(a) * 330 * s * k, 22 * s);
    }
    addDye(x, y, rnd() < 0.5 ? HOTC : REDC, 1.3 * k, 34 * s);
    addDye(x, y, SMOKE, 0.5 * k, 60 * s);
  }

  // ── Ink emitters ─────────────────────────────────────────────────
  let plumeT = 0, burstDone = false;
  function plume(k, big) {
    const th = -Math.PI * (0.04 + 0.92 * rnd());
    const c = Math.cos(th), sn = Math.sin(th);
    const r0 = G.R + 8 * G.s;
    const x = G.cx + c * r0, y = G.hz + sn * r0;
    const sp = (55 + 120 * rnd()) * G.s * (big ? 2.2 : 1), tg = (rnd() - 0.5) * 90 * G.s;
    addVel(x, y, c * sp - sn * tg, sn * sp + c * tg, 40 * G.s);
    const q = rnd(), col = q < 0.12 ? SMOKE : (q < 0.30 ? HOTC : REDC);
    addDye(x, y, col, (0.55 + 0.65 * rnd()) * k * (big ? 1.5 : 1), (30 + 24 * rnd()) * G.s);
  }
  function emit(dt, t) {
    const k = ss(TL.ink0, TL.ink0 + 2.2, t);
    if (!burstDone && t >= TL.arc1) { burstDone = true; for (let i = 0; i < 16; i++) plume(1, true); }
    if (k <= 0) return;
    plumeT -= dt;
    while (plumeT <= 0) { plumeT += 0.09 + 0.24 * rnd(); plume(k, false); }
  }

  // ── Fluid step ───────────────────────────────────────────────────
  function flushSplats() {
    const p = use(P.splat);
    u1(p, 'uAsp', W / H);
    const run = (list, tgt, isVel) => {
      while (list.length) {
        const b = list.splice(0, 16), PA = new Float32Array(64), CA = new Float32Array(64);
        b.forEach((s, i) => { PA.set([s[0], s[1], s[2], 0], i * 4); CA.set(isVel ? [s[3], s[4], 0, 0] : [s[3], s[4], s[5], 0], i * 4); });
        gl.uniform1i(U(p, 'uN'), b.length); gl.uniform4fv(U(p, 'uP'), PA); gl.uniform4fv(U(p, 'uC'), CA);
        ti(p, 'uTarget', 0, tgt.r.t); draw(tgt.wr); tgt.swap();
      }
    };
    run(vS, vel, true); run(dS, dye, false);
  }
  function step(dt, t) {
    flushSplats();
    let p = use(P.curl); u2(p, 'uTx', vel.tx[0], vel.tx[1]); ti(p, 'uVel', 0, vel.r.t); draw(crl);
    p = use(P.vort); u2(p, 'uTx', vel.tx[0], vel.tx[1]); u1(p, 'uK', 22); u1(p, 'uDt', dt); ti(p, 'uVel', 0, vel.r.t); ti(p, 'uCurl', 1, crl.t); draw(vel.wr); vel.swap();
    p = use(P.div); u2(p, 'uTx', vel.tx[0], vel.tx[1]); ti(p, 'uVel', 0, vel.r.t); draw(div);
    p = use(P.scale); u1(p, 'uK', 0.8); ti(p, 'uTex', 0, prs.r.t); draw(prs.wr); prs.swap();
    p = use(P.pres); u2(p, 'uTx', vel.tx[0], vel.tx[1]); ti(p, 'uDiv', 1, div.t);
    for (let i = 0; i < 20; i++) { ti(p, 'uP', 0, prs.r.t); draw(prs.wr); prs.swap(); }
    p = use(P.grad); u2(p, 'uTx', vel.tx[0], vel.tx[1]); ti(p, 'uP', 0, prs.r.t); ti(p, 'uVel', 1, vel.r.t); draw(vel.wr); vel.swap();
    const mask = pp => {
      u1(pp, 'uAsp', W / H); u1(pp, 'uHz', 1 - G.hz / H); u3(pp, 'uMoon', G.cx / W, 1 - G.hz / H, (G.R - 1) / H); u1(pp, 'uT', t);
    };
    p = use(P.advV); mask(p); u1(p, 'uSoft', 1.2 / vel.h); u2(p, 'uTx', vel.tx[0], vel.tx[1]); u1(p, 'uDt', dt); u1(p, 'uDiss', 0.22);
    u1(p, 'uBuoy', 55); u1(p, 'uAmb', 7);
    ti(p, 'uVel', 0, vel.r.t); ti(p, 'uSrc', 1, vel.r.t); ti(p, 'uDye', 2, dye.r.t); draw(vel.wr); vel.swap();
    p = use(P.advD); mask(p); u1(p, 'uSoft', 1.0 / dye.h); u2(p, 'uTx', vel.tx[0], vel.tx[1]); u1(p, 'uDt', dt); u1(p, 'uDiss', 0.15);
    ti(p, 'uVel', 0, vel.r.t); ti(p, 'uSrc', 1, dye.r.t); draw(dye.wr); dye.swap();
  }

  // ── Per-frame update (CPU side) ──────────────────────────────────
  let t = 0, lastPtrT = 0;
  function update(dt) {
    emit(dt, t);
    ashOn = 80 * ss(TL.ink0 - 0.3, TL.ink0 + 2.5, t);
    stepAsh(dt, t);
    // pointer
    if (ptr.on && ptr.moved && dt > 0) {
      const dx = ptr.x - ptr.lx, dy = ptr.y - ptr.ly;
      ptr.vx = Math.max(-3000, Math.min(3000, dx / dt)); ptr.vy = Math.max(-3000, Math.min(3000, dy / dt));
      const sp = Math.hypot(dx, dy);
      if (sp > 0.5 && uiShown) {
        const s = Math.max(G.s, 0.7);
        if (ptr.y < G.hz - 4) {
          addVel(ptr.x, ptr.y, ptr.vx * 0.55, ptr.vy * 0.55, 26 * s);
          if (t - lastPtrT > 0.9) { lastPtrT = t; const q = rnd(); ptr.col = q < 0.18 ? SMOKE : (q < 0.5 ? HOTC : REDC); }
          addDye(ptr.x, ptr.y, ptr.col, Math.min(0.32, sp * 0.006), 24 * s);
        } else {
          ptr.ripD += sp;
          if (ptr.ripD > 70 * s) { ptr.ripD = 0; addRipple(ptr.x, ptr.y, 0.7, t); }
        }
      }
    } else { ptr.vx *= 0.8; ptr.vy *= 0.8; }
    ptr.lx = ptr.x; ptr.ly = ptr.y; ptr.moved = false;
    ptr.glow += ((ptr.on && uiShown ? 1 : 0) - ptr.glow) * Math.min(1, dt * 3);
    // flowers: a springy nudge when the cursor brushes past, and a ripple as each opens on the water
    for (const f of flowers) {
      if (ptr.on) {
        const d = Math.hypot(ptr.x - f.x, ptr.y - f.y), rr = f.R * 1.5 + 20;
        if (d < rr) f.nv += ptr.vx * 0.0011 * (1 - d / rr);
      }
      f.nv += (-16 * f.na - 3.2 * f.nv) * dt; f.na = Math.max(-0.5, Math.min(0.5, f.na + f.nv * dt));
      if (!f.rip && t >= f.tb) { f.rip = true; if (t - f.tb < 0.5) addRipple(f.x, G.hz + 4 * G.s, 0.8, t); }
    }
    // ambient ripples
    if (t > TL.fl0 && rnd() < dt * 0.45) addRipple(G.cx + (rnd() - 0.5) * W * 0.9, G.hz + (8 + rnd() * 90) * G.s, 0.45, t);
  }

  // ── Render ───────────────────────────────────────────────────────
  const RIP = new Float32Array(32);
  function render() {
    const k = dpr, s = G.s * k;
    const arc = 0.5 + 0.5 * ss(TL.arc0, TL.arc1, t);
    // sky
    let p = use(P.sky);
    u2(p, 'uRes', cvs.width, cvs.height); u4(p, 'uG', G.cx * k, G.hz * k, G.R * k, s);
    u1(p, 'uT', t); u1(p, 'uArc', arc); u1(p, 'uExpo', 1.55); u1(p, 'uAmp', 1 + 0.06 * Math.sin(t * 0.8));
    u3(p, 'uPtr', ptr.x * k, ptr.y * k, ptr.glow);
    const B = new Float32Array(12);
    if (arc > 0.5 && arc < 1) {
      const a = arc * Math.PI, kb = 0.85 * ss(TL.arc0, TL.arc0 + 0.4, t);
      [-1, 1].forEach((sg, i) => B.set([(G.cx + G.R * Math.sin(sg * a)) * k, (G.hz + G.R * Math.cos(a)) * k, kb, 0], i * 4));
    }
    if (t >= TL.arc1 - 0.05) { const kf = 1.8 * Math.exp(-(t - TL.arc1) / 0.45); if (kf > 0.01) B.set([G.cx * k, (G.hz - G.R) * k, kf, 1], 8); }
    gl.uniform4fv(U(p, 'uBead'), B);
    ti(p, 'uDye', 0, dye.r.t); draw(sky);
    // flowers + ash (multisampled), resolved to a texture
    nv = 0; ashMesh(); const nAsh = nv; flowers.forEach(f => flowerMesh(f, t));
    gl.bindFramebuffer(gl.FRAMEBUFFER, flMS.f); gl.viewport(0, 0, flMS.w, flMS.h);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    if (nv) {
      gl.bindVertexArray(meshVAO); gl.bindBuffer(gl.ARRAY_BUFFER, mb);
      gl.bufferData(gl.ARRAY_BUFFER, VB.subarray(0, nv * 7), gl.DYNAMIC_DRAW);
      gl.enable(gl.BLEND);
      if (nAsh) { p = use(P.pts); u2(p, 'uRes', cvs.width, cvs.height); gl.blendFunc(gl.ONE, gl.ONE); gl.drawArrays(gl.POINTS, 0, nAsh); }
      if (nv > nAsh) { p = use(P.mesh); u2(p, 'uRes', cvs.width, cvs.height); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.drawArrays(gl.TRIANGLES, nAsh, nv - nAsh); }
      gl.disable(gl.BLEND);
    }
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, flMS.f); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, flRes.f);
    gl.blitFramebuffer(0, 0, flMS.w, flMS.h, 0, 0, flMS.w, flMS.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
    // composite: water, reflection, ripples, waterline
    RIP.fill(0);
    ripples.forEach((r, i) => { const age = t - r.t0; if (age < 4) RIP.set([r.x * k, r.y * k, age, r.amp], i * 4); });
    p = use(P.final);
    u2(p, 'uRes', cvs.width, cvs.height); u4(p, 'uG', G.cx * k, G.hz * k, G.R * k, s); u1(p, 'uT', t);
    u1(p, 'uLineW', ss(TL.line0, TL.line1, t) * Math.max(1100 * s, (W / 2 + 60) * k));
    u1(p, 'uRefl', ss(TL.arc0, TL.arc0 + 1.8, t));
    gl.uniform4fv(U(p, 'uRip'), RIP);
    ti(p, 'uSky', 0, sky.t); ti(p, 'uFl', 1, flRes.t); draw(null);
  }

  // ── Loop, skip, visibility ───────────────────────────────────────
  let raf = 0, last = 0, visible = true;
  function tick(now) {
    raf = 0;
    if (!visible || document.hidden) return;
    const dt = Math.min(1 / 30, Math.max(0.001, (now - last) / 1000)); last = now;
    t += dt * (uiShown ? 1 : (window.__introSpeed || 1));
    update(dt); step(dt, t); render();
    if (!uiShown && t >= TL.ui0) showUI();
    raf = requestAnimationFrame(tick);
  }
  function start() { if (!raf && DBG_T === null) { last = performance.now(); raf = requestAnimationFrame(tick); } }
  function skip() {
    if (uiShown) return;
    if (t < TL.end + 1.5) {
      const to = TL.end + 1.5;
      fastForward(Math.min(t, TL.ink0 + 0.5), to, 1 / 30);
    }
    showUI();
  }
  function fastForward(from, to, dt) {
    t = from;
    while (t < to) { t += dt; update(dt); step(dt, t); }
    ripples.length = 0;
  }
  skipBtn.addEventListener('click', e => { e.stopPropagation(); skip(); });
  window.addEventListener('keydown', e => { if (!uiShown && (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ')) skip(); });
  if ('IntersectionObserver' in window) new IntersectionObserver(es => { visible = es[0].isIntersecting; if (visible) start(); }, { threshold: 0 }).observe(hero);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) start(); });
  let rz = 0;
  window.addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { layout(); if (DBG_T !== null) render(); }, 120); });
  cvs.addEventListener('webglcontextlost', e => { e.preventDefault(); cancelAnimationFrame(raf); raf = 0; fail('context lost'); });

  // ── Go ───────────────────────────────────────────────────────────
  layout();
  if (DBG_T !== null) {
    // Deterministic-ish still for checking: simulate up to edenT, render once, freeze.
    const dt = 1 / 60;
    const fake = Q.has('edenPtr');           // sweep a synthetic cursor through the last 2 s (and click once)
    let clicked = false;
    while (t < DBG_T) {
      t = Math.min(DBG_T, t + dt);
      if (fake && t > DBG_T - 2) {
        if (t >= TL.ui0) showUI();
        const u = (t - (DBG_T - 2)) / 2;
        ptr.on = true; ptr.moved = true;
        ptr.x = G.cx - G.R * 1.5 + u * G.R * 3.0; ptr.y = u < 0.6 ? G.hz - G.R * 0.75 + Math.sin(u * 14) * 60 * G.s : G.hz + 50 * G.s;
        if (!clicked && u > 0.35) { clicked = true; bloom(G.cx + G.R * 1.35, G.hz - G.R * 0.45, 1); addRipple(G.cx - G.R * 1.2, G.hz + 70 * G.s, 1.3, t); }
      }
      update(dt); step(dt, t);
    }
    render();
    if (t >= TL.ui0) showUI();
    if (Q.has('edenBench')) {               // timing: 120 full frames (sim + render), GPU-synced
      const px = new Uint8Array(4), sync = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      sync(); const a = performance.now();
      for (let i = 0; i < 120; i++) { t += dt; update(dt); step(dt, t); render(); }
      sync(); const b = performance.now();
      document.title = 'EDENBENCH ' + ((b - a) / 120).toFixed(2) + ' ms/frame @ ' + cvs.width + 'x' + cvs.height + ' sim ' + vel.w + 'x' + vel.h + ' dye ' + dye.w + 'x' + dye.h;
    }
    window.__edenReady = true;
  } else if (PLAY_INTRO) {
    hero.appendChild(skipBtn);
    start();
  } else {
    // Seen it this session (or reduced motion): start already in bloom.
    skipBtn.remove();
    fastForward(TL.ink0 + 0.5, TL.end + 2.5, 1 / 30);
    showUI();
    cvs.classList.add('eden-fadein');
    start();
  }
  window.__eden = { get t() { return t; }, G: () => G, skip };
})();
