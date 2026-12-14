// The three Wander rings (sunset embers, AI swirl, green stardust), shared by the intro, the story image and the video.
// Everything is drawn in a 230-unit box and scaled to the canvas size asked for.
export function ringSetup(kind, px = 230 * Math.min(3, devicePixelRatio || 1)) {
  const S = 230, dpr = px / S, c = document.createElement('canvas'); c.width = c.height = Math.round(px);
  const g = c.getContext('2d'); g.scale(dpr, dpr);
  const R = 100, cx = S / 2, cy = S / 2, rnd = (a, b) => a + Math.random() * (b - a);
  const parts = kind === 'a3' ? Array.from({ length: 170 }, () => ({ r: rnd(8, R - 6), a: rnd(0, 7), w: rnd(.2, .9) * (Math.random() < .5 ? -1 : 1), s: rnd(.6, 1.8), e: rnd(.55, 1), h: rnd(140, 170), l: rnd(55, 80) }))
    : kind === 'a1' ? Array.from({ length: 70 }, () => ({ x: rnd(-R, R), y: rnd(-R, R), v: rnd(.15, .55), s: rnd(.6, 2), h: rnd(20, 48), o: rnd(.3, 1) }))
    : Array.from({ length: 60 }, () => ({ x: rnd(-R, R), y: rnd(-R, R), t: rnd(0, 7), s: rnd(.5, 1.6) }));
  const blobs = kind === 'a2' ? [['255,79,216', 1], ['139,92,246', 1.3], ['59,130,246', .9], ['34,211,238', 1.1], ['255,106,61', .7]]
    : kind === 'a1' ? [['255,197,61', .6], ['255,106,61', .8], ['255,80,120', .5]] : [['52,211,153', .5], ['16,185,129', .7]];
  return { c, g, kind, R, cx, cy, parts, blobs, t0: performance.now(), dpr };
}
export function ringFrame(o, now) {
  const { g, kind, R, cx, cy, parts, blobs } = o, t = (now - o.t0) / 1000;
  g.clearRect(0, 0, 230, 230);
  // the inside
  g.save(); g.beginPath(); g.arc(cx, cy, R, 0, 7); g.clip();
  g.fillStyle = kind === 'a1' ? '#140c08' : kind === 'a2' ? '#0b0a14' : '#06120d'; g.fillRect(0, 0, 230, 230);
  g.globalCompositeOperation = 'lighter';
  blobs.forEach(([rgb, sp], i) => {
    const a = t * .35 * sp + i * 2.1;
    const x = kind === 'a1' ? cx + Math.sin(a) * 34 : cx + Math.cos(a) * 42 + Math.sin(a * 1.7) * 14;
    const y = kind === 'a1' ? cy + 38 + Math.cos(a * 1.3) * 14 : cy + Math.sin(a * 1.2) * 40;
    const r = (kind === 'a2' ? 70 : 64) + Math.sin(t * 1.4 + i) * 10;
    const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, `rgba(${rgb},.75)`); gr.addColorStop(1, `rgba(${rgb},0)`);
    g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
  });
  if (kind === 'a1') {
    // the sun on the horizon and embers rising
    const sy = cy + 26 + Math.sin(t * .6) * 3, sg = g.createRadialGradient(cx, sy, 0, cx, sy, 34); sg.addColorStop(0, 'rgba(255,230,150,1)'); sg.addColorStop(.55, 'rgba(255,197,61,.9)'); sg.addColorStop(1, 'rgba(255,140,60,0)');
    g.fillStyle = sg; g.beginPath(); g.arc(cx, sy, 34, 0, 7); g.fill();
    g.globalCompositeOperation = 'source-over'; g.fillStyle = 'rgba(20,12,8,.86)'; g.fillRect(0, cy + 40, 230, 120);
    g.globalCompositeOperation = 'lighter';
    for (let k = 0; k < 4; k++) { g.fillStyle = `rgba(255,130,70,${.5 - k * .1})`; g.fillRect(cx - 70 + k * 14 + Math.sin(t * 2 + k) * 4, cy + 46 + k * 9, 140 - k * 28, 2); }
    parts.forEach(p => { p.y -= p.v; if (p.y < -R) { p.y = R; p.x = (Math.random() * 2 - 1) * R * .8; } const tw = .5 + .5 * Math.sin(t * 3 + p.x); g.fillStyle = `hsla(${p.h},100%,65%,${p.o * tw})`; g.beginPath(); g.arc(cx + p.x + Math.sin(t + p.y * .05) * 4, cy + p.y, p.s, 0, 7); g.fill(); });
  } else if (kind === 'a2') {
    parts.forEach(p => { const tw = Math.max(0, Math.sin(t * 2.2 + p.t)); if (tw < .2) return; g.fillStyle = `rgba(255,255,255,${tw * .9})`; g.beginPath(); g.arc(cx + p.x * .9 + Math.sin(t * .5 + p.t) * 6, cy + p.y * .9 + Math.cos(t * .4 + p.t) * 6, p.s * tw, 0, 7); g.fill(); });
  } else {
    // stardust in orbit, and a stamp pulse every few seconds
    parts.forEach(p => { p.a += p.w * .012; const x = cx + Math.cos(p.a) * p.r, y = cy + Math.sin(p.a) * p.r * p.e, tw = .55 + .45 * Math.sin(t * 3 + p.r); g.fillStyle = `hsla(${p.h},85%,${p.l}%,${tw})`; g.beginPath(); g.arc(x, y, p.s, 0, 7); g.fill(); });
    const ph = (t % 3.2) / 3.2; g.strokeStyle = `rgba(110,231,183,${(1 - ph) * .7})`; g.lineWidth = 2; g.beginPath(); g.arc(cx, cy, 10 + ph * (R - 12), 0, 7); g.stroke();
    const core = g.createRadialGradient(cx, cy, 0, cx, cy, 22); core.addColorStop(0, 'rgba(180,255,220,.9)'); core.addColorStop(1, 'rgba(52,211,153,0)'); g.fillStyle = core; g.beginPath(); g.arc(cx, cy, 22, 0, 7); g.fill();
  }
  g.restore();
  // the ring
  g.save(); g.lineWidth = 3;
  if (kind === 'a2' && g.createConicGradient) { const cg = g.createConicGradient(t * .8, cx, cy); ['#ff4fd8', '#8b5cf6', '#3b82f6', '#22d3ee', '#ffc53d', '#ff6a3d', '#ff4fd8'].forEach((col, i, a) => cg.addColorStop(i / (a.length - 1), col)); g.strokeStyle = cg; }
  else if (kind === 'a1') { const lg = g.createLinearGradient(0, cy - R, 0, cy + R); lg.addColorStop(0, '#ffc53d'); lg.addColorStop(1, '#ff6a3d'); g.strokeStyle = lg; }
  else g.strokeStyle = '#34d399';
  g.shadowColor = kind === 'a3' ? '#34d399' : kind === 'a1' ? '#ff8a3d' : '#a78bfa'; g.shadowBlur = 16;
  g.beginPath(); g.arc(cx, cy, R + 4, 0, 7); g.stroke();
  if (kind === 'a3') { g.lineWidth = 1.5; g.beginPath(); g.arc(cx, cy, R + 10, 0, 7); g.stroke(); }
  g.restore();
}
// draw ring `cur` (and, while morphing, `prev` swirling out with a light streak) into ctx, centred at x,y, `size` px across
export const ease = x => x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
export function ringComposite(g, x, y, size, cur, prev = null, p = 1) {
  const e = ease(p);
  const put = (o, alpha, scale, rot) => { g.save(); g.globalAlpha *= alpha; g.translate(x, y); g.rotate(rot); g.scale(scale, scale); g.drawImage(o.c, -size / 2, -size / 2, size, size); g.restore(); };
  if (prev && p < 1) put(prev, 1 - e, 1 + .1 * e, e * .9);
  put(cur, prev && p < 1 ? e : 1, prev && p < 1 ? .9 + .1 * e : 1, prev && p < 1 ? -(1 - e) * .9 : 0);
  if (prev && p < 1) {
    const k0 = size / 230, R = (cur.R + 4) * k0, a = -Math.PI / 2 + e * Math.PI * 2, glow = Math.sin(p * Math.PI);
    g.save(); g.globalCompositeOperation = 'lighter'; g.lineCap = 'round';
    for (let k = 0; k < 14; k++) { g.strokeStyle = `rgba(255,255,255,${glow * (1 - k / 14) * .9})`; g.lineWidth = (5 - k * .3) * k0; g.beginPath(); g.arc(x, y, R, a - (k + 1) * .07, a - k * .07); g.stroke(); }
    const hg = g.createRadialGradient(x, y, R * .2, x, y, R * 1.1); hg.addColorStop(0, 'rgba(255,255,255,0)'); hg.addColorStop(.85, `rgba(255,255,255,${glow * .12})`); hg.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = hg; g.fillRect(x - size / 2, y - size / 2, size, size); g.restore();
  }
}
// the wordmark, drawn like the app's: heavy Bricolage, lower case, a glowing gold dot top-right
export const DISP = '-apple-system, BlinkMacSystemFont, "SF Pro Display", Inter, system-ui, sans-serif';   // the app's own font
export async function fontsReady() { try { await Promise.all([document.fonts.load(`800 64px "Bricolage Grotesque"`), document.fonts.load(`700 64px "Bricolage Grotesque"`), document.fonts.load(`600 40px Inter`), document.fonts.load(`500 40px Inter`)]); await document.fonts.ready; } catch {} }
export function wordmark(g, x, y, px, { align = 'left', color = '#f5f6f8' } = {}) {
  g.save(); g.font = `800 ${px}px ${DISP}`; g.textBaseline = 'alphabetic';
  if (g.letterSpacing !== undefined) g.letterSpacing = `${-.03 * px}px`;
  const w = g.measureText('wander').width, x0 = align === 'center' ? x - w / 2 : align === 'right' ? x - w : x;
  g.fillStyle = color; g.textAlign = 'left'; g.fillText('wander', x0, y);
  const dr = px * .16, dx = x0 + w + px * .2, dy = y - px * .78;
  g.shadowColor = '#ffc53d'; g.shadowBlur = px * .45; g.fillStyle = '#ffc53d'; g.beginPath(); g.arc(dx, dy, dr, 0, 7); g.fill();
  g.restore(); return w + px * .36;
}
