/* archive index — numbered-box field of every swept film frame.
   Canvas field (pan / pinch / wheel zoom), tap a box to lift it out.
   Nothing ever advances on its own. */
(() => {
'use strict';
const RM = matchMedia('(prefers-reduced-motion: reduce)');
const vp = document.getElementById('vp'), cv = document.getElementById('cv'), cx = cv.getContext('2d');
const $ = id => document.getElementById(id);
const CW = 160, CH = 90, GX = 12, GY = 12, HEAD = 62, FGAP = 30, PAD = 24;
const MONO = 'ui-monospace,"SFMono-Regular","SF Mono",Menlo,Consolas,"DejaVu Sans Mono","Liberation Mono",monospace';
const RED = '229,55,44';
let D, F = [], films = [], mode = 'all', hi = null;  // hi = highlighted film index; default continuous
let allF = [], allFilms = [], cabinMap = {}, kwMap = {}, visMap = {};
let cabinFilter = '', qFilter = '', sugOn = false;
const REPO = 'jamesgillmedia/a-9lceoyxr', SUBMIT_MAIL = '';   // SUBMIT_MAIL: set to an address to prefill the mailto "To"
const ADDK = 'hollyburn-archive-adds';
let adds = [], userIdx = new Map(), sugDet = null, sugLoading = null, credits = {};
try { adds = JSON.parse(localStorage.getItem(ADDK) || '[]').filter(a => a && a.frame); } catch (e) { adds = []; }
let L = null;            // layout
let vw = 0, vh = 0, dpr = 1, TOP = 46;
let s = 1, ox = 0, oy = 0;   // screen = (world - o) * s
let dirty = true, cur = -1;  // cur = lifted frame index
let multiTouch = false, ltChromePinned = false, ltZoom = { scale: 1, x: 0, y: 0 }, ltGest = null;
// box chrome: 'boxes' (full red outlines + tags), 'dim' (~28% outlines/tags, no red fill), 'hide' (none)
const BOXK = 'archive-index-boxes', BOXV = ['boxes', 'dim', 'hide'];
let bx = 'boxes';
try { const v = localStorage.getItem(BOXK); if (BOXV.includes(v)) bx = v; } catch (e) {}

const pad4 = n => String(n).padStart(4, '0');

/* ---------- images ---------- */
const cache = new Map(); let inflight = 0; const want = [];
function img(src) {
  let e = cache.get(src);
  if (e) { if (e.ok) { cache.delete(src); cache.set(src, e); } return e.ok ? e.im : null; }
  want.push(src); return null;
}
function pump() {
  while (inflight < 14 && want.length) {
    const src = want.shift();
    if (cache.has(src)) continue;
    const im = new Image(); im.decoding = 'async';
    const e = { im, ok: false }; cache.set(src, e); inflight++;
    im.onload = () => { e.ok = true; inflight--; dirty = true; pump(); };
    im.onerror = () => { inflight--; pump(); };
    im.src = src;
  }
  // light LRU on big tier
  if (cache.size > 900) {
    let n = cache.size - 900;
    for (const [k, e] of cache) { if (n <= 0) break; if (e.ok && !k.includes('/atlas/')) { cache.delete(k); n--; } }
  }
}

/* ---------- layout ---------- */
function build(cols) {
  const r = new Float32Array(F.length * 2); const heads = [];
  let y = PAD, W = PAD * 2 + cols * CW + (cols - 1) * GX;
  if (mode === 'film') {
    films.forEach((f, k) => {
      if (k) y += FGAP;
      heads.push({ k, y });
      y += HEAD;
      f.frames.forEach((x, j) => {
        const c = j % cols, rr = (j / cols) | 0;
        r[x.g * 2] = PAD + c * (CW + GX); r[x.g * 2 + 1] = y + rr * (CH + GY);
      });
      y += Math.ceil(f.frames.length / cols) * (CH + GY) - GY;
    });
  } else {
    F.forEach((x, j) => {
      const c = j % cols, rr = (j / cols) | 0;
      r[j * 2] = PAD + c * (CW + GX); r[j * 2 + 1] = y + rr * (CH + GY);
    });
    y += Math.ceil(F.length / cols) * (CH + GY) - GY;
  }
  return { cols, r, heads, W, H: y + PAD };
}
function layout() {
  const a = vw / Math.max(1, vh - TOP);
  let best = null, bd = 1e9;
  for (let c = 5; c <= 90; c++) {
    const l = build(c); const d = Math.abs(Math.log((l.W / l.H) / a));
    if (d < bd) { bd = d; best = l; }
  }
  L = best;
}
function fitS() { return Math.min((vw - 8) / L.W, (vh - TOP - 6) / L.H); }
function minS() { return fitS() * 0.85; }
function maxS() { return Math.max(vw, vh) * 0.9 / CW; }
function fit(anim) { const t = fitS(); go(t, L.W / 2 - vw / 2 / t, L.H / 2 - (vh + TOP) / 2 / t, anim); }
function clamp() {
  s = Math.min(maxS(), Math.max(minS(), s));
  const ww = L.W * s, wh = L.H * s;
  // keep some of the field on screen; centre if it is smaller than the view
  const mx = ww < vw ? (L.W / 2 - vw / 2 / s) : null;
  const my = wh < vh - TOP ? (L.H / 2 - (vh + TOP) / 2 / s) : null;
  ox = mx !== null ? mx : Math.min(L.W - vw / s + 40 / s, Math.max(-40 / s, ox));
  oy = my !== null ? my : Math.min(L.H - vh / s + 60 / s, Math.max(-(TOP + 40) / s, oy));
}
let anim = null;
function go(ts, tx, ty, a) {
  if (!a || RM.matches) { s = ts; ox = tx; oy = ty; clamp(); dirty = true; return; }
  const s0 = s, x0 = ox, y0 = oy, t0 = performance.now(), dur = 420;
  anim = t => {
    let k = Math.min(1, (t - t0) / dur); k = 1 - Math.pow(1 - k, 3);
    // interpolate in log-scale, keep centre path smooth
    s = s0 * Math.pow(ts / s0, k);
    const c0x = x0 + vw / 2 / s0, c0y = y0 + vh / 2 / s0, c1x = tx + vw / 2 / ts, c1y = ty + vh / 2 / ts;
    ox = c0x + (c1x - c0x) * k - vw / 2 / s; oy = c0y + (c1y - c0y) * k - vh / 2 / s;
    dirty = true;
    if (k >= 1) { anim = null; clamp(); }
  };
}
function zoomAt(f, px, py) {
  const wx = ox + px / s, wy = oy + py / s;
  s = Math.min(maxS(), Math.max(minS(), s * f));
  ox = wx - px / s; oy = wy - py / s; clamp(); dirty = true;
}
function focusOn(g, a) {   // centre a frame at a readable size
  const x = L.r[g * 2], y = L.r[g * 2 + 1];
  const ts = Math.max(s, Math.min(maxS(), Math.min(vw, vh) * 0.32 / CW));
  go(ts, x + CW / 2 - vw / 2 / ts, y + CH / 2 - (vh + TOP) / 2 / ts, a);
}

/* ---------- draw ---------- */
function resize() {
  const ctr = L ? centreFrame() : -1;
  dpr = Math.min(2.5, window.devicePixelRatio || 1);
  vw = innerWidth; vh = innerHeight;
  cv.width = Math.round(vw * dpr); cv.height = Math.round(vh * dpr);
  const chrome = document.getElementById('chrome');
  TOP = chrome ? chrome.getBoundingClientRect().height : document.querySelector('.top').getBoundingClientRect().height;
  document.documentElement.style.setProperty('--chrome-h', TOP + 'px');
  if (!F.length) return;
  const fitted = !L || s <= fitS() * 1.05;
  layout();
  if (fitted || ctr < 0) fit(false); else { const ts = s; go(ts, L.r[ctr * 2] + CW / 2 - vw / 2 / ts, L.r[ctr * 2 + 1] + CH / 2 - vh / 2 / ts, false); }
  if (cur >= 0) placeLift(false);
  dirty = true;
}
function centreFrame() {
  const wx = ox + vw / 2 / s, wy = oy + vh / 2 / s; let b = -1, bd = 1e18;
  for (let g = 0; g < F.length; g++) { const dx = L.r[g * 2] + CW / 2 - wx, dy = L.r[g * 2 + 1] + CH / 2 - wy, d = dx * dx + dy * dy; if (d < bd) { bd = d; b = g; } }
  return b;
}
function draw() {
  want.length = 0;
  cx.setTransform(dpr, 0, 0, dpr, 0, 0);
  cx.fillStyle = '#0a0b0d'; cx.fillRect(0, 0, vw, vh);
  cx.imageSmoothingEnabled = true; cx.imageSmoothingQuality = 'high';
  const bw = CW * s, bh = CH * s, dev = bw * dpr;
  const tier = dev <= 100 ? 0 : dev <= 300 ? 1 : 2;
  const x0 = ox - CW, x1 = ox + vw / s, y0 = oy - CH, y1 = oy + vh / s;
  const oa = bw < 7 ? .2 : bw < 18 ? .36 : bw < 40 ? .55 : .72;
  const lw = bw < 30 ? 1 / dpr * Math.max(1, dpr * .75) : 1;
  const showNum = bw >= 58, fs = Math.max(8.5, Math.min(12.5, bw * .072));
  const vis = [];
  for (let g = 0; g < F.length; g++) {
    const wx = L.r[g * 2], wy = L.r[g * 2 + 1];
    if (wx < x0 || wx > x1 || wy < y0 || wy > y1) continue;
    vis.push(g);
  }
  // atlases first (needed for tier 0 and as a fallback)
  for (const g of vis) {
    const x = F[g], f = films[x.f];
    const sx = (wxS(g)), sy = (wyS(g));
    let drawn = false;
    if (tier >= 1) {
      const slug = f.slug, id = x.id;
      let im = img((tier === 2 ? 'media/l/' : 'media/l/') + slug + '/' + id + '.webp');
      if (!im) im = img('media/l/' + slug + '/' + id + '.webp'); // deploy-trimmed: s falls back to l
      if (!im && tier === 2) im = img('media/l/' + slug + '/' + id + '.webp');
      if (im) { drawContain(im, 0, 0, im.naturalWidth, im.naturalHeight, sx, sy, bw, bh); drawn = true; }
    }
    if (!drawn) {
      const at = img(f.atlas.src);
      if (at) {
        const j = x.j, a = f.atlas;
        cx.drawImage(at, (j % a.cols) * a.cw, ((j / a.cols) | 0) * a.ch, a.cw, a.ch, sx, sy, bw, bh);
      } else { cx.fillStyle = '#141619'; cx.fillRect(sx, sy, bw, bh); }
    }
  }
  // veil for non-highlighted films
  if (hi !== null) {
    cx.fillStyle = 'rgba(10,11,13,.72)';
    for (const g of vis) if (F[g].f !== hi) cx.fillRect(wxS(g) - 1, wyS(g) - 1, bw + 2, bh + 2);
  }
  // outlines (box chrome: boxes / dim / hide)
  const BA = bx === 'dim' ? .28 : 1;
  if (bx !== 'hide') {
  cx.lineWidth = lw;
  cx.strokeStyle = `rgba(${RED},${(hi !== null ? oa * .35 : oa) * BA})`;
  cx.beginPath();
  for (const g of vis) if (hi === null || F[g].f !== hi) { const sx = wxS(g), sy = wyS(g); cx.rect(snap(sx) + lw / 2, snap(sy) + lw / 2, snap(bw) - lw, snap(bh) - lw); }
  cx.stroke();
  if (hi !== null) {
    cx.lineWidth = Math.max(lw, bw > 40 ? 1.5 : 1); cx.strokeStyle = `rgba(${RED},${BA})`; cx.beginPath();
    for (const g of vis) if (F[g].f === hi) { const sx = wxS(g), sy = wyS(g); cx.rect(snap(sx) + .5, snap(sy) + .5, snap(bw) - 1, snap(bh) - 1); }
    cx.stroke();
  }
  if (hov >= 0 && cur < 0) {
    cx.lineWidth = 1.5; cx.strokeStyle = `rgba(255,255,255,${bx === 'dim' ? .45 : 1})`; cx.strokeRect(wxS(hov), wyS(hov), bw, bh);
  }
  if (cur >= 0) { cx.lineWidth = 2; cx.strokeStyle = `rgba(${RED},${BA})`; cx.strokeRect(wxS(cur) - 1, wyS(cur) - 1, bw + 2, bh + 2); }
  }
  // numerals: red tag in the top-left corner, like the boxed sheet
  if (showNum && bx !== 'hide') {
    cx.font = `500 ${fs}px ${MONO}`; cx.textBaseline = 'middle';
    const th = Math.round(fs + 5), tw = cx.measureText('0000').width + 7;
    for (const g of vis) {
      const dim = hi !== null && F[g].f !== hi;
      const sx = snap(wxS(g)), sy = snap(wyS(g));
      if (bx === 'dim') {   // no red fill: faint red numeral on a dark chip
        cx.fillStyle = 'rgba(10,11,13,.35)'; cx.fillRect(sx, sy, tw, th);
        cx.fillStyle = `rgba(${RED},${dim ? .14 : .3})`;
      } else {
        cx.fillStyle = dim ? 'rgba(120,36,30,.8)' : `rgb(${RED})`;
        cx.fillRect(sx, sy, tw, th);
        cx.fillStyle = dim ? 'rgba(255,255,255,.45)' : '#fff';
      }
      cx.fillText(pad4(F[g].n), sx + 3.5, sy + th / 2 + .5);
    }
  }
  // film headers (by-film order)
  if (mode === 'film') {
    const hs = HEAD * s;
    for (const h of L.heads) {
      const sy = (h.y - oy) * s; if (sy > vh || sy + hs < -2) continue;
      const f = films[h.k], on = hi === h.k;
      const sx = (PAD - ox) * s, ex = (L.W - PAD - ox) * s;
      const redOn = on && bx === 'boxes';
      cx.strokeStyle = redOn ? `rgba(${RED},.9)` : on ? 'rgba(255,255,255,.4)' : 'rgba(255,255,255,.12)'; cx.lineWidth = 1;
      cx.beginPath(); cx.moveTo(sx, snap(sy + hs * .82) + .5); cx.lineTo(ex, snap(sy + hs * .82) + .5); cx.stroke();
      const ts = Math.min(15, hs * .36);
      if (ts >= 6.5) {
        cx.textBaseline = 'alphabetic';
        cx.font = `400 ${ts}px "Julius Sans One",sans-serif`;
        cx.fillStyle = on ? '#fff' : (hi !== null ? 'rgba(238,240,242,.45)' : 'rgba(238,240,242,.86)');
        const label = f.title.toLowerCase();
        const lx = Math.max(sx, 12), rx = Math.min(ex, vw - 12);
        if (rx - lx < ts * 6) continue;
        cx.fillText(label, lx, sy + hs * .66, Math.max(10, rx - lx - ts * 11));
        cx.font = `400 ${Math.max(6, ts * .78)}px ${MONO}`;
        cx.fillStyle = redOn ? `rgb(${RED})` : on ? '#fff' : 'rgba(150,157,162,.9)';
        const rng = pad4(f.frames[0].n) + '–' + pad4(f.frames[f.frames.length - 1].n);
        const w = cx.measureText(rng).width; cx.fillText(rng, rx - w, sy + hs * .66);
      }
    }
  }
  pump();
  let a = 1e9, z = -1;
  for (const g of vis) { const sx = wxS(g), sy = wyS(g); if (sx + bw > 0 && sx < vw && sy + bh > TOP && sy < vh) { a = Math.min(a, F[g].n); z = Math.max(z, F[g].n); } }
  $('lvl').textContent = z > 0 ? pad4(a) + '–' + pad4(z) : '';
}
const wxS = g => (L.r[g * 2] - ox) * s, wyS = g => (L.r[g * 2 + 1] - oy) * s;
const snap = v => Math.round(v * dpr) / dpr;
function drawContain(im, sx, sy, sw, sh, dx, dy, dw, dh) {
  const r = Math.min(dw / sw, dh / sh), w = sw * r, h = sh * r;
  cx.fillStyle = '#050506'; cx.fillRect(dx, dy, dw, dh);
  cx.drawImage(im, sx, sy, sw, sh, dx + (dw - w) / 2, dy + (dh - h) / 2, w, h);
}
function loop(t) {
  if (anim) anim(t);
  if (glide) glide(t);
  if (dirty) { dirty = false; draw(); }
  requestAnimationFrame(loop);
}

/* ---------- hit test ---------- */
function hit(px, py) {
  const wx = ox + px / s, wy = oy + py / s;
  for (let g = 0; g < F.length; g++) {
    const x = L.r[g * 2], y = L.r[g * 2 + 1];
    if (wx >= x && wx <= x + CW && wy >= y && wy <= y + CH) return g;
  }
  return -1;
}

/* ---------- input ---------- */
const P = new Map(); let pinch = null, tap = null, glide = null, hov = -1, vel = [0, 0, 0];
vp.addEventListener('pointerdown', e => {
  vp.setPointerCapture(e.pointerId); anim = null; glide = null;
  P.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (P.size === 1) tap = { x: e.clientX, y: e.clientY, t: performance.now(), moved: false };
  if (P.size === 2) { const [a, b] = [...P.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 }; tap = null; }
});
vp.addEventListener('pointermove', e => {
  if (!P.has(e.pointerId)) {
    if (e.pointerType === 'mouse') { const h = hit(e.clientX, e.clientY); if (h !== hov) { hov = h; dirty = true; } }
    return;
  }
  const p = P.get(e.pointerId), dx = e.clientX - p.x, dy = e.clientY - p.y;
  p.x = e.clientX; p.y = e.clientY;
  if (P.size === 1) {
    if (tap && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) > 7) { tap.moved = true; vp.classList.add('drag'); }
    if (!tap || tap.moved) {
      ox -= dx / s; oy -= dy / s; clamp(); dirty = true;
      const t = performance.now(); vel = [dx, dy, t];
    }
  } else if (P.size === 2 && pinch) {
    const [a, b] = [...P.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    ox -= (mx - pinch.mx) / s; oy -= (my - pinch.my) / s;
    zoomAt(d / pinch.d, mx, my);
    pinch = { d, mx, my };
  }
});
function up(e) {
  if (!P.has(e.pointerId)) return;
  P.delete(e.pointerId); vp.classList.remove('drag');
  if (P.size === 1) { const [a] = [...P.values()]; pinch = null; tap = null; vel = [0, 0, 0]; a && (a.x = a.x); }
  if (P.size) return;
  pinch = null;
  if (tap && !tap.moved && e.type === 'pointerup' && performance.now() - tap.t < 600) {
    const g = hit(e.clientX, e.clientY); if (g >= 0) openLift(g, true);
  } else if (tap && tap.moved && !RM.matches && performance.now() - vel[2] < 60) {
    let vx = vel[0], vy = vel[1];
    glide = () => { vx *= .92; vy *= .92; ox -= vx / s; oy -= vy / s; clamp(); dirty = true; if (Math.abs(vx) + Math.abs(vy) < .3) glide = null; };
  }
  tap = null;
}
vp.addEventListener('pointerup', up); vp.addEventListener('pointercancel', up);
vp.addEventListener('pointerleave', () => { if (hov >= 0) { hov = -1; dirty = true; } });
vp.addEventListener('wheel', e => {
  if (!lt.hidden) return;
  e.preventDefault(); anim = null; glide = null;
  const k = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? vh : 1;
  if (!e.ctrlKey && (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY))) {
    ox += (e.deltaX || e.deltaY) * k / s; clamp(); dirty = true; return;
  }
  zoomAt(Math.exp(-e.deltaY * k * (e.ctrlKey ? .01 : .0018)), e.clientX, e.clientY);
}, { passive: false });
vp.addEventListener('dblclick', e => e.preventDefault());
function onSafariGesture(e) {
  e.preventDefault(); // same as pre-fix: block Safari page-zoom
  if (e.type === 'gesturestart') {
    sw = null;
    multiTouch = true;
    ltGest = { scale0: ltZoom.scale, x0: ltZoom.x, y0: ltZoom.y };
  } else if (e.type === 'gesturechange' && ltGest) {
    const lift = document.getElementById('lt');
    if (lift && !lift.hidden && cur >= 0) {
      let scale = Math.max(1, Math.min(6, ltGest.scale0 * (e.scale || 1)));
      ltZoom = scale <= 1.02 ? { scale: 1, x: 0, y: 0 } : { scale, x: ltGest.x0, y: ltGest.y0 };
      applyLtZoom();
    }
  } else if (e.type === 'gestureend') {
    ltGest = null;
    multiTouch = false;
    if (ltZoom.scale <= 1.02) { ltZoom = { scale: 1, x: 0, y: 0 }; applyLtZoom(); }
  }
}
['gesturestart', 'gesturechange', 'gestureend'].forEach(t => document.addEventListener(t, onSafariGesture, { passive: false }));

/* ---------- lifted frame ---------- */
const lt = $('lt'), fig = $('ltfig'), lo = $('ltlo'), hiImg = $('lthi');
let pushed = false, liftRect = null;
function visPort() {
  const vv = window.visualViewport;
  if (vv && vv.height) return { w: vv.width, h: vv.height, x: vv.offsetLeft || 0, y: vv.offsetTop || 0 };
  return { w: innerWidth, h: innerHeight, x: 0, y: 0 };
}
function liftTarget(g) {
  const x = F[g]; const ar = (x.w && x.h) ? x.w / x.h : 16 / 9;
  const vp = visPort();
  const narrow = vp.w < 560;
  const chrome = $('chrome');
  const cr = chrome ? chrome.getBoundingClientRect() : { bottom: TOP || 46 };
  const sab = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sab')) || 0;
  const tagH = 24, capH = narrow ? 112 : 88, navH = narrow ? 56 : 0;
  const side = narrow ? 16 : 72;
  const top = Math.max(cr.bottom, vp.y) + 8 + tagH;
  const bottomReserve = capH + navH + Math.max(sab, 8) + 8;
  const aw = Math.max(80, vp.w - side * 2);
  const ah = Math.max(80, (vp.y + vp.h) - top - bottomReserve);
  const bw = CW * s;
  let w = Math.max(3 * bw, Math.min(aw, narrow ? aw : 900));
  w = Math.min(w, aw, 1280);
  let h = w / ar; if (h > ah) { h = ah; w = h * ar; }
  return { w, h, x: vp.x + side + (aw - w) / 2, y: top + Math.max(0, (ah - h) / 2) };
}
function placeLift(animate) {
  const t = liftTarget(cur); liftRect = t;
  fig.style.width = t.w + 'px'; fig.style.height = t.h + 'px';
  fig.classList.remove('anim');
  fig.style.transform = `translate(${t.x}px,${t.y}px)`;
  if (animate && !RM.matches) {
    // FLIP from the box on the field
    const bx = wxS(cur), by = wyS(cur), bw = CW * s, bh = CH * s;
    const r = Math.min(bw / t.w, bh / t.h);
    fig.style.transform = `translate(${bx + (bw - t.w * r) / 2}px,${by + (bh - t.h * r) / 2}px) scale(${r})`;
    fig.getBoundingClientRect();
    fig.classList.add('anim');
    fig.style.transform = `translate(${t.x}px,${t.y}px)`;
  }
}
function fillLift() {
  const x = F[cur], f = films[x.f], n = pad4(x.n);
  const lsrc = 'media/l/' + f.slug + '/' + x.id + '.webp', hsrc = 'media/l/' + f.slug + '/' + x.id + '.webp';
  lo.onerror = () => { if (lo.dataset.fb !== '1') { lo.dataset.fb = '1'; lo.src = hsrc; } };
  lo.removeAttribute('data-fb');
  lo.src = lsrc; hiImg.classList.remove('on'); hiImg.onload = () => hiImg.classList.add('on'); hiImg.src = hsrc;
  $('lttag').textContent = n;
  const pos = (cabinFilter || qFilter) ? (' · ' + (cur + 1) + ' of ' + F.length) : (' / ' + pad4(F.length));
  $('ltnum').textContent = 'no. ' + n + pos;
  $('lttitle').textContent = f.title;
  $('lttitle').setAttribute('aria-pressed', hi === x.f ? 'true' : 'false');
  $('lttc').textContent = 'frame ' + x.i + ' of ' + f.frames.length + ' · ' + x.tc;
  fig.setAttribute('aria-label', 'Frame ' + n + ', ' + f.title + ', ' + x.tc);
  preloadNeighbours(cur);
  renderTags();
  resetLtZoom();
}
function preloadNeighbours(g) {
  // Safelight archive open-frame: keep nearby media/l ready for scrub
  for (let k = g - 4; k <= g + 4; k++) {
    if (k < 0 || k >= F.length) continue;
    const y = F[k];
    new Image().src = 'media/l/' + films[y.f].slug + '/' + y.id + '.webp';
  }
}
function openLift(g, animate, fromHash) {
  const was = cur >= 0; cur = g;
  // make sure the box is on screen behind the lift
  const sx = wxS(g), sy = wyS(g);
  if (sx < 0 || sy < TOP || sx + CW * s > vw || sy + CH * s > vh) focusOn(g, false);
  lt.hidden = false; fillLift(); placeLift(animate && !was);
  const h = hashFor(F[g].n);
  if (!fromHash) {
    if (!was && !pushed) { history.pushState({ lift: 1 }, '', location.pathname + location.search + h); pushed = true; }
    else history.replaceState(history.state, '', location.pathname + location.search + h);
  }
  dirty = true; $('ltx').focus({ preventScroll: true });
}
function step(d) {
  if (cur < 0) return; const g = cur + d; if (g < 0 || g >= F.length) return;
  openLift(g, false);
}
function closeLift(fromPop) {
  if (cur < 0) return;
  const g = cur; cur = -1; lt.hidden = true; dirty = true; $('addp').hidden = true;
  resetLtZoom();
  const sx = wxS(g), sy = wyS(g);
  if (sx < 0 || sy < TOP || sx + CW * s > vw || sy + CH * s > vh) focusOn(g, false);
  if (!fromPop) { if (pushed) { pushed = false; history.back(); } else history.replaceState(null, '', location.pathname + location.search + hashFor(0)); }
  else pushed = false;
}
$('ltx').onclick = () => closeLift(); $('ltbg').onclick = () => closeLift();
$('ltprev').onclick = () => step(-1); $('ltnext').onclick = () => step(1);
$('lttitle').onclick = () => { setHi(hi === F[cur].f ? null : F[cur].f); $('lttitle').setAttribute('aria-pressed', hi === F[cur].f ? 'true' : 'false'); };
/* Quick scrub on the lifted frame, ported from Safelight tools-02/js/archive.js
   (open-frame drag: the reel player's feel — one frame every 12 px after a 10 px
   horizontal start). Scrubs the current filtered set, in page/gallery order.
   Wheel steps nearby frames on desktop; arrows already call step(). */
let sw = null, wheelAcc = 0;
function applyLtZoom() {
  const box = $('ltbox'); if (!box) return;
  box.style.transformOrigin = 'center center';
  box.style.transform = (ltZoom.scale === 1 && !ltZoom.x && !ltZoom.y)
    ? '' : `translate(${ltZoom.x}px,${ltZoom.y}px) scale(${ltZoom.scale})`;
  if (ltZoom.scale <= 1.02) { ltChromePinned = false; setLtChromeVisible(true); }
  else if (!ltChromePinned) setLtChromeVisible(false);
}
function resetLtZoom() {
  ltZoom = { scale: 1, x: 0, y: 0 }; ltGest = null; ltChromePinned = false; applyLtZoom();
}
function setLtChromeVisible(show) {
  document.body.classList.toggle('lt-zoom-hide', !show);
}
/* Minimal multi-touch guard only: never preventDefault, keep listeners passive
   so single-finger scrub matches the pre-pinch build. */
fig.addEventListener('touchstart', e => {
  if (e.touches.length > 1) { multiTouch = true; sw = null; }
}, { passive: true });
fig.addEventListener('touchend', e => { if (e.touches.length < 2) multiTouch = false; }, { passive: true });
fig.addEventListener('touchcancel', e => { if (e.touches.length < 2) multiTouch = false; }, { passive: true });
fig.addEventListener('pointerdown', e => {
  if (e.button && e.button !== 0) return;
  if (multiTouch) { sw = null; return; }
  sw = { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, id: e.pointerId, g0: cur, scrub: false };
  try { fig.setPointerCapture(e.pointerId); } catch (err) {}
});
fig.addEventListener('pointermove', e => {
  if (multiTouch) { sw = null; return; }
  if (!sw || sw.id !== e.pointerId || cur < 0) return;
  const tx = e.clientX - sw.x0, ty = e.clientY - sw.y0;
  if (ltZoom.scale > 1.02) {
    ltZoom.x += e.clientX - sw.x; ltZoom.y += e.clientY - sw.y;
    sw.x = e.clientX; sw.y = e.clientY; sw.scrub = true; applyLtZoom(); return;
  }
  // drag across: scrub, a frame every 12 px (the reel player's feel)
  if (!sw.scrub && Math.abs(tx) > 10 && Math.abs(tx) > Math.abs(ty)) { sw.scrub = true; fig.classList.remove('anim'); }
  if (sw.scrub) {
    const j = Math.max(0, Math.min(F.length - 1, sw.g0 + Math.round(tx / 12)));
    if (j !== cur) openLift(j, false);
  }
});
function endScrub(e) {
  if (!sw || sw.id !== e.pointerId) return;
  const dx = e.clientX - sw.x0, dy = e.clientY - sw.y0, was = sw.scrub; sw = null;
  if (multiTouch) return;
  if (ltZoom.scale > 1.02) {
    // single tap while zoomed: bring caption/chrome back (or hide again)
    if (!was && Math.abs(dx) < 10 && Math.abs(dy) < 10) {
      const show = document.body.classList.contains('lt-zoom-hide');
      ltChromePinned = show;
      setLtChromeVisible(show);
    }
    return;
  }
  if (was) return;
  if (dy > 70 && Math.abs(dy) > Math.abs(dx) * 1.3) closeLift();
}
fig.addEventListener('pointerup', endScrub);
fig.addEventListener('pointercancel', endScrub);
fig.style.touchAction = 'none';
lt.addEventListener('wheel', e => {
  if (lt.hidden || cur < 0 || e.target.closest('.addp')) return;
  e.preventDefault();
  const d = e.deltaY !== 0 ? e.deltaY : e.deltaX;
  if (!d) return;
  wheelAcc += d;
  const unit = 40;
  while (Math.abs(wheelAcc) >= unit) {
    step(wheelAcc > 0 ? 1 : -1);
    wheelAcc -= Math.sign(wheelAcc) * unit;
  }
}, { passive: false });
addEventListener('popstate', () => { if (cur >= 0) closeLift(true); else readHash(); });


/* ---------- modes, highlight, films list ---------- */
function setMode(m, keep) {
  if (m === mode) return;
  const ctr = cur >= 0 ? cur : centreFrame(); const fitted = s <= fitS() * 1.05;
  mode = m; layout();
  document.querySelectorAll('.modes:not(.boxsw) button').forEach(b => b.setAttribute('aria-pressed', b.dataset.mode === m ? 'true' : 'false'));
  if (fitted) fit(false); else { go(s, L.r[ctr * 2] + CW / 2 - vw / 2 / s, L.r[ctr * 2 + 1] + CH / 2 - vh / 2 / s, false); }
  if (!keep && cur < 0) history.replaceState(null, '', location.pathname + location.search + hashFor(0));
  dirty = true;
}
document.querySelectorAll('.modes:not(.boxsw) button').forEach(b => b.onclick = () => setMode(b.dataset.mode));
function setHi(k) {
  hi = k; dirty = true;
  document.querySelectorAll('#filmlist button').forEach(b => b.setAttribute('aria-pressed', String(+b.dataset.k === k || (b.dataset.k === '' && k === null))));
}
const fl = $('films'), fb = $('filmsbtn');
fb.onclick = () => { fl.hidden = !fl.hidden; fb.setAttribute('aria-expanded', String(!fl.hidden)); };
function buildList() {
  const ol = $('filmlist'); ol.innerHTML = '';
  const none = document.createElement('li'); none.className = 'none';
  none.innerHTML = '<button type="button" data-k="" aria-pressed="true"><span class="r">0001–' + pad4(F.length) + '</span><span class="t">all pages</span></button>';
  ol.appendChild(none);
  films.forEach((f, k) => {
    const li = document.createElement('li'); const b = document.createElement('button'); b.type = 'button'; b.dataset.k = k;
    b.setAttribute('aria-pressed', 'false');
    b.innerHTML = '<span class="r"></span><span class="t"></span>';
    b.querySelector('.r').textContent = pad4(f.frames[0].n) + '–' + pad4(f.frames[f.frames.length - 1].n);
    b.querySelector('.t').textContent = f.title;
    li.appendChild(b); ol.appendChild(li);
  });
  ol.onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.k === '') { setHi(null); return; }
    const k = +b.dataset.k; setHi(k);
    const f = films[k], a = f.frames[0].g, z = f.frames[f.frames.length - 1].g;
    // frame the film's own boxes (short films sit in the first columns, not across the whole width)
    let x0 = 1e9, x1 = -1e9;
    for (let g = a; g <= z; g++) { x0 = Math.min(x0, L.r[g * 2]); x1 = Math.max(x1, L.r[g * 2] + CW); }
    const y0 = L.r[a * 2 + 1] - (mode === 'film' ? HEAD : 0), y1 = L.r[z * 2 + 1] + CH;
    const ts = Math.min(maxS() * .5, Math.max(fitS(), Math.min((vw - 40) / (x1 - x0), (vh - TOP - 40) / (y1 - y0))));
    go(ts, (x0 + x1) / 2 - vw / 2 / ts, (y0 + y1) / 2 - (vh + TOP) / 2 / ts, true);
    fl.hidden = true; fb.setAttribute('aria-expanded', 'false');
  };
}
$('fit').onclick = () => { glide = null; fit(true); };

addEventListener('keydown', e => {
  const typing = e.target.closest && e.target.closest('input, textarea, select');
  if (e.key === 'Escape') {
    if (closeSheets()) return;
    const cw = $('cabinwrap');
    if (cw && cw.open) { cw.open = false; return; }
    if (cur >= 0) closeLift(); else if (!fl.hidden) { fl.hidden = true; fb.setAttribute('aria-expanded', 'false'); } else if (hi !== null) setHi(null); else if (cabinFilter || qFilter) { setFilters('', ''); }
    return;
  }
  if (typing) return;
  if (cur >= 0) {
    if (e.key === 'ArrowRight') { e.preventDefault(); step(1); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
    if (e.key === 'ArrowDown') { e.preventDefault(); step(L.cols); }
    if (e.key === 'ArrowUp') { e.preventDefault(); step(-L.cols); }
    return;
  }
  if (e.target.closest && e.target.closest('button, input, textarea, summary')) return;
  const P2 = 60;
  if (e.key === '+' || e.key === '=') zoomAt(1.4, vw / 2, vh / 2);
  else if (e.key === '-' || e.key === '_') zoomAt(1 / 1.4, vw / 2, vh / 2);
  else if (e.key === '0') fit(true);
  else if (e.key === 'ArrowRight') { ox += P2 / s; clamp(); dirty = true; }
  else if (e.key === 'ArrowLeft') { ox -= P2 / s; clamp(); dirty = true; }
  else if (e.key === 'ArrowDown') { oy += P2 / s; clamp(); dirty = true; }
  else if (e.key === 'ArrowUp') { oy -= P2 / s; clamp(); dirty = true; }
});

/* ---------- deep links: #n=0142, #order=continuous, #film=slug ---------- */
function hashFor(n) {
  const q = [];
  if (n) q.push('n=' + pad4(n));
  if (mode === 'all') q.push('order=continuous');
  if (mode === 'film') q.push('order=page');
  if (bx !== 'boxes') q.push('boxes=' + bx);
  return q.length ? '#' + q.join('&') : '';
}
function setBoxes(v, fromHash) {
  if (!BOXV.includes(v)) return;
  bx = v; document.body.dataset.boxes = v; dirty = true;
  try { localStorage.setItem(BOXK, v); } catch (e) {}
  document.querySelectorAll('.boxsw button').forEach(b => b.setAttribute('aria-pressed', b.dataset.boxes === v ? 'true' : 'false'));
  if (!fromHash) history.replaceState(history.state, '', location.pathname + location.search + hashFor(cur >= 0 ? F[cur].n : 0));
}
document.querySelectorAll('.boxsw button').forEach(b => b.onclick = () => setBoxes(b.dataset.boxes));
setBoxes(bx, true);
function readHash() {
  const q = new URLSearchParams(location.hash.slice(1));
  const bq = q.get('boxes'); if (bq) setBoxes(bq, true);
  const o = q.get('order');
  if (o === 'page' || o === 'film') setMode('film', true);
  else setMode('all', true);
  const fs = q.get('film'); if (fs) { const k = films.findIndex(f => f.slug === fs); if (k >= 0) setHi(k); }
  const n = parseInt(q.get('n'), 10);
  const g = Number.isFinite(n) ? F.findIndex(x => x.n === n) : -1;
  if (g >= 0) { focusOn(g, false); openLift(g, false, true); }
  else if (cur >= 0) closeLift(true);
}

/* ---------- filters ---------- */
function hay(x) {
  const bits = [x.title, x.alt, x.page, x.file, x.tc, x.id];
  (x.c || []).forEach(id => { const c = cabinMap[id]; bits.push(id); if (c) bits.push(c.label); });
  (x.k || []).forEach(id => { const k = kwMap[id]; bits.push(id); if (k) bits.push(k.label); });
  (x.v || []).forEach(id => { const v = visMap[id]; bits.push(id); if (v) bits.push(v.label); });
  const u = userIdx.get(x.id); if (u) bits.push(...u.labels);
  if (sugOn) (x.s || []).forEach(t => bits.push(sugLabel(t)));
  const film = allFilms[x.f0];
  if (film) {
    bits.push(film.meta, film.slug);
    // gallery titles are often the first photo's caption, not every frame's
    if (!(film.slug || '').startsWith('gal-')) bits.push(film.title);
  }
  return bits.filter(Boolean).join(' ').toLowerCase();
}
function normQ(s) {
  return String(s || '').toLowerCase().replace(/[-–—_/]+/g, ' ').replace(/\s+/g, ' ').trim();
}
function match(x) {
  if (cabinFilter && !(x.c || []).includes(cabinFilter)
      && !(userIdx.get(x.id) || { cabins: new Set() }).cabins.has(cabinFilter)
      && !(sugOn && (x.s || []).includes('c:' + cabinFilter))) return false;
  if (!qFilter) return true;
  const h = normQ(hay(x)), q = normQ(qFilter);
  if (!q) return true;
  // phrase match (chip labels, "First Lake", "Ski jump") so short tokens like "ski" do not hit "skiing"
  return h.includes(q);
}
function sugLabel(t) {
  const [k, id] = t.split(':');
  return k === 'c' ? ((cabinMap[id] || {}).label || id) : ((kwMap[id] || {}).label || id);
}
function filterQS() {
  const p = new URLSearchParams();
  if (cabinFilter) p.set('cabin', cabinFilter);
  if (qFilter) p.set('q', qFilter);
  if (sugOn) p.set('sug', '1');
  const s = p.toString();
  return s ? '?' + s : '';
}
function writeFilterURL() {
  const h = hashFor(cur >= 0 && F[cur] ? F[cur].n : 0);
  history.replaceState(history.state, '', location.pathname + filterQS() + h);
}
function readQuery() {
  const p = new URLSearchParams(location.search);
  cabinFilter = p.get('cabin') || '';
  qFilter = p.get('q') || '';
  sugOn = p.get('sug') === '1';
  const qi = $('q'); if (qi && qi.value !== qFilter) qi.value = qFilter;
}
function setFilters(cabin, q, fromURL) {
  cabinFilter = cabin || '';
  qFilter = (q || '').trim();
  const qi = $('q'); if (qi && qi.value !== qFilter) qi.value = qFilter;
  applyFilter(!fromURL);
}
function applyFilter(pushURL) {
  const keepN = cur >= 0 && F[cur] ? F[cur].n : null;
  const wasHiSlug = (hi !== null && films[hi]) ? films[hi].slug : null;
  F = []; films = [];
  const groups = new Map();
  allF.forEach(x => {
    if (!match(x)) return;
    let g = groups.get(x.f0);
    if (!g) {
      const src = allFilms[x.f0];
      g = { slug: src.slug, title: src.title, meta: src.meta, atlas: src.atlas, srcW: src.srcW, srcH: src.srcH, frames: [] };
      groups.set(x.f0, g);
      films.push(g);
    }
    g.frames.push(x);
    x.g = F.length;
    F.push(x);
  });
  films.forEach((f, k) => f.frames.forEach(x => { x.f = k; }));
  if (wasHiSlug) {
    const k = films.findIndex(f => f.slug === wasHiSlug);
    hi = k >= 0 ? k : null;
  } else hi = null;
  updateCount();
  updateFilterUI();
  buildList();
  if (F.length) { if (vw) { layout(); fit(false); } }
  else { L = { cols: 1, r: new Float32Array(0), heads: [], W: 400, H: 240 }; }
  dirty = true;
  if (keepN != null) {
    const g = F.findIndex(x => x.n === keepN);
    if (g >= 0) { cur = g; if (!lt.hidden) { fillLift(); placeLift(false); } }
    else { cur = -1; lt.hidden = true; }
  }
  if (pushURL !== false) writeFilterURL();
}
function updateCount() {
  const total = D ? D.count : allF.length;
  const pages = films.length;
  let t = F.length.toLocaleString('en-US');
  if (cabinFilter || qFilter) t += ' of ' + total.toLocaleString('en-US');
  t += ' images · ' + pages.toLocaleString('en-US') + ' pages';
  if (!(cabinFilter || qFilter)) t += ' · 0001–' + pad4(total);
  const el = $('count'); if (el) el.textContent = t;
}
function updateFilterUI() {
  const sum = $('cabinsum');
  if (sum) {
    if (cabinFilter && cabinMap[cabinFilter]) {
      const c = cabinMap[cabinFilter];
      sum.innerHTML = '';
      sum.appendChild(document.createTextNode(c.label + ' '));
      const n = document.createElement('span'); n.className = 'n'; n.textContent = String(F.length);
      sum.appendChild(n);
    } else {
      sum.textContent = 'Cabins';
    }
  }
  const clr = $('clearf');
  if (clr) clr.disabled = !(cabinFilter || qFilter);
  $('sugtog').setAttribute('aria-pressed', String(sugOn));
  document.querySelectorAll('#cabinlist button').forEach(b => {
    b.setAttribute('aria-pressed', String((b.dataset.id || '') === cabinFilter));
  });
  document.querySelectorAll('#chips .chip').forEach(b => {
    const cab = b.dataset.cabin || '';
    const q = b.dataset.q || '';
    const on = (!!cab === !!cabinFilter && (!cab || cab === cabinFilter))
      && (!!q === !!qFilter && (!q || q.toLowerCase() === qFilter.toLowerCase()));
    // pressed if this chip's specified fields match, and it doesn't require a field that's empty
    const cabOK = !cab || cab === cabinFilter;
    const qOK = !q || q.toLowerCase() === qFilter.toLowerCase();
    const active = (cab || q) && cabOK && qOK && (cab ? !!cabinFilter : true) && (q ? !!qFilter : true)
      && (cab ? cabinFilter === cab : true);
    b.setAttribute('aria-pressed', String(!!active && (cab ? cabinFilter === cab : true) && (q ? q.toLowerCase() === qFilter.toLowerCase() : !cabinFilter || !cab)));
    // simpler: chip is on when every field it sets is the current filter, and at least one field is set
    const matchC = !cab || cab === cabinFilter;
    const matchQ = !q || q.toLowerCase() === qFilter.toLowerCase();
    const used = (cab && cabinFilter === cab) || (q && qFilter && q.toLowerCase() === qFilter.toLowerCase());
    b.setAttribute('aria-pressed', String(!!used && matchC && matchQ));
  });
}
function buildCabinList() {
  const ol = $('cabinlist'); if (!ol) return;
  ol.innerHTML = '';
  const none = document.createElement('li'); none.className = 'none';
  none.innerHTML = '<button type="button" data-id="" aria-pressed="true"><span class="r"></span><span class="t">all cabins</span></button>';
  none.querySelector('.r').textContent = (D.cabins || []).length ? String((D.cabins || []).reduce((n, c) => n + (c.count || 0), 0)) : '';
  ol.appendChild(none);
  (D.cabins || []).forEach(c => {
    const li = document.createElement('li'); li.dataset.find = (c.label + ' ' + c.id).toLowerCase();
    const b = document.createElement('button'); b.type = 'button'; b.dataset.id = c.id;
    b.setAttribute('aria-pressed', 'false');
    b.innerHTML = '<span class="r"></span><span class="t"></span>';
    b.querySelector('.r').textContent = String(c.count);
    b.querySelector('.t').textContent = c.label;
    li.appendChild(b); ol.appendChild(li);
  });
  ol.onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    const id = b.dataset.id || '';
    setFilters(id === cabinFilter ? '' : id, qFilter);
    const wrap = $('cabinwrap'); if (wrap) wrap.open = false;
  };
  const find = $('cabinfind');
  if (find) find.oninput = () => {
    const q = find.value.trim().toLowerCase();
    ol.querySelectorAll('li').forEach(li => {
      if (li.classList.contains('none')) { li.hidden = !!q; return; }
      li.hidden = q && !(li.dataset.find || '').includes(q);
    });
  };
}
function buildChips() {
  const row = $('chips'); if (!row) return;
  row.innerHTML = '';
  (D.suggested || []).forEach(ch => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'chip'; b.setAttribute('role', 'listitem');
    b.dataset.cabin = ch.cabin || '';
    b.dataset.q = ch.q || '';
    b.setAttribute('aria-pressed', 'false');
    const label = document.createTextNode(ch.label);
    b.appendChild(label);
    const n = document.createElement('span'); n.className = 'n'; n.textContent = String(ch.count);
    b.appendChild(n);
    b.onclick = () => {
      const cab = ch.cabin || '';
      const q = ch.q || '';
      const on = (cab ? cabinFilter === cab : true) && (q ? qFilter.toLowerCase() === q.toLowerCase() : true)
        && (cab || q) && (cab ? cabinFilter === cab : !false) && ((cab && cabinFilter === cab) || (q && qFilter.toLowerCase() === q.toLowerCase()));
      if (on) {
        setFilters(cab ? '' : cabinFilter, q ? '' : qFilter);
      } else {
        setFilters(cab || cabinFilter, q || (cab ? qFilter : q) || q);
      }
    };
    row.appendChild(b);
  });
}

/* ---------- tags in the lifted view: confirmed · suggested (OCR) · yours, pending ---------- */
function ensureSug() {
  if (sugDet) return Promise.resolve(sugDet);
  return sugLoading || (sugLoading = fetch('data/suggested.json').then(r => r.json()).then(j => (sugDet = j.items || {})).catch(() => (sugDet = {})));
}
fetch('data/additions.json').then(r => r.ok ? r.json() : null).then(j => {
  if (j) j.additions.forEach(a => { (credits[a.frame] = credits[a.frame] || []).push(a); });
}).catch(() => {});
function rebuildUserIdx() {
  userIdx = new Map();
  adds.forEach(a => {
    const u = userIdx.get(a.frame) || { cabins: new Set(), labels: [] };
    if (a.cabin) u.cabins.add(a.cabin);
    if (a.label) u.labels.push(a.label);
    userIdx.set(a.frame, u);
  });
  const pend = adds.filter(a => a.status !== 'sent').length;
  const b = $('subbtn'); b.hidden = !pend; $('subn').textContent = String(pend);
}
function saveAdds() { try { localStorage.setItem(ADDK, JSON.stringify(adds)); } catch (e) {} rebuildUserIdx(); }
function tg(cls, text, meta) {
  const el = document.createElement('span'); el.className = 'tg ' + cls;
  el.appendChild(document.createTextNode(text));
  if (meta) { const m = document.createElement('span'); m.className = 'm'; m.textContent = meta; el.appendChild(m); }
  return el;
}
function showSbox(box) {
  document.querySelectorAll('.lt-sbox').forEach(n => n.remove());
  if (!box) return;
  const d = document.createElement('div'); d.className = 'lt-sbox';
  d.style.cssText = 'left:' + box[0] * 100 + '%;top:' + box[1] * 100 + '%;width:' + box[2] * 100 + '%;height:' + box[3] * 100 + '%';
  $('ltbox').appendChild(d);
}
function renderTags() {
  const x = F[cur]; const row = $('lttags'); row.textContent = ''; showSbox(null);
  if (!x) return;
  (x.c || []).forEach(id => {
    const c = cabinMap[id]; const cr = (credits[x.id] || []).find(a => a.cabin === id);
    row.appendChild(tg('conf', c ? c.label : id, cr ? 'added by ' + cr.by + ' · ' + cr.date : ''));
  });
  (x.v || []).forEach(id => {
    const v = visMap[id];
    row.appendChild(tg('vis', v ? v.label : id, 'in the photo'));
  });
  (credits[x.id] || []).filter(a => a.kind !== 'cabin').forEach(a => row.appendChild(tg('conf', a.label || a.id, 'added by ' + a.by + ' · ' + a.date)));
  (x.s || []).forEach(t => {
    const el = tg('sug', sugLabel(t), 'suggested'); el.title = 'Read from text in the photo by OCR. Not confirmed. Tap to outline where.';
    el.onclick = () => ensureSug().then(det => {
      const h = ((det[x.id] || []).find(z => z.t + ':' + z.id === t)); if (!h) return;
      el.querySelector('.m').textContent = 'suggested · “' + h.text + '” · ' + Math.round(h.conf * 100) + '%'; showSbox(h.box);
    });
    row.appendChild(el);
  });
  adds.filter(a => a.frame === x.id).forEach(a => {
    const el = tg('mine', a.label, a.status === 'sent' ? 'yours, sent' : 'yours, pending');
    const rm = document.createElement('button'); rm.type = 'button'; rm.textContent = '×'; rm.setAttribute('aria-label', 'Remove');
    rm.onclick = () => { adds = adds.filter(z => z !== a); saveAdds(); renderTags(); if (cabinFilter || qFilter) applyFilter(false); };
    el.appendChild(rm); row.appendChild(el);
  });
}
const addp = $('addp');
function openAdd() {
  const sel = $('addcabin');
  if (sel.options.length < 2) (D.cabins || []).slice().sort((a, b) => a.label.localeCompare(b.label, 'en', { numeric: true })).forEach(c => {
    const o = document.createElement('option'); o.value = c.id; o.textContent = c.label; sel.appendChild(o);
  });
  const x = F[cur]; $('addfor').textContent = 'no. ' + pad4(x.n) + ' · ' + (x.title || '').slice(0, 70);
  $('addcabin').value = ''; $('addtag').value = ''; $('addnote').value = '';
  try { $('addby').value = localStorage.getItem(ADDK + '-by') || ''; } catch (e) {}
  addp.hidden = false; $('addcabin').focus();
}
$('ltadd').onclick = () => { if (cur >= 0) openAdd(); };
$('addx').onclick = () => { addp.hidden = true; };
addp.onsubmit = e => {
  e.preventDefault(); const x = F[cur]; if (!x) return;
  const cab = $('addcabin').value, tag = $('addtag').value.trim().slice(0, 80), note = $('addnote').value.trim().slice(0, 300), by = $('addby').value.trim().slice(0, 60);
  if (!cab && !tag) { $('addtag').focus(); return; }
  try { localStorage.setItem(ADDK + '-by', by); } catch (er) {}
  const base = { frame: x.id, n: x.n, page: x.page, title: (x.title || '').slice(0, 100), note, by, ts: new Date().toISOString(), status: 'pending' };
  const put = a => { if (!adds.some(z => z.frame === a.frame && (z.cabin || z.label.toLowerCase()) === (a.cabin || a.label.toLowerCase()))) adds.push(a); };
  if (cab) put({ ...base, cabin: cab, label: (cabinMap[cab] || {}).label || cab });
  if (tag) put({ ...base, label: tag });
  saveAdds(); addp.hidden = true; renderTags(); if (cabinFilter || qFilter) applyFilter(false);
};
function closeSheets() {
  let any = false;
  ['addp', 'subsheet', 'aboutsheet'].forEach(id => { const el = $(id); if (!el.hidden) { el.hidden = true; any = true; } });
  return any;
}
/* submit: prefilled GitHub issue (primary) or mailto (fallback). Nothing is sent from the page itself. */
function payload() {
  const todo = adds.filter(a => a.status !== 'sent');
  const by = (todo.find(a => a.by) || {}).by || '';
  return { site: 'hollyburn-archive', version: 1, submitted: new Date().toISOString(), by,
    items: todo.map(a => ({ frame: a.frame, n: a.n, page: a.page, title: a.title, cabin: a.cabin || '', label: a.label, note: a.note, by: a.by, ts: a.ts })) };
}
$('subbtn').onclick = () => {
  const json = JSON.stringify(payload(), null, 1);
  $('subjson').value = json;
  const intro = 'Tag submission from the Hollyburn archive viewer. An editor reviews each item before it is added.\n\n';
  let body = intro + '```json\n' + json + '\n```\n', long = false;
  let gh = 'https://github.com/' + REPO + '/issues/new?labels=tag-submission&title=' + encodeURIComponent('Tag submission (' + payload().items.length + ')') + '&body=' + encodeURIComponent(body);
  if (gh.length > 7000) { long = true; body = intro + 'The JSON is on your clipboard. Paste it between the fences:\n\n```json\n\n```\n'; gh = gh.split('&body=')[0] + '&body=' + encodeURIComponent(body); }
  let mb = intro + json; const mlong = encodeURIComponent(mb).length > 1800;
  if (mlong) mb = intro + 'Please paste the copied JSON here:\n\n';
  $('subgh').href = gh;
  $('submail').href = 'mailto:' + SUBMIT_MAIL + '?subject=' + encodeURIComponent('Hollyburn archive tag submission') + '&body=' + encodeURIComponent(mb);
  $('submsg').textContent = (long || mlong ? 'Your list is long, so the JSON is copied to your clipboard when you press a button below; paste it into the message. ' : '')
    + (SUBMIT_MAIL ? '' : 'The email button opens a blank “To”; address it to the archive editor. ') + 'After you send, these show as “yours, sent”.';
  $('subsheet').hidden = false;
  $('subsheet')._long = long || mlong;
  // public repo metadata (no key): if Issues are switched off the GitHub button would 404, so say so
  $('subgh').hidden = false;
  fetch('https://api.github.com/repos/' + REPO).then(r => r.ok ? r.json() : null).then(j => {
    if (j && j.has_issues === false) {
      $('subgh').hidden = true;
      $('submsg').textContent = 'GitHub issues are not switched on for this archive yet, so use email (or copy the JSON and send it to the editor). ' + $('submsg').textContent;
    }
  }).catch(() => {});
};
const copyJSON = () => { try { navigator.clipboard.writeText($('subjson').value); } catch (e) { $('subjson').select(); } };
$('subcopy').onclick = () => { copyJSON(); $('submsg').textContent = 'Copied.'; };
['subgh', 'submail'].forEach(id => $(id).addEventListener('click', () => {
  if ($('subsheet')._long) copyJSON();
  const ids = new Set(JSON.parse($('subjson').value).items.map(i => i.frame + '|' + i.ts));
  adds.forEach(a => { if (ids.has(a.frame + '|' + a.ts)) a.status = 'sent'; }); saveAdds(); if (cur >= 0) renderTags();
}));
$('subclose').onclick = () => { $('subsheet').hidden = true; };
$('aboutbtn').onclick = () => { $('aboutsheet').hidden = false; };
$('aboutclose').onclick = () => { $('aboutsheet').hidden = true; };
['subsheet', 'aboutsheet'].forEach(id => $(id).addEventListener('click', e => { if (e.target.id === id) $(id).hidden = true; }));
$('sugtog').onclick = () => { sugOn = !sugOn; $('sugtog').setAttribute('aria-pressed', String(sugOn)); applyFilter(true); };
rebuildUserIdx();

/* ---------- boot ---------- */
fetch('data/index.json').then(r => r.json()).then(d => {
  D = d; allFilms = d.films;
  allFilms.forEach((f, k) => f.frames.forEach((x, j) => { x.f0 = k; x.j = j; allF.push(x); }));
  cabinMap = Object.fromEntries((d.cabins || []).map(c => [c.id, c]));
  kwMap = Object.fromEntries((d.keywords || []).map(k => [k.id, k]));
  visMap = Object.fromEntries((d.visual || []).map(k => [k.id, k]));
  buildCabinList();
  buildChips();
  const qi = $('q');
  if (qi) {
    let t = 0;
    const runQ = () => { clearTimeout(t); setFilters(cabinFilter, qi.value); };
    qi.addEventListener('input', () => { clearTimeout(t); t = setTimeout(runQ, 160); });
    qi.addEventListener('change', runQ);
    // iOS/Safari "Search" key on type=search fires a search event; Enter is unreliable there
    qi.addEventListener('search', ev => { ev.preventDefault(); runQ(); });
    qi.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); runQ(); } });
  }
  const clr = $('clearf');
  if (clr) clr.onclick = () => { const find = $('cabinfind'); if (find) find.value = ''; setFilters('', ''); };
  document.addEventListener('click', ev => {
    const wrap = $('cabinwrap');
    if (wrap && wrap.open && !wrap.contains(ev.target)) wrap.open = false;
  });
  readQuery();
  applyFilter(false);
  resize();
  films.forEach(f => img(f.atlas.src));
  allFilms.forEach(f => img(f.atlas.src));
  pump();
  if (location.hash) readHash();
  requestAnimationFrame(loop);
});
addEventListener('resize', resize);
if (window.visualViewport) {
  visualViewport.addEventListener('resize', () => { if (cur >= 0) placeLift(false); });
  visualViewport.addEventListener('scroll', () => { if (cur >= 0) placeLift(false); });
}
if (document.fonts) document.fonts.ready.then(() => { dirty = true; });
})();
