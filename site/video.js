// Record the 3D fly-through as a portrait video (720×1280) for stories, in the app's own look:
// the real map, orange numbered pins like the app's, the sky of the hour as a band at the top, the system font,
// one calm card for the place you're at, and a short end card with the numbers (stops, km, time) and the wordmark.
// Paced to stay short (under ~35 s) however many places there are. Key content stays clear of Instagram's
// top bar and reply box. Captured with MediaRecorder (MP4 on iPhone and recent Chrome, WebM elsewhere).
import { wordmark, fontsReady, DISP } from './rings.js';
import { kmOf, hrsOf } from './share.js';

const SANS = '-apple-system, BlinkMacSystemFont, "SF Pro Text", Inter, system-ui, sans-serif';
const W = 720, H = 1280, ACC = '#ff6a3d', OK = '#34d399', INK = '#f5f6f8', MUT = 'rgba(235,235,245,.62)';
const wait = ms => new Promise(r => setTimeout(r, ms));
const OUTRO = 3600;
const CATS = { scenic: '#ffc53d', nature: '#34d399', beaches: '#60a5fa', food: '#ff6a3d', culture: '#c084fc' }, colOf = s => CATS[s.cat] || '#ff6a3d', inkOn = c => ['#ffc53d', '#34d399'].includes(c) ? '#1a1300' : '#fff';
// sky colours arrive as hex or rgb(); give them an alpha either way (a bad colour string makes the recorder throw)
const withA = (c, a) => { const m = String(c).match(/^#([0-9a-f]{6})$/i); const [r, g, b] = m ? [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16)) : (String(c).match(/\d+(\.\d+)?/g) || [0, 0, 0]).map(Number); return `rgba(${r},${g},${b},${a})`; };

export function videoSupported() {
  return !!(window.MediaRecorder && HTMLCanvasElement.prototype.captureStream && pickMime());
}
function pickMime() {
  return ['video/mp4;codecs=avc1.42E01E', 'video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm']
    .find(m => { try { return MediaRecorder.isTypeSupported(m); } catch { return false; } });
}
function rr(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
function fit(ctx, text, max) { text = String(text || ''); if (ctx.measureText(text).width <= max) return text; let t = text; while (t.length > 1 && ctx.measureText(t + '…').width > max) t = t.slice(0, -1); return t.trimEnd() + '…'; }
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

/**
 * map: the MapLibre map (created with preserveDrawingBuffer), plan: { place, spots, t0, sunset, wx, title? },
 * opts: { fmtT, photo(stop) → url, onProgress(fraction), cancelled() } — returns { blob, ext, mime }
 */
export async function recordTour(map, plan, { fmtT, photo = null, onProgress = () => {}, cancelled = () => false, sky = null, label = null, stats = null } = {}) {
  const mime = pickMime(); if (!mime) throw new Error('unsupported');
  await fontsReady();
  const out = document.createElement('canvas'); out.width = W; out.height = H;
  const ctx = out.getContext('2d'), src = map.getCanvas(), spots = plan.spots, n = spots.length;
  const title = plan.title || `A day in ${plan.place.name.split(',')[0]}`;
  const [top, mid, hor] = sky || ['#141a33', '#3b2f5c', '#e08a5f'];
  const km = kmOf([plan.place, ...spots]), hrs = hrsOf(spots, plan.t0);
  const nums = stats || [[String(n), n === 1 ? 'stop' : 'stops'], [km >= 10 ? String(Math.round(km)) : km.toFixed(1), 'km'], hrs && [hrs, '']].filter(Boolean);
  const sub = plan.sub || [plan.t0 && new Date(plan.t0).toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' }), plan.wx?.text && `${plan.wx.text}${plan.wx.temp != null ? ' ' + plan.wx.temp + '°' : ''}`].filter(Boolean).join(' · ');
  // pacing: about 3.2 s a place for a short day, quicker for a month of them, so the whole thing stays watchable
  const per = Math.round(Math.max(1500, Math.min(3200, 26000 / Math.max(n, 1)))), fly = Math.round(per * .72);
  const photos = new Map();
  if (photo) await Promise.all(spots.slice(0, 30).map(async p => { try { const im = await loadImg(await photo(p)); if (im) photos.set(p.id, im); } catch {} }));
  let cur = -1, phase = 'intro', running = true, phaseT = performance.now();

  const pin = (x, y, r, label, big, col = ACC) => {
    ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.45)'; ctx.shadowBlur = 10; ctx.shadowOffsetY = 3; ctx.fillStyle = col; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); ctx.restore();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = big ? 4 : 3; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.stroke();
    ctx.fillStyle = inkOn(col); ctx.font = `700 ${big ? 20 : 15}px ${SANS}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(label, x, y + 1);
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  };
  const statRow = (x, y, a = 1) => { ctx.save(); ctx.globalAlpha = a; nums.forEach(([v, l]) => { ctx.font = `700 46px ${DISP}`; ctx.fillStyle = INK; ctx.fillText(v, x, y); const vw = ctx.measureText(v).width; ctx.font = `500 22px ${SANS}`; ctx.fillStyle = MUT; if (l) ctx.fillText(l, x + vw + 7, y); x += vw + (l ? 7 + ctx.measureText(l).width : 0) + 36; }); ctx.restore(); };

  const frame = () => {
    if (!running) return;
    const now = performance.now(), since = now - phaseT;
    const sw = src.width, sh = src.height, s = Math.max(W / sw, H / sh), dw = sw * s, dh = sh * s, dx = (W - dw) / 2, dy = (H - dh) / 2;
    ctx.globalAlpha = 1; ctx.fillStyle = '#0b0c0f'; ctx.fillRect(0, 0, W, H);
    try { ctx.drawImage(src, dx, dy, dw, dh); } catch {}
    const dpr = sw / (src.clientWidth || sw), P = ll => { const p = map.project(ll); return [dx + p.x * dpr * s, dy + p.y * dpr * s]; };
    // start (your blue dot) and the numbered stops
    const [sx, sy] = P([plan.place.lon, plan.place.lat]);
    if (!plan.noStart) { ctx.fillStyle = 'rgba(10,132,255,.28)'; ctx.beginPath(); ctx.arc(sx, sy, 17, 0, 7); ctx.fill(); ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(sx, sy, 10, 0, 7); ctx.fill(); ctx.fillStyle = '#3b82f6'; ctx.beginPath(); ctx.arc(sx, sy, 6.5, 0, 7); ctx.fill(); }
    spots.forEach((p, i) => { if (i === cur) return; const [x, y] = P([p.lon, p.lat]); if (x < -40 || x > W + 40 || y < -40 || y > H + 40) return; pin(x, y, 15, String(i + 1), false, colOf(p)); });
    if (cur >= 0) { const p = spots[cur], [x, y] = P([p.lon, p.lat]); pin(x, y, 23, String(cur + 1), true, colOf(p)); }

    // the sky of the hour as a band at the top, with the title in it
    const tIn = phase === 'intro' ? easeOut(since / 800) : 1;
    const sg = ctx.createLinearGradient(0, 0, 0, 470); sg.addColorStop(0, top); sg.addColorStop(.38, mid); sg.addColorStop(.6, withA(hor, .69)); sg.addColorStop(.8, withA(hor, .25)); sg.addColorStop(1, withA(hor, 0));
    ctx.save(); ctx.globalAlpha = .92; ctx.fillStyle = sg; ctx.fillRect(0, 0, W, 470); ctx.restore();
    ctx.save(); ctx.globalAlpha = tIn; ctx.translate(0, (1 - tIn) * 14);
    wordmark(ctx, 44, 152, 30, { color: 'rgba(255,255,255,.92)' });
    ctx.fillStyle = 'rgba(255,255,255,.8)'; ctx.font = `500 23px ${SANS}`; ctx.fillText(fit(ctx, sub, W - 88), 46, 206);
    ctx.fillStyle = INK; ctx.font = `700 52px ${DISP}`; if (ctx.letterSpacing !== undefined) ctx.letterSpacing = '-1px';
    ctx.fillText(fit(ctx, title, W - 88), 42, 262); if (ctx.letterSpacing !== undefined) ctx.letterSpacing = '0px';
    ctx.restore();

    // bottom: a soft fade, then one calm card for where you are (or the numbers, before the first place)
    const bg = ctx.createLinearGradient(0, H - 470, 0, H); bg.addColorStop(0, 'rgba(11,12,15,0)'); bg.addColorStop(1, 'rgba(11,12,15,.9)'); ctx.fillStyle = bg; ctx.fillRect(0, H - 470, W, 470);
    const cx = 32, cw = W - 64, ch = 168, cy = H - 372, cIn = easeOut(since / 500);
    ctx.save(); ctx.globalAlpha = phase === 'outro' ? 1 - easeOut(since / 400) : cIn; ctx.translate(0, (1 - cIn) * 24);
    if (cur >= 0) {
      const p = spots[cur], ph = photos.get(p.id), th = ph ? 120 : 0;
      ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.4)'; ctx.shadowBlur = 30; ctx.shadowOffsetY = 10; ctx.fillStyle = 'rgba(28,28,30,.94)'; rr(ctx, cx, cy, cw, ch, 30); ctx.fill(); ctx.restore();
      if (ph) { ctx.save(); rr(ctx, cx + 24, cy + 24, th, th, 18); ctx.clip(); cover(ctx, ph, cx + 24, cy + 24, th, th); ctx.restore(); }
      const tx = cx + 24 + (ph ? th + 22 : 4), maxW = cx + cw - 28 - tx;
      ctx.fillStyle = MUT; ctx.font = `500 21px ${SANS}`; ctx.fillText(fit(ctx, [`${cur + 1} of ${n}`, label ? label(p) : p.arrive && fmtT(p.arrive)].filter(Boolean).join(' · '), maxW), tx, cy + 56);
      ctx.fillStyle = INK; ctx.font = `700 34px ${DISP}`; ctx.fillText(fit(ctx, p.name, maxW), tx, cy + 100);
      ctx.fillStyle = MUT; ctx.font = `500 22px ${SANS}`; ctx.fillText(fit(ctx, [p.kind, p.suburb].filter(Boolean).join(' · '), maxW), tx, cy + 136);
    } else if (phase === 'intro') statRow(cx + 12, cy + 110);
    ctx.restore();

    // the end card: the map settles under the dark, the numbers and the wordmark land
    if (phase === 'outro') {
      const t = since, dim = easeOut(t / 600);
      ctx.fillStyle = `rgba(11,12,15,${.82 * dim})`; ctx.fillRect(0, 0, W, H);
      const a = easeOut((t - 250) / 700);
      ctx.save(); ctx.globalAlpha = a; ctx.translate(0, (1 - a) * 20);
      ctx.fillStyle = INK; ctx.font = `700 44px ${DISP}`; ctx.textAlign = 'center'; ctx.fillText(fit(ctx, title, W - 100), W / 2, H * .4);
      ctx.textAlign = 'left';
      let total = 0; nums.forEach(([v, l]) => { ctx.font = `700 46px ${DISP}`; total += ctx.measureText(v).width; ctx.font = `500 22px ${SANS}`; total += l ? 7 + ctx.measureText(l).width : 0; }); total += (nums.length - 1) * 36;
      statRow(W / 2 - total / 2, H * .4 + 84);
      ctx.restore();
      const b = easeOut((t - 900) / 700);
      ctx.save(); ctx.globalAlpha = b; wordmark(ctx, W / 2, H * .62, 58, { align: 'center' });
      ctx.fillStyle = MUT; ctx.font = `500 22px ${SANS}`; ctx.textAlign = 'center'; ctx.fillText(location.host, W / 2, H * .62 + 48); ctx.textAlign = 'left'; ctx.restore();
    }
    requestAnimationFrame(frame);
  };

  const stream = out.captureStream(30), chunks = [];
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 6_000_000 });
  rec.ondataavailable = e => e.data.size && chunks.push(e.data);
  const stopped = new Promise(r => rec.onstop = r);
  frame(); rec.start(250);

  // the camera script: overview, each place in turn, then the end card
  const total = 2600 + n * per + OUTRO; let done = 0;
  const step = async ms => { const t = Date.now(); while (Date.now() - t < ms) { if (cancelled()) throw new Error('cancelled'); await wait(100); onProgress(Math.min(1, (done + Date.now() - t) / total)); } done += ms; };
  const b = spots.reduce((bb, p) => bb.extend([p.lon, p.lat]), new maplibregl.LngLatBounds([plan.place.lon, plan.place.lat], [plan.place.lon, plan.place.lat]));
  const scale = (src.clientWidth || 390) / W, pad = { top: 330 * scale, bottom: 420 * scale, left: 60 * scale, right: 60 * scale };
  let bearing = -20;
  try {
    map.fitBounds(b, { padding: pad, pitch: 50, bearing, duration: 2200, maxZoom: 15 });
    await step(2600);
    for (let i = 0; i < n; i++) {
      cur = i; phase = 'stop'; phaseT = performance.now(); bearing += n > 8 ? 25 : 45;
      map.flyTo({ center: [spots[i].lon, spots[i].lat], zoom: 15.2, pitch: 60, bearing, duration: fly, essential: true, padding: { top: 120 * scale, bottom: 260 * scale, left: 0, right: 0 } });
      await step(per);
    }
    cur = -1; phase = 'outro'; phaseT = performance.now();
    map.fitBounds(b, { padding: pad, pitch: 40, bearing: bearing + 40, duration: 3000, maxZoom: 14 });
    await step(OUTRO);
  } finally {
    running = false; rec.stop(); await stopped; stream.getTracks().forEach(t => t.stop());
  }
  const type = mime.split(';')[0];
  return { blob: new Blob(chunks, { type }), ext: type.includes('mp4') ? 'mp4' : 'webm', mime: type };
}
