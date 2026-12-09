import assert from 'node:assert/strict';
import { openAt, openFor } from '../site/hours.js';
import { buildDay } from '../site/plan.js';
// Wed 9 Dec 2026, Sydney time (run with TZ=Australia/Sydney)
const L = (d, hm) => Date.parse(`2026-12-${d}T${hm}:00+11:00`);
assert.equal(openAt('Mo-Fr 09:00-17:00', L('09', '10:00')), true);
assert.equal(openAt('Mo-Fr 09:00-17:00', L('09', '18:00')), false);
assert.equal(openAt('Mo-Fr 09:00-17:00', L('12', '10:00')), false, 'Saturday not listed → closed');
assert.equal(openAt('Mo-Fr 09:00-17:00; Sa 10:00-14:00; Su off', L('12', '11:00')), true);
assert.equal(openAt('Tu-Su 11:30-14:30,17:30-22:00; Mo off', L('09', '15:30')), false, 'between lunch and dinner');
assert.equal(openAt('Tu-Su 11:30-14:30,17:30-22:00; Mo off', L('09', '19:00')), true);
assert.equal(openAt('Tu-Su 11:30-14:30,17:30-22:00; Mo off', L('14', '19:00')), false, 'Monday off');
assert.equal(openAt('Fr-Sa 18:00-02:00', L('12', '01:00')), true, 'Friday night past midnight');
assert.equal(openAt('24/7', L('09', '03:00')), true);
assert.equal(openAt('10:00-22:00', L('09', '21:00')), true, 'no days = every day');
assert.equal(openAt('Dec 25 off; Mo-Su 08:00-20:00', L('09', '10:00')), null, 'date rules: unknown, not a guess');
assert.equal(openAt('sunrise-sunset', L('09', '10:00')), null);
assert.equal(openAt('', L('09', '10:00')), null);
assert.equal(openFor('Mo-Su 11:00-21:00', L('09', '20:45'), 30), false, 'closes 15 min after you arrive');

// the planner never sends you to a closed place: 2 h from 7:30 pm, the best-scored restaurant shuts at 8
const start = { lat: -33.766, lon: 150.869 };
const mk = (id, kind, dlat, dlon, cat, score, oh = '') => ({ id, name: id, kind, cat, score, oh, lat: start.lat + dlat, lon: start.lon + dlon });
const pool = [mk('shut', 'Restaurant', .004, .004, 'food', 15, 'Mo-Su 11:00-20:00'), mk('open', 'Restaurant', .006, -.004, 'food', 8, 'Mo-Su 11:00-23:00'), mk('look', 'Lookout', .02, .01, 'scenic', 9)];
const day = buildDay({ start, pool, t0: L('09', '19:30'), budget: 120, sunset: L('09', '19:58') });
assert.ok(!day.tl.some(s => s.id === 'shut'), 'closed restaurant skipped: ' + day.tl.map(s => s.id));
assert.ok(day.tl.some(s => s.id === 'open'), 'the open one is used instead');
// a quick one-spot trip skips a closed place too
const quick = buildDay({ start, pool: pool.filter(c => c.cat === 'food'), t0: L('09', '20:30'), budget: 30, sunset: L('09', '19:58') });
assert.equal(quick.tl[0].id, 'open');
// if you drag a stop to a time it's closed, it's flagged
const fixed = buildDay({ start, pool, t0: L('09', '19:30'), budget: 120, sunset: L('09', '19:58'), fixed: [pool[2], pool[0]] });
assert.ok(fixed.tl.find(s => s.id === 'shut').closed, 'flagged as maybe closed');
// no listed hours: assume the usual hours for the kind — nothing at 3:45 am
const night = [mk('karachi', 'Restaurant', .004, .004, 'food', 12), mk('oscars', 'Takeaway', .002, .001, 'food', 10), mk('cafe', 'Café', .003, -.002, 'food', 9), mk('look', 'Lookout', .02, .01, 'scenic', 9)];
const early = buildDay({ start, pool: night, t0: L('10', '03:45'), budget: 240, sunset: L('10', '19:59') });
assert.equal(early.tl.length, 0, 'nothing open or light at 3:45 am: ' + early.tl.map(s => s.id + '@' + new Date(s.arrive).toTimeString().slice(0, 5)));
assert.ok(early.nothingOpen);
// 8:30 pm: the café is shut, the lookout is dark, the restaurant and takeaway are fine
const eve = buildDay({ start, pool: night, t0: L('09', '20:30'), budget: 120, sunset: L('09', '19:58') });
assert.ok(eve.tl.length >= 1 && eve.tl.every(s => ['karachi', 'oscars'].includes(s.id)), 'evening picks: ' + eve.tl.map(s => s.id));
// listed hours win over the usual ones (a late-night café)
const late = buildDay({ start, pool: [mk('latecafe', 'Café', .003, .002, 'food', 9, 'Mo-Su 18:00-02:00')], t0: L('09', '23:00'), budget: 30, sunset: L('09', '19:58') });
assert.equal(late.tl[0]?.id, 'latecafe');
// people who went said it was closed at that time: skip it, even if the usual hours say open
const reportedShut = mk('karachi', 'Restaurant', .004, .004, 'food', 15); reportedShut.rep = [[3, 1200, 0], [3, 1230, 0]];
const r1 = buildDay({ start, pool: [reportedShut, mk('oscars', 'Takeaway', .002, .001, 'food', 8)], t0: L('09', '20:00'), budget: 30, sunset: L('09', '19:58') });
assert.equal(r1.tl[0].id, 'oscars', 'reported closed on Wednesdays ~8 pm: skipped');
// taste: lookouts loved, so a lookout beats an equal park
const tp = buildDay({ start, pool: [mk('park', 'Park', .01, .01, 'nature', 9), mk('look', 'Lookout', .01, -.01, 'scenic', 9)], t0: L('09', '15:00'), budget: 30, sunset: L('09', '19:58'), prefs: { kind: { Lookout: 2 }, cat: {} } });
assert.equal(tp.tl[0].id, 'look', 'learned taste wins a tie');
console.log('hours ok');
