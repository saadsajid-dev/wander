import assert from 'node:assert/strict';
import { candidates, pick, fromGeoapify, facts, cover, blurb } from '../site/spots.js';
const c = { lat: -33.8688, lon: 151.2093 };
const f = (name, lat, lon, cats, raw = {}, extra = {}) => ({ properties: { name, lat, lon, categories: cats, suburb: 'Surry Hills', datasource: { raw: { osm_id: Math.floor(Math.random() * 1e9), osm_type: 'n', name, ...raw } }, ...extra } });
const feats = [];
for (let i = 0; i < 8; i++) feats.push(f('Cafe ' + i, c.lat + i * .004, c.lon, ['catering', 'catering.cafe'], { amenity: 'cafe' }));
for (let i = 0; i < 6; i++) feats.push(f('Trattoria ' + i, c.lat - i * .004, c.lon + .01, ['catering.restaurant'], { amenity: 'restaurant', cuisine: 'italian;pizza' }));
feats.push(f('Chain Burger', c.lat + .02, c.lon + .02, ['catering.restaurant'], { amenity: 'restaurant', brand: 'X' }));
feats.push(f('Harbour Lookout', c.lat + .01, c.lon - .01, ['tourism.attraction.viewpoint'], { tourism: 'viewpoint' }));
feats.push(f('Ettamogah Pub', c.lat + .015, c.lon - .015, ['catering.pub'], { amenity: 'pub', tourism: 'viewpoint' }));
feats.push(f('Tower Eye', c.lat + .002, c.lon + .002, ['tourism.attraction.viewpoint'], { tourism: 'viewpoint' }, { wiki_and_media: { wikidata: 'Q1' } }));
feats.push(f('Mural Lane', c.lat - .01, c.lon - .01, ['tourism.attraction.artwork'], { tourism: 'artwork', artwork_type: 'mural', artist_name: 'Jo' }));
const els = fromGeoapify(feats);

const food = candidates(els, c, 10, { vibes: ['food'] });
assert.ok(food.length && food.every(x => x.cat === 'food'), 'food only');
assert.ok(food.find(x => x.name === 'Ettamogah Pub').kind === 'Pub', 'pub is food, not a lookout');
const fp = pick(food, 10);
assert.equal(fp.length, 10, 'fills 10 even when only cafes/restaurants exist');
assert.ok(!fp.some(x => x.hidden), 'food is never a hidden gem');
assert.ok(fp.findIndex(x => x.name === 'Chain Burger') === -1 || fp.indexOf(fp.find(x => x.name === 'Chain Burger')) > 7, 'chains rank last');
assert.equal(facts(food.find(x => x.name === 'Trattoria 0')), 'Italian & pizza restaurant in Surry Hills');

const scenic = candidates(els, c, 10, { vibes: ['scenic'] });
assert.ok(scenic.every(x => x.cat === 'scenic'));
assert.ok(!scenic.find(x => x.name === 'Tower Eye').hidden, 'wiki-linked place is not hidden');
assert.ok(scenic.find(x => x.name === 'Harbour Lookout').hidden);

const mix = candidates(els, c, 10, { vibes: ['food', 'culture'] });
const mp = pick(mix, 6);
assert.ok(mp.some(x => x.cat === 'culture') && mp.some(x => x.cat === 'food'), 'both interests represented');
const cv = cover(mix.filter(x => x.cat === 'food').slice(0, 10).map(x => ({ ...x, why: blurb(x) })), mix);
assert.ok(cv.some(x => x.cat === 'culture') && cv.length === 10, 'cover adds a missing interest');
assert.equal(facts(mix.find(x => x.name === 'Mural Lane')), 'Street art by Jo in Surry Hills');
console.log('filters ok:', fp.map(x => x.name).join(', '));
import { goodWhy } from '../site/spots.js';
const tr = { name: 'Kazan Dining', kind: 'Restaurant', suburb: 'Sydney', cuisine: 'japanese', hidden: false };
tr.facts = facts(tr);
assert.equal(goodWhy('Japanese restaurant in Sydney', tr), false, 'copy of facts rejected');
assert.equal(goodWhy('Hidden gem restaurant for dinner tonight in town', tr), false, 'false hidden claim rejected');
assert.equal(goodWhy('Book dinner here to finish the day with Japanese food near the harbour.', tr), true);
assert.equal(facts({ name: 'Bondi Beach', kind: 'Beach', suburb: 'Bondi Beach' }), 'Beach', 'no "Beach in Bondi Beach"');
console.log('why checks ok');
import { geoapifyRequests, dietLabels, overpassQuery } from '../site/spots.js';
const dfe = [
  f('Kebab House', c.lat + .003, c.lon, ['catering.fast_food'], { amenity: 'fast_food', 'diet:halal': 'yes' }),
  f('Green Leaf', c.lat - .003, c.lon, ['catering.restaurant'], { amenity: 'restaurant', 'diet:vegan': 'only' }),
  f('Halal Bros Grill', c.lat + .006, c.lon + .004, ['catering.restaurant'], { amenity: 'restaurant', 'diet:vegetarian': 'yes' }),
  f('Steak Barn', c.lat - .006, c.lon - .004, ['catering.restaurant'], { amenity: 'restaurant' }),
  f('Harbour Lookout 2', c.lat + .01, c.lon + .01, ['tourism.attraction.viewpoint'], { tourism: 'viewpoint' }),
];
const dels = fromGeoapify(dfe);
const hal = candidates(dels, c, 10, { vibes: ['food'], diets: ['halal'] });
assert.deepEqual(hal.map(x => x.name).sort(), ['Halal Bros Grill', 'Kebab House'], 'halal only (tag or name)');
assert.ok(hal.find(x => x.name === 'Kebab House').diets.includes('Halal'));
const veg = candidates(dels, c, 10, { vibes: ['food'], diets: ['vegetarian'] });
assert.deepEqual(veg.map(x => x.name).sort(), ['Green Leaf', 'Halal Bros Grill'], 'vegan counts as vegetarian');
assert.deepEqual(veg.find(x => x.name === 'Green Leaf').diets, ['Vegan'], 'no duplicate vegetarian label');
const both = candidates(dels, c, 10, { vibes: ['food'], diets: ['halal', 'vegetarian'] });
assert.deepEqual(both.map(x => x.name), ['Halal Bros Grill'], 'all selected diets must match');
const mixd = candidates(dels, c, 10, { vibes: ['food', 'scenic'], diets: ['halal'] });
assert.ok(mixd.some(x => x.name === 'Harbour Lookout 2'), 'diet filter leaves non-food alone');
assert.deepEqual(geoapifyRequests(['food'], ['halal', 'vegan']).slice(0, 2), [{ cats: 'catering', cond: 'halal' }, { cats: 'catering', cond: 'vegan' }]);
assert.equal(geoapifyRequests(['food'], ['vegan']).length, 1, 'extra eatery requests only for halal');
assert.ok(overpassQuery(c.lat, c.lon, 5, ['food'], ['halal']).includes('diet:halal'));
console.log('diet filters ok');
import { dietInfo } from '../site/spots.js';
assert.equal(dietInfo({ name: 'Cedars', cuisine: 'lebanese' }).halal, 'likely');
assert.equal(dietInfo({ name: 'Auburn Charcoal Chicken' }).halal, 'likely');
assert.equal(dietInfo({ name: 'Cedars', cuisine: 'lebanese', 'diet:halal': 'no' }).halal, undefined, 'explicit no wins');
assert.equal(dietInfo({ name: 'Kebab Hut', 'diet:halal': 'yes' }).halal, 'yes');
const lk = fromGeoapify([
  f('Cedars', c.lat + .002, c.lon, ['catering.restaurant'], { amenity: 'restaurant', cuisine: 'lebanese' }),
  f('Certified Grill', c.lat - .004, c.lon, ['catering.restaurant'], { amenity: 'restaurant', 'diet:halal': 'only' }),
  f('Pasta Place', c.lat + .005, c.lon, ['catering.restaurant'], { amenity: 'restaurant', cuisine: 'italian' }),
]);
const lh = candidates(lk, c, 10, { vibes: ['food'], diets: ['halal'] });
assert.deepEqual(lh.map(x => x.name), ['Certified Grill', 'Cedars'], 'confirmed first, likely next, others excluded');
assert.deepEqual(lh[1].diets, ['Likely halal']);
const cl = { ...lh[1], facts: 'Lebanese restaurant' };
assert.equal(goodWhy('Enjoy a halal Lebanese dinner after the walk by the river.', cl), false, 'AI may not upgrade likely to halal');
assert.equal(goodWhy('Lebanese dinner that may be halal, so check with staff first.', cl), true);
console.log('likely halal ok');
const plain = candidates(lk, c, 10, { vibes: ['food'] });
assert.deepEqual(plain.find(x => x.name === 'Cedars').diets, [], 'no "likely halal" label unless Halal is selected');
console.log('likely label scope ok');
// a pool for swapping can grow past the 10 spread-out picks
const many = []; for (let i = 0; i < 60; i++) many.push({ id: 'p' + i, name: 'P' + i, kind: i % 2 ? 'Café' : 'Lookout', cat: i % 2 ? 'food' : 'scenic', lat: c.lat + (i % 8) * .002, lon: c.lon + Math.floor(i / 8) * .002, dist: 1, score: 60 - i });
const pool40 = pick(many, 40);
assert.ok(pool40.length >= 30, 'pool fills up: ' + pool40.length);
assert.equal(pick(many, 10).length, 10);
console.log('pool ok', pool40.length);
