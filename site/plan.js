// Planning in time: sun position, weather, how long to spend at each stop, and fitting the
// day into a time budget with a lookout timed for sunset. Shared by the browser and tests.
import { route, legs, km } from './spots.js';

/* ---------------- sun ---------------- */
// Sun azimuth (compass bearing, degrees clockwise from north). Standard low-precision solar
// formulas (as used by SunCalc); accurate to a degree or two, plenty for "which way is sunset".
const RAD = Math.PI / 180, DAY = 86400000, J1970 = 2440588, J2000 = 2451545, E = RAD * 23.4397;
export function sunAzimuth(date, lat, lon) {
  const d = date.valueOf() / DAY - 0.5 + J1970 - J2000;
  const M = RAD * (357.5291 + 0.98560028 * d);
  const L = M + RAD * (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 0.0003 * Math.sin(3 * M)) + RAD * 102.9372 + Math.PI;
  const dec = Math.asin(Math.sin(E) * Math.sin(L)), ra = Math.atan2(Math.sin(L) * Math.cos(E), Math.cos(L));
  const H = RAD * (280.16 + 360.9856235 * d) - RAD * -lon - ra, phi = RAD * lat;
  const az = Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(phi) - Math.tan(dec) * Math.cos(phi));
  return ((az / RAD) + 180 + 360) % 360;
}
const COMPASS = { N: 0, NNE: 22.5, NE: 45, ENE: 67.5, E: 90, ESE: 112.5, SE: 135, SSE: 157.5, S: 180, SSW: 202.5, SW: 225, WSW: 247.5, W: 270, WNW: 292.5, NW: 315, NNW: 337.5 };
export function parseDirection(v) {
  if (v == null || v === '') return null;
  const s = String(v).trim().toUpperCase().split(/[;-]/)[0];
  if (s in COMPASS) return COMPASS[s];
  const n = parseFloat(s); return isFinite(n) ? ((n % 360) + 360) % 360 : null;
}
export const angleDiff = (a, b) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };

/* ---------------- weather (Open-Meteo, free, no key) ---------------- */
export async function getWeather(lat, lon) {
  const u = `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(3)}&longitude=${lon.toFixed(3)}&hourly=precipitation_probability,weather_code,temperature_2m&daily=sunrise,sunset,precipitation_sum&past_days=3&forecast_days=3&timezone=auto`;
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 6000);
  try { const r = await fetch(u, { signal: ctl.signal }); return r.ok ? parseWeather(await r.json()) : null; }
  catch { return null; } finally { clearTimeout(t); }
}
export function parseWeather(j) {
  const off = (j.utc_offset_seconds || 0) * 1000, at = s => Date.parse(s + (s.length === 16 ? ':00Z' : 'Z')) - off;
  const h = j.hourly || {}, d = j.daily || {};
  const hours = (h.time || []).map((t, i) => ({ t: at(t), p: h.precipitation_probability?.[i] ?? 0, code: h.weather_code?.[i] ?? 0, temp: h.temperature_2m?.[i] }));
  const days = (d.time || []).map((t, i) => ({ date: t, sunrise: at(d.sunrise[i]), sunset: at(d.sunset[i]), rain: d.precipitation_sum?.[i] ?? 0 }));
  return { hours, days };
}
const WMO = c => c === 0 ? 'Clear' : c <= 2 ? 'Mostly sunny' : c === 3 ? 'Cloudy' : c <= 48 ? 'Foggy' : c <= 57 ? 'Drizzle' : c <= 67 ? 'Rain' : c <= 77 ? 'Snow' : c <= 82 ? 'Showers' : 'Storms';
export const wxKind = c => c <= 1 ? 'sun' : c <= 3 ? 'cloud' : c <= 48 ? 'fog' : c <= 82 ? 'rain' : 'storm';
// Weather for a time window: what to show, and how it should change the picks
export function weatherFor(wx, t0, minutes) {
  if (!wx) return null;
  const t1 = t0 + minutes * 60000, win = wx.hours.filter(h => h.t >= t0 - 3600000 && h.t <= t1);
  if (!win.length) return null;
  const maxP = Math.max(...win.map(h => h.p)), temps = win.map(h => h.temp).filter(v => v != null);
  const codes = win.map(h => h.code), worst = Math.max(...codes), count = c => codes.filter(x => x === c).length, main = [...codes].sort((a, b) => count(b) - count(a))[0];
  const day = new Date(t0).toISOString().slice(0, 10);
  const idx = wx.days.findIndex(d => Math.abs(d.sunset - t0) < 20 * 3600000 && d.sunset > t0 - 6 * 3600000);
  const today = wx.days[idx >= 0 ? idx : wx.days.findIndex(d => d.date === day)] || null;
  const before = wx.days.filter(d => today && d.date < today.date).slice(-3).reduce((a, d) => a + (d.rain || 0), 0);
  const rain = maxP >= 60 || worst >= 61;
  return {
    rain, wet: before >= 10, rainMm: Math.round(before), maxP,
    temp: temps.length ? Math.round(Math.max(...temps)) : null,
    code: rain ? Math.max(worst, 61) : main, text: rain ? `${WMO(Math.max(worst, 61))} likely (${maxP}%)` : WMO(main),
    sunrise: today?.sunrise ?? null, sunset: today?.sunset ?? null,
  };
}

/* ---------------- time at each stop ---------------- */
export const DWELL = {
  Lookout: 20, Waterfall: 45, Beach: 60, Jetty: 25, Summit: 60, Cliffs: 30, Cave: 30, Bay: 45, Garden: 45, Reserve: 60, Park: 30, Marina: 25,
  'Picnic spot': 45, Lighthouse: 30, Restaurant: 60, Café: 30, Takeaway: 20, 'Ice cream': 15, 'Food court': 40, Market: 45, Pub: 45, Bar: 45,
  Museum: 75, Gallery: 45, 'Street art': 10, Sculpture: 10, 'Historic site': 25, Theatre: 30, Attraction: 40,
};
export const dwell = c => DWELL[c.kind] || 30;
export const SUNSET_KINDS = new Set(['Lookout', 'Jetty', 'Beach', 'Cliffs', 'Summit', 'Bay', 'Lighthouse']);

// Arrival and leave times along an ordered route
export function timeline(start, seq, mode, t0, anchorId = null, sunset = null) {
  const L = legs(start, seq, mode); let t = t0;
  return L.map(s => {
    let arrive = t + s.legMin * 60000, wait = 0;
    if (s.id === anchorId && sunset) { const target = sunset - 25 * 60000; if (arrive < target) { wait = Math.round((target - arrive) / 60000); arrive = target; } }
    const stay = dwell(s), leave = arrive + stay * 60000; t = leave;
    return { ...s, arrive, leave, stay, wait, sunsetStop: s.id === anchorId };
  });
}

// Build the day: fill the time budget from the pool (best first), time a lookout for sunset,
// or use a fixed list of stops (after a swap or skip).
export function buildDay({ start, pool, mode = 'drive', t0 = Date.now(), budget = 240, sunset = null, max = 10, fixed = null, shuffle = false }) {
  const end = t0 + budget * 60000;
  const fitsEnd = (tl, anchor) => !tl.length || tl[tl.length - 1].leave <= (anchor ? Math.max(end, sunset + 10 * 60000) : end) + 10 * 60000;
  const plan = list => {
    const anchorOK = sunset && sunset > t0 + 30 * 60000 && sunset < end + 45 * 60000;   // a little past the budget is worth it for sunset
    const anchor = anchorOK ? list.find(c => SUNSET_KINDS.has(c.kind)) : null;
    const rest = list.filter(c => c !== anchor);
    const seq = rest.length ? route(start, rest, mode) : [];
    const ordered = anchor ? [...seq.map(s => rest.find(r => r.id === s.id)), anchor] : seq.map(s => rest.find(r => r.id === s.id));
    return { tl: timeline(start, ordered, mode, t0, anchor?.id, sunset), anchor };
  };
  if (fixed) return plan(fixed);
  let order = pool.slice();
  if (shuffle) { const top = order.slice(0, 30); for (let i = top.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [top[i], top[j]] = [top[j], top[i]]; } order = top.concat(order.slice(30)); }
  // make sure a sunset spot is considered first when sunset falls inside the day
  if (sunset && sunset > t0 + 30 * 60000 && sunset < end + 45 * 60000) {
    const i = order.findIndex(c => SUNSET_KINDS.has(c.kind)); if (i > 0) order.unshift(order.splice(i, 1)[0]);
  }
  let chosen = [];
  for (const c of order) {
    if (chosen.length >= max) break;
    const tryList = chosen.concat(c), r = plan(tryList);
    if (fitsEnd(r.tl, r.anchor) && (!r.anchor || r.tl[r.tl.length - 1].arrive <= sunset - 5 * 60000)) chosen = tryList;
  }
  if (!chosen.length && order.length) chosen = [order[0]];
  return plan(chosen);
}

/* ---------------- plan links ---------------- */
const KEEP = ['id', 'name', 'lat', 'lon', 'kind', 'cat', 'facts', 'why', 'diets', 'hidden', 'best', 'caution', 'legKm', 'legMin', 'arrive', 'leave', 'stay', 'wait', 'sunsetStop', 'faces', 'community'];
export function encodePlan(p) {
  const slim = { ...p, spots: p.spots.map(s => Object.fromEntries(KEEP.filter(k => s[k] != null && s[k] !== '' && s[k] !== false).map(k => [k, s[k]]))) };
  return btoa(unescape(encodeURIComponent(JSON.stringify(slim)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function decodePlan(str) {
  try { return JSON.parse(decodeURIComponent(escape(atob(str.replace(/-/g, '+').replace(/_/g, '/'))))); } catch { return null; }
}
export { km };
