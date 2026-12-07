import assert from 'node:assert/strict';
import { overpassQuery, candidates, pick, route, blurb } from '../site/spots.js';
const c = { lat: -34.9285, lon: 138.6007 };
const q = overpassQuery(c.lat, c.lon, 10, ['scenic']);
assert.ok(q.includes('tourism"="viewpoint') && q.includes('[bbox:') && !q.includes('nwr'));
const els = [
  { type: 'node', id: 1, lat: -34.99, lon: 138.64, tags: { tourism: 'viewpoint', name: 'Windy Point', wikidata: 'Q1', wikipedia: 'en:x' } },
  { type: 'node', id: 2, lat: -34.962, lon: 138.656, tags: { tourism: 'viewpoint', name: 'Quiet Lookout' } },
  { type: 'way', id: 3, center: { lat: -34.95, lon: 138.60 }, tags: { natural: 'beach', name: 'Private Beach', access: 'private' } },
  { type: 'node', id: 4, lat: -34.9621, lon: 138.6561, tags: { tourism: 'viewpoint', name: 'Quiet lookout' } },
  { type: 'node', id: 5, lat: -36.5, lon: 138.6, tags: { tourism: 'viewpoint', name: 'Too far' } },
  { type: 'node', id: 6, lat: -34.97, lon: 138.676, tags: { waterway: 'waterfall' } },
];
const cs = candidates(els, c, 12);
assert.equal(cs.length, 3, 'private, duplicate and out-of-range removed');
assert.ok(cs.find(x => x.name === 'Quiet Lookout').hidden);
assert.ok(!cs.find(x => x.name === 'Windy Point').hidden);
const r = route(c, pick(cs, 10).map(x => ({ ...x, why: blurb(x) })), 'drive');
assert.equal(r.length, 3); assert.ok(r.every(s => s.legMin > 0 && s.why));
console.log('ok', r.map(s => `${s.name} ${s.legKm}km ${s.legMin}min`).join(' | '));
import { fromGeoapify, geoapifyCategories } from '../site/spots.js';
const feats = [
  { properties: { name: 'Ridge Lookout', lat: -33.77, lon: 150.88, categories: ['tourism', 'tourism.attraction', 'tourism.attraction.viewpoint'], datasource: { raw: { osm_id: 11, osm_type: 'n', tourism: 'viewpoint', name: 'Ridge Lookout' } } } },
  { properties: { name: 'Bay Beach', lat: -33.78, lon: 150.90, categories: ['beach'], place_id: 'abc' } },
];
const g = candidates(fromGeoapify(feats), { lat: -33.7667, lon: 150.8833 }, 20);
assert.equal(g.length, 2); assert.equal(g.find(x=>x.name==="Bay Beach").kind, "Beach"); assert.ok(g[0].osm.includes("openstreetmap"));
assert.ok(geoapifyCategories(["scenic"]).length === 2);
console.log("geoapify ok", g.map(x=>x.name+":"+x.kind).join(", "));
