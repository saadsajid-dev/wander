import assert from 'node:assert/strict';
import { sunAzimuth, parseDirection, angleDiff, parseWeather, weatherFor, buildDay, encodePlan, decodePlan, dwell } from '../site/plan.js';
// Sydney, 9 Dec 2026, sunset ~19:58 AEDT (08:58 UTC): sun sets in the WSW-SW, azimuth ~ 240-245°
const az = sunAzimuth(new Date('2026-12-09T08:58:00Z'), -33.87, 151.21);
assert.ok(az > 232 && az < 252, 'Sydney December sunset azimuth ' + az);
// London midsummer sunset is in the NW (~310°)
const az2 = sunAzimuth(new Date('2026-06-21T20:21:00Z'), 51.5, -0.12);
assert.ok(az2 > 300 && az2 < 320, 'London June sunset ' + az2);
assert.equal(parseDirection('WSW'), 247.5); assert.equal(parseDirection('270'), 270); assert.equal(parseDirection(''), null);
assert.equal(angleDiff(350, 10), 20);

// weather: hourly + daily in local time with offset +11h
const base = '2026-12-09';
const hourly = { time: [], precipitation_probability: [], weather_code: [], temperature_2m: [] };
for (let h = 0; h < 24; h++) { hourly.time.push(`${base}T${String(h).padStart(2, '0')}:00`); hourly.precipitation_probability.push(h >= 14 ? 80 : 5); hourly.weather_code.push(h >= 14 ? 63 : 1); hourly.temperature_2m.push(20 + h / 4); }
const wx = parseWeather({ utc_offset_seconds: 39600, hourly, daily: { time: ['2026-12-06', '2026-12-07', '2026-12-08', base], sunrise: ['2026-12-06T05:38', '2026-12-07T05:38', '2026-12-08T05:38', `${base}T05:38`], sunset: ['2026-12-06T19:55', '2026-12-07T19:56', '2026-12-08T19:57', `${base}T19:58`], precipitation_sum: [8, 4, 3, 1] } });
const t9 = Date.parse(`${base}T09:00:00+11:00`), t15 = Date.parse(`${base}T15:00:00+11:00`);
const morning = weatherFor(wx, t9, 180), afternoon = weatherFor(wx, t15, 180);
assert.equal(morning.rain, false); assert.equal(afternoon.rain, true);
assert.equal(morning.wet, true, '15 mm in the last 3 days'); assert.equal(morning.rainMm, 15);
assert.equal(morning.sunset, Date.parse(`${base}T19:58:00+11:00`));

// day planning
const start = { lat: -33.87, lon: 151.21 };
const mk = (id, kind, dlat, dlon, cat = 'scenic') => ({ id, name: id, kind, cat, lat: start.lat + dlat, lon: start.lon + dlon });
const pool = [mk('cafe', 'Café', .01, 0, 'food'), mk('look', 'Lookout', .03, .02), mk('museum', 'Museum', -.01, .01, 'culture'), mk('park', 'Park', .02, -.01, 'nature'), mk('beach', 'Beach', -.03, .03, 'beaches'), mk('mural', 'Street art', 0, .015, 'culture')];
const sunset = Date.parse(`${base}T19:58:00+11:00`);
const day = buildDay({ start, pool, t0: Date.parse(`${base}T16:00:00+11:00`), budget: 240, sunset });
const tl = day.tl;
assert.ok(tl.length >= 3, 'fits several stops in 4 h');
const last = tl[tl.length - 1];
assert.ok(last.sunsetStop && ['Lookout', 'Beach'].includes(last.kind), 'a sunset spot is last');
assert.ok(last.arrive <= sunset - 20 * 60000 && last.arrive >= sunset - 40 * 60000, 'arrives ~25 min before sunset');
assert.ok(tl.every((s, i) => !i || s.arrive >= tl[i - 1].leave), 'times increase');
const short = buildDay({ start, pool, t0: Date.parse(`${base}T09:00:00+11:00`), budget: 120, sunset });
assert.ok(short.tl.length < tl.length + 3 && short.tl[short.tl.length - 1].leave <= Date.parse(`${base}T11:10:00+11:00`), 'respects a 2 h budget');
assert.ok(!short.tl.some(s => s.sunsetStop), 'no sunset anchor when sunset is outside the window');
const fixed = buildDay({ start, pool, t0: Date.parse(`${base}T10:00:00+11:00`), budget: 240, sunset, fixed: [pool[2], pool[0]] });
assert.deepEqual(fixed.tl.map(s => s.id).sort(), ['cafe', 'museum'], 'fixed list kept after a swap/skip');
assert.equal(dwell({ kind: 'Museum' }), 75);

// links round-trip, including non-ASCII names
const enc = encodePlan({ place: { name: 'Café Ōtautahi', lat: 1, lon: 2 }, spots: tl });
const dec = decodePlan(enc);
assert.equal(dec.place.name, 'Café Ōtautahi'); assert.equal(dec.spots.length, tl.length); assert.ok(!/[+/=]/.test(enc), 'URL-safe');
console.log('plan ok:', tl.map(s => `${s.name}@${new Date(s.arrive).toISOString().slice(11, 16)}Z`).join(' → '));
