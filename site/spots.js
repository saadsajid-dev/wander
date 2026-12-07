// Shared by the browser and the Worker: build the OpenStreetMap query, turn raw results into
// ranked spots, and order them into a route. Every spot comes from real map data, so its
// coordinates are exact; nothing here is invented.

export const VIBES = {
  scenic:  ['nwr["tourism"="viewpoint"]', 'nwr["natural"="peak"]["name"]', 'nwr["man_made"="lighthouse"]', 'nwr["natural"="cliff"]["name"]'],
  nature:  ['nwr["waterway"="waterfall"]', 'nwr["leisure"="nature_reserve"]["name"]', 'nwr["leisure"="garden"]["name"]', 'nwr["tourism"="picnic_site"]["name"]', 'nwr["leisure"="park"]["name"]["wikidata"]', 'nwr["natural"="cave_entrance"]["name"]'],
  beaches: ['nwr["natural"="beach"]["name"]', 'nwr["man_made"="pier"]["name"]', 'nwr["leisure"="marina"]["name"]', 'nwr["natural"="bay"]["name"]["wikidata"]'],
  food:    ['nwr["amenity"="marketplace"]["name"]', 'nwr["amenity"="food_court"]["name"]', 'nwr["amenity"~"^(cafe|restaurant|ice_cream)$"]["wikidata"]'],
  culture: ['nwr["tourism"~"^(museum|gallery)$"]["name"]', 'nwr["tourism"="artwork"]["artwork_type"~"mural|graffiti|sculpture|installation"]', 'nwr["historic"~"^(castle|ruins|monument|fort|ship|archaeological_site)$"]["name"]', 'nwr["amenity"="theatre"]["wikidata"]'],
};
const ALWAYS = ['nwr["tourism"="attraction"]["name"]', 'nwr["tourism"="viewpoint"]'];

// A bounding box is far cheaper for Overpass than "around", and nodes/ways avoid loading huge
// relation geometries (national parks etc.). Exact distance is checked afterwards in candidates().
export function overpassQuery(lat, lon, radiusKm, vibes) {
  const r = Math.min(radiusKm, 40), dLat = r / 110.57, dLon = r / (111.32 * Math.cos(lat * Math.PI / 180));
  const bbox = [lat - dLat, lon - dLon, lat + dLat, lon + dLon].map(v => v.toFixed(5)).join(',');
  const parts = new Set(ALWAYS);
  for (const v of vibes.length ? vibes : Object.keys(VIBES)) for (const q of VIBES[v] || []) parts.add(q);
  const body = [...parts].map(q => q.replace(/^nwr/, 'nw') + ';').join('');
  return `[out:json][timeout:20][maxsize:67108864][bbox:${bbox}];(${body});out center tags 600;`;
}

// Geoapify Places (OpenStreetMap data, reliable hosted API). One request per group so
// cafés can't crowd out lookouts in the 200-result limit.
export const GEO_GROUPS = {
  base: 'tourism,heritage', scenic: 'natural', nature: 'leisure.park,leisure.picnic,natural', beaches: 'beach,natural',
  food: 'catering.cafe,catering.food_court,catering.ice_cream', culture: 'entertainment.museum,entertainment.culture,tourism,heritage',
};
export function geoapifyCategories(vibes) {
  const set = new Set([GEO_GROUPS.base]);
  for (const v of vibes.length ? vibes : Object.keys(VIBES)) if (GEO_GROUPS[v]) set.add(GEO_GROUPS[v]);
  return [...set];
}
const CAT_TAGS = [
  ['tourism.attraction.viewpoint', { tourism: 'viewpoint' }], ['tourism.attraction.artwork', { tourism: 'artwork', artwork_type: 'sculpture' }],
  ['tourism.sights.lighthouse', { man_made: 'lighthouse' }], ['tourism.sights.castle', { historic: 'castle' }], ['tourism.sights.ruines', { historic: 'ruins' }],
  ['tourism.sights.fort', { historic: 'fort' }], ['tourism.sights.memorial.monument', { historic: 'monument' }], ['tourism.sights', { tourism: 'attraction' }],
  ['tourism.attraction', { tourism: 'attraction' }], ['natural.mountain.peak', { natural: 'peak' }], ['natural.mountain.cliff', { natural: 'cliff' }],
  ['natural.mountain.cave_entrance', { natural: 'cave_entrance' }], ['natural.water.bay', { natural: 'bay' }], ['beach', { natural: 'beach' }],
  ['leisure.park.garden', { leisure: 'garden' }], ['leisure.park.nature_reserve', { leisure: 'nature_reserve' }], ['natural.protected_area', { leisure: 'nature_reserve' }],
  ['leisure.park', { leisure: 'park' }], ['leisure.picnic.picnic_site', { tourism: 'picnic_site' }], ['catering.food_court', { amenity: 'food_court' }],
  ['catering.ice_cream', { amenity: 'ice_cream' }], ['catering.cafe', { amenity: 'cafe' }], ['commercial.marketplace', { amenity: 'marketplace' }],
  ['entertainment.museum', { tourism: 'museum' }], ['entertainment.culture.gallery', { tourism: 'gallery' }], ['entertainment.culture.theatre', { amenity: 'theatre' }],
  ['heritage', { historic: 'monument' }],
];
// Geoapify features -> the same element shape Overpass returns, so candidates() handles both
export function fromGeoapify(features) {
  return (features || []).map(f => {
    const p = f.properties || {}, raw = p.datasource?.raw || {}, cats = p.categories || [];
    const derived = {}; for (const [c, t] of CAT_TAGS) if (cats.includes(c)) { Object.assign(derived, t); break; }
    const tags = { ...derived, ...raw }; if (p.name && !tags.name) tags.name = p.name;
    const type = { n: 'node', w: 'way', r: 'relation' }[raw.osm_type] || 'node';
    return { type, id: raw.osm_id || p.place_id, lat: p.lat, lon: p.lon, tags };
  }).filter(e => e.lat != null && e.lon != null);
}

// What a place is, from its tags: [label, category, base score, best time]
function kind(t) {
  if (t.waterway === 'waterfall') return ['Waterfall', 'nature', 7, 'After rain'];
  if (t.tourism === 'viewpoint') return ['Lookout', 'scenic', 6, 'Sunset'];
  if (t.man_made === 'lighthouse') return ['Lighthouse', 'scenic', 5, 'Golden hour'];
  if (t.man_made === 'pier') return ['Jetty', 'beaches', 5, 'Sunset'];
  if (t.natural === 'beach') return ['Beach', 'beaches', 5, 'Late afternoon'];
  if (t.natural === 'peak') return ['Summit', 'scenic', 4, 'Clear morning'];
  if (t.natural === 'cliff') return ['Cliffs', 'scenic', 4, 'Golden hour'];
  if (t.natural === 'cave_entrance') return ['Cave', 'nature', 4, 'Daytime'];
  if (t.natural === 'bay') return ['Bay', 'beaches', 4, 'Sunset'];
  if (t.leisure === 'garden') return ['Garden', 'nature', 4, 'Morning'];
  if (t.leisure === 'nature_reserve') return ['Reserve', 'nature', 3, 'Morning'];
  if (t.leisure === 'park') return ['Park', 'nature', 3, 'Afternoon'];
  if (t.leisure === 'marina') return ['Marina', 'beaches', 3, 'Evening'];
  if (t.tourism === 'picnic_site') return ['Picnic spot', 'nature', 3, 'Lunchtime'];
  if (t.amenity === 'marketplace') return ['Market', 'food', 5, 'Morning'];
  if (t.amenity === 'food_court') return ['Food court', 'food', 3, 'Evening'];
  if (t.amenity === 'cafe' || t.amenity === 'ice_cream') return ['Café', 'food', 4, 'Morning'];
  if (t.amenity === 'restaurant') return ['Restaurant', 'food', 4, 'Dinner'];
  if (t.tourism === 'museum') return ['Museum', 'culture', 4, 'Afternoon'];
  if (t.tourism === 'gallery') return ['Gallery', 'culture', 3, 'Afternoon'];
  if (t.tourism === 'artwork') return [/mural|graffiti/.test(t.artwork_type || '') ? 'Street art' : 'Sculpture', 'culture', 3, 'Daytime'];
  if (t.historic) return ['Historic site', 'culture', 4, 'Daytime'];
  if (t.amenity === 'theatre') return ['Theatre', 'culture', 3, 'Evening'];
  if (t.tourism === 'attraction') return ['Attraction', 'scenic', 5, 'Daytime'];
  return null;
}

const CAUTION = {
  Cliffs: 'Unfenced edges are common. Keep well back.',
  Summit: 'Tracks can be steep. Bring water and proper shoes.',
  Waterfall: 'Rocks are slippery. Don’t climb on the falls.',
  Cave: 'Check access and conditions before going in.',
};

export const toRad = d => d * Math.PI / 180;
export function km(a, b) {
  const dl = toRad(b.lat - a.lat), dn = toRad(b.lon - a.lon);
  const h = Math.sin(dl / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dn / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

// Raw Overpass elements -> deduplicated, scored candidates
export function candidates(elements, centre, radiusKm, { gems = true } = {}) {
  const out = [];
  for (const e of elements || []) {
    const t = e.tags || {};
    const lat = e.lat ?? e.center?.lat, lon = e.lon ?? e.center?.lon;
    if (lat == null || lon == null) continue;
    if (/^(private|no)$/.test(t.access || '') || t.disused || t.abandoned) continue;
    const k = kind(t); if (!k) continue;
    const name = t['name:en'] || t.name;
    if (!name && k[0] !== 'Lookout' && k[0] !== 'Waterfall') continue;
    const d = km(centre, { lat, lon }); if (d > radiusKm) continue;
    const fame = (t.wikipedia ? 3 : 0) + (t.wikidata ? 2 : 0) + (t.tourism === 'attraction' ? 1 : 0) + (t.image || t.wikimedia_commons ? 1 : 0) + (t.website ? 1 : 0) + (t.heritage ? 1 : 0);
    const hidden = fame <= 1 && k[2] >= 4;
    let score = k[2] + fame * 1.1 + (name ? 1 : -1) + (gems && hidden ? 2.5 : 0) - d / Math.max(radiusKm, 1);
    const label = name || `Unnamed ${k[0].toLowerCase()}`;
    out.push({
      id: `${e.type[0]}${e.id}`, name: label.slice(0, 70), named: !!name, lat: +lat.toFixed(6), lon: +lon.toFixed(6), kind: k[0], cat: k[1],
      best: k[3], hidden, fame, score: +score.toFixed(2), dist: +d.toFixed(2),
      ele: t.ele ? Math.round(+t.ele) || null : null,
      note: (t['description:en'] || t.description || '').slice(0, 160), caution: CAUTION[k[0]] || '',
      wiki: t.wikipedia || '', osm: `https://www.openstreetmap.org/${e.type}/${e.id}`,
    });
  }
  out.sort((a, b) => b.score - a.score);
  const kept = [];
  for (const c of out) {
    const same = kept.find(k => (c.named && k.name.toLowerCase() === c.name.toLowerCase()) || km(k, c) < 0.25);
    if (!same) kept.push(c);
  }
  return kept;
}

// Pick a varied set: no more than `perKind` of one kind, nothing crowded on top of another stop
export function pick(cands, n = 10, perKind = 3) {
  const res = [], per = {};
  const gap = Math.max(0.4, Math.min(2, (cands[0]?.dist || 5) / 8));
  for (const c of cands) {
    if (res.length >= n) break;
    if ((per[c.kind] || 0) >= perKind) continue;
    if (res.some(r => km(r, c) < gap)) continue;
    res.push(c); per[c.kind] = (per[c.kind] || 0) + 1;
  }
  return res;
}

// A plain one-line description from the map data, used when the AI is off or unavailable
export function blurb(c) {
  if (c.note) return c.note;
  const e = c.ele ? ` at ${c.ele} m` : '';
  const T = {
    Lookout: `Lookout${e} with open views. ${c.hidden ? 'Locals know it; few visitors do.' : 'A favourite for photos.'}`,
    Waterfall: `Waterfall${e}. Best after a few days of rain.`, Summit: `Summit${e}. Worth the climb for the view.`,
    Lighthouse: 'Lighthouse with coastal views.', Jetty: 'Walk out over the water. Great at sunset.',
    Beach: c.hidden ? 'Quieter stretch of sand, away from the crowds.' : 'Popular beach for a swim and a stroll.',
    Cliffs: 'Dramatic cliffs and coastline.', Bay: 'Sheltered bay with calm water.', Garden: 'Gardens to wander through.',
    Reserve: 'Nature reserve with walking trails.', Park: 'Well-known park to relax in.', Marina: 'Boats, water views and a walk.',
    'Picnic spot': 'Picnic spot with tables and shade.', Market: 'Local market with food and stalls.', 'Food court': 'Lots of cheap eats in one place.',
    Café: 'Well-known café.', Restaurant: 'Well-known place to eat.', Museum: 'Museum worth an hour or two.', Gallery: 'Art gallery.',
    'Street art': 'Street art. A colourful photo stop.', Sculpture: 'Public sculpture.', 'Historic site': 'Historic site with a story to it.',
    Theatre: 'Landmark theatre.', Cave: 'Cave entrance to explore.', Attraction: 'Local attraction.',
  };
  return T[c.kind] || 'Worth a stop.';
}

// Order stops from the start point: nearest neighbour, then 2-opt to untangle crossings
export function route(start, stops, mode = 'drive') {
  const left = stops.slice(), seq = []; let cur = start;
  while (left.length) { let bi = 0; left.forEach((p, i) => { if (km(cur, p) < km(cur, left[bi])) bi = i; }); cur = left.splice(bi, 1)[0]; seq.push(cur); }
  const len = s => s.reduce((a, p, i) => a + km(i ? s[i - 1] : start, p), 0);
  for (let improved = true, guard = 0; improved && guard < 40; guard++) {
    improved = false;
    for (let i = 0; i < seq.length - 1; i++) for (let j = i + 1; j < seq.length; j++) {
      const t = seq.slice(0, i).concat(seq.slice(i, j + 1).reverse(), seq.slice(j + 1));
      if (len(t) + 1e-9 < len(seq)) { seq.splice(0, seq.length, ...t); improved = true; }
    }
  }
  return seq.map((p, i) => {
    const road = km(i ? seq[i - 1] : start, p) * 1.35;
    const min = mode === 'transit' ? road / 18 * 60 + 10 : road / 40 * 60 + 5;
    return { ...p, legKm: +road.toFixed(1), legMin: Math.round(min) };
  });
}
