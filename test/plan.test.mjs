import assert from 'node:assert/strict';
import { sunAzimuth, parseDirection, angleDiff, parseWeather, weatherFor, buildDay, encodePlan, decodePlan, dwell, placeKey } from '../site/plan.js';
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

// day planning (clock times are Sydney local; run with TZ=Australia/Sydney)
const L = hm => Date.parse(`${base}T${hm}:00+11:00`);
const start = { lat: -33.87, lon: 151.21 };
const mk = (id, kind, dlat, dlon, cat = 'scenic', score = 8) => ({ id, name: id, kind, cat, score, lat: start.lat + dlat, lon: start.lon + dlon });
const pool = [
  mk('look', 'Lookout', .03, .02, 'scenic', 12), mk('look2', 'Lookout', -.02, .02, 'scenic', 11.5), mk('summit', 'Summit', .025, -.02, 'scenic', 11), mk('look3', 'Lookout', .01, .03, 'scenic', 11),
  mk('park', 'Park', .02, -.01, 'nature', 9), mk('falls', 'Waterfall', -.015, -.02, 'nature', 10), mk('beach', 'Beach', -.03, .03, 'beaches', 9),
  mk('rest', 'Restaurant', .012, .005, 'food', 9), mk('rest2', 'Restaurant', -.01, .01, 'food', 8.5), mk('cafe', 'Café', .005, -.005, 'food', 8), mk('take', 'Takeaway', 0, .012, 'food', 7),
  mk('museum', 'Museum', -.01, .01, 'culture', 7), mk('mural', 'Street art', 0, .015, 'culture', 6),
];
const sunset = L('19:58');
const groupOf = s => s.cat === 'food' ? 'food' : ['Lookout', 'Summit', 'Cliffs', 'Lighthouse'].includes(s.kind) ? 'view' : s.kind;

// 15 min: one place, within reach
const quick = buildDay({ start, pool, t0: L('16:00'), budget: 15, sunset });
assert.equal(quick.tl.length, 1, '15 min gives one spot');
assert.ok(quick.tl[0].stay <= 15, 'stay fits the time');
// 15 min, end at sunset: one sunset spot, timed for the light
const quickSun = buildDay({ start, pool, t0: L('16:00'), budget: 15, sunset, endAtSunset: true });
assert.ok(quickSun.tl[0].sunsetStop && quickSun.tl[0].arrive >= sunset - 30 * 60000 && quickSun.tl[0].arrive <= sunset - 20 * 60000, 'quick sunset spot timed ~25 min before');
assert.ok(quickSun.t0 > L('19:00'), 'starts later so you arrive for sunset');

// a full mixed day: food at meal times, never back to back, no two lookouts in a row
const full = buildDay({ start, pool, t0: L('10:00'), budget: 480, sunset });
const tl = full.tl;
assert.ok(tl.length >= 4 && tl.length <= 8, 'a full day has several stops, not everything: ' + tl.length);
assert.ok(tl.every((s, i) => !i || groupOf(s) !== groupOf(tl[i - 1])), 'no two of a kind in a row: ' + tl.map(s => s.id));
const eats = tl.filter(s => s.cat === 'food' && s.kind !== 'Café');
assert.ok(eats.length >= 1 && eats.every(s => { const m = new Date(s.arrive).getHours() * 60 + new Date(s.arrive).getMinutes(); return (m >= 690 && m < 870) || (m >= 1050 && m < 1260); }), 'meals at meal times');
assert.notEqual(tl[0].cat, 'food', 'a long day does not open with food at 10 am');
assert.ok(tl.every((s, i) => !i || s.arrive >= tl[i - 1].leave), 'times increase');

// 2 h with end at sunset: sunset spot last, the rest fits before it
const gold = buildDay({ start, pool: pool.filter(c => ['scenic', 'food'].includes(c.cat)), t0: L('15:00'), budget: 120, sunset, endAtSunset: true });
assert.ok(gold.tl.some(s => s.cat === 'food'), 'food covered before the sunset spot');
const last = gold.tl[gold.tl.length - 1];
assert.ok(last.sunsetStop && last.arrive >= sunset - 30 * 60000 && last.arrive <= sunset - 20 * 60000, 'ends at a sunset spot ~25 min before');
assert.ok(gold.tl.length <= 3 && gold.t0 >= L('17:50'), 'a 2 h outing that ends at sunset starts about 2 h before it');
// without end-at-sunset, no outdoor stops after dark
const late = buildDay({ start, pool, t0: L('19:30'), budget: 240, sunset });
assert.ok(late.tl.every(s => !['scenic', 'nature', 'beaches'].includes(s.cat) || s.arrive <= sunset + 20 * 60000), 'nothing outdoors after dark');
// places you've been are still suggested, just ranked lower
const done = new Set([placeKey(pool[0])]);
const again = buildDay({ start, pool: [pool[0]], t0: L('10:00'), budget: 30, sunset, done });
assert.equal(again.tl[0].id, 'look', 'a done place can still be suggested');
// fixed order (after a drag) is kept exactly
const fixed = buildDay({ start, pool, t0: L('10:00'), budget: 240, sunset, fixed: [pool[11], pool[7], pool[4]] });
assert.deepEqual(fixed.tl.map(s => s.id), ['museum', 'rest', 'park'], 'fixed order kept');
assert.equal(dwell({ kind: 'Museum' }), 75);
// every chosen interest gets a stop: food + culture, 2 h from 5:30 pm, museums score higher than food
const fc = [mk('museum', 'Museum', -.01, .01, 'culture', 12), mk('hist', 'Historic site', -.012, .005, 'culture', 11), mk('sculp', 'Sculpture', -.005, -.01, 'culture', 10), mk('gal', 'Gallery', .004, .01, 'culture', 9.5), mk('rest', 'Restaurant', .006, .004, 'food', 6), mk('take', 'Takeaway', -.004, .006, 'food', 5)];
const fcDay = buildDay({ start, pool: fc, t0: L('17:30'), budget: 120, sunset });
assert.ok(fcDay.tl.some(s => s.cat === 'food') && fcDay.tl.some(s => s.cat === 'culture'), 'food and culture both covered: ' + fcDay.tl.map(s => s.id));
assert.ok(fcDay.tl[fcDay.tl.length - 1].leave <= L('19:30') + 20 * 60000, 'and it still fits in about 2 h');
// scenery + food, a couple of hours from 7:30 pm (sunset 7:58): lookout before dark, then dinner — not just dinner
const eve = [mk('karachi', 'Restaurant', .01, -.03, 'food', 12), mk('grill', 'Restaurant', .005, .01, 'food', 9), mk('look', 'Lookout', .03, .02, 'scenic', 9), mk('summit', 'Summit', .025, -.02, 'scenic', 8.5)];
const eveDay = buildDay({ start, pool: eve, t0: L('19:30'), budget: 120, sunset });
assert.ok(eveDay.tl.length >= 2 && eveDay.tl.some(s => s.cat === 'scenic') && eveDay.tl.some(s => s.cat === 'food'), 'both interests in the evening: ' + eveDay.tl.map(s => s.id));
assert.equal(eveDay.tl[0].cat, 'scenic', 'the outdoor stop comes first, before dark');
assert.ok(eveDay.tl[0].arrive <= sunset + 20 * 60000, 'and arrives before dark');
// three interests in 1 h: one stop each
const three = buildDay({ start, pool, t0: L('12:00'), budget: 60, sunset });
assert.equal(new Set(three.tl.map(s => s.cat)).size >= 4, true, 'each interest covered in a short trip: ' + three.tl.map(s => s.cat));

// links round-trip, including non-ASCII names
const enc = encodePlan({ place: { name: 'Café Ōtautahi', lat: 1, lon: 2 }, spots: tl });
const dec = decodePlan(enc);
assert.equal(dec.place.name, 'Café Ōtautahi'); assert.equal(dec.spots.length, tl.length); assert.ok(!/[+/=]/.test(enc), 'URL-safe');
console.log('plan ok:', tl.map(s => `${s.name}@${new Date(s.arrive).toISOString().slice(11, 16)}Z`).join(' → '));
