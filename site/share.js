// A 1080×1920 story image of the day, sized for Instagram / TikTok stories and drawn on a canvas (works offline).
// Layout, top to bottom: the wordmark with the sunset ring, the place, a glass map card with the glowing route,
// a timeline of stops with photos, the stamps you collected on the trip, and an invitation to plan your own.
import { ringSetup, ringFrame, ringComposite, wordmark, fontsReady, DISP } from './rings.js';

const W = 1080, H = 1920, ACC = '#ff6a3d', GOLD = '#ffc53d', OK = '#34d399', INK = '#f5f6f8', MUT = '#a3a8b1', DIM = '#6d727b';
const SANS = 'Inter, -apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif';
const CATS = { scenic: GOLD, nature: OK, beaches: '#60a5fa', food: ACC, culture: '#c084fc' };
const time = t => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).replace(/\s?([AP]M)/i, (m, x) => ' ' + x.toLowerCase());

function rr(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
function fit(g, text, max) { text = String(text || ''); if (g.measureText(text).width <= max) return text; let t = text; while (t.length > 1 && g.measureText(t + '…').width > max) t = t.slice(0, -1); return t.trimEnd() + '…'; }
function lines(g, text, max, n) {
  const words = String(text || '').split(/\s+/), out = []; let cur = '';
  for (const w of words) { const t = cur ? cur + ' ' + w : w; if (g.measureText(t).width > max && cur) { out.push(cur); cur = w; } else cur = t; }
  if (cur) out.push(cur);
  return out.length > n ? out.slice(0, n - 1).concat(fit(g, out.slice(n - 1).join(' '), max)) : out;
}
function seeded(n) { let x = n || 7; return () => (x = (x * 16807) % 2147483647) / 2147483647; }
function loadImg(url, ms = 3000) {
  return new Promise(res => {
    if (!url) return res(null);
    const im = new Image(); im.crossOrigin = 'anonymous'; im.decoding = 'async';
    const t = setTimeout(() => res(null), ms);
    im.onload = () => { clearTimeout(t); res(im); }; im.onerror = () => { clearTimeout(t); res(null); };
    im.src = url;
  });
}
function cover(g, im, x, y, w, h) { const s = Math.max(w / im.width, h / im.height), dw = im.width * s, dh = im.height * s; g.drawImage(im, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh); }
function glass(g, x, y, w, h, r, tint = 'rgba(255,255,255,.045)') {
  g.save(); g.fillStyle = tint; rr(g, x, y, w, h, r); g.fill();
  const lg = g.createLinearGradient(x, y, x + w, y + h); lg.addColorStop(0, 'rgba(255,255,255,.22)'); lg.addColorStop(.5, 'rgba(255,255,255,.05)'); lg.addColorStop(1, 'rgba(255,255,255,.14)');
  g.strokeStyle = lg; g.lineWidth = 2; g.stroke(); g.restore();
}
function blob(g, x, y, r, rgb, a) { const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, `rgba(${rgb},${a})`); gr.addColorStop(1, `rgba(${rgb},0)`); g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2); }

/**
 * plan: { place, spots, t0, sunset, wx }
 * opts: { done: ids stamped on this trip, photo: async stop => url }
 */
// mapShot(w, h): an optional async renderer of the real map at exactly the card's size → { img, pos }
export async function storyImage(plan, { done = [], photo = null, mapShot = null } = {}) {
  await fontsReady();
  const spots = plan.spots || [], doneSet = new Set(done);
  const stamped = spots.filter(s => doneSet.has(s.id));
  // photos for the timeline and stamps (only ones served with CORS, so the image can still be saved)
  let photos = new Map();
  if (photo) await Promise.all(spots.slice(0, 8).map(async s => { try { const im = await loadImg(await photo(s)); if (im) photos.set(s.id, im); } catch {} }));
  // a canvas that picked up a photo without CORS can't be saved, so then draw a fresh one without photos
  // a dry run finds the map card's size, so the real map can be rendered to fit it exactly
  let shot = null;
  if (mapShot) { const t = document.createElement('canvas'); t.width = W; t.height = H; const box = paint(t.getContext('2d'), plan, spots, stamped, new Map(), null); try { shot = await mapShot(box.w, box.h); } catch {} }
  const draw = withPhotos => { const c = document.createElement('canvas'); c.width = W; c.height = H; paint(c.getContext('2d'), plan, spots, stamped, withPhotos ? photos : new Map(), shot); return c; };
  const blobOf = c => new Promise((res, rej) => { try { c.toBlob(b => b ? res(b) : rej(new Error('blob')), 'image/png'); } catch (e) { rej(e); } });
  try { return await blobOf(draw(true)); } catch { return await blobOf(draw(false)); }
}

function paint(g, plan, spots, stamped, photos, shot) {
  g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
  // ---- background: night sky with aurora light and a few stars
  g.fillStyle = '#0a0b0e'; g.fillRect(0, 0, W, H);
  blob(g, 900, 170, 760, '255,106,61', .30); blob(g, 60, 820, 720, '139,92,246', .17); blob(g, 1000, 1500, 700, '52,211,153', .11); blob(g, 200, 1850, 600, '255,197,61', .08);
  const rnd = seeded(spots.length * 97 + 13);
  for (let i = 0; i < 140; i++) { const x = rnd() * W, y = rnd() * H, r = rnd() * 1.8 + .3; g.fillStyle = `rgba(255,255,255,${rnd() * .35 + .05})`; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); }

  // ---- header: wordmark, the sunset ring, the place
  const ring = ringSetup('a1', 460); ringFrame(ring, performance.now() + 2000);
  g.save(); blob(g, 880, 250, 300, '255,150,70', .22); ringComposite(g, 880, 250, 400, ring); g.restore();
  wordmark(g, 80, 160, 64);
  g.fillStyle = MUT; g.font = `700 30px ${SANS}`; if (g.letterSpacing !== undefined) g.letterSpacing = '6px';
  g.fillText('A DAY IN', 82, 330); if (g.letterSpacing !== undefined) g.letterSpacing = '0px';
  const name = plan.place.name.split(',')[0];
  let fs = 132; g.font = `800 ${fs}px ${DISP}`; while (fs > 72 && g.measureText(name).width > W - 160) { fs -= 6; g.font = `800 ${fs}px ${DISP}`; }
  g.save(); g.shadowColor = 'rgba(0,0,0,.6)'; g.shadowBlur = 30; g.fillStyle = INK; if (g.letterSpacing !== undefined) g.letterSpacing = `${-fs * .025}px`; g.fillText(fit(g, name, W - 160), 76, 330 + fs * .95); g.restore();
  let y = 330 + fs * .95 + 64;
  g.font = `500 34px ${SANS}`; let x = 80;
  const chips = [plan.t0 && [new Date(plan.t0).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' }), MUT], plan.wx?.text && [`${plan.wx.text}${plan.wx.temp != null ? ' ' + plan.wx.temp + '°' : ''}`, MUT], plan.sunset && [`Sunset ${time(plan.sunset)}`, GOLD]].filter(Boolean);
  chips.forEach(([t, col], i) => { if (i) { g.fillStyle = DIM; g.fillText('·', x + 4, y); x += 30; } g.fillStyle = col; g.fillText(t, x, y); x += g.measureText(t).width + 12; });

  // ---- vertical budget: the timeline and stamps take what they need, the map gets the rest (never too small)
  const footY = H - 196, hasStamps = stamped.length > 0, stampH = hasStamps ? 300 : 0, n = spots.length;
  const mapY = y + 46, room = footY - stampH - mapY - 60 - 40;   // map + gap + timeline
  // one row per stop: time on the left, then the name with its tag and kind underneath
  const tall = false; let show = Math.min(n, 6); const rowH = n <= 4 ? 104 : 94;
  const tlNeed = () => show * rowH + (n > show ? 44 : 0);
  while (show > 3 && room - tlNeed() < 340) show--;
  const mapH = Math.min(660, room - tlNeed()), tlY = mapY + mapH + 60;
  // ---- the map card
  const box = { x: 60, y: mapY, w: W - 120, h: mapH };
  glass(g, box.x, box.y, box.w, box.h, 52, 'rgba(18,20,26,.72)');
  const pts = [plan.place, ...spots];
  let P;
  g.save(); rr(g, box.x, box.y, box.w, box.h, 52); g.clip();
  if (shot) {
    // the real map, same style as the app, cropped to fill the card
    const iw = shot.img.width, ih = shot.img.height, sc = Math.max(box.w / iw, box.h / ih), ox = box.x + (box.w - iw * sc) / 2, oy = box.y + (box.h - ih * sc) / 2;
    g.drawImage(shot.img, ox, oy, iw * sc, ih * sc);
    const shade = g.createLinearGradient(0, box.y, 0, box.y + box.h); shade.addColorStop(0, 'rgba(10,11,14,.35)'); shade.addColorStop(.25, 'rgba(10,11,14,0)'); shade.addColorStop(.8, 'rgba(10,11,14,0)'); shade.addColorStop(1, 'rgba(10,11,14,.4)');
    g.fillStyle = shade; g.fillRect(box.x, box.y, box.w, box.h);
    P = p => { const q = shot.pos[pts.indexOf(p)] || [0, 0]; return [ox + q[0] * sc, oy + q[1] * sc]; };
  } else {
    const k = Math.cos(plan.place.lat * Math.PI / 180), xs = pts.map(p => p.lon * k), ys = pts.map(p => p.lat);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    const pad = 100, sc = Math.min((box.w - pad * 2) / Math.max(maxX - minX, 1e-4), (box.h - pad * 2) / Math.max(maxY - minY, 1e-4));
    const ox = box.x + (box.w - (maxX - minX) * sc) / 2, oy = box.y + (box.h - (maxY - minY) * sc) / 2;
    P = p => [ox + (p.lon * k - minX) * sc, oy + (maxY - p.lat) * sc];
    // dot grid and soft rings when there's no map
    for (let gx = box.x + 30; gx < box.x + box.w; gx += 44) for (let gy = box.y + 30; gy < box.y + box.h; gy += 44) { g.fillStyle = 'rgba(255,255,255,.07)'; g.fillRect(gx, gy, 2, 2); }
    const [rx, ry] = P(plan.place);
    [180, 320, 460].forEach((r, i) => { g.strokeStyle = `rgba(255,255,255,${.06 - i * .015})`; g.lineWidth = 2; g.beginPath(); g.arc(rx, ry, r, 0, 7); g.stroke(); });
  }
  const [cx0, cy0] = P(plan.place);
  // route: wide glow, then a bright gradient line
  g.lineCap = 'round'; g.lineJoin = 'round';
  const path = () => { g.beginPath(); pts.forEach((p, i) => { const [px, py] = P(p); if (!i) return g.moveTo(px, py); const [qx, qy] = P(pts[i - 1]); const mx = (qx + px) / 2 - (py - qy) * .18, my = (qy + py) / 2 + (px - qx) * .18; g.quadraticCurveTo(mx, my, px, py); }); };
  const lg = g.createLinearGradient(box.x, box.y + box.h, box.x + box.w, box.y); lg.addColorStop(0, ACC); lg.addColorStop(.6, '#ff8a4c'); lg.addColorStop(1, GOLD);
  g.save(); g.shadowColor = ACC; g.shadowBlur = 40; path(); g.strokeStyle = 'rgba(255,106,61,.35)'; g.lineWidth = 26; g.stroke(); g.restore();
  path(); g.strokeStyle = lg; g.lineWidth = 8; g.stroke();
  path(); g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = 2; g.setLineDash([2, 18]); g.stroke(); g.setLineDash([]);
  g.restore();
  // start + pins
  g.save(); g.shadowColor = '#3b82f6'; g.shadowBlur = 30; g.fillStyle = 'rgba(59,130,246,.35)'; g.beginPath(); g.arc(cx0, cy0, 30, 0, 7); g.fill(); g.restore();
  g.fillStyle = '#fff'; g.beginPath(); g.arc(cx0, cy0, 15, 0, 7); g.fill(); g.fillStyle = '#3b82f6'; g.beginPath(); g.arc(cx0, cy0, 10, 0, 7); g.fill();
  spots.forEach((s, i) => {
    const [px, py] = P(s), col = CATS[s.cat] || ACC;
    g.save(); g.shadowColor = col; g.shadowBlur = 28; g.fillStyle = col; g.beginPath(); g.arc(px, py, 30, 0, 7); g.fill(); g.restore();
    g.strokeStyle = '#fff'; g.lineWidth = 5; g.beginPath(); g.arc(px, py, 30, 0, 7); g.stroke();
    g.fillStyle = '#111'; g.font = `800 27px ${SANS}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(i + 1), px, py + 1);
    g.textAlign = 'left'; g.textBaseline = 'alphabetic';
  });

  if (shot) { g.strokeStyle = 'rgba(255,255,255,.16)'; g.lineWidth = 2; rr(g, box.x, box.y, box.w, box.h, 52); g.stroke(); }
  if (shot) { g.save(); g.font = `500 18px ${SANS}`; g.textAlign = 'right'; g.fillStyle = 'rgba(255,255,255,.5)'; g.fillText('© OpenFreeMap © OpenMapTiles © OpenStreetMap', box.x + box.w - 30, box.y + box.h - 22); g.restore(); }
  // ---- the moods behind the content: sunset light and rising embers behind the day, stardust behind the stamps
  {
    const band = Math.max(1, show) * rowH, cyT = tlY + band * .62, er = seeded(n * 31 + 7);
    g.save(); g.globalCompositeOperation = 'lighter';
    blob(g, W * .5, cyT + 120, 820, '255,106,61', .16); blob(g, W * .22, cyT + 60, 520, '255,197,61', .10); blob(g, W * .82, cyT + 80, 520, '255,90,122', .09);
    for (let i = 0; i < 70; i++) { const x = er() * W, y = tlY - 20 + er() * (band + 40), f = 1 - Math.abs((y - cyT) / band); if (f <= 0) continue; g.fillStyle = `hsla(${18 + er() * 28},100%,66%,${(.15 + er() * .45) * f})`; g.beginPath(); g.arc(x, y, .8 + er() * 2.2, 0, 7); g.fill(); }
    if (hasStamps) {
      const sy0 = footY - stampH - 10, cyS = sy0 + stampH * .55, sr = seeded(stamped.length * 53 + 5);
      blob(g, W * .5, cyS, 640, '52,211,153', .14); blob(g, W * .3, cyS + 40, 380, '45,212,191', .08);
      for (let i = 0; i < 120; i++) { const a = sr() * 7, r = sr() * 560, x = W / 2 + Math.cos(a) * r, y = cyS + Math.sin(a) * r * .32; g.fillStyle = `hsla(${150 + sr() * 35},85%,${62 + sr() * 18}%,${.12 + sr() * .5})`; g.beginPath(); g.arc(x, y, .6 + sr() * 1.8, 0, 7); g.fill(); }
    }
    g.restore();
  }
  // ---- timeline
  const nodeX = 112, textX = 172, thumb = tall ? 96 : 72, thumbX = W - 80 - thumb;
  if (show > 1) { const tg = g.createLinearGradient(0, tlY, 0, tlY + rowH * (show - 1)); tg.addColorStop(0, 'rgba(255,106,61,.7)'); tg.addColorStop(1, 'rgba(255,197,61,.35)'); g.strokeStyle = tg; g.lineWidth = 3; g.beginPath(); g.moveTo(nodeX, tlY + 30); g.lineTo(nodeX, tlY + rowH * (show - 1) + 30); g.stroke(); }
  spots.slice(0, show).forEach((s, i) => {
    const ry = tlY + i * rowH, col = CATS[s.cat] || ACC, ph = photos.get(s.id), textW = (ph ? thumbX - 24 : W - 80) - textX;
    g.save(); g.shadowColor = col; g.shadowBlur = 18; g.fillStyle = col; g.beginPath(); g.arc(nodeX, ry + 30, 24, 0, 7); g.fill(); g.restore();
    g.fillStyle = '#111'; g.font = `800 23px ${SANS}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(i + 1), nodeX, ry + 31); g.textAlign = 'left'; g.textBaseline = 'alphabetic';
    const tag = s.sunsetStop ? ['Sunset', GOLD] : s.diets?.length ? [s.diets[0], /^Likely/.test(s.diets[0]) ? GOLD : OK] : s.hidden ? ['Hidden gem', GOLD] : null;
    if (tall) {
      g.font = `700 26px ${SANS}`; g.fillStyle = GOLD; if (g.letterSpacing !== undefined) g.letterSpacing = '2px';
      g.fillText(s.arrive ? time(s.arrive).toUpperCase() : `STOP ${i + 1}`, textX, ry + 22); if (g.letterSpacing !== undefined) g.letterSpacing = '0px';
      g.fillStyle = INK; g.font = `700 44px ${DISP}`; g.fillText(fit(g, s.name, textW), textX, ry + 72);
      g.font = `500 27px ${SANS}`; let tx = textX;
      if (tag) { g.font = `700 22px ${SANS}`; const w = g.measureText(tag[0]).width + 24; g.fillStyle = tag[1] + '26'; rr(g, tx, ry + 88, w, 34, 10); g.fill(); g.fillStyle = tag[1]; g.fillText(tag[0], tx + 12, ry + 112); tx += w + 14; }
      g.fillStyle = MUT; g.font = `500 26px ${SANS}`; g.fillText(fit(g, [s.kind, s.suburb].filter(Boolean).join(' · '), textX + textW - tx), tx, ry + 113);
    } else {
      g.font = `600 27px ${SANS}`; g.fillStyle = GOLD; g.fillText(s.arrive ? time(s.arrive) : '', textX, ry + 40);
      const nx = textX + 150; g.fillStyle = INK; g.font = `700 36px ${DISP}`; g.fillText(fit(g, s.name, textX + textW - nx - (tag ? 10 : 0)), nx, ry + 41);
      g.fillStyle = MUT; g.font = `500 23px ${SANS}`; g.fillText(fit(g, [tag?.[0], s.kind].filter(Boolean).join(' · '), textX + textW - nx), nx, ry + 74);
    }
    if (ph) { g.save(); const ty = ry + (tall ? 70 : 36) - thumb / 2; rr(g, thumbX, ty, thumb, thumb, 22); g.clip(); cover(g, ph, thumbX, ty, thumb, thumb); g.restore(); g.strokeStyle = 'rgba(255,255,255,.18)'; g.lineWidth = 2; rr(g, thumbX, ty, thumb, thumb, 22); g.stroke(); }
  });
  if (n > show) { g.fillStyle = DIM; g.font = `600 28px ${SANS}`; g.fillText(`+ ${n - show} more stop${n - show > 1 ? 's' : ''}`, textX, tlY + show * rowH + 14); }

  // ---- stamps collected on this trip
  if (hasStamps) {
    const sy = footY - stampH - 10;
    g.fillStyle = OK; g.font = `700 26px ${SANS}`; if (g.letterSpacing !== undefined) g.letterSpacing = '5px';
    g.fillText(`STAMPED · ${stamped.length} PLACE${stamped.length > 1 ? 'S' : ''}`, 80, sy + 10); if (g.letterSpacing !== undefined) g.letterSpacing = '0px';
    const m = Math.min(stamped.length, 5), d = Math.min(200, (W - 160 - (m - 1) * 26) / m), gap = m > 1 ? (W - 160 - m * d) / (m - 1) : 0;
    stamped.slice(0, m).forEach((s, i) => {
      const cx = 80 + d / 2 + i * (d + gap), cy = sy + 50 + d / 2, col = CATS[s.cat] || OK, rot = (((i * 37) % 13) - 6) * Math.PI / 180, ph = photos.get(s.id);
      g.save(); g.translate(cx, cy); g.rotate(rot);
      g.shadowColor = col; g.shadowBlur = 30; g.fillStyle = '#0d0e12'; g.beginPath(); g.arc(0, 0, d / 2, 0, 7); g.fill(); g.shadowBlur = 0;
      g.fillStyle = col + '22'; g.beginPath(); g.arc(0, 0, d / 2, 0, 7); g.fill();
      if (ph) { g.save(); g.beginPath(); g.arc(0, 0, d / 2, 0, 7); g.clip(); g.globalAlpha = .38; cover(g, ph, -d / 2, -d / 2, d, d); g.restore(); }
      g.strokeStyle = col; g.lineWidth = 4; g.beginPath(); g.arc(0, 0, d / 2 - 3, 0, 7); g.stroke(); g.lineWidth = 2; g.beginPath(); g.arc(0, 0, d / 2 - 12, 0, 7); g.stroke();
      g.textAlign = 'center'; g.fillStyle = INK; g.font = `800 ${Math.round(d * .1)}px ${DISP}`; g.shadowColor = 'rgba(0,0,0,.8)'; g.shadowBlur = 10;
      const ls = lines(g, s.name.toUpperCase(), d * .72, 2); ls.forEach((l, j) => g.fillText(l, 0, -d * .02 + (j - (ls.length - 1) / 2) * d * .12));
      g.fillStyle = col; g.font = `800 ${Math.round(d * .075)}px ${SANS}`; g.fillText(new Date().toLocaleDateString([], { day: 'numeric', month: 'short' }).toUpperCase(), 0, d * .27);
      g.restore(); g.textAlign = 'left';
    });
  }

  // ---- footer: invitation, with the AI ring
  const fy = H - 170, fw = W - 120;
  glass(g, 60, fy, fw, 118, 59, 'rgba(255,255,255,.06)');
  const mini = ringSetup('a2', 140); ringFrame(mini, performance.now() + 1500); ringComposite(g, 60 + 62, fy + 59, 104, mini);
  g.fillStyle = INK; g.font = `700 36px ${DISP}`; g.fillText('Plan your own day', 60 + 132, fy + 54);
  g.fillStyle = MUT; g.font = `500 26px ${SANS}`; g.fillText(fit(g, `on wander · ${location.host}`, fw - 132 - 120), 60 + 132, fy + 92);
  g.fillStyle = ACC; g.beginPath(); g.arc(60 + fw - 62, fy + 59, 34, 0, 7); g.fill();
  g.strokeStyle = '#fff'; g.lineWidth = 5; g.lineCap = 'round'; g.lineJoin = 'round'; g.beginPath(); g.moveTo(60 + fw - 74, fy + 59); g.lineTo(60 + fw - 50, fy + 59); g.moveTo(60 + fw - 60, fy + 48); g.lineTo(60 + fw - 49, fy + 59); g.lineTo(60 + fw - 60, fy + 70); g.stroke();
  return box;
}
