// A 1080×1920 story image of the day: route drawn on a dark card, numbered stops with times,
// sized for Instagram / TikTok stories. Drawn on a canvas, so it works offline and needs no server.
const W = 1080, H = 1920, ACC = '#ff6a3d', GOLD = '#ffc53d', OK = '#34d399';
const FONT = '-apple-system, BlinkMacSystemFont, "SF Pro Display", Inter, system-ui, sans-serif';
const time = t => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).replace(/\s?([AP]M)/i, (m, x) => ' ' + x.toLowerCase());

function rr(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
function fit(ctx, text, max) { if (ctx.measureText(text).width <= max) return text; let t = text; while (t.length > 1 && ctx.measureText(t + '…').width > max) t = t.slice(0, -1); return t + '…'; }

export async function storyImage(plan) {
  try { await document.fonts?.ready; } catch {}
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  // background
  const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#15171b'); g.addColorStop(1, '#0a0b0d');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  const glow = ctx.createRadialGradient(W * .8, 260, 0, W * .8, 260, 700); glow.addColorStop(0, 'rgba(255,106,61,.22)'); glow.addColorStop(1, 'rgba(255,106,61,0)');
  ctx.fillStyle = glow; ctx.fillRect(0, 0, W, H);
  // header
  ctx.fillStyle = ACC; rr(ctx, 80, 96, 44, 44, 13); ctx.fill();
  ctx.fillStyle = '#a3a8b1'; ctx.font = `600 34px ${FONT}`; ctx.textBaseline = 'middle'; ctx.fillText('Wander', 142, 119);
  ctx.textBaseline = 'alphabetic'; ctx.fillStyle = '#f5f6f8'; ctx.font = `700 84px ${FONT}`;
  ctx.fillText(fit(ctx, `A day in ${plan.place.name.split(',')[0]}`, W - 160), 80, 260);
  ctx.fillStyle = '#a3a8b1'; ctx.font = `500 36px ${FONT}`;
  const sub = [plan.t0 && new Date(plan.t0).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' }), plan.wx?.text && `${plan.wx.text}${plan.wx.temp != null ? ' ' + plan.wx.temp + '°' : ''}`, plan.sunset && `Sunset ${time(plan.sunset)}`].filter(Boolean).join('  ·  ');
  ctx.fillText(fit(ctx, sub, W - 160), 80, 320);
  // route map box
  const box = { x: 80, y: 380, w: W - 160, h: 700 };
  ctx.fillStyle = 'rgba(255,255,255,.05)'; rr(ctx, box.x, box.y, box.w, box.h, 40); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,.08)'; ctx.lineWidth = 2; ctx.stroke();
  const pts = [plan.place, ...plan.spots], k = Math.cos(plan.place.lat * Math.PI / 180);
  const xs = pts.map(p => p.lon * k), ys = pts.map(p => p.lat);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const pad = 90, sc = Math.min((box.w - pad * 2) / Math.max(maxX - minX, 1e-4), (box.h - pad * 2) / Math.max(maxY - minY, 1e-4));
  const ox = box.x + (box.w - (maxX - minX) * sc) / 2, oy = box.y + (box.h - (maxY - minY) * sc) / 2;
  const P = p => [ox + (p.lon * k - minX) * sc, oy + (maxY - p.lat) * sc];
  // faint grid
  ctx.save(); rr(ctx, box.x, box.y, box.w, box.h, 40); ctx.clip();
  ctx.strokeStyle = 'rgba(255,255,255,.035)'; ctx.lineWidth = 2;
  for (let x = box.x; x < box.x + box.w; x += 60) { ctx.beginPath(); ctx.moveTo(x, box.y); ctx.lineTo(x, box.y + box.h); ctx.stroke(); }
  for (let y = box.y; y < box.y + box.h; y += 60) { ctx.beginPath(); ctx.moveTo(box.x, y); ctx.lineTo(box.x + box.w, y); ctx.stroke(); }
  // route
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const path = () => { ctx.beginPath(); pts.forEach((p, i) => { const [x, y] = P(p); if (!i) return ctx.moveTo(x, y); const [px, py] = P(pts[i - 1]); const mx = (px + x) / 2 - (y - py) * .18, my = (py + y) / 2 + (x - px) * .18; ctx.quadraticCurveTo(mx, my, x, y); }); };
  path(); ctx.strokeStyle = 'rgba(255,106,61,.28)'; ctx.lineWidth = 22; ctx.stroke();
  path(); ctx.strokeStyle = ACC; ctx.lineWidth = 7; ctx.stroke();
  ctx.restore();
  // start + pins
  const [sx, sy] = P(plan.place);
  ctx.fillStyle = 'rgba(59,130,246,.3)'; ctx.beginPath(); ctx.arc(sx, sy, 26, 0, 7); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(sx, sy, 14, 0, 7); ctx.fill(); ctx.fillStyle = '#3b82f6'; ctx.beginPath(); ctx.arc(sx, sy, 9, 0, 7); ctx.fill();
  plan.spots.forEach((s, i) => {
    const [x, y] = P(s), col = s.hidden ? GOLD : ACC;
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x, y, 30, 0, 7); ctx.fill();
    ctx.fillStyle = col; ctx.beginPath(); ctx.arc(x, y, 25, 0, 7); ctx.fill();
    ctx.fillStyle = s.hidden ? '#241a00' : '#fff'; ctx.font = `700 26px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(String(i + 1), x, y + 1);
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  });
  // stop list
  let y = 1170; const rowH = Math.min(96, (H - 200 - y) / Math.max(plan.spots.length, 1));
  plan.spots.slice(0, 8).forEach((s, i) => {
    const col = s.hidden ? GOLD : ACC;
    ctx.fillStyle = col; ctx.beginPath(); ctx.arc(104, y - 12, 24, 0, 7); ctx.fill();
    ctx.fillStyle = s.hidden ? '#241a00' : '#fff'; ctx.font = `700 24px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(String(i + 1), 104, y - 11); ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    if (s.arrive) { ctx.fillStyle = '#a3a8b1'; ctx.font = `600 30px ${FONT}`; ctx.fillText(time(s.arrive), 152, y); }
    ctx.fillStyle = '#f5f6f8'; ctx.font = `600 36px ${FONT}`;
    const nx = s.arrive ? 300 : 152; ctx.fillText(fit(ctx, s.name, W - nx - 80 - (s.sunsetStop || s.diets?.length ? 200 : 0)), nx, y);
    const tag = s.sunsetStop ? ['Sunset', GOLD] : s.diets?.length ? [s.diets[0], /^Likely/.test(s.diets[0]) ? GOLD : OK] : null;
    if (tag) { ctx.font = `600 26px ${FONT}`; const tw = ctx.measureText(tag[0]).width; ctx.fillStyle = tag[1]; ctx.textAlign = 'right'; ctx.fillText(tag[0], W - 80, y); ctx.textAlign = 'left'; }
    y += rowH;
  });
  if (plan.spots.length > 8) { ctx.fillStyle = '#6d727b'; ctx.font = `500 30px ${FONT}`; ctx.fillText(`+ ${plan.spots.length - 8} more stops`, 152, y); }
  // footer
  ctx.fillStyle = '#6d727b'; ctx.font = `500 30px ${FONT}`; ctx.textAlign = 'center';
  ctx.fillText(`Planned with Wander · ${location.host}`, W / 2, H - 90); ctx.textAlign = 'left';
  return await new Promise(res => c.toBlob(res, 'image/png'));
}
