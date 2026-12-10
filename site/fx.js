// Wander's three moods, carried from the intro into the whole app:
//   sunset   warm light blooming from below, embers rising, thin horizon glints  (going out, the light)
//   aurora   magenta, violet, blue and cyan haze drifting, fine stars twinkling   (Wander thinking for you)
//   stardust emerald and cyan specks drawn towards a bright core                 (collecting, memory)
// One atmosphere runs at a time. Every atmosphere fades to nothing well before the top edge, so the
// top of each screen stays the plain base colour and the iOS status bar keeps blending in.
const RM = matchMedia('(prefers-reduced-motion: reduce)');
const rnd = (a, b) => a + Math.random() * (b - a);
const PAL = {
  sunset: { blobs: [['255,197,61', .55], ['255,106,61', .7], ['255,90,122', .45]] },
  aurora: { blobs: [['255,79,216', .5], ['139,92,246', .6], ['59,130,246', .5], ['34,211,238', .4]] },
  stardust: { blobs: [['52,211,153', .45], ['45,212,191', .3]] },
  embers: { blobs: [['255,140,61', .22]] },
};

let cv = null, g = null, raf = 0, W = 0, H = 0, dpr = 1, host = null;
let cur = null, prev = null, fade = 1, t0 = performance.now(), last = 0;

function make(mood, o = {}) {
  const n = o.count ?? (mood === 'stardust' ? 70 : mood === 'aurora' ? 46 : 34);
  return {
    mood, k: o.intensity ?? 1, speed: o.speed ?? 1, bloomY: o.bloomY ?? .92, stars: o.stars ?? mood === 'aurora',
    parts: Array.from({ length: n }, () => ({ x: Math.random(), y: rnd(.3, 1.1), v: rnd(.012, .04), s: rnd(.6, 1.9), ph: rnd(0, 7), h: mood === 'stardust' ? rnd(150, 185) : rnd(18, 46), a: rnd(0, 7), r: rnd(.05, .5), w: rnd(.1, .35) * (Math.random() < .5 ? -1 : 1) })),
  };
}
function size() {
  if (!cv) return; const r = cv.getBoundingClientRect(); dpr = Math.min(2, devicePixelRatio || 1);
  W = Math.max(1, r.width); H = Math.max(1, r.height); cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
}
function draw(m, alpha, t, dt) {
  const k = m.k * alpha; if (k <= .002) return;
  const P = PAL[m.mood] || PAL.sunset, sp = m.speed;
  g.globalCompositeOperation = 'lighter';
  if (m.mood === 'sunset' || m.mood === 'embers') {
    // light blooming up from below the content
    P.blobs.forEach(([rgb, a], i) => {
      const x = W * (.5 + Math.sin(t * .18 * sp + i * 2.2) * .22), y = H * m.bloomY + Math.cos(t * .23 * sp + i) * 18, r = Math.max(W, 380) * (.55 + i * .08);
      const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, `rgba(${rgb},${a * k * .55})`); gr.addColorStop(1, `rgba(${rgb},0)`);
      g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
    });
    if (m.mood === 'sunset') for (let i = 0; i < 3; i++) {
      const y = H * m.bloomY - 34 - i * 11, w = W * (.5 - i * .12), x = W / 2 - w / 2 + Math.sin(t * .9 * sp + i) * 10;
      g.fillStyle = `rgba(255,150,90,${(.16 - i * .04) * k})`; g.fillRect(x, y, w, 1.5);
    }
    m.parts.forEach(p => {
      p.y -= p.v * dt * sp * .5; p.x += Math.sin(t * .8 + p.ph) * .0004 * sp;
      if (p.y < .05) { p.y = rnd(.85, 1.05); p.x = Math.random(); }
      const life = Math.min(1, (p.y - .05) / .5), tw = .55 + .45 * Math.sin(t * 3 + p.ph);
      g.fillStyle = `hsla(${p.h},100%,66%,${.85 * life * tw * k})`; g.beginPath(); g.arc(p.x * W, p.y * H, p.s, 0, 7); g.fill();
    });
  } else if (m.mood === 'aurora') {
    P.blobs.forEach(([rgb, a], i) => {
      const s = t * .22 * sp + i * 1.7, x = W * (.5 + Math.cos(s) * .3 + Math.sin(s * 1.6) * .1), y = H * (.62 + Math.sin(s * 1.2) * .2), r = Math.max(W, 380) * (.5 + Math.sin(t * .7 + i) * .06);
      const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, `rgba(${rgb},${a * k * .5})`); gr.addColorStop(1, `rgba(${rgb},0)`);
      g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
    });
    if (m.stars) m.parts.forEach(p => {
      const tw = Math.max(0, Math.sin(t * 1.6 * sp + p.ph)); if (tw < .15) return;
      const x = (p.x + Math.sin(t * .05 * sp + p.ph) * .02) * W, y = (.22 + p.y * .7) * H;
      g.fillStyle = `rgba(255,255,255,${tw * .8 * k})`; g.beginPath(); g.arc(x, y, p.s * .7, 0, 7); g.fill();
    });
  } else {
    // stardust: a soft emerald core low on the page, specks drifting round it
    const cx = W * .5, cy = H * .72, R = Math.max(W, H) * .6;
    P.blobs.forEach(([rgb, a], i) => { const r = R * (.7 + i * .25) * (1 + Math.sin(t * .6 + i) * .05); const gr = g.createRadialGradient(cx, cy, 0, cx, cy, r); gr.addColorStop(0, `rgba(${rgb},${a * k * .4})`); gr.addColorStop(1, `rgba(${rgb},0)`); g.fillStyle = gr; g.fillRect(cx - r, cy - r, r * 2, r * 2); });
    m.parts.forEach(p => {
      p.a += p.w * dt * .08 * sp; const rr = p.r * R * 1.3, x = cx + Math.cos(p.a) * rr, y = cy + Math.sin(p.a) * rr * .7 - (1 - p.r) * 30, tw = .5 + .5 * Math.sin(t * 2.4 + p.ph);
      g.fillStyle = `hsla(${p.h},85%,${62 + p.s * 6}%,${.7 * tw * k})`; g.beginPath(); g.arc(x, y, p.s * .8, 0, 7); g.fill();
    });
  }
  g.globalCompositeOperation = 'source-over';
}
function loop(now) {
  raf = 0; if (!cv || !cur) return;
  const dt = Math.min(3, (now - (last || now)) / 16.7); last = now;
  const t = (now - t0) / 1000;
  if (fade < 1) fade = Math.min(1, fade + dt * .016 / 1.1);
  g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
  if (prev && fade < 1) draw(prev, 1 - fade, t, dt); else prev = null;
  draw(cur, fade, t, dt);
  if (!RM.matches && !document.hidden) raf = requestAnimationFrame(loop);
}
function kick() { if (!raf && cv && cur) raf = requestAnimationFrame(loop); }
document.addEventListener('visibilitychange', () => { last = 0; kick(); });
addEventListener('resize', () => { size(); kick(); });

// put the one atmosphere canvas into `el` (a page or overlay) with a mood; null removes it
export function atmos(el, mood, o = {}) {
  if (!cv) { cv = document.createElement('canvas'); cv.className = 'fxatmos'; cv.setAttribute('aria-hidden', 'true'); g = cv.getContext('2d'); }
  if (!el || !mood) { cur = null; prev = null; cv.remove(); host = null; return; }
  const same = cur && cur.mood === mood && host === el;
  if (host !== el) { el.prepend(cv); host = el; size(); }
  if (same) { Object.assign(cur, { k: o.intensity ?? cur.k, speed: o.speed ?? cur.speed, bloomY: o.bloomY ?? cur.bloomY, stars: o.stars ?? cur.stars }); }
  else { prev = cur; cur = make(mood, o); fade = prev || !o.instant ? 0 : 1; }
  kick();
}
export const atmosMood = () => cur?.mood || null;

// one-off particle moments, drawn on a layer above everything
let bc = null, bg = null, bits = [], braf = 0;
function bctx() {
  if (!bc) { bc = document.createElement('canvas'); bc.className = 'fxburst'; bc.setAttribute('aria-hidden', 'true'); document.body.append(bc); bg = bc.getContext('2d'); }
  const d = Math.min(2, devicePixelRatio || 1); if (bc.width !== Math.round(innerWidth * d)) { bc.width = Math.round(innerWidth * d); bc.height = Math.round(innerHeight * d); }
  return d;
}
let safeT = null;
const TOPCLEAR = () => { if (safeT == null) { const d = document.createElement('div'); d.style.cssText = 'position:fixed;top:0;height:env(safe-area-inset-top);visibility:hidden'; document.body.append(d); safeT = d.offsetHeight; d.remove(); } return safeT + 64; };
function bloop(now) {
  braf = 0; const d = bctx(); bg.setTransform(d, 0, 0, d, 0, 0); bg.clearRect(0, 0, innerWidth, innerHeight); bg.globalCompositeOperation = 'lighter';
  const top = TOPCLEAR();
  bits = bits.filter(b => {
    const p = Math.min(1, (now - b.t0) / b.dur); if (p >= 1) { b.done?.(); return false; } if (p < 0) return true;
    const e = b.ease(p), x = b.x0 + (b.x1 - b.x0) * e + Math.sin(p * 9 + b.ph) * b.wob * (1 - p), y = b.y0 + (b.y1 - b.y0) * e + b.arc * Math.sin(p * Math.PI);
    if (y < top) return true;   // nothing drawn under the status bar
    const a = b.alpha(p), rr = b.s * (b.grow ? (1 - p * .5) : 1); bg.fillStyle = `hsla(${b.h},${b.sat}%,${b.l}%,${a * .22})`; bg.beginPath(); bg.arc(x, y, rr * 3.2, 0, 7); bg.fill(); bg.fillStyle = `hsla(${b.h},${b.sat}%,${b.l}%,${a})`; bg.beginPath(); bg.arc(x, y, rr, 0, 7); bg.fill();
    return true;
  });
  bg.globalCompositeOperation = 'source-over';
  if (bits.length) braf = requestAnimationFrame(bloop);
}
const eio = p => p < .5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2, ein = p => p * p * p, eout = p => 1 - Math.pow(1 - p, 3);
const centre = el => { const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };

// stardust gathers into `at` (an element or [x,y]), then streams into `to` and makes it pulse
export function collect(at, to, { hue = 158, delay = 0, onLand } = {}) {
  if (RM.matches) { onLand?.(); return; }
  const [cx, cy] = Array.isArray(at) ? at : centre(at), now = performance.now() + delay, N = 46;
  for (let i = 0; i < N; i++) {
    const a = rnd(0, 7), r = rnd(90, 200);
    bits.push({ t0: now + rnd(0, 120), dur: to ? 1000 : 800, x0: cx + Math.cos(a) * r, y0: cy + Math.sin(a) * r, x1: cx + rnd(-10, 10), y1: cy + rnd(-10, 10), arc: 0, wob: 14, ph: rnd(0, 7), ease: p => eio(Math.min(1, p / .7)), s: rnd(1.4, 3), h: i % 5 ? hue + rnd(-12, 22) : 48, sat: 90, l: rnd(60, 78), alpha: p => Math.min(1, p * 3) * (to ? (p > .93 ? (1 - p) * 14 : 1) : 1 - Math.max(0, p - .7) / .3) * .95 });
  }
  if (to) {
    const go = performance.now() + delay + 940;
    setTimeout(() => {
      const t = typeof to === 'function' ? to() : to; if (!t || !t.isConnected) { onLand?.(); return; }
      const [tx, ty] = centre(t); let landed = false;
      for (let i = 0; i < 30; i++) bits.push({ t0: go + i * 14, dur: rnd(620, 820), x0: cx + rnd(-10, 10), y0: cy + rnd(-10, 10), x1: tx + rnd(-5, 5), y1: ty + rnd(-5, 5), arc: rnd(-90, -30), wob: 6, ph: rnd(0, 7), ease: ein, s: rnd(1.6, 3), grow: 1, h: hue + rnd(-10, 25), sat: 90, l: rnd(62, 80), alpha: p => p < .9 ? .95 : (1 - p) * 9.5,
        done: () => { if (landed) return; landed = true; t.classList.remove('fx-land'); void t.offsetWidth; t.classList.add('fx-land'); haptic('double'); onLand?.(); } });
      if (!braf) braf = requestAnimationFrame(bloop);
    }, Math.max(0, go - performance.now() - 5));
  }
  if (!braf) braf = requestAnimationFrame(bloop);
}
// a few embers rising from an element's top edge
export function embers(from, n = 22) {
  if (RM.matches || !from) return;
  const r = from.getBoundingClientRect(), now = performance.now();
  for (let i = 0; i < n; i++) { const x = rnd(r.left + 20, r.right - 20); bits.push({ t0: now + rnd(0, 900), dur: rnd(1600, 2600), x0: x, y0: r.top + rnd(-4, 10), x1: x + rnd(-30, 30), y1: r.top - rnd(160, 340), arc: 0, wob: 10, ph: rnd(0, 7), ease: eout, s: rnd(.9, 2), h: rnd(18, 46), sat: 100, l: 64, alpha: p => Math.min(1, p * 5) * (1 - p) * .9 }); }
  if (!braf) braf = requestAnimationFrame(bloop);
}

// a one-time light sweep across text, in a mood's gradient
export function sweep(el, mood = 'sunset') {
  if (!el || RM.matches) return;
  el.dataset.fxm = mood; el.classList.remove('fx-sweep'); void el.offsetWidth; el.classList.add('fx-sweep');
  clearTimeout(el._fxs); el._fxs = setTimeout(() => el.classList.remove('fx-sweep'), 1600);
}

// haptics: iOS (18+) gives a tick when a switch control toggles, which a hidden one can do on request
let hl = null;
export function haptic(kind = 'tick') {
  try {
    if (navigator.vibrate) return navigator.vibrate(kind === 'double' ? [10, 60, 14] : 8);
    if (!hl) { hl = document.createElement('label'); hl.className = 'fxhap'; hl.setAttribute('aria-hidden', 'true'); const i = document.createElement('input'); i.type = 'checkbox'; i.setAttribute('switch', ''); i.tabIndex = -1; hl.append(i); document.body.append(hl); }
    hl.click(); if (kind === 'double') setTimeout(() => hl.click(), 90);
  } catch {}
}
