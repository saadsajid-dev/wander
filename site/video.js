// Record the 3D fly-through as a portrait video (720×1280) for stories.
// The map is drawn into a canvas every frame, with the pins, titles and a card for the current stop
// painted on top, and captured with MediaRecorder (MP4 on iPhone and recent Chrome, WebM elsewhere).
const FONT = '-apple-system, BlinkMacSystemFont, "SF Pro Display", Inter, system-ui, sans-serif';
const W = 720, H = 1280, ACC = '#ff6a3d', GOLD = '#ffc53d', OK = '#34d399';
const wait = ms => new Promise(r => setTimeout(r, ms));

export function videoSupported() {
  return !!(window.MediaRecorder && HTMLCanvasElement.prototype.captureStream && pickMime());
}
function pickMime() {
  return ['video/mp4;codecs=avc1.42E01E', 'video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm']
    .find(t => { try { return MediaRecorder.isTypeSupported(t); } catch { return false; } });
}
function rr(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
function fit(ctx, text, max) { if (ctx.measureText(text).width <= max) return text; let t = text; while (t.length > 1 && ctx.measureText(t + '…').width > max) t = t.slice(0, -1); return t + '…'; }
function lines(ctx, text, max, n) {
  const words = String(text || '').split(/\s+/), out = []; let cur = '';
  for (const w of words) { const t = cur ? cur + ' ' + w : w; if (ctx.measureText(t).width > max && cur) { out.push(cur); cur = w; } else cur = t; }
  if (cur) out.push(cur);
  return out.length > n ? out.slice(0, n - 1).concat(fit(ctx, out.slice(n - 1).join(' '), max)) : out;
}

/**
 * map: the MapLibre map (created with preserveDrawingBuffer), plan: { place, spots, t0, sunset, wx },
 * opts: { fmtT, onProgress(fraction), cancelled() } — returns { blob, ext, mime }
 */
export async function recordTour(map, plan, { fmtT, onProgress = () => {}, cancelled = () => false } = {}) {
  const mime = pickMime(); if (!mime) throw new Error('unsupported');
  const out = document.createElement('canvas'); out.width = W; out.height = H;
  const ctx = out.getContext('2d'), src = map.getCanvas(), spots = plan.spots;
  const place = plan.place.name.split(',')[0];
  let cur = -1, phase = 'intro', running = true;

  const frame = () => {
    if (!running) return;
    // map, cropped to fill the portrait frame
    const sw = src.width, sh = src.height, s = Math.max(W / sw, H / sh), dw = sw * s, dh = sh * s, dx = (W - dw) / 2, dy = (H - dh) / 2;
    ctx.fillStyle = '#0f1013'; ctx.fillRect(0, 0, W, H);
    try { ctx.drawImage(src, dx, dy, dw, dh); } catch {}
    const dpr = sw / (src.clientWidth || sw), P = ll => { const p = map.project(ll); return [dx + p.x * dpr * s, dy + p.y * dpr * s]; };
    // start point and numbered pins
    const [sx, sy] = P([plan.place.lon, plan.place.lat]);
    ctx.fillStyle = 'rgba(59,130,246,.3)'; ctx.beginPath(); ctx.arc(sx, sy, 18, 0, 7); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(sx, sy, 10, 0, 7); ctx.fill(); ctx.fillStyle = '#3b82f6'; ctx.beginPath(); ctx.arc(sx, sy, 6.5, 0, 7); ctx.fill();
    spots.forEach((p, i) => {
      if (i === cur) return;
      const [x, y] = P([p.lon, p.lat]); if (x < -40 || x > W + 40 || y < -40 || y > H + 40) return;
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x, y, 20, 0, 7); ctx.fill();
      ctx.fillStyle = p.hidden ? GOLD : ACC; ctx.beginPath(); ctx.arc(x, y, 16.5, 0, 7); ctx.fill();
      ctx.fillStyle = p.hidden ? '#241a00' : '#fff'; ctx.font = `700 18px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(String(i + 1), x, y + 1);
    });
    if (cur >= 0) {
      const p = spots[cur], [x, y] = P([p.lon, p.lat]), col = p.hidden ? GOLD : ACC;
      ctx.fillStyle = col + '55'; ctx.beginPath(); ctx.arc(x, y, 40, 0, 7); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x, y, 27, 0, 7); ctx.fill();
      ctx.fillStyle = col; ctx.beginPath(); ctx.arc(x, y, 23, 0, 7); ctx.fill();
      ctx.fillStyle = p.hidden ? '#241a00' : '#fff'; ctx.font = `700 24px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(String(cur + 1), x, y + 1);
    }
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    // top title
    const tg = ctx.createLinearGradient(0, 0, 0, 300); tg.addColorStop(0, 'rgba(8,9,11,.85)'); tg.addColorStop(1, 'rgba(8,9,11,0)');
    ctx.fillStyle = tg; ctx.fillRect(0, 0, W, 300);
    ctx.fillStyle = ACC; rr(ctx, 48, 64, 30, 30, 9); ctx.fill();
    ctx.fillStyle = '#c9ccd2'; ctx.font = `600 24px ${FONT}`; ctx.fillText('Wander', 90, 87);
    ctx.fillStyle = '#fff'; ctx.font = `700 54px ${FONT}`; ctx.fillText(fit(ctx, `A day in ${place}`, W - 96), 48, 160);
    ctx.fillStyle = '#c9ccd2'; ctx.font = `500 25px ${FONT}`;
    const sub = [plan.t0 && new Date(plan.t0).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' }), plan.wx?.text && `${plan.wx.text}${plan.wx.temp != null ? ' ' + plan.wx.temp + '°' : ''}`, plan.sunset && `Sunset ${fmtT(plan.sunset)}`].filter(Boolean).join('  ·  ');
    ctx.fillText(fit(ctx, sub, W - 96), 48, 204);
    // bottom card
    const bg = ctx.createLinearGradient(0, H - 420, 0, H); bg.addColorStop(0, 'rgba(8,9,11,0)'); bg.addColorStop(1, 'rgba(8,9,11,.9)');
    ctx.fillStyle = bg; ctx.fillRect(0, H - 420, W, 420);
    const cx = 40, cw = W - 80, cy = H - 300, ch = 210;
    ctx.fillStyle = 'rgba(22,23,27,.88)'; rr(ctx, cx, cy, cw, ch, 30); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.12)'; ctx.lineWidth = 2; ctx.stroke();
    if (cur >= 0) {
      const p = spots[cur], col = p.hidden ? GOLD : ACC;
      ctx.fillStyle = col; ctx.beginPath(); ctx.arc(cx + 50, cy + 56, 24, 0, 7); ctx.fill();
      ctx.fillStyle = p.hidden ? '#241a00' : '#fff'; ctx.font = `700 24px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(String(cur + 1), cx + 50, cy + 57); ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
      let tw = 0;
      if (p.arrive) { ctx.fillStyle = '#fff'; ctx.font = `700 28px ${FONT}`; tw = ctx.measureText(fmtT(p.arrive)).width + 20; ctx.textAlign = 'right'; ctx.fillText(fmtT(p.arrive), cx + cw - 28, cy + 66); ctx.textAlign = 'left'; }
      ctx.fillStyle = '#fff'; ctx.font = `700 34px ${FONT}`; ctx.fillText(fit(ctx, p.name, cw - 92 - 28 - tw), cx + 92, cy + 68);
      ctx.fillStyle = '#a3a8b1'; ctx.font = `500 24px ${FONT}`;
      let tx = cx + 92;
      const tag = p.sunsetStop ? [`Sunset ${fmtT(plan.sunset)}`, GOLD] : p.diets?.length ? [p.diets[0], /^Likely/.test(p.diets[0]) ? GOLD : OK] : p.hidden ? ['Hidden gem', GOLD] : null;
      if (tag) { ctx.font = `700 21px ${FONT}`; const w = ctx.measureText(tag[0]).width + 22; ctx.fillStyle = tag[1] + '2e'; rr(ctx, tx, cy + 88, w, 34, 9); ctx.fill(); ctx.fillStyle = tag[1]; ctx.fillText(tag[0], tx + 11, cy + 112); tx += w + 12; }
      ctx.fillStyle = '#a3a8b1'; ctx.font = `500 23px ${FONT}`; ctx.fillText(fit(ctx, p.facts || p.kind || '', cx + cw - 28 - tx), tx, cy + 112);
      ctx.fillStyle = '#d6d9de'; ctx.font = `400 25px ${FONT}`;
      lines(ctx, p.why, cw - 120, 2).forEach((l, k) => ctx.fillText(l, cx + 92, cy + 156 + k * 32));
    } else {
      const end = spots.length ? spots[spots.length - 1].leave : null;
      ctx.fillStyle = '#fff'; ctx.font = `700 38px ${FONT}`;
      ctx.fillText(phase === 'outro' ? 'See you out there' : `${spots.length} stops`, cx + 32, cy + 78);
      ctx.fillStyle = '#a3a8b1'; ctx.font = `500 26px ${FONT}`;
      ctx.fillText(phase === 'outro' ? `Planned with Wander · ${location.host}` : [plan.t0 && end && `${fmtT(plan.t0)} – ${fmtT(end)}`, plan.sunset && `sunset ${fmtT(plan.sunset)}`].filter(Boolean).join(' · '), cx + 32, cy + 124);
      ctx.font = `600 24px ${FONT}`; ctx.fillStyle = '#d6d9de';
      ctx.fillText(fit(ctx, spots.map((p, i) => `${i + 1}. ${p.name}`).join('   '), cw - 64), cx + 32, cy + 170);
    }
    // progress
    const seg = (W - 80 - (spots.length - 1) * 8) / Math.max(spots.length, 1);
    spots.forEach((p, i) => { ctx.fillStyle = i < cur || phase === 'outro' ? '#fff' : i === cur ? ACC : 'rgba(255,255,255,.25)'; rr(ctx, 40 + i * (seg + 8), H - 62, seg, 6, 3); ctx.fill(); });
    requestAnimationFrame(frame);
  };

  const stream = out.captureStream(30), chunks = [];
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 6_000_000 });
  rec.ondataavailable = e => e.data.size && chunks.push(e.data);
  const stopped = new Promise(r => rec.onstop = r);
  frame(); rec.start(250);

  // the camera script: overview, each stop in turn, overview again
  const total = 2600 + spots.length * 3500 + 2800; let done = 0;
  const step = async ms => { const t = Date.now(); while (Date.now() - t < ms) { if (cancelled()) throw new Error('cancelled'); await wait(100); onProgress(Math.min(1, (done + Date.now() - t) / total)); } done += ms; };
  const b = spots.reduce((bb, p) => bb.extend([p.lon, p.lat]), new maplibregl.LngLatBounds([plan.place.lon, plan.place.lat], [plan.place.lon, plan.place.lat]));
  const pad = { top: 260, bottom: 340, left: 60, right: 60 }, scale = (src.clientWidth || 390) / W;
  const padCss = Object.fromEntries(Object.entries(pad).map(([k, v]) => [k, v * scale]));
  let bearing = -20;
  try {
    map.fitBounds(b, { padding: padCss, pitch: 50, bearing, duration: 2200, maxZoom: 15 });
    await step(2600);
    for (let i = 0; i < spots.length; i++) {
      cur = i; bearing += 45;
      map.flyTo({ center: [spots[i].lon, spots[i].lat], zoom: 15.4, pitch: 62, bearing, duration: 2400, essential: true, padding: { top: 0, bottom: 200 * scale, left: 0, right: 0 } });
      await step(3500);
    }
    cur = -1; phase = 'outro';
    map.fitBounds(b, { padding: padCss, pitch: 45, bearing: bearing + 30, duration: 2400, maxZoom: 15 });
    await step(2800);
  } finally {
    running = false; rec.stop(); await stopped; stream.getTracks().forEach(t => t.stop());
  }
  const type = mime.split(';')[0];
  return { blob: new Blob(chunks, { type }), ext: type.includes('mp4') ? 'mp4' : 'webm', mime: type };
}
