// Record the 3D fly-through as a portrait video (720×1280) for stories.
// The map is drawn into a canvas every frame with the pins, a glass title and a card for the current stop
// painted on top, then a closing slide: the three Wander rings morphing into each other above the wordmark.
// Captured with MediaRecorder (MP4 on iPhone and recent Chrome, WebM elsewhere).
import { ringSetup, ringFrame, ringComposite, wordmark, fontsReady, DISP } from './rings.js';

const SANS = 'Inter, -apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif';
const W = 720, H = 1280, ACC = '#ff6a3d', GOLD = '#ffc53d', OK = '#34d399', INK = '#f5f6f8', MUT = '#a3a8b1';
const CATS = { scenic: GOLD, nature: OK, beaches: '#60a5fa', food: ACC, culture: '#c084fc' };
const wait = ms => new Promise(r => setTimeout(r, ms));
const OUTRO = 5200, MORPH = 750;

export function videoSupported() {
  return !!(window.MediaRecorder && HTMLCanvasElement.prototype.captureStream && pickMime());
}
function pickMime() {
  return ['video/mp4;codecs=avc1.42E01E', 'video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm']
    .find(m => { try { return MediaRecorder.isTypeSupported(m); } catch { return false; } });
}
function rr(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
function fit(ctx, text, max) { text = String(text || ''); if (ctx.measureText(text).width <= max) return text; let t = text; while (t.length > 1 && ctx.measureText(t + '…').width > max) t = t.slice(0, -1); return t.trimEnd() + '…'; }
function lines(ctx, text, max, n) {
  const words = String(text || '').split(/\s+/), out = []; let cur = '';
  for (const w of words) { const t = cur ? cur + ' ' + w : w; if (ctx.measureText(t).width > max && cur) { out.push(cur); cur = w; } else cur = t; }
  if (cur) out.push(cur);
  return out.length > n ? out.slice(0, n - 1).concat(fit(ctx, out.slice(n - 1).join(' '), max)) : out;
}
function loadImg(url, ms = 2500) {
  return new Promise(res => {
    if (!url) return res(null);
    const im = new Image(); im.crossOrigin = 'anonymous';
    const t = setTimeout(() => res(null), ms);
    im.onload = () => { clearTimeout(t); res(im); }; im.onerror = () => { clearTimeout(t); res(null); };
    im.src = url;
  });
}
function cover(g, im, x, y, w, h) { const s = Math.max(w / im.width, h / im.height), dw = im.width * s, dh = im.height * s; g.drawImage(im, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh); }
const clamp = x => Math.max(0, Math.min(1, x)), easeOut = x => 1 - Math.pow(1 - clamp(x), 3);
function glass(g, x, y, w, h, r, fill = 'rgba(16,17,21,.78)') {
  g.save(); g.shadowColor = 'rgba(0,0,0,.45)'; g.shadowBlur = 40; g.shadowOffsetY = 12; g.fillStyle = fill; rr(g, x, y, w, h, r); g.fill(); g.restore();
  const lg = g.createLinearGradient(x, y, x + w, y + h); lg.addColorStop(0, 'rgba(255,255,255,.24)'); lg.addColorStop(.5, 'rgba(255,255,255,.05)'); lg.addColorStop(1, 'rgba(255,255,255,.14)');
  g.strokeStyle = lg; g.lineWidth = 1.5; rr(g, x, y, w, h, r); g.stroke();
}
function tagOf(p, plan, fmtT) { return p.sunsetStop && plan.sunset ? [`Sunset ${fmtT(plan.sunset)}`, GOLD] : p.diets?.length ? [p.diets[0], /^Likely/.test(p.diets[0]) ? GOLD : OK] : p.hidden ? ['Hidden gem', GOLD] : null; }

/**
 * map: the MapLibre map (created with preserveDrawingBuffer), plan: { place, spots, t0, sunset, wx, title? },
 * opts: { fmtT, photo(stop) → url, onProgress(fraction), cancelled() } — returns { blob, ext, mime }
 */
export async function recordTour(map, plan, { fmtT, photo = null, onProgress = () => {}, cancelled = () => false } = {}) {
  const mime = pickMime(); if (!mime) throw new Error('unsupported');
  await fontsReady();
  const out = document.createElement('canvas'); out.width = W; out.height = H;
  const ctx = out.getContext('2d'), src = map.getCanvas(), spots = plan.spots;
  const title = plan.title || `A day in ${plan.place.name.split(',')[0]}`;
  const photos = new Map();
  if (photo) await Promise.all(spots.slice(0, 10).map(async p => { try { const im = await loadImg(await photo(p)); if (im) photos.set(p.id, im); } catch {} }));
  const rings = ['a1', 'a2', 'a3'].map(k => ringSetup(k, 420));
  let cur = -1, phase = 'intro', running = true, phaseT = performance.now(), outroT = 0;

  const pin = (x, y, r, col, label, big) => {
    ctx.save(); ctx.shadowColor = col; ctx.shadowBlur = big ? 30 : 16; ctx.fillStyle = col; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); ctx.restore();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = big ? 4 : 3; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.stroke();
    ctx.fillStyle = '#111'; ctx.font = `800 ${big ? 22 : 17}px ${SANS}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(label, x, y + 1);
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  };

  const frame = () => {
    if (!running) return;
    const now = performance.now(), since = now - phaseT;
    // map, cropped to fill the portrait frame
    const sw = src.width, sh = src.height, s = Math.max(W / sw, H / sh), dw = sw * s, dh = sh * s, dx = (W - dw) / 2, dy = (H - dh) / 2;
    ctx.globalAlpha = 1; ctx.fillStyle = '#0b0c0f'; ctx.fillRect(0, 0, W, H);
    try { ctx.drawImage(src, dx, dy, dw, dh); } catch {}
    const dpr = sw / (src.clientWidth || sw), P = ll => { const p = map.project(ll); return [dx + p.x * dpr * s, dy + p.y * dpr * s]; };
    // a cinematic vignette over the map
    const vg = ctx.createRadialGradient(W / 2, H * .55, H * .25, W / 2, H * .55, H * .8); vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,.55)'); ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
    // start point and numbered pins
    const [sx, sy] = P([plan.place.lon, plan.place.lat]);
    ctx.save(); ctx.shadowColor = '#3b82f6'; ctx.shadowBlur = 20; ctx.fillStyle = 'rgba(59,130,246,.35)'; ctx.beginPath(); ctx.arc(sx, sy, 18, 0, 7); ctx.fill(); ctx.restore();
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(sx, sy, 10, 0, 7); ctx.fill(); ctx.fillStyle = '#3b82f6'; ctx.beginPath(); ctx.arc(sx, sy, 6.5, 0, 7); ctx.fill();
    spots.forEach((p, i) => { if (i === cur) return; const [x, y] = P([p.lon, p.lat]); if (x < -40 || x > W + 40 || y < -40 || y > H + 40) return; pin(x, y, 17, CATS[p.cat] || ACC, String(i + 1), false); });
    if (cur >= 0) {
      const p = spots[cur], [x, y] = P([p.lon, p.lat]), col = CATS[p.cat] || ACC, pulse = (now % 1600) / 1600;
      ctx.strokeStyle = col; ctx.globalAlpha = 1 - pulse; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(x, y, 26 + pulse * 40, 0, 7); ctx.stroke(); ctx.globalAlpha = 1;
      pin(x, y, 25, col, String(cur + 1), true);
    }

    // top: wordmark and title over a soft gradient
    const tg = ctx.createLinearGradient(0, 0, 0, 330); tg.addColorStop(0, 'rgba(8,9,11,.9)'); tg.addColorStop(1, 'rgba(8,9,11,0)');
    ctx.fillStyle = tg; ctx.fillRect(0, 0, W, 330);
    const tIn = phase === 'intro' ? easeOut(since / 900) : 1;
    ctx.save(); ctx.globalAlpha = tIn; ctx.translate(0, (1 - tIn) * 18);
    wordmark(ctx, 48, 92, 34);
    ctx.fillStyle = INK; ctx.font = `800 54px ${DISP}`; if (ctx.letterSpacing !== undefined) ctx.letterSpacing = '-1.2px';
    ctx.fillText(fit(ctx, title, W - 96), 46, 172); if (ctx.letterSpacing !== undefined) ctx.letterSpacing = '0px';
    ctx.font = `500 24px ${SANS}`; let tx = 48;
    [plan.t0 && [new Date(plan.t0).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' }), '#c9ccd2'], plan.wx?.text && [`${plan.wx.text}${plan.wx.temp != null ? ' ' + plan.wx.temp + '°' : ''}`, '#c9ccd2'], plan.sunset && [`Sunset ${fmtT(plan.sunset)}`, GOLD]].filter(Boolean)
      .forEach(([t, col], i) => { if (i) { ctx.fillStyle = 'rgba(255,255,255,.35)'; ctx.fillText('·', tx + 2, 214); tx += 22; } ctx.fillStyle = col; ctx.fillText(t, tx, 214); tx += ctx.measureText(t).width + 8; });
    ctx.restore();

    // bottom card
    const bg = ctx.createLinearGradient(0, H - 440, 0, H); bg.addColorStop(0, 'rgba(8,9,11,0)'); bg.addColorStop(1, 'rgba(8,9,11,.92)');
    ctx.fillStyle = bg; ctx.fillRect(0, H - 440, W, 440);
    // sunset light and embers rising behind the card, like the app's own atmosphere
    { const tt = performance.now() / 1000; ctx.save(); ctx.globalCompositeOperation = 'lighter';
      const lg = ctx.createRadialGradient(W / 2, H + 40, 0, W / 2, H + 40, 520); lg.addColorStop(0, 'rgba(255,106,61,.20)'); lg.addColorStop(.5, 'rgba(255,90,122,.07)'); lg.addColorStop(1, 'rgba(255,106,61,0)'); ctx.fillStyle = lg; ctx.fillRect(0, H - 520, W, 520);
      for (let i = 0; i < 26; i++) { const sp = .05 + ((i * 37) % 11) / 110, life = (tt * sp + i * .137) % 1, x = ((i * 97) % W) + Math.sin(tt + i) * 12, y = H - 40 - life * 420; ctx.fillStyle = `hsla(${18 + (i * 7) % 28},100%,66%,${Math.sin(life * Math.PI) * .7})`; ctx.beginPath(); ctx.arc(x, y, 1 + (i % 3) * .7, 0, 7); ctx.fill(); }
      ctx.restore(); }
    const cx = 36, cw = W - 72, ch = 214, cy = H - 300, cIn = easeOut(since / 650);
    ctx.save(); ctx.globalAlpha = cIn; ctx.translate(0, (1 - cIn) * 40);
    if (cur >= 0) {
      const p = spots[cur], col = CATS[p.cat] || ACC, ph = photos.get(p.id);
      glass(ctx, cx, cy, cw, ch, 32);
      // category glow along the left edge
      ctx.save(); rr(ctx, cx, cy, cw, ch, 32); ctx.clip(); const eg = ctx.createRadialGradient(cx, cy + ch / 2, 0, cx, cy + ch / 2, 260); eg.addColorStop(0, col + '40'); eg.addColorStop(1, col + '00'); ctx.fillStyle = eg; ctx.fillRect(cx, cy, cw, ch); ctx.restore();
      const th = ph ? 120 : 0, inner = cx + 28;
      if (ph) { ctx.save(); rr(ctx, cx + cw - 28 - th, cy + 28, th, th, 22); ctx.clip(); cover(ctx, ph, cx + cw - 28 - th, cy + 28, th, th); ctx.restore(); ctx.strokeStyle = 'rgba(255,255,255,.2)'; ctx.lineWidth = 1.5; rr(ctx, cx + cw - 28 - th, cy + 28, th, th, 22); ctx.stroke(); }
      const maxW = cw - 56 - (ph ? th + 20 : 0);
      ctx.font = `700 20px ${SANS}`; ctx.fillStyle = col; if (ctx.letterSpacing !== undefined) ctx.letterSpacing = '2px';
      ctx.fillText(`STOP ${cur + 1} OF ${spots.length}${p.arrive ? '  ·  ' + fmtT(p.arrive).toUpperCase() : ''}`, inner, cy + 48); if (ctx.letterSpacing !== undefined) ctx.letterSpacing = '0px';
      ctx.fillStyle = INK; ctx.font = `700 36px ${DISP}`; ctx.fillText(fit(ctx, p.name, maxW), inner, cy + 94);
      let x = inner; const tag = tagOf(p, plan, fmtT);
      if (tag) { ctx.font = `700 19px ${SANS}`; const w = ctx.measureText(tag[0]).width + 22; ctx.fillStyle = tag[1] + '2e'; rr(ctx, x, cy + 112, w, 32, 9); ctx.fill(); ctx.fillStyle = tag[1]; ctx.fillText(tag[0], x + 11, cy + 134); x += w + 12; }
      ctx.fillStyle = MUT; ctx.font = `500 21px ${SANS}`; ctx.fillText(fit(ctx, p.facts || p.kind || '', inner + maxW - x), x, cy + 134);
      ctx.fillStyle = '#d6d9de'; ctx.font = `400 22px ${SANS}`;
      lines(ctx, p.why, ph ? cw - 56 : maxW, 1).forEach((l, k) => ctx.fillText(l, inner, cy + 182 + k * 30));
    } else if (phase === 'intro') {
      const end = spots.length ? spots[spots.length - 1].leave : null;
      glass(ctx, cx, cy, cw, ch, 32);
      ctx.fillStyle = INK; ctx.font = `800 40px ${DISP}`; ctx.fillText(`${spots.length} stop${spots.length === 1 ? '' : 's'}`, cx + 28, cy + 66);
      ctx.fillStyle = MUT; ctx.font = `500 23px ${SANS}`;
      ctx.fillText(fit(ctx, [plan.t0 && end && `${fmtT(plan.t0)} – ${fmtT(end)}`, spots.some(p => p.sunsetStop) && plan.sunset && `ends at sunset ${fmtT(plan.sunset)}`].filter(Boolean).join(' · '), cw - 56), cx + 28, cy + 104);
      // the stops as coloured chips
      let x = cx + 28, y = cy + 140; ctx.font = `600 20px ${SANS}`;
      spots.slice(0, 6).forEach((p, i) => {
        const t = `${i + 1}  ${p.name}`, w = Math.min(ctx.measureText(t).width + 26, cw - 56); if (x + w > cx + cw - 28) { x = cx + 28; y += 40; } if (y > cy + ch - 20) return;
        const col = CATS[p.cat] || ACC; ctx.fillStyle = col + '24'; rr(ctx, x, y, w, 32, 16); ctx.fill(); ctx.fillStyle = col; ctx.fillText(fit(ctx, t, w - 26), x + 13, y + 22); x += w + 8;
      });
    }
    ctx.restore();
    // progress
    if (phase !== 'outro') {
      const seg = (W - 80 - (spots.length - 1) * 8) / Math.max(spots.length, 1);
      spots.forEach((p, i) => { ctx.fillStyle = i < cur ? '#fff' : i === cur ? (CATS[p.cat] || ACC) : 'rgba(255,255,255,.22)'; rr(ctx, 40 + i * (seg + 8), H - 60, i === cur ? seg * Math.min(1, since / 3300) + 0.01 : seg, 5, 2.5); ctx.fill(); if (i === cur) { ctx.fillStyle = 'rgba(255,255,255,.22)'; rr(ctx, 40 + i * (seg + 8), H - 60, seg, 5, 2.5); ctx.fill(); } });
    }

    // the closing slide: the map sinks into the night, the rings morph, the wordmark lands
    if (phase === 'outro') {
      const t = now - outroT, dim = easeOut(t / 700);
      ctx.fillStyle = `rgba(9,10,13,${.94 * dim})`; ctx.fillRect(0, 0, W, H);
      const glow = ctx.createRadialGradient(W / 2, H * .43, 0, W / 2, H * .43, 520);
      const k = Math.min(2, Math.floor(t / 1500)), p = clamp((t - k * 1500) / MORPH), tint = [['255,140,70', 1], ['139,92,246', 1], ['52,211,153', 1]][k][0];
      glow.addColorStop(0, `rgba(${tint},${.28 * dim})`); glow.addColorStop(1, `rgba(${tint},0)`); ctx.fillStyle = glow; ctx.fillRect(0, 0, W, H);
      const curR = rings[k], prevR = k > 0 ? rings[k - 1] : null;
      ringFrame(curR, now); if (prevR && p < 1) ringFrame(prevR, now);
      const rIn = easeOut((t - 200) / 900), size = 360 * (.7 + .3 * rIn);
      ctx.save(); ctx.globalAlpha = rIn; ringComposite(ctx, W / 2, H * .43, size, curR, prevR && p < 1 ? prevR : null, p); ctx.restore();
      const wIn = easeOut((t - 900) / 800);
      ctx.save(); ctx.globalAlpha = wIn; ctx.translate(0, (1 - wIn) * 24);
      wordmark(ctx, W / 2 - 10, H * .43 + 290, 92, { align: 'center' });
      const lIn = easeOut((t - 1700) / 800); ctx.globalAlpha = lIn;
      ctx.fillStyle = MUT; ctx.font = `500 26px ${SANS}`; ctx.textAlign = 'center';
      ctx.fillText('Plan your day around the light', W / 2, H * .43 + 360);
      ctx.fillStyle = 'rgba(255,255,255,.5)'; ctx.font = `600 22px ${SANS}`; if (ctx.letterSpacing !== undefined) ctx.letterSpacing = '2px';
      ctx.fillText(location.host.toUpperCase(), W / 2, H - 110); if (ctx.letterSpacing !== undefined) ctx.letterSpacing = '0px';
      ctx.textAlign = 'left'; ctx.restore();
    }
    requestAnimationFrame(frame);
  };

  const stream = out.captureStream(30), chunks = [];
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 6_000_000 });
  rec.ondataavailable = e => e.data.size && chunks.push(e.data);
  const stopped = new Promise(r => rec.onstop = r);
  frame(); rec.start(250);

  // the camera script: overview, each stop in turn, then the closing slide
  const total = 2600 + spots.length * 3500 + OUTRO; let done = 0;
  const step = async ms => { const t = Date.now(); while (Date.now() - t < ms) { if (cancelled()) throw new Error('cancelled'); await wait(100); onProgress(Math.min(1, (done + Date.now() - t) / total)); } done += ms; };
  const b = spots.reduce((bb, p) => bb.extend([p.lon, p.lat]), new maplibregl.LngLatBounds([plan.place.lon, plan.place.lat], [plan.place.lon, plan.place.lat]));
  const pad = { top: 280, bottom: 360, left: 60, right: 60 }, scale = (src.clientWidth || 390) / W;
  const padCss = Object.fromEntries(Object.entries(pad).map(([k, v]) => [k, v * scale]));
  let bearing = -20;
  try {
    map.fitBounds(b, { padding: padCss, pitch: 50, bearing, duration: 2200, maxZoom: 15 });
    await step(2600);
    for (let i = 0; i < spots.length; i++) {
      cur = i; phase = 'stop'; phaseT = performance.now(); bearing += 45;
      map.flyTo({ center: [spots[i].lon, spots[i].lat], zoom: 15.4, pitch: 62, bearing, duration: 2400, essential: true, padding: { top: 0, bottom: 200 * scale, left: 0, right: 0 } });
      await step(3500);
    }
    cur = -1; phase = 'outro'; phaseT = outroT = performance.now();
    map.fitBounds(b, { padding: padCss, pitch: 40, bearing: bearing + 60, duration: 4000, maxZoom: 14 });
    await step(OUTRO);
  } finally {
    running = false; rec.stop(); await stopped; stream.getTracks().forEach(t => t.stop());
  }
  const type = mime.split(';')[0];
  return { blob: new Blob(chunks, { type }), ext: type.includes('mp4') ? 'mp4' : 'webm', mime: type };
}
