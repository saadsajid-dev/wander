import { openAt, openFor, likelyOpenFor } from './hours.js';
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
// where the sun is right now: compass bearing and height above the horizon, in degrees
export function sunPosition(date, lat, lon) {
  const d = date.valueOf() / DAY - 0.5 + J1970 - J2000;
  const M = RAD * (357.5291 + 0.98560028 * d);
  const L = M + RAD * (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 0.0003 * Math.sin(3 * M)) + RAD * 102.9372 + Math.PI;
  const dec = Math.asin(Math.sin(E) * Math.sin(L)), ra = Math.atan2(Math.sin(L) * Math.cos(E), Math.cos(L));
  const H = RAD * (280.16 + 360.9856235 * d) - RAD * -lon - ra, phi = RAD * lat;
  const az = Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(phi) - Math.tan(dec) * Math.cos(phi));
  const alt = Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(H));
  return { az: ((az / RAD) + 180 + 360) % 360, alt: alt / RAD };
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
  const u = `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(3)}&longitude=${lon.toFixed(3)}&hourly=precipitation_probability,weather_code,temperature_2m,cloud_cover&daily=sunrise,sunset,precipitation_sum&past_days=3&forecast_days=3&timezone=auto`;
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 6000);
  try { const r = await fetch(u, { signal: ctl.signal }); return r.ok ? parseWeather(await r.json()) : null; }
  catch { return null; } finally { clearTimeout(t); }
}
export function parseWeather(j) {
  const off = (j.utc_offset_seconds || 0) * 1000, at = s => Date.parse(s + (s.length === 16 ? ':00Z' : 'Z')) - off;
  const h = j.hourly || {}, d = j.daily || {};
  const hours = (h.time || []).map((t, i) => ({ t: at(t), p: h.precipitation_probability?.[i] ?? 0, code: h.weather_code?.[i] ?? 0, temp: h.temperature_2m?.[i], cloud: h.cloud_cover?.[i] }));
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
export function timeline(start, seq, mode, t0, anchorId = null, sunset = null, maxStay = Infinity) {
  const L = legs(start, seq, mode); let t = t0;
  return L.map(s => {
    let arrive = t + s.legMin * 60000, wait = 0;
    if (s.id === anchorId && sunset) { const target = sunset - 25 * 60000; if (arrive < target) { wait = Math.round((target - arrive) / 60000); arrive = target; } }
    const stay = Math.min(dwell(s), Math.max(15, maxStay)), leave = arrive + stay * 60000; t = leave;
    return { ...s, arrive, leave, stay, wait, sunsetStop: s.id === anchorId };
  });
}

// Build the day the way a person would spend it:
// - how long you have decides how many stops (15–30 min: the one best place within reach), unless you pick a number
// - variety: never two of the same kind of place in a row, at most one of each kind
// - food at meal times, between other stops, never two eateries back to back
// - with "end at sunset", the outing finishes at the best golden-hour spot, timed for the light
// - no outdoor stops after dark
// A fixed list (after the user removes, swaps or drags a stop) keeps its order.
const VIEW = new Set(['Lookout', 'Summit', 'Cliffs', 'Lighthouse']), WATER = new Set(['Beach', 'Bay', 'Jetty', 'Marina']);
const SNACK = new Set(['Café', 'Ice cream']);
const OUTDOOR_CATS = new Set(['scenic', 'nature', 'beaches']);
export const group = c => c.cat === 'food' ? 'food' : VIEW.has(c.kind) ? 'view' : WATER.has(c.kind) ? 'water' : c.kind;
export const maxStops = min => min <= 30 ? 1 : min <= 60 ? 2 : min <= 120 ? 3 : min <= 240 ? 5 : 8;
export const placeKey = c => `${String(c.name || '').toLowerCase()}|${(+c.lat).toFixed(3)}|${(+c.lon).toFixed(3)}`;
const legMin = (a, b, mode) => { const road = km(a, b) * 1.35; return Math.round(mode === 'transit' ? road / 18 * 60 + 10 : road / 40 * 60 + 5); };
const clockMin = t => { const d = new Date(t); return d.getHours() * 60 + d.getMinutes(); };
export const meal = t => { const m = clockMin(t); return m >= 420 && m < 630 ? 'breakfast' : m >= 690 && m < 870 ? 'lunch' : m >= 1050 && m < 1260 ? 'dinner' : null; };
// the meals an outing spans (breakfast 7–10:30, lunch 11:30–2:30, dinner 5:30–9), and the one it opens with, if any
const MEALW = { breakfast: [420, 630], lunch: [690, 870], dinner: [1050, 1260] };
export function mealsIn(s0, end) {
  const a = clockMin(s0), b = a + (end - s0) / MIN;
  const need = Object.entries(MEALW).filter(([, [w0, w1]]) => w0 <= b - 30 && w1 >= a + 45).map(([k]) => k);
  const open = Object.entries(MEALW).find(([, [w0, w1]]) => a >= w0 - 30 && a < w1 - 30)?.[0] || null;   // starting at (or just before) a mealtime: eat first
  return { need, open: open && need.includes(open) ? open : null };
}
const MIN = 60000;

// in a short outing, don't spend most of it in one place (a museum's usual 75 min in a 2 h trip)
export const stayCap = (budget, n) => budget >= 480 ? Infinity : Math.max(15, Math.round(budget / Math.max(1, n) * 1.15));
// open when you'd be there? false = closed (skip it); null = hours unknown
// outdoors only in daylight: not before about 6 am, not after dusk
const dark = (c, arrive, sunset) => OUTDOOR_CATS.has(c.cat) && (clockMin(arrive) < 360 || (sunset && arrive > sunset + 20 * MIN));
// what people who went said about this place around this day and time (beats listed or usual hours)
function reported(c, t) {
  if (!c.rep?.length) return null;
  const d = new Date(t), dow = d.getDay(), m = clockMin(t), near = c.rep.filter(([w, mm]) => w === dow && Math.abs(mm - m) <= 90);
  if (!near.length) return null;
  const yes = near.filter(r => r[2]).length;
  return yes * 2 > near.length ? true : yes * 2 < near.length ? false : null;
}
const fits = (c, arrive, stay, sunset = null) => dark(c, arrive, sunset) ? false : reported(c, arrive) ?? likelyOpenFor(c, arrive, Math.min(stay, 45));
// your taste, learned from Loved it / Fine / Skip: { kind: {Lookout: 2}, cat: {food: -1} }
export function tasteBonus(c, prefs) {
  if (!prefs) return 0;
  const k = prefs.kind?.[c.kind] || 0, g = prefs.cat?.[c.cat] || 0;
  return Math.max(-3, Math.min(3, k * 1.2 + g * .6));
}
const mark = tl => tl.map(s => likelyOpenFor(s, s.arrive, Math.min(s.stay || 30, 45)) === false ? { ...s, closed: true } : s);
// `stops`: how many places you asked for (null = let the time decide). With a set number, the time stretches to fit them,
// and any spare time is spent at the places rather than adding more
export function buildDay({ start, pool, mode = 'drive', t0 = Date.now(), budget = 120, sunset = null, endAtSunset = false, fixed = null, shuffle = false, done = null, prefs = null, stops = null }) {
  if (stops) { const r = buildDay({ start, pool, mode, t0, budget: Math.max(budget, stops * 55), sunset, endAtSunset, fixed, shuffle, done, prefs, n0: stops }); return stretch(r, budget); }
  return dayFor(...arguments);
}
// spread spare time over the stops (2 hours at one lookout means 2 hours there, not 40 minutes and home)
function stretch(r, budget) {
  const tl = r.tl; if (!tl.length || r.anchor) return r;
  const spare = r.t0 + budget * MIN - tl[tl.length - 1].leave; if (spare < 10 * MIN) return r;
  const per = Math.floor(spare / tl.length / MIN / 5) * 5 * MIN; let shift = 0;
  return { ...r, tl: tl.map(s => { const arrive = s.arrive + shift, stay = s.stay + per / MIN; shift += per; return { ...s, arrive, stay, leave: arrive + stay * MIN }; }) };
}
function dayFor({ start, pool, mode = 'drive', t0 = Date.now(), budget = 120, sunset = null, endAtSunset = false, fixed = null, shuffle = false, done = null, prefs = null, n0 = null }) {
  const sunsetOK = !!(endAtSunset && sunset && sunset > t0 + 15 * MIN);
  if (fixed) {
    const last = fixed[fixed.length - 1], anchor = sunsetOK && last && SUNSET_KINDS.has(last.kind) ? last.id : null;
    return { tl: mark(timeline(start, fixed, mode, t0, anchor, sunset, stayCap(budget, fixed.length))), t0 };
  }
  if (!pool.length) return { tl: [], t0 };
  const isDone = c => !!done && done.has(placeKey(c));
  const jitter = new Map(pool.map(c => [c.id, shuffle ? Math.random() * 4 : 0]));
  const val = c => (c.score ?? 5) + tasteBonus(c, prefs) + jitter.get(c.id) - (isDone(c) ? 2.5 : 0) - (c.cat === 'food' && openAt(c.oh, t0) === null ? 1.2 : 0);   // places you've been still show up, just less often
  const catsAll = new Set(pool.map(c => c.cat));
  const n = n0 || (budget >= 60 ? Math.max(maxStops(budget), Math.min(catsAll.size, 5)) : maxStops(budget));
  const cap = stayCap(budget, n);

  // short outing: the single best place within reach
  if (n === 1) {
    const views = pool.filter(c => SUNSET_KINDS.has(c.kind)), list = sunsetOK && views.length ? views : pool;
    const reach = n0 ? Math.max(15, Math.min(45, budget * .3)) : Math.max(15, budget * .9);   // one place for a long while: somewhere worth it, not a long drive
    let best = null, bv = -1e9;
    for (const c of list) { const m = legMin(start, c, mode); if (m > reach || fits(c, t0 + m * MIN, Math.min(dwell(c), budget), sunset) === false) continue; const v = val(c) - m * .25; if (v > bv) { bv = v; best = c; } }
    if (!best) best = list.filter(c => fits(c, t0 + legMin(start, c, mode) * MIN, 30, sunset) !== false).sort((a, b) => km(start, a) - km(start, b))[0];
    if (!best) return { tl: [], t0, nothingOpen: true };
    const lm = legMin(start, best, mode), anchor = sunsetOK && SUNSET_KINDS.has(best.kind);
    const s0 = anchor ? Math.max(t0, sunset - 25 * MIN - lm * MIN) : t0;
    const tl = timeline(start, [best], mode, s0, anchor ? best.id : null, sunset).map(s => { const stay = Math.max(10, Math.min(s.stay, budget)); return { ...s, stay, leave: s.arrive + stay * MIN }; });
    return { tl: mark(tl), t0: s0 };
  }

  // a golden-hour finish: the best sunset spot, kept for last; the rest of the time comes before it
  let anchor = null, s0 = t0, end = t0 + budget * MIN;
  if (sunsetOK) {
    let bv = -1e9;
    for (const c of pool) if (SUNSET_KINDS.has(c.kind) && fits(c, sunset - 25 * MIN, 40) !== false) { const v = val(c) - legMin(start, c, mode) * .1; if (v > bv) { bv = v; anchor = c; } }
    if (anchor) { end = sunset + 15 * MIN; s0 = Math.max(t0, end - budget * MIN); }
  }
  const cats = catsAll, mixed = cats.size > 1, slots = n - (anchor ? 1 : 0);
  const kindCap = mixed ? 1 : 2, groupCap = mixed ? (slots >= 6 ? 2 : 1) : 99;
  // one greedy pass through the day; `opener` forces the first stop
  const M = catsAll.has('food') && mixed ? mealsIn(s0, end) : { need: [], open: null };
  const pass = opener => {
    const uncovered = new Set(cats); if (anchor) uncovered.delete(anchor.cat);
    const seq = [], used = new Set(anchor ? [anchor.id] : []), kinds = {}, groups = {}, meals = new Set();
    let cur = start, t = s0, food = 0, snack = 0, lastFood = -1e15, score = 0;
    while (seq.length < slots) {
      let best = null, bv = -1e9;
      const must = slots - seq.length <= uncovered.size;                                      // the remaining slots are needed for interests not yet covered
      const eatFirst = M.open && !seq.length && !opener && !pass.noMealFirst;   // a 9am start opens with breakfast, a 6pm start with dinner
      for (const c of (opener && !seq.length ? [opener] : pool)) {
        if (used.has(c.id) || (must && !uncovered.has(c.cat) && !(opener && !seq.length))) continue;
        if (eatFirst && c.cat !== 'food') continue;
        const lm = legMin(cur, c, mode), arrive = t + lm * MIN, leave = arrive + Math.min(dwell(c), cap) * MIN, g = group(c), last = seq[seq.length - 1];
        if (anchor ? leave + legMin(c, anchor, mode) * MIN > sunset - 15 * MIN : leave > end + 10 * MIN) continue;
        if (sunset && OUTDOOR_CATS.has(c.cat) && arrive > sunset + 20 * MIN) continue;        // nothing outdoors after dark
        if (fits(c, arrive, Math.min(dwell(c), cap), sunset) === false) continue;               // closed (or dark) when you'd get there
        if ((kinds[c.kind] || 0) >= kindCap || (g !== 'food' && (groups[g] || 0) >= groupCap)) continue;
        let v = val(c) - lm * .2 + (uncovered.has(c.cat) ? 3 : 0);
        if (last && group(last) === g) { if (mixed && !must) continue; v -= 3; }             // variety
        if (anchor && seq.length === slots - 1 && g === group(anchor)) v -= 5;                 // don't end on two lookouts
        if (g === 'food' && mixed) {
          const m = meal(arrive), isSnack = SNACK.has(c.kind), cm = clockMin(arrive);
          if (arrive - lastFood < 100 * MIN) continue;                                         // space meals out
          const ok = (m && !meals.has(m) && (!isSnack || m === 'breakfast')) || (isSnack && !snack && cm >= 870 && cm < 1050 && seq.length > 0) || (!food && seq.length > 0 && slots - seq.length <= Math.ceil(slots / 2));
          if (!ok && !must && !(opener && !seq.length)) continue;
          if (seq.length === 0 && slots > 2 && !m) continue;                                   // don't open a long day with food
          v += m && !meals.has(m) ? (M.need.includes(m) ? 9 : 4) : 1.5;                         // a meal this outing spans, at its time, comes first
          if (eatFirst && m === M.open) v += 6;
        }
        if (v > bv) { bv = v; best = { c, arrive, leave }; }
      }
      if (!best && eatFirst) { pass.noMealFirst = true; continue; }                           // nowhere to eat open yet: start with something else
      if (!best) { if (opener && !seq.length) return null; break; }
      const { c } = best; seq.push(c); used.add(c.id); kinds[c.kind] = (kinds[c.kind] || 0) + 1; groups[group(c)] = (groups[group(c)] || 0) + 1; score += bv;
      if (c.cat === 'food') { lastFood = best.leave; food++; const m = meal(best.arrive); if (SNACK.has(c.kind) && m !== 'breakfast') snack++; else if (m) meals.add(m); }   // a café at 9am is breakfast
      cur = c; t = best.leave; uncovered.delete(c.cat);
    }
    pass.noMealFirst = false;
    return { seq, used, uncovered, cur, t, score, meals, first: seq[0] };
  };
  // greedy can paint itself into a corner (dinner first, then it's too dark for the lookout),
  // so also try starting with each interest's best few places and keep the plan that covers the most
  // meals at their times matter more than anything but covering your interests: breakfast first at 9am, lunch at lunchtime
  const rank = r => (cats.size - r.uncovered.size) * 1000 + M.need.filter(m => r.meals.has(m)).length * 600 + (M.open && r.first?.cat === 'food' && r.meals.has(M.open) ? 400 : 0) + r.seq.length * 40 + r.score;
  let bestRun = pass(null);
  for (const cat of cats) for (const o of pool.filter(c => c.cat === cat && c !== anchor).sort((a, b) => val(b) - val(a)).slice(0, 3)) {
    const r = pass(o); if (r && rank(r) > rank(bestRun)) bestRun = r;
  }
  const { seq, used, uncovered } = bestRun; let { cur, t } = bestRun;
  // an interest that still has no stop (nothing fitted the time): add its best place anyway
  for (const cat of n0 ? [] : uncovered) {
    if (sunset && OUTDOOR_CATS.has(cat) && t > sunset + 10 * MIN) continue;               // not outdoors after dark, even to cover an interest
    const c = pool.filter(x => x.cat === cat && !used.has(x.id) && fits(x, t + 15 * MIN, 30, sunset) !== false).sort((a, b) => (val(b) - km(cur, b) * .5) - (val(a) - km(cur, a) * .5))[0];
    if (!c) continue;
    const at = c.cat === 'food' && seq.length > 1 ? Math.ceil(seq.length / 2) : seq.length;
    seq.splice(at, 0, c); used.add(c.id);
  }
  if (anchor) seq.push(anchor);
  if (!seq.length) return { tl: [], t0: s0, nothingOpen: true };
  let tl = timeline(start, seq, mode, s0, anchor?.id ?? null, sunset, stayCap(budget, seq.length));
  // extra stops for uncovered interests can push the sunset spot late: start earlier if there's time
  const late = anchor ? tl[tl.length - 1].arrive - (sunset - 25 * MIN) : 0;
  if (late > 0 && s0 > t0) { s0 = Math.max(t0, s0 - late); tl = timeline(start, seq, mode, s0, anchor.id, sunset, stayCap(budget, seq.length)); }
  return { tl: mark(tl), t0: s0, anchor };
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

// cloud cover (%) nearest to a time, for photo tips
export function cloudAt(wx, t) { if (!wx?.hours?.length) return null; let b = wx.hours[0]; for (const h of wx.hours) if (Math.abs(h.t - t) < Math.abs(b.t - t)) b = h; return Math.abs(b.t - t) < 2 * 3600000 ? b.cloud ?? null : null; }
