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
export function overpassQuery(lat, lon, radiusKm, vibes, diets = []) {
  const r = Math.min(radiusKm, 40), dLat = r / 110.57, dLon = r / (111.32 * Math.cos(lat * Math.PI / 180));
  const bbox = [lat - dLat, lon - dLon, lat + dLat, lon + dLon].map(v => v.toFixed(5)).join(',');
  const sel = vibes.length ? vibes : Object.keys(VIBES), parts = new Set();
  if (sel.includes('scenic') || sel.includes('culture')) ALWAYS.forEach(q => parts.add(q));
  for (const v of sel) for (const q of VIBES[v] || []) parts.add(q);
  if (sel.includes('food')) parts.add('nwr["amenity"~"^(cafe|restaurant|ice_cream|pub|fast_food)$"]["name"]');
  if (sel.includes('food')) for (const d of diets) if (DIETS[d]) parts.add(`nwr["amenity"]["${DIETS[d].tag}"~"^(yes|only)$"]`);
  if (sel.includes('food') && diets.includes('halal')) parts.add('nwr["amenity"~"^(restaurant|fast_food|cafe)$"]["cuisine"~"lebanese|turkish|afghan|pakistani|middle_eastern|arab|persian|kebab|shawarma|malaysian|indonesian",i]');
  const body = [...parts].map(q => q.replace(/^nwr/, 'nw') + ';').join('');
  return `[out:json][timeout:20][maxsize:67108864][bbox:${bbox}];(${body});out center tags 600;`;
}

// Geoapify Places. Only the selected interests are requested, one request per group so a busy
// group (restaurants) can't crowd out another in the 200-result limit. Parent categories are
// used where possible; candidates() then keeps only kinds that match the selection.
export const GEO_GROUPS = {
  scenic: ['tourism', 'natural'], nature: ['leisure.park,leisure.picnic', 'natural'], beaches: ['beach', 'natural'],
  food: ['catering.restaurant', 'catering.cafe', 'catering.food_court,catering.ice_cream', 'commercial.marketplace'],
  culture: ['entertainment.museum,entertainment.culture', 'heritage', 'tourism'],
};
export function geoapifyCategories(vibes) {
  const set = new Set();
  for (const v of vibes.length ? vibes : Object.keys(GEO_GROUPS)) for (const g of GEO_GROUPS[v] || []) set.add(g);
  return [...set];
}

// Dietary filters for food. Values come from OpenStreetMap diet:* tags (yes = has options, only = fully).
export const DIETS = {
  halal: { tag: 'diet:halal', yes: 'Halal', only: 'Halal only', likely: 'Likely halal', words: /\bhalal\b/i },
  vegetarian: { tag: 'diet:vegetarian', yes: 'Vegetarian options', only: 'Vegetarian', words: /\bvegetarian\b|\bveg(gie)?\b/i },
  vegan: { tag: 'diet:vegan', yes: 'Vegan options', only: 'Vegan', words: /\bvegan\b/i },
  gluten_free: { tag: 'diet:gluten_free', yes: 'Gluten-free options', only: 'Gluten-free', words: /gluten[- ]free/i },
  kosher: { tag: 'diet:kosher', yes: 'Kosher', only: 'Kosher only', words: /\bkosher\b/i },
};
// Geoapify requests: {cats, cond}. With diets selected, food becomes one request per diet using
// Geoapify's own diet conditions, so the 200-result limit is spent on matching places.
export function geoapifyRequests(vibes, diets = [], access = []) {
  const sel = vibes.length ? vibes : Object.keys(GEO_GROUPS), list = [], seen = new Set();
  const extra = access.filter(a => a === 'wheelchair' || a === 'dogs');   // Geoapify conditions; "free" is checked from tags
  const add = (cats, cond = '') => { cond = [cond, ...extra].filter(Boolean).join(','); const k = cats + '|' + cond; if (!seen.has(k)) { seen.add(k); list.push({ cats, cond }); } };
  for (const v of sel) {
    if (v === 'food' && diets.length) {
      for (const d of diets) if (DIETS[d]) add('catering', d);
      if (diets.includes('halal')) {   // untagged places for "Likely halal": nearby eateries, checked by cuisine afterwards
        add('catering.restaurant'); add('catering.fast_food');
      }
      continue;
    }
    for (const g of GEO_GROUPS[v] || []) add(g);
  }
  return list;
}
// Cuisines and dishes that are usually halal in Australia. Used only for an unconfirmed
// "Likely halal" label, never for a confirmed one; an explicit diet:halal=no always wins.
export const LIKELY_HALAL = /\b(lebanese|turkish|afghan|afghani|pakistani|middle eastern|arab|arabic|persian|iranian|iraqi|syrian|egyptian|moroccan|somali|uzbek|bangladeshi|malaysian|indonesian|kebabs?|shawarma|kebap|doner|gozleme|charcoal chicken|mandi|biryani)\b/i;
// Which diets a place meets, from its tags (vegan also counts as vegetarian)
export function dietInfo(t) {
  const out = {}, text = [t.name, t.cuisine, t.description].join(' ');
  for (const [k, d] of Object.entries(DIETS)) {
    const v = String(t[d.tag] || '').toLowerCase();
    if (v === 'only') out[k] = 'only'; else if (v === 'yes' || v === 'limited') out[k] = 'yes';
    else if (v !== 'no' && d.words.test(text)) out[k] = 'yes';
    else if (k === 'halal' && v !== 'no' && LIKELY_HALAL.test(text.replace(/_/g, ' '))) out[k] = 'likely';
  }
  if (out.vegan && !out.vegetarian) out.vegetarian = out.vegan;
  return out;
}
export const dietLabels = diet => Object.entries(diet || {})
  .filter(([k, v]) => !(k === 'vegetarian' && diet.vegan === v))   // "Vegan" already implies vegetarian
  .map(([k, v]) => DIETS[k] && DIETS[k][v]).filter(Boolean);
const CAT_TAGS = [
  ['catering.restaurant', { amenity: 'restaurant' }], ['catering.cafe', { amenity: 'cafe' }], ['catering.food_court', { amenity: 'food_court' }],
  ['catering.ice_cream', { amenity: 'ice_cream' }], ['commercial.marketplace', { amenity: 'marketplace' }],
  ['tourism.attraction.viewpoint', { tourism: 'viewpoint' }], ['tourism.attraction.artwork', { tourism: 'artwork' }],
  ['tourism.sights.lighthouse', { man_made: 'lighthouse' }], ['tourism.sights.castle', { historic: 'castle' }], ['tourism.sights.ruines', { historic: 'ruins' }],
  ['tourism.sights.fort', { historic: 'fort' }], ['tourism.sights.memorial.monument', { historic: 'monument' }],
  ['natural.mountain.peak', { natural: 'peak' }], ['natural.mountain.cliff', { natural: 'cliff' }], ['natural.mountain.cave_entrance', { natural: 'cave_entrance' }],
  ['natural.water.bay', { natural: 'bay' }], ['beach', { natural: 'beach' }],
  ['leisure.park.garden', { leisure: 'garden' }], ['leisure.park.nature_reserve', { leisure: 'nature_reserve' }], ['natural.protected_area', { leisure: 'nature_reserve' }],
  ['leisure.park', { leisure: 'park' }], ['leisure.picnic.picnic_site', { tourism: 'picnic_site' }],
  ['entertainment.museum', { tourism: 'museum' }], ['entertainment.culture.gallery', { tourism: 'gallery' }], ['entertainment.culture.theatre', { amenity: 'theatre' }],
  ['heritage', { historic: 'monument' }], ['tourism.sights', { tourism: 'attraction' }], ['tourism.attraction', { tourism: 'attraction' }],
];
// Geoapify features -> the same element shape Overpass returns, so candidates() handles both.
// Extra facts Geoapify knows (suburb, Wikipedia link, website) ride along as _-prefixed tags.
export function fromGeoapify(features) {
  return (features || []).map(f => {
    const p = f.properties || {}, raw = p.datasource?.raw || {}, cats = p.categories || [];
    const derived = {}; for (const [c, t] of CAT_TAGS) if (cats.includes(c)) { Object.assign(derived, t); break; }
    const tags = { ...derived, ...raw }; if (p.name && !tags.name) tags.name = p.name;
    const w = p.wiki_and_media || {};
    if (w.wikidata && !tags.wikidata) tags.wikidata = w.wikidata;
    if (w.wikipedia && !tags.wikipedia) tags.wikipedia = w.wikipedia;
    if (p.website && !tags.website) tags.website = p.website;
    if (p.catering?.cuisine && !tags.cuisine) tags.cuisine = p.catering.cuisine;
    tags._suburb = p.suburb || p.district || p.city || '';
    if (p.street) tags._addr = [p.housenumber, p.street].filter(Boolean).join(' ');
    const type = { n: 'node', w: 'way', r: 'relation' }[raw.osm_type] || 'node';
    return { type, id: raw.osm_id || p.place_id, lat: p.lat, lon: p.lon, tags };
  }).filter(e => e.lat != null && e.lon != null);
}

// What a place is, from its tags: [label, category, base score, best time].
// Food comes first so a pub that also has a view is filed as food, not as a lookout.
const FOOD = { fast_food: ['Takeaway', 2, 'Lunch'], restaurant: ['Restaurant', 4, 'Dinner'], cafe: ['Café', 4, 'Morning'], ice_cream: ['Ice cream', 3, 'Afternoon'], food_court: ['Food court', 3, 'Lunch'], marketplace: ['Market', 5, 'Morning'], pub: ['Pub', 3, 'Evening'], bar: ['Bar', 3, 'Evening'] };
function kind(t) {
  if (FOOD[t.amenity]) { const f = FOOD[t.amenity]; return [f[0], 'food', f[1], f[2]]; }
  if (['nightclub', 'fuel', 'parking'].includes(t.amenity) || t.shop) return null;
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
  if (t.tourism === 'museum') return ['Museum', 'culture', 4, 'Afternoon'];
  if (t.tourism === 'gallery') return ['Gallery', 'culture', 3, 'Afternoon'];
  if (t.tourism === 'artwork') return [/mural|graffiti/.test(t.artwork_type || '') ? 'Street art' : 'Sculpture', 'culture', 3, 'Daytime'];
  if (t.historic && !/^(memorial|boundary_stone|milestone|plaque|house|manor|building|farm|yes)$/.test(t.historic)) return ['Historic site', 'culture', 4, 'Daytime'];
  if (t.amenity === 'theatre') return ['Theatre', 'culture', 3, 'Evening'];
  if (t.tourism === 'attraction') return ['Attraction', 'attraction', 5, 'Daytime'];
  return null;
}

const CAUTION = {
  Cliffs: 'Unfenced edges are common. Keep well back.',
  Summit: 'Tracks can be steep. Bring water and proper shoes.',
  Waterfall: 'Rocks are slippery. Don’t climb on the falls.',
  Cave: 'Check access and conditions before going in.',
};
// Only outdoor kinds can be "hidden gems": for cafés and museums the map data says nothing about crowds.
const GEM_KINDS = new Set(['Lookout', 'Waterfall', 'Beach', 'Jetty', 'Summit', 'Cliffs', 'Cave', 'Bay', 'Garden', 'Reserve', 'Picnic spot', 'Street art', 'Lighthouse']);
const nice = v => String(v || '').replace(/_/g, ' ').split(';').map(x => x.trim()).filter(Boolean).slice(0, 2).join(' & ');

export const toRad = d => d * Math.PI / 180;
export function km(a, b) {
  const dl = toRad(b.lat - a.lat), dn = toRad(b.lon - a.lon);
  const h = Math.sin(dl / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dn / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

// Raw elements -> deduplicated, scored candidates, limited to the interests the user selected
// Access filters: OpenStreetMap wheelchair / dog / fee tags
export const ACCESS = {
  wheelchair: { label: 'Wheelchair access', ok: t => /^(yes|designated|limited)$/.test(t.wheelchair || '') },
  dogs: { label: 'Dogs OK', ok: t => /^(yes|leashed|outside)$/.test(t.dog || '') },
  free: { label: 'Free', ok: t => !/^(yes|fee)$/.test(t.fee || '') && !t.charge, soft: true },
};
const INDOOR = new Set(['Museum', 'Gallery', 'Café', 'Restaurant', 'Market', 'Food court', 'Theatre', 'Pub', 'Bar', 'Takeaway']);
const OUTDOOR = new Set(['Lookout', 'Beach', 'Jetty', 'Summit', 'Cliffs', 'Bay', 'Reserve', 'Picnic spot', 'Park', 'Garden', 'Street art', 'Sculpture', 'Marina', 'Lighthouse']);

export function candidates(elements, centre, radiusKm, { gems = true, vibes = [], diets = [], access = [], rain = false, wet = false } = {}) {
  access = access.filter(a => ACCESS[a]);
  diets = diets.filter(d => DIETS[d]);
  const sel = new Set(vibes.length ? vibes : ['scenic', 'nature', 'beaches', 'food', 'culture']);
  const allowAttraction = sel.has('scenic') || sel.has('culture');
  const out = [];
  for (const e of elements || []) {
    const t = e.tags || {};
    const lat = e.lat ?? e.center?.lat, lon = e.lon ?? e.center?.lon;
    if (lat == null || lon == null) continue;
    if (/^(private|no)$/.test(t.access || '') || t.disused || t.abandoned) continue;
    const k = kind(t); if (!k) continue;
    if (k[1] === 'attraction' ? !allowAttraction : !sel.has(k[1])) continue;
    const name = t['name:en'] || t.name;
    if (!name && k[0] !== 'Lookout' && k[0] !== 'Waterfall') continue;
    const d = km(centre, { lat, lon }); if (d > radiusKm) continue;
    if (access.some(a => !ACCESS[a].ok(t))) continue;   // must meet every selected access filter
    const diet = k[1] === 'food' ? dietInfo(t) : {};
    if (k[1] === 'food' && diets.length && !diets.every(x => diet[x])) continue;   // must meet every selected diet
    const chain = !!(t.brand || t['brand:wikidata']);
    const fame = (t.wikipedia ? 3 : 0) + (t.wikidata && !chain ? 2 : 0) + (t.tourism === 'attraction' ? 1 : 0) + (t.image || t.wikimedia_commons ? 1 : 0) + (t.website ? 1 : 0) + (t.heritage ? 1 : 0);
    const hidden = !!t._community || GEM_KINDS.has(k[0]) && fame <= 1 && k[2] >= 3 && (!!name || k[0] === 'Lookout' || k[0] === 'Waterfall');
    const detail = (t.cuisine ? .6 : 0) + (t.opening_hours ? .4 : 0) + (t.website ? .3 : 0) + (t.description ? .5 : 0);
    const weather = (rain ? (INDOOR.has(k[0]) ? 2 : OUTDOOR.has(k[0]) ? -3 : 0) : 0) + (wet && k[0] === 'Waterfall' ? 3 : 0) + (t._community ? 3 + Math.min(4, (t._votes || 0) * .5) : 0);
    const dietBonus = diets.reduce((a, x) => a + (diet[x] === 'only' ? 3.5 : diet[x] === 'likely' ? 0 : 2), 0);
    const score = weather + k[2] + fame * 1.1 + detail + dietBonus + (name ? 1 : -1) + (gems && hidden ? 2.5 : 0) - (chain ? 3 : 0) - d / Math.max(radiusKm, 1);
    const cat = k[1] === 'attraction' ? (sel.has('scenic') ? 'scenic' : 'culture') : k[1];
    out.push({
      id: `${e.type[0]}${e.id}`, name: (name || `Unnamed ${k[0].toLowerCase()}`).slice(0, 70), named: !!name,
      lat: +lat.toFixed(6), lon: +lon.toFixed(6), kind: k[0], cat, best: k[3], hidden, fame, chain,
      score: +score.toFixed(2), dist: +d.toFixed(2), ele: t.ele ? Math.round(+t.ele) || null : null,
      suburb: t._suburb || t['addr:suburb'] || '', cuisine: nice(t.cuisine), artist: t.artist_name || '',
      heritage: !!t.heritage, hours: !!t.opening_hours, oh: String(t.opening_hours || '').slice(0, 240), diet,
      addr: t._addr || [t['addr:housenumber'], t['addr:street']].filter(Boolean).join(' '),
      diets: dietLabels(diets.includes('halal') ? diet : Object.fromEntries(Object.entries(diet).filter(([, v]) => v !== 'likely'))),
      access: access.filter(a => !ACCESS[a].soft).map(a => ACCESS[a].label).concat(access.includes('free') && t.fee === 'no' ? ['Free'] : []),
      dir: t.direction ?? t['viewpoint:direction'] ?? null,
      community: t._community ? { id: t._community, votes: t._votes || 0, link: t._link || '' } : null,
      flowing: wet && k[0] === 'Waterfall',
      note: (t['description:en'] || t.description || '').slice(0, 160), caution: CAUTION[k[0]] || '',
      wiki: t.wikipedia || '', wd: !chain && /^Q\d+$/.test(t.wikidata || '') ? t.wikidata : '', wmc: /^File:/i.test(t.wikimedia_commons || '') ? t.wikimedia_commons : '', osm: `https://www.openstreetmap.org/${e.type}/${e.id}`,
    });
  }
  out.sort((a, b) => b.score - a.score);
  const kept = [];
  for (const c of out) {
    const same = kept.find(k => (c.named && k.name.toLowerCase() === c.name.toLowerCase()) || km(k, c) < 0.12);
    if (!same) kept.push(c);
  }
  return kept;
}

// Pick a varied set: take turns across the selected interests, at most `perKind` of one kind at
// first, nothing crowded on top of another stop; then fill any gaps with the next best.
export function pick(cands, n = 10, perKind = 3) {
  const res = [], per = {}, byCat = {};
  const gap = Math.max(0.15, Math.min(1.5, (cands[0]?.dist || 5) / 12));
  for (const c of cands) (byCat[c.cat] ||= []).push(c);
  const cats = Object.keys(byCat), ok = c => !res.includes(c) && !res.some(r => km(r, c) < gap);
  // the first 10 are spread out; any extra (a pool for swapping) only needs to be a distinct place
  const okLoose = c => !res.includes(c) && !res.some(r => km(r, c) < 0.12);
  for (const pass of ['capped', 'open', 'loose']) {
    let moved = true;
    while (res.length < n && moved && (pass === 'loose' || res.length < 10)) {
      moved = false;
      for (const cat of cats) {
        if (res.length >= n || (pass !== 'loose' && res.length >= 10)) break;
        const capped = pass === 'capped', fits = pass === 'loose' ? okLoose : ok;
        const c = byCat[cat].find(x => fits(x) && (!capped || (per[x.kind] || 0) < perKind));
        if (c) { res.push(c); per[c.kind] = (per[c.kind] || 0) + 1; moved = true; }
      }
    }
  }
  return res;
}

// Make sure every selected interest that has candidates appears at least once (the AI can skew)
export function cover(chosen, cands, n = 10) {
  const res = chosen.slice(0, n), have = new Set(res.map(c => c.cat));
  for (const cat of new Set(cands.map(c => c.cat))) {
    if (have.has(cat)) continue;
    const best = cands.find(c => c.cat === cat && !res.some(r => r.id === c.id)); if (!best) continue;
    const counts = {}; res.forEach(r => counts[r.cat] = (counts[r.cat] || 0) + 1);
    if (res.length >= n) { const big = Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0]; const i = res.map(r => r.cat).lastIndexOf(big); res.splice(i, 1); }
    res.push({ ...best, why: best.why || blurb(best) }); have.add(cat);
  }
  return res;
}

// One factual line from the map data ("Italian restaurant in Surry Hills"), shown on every card
export function facts(c) {
  const head = c.kind === 'Restaurant' && c.cuisine ? `${c.cuisine} restaurant`
    : c.kind === 'Café' && c.cuisine && !/coffee/i.test(c.cuisine) ? `Café, ${c.cuisine}`
    : /Street art|Sculpture/.test(c.kind) && c.artist ? `${c.kind} by ${c.artist}`
    : c.ele && /Lookout|Summit/.test(c.kind) ? `${c.kind} at ${c.ele} m`
    : c.kind;
  const extra = [c.heritage && 'heritage-listed', c.chain && 'chain'].filter(Boolean).join(', ');
  const sub = c.suburb && !c.name.toLowerCase().includes(c.suburb.toLowerCase()) ? ` in ${c.suburb}` : '';
  const line = head + sub + (extra ? ` · ${extra}` : '');
  return line.charAt(0).toUpperCase() + line.slice(1);
}

// The AI's line is kept only if it adds something beyond the facts line shown above it
const norm = x => String(x || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
export function goodWhy(why, c) {
  const w = norm(why), f = norm(c.facts || facts(c));
  if (w.split(' ').length < 6) return false;
  if (f.includes(w) || w.startsWith(f) || w.replace(/^(hidden |a |an |the )/, '').startsWith(norm(c.kind) + ' in')) return false;
  if (!c.hidden && /\bhidden\b/.test(w)) return false;
  // never upgrade an unconfirmed "likely halal" to "halal"
  if ((c.diets || []).some(d => /^Likely halal/.test(d)) && /\bhalal\b/.test(w) && !/likely|check|may be/.test(w)) return false;
  return true;
}

// A plain description from the map data, used when the AI is off or its line was rejected.
// Several phrasings per kind (picked by id, so stable) and the user's wish shape the wording.
const pickOne = (arr, id) => arr[[...String(id)].reduce((a, ch) => a + ch.charCodeAt(0), 0) % arr.length];
export function blurb(c, wish = '') {
  if (c.note) return c.note.charAt(0).toUpperCase() + c.note.slice(1);
  const w = wish.toLowerCase(), cu = (c.cuisine || '').toLowerCase();
  const cheap = /cheap|budget|free/.test(w), sunset = /sunset|golden/.test(w), photo = /photo|insta|pic/.test(w), kids = /kid|family|child/.test(w);
  const T = {
    Lookout: [c.hidden ? 'A quiet lookout most visitors skip.' : 'A popular lookout.', sunset ? 'Get there 20 minutes before sunset.' : photo ? 'Bring a wide lens.' : 'Best in the late afternoon light.'],
    Waterfall: ['Flows best after a few days of rain.', kids ? 'Keep little ones off the wet rocks.' : 'Wear shoes with grip.'],
    Summit: [`${c.ele ? c.ele + ' m up, ' : ''}a climb that pays off with a wide view.`],
    Lighthouse: ['Coastal walk and wide sea views.'], Jetty: [sunset ? 'Walk out to the end for sunset over the water.' : 'Walk out over the water.'],
    Beach: [c.hidden ? 'A quieter stretch of sand.' : 'A swim, a walk on the sand, or both.', kids ? 'Check the flags before swimming.' : ''],
    Cliffs: ['Dramatic coastline. Stay back from the edges.'], Bay: ['Calm water, good for a slow swim.'], Garden: [photo ? 'Plenty of photo spots among the plants.' : 'Slow down and wander the paths.'],
    Reserve: ['Bush trails to stretch your legs.'], Park: [kids ? 'Space to run around.' : 'Somewhere green to take a break.'], Marina: ['Boats and water views for a short stroll.'],
    'Picnic spot': ['Bring lunch and spread out here.'],
    Restaurant: [cu ? pickOne([`Sit down for ${cu} food.`, `A ${cu} meal to refuel.`, `Try the ${cu} menu here.`], c.id) : pickOne(['A sit-down meal to refuel.', 'Good for a proper meal between stops.'], c.id), cheap ? 'Check prices before you sit down.' : ''],
    Café: [cu && !/coffee/.test(cu) ? `Café known for ${cu}.` : pickOne(['Coffee stop to recharge.', 'Grab a coffee and a bite.', 'A quick caffeine break.', 'Coffee and a short sit-down.'], c.id)],
    Takeaway: [cheap ? 'Quick, cheap food to go.' : 'Quick food to go between stops.'],
    'Ice cream': ['Something cold for the walk.'], 'Food court': [cheap ? 'Lots of cheap, quick options in one place.' : 'Lots of quick options in one place.'],
    Market: [cheap ? 'Cheap eats from the stalls.' : 'Browse the stalls and eat as you go.'], Pub: ['A drink or a pub meal.'], Bar: ['A drink to end the day.'],
    Museum: [kids ? 'Plan an hour or two; good for curious kids.' : 'Plan an hour or two inside.'], Gallery: ['Art to browse at your own pace.'],
    'Street art': [photo ? 'Colourful wall for photos.' : 'Colourful street art worth a detour.'], Sculpture: ['Public sculpture to stop and look at.'],
    'Historic site': [c.heritage ? 'Heritage-listed, with a story behind it.' : 'A piece of local history.'],
    Theatre: ['Check what’s on tonight.'], Cave: ['Check access and conditions before going in.'], Attraction: ['A local favourite to tick off.'],
  };
  return (T[c.kind] || ['Worth a stop.']).filter(Boolean).join(' ');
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
  return legs(start, seq, mode);
}
// Travel estimate for each leg of an already-ordered list
export function legs(start, seq, mode = 'drive') {
  return seq.map((p, i) => {
    const road = km(i ? seq[i - 1] : start, p) * 1.35;
    const min = mode === 'transit' ? road / 18 * 60 + 10 : road / 40 * 60 + 5;
    return { ...p, legKm: +road.toFixed(1), legMin: Math.round(min) };
  });
}
