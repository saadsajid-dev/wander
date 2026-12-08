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
