// A 1080×1920 story image of the day, sized for Instagram / TikTok stories and drawn on a canvas (works offline).
// Same look as the app: the sky of the hour the day started as the backdrop, the system font, one orange accent,
// the real map with the route, the numbers people like to share (stops, km, hours), then the stops. Nothing else.
// Key content sits between y≈220 and y≈1640 so Instagram's own top bar and reply box never cover it.
import { wordmark, fontsReady, DISP } from './rings.js';

const W = 1080, H = 1920, ACC = '#ff6a3d', GOLD = '#ffc53d', OK = '#34d399', INK = '#f5f6f8', MUT = 'rgba(235,235,245,.6)', DIM = 'rgba(235,235,245,.38)';
const SANS = '-apple-system, BlinkMacSystemFont, "SF Pro Text", Inter, system-ui, sans-serif';
const CATS = { scenic: GOLD, nature: OK, beaches: '#60a5fa', food: ACC, culture: '#c084fc' }, colOf = s => CATS[s.cat] || ACC, inkOn = c => [GOLD, OK].includes(c) ? '#1a1300' : '#fff';
const time = t => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).replace(/\s?([AP]M)/i, (m, x) => ' ' + x.toLowerCase());

function rr(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
function fit(g, text, max) { text = String(text || ''); if (g.measureText(text).width <= max) return text; let t = text; while (t.length > 1 && g.measureText(t + '…').width > max) t = t.slice(0, -1); return t.trimEnd() + '…'; }
function lines(g, text, max, n) {
  const words = String(text || '').split(/\s+/), out = []; let cur = '';
  for (const w of words) { const t = cur ? cur + ' ' + w : w; if (g.measureText(t).width > max && cur) { out.push(cur); cur = w; } else cur = t; }
  if (cur) out.push(cur);
  return out.length > n ? out.slice(0, n - 1).concat(fit(g, out.slice(n - 1).join(' '), max)) : out;
}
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

/**
 * plan: { place, spots, t0, sunset, wx }
 * opts: { done: ids stamped on this trip, photo: async stop => url }
 */
// mapShot(w, h): an optional async renderer of the real map at exactly the card's size → { img, pos }
export async function storyImage(plan, { done = [], photo = null, mapShot = null, sky = null } = {}) {
  await fontsReady();
  const spots = plan.spots || [], doneSet = new Set(done);
  const stamped = spots.filter(s => doneSet.has(s.id));
  // photos for the timeline and stamps (only ones served with CORS, so the image can still be saved)
  let photos = new Map();
  if (photo) await Promise.all(spots.slice(0, 8).map(async s => { try { const im = await loadImg(await photo(s)); if (im) photos.set(s.id, im); } catch {} }));
  // a canvas that picked up a photo without CORS can't be saved, so then draw a fresh one without photos
  // a dry run finds the map card's size, so the real map can be rendered to fit it exactly
  let shot = null;
  if (mapShot) { const t = document.createElement('canvas'); t.width = W; t.height = H; const box = paint(t.getContext('2d'), plan, spots, stamped, new Map(), null, sky); try { shot = await mapShot(box.w, box.h); } catch {} }
  const draw = withPhotos => { const c = document.createElement('canvas'); c.width = W; c.height = H; paint(c.getContext('2d'), plan, spots, stamped, withPhotos ? photos : new Map(), shot, sky); return c; };
  const blobOf = c => new Promise((res, rej) => { try { c.toBlob(b => b ? res(b) : rej(new Error('blob')), 'image/png'); } catch (e) { rej(e); } });
  try { return await blobOf(draw(true)); } catch { return await blobOf(draw(false)); }
}

export const kmOf = pts => { let d = 0; for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], b = pts[i], R = 6371, r = Math.PI / 180, x = (b.lon - a.lon) * r * Math.cos((a.lat + b.lat) * r / 2), y = (b.lat - a.lat) * r; d += Math.hypot(x, y) * R; } return d; };
export const hrsOf = (spots, t0) => { const a = t0 || spots[0]?.arrive, b = spots[spots.length - 1]?.leave; if (!a || !b || b <= a) return ''; const m = Math.round((b - a) / 60000); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 >= 10 ? ' ' + (m % 60) + ' m' : ''}`; };

function paint(g, plan, spots, stamped, photos, shot, sky) {
  g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
  const n = spots.length, done = new Set(stamped.map(s => s.id));
  // ---- the sky of the hour the day began, fading into the app's dark
  const [top, mid, hor] = sky || ['#141a33', '#3b2f5c', '#e08a5f'];
  g.fillStyle = '#0b0c0f'; g.fillRect(0, 0, W, H);
  const sg = g.createLinearGradient(0, 0, 0, 1100); sg.addColorStop(0, top); sg.addColorStop(.45, mid); sg.addColorStop(.8, hor); sg.addColorStop(1, 'rgba(11,12,15,0)');
  g.globalAlpha = .9; g.fillStyle = sg; g.fillRect(0, 0, W, 1100); g.globalAlpha = 1;
  const fade = g.createLinearGradient(0, 560, 0, 1100); fade.addColorStop(0, 'rgba(11,12,15,0)'); fade.addColorStop(1, 'rgba(11,12,15,1)'); g.fillStyle = fade; g.fillRect(0, 560, W, 540);

  // ---- header: small wordmark, the date line, the place
  wordmark(g, 80, 250, 46, { color: 'rgba(255,255,255,.92)' });
  const name = plan.title || `A day in ${plan.place.name.split(',')[0]}`;
  g.font = `500 34px ${SANS}`; g.fillStyle = 'rgba(255,255,255,.78)';
  const sub = [plan.t0 && new Date(plan.t0).toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' }), plan.wx?.text && `${plan.wx.text}${plan.wx.temp != null ? ' ' + plan.wx.temp + '°' : ''}`].filter(Boolean).join(' · ');
  g.fillText(fit(g, sub, W - 160), 82, 340);
  let fs = 104; g.font = `700 ${fs}px ${DISP}`; const tl = () => lines(g, name, W - 160, 2);
  while (fs > 64 && tl().some(l => g.measureText(l).width > W - 160)) { fs -= 4; g.font = `700 ${fs}px ${DISP}`; }
  if (g.letterSpacing !== undefined) g.letterSpacing = `${-fs * .02}px`;
  const tls = tl(); g.fillStyle = INK; tls.forEach((l, k) => g.fillText(l, 76, 340 + fs * 1.08 * (k + 1)));
  if (g.letterSpacing !== undefined) g.letterSpacing = '0px';
  let y = 340 + fs * 1.08 * tls.length + 50;

  // ---- the numbers people share: stops, distance, time
  const km = kmOf([plan.place, ...spots]), hrs = hrsOf(spots, plan.t0);
  const stats = [[String(n), n === 1 ? 'stop' : 'stops'], [km >= 10 ? Math.round(km) : km.toFixed(1), 'km'], hrs && [hrs, '']].filter(Boolean);
  let sx = 80; stats.forEach(([v, l], i) => {
    g.font = `700 64px ${DISP}`; g.fillStyle = INK; g.fillText(v, sx, y + 56); const vw = g.measureText(v).width;
    g.font = `500 30px ${SANS}`; g.fillStyle = MUT; if (l) g.fillText(l, sx + vw + 10, y + 56); sx += vw + (l ? 10 + g.measureText(l).width : 0) + 56;
  });
  y += 110;

  // ---- the map with the route (the hero), sized to leave room for the stops
  const show = Math.min(n, 8), rowH = n > 5 ? 80 : 92, listH = show * rowH + (n > show ? 50 : 0);
  const footY = 1700, mapH = Math.max(380, Math.min(980, footY - 60 - listH - 50 - y));   // the map takes whatever the stops don't need
  const box = { x: 60, y, w: W - 120, h: mapH }, pts = [plan.place, ...spots];
  g.save(); rr(g, box.x, box.y, box.w, box.h, 48); g.fillStyle = '#16171b'; g.fill(); g.clip();
  let P;
  if (shot) {
    const iw = shot.img.width, ih = shot.img.height, sc = Math.max(box.w / iw, box.h / ih), ox = box.x + (box.w - iw * sc) / 2, oy = box.y + (box.h - ih * sc) / 2;
    g.drawImage(shot.img, ox, oy, iw * sc, ih * sc);
    P = p => { const q = shot.pos[pts.indexOf(p)] || [0, 0]; return [ox + q[0] * sc, oy + q[1] * sc]; };
  } else {
    const k = Math.cos(plan.place.lat * Math.PI / 180), xs = pts.map(p => p.lon * k), ys = pts.map(p => p.lat);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys), pad = 100;
    const sc = Math.min((box.w - pad * 2) / Math.max(maxX - minX, 1e-4), (box.h - pad * 2) / Math.max(maxY - minY, 1e-4));
    const ox = box.x + (box.w - (maxX - minX) * sc) / 2, oy = box.y + (box.h - (maxY - minY) * sc) / 2;
    P = p => [ox + (p.lon * k - minX) * sc, oy + (maxY - p.lat) * sc];
  }
  // the route as in the app: one solid orange line with a dark edge so it reads on any map
  g.lineCap = 'round'; g.lineJoin = 'round';
  const path = () => { g.beginPath(); pts.forEach((p, i) => { const [px, py] = P(p); if (!i) return g.moveTo(px, py); const [qx, qy] = P(pts[i - 1]); const mx = (qx + px) / 2 - (py - qy) * .18, my = (qy + py) / 2 + (px - qx) * .18; g.quadraticCurveTo(mx, my, px, py); }); };
  path(); g.strokeStyle = 'rgba(0,0,0,.45)'; g.lineWidth = 14; g.stroke();
  path(); g.strokeStyle = ACC; g.lineWidth = 8; g.stroke();
  g.restore();
  const [cx0, cy0] = P(plan.place);
  g.fillStyle = 'rgba(10,132,255,.28)'; g.beginPath(); g.arc(cx0, cy0, 26, 0, 7); g.fill();
  g.fillStyle = '#fff'; g.beginPath(); g.arc(cx0, cy0, 15, 0, 7); g.fill(); g.fillStyle = '#3b82f6'; g.beginPath(); g.arc(cx0, cy0, 10, 0, 7); g.fill();
  spots.forEach((s, i) => {
    const [px, py] = P(s);
    const col = colOf(s); g.save(); g.shadowColor = 'rgba(0,0,0,.45)'; g.shadowBlur = 14; g.shadowOffsetY = 4; g.fillStyle = col; g.beginPath(); g.arc(px, py, 28, 0, 7); g.fill(); g.restore();
    g.strokeStyle = '#fff'; g.lineWidth = 5; g.beginPath(); g.arc(px, py, 28, 0, 7); g.stroke();
    g.fillStyle = inkOn(col); g.font = `700 26px ${SANS}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(i + 1), px, py + 1);
    g.textAlign = 'left'; g.textBaseline = 'alphabetic';
  });
  if (shot) { g.save(); g.font = `500 17px ${SANS}`; g.textAlign = 'right'; g.fillStyle = 'rgba(255,255,255,.45)'; g.fillText('© OpenFreeMap © OpenStreetMap', box.x + box.w - 28, box.y + box.h - 20); g.restore(); }

  // ---- the stops: number, name, then time and kind; a tick on the ones you stamped
  const ly = box.y + box.h + 50, thumb = 68;
  spots.slice(0, show).forEach((s, i) => {
    const ry = ly + i * rowH, ph = photos.get(s.id), right = ph ? W - 80 - thumb - 22 : W - 80;
    const col = colOf(s); g.fillStyle = col; g.beginPath(); g.arc(104, ry + 34, 22, 0, 7); g.fill();
    g.fillStyle = inkOn(col); g.font = `700 24px ${SANS}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(i + 1), 104, ry + 35); g.textAlign = 'left'; g.textBaseline = 'alphabetic';
    g.fillStyle = INK; g.font = `600 36px ${DISP}`; const nm = fit(g, s.name, right - 150 - (done.has(s.id) ? 50 : 0)); g.fillText(nm, 150, ry + 30);
    if (done.has(s.id)) { const tx = 150 + g.measureText(nm).width + 16; g.strokeStyle = OK; g.lineWidth = 4.5; g.lineCap = 'round'; g.lineJoin = 'round'; g.beginPath(); g.moveTo(tx, ry + 18); g.lineTo(tx + 9, ry + 27); g.lineTo(tx + 26, ry + 9); g.stroke(); }
    g.fillStyle = MUT; g.font = `500 26px ${SANS}`; g.fillText(fit(g, [s.arrive && time(s.arrive), s.kind].filter(Boolean).join(' · '), right - 150), 150, ry + 68);
    if (ph) { const tx = W - 80 - thumb, ty = ry + 34 - thumb / 2; g.save(); rr(g, tx, ty, thumb, thumb, 16); g.clip(); cover(g, ph, tx, ty, thumb, thumb); g.restore(); }
  });
  if (n > show) { g.fillStyle = DIM; g.font = `500 28px ${SANS}`; g.fillText(`and ${n - show} more`, 150, ly + show * rowH + 26); }

  // ---- a quiet sign-off
  g.textAlign = 'center'; g.fillStyle = DIM; g.font = `500 28px ${SANS}`; g.fillText(`Planned with Wander · ${location.host}`, W / 2, 1800); g.textAlign = 'left';
  return box;
}
