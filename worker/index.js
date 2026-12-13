// Cloudflare Worker: /api/* finds places, everything else is the static site in ./site
import { overpassQuery, candidates, pick, route, blurb, facts, cover, goodWhy, geoapifyRequests, fromGeoapify, DIETS, ACCESS } from '../site/spots.js';

const UA = 'Wander/1.0 (https://github.com/saadsajid-dev/wander)';
const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter'];
const json = (data, status = 200, maxAge = 0) => new Response(JSON.stringify(data), {
  status, headers: { 'content-type': 'application/json', 'cache-control': maxAge ? `public, max-age=${maxAge}` : 'no-store', 'access-control-allow-origin': '*' },
});

const str = (v, n) => String(v ?? '').slice(0, n);
async function timed(url, init = {}, ms = 25000) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), ms);
  try { return await fetch(url, { ...init, signal: ctl.signal }); } finally { clearTimeout(t); }
}

// Cache a GET response in the edge cache for `ttl` seconds
async function cached(request, ctx, ttl, make) {
  const cache = caches.default, key = new Request(new URL(request.url).toString(), { method: 'GET' });
  const hit = await cache.match(key); if (hit) return hit;
  const res = await make();
  if (res.status === 200) { const copy = new Response(res.clone().body, res); copy.headers.set('cache-control', `public, max-age=${ttl}`); ctx.waitUntil(cache.put(key, copy)); }
  return res;
}

async function geo(url, request, env) {
  const q = (url.searchParams.get('q') || '').trim().slice(0, 120);
  const lat = +url.searchParams.get('lat'), lon = +url.searchParams.get('lon');
  if (!q && !(isFinite(lat) && isFinite(lon))) return json({ ok: false, error: 'Give a place or coordinates.' }, 400);
  if (env.GEOAPIFY_KEY) {
    // Geoapify autocomplete: matches as you type ("syd" -> Sydney), biased towards the visitor's rough location
    // nearby first: around where you're planning from (sent by the app), else the visitor's rough location
    const near = (url.searchParams.get('near') || '').split(',').map(Number), cf = request.cf || {};
    const bias = near.length === 2 && near.every(isFinite) ? `&bias=proximity:${near[1]},${near[0]}` : cf.longitude ? `&bias=proximity:${cf.longitude},${cf.latitude}` : '';
    const u = q ? `https://api.geoapify.com/v1/geocode/autocomplete?text=${encodeURIComponent(q)}&limit=6&lang=en&format=json${bias}&apiKey=${env.GEOAPIFY_KEY}`
      : `https://api.geoapify.com/v1/geocode/reverse?lat=${lat}&lon=${lon}&lang=en&format=json&apiKey=${env.GEOAPIFY_KEY}`;
    const r = await timed(u, {}, 8000);
    if (r.ok) {
      const list = ((await r.json()).results || []).map(p => {
        const name = p.name || p.suburb || p.city || p.county || p.address_line1 || p.formatted;
        return { name: [name, p.state_code || p.state].filter(Boolean).join(', '), full: p.formatted || '', lat: +p.lat, lon: +p.lon };
      });
      return json({ ok: true, results: list }, 200, 86400);
    }
  }
  const nominatim = q
    ? `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&addressdetails=1&q=${encodeURIComponent(q)}${(() => { const n = (url.searchParams.get('near') || '').split(',').map(Number); return n.length === 2 && n.every(isFinite) ? `&viewbox=${n[1] - 1},${n[0] + 1},${n[1] + 1},${n[0] - 1}` : ''; })()}`
    : `https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=14&addressdetails=1&lat=${lat}&lon=${lon}`;
  const r = await timed(nominatim, { headers: { 'user-agent': UA, 'accept-language': 'en' } }, 10000);
  if (!r.ok) return json({ ok: false, error: 'Place search is busy. Try again.' }, 502);
  const data = await r.json();
  const list = (Array.isArray(data) ? data : [data]).filter(p => p && p.lat).map(p => {
    const a = p.address || {};
    const short = [p.name || a.suburb || a.town || a.city || a.village, a.state || a.country].filter(Boolean).join(', ');
    return { name: short || p.display_name, full: p.display_name, lat: +p.lat, lon: +p.lon };
  });
  return json({ ok: true, results: list }, 200, 86400);
}

async function geoapify(env, lat, lon, r, vibes, diets, access = []) {
  const groups = geoapifyRequests(vibes, diets, access), radius = Math.round(Math.min(r, 40) * 1000);
  const log = [];
  const res = await Promise.allSettled(groups.map(async ({ cats, cond }) => {
    const t0 = Date.now();
    const u = `https://api.geoapify.com/v2/places?categories=${cats}${cond ? '&conditions=' + cond : ''}&filter=circle:${lon},${lat},${radius}&bias=proximity:${lon},${lat}&limit=200&lang=en&apiKey=${env.GEOAPIFY_KEY}`;
    const x = await timed(u, {}, 15000);
    if (!x.ok) { const m = `geoapify ${x.status}: ${(await x.text()).slice(0, 120)}`; log.push({ cats, cond, ms: Date.now() - t0, error: m }); throw new Error(m); }
    const f = (await x.json()).features || []; log.push({ cats, cond, ms: Date.now() - t0, n: f.length }); return f;
  }));
  geoapify.log = log;
  const ok = res.filter(r => r.status === 'fulfilled');
  if (!ok.length) throw res[0].reason;
  return fromGeoapify(ok.flatMap(r => r.value));
}

async function overpass(query) {
  let last = 'no server answered';
  for (const ep of OVERPASS) {
    try {
      const r = await timed(ep, { method: 'POST', headers: { 'user-agent': UA, 'content-type': 'application/x-www-form-urlencoded' }, body: 'data=' + encodeURIComponent(query) }, 28000);
      if (r.ok) return (await r.json()).elements || [];
      last = `${ep} ${r.status}`;
    } catch (e) { last = `${ep} ${e.name}`; }
  }
  throw new Error(last);
}

// AI picks and describes the day out, only from the candidates it is given
async function curate(env, { place, mode, vibes, extra, spots, diets = [] }) {
  const LABEL = { scenic: 'scenic views', nature: 'nature', beaches: 'beaches', food: 'food', culture: 'culture and art' };
  const wants = vibes.length ? vibes.map(v => LABEL[v] || v).join(', ') : 'anything';
  const list = spots.map(c => ({ id: c.id, name: c.name, kind: c.kind, interest: LABEL[c.cat] || c.cat, facts: c.facts || c.kind, diet: (c.diets || []).join(', ') || undefined, famous: (c.fame || 0) >= 3, hidden_gem: c.hidden, note: c.note || undefined }));
  const system = 'You write short, specific notes for a day-out planner. The places are real and come from OpenStreetMap. Use only the facts given, plus widely known public facts for places marked famous. Never invent dishes, prices, menus, history, views, crowds or opening hours. No empty praise (charming, unique, trendy, must-visit, gem) and never say hidden unless hidden_gem is true. Reply with JSON only.';
  const user = `Area: ${place}. Getting around by ${mode === 'transit' ? 'public transport' : 'car'}. The user selected: ${wants}.${diets.length ? ` Food must be ${diets.join(' and ').replace(/_/g, '-')}: every food place below meets this, except that a place whose diet says "Likely halal" is NOT confirmed halal: never call it halal; say it may be halal and to check.` : ''} Their wish: ${extra || 'none'}.
Places in visiting order:\n${JSON.stringify(list)}
For EVERY place write "why": one sentence of 10 to 20 words saying what to do or notice there and how it suits what the user selected. The kind and suburb are already shown on screen, so do not start with them or repeat them. Use the cuisine, artist, elevation, note or famous facts where available. If the wish is relevant (sunset, coffee, photos, kids, cheap), connect to it.
Good example for a Japanese restaurant: "Book dinner here to end the day with Japanese food a short walk from the harbour."
"plan": two short sentences describing the day in terms of the selected interests.
Return {"picks":[{"id":"...","why":"..."}],"plan":"..."}`;
  let text = '';
  if (env.ANTHROPIC_API_KEY) {
    const r = await timed('https://api.anthropic.com/v1/messages', { method: 'POST',
      headers: { 'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'claude-haiku-5-5', max_tokens: 900, temperature: 0.4, system, messages: [{ role: 'user', content: user }] }) }, 20000);
    const j = await r.json(); text = (j.content || []).map(c => c.text || '').join(''); var by = 'claude';
  } else if (env.AI) {
    const ask = (model, ms) => Promise.race([env.AI.run(model, { messages: [{ role: 'system', content: system }, { role: 'user', content: user }], max_tokens: 700, temperature: 0.5 }), new Promise((_, no) => setTimeout(() => no(new Error('slow')), ms))]);
    // one fast attempt: if the AI is slow, the built-in descriptions are used instead of making people wait
    const r = await ask('@cf/meta/llama-3.3-70b-instruct-fp8-fast', 12000);
    text = typeof r?.response === 'string' ? r.response : JSON.stringify(r?.response || ''); var by = 'llama';
  } else return null;
  const j = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
  const whys = {};
  for (const p of j.picks || []) { const c = spots.find(x => x.id === p.id); if (c && goodWhy(p.why, c)) whys[c.id] = String(p.why).slice(0, 160); }
  return { whys, plan: String(j.plan || '').slice(0, 300), by };
}

async function scout(url, env) {
  const q = k => url.searchParams.get(k) || '';
  const lat = +q('lat'), lon = +q('lon');
  const r = Math.max(1, Math.min(40, +q('r') || 10));
  const mode = q('mode') === 'transit' ? 'transit' : 'drive';
  const vibes = q('v').split(',').filter(Boolean).slice(0, 6);
  const gems = q('gems') !== '0';
  const diets = vibes.includes('food') ? q('d').split(',').filter(d => DIETS[d]).slice(0, 5) : [];
  const access = q('a').split(',').filter(a => ACCESS[a]).slice(0, 3);
  const rain = q('wx') === 'rain', wet = q('wet') === '1';
  const extra = q('x').slice(0, 120), place = q('place').slice(0, 80);
  if (!isFinite(lat) || !isFinite(lon)) return json({ ok: false, error: 'Missing location.' }, 400);
  const centre = { lat, lon };
  if (!env.GEOAPIFY_KEY) return json({ ok: false, error: 'No GEOAPIFY_KEY secret set.' }, 503);
  let els;
  try { els = await geoapify(env, lat, lon, r, vibes, diets, access); }
  catch (e) { return json({ ok: false, error: 'Place data didn’t load: ' + String(e.message).slice(0, 140) }, 502); }
  try { els = els.concat(await communityElements(env, lat, lon, r)); } catch {}
  const cands = candidates(els, centre, r, { gems, vibes, diets, access, rain, wet }).map(c => ({ ...c, facts: facts(c) }));
  if (q('debug')) return json({ ok: true, debug: geoapify.log, found: cands.length, sample: cands.slice(0, 15).map(c => [c.name, c.kind, c.diets]) });
  // the pool is ordered best-first with the selected interests taking turns; the browser fits it
  // into the time budget and lets people swap stops, so it gets more than it will show
  const pool = pick(cands, 40);
  const top = route(centre, pool.slice(0, 12), mode);
  let ai = null;
  try { ai = top.length ? await curate(env, { place, mode, vibes, extra, diets, spots: top }) : null; } catch (e) { ai = null; }
  let reps = {};
  try {
    const d = await db(env);
    if (d && pool.length) {
      const ids = pool.map(c => c.id), since = Date.now() - 180 * 864e5;
      const rows = (await d.prepare(`SELECT place, dow, minute, open FROM open_reports WHERE created > ? AND place IN (${ids.map(() => '?').join(',')}) ORDER BY created DESC LIMIT 400`).bind(since, ...ids).all()).results || [];
      for (const r of rows) (reps[r.place] ||= []).length < 12 && reps[r.place].push([r.dow, r.minute, r.open]);
    }
  } catch {}
  const out = pool.map(c => ({ ...c, why: ai?.whys[c.id] || blurb(c, extra), ...(reps[c.id] ? { rep: reps[c.id] } : {}) }));
  return json({ ok: true, diets, access, found: cands.length, ai: ai?.by || null, pool: out }, 200, 1800);
}

/* ---------------- community hidden gems (Cloudflare D1, optional) ---------------- */
const GEM_TYPES = {
  lookout: { tourism: 'viewpoint' }, beach: { natural: 'beach' }, waterfall: { waterway: 'waterfall' }, nature: { leisure: 'park' },
  food: { amenity: 'restaurant' }, cafe: { amenity: 'cafe' }, streetart: { tourism: 'artwork', artwork_type: 'mural' }, other: { tourism: 'attraction' },
};
const LINK_OK = /^https:\/\/(www\.|vm\.|vt\.|m\.)?(tiktok\.com|instagram\.com|youtube\.com|youtu\.be|facebook\.com|maps\.app\.goo\.gl|google\.com\/maps)\//i;
let schemaReady = false;
async function db(env) {
  if (!env.DB) return null;
  if (!schemaReady) {
    await env.DB.batch([
      env.DB.prepare('CREATE TABLE IF NOT EXISTS gems (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, type TEXT NOT NULL, lat REAL NOT NULL, lon REAL NOT NULL, link TEXT, note TEXT, author TEXT, ip TEXT, votes INTEGER DEFAULT 0, reports INTEGER DEFAULT 0, created INTEGER NOT NULL)'),
      env.DB.prepare('CREATE TABLE IF NOT EXISTS votes (gem INTEGER NOT NULL, who TEXT NOT NULL, kind TEXT NOT NULL, PRIMARY KEY (gem, who, kind))'),
      env.DB.prepare('CREATE INDEX IF NOT EXISTS gems_geo ON gems (lat, lon)'),
      env.DB.prepare('CREATE TABLE IF NOT EXISTS open_reports (place TEXT NOT NULL, dow INTEGER NOT NULL, minute INTEGER NOT NULL, open INTEGER NOT NULL, who TEXT, created INTEGER NOT NULL)'),
      env.DB.prepare('CREATE INDEX IF NOT EXISTS open_place ON open_reports (place)'),
      env.DB.prepare('CREATE TABLE IF NOT EXISTS plans (id TEXT PRIMARY KEY, plan TEXT NOT NULL, created INTEGER NOT NULL)'),
      env.DB.prepare('CREATE TABLE IF NOT EXISTS plan_votes (plan TEXT NOT NULL, stop TEXT NOT NULL, who TEXT NOT NULL, PRIMARY KEY (plan, stop, who))'),
      env.DB.prepare('CREATE TABLE IF NOT EXISTS plan_live (plan TEXT PRIMARY KEY, key TEXT NOT NULL, done TEXT, cur INTEGER, at INTEGER)'),
      env.DB.prepare('CREATE TABLE IF NOT EXISTS push_subs (endpoint TEXT PRIMARY KEY, sub TEXT NOT NULL, lat REAL, lon REAL, tz TEXT, last TEXT, created INTEGER)'),
      env.DB.prepare('CREATE TABLE IF NOT EXISTS push_msgs (endpoint TEXT PRIMARY KEY, title TEXT, body TEXT, url TEXT, at INTEGER)'),
      env.DB.prepare('CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL)'),
    ]);
    schemaReady = true;
  }
  return env.DB;
}
async function communityElements(env, lat, lon, r) {
  const d = await db(env); if (!d) return [];
  const dLat = r / 110.57, dLon = r / (111.32 * Math.cos(lat * Math.PI / 180));
  const { results } = await d.prepare('SELECT id, name, type, lat, lon, link, note, votes FROM gems WHERE reports < 3 AND lat BETWEEN ? AND ? AND lon BETWEEN ? AND ? ORDER BY votes DESC LIMIT 60')
    .bind(lat - dLat, lat + dLat, lon - dLon, lon + dLon).all();
  return results.map(g => ({ type: 'node', id: 'c' + g.id, lat: g.lat, lon: g.lon, tags: { ...(GEM_TYPES[g.type] || GEM_TYPES.other), name: g.name, description: g.note || '', _community: g.id, _votes: g.votes, _link: g.link || '', _type: g.type } }));
}
// TikTok share links (vm.tiktok.com/…) can't be embedded: follow the redirect once and keep the full video link
async function canonicalLink(link) {
  if (!/^https:\/\/((vm|vt)\.tiktok\.com\/|(www\.)?tiktok\.com\/t\/)/i.test(link)) return link;
  try {
    const r = await fetch(link, { redirect: 'manual', headers: { 'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)' } });
    const loc = r.headers.get('location') || '';
    if (/^https:\/\/(www\.|m\.)?tiktok\.com\/@[^/]+\/(video|photo)\/\d+/i.test(loc)) return loc.split('?')[0];
  } catch {}
  return link;
}
const who = (request, uid) => String(uid || '').slice(0, 40) || (request.headers.get('cf-connecting-ip') || 'anon');
async function gemsApi(request, env, url) {
  const d = await db(env);
  if (!d) return json({ ok: false, error: 'Community spots aren’t set up yet.' }, 503);
  if (request.method === 'GET') {
    const lat = +url.searchParams.get('lat'), lon = +url.searchParams.get('lon'), r = Math.min(40, +url.searchParams.get('r') || 10);
    if (!isFinite(lat) || !isFinite(lon)) return json({ ok: false, error: 'Missing location.' }, 400);
    const els = await communityElements(env, lat, lon, r);
    return json({ ok: true, gems: els.map(e => ({ id: e.tags._community, name: e.tags.name, lat: e.lat, lon: e.lon, votes: e.tags._votes, link: e.tags._link, type: e.tags._type, note: e.tags.description || '' })) });
  }
  let b; try { b = await request.json(); } catch { return json({ ok: false, error: 'Bad request.' }, 400); }
  const ip = request.headers.get('cf-connecting-ip') || 'anon';
  if (url.pathname === '/api/gems/vote' || url.pathname === '/api/gems/report') {
    const kind = url.pathname.endsWith('vote') ? 'vote' : 'report', id = +b.id;
    if (!id) return json({ ok: false, error: 'Missing spot.' }, 400);
    const ins = await d.prepare('INSERT OR IGNORE INTO votes (gem, who, kind) VALUES (?, ?, ?)').bind(id, who(request, b.uid), kind).run();
    if (ins.meta.changes) await d.prepare(`UPDATE gems SET ${kind === 'vote' ? 'votes' : 'reports'} = ${kind === 'vote' ? 'votes' : 'reports'} + 1 WHERE id = ?`).bind(id).run();
    const row = await d.prepare('SELECT votes FROM gems WHERE id = ?').bind(id).first();
    return json({ ok: true, votes: row?.votes ?? 0, counted: !!ins.meta.changes });
  }
  // add a spot
  const name = String(b.name || '').trim().slice(0, 60), type = GEM_TYPES[b.type] ? b.type : 'other';
  const lat = +b.lat, lon = +b.lon, link = String(b.link || '').trim().slice(0, 300), note = String(b.note || '').trim().slice(0, 160);
  if (name.length < 3) return json({ ok: false, error: 'Give the spot a name.' }, 400);
  if (!isFinite(lat) || !isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return json({ ok: false, error: 'Missing location.' }, 400);
  if (link && !LINK_OK.test(link)) return json({ ok: false, error: 'Links must be TikTok, Instagram, YouTube, Facebook or Google Maps.' }, 400);
  const full = link ? await canonicalLink(link) : '';
  const recent = await d.prepare('SELECT COUNT(*) AS n FROM gems WHERE ip = ? AND created > ?').bind(ip, Date.now() - 3600000).first();
  if ((recent?.n || 0) >= 5) return json({ ok: false, error: 'That’s a lot of spots for one hour. Try again later.' }, 429);
  const res = await d.prepare('INSERT INTO gems (name, type, lat, lon, link, note, author, ip, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(name, type, lat, lon, full || null, note || null, who(request, b.uid), ip, Date.now()).run();
  return json({ ok: true, id: res.meta.last_row_id });
}

/* ---------------- describe your day -> filters ---------------- */
/* ---------------- photos for stop cards: Wikipedia → Wikimedia Commons nearby → Mapillary (if a token is set) ---------------- */
const strip = h => String(h || '').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim().slice(0, 60);
// old archive photos (black-and-white, 1800s-1960s, library collections) show the place as it was, not as you'll find it
const OLDPIC = /black[- ]and[- ]white|monochrome|sepia|historic(al)? (photo|image|view)|history of|\b1[89]\d0s\b|\b(18\d\d|19[0-6]\d)\b|state library|national library|archives?\b|postcards?\b|engraving|lithograph|glass plate|negative/i;
const JUNK = /\b(map|logo|sign|signage|plan|diagram|icon|coat of arms|flag|locator|chart|scan|document|panorama stitch)\b|\.(svg|pdf|tif|gif|webm|ogv)$/i;
// A photo is only shown when we're confident it shows the place itself. No photo beats a wrong one.
// Trusted sources first (the picture the place's own map entry, Wikipedia article or Wikidata item points to);
// otherwise a nearby Commons photo, but only if its title names the place, nothing about it says animal, vehicle,
// interior, person or the like, and (when an AI is available) a look at the image agrees it shows the place.
const GENERIC = new Set('park reserve lookout beach street road cafe restaurant picnic area hall the and of at on in by for with sydney nsw west north south east bar kitchen house garden gardens playground oval track trail walk point creek river bay hill shop store centre center club hotel place square lane station new old upper lower little big st saint mount mt'.split(' '));
const OFFTOPIC = /\b(birds?|aves|animals?|insects?|fauna|spiders?|butterfl\w*|moths?|lizards?|snakes?|dogs?|cats?|possums?|ducks?|geese|swans?|gulls?|pigeons?|parrots?|cockatoos?|ibis|lorikeets?|kookaburras?|magpies?|galahs?|rosellas?|herons?|egrets?|pelicans?|cormorants?|kangaroos?|wallab\w*|koalas?|bats?|flying.?fox\w*|fish|turtles?|frogs?|bees?|wasps?|dragonfl\w*|beetles?|fungi|mushrooms?|plants? of|flora of|trains?|rail\w*|metro|tram\w*|buses?|bus stops?|vehicles?|cars?|trucks?|aircraft|ships?|interiors?|indoors?|people|portraits?|men|women|children|crowds?|selfies?|events?|protests?|weddings?|logos?|maps?|signs?|signage|plaques?|diagrams?|documents?|screenshots?|text|tickets?|graffiti tags?)\b/i;
const words = name => (name.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').match(/[a-z0-9']+/g) || []).map(w => w.replace(/'s?$/, '')).filter(w => w.length > 2 && !GENERIC.has(w));
const namesPlace = (title, name) => { const want = words(name); if (!want.length) return false; const t = ' ' + title.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ') + ' '; const hit = want.filter(w => t.includes(' ' + w + ' ') || t.includes(' ' + w + 's ')).length; return hit >= Math.min(2, want.length); };
async function commonsInfo(title, H) {
  const r = await timed(`https://commons.wikimedia.org/w/api.php?action=query&format=json&prop=imageinfo|categories&cllimit=50&iiprop=url|extmetadata|mime&iiurlwidth=640&titles=${encodeURIComponent(title)}`, H, 6000);
  const pg = Object.values((await r.json()).query?.pages || {})[0], ii = pg?.imageinfo?.[0];
  if (!ii || !/jpeg|png|webp/.test(ii.mime || '')) return null;
  const m = ii.extmetadata || {};
  return { url: ii.thumburl || ii.url, link: ii.descriptionurl || '', credit: [strip(m.Artist?.value), strip(m.LicenseShortName?.value)].filter(Boolean).join(' · ') || 'Wikimedia Commons',
    text: [title, strip(m.ImageDescription?.value), strip(m.ObjectName?.value), ...(pg.categories || []).map(c => c.title)].join(' | ') };
}
// a quick look at the picture: does it show this place? (Claude if configured, else Workers AI vision; no AI means no extra check)
async function looksRight(env, img, name, kind) {
  const q = `Does this photo show "${name}"${kind ? ` (a ${kind.toLowerCase()})` : ''} itself, meaning the place, its building or entrance, its view or landscape, its artwork, or food or drinks served there? Answer NO if it mainly shows something else, such as a train, bus or station, an animal or bird, a person, an unrelated building or room, a sign or a map. Reply with only YES or NO.`;
  try {
    if (env.ANTHROPIC_API_KEY) {
      const r = await timed('https://api.anthropic.com/v1/messages', { method: 'POST', headers: { 'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
        body: JSON.stringify({ model: 'claude-haiku-5-5', max_tokens: 5, messages: [{ role: 'user', content: [{ type: 'image', source: { type: 'url', url: img } }, { type: 'text', text: q }] }] }) }, 12000);
      const j = await r.json(), t = (j.content || []).map(c => c.text || '').join('');
      if (/yes/i.test(t)) return true; if (/no/i.test(t)) return false;
    }
    if (env.AI) {
      const b = await timed(img, { headers: { 'user-agent': UA } }, 6000); if (!b.ok) return false;
      const bytes = [...new Uint8Array(await b.arrayBuffer())];
      const r = await Promise.race([env.AI.run('@cf/llava-hf/llava-1.5-7b-hf', { image: bytes, prompt: q, max_tokens: 5 }), new Promise((_, no) => setTimeout(() => no(new Error('slow')), 12000))]);
      const t = r?.description || r?.response || '';
      if (/yes/i.test(t)) return true; if (/no/i.test(t)) return false;
    }
  } catch {}
  return null;   // couldn't tell
}
async function photo(url, env) {
  const q = k => url.searchParams.get(k) || '';
  const lat = +q('lat'), lon = +q('lon'), name = q('name').slice(0, 80), wiki = q('wiki').slice(0, 120), wd = q('wd').slice(0, 20), wmc = q('wmc').slice(0, 200), kind = q('kind').slice(0, 40);
  if (!isFinite(lat) || !isFinite(lon)) return json({ ok: false }, 400);
  const H = { headers: { 'user-agent': UA } }, ok = (v, src) => json({ ok: true, url: v.url, credit: v.credit, link: v.link, src }, 200, 604800);
  // 1. the photo the place's own map entry names
  if (/^File:/i.test(wmc)) try { const v = await commonsInfo(wmc, H); if (v && !JUNK.test(v.text) && !OLDPIC.test(v.text)) return ok(v, 'osm'); } catch {}
  // 2. the place's own Wikipedia article image
  if (wiki) try {
    const [lang, title] = /^[a-z]{2,3}:/.test(wiki) ? [wiki.slice(0, wiki.indexOf(':')), wiki.slice(wiki.indexOf(':') + 1)] : ['en', wiki];
    const r = await timed(`https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, '_'))}`, H, 6000);
    const j = r.ok ? await r.json() : null, src = j?.thumbnail?.source;
    if (src && !/\.svg/i.test(src)) {
      // look the file up on Commons: it gives a thumbnail size that really exists, and its description says if it's an old archive photo
      const file = decodeURIComponent((src.match(/\/thumb\/[0-9a-f]\/[0-9a-f]{2}\/([^/]+)\//) || src.match(/\/[0-9a-f]\/[0-9a-f]{2}\/([^/]+)$/) || [])[1] || '');
      const v = file ? await commonsInfo('File:' + file, H).catch(() => null) : null;
      const link = j.content_urls?.mobile?.page || '';
      if (v) { if (!JUNK.test(v.text) && !OLDPIC.test(v.text)) return ok({ url: v.url, credit: 'Wikipedia', link }, 'wikipedia'); }
      else if (!OLDPIC.test(file + ' ' + (j.description || ''))) return ok({ url: src, credit: 'Wikipedia', link }, 'wikipedia');
    }
  } catch {}
  // 3. the image on the place's Wikidata item
  if (/^Q\d+$/.test(wd)) try {
    const r = await timed(`https://www.wikidata.org/wiki/Special:EntityData/${wd}.json`, H, 6000);
    const f = (await r.json()).entities?.[wd]?.claims?.P18?.[0]?.mainsnak?.datavalue?.value;
    if (f) { const v = await commonsInfo('File:' + f, H); if (v && !JUNK.test(v.text) && !OLDPIC.test(v.text)) return ok(v, 'wikidata'); }
  } catch {}
  // 4. a photo taken nearby, only if it clearly names this place and passes the checks
  try {
    const g = await timed(`https://commons.wikimedia.org/w/api.php?action=query&format=json&list=geosearch&gsnamespace=6&gsradius=250&gslimit=40&gscoord=${lat}|${lon}`, H, 6000);
    const list = ((await g.json()).query?.geosearch || []).filter(x => !JUNK.test(x.title) && !OFFTOPIC.test(x.title) && namesPlace(x.title.replace(/^File:/, '').replace(/\.\w+$/, ''), name));
    for (const x of list.slice(0, 3)) {
      const v = await commonsInfo(x.title, H); if (!v || JUNK.test(v.text) || OFFTOPIC.test(v.text) || OLDPIC.test(v.text)) continue;
      const seen = await looksRight(env, v.url, name, kind); if (seen === false) continue;
      return ok(v, 'commons');
    }
  } catch {}
  return json({ ok: false }, 200, 604800);
}

/* ---------------- "was it open?" reports from people who went ---------------- */
async function openApi(request, env) {
  const d = await db(env); if (!d) return json({ ok: false }, 503);
  let b; try { b = await request.json(); } catch { return json({ ok: false }, 400); }
  const place = str(b.place, 40), dow = +b.dow, minute = +b.minute;
  if (!place || !(dow >= 0 && dow <= 6) || !(minute >= 0 && minute < 1440)) return json({ ok: false }, 400);
  const who = request.headers.get('cf-connecting-ip') || 'anon';
  const recent = await d.prepare('SELECT COUNT(*) AS n FROM open_reports WHERE who = ? AND created > ?').bind(who, Date.now() - 3600000).first();
  if ((recent?.n || 0) >= 30) return json({ ok: false, error: 'Too many reports.' }, 429);
  await d.prepare('INSERT INTO open_reports (place, dow, minute, open, who, created) VALUES (?, ?, ?, ?, ?, ?)').bind(place, dow, minute, b.open ? 1 : 0, who, Date.now()).run();
  return json({ ok: true });
}

/* ---------------- plan with friends: a shared plan link where friends vote on stops ---------------- */
async function plansApi(request, env, url) {
  const d = await db(env); if (!d) return json({ ok: false, error: 'Sharing isn’t set up.' }, 503);
  const parts = url.pathname.split('/').filter(Boolean);   // api, plans, id?, vote?
  const who = (request.headers.get('cf-connecting-ip') || 'anon') + '|' + (request.headers.get('user-agent') || '').slice(0, 40);
  const votes = async id => Object.fromEntries(((await d.prepare('SELECT stop, COUNT(*) AS n FROM plan_votes WHERE plan = ? GROUP BY stop').bind(id).all()).results || []).map(r => [r.stop, r.n]));
  if (parts.length === 2 && request.method === 'POST') {
    let b; try { b = await request.json(); } catch { return json({ ok: false }, 400); }
    const plan = String(b.plan || ''); if (!plan || plan.length > 60000) return json({ ok: false }, 400);
    const id = [...crypto.getRandomValues(new Uint8Array(6))].map(x => 'abcdefghjkmnpqrstuvwxyz23456789'[x % 31]).join('');
    const key = [...crypto.getRandomValues(new Uint8Array(12))].map(x => x.toString(16).padStart(2, '0')).join('');
    await d.batch([d.prepare('INSERT INTO plans (id, plan, created) VALUES (?, ?, ?)').bind(id, plan, Date.now()), d.prepare('INSERT INTO plan_live (plan, key, done, cur, at) VALUES (?, ?, ?, ?, ?)').bind(id, key, '[]', -1, Date.now())]);
    return json({ ok: true, id, key });
  }
  const id = str(parts[2], 12); if (!id) return json({ ok: false }, 400);
  if (parts[3] === 'vote' && request.method === 'POST') {
    let b; try { b = await request.json(); } catch { return json({ ok: false }, 400); }
    const stop = str(b.stop, 60); if (!stop) return json({ ok: false }, 400);
    if (b.undo) await d.prepare('DELETE FROM plan_votes WHERE plan = ? AND stop = ? AND who = ?').bind(id, stop, who).run();
    else await d.prepare('INSERT OR IGNORE INTO plan_votes (plan, stop, who) VALUES (?, ?, ?)').bind(id, stop, who).run();
    return json({ ok: true, votes: await votes(id) });
  }
  // live trips: the person who shared the plan reports progress with their key; friends read it
  if (parts[3] === 'live') {
    if (request.method === 'POST') {
      let b; try { b = await request.json(); } catch { return json({ ok: false }, 400); }
      const row = await d.prepare('SELECT key FROM plan_live WHERE plan = ?').bind(id).first();
      if (!row || row.key !== String(b.key || '')) return json({ ok: false }, 403);
      const done = JSON.stringify((Array.isArray(b.done) ? b.done : []).slice(0, 20).map(x => str(x, 60)));
      await d.prepare('UPDATE plan_live SET done = ?, cur = ?, at = ? WHERE plan = ?').bind(done, Math.max(-1, Math.min(20, +b.cur || 0)), Date.now(), id).run();
      return json({ ok: true });
    }
    const l = await d.prepare('SELECT done, cur, at FROM plan_live WHERE plan = ?').bind(id).first();
    return json({ ok: true, live: l ? { done: JSON.parse(l.done || '[]'), cur: l.cur, at: l.at } : null });
  }
  const row = await d.prepare('SELECT plan FROM plans WHERE id = ?').bind(id).first();
  if (!row) return json({ ok: false, error: 'That plan link has expired.' }, 404);
  const l = await d.prepare('SELECT done, cur, at FROM plan_live WHERE plan = ?').bind(id).first();
  return json({ ok: true, plan: row.plan, votes: await votes(id), live: l ? { done: JSON.parse(l.done || '[]'), cur: l.cur, at: l.at } : null });
}

/* ---------------- a picture for a TikTok clip, served from here so it always loads ---------------- */
async function thumb(url) {
  const link = String(url.searchParams.get('url') || '');
  if (!/^https:\/\/(www\.|vm\.|vt\.)?tiktok\.com\//.test(link)) return json({ ok: false }, 400);
  const o = await timed(`https://www.tiktok.com/oembed?url=${encodeURIComponent(link)}`, { headers: { 'user-agent': UA } }, 5000).then(r => r.ok ? r.json() : null).catch(() => null);
  if (!o?.thumbnail_url) return json({ ok: false }, 404);
  const img = await timed(o.thumbnail_url, { headers: { 'user-agent': UA } }, 6000).catch(() => null);
  if (!img?.ok) return json({ ok: false }, 404);
  return new Response(img.body, { headers: { 'content-type': img.headers.get('content-type') || 'image/jpeg' } });
}

/* ---------------- golden hour alerts (Web Push without a payload: the app fetches the message) ---------------- */
const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
async function vapid(d) {
  const row = await d.prepare("SELECT v FROM kv WHERE k = 'vapid'").first();
  if (row) { const j = JSON.parse(row.v); return { pub: j.pub, key: await crypto.subtle.importKey('jwk', j.jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']) }; }
  const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const jwk = await crypto.subtle.exportKey('jwk', kp.privateKey), pub = b64u(await crypto.subtle.exportKey('raw', kp.publicKey));
  await d.prepare("INSERT OR IGNORE INTO kv (k, v) VALUES ('vapid', ?)").bind(JSON.stringify({ jwk, pub })).run();
  return vapid(d);   // read back, in case another request won the race
}
async function sendPush(d, endpoint) {
  const { pub, key } = await vapid(d), aud = new URL(endpoint).origin;
  const enc = o => b64u(new TextEncoder().encode(JSON.stringify(o)));
  const head = `${enc({ typ: 'JWT', alg: 'ES256' })}.${enc({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: 'https://wander.saadsajid47.workers.dev' })}`;
  const sig = b64u(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(head)));
  const r = await fetch(endpoint, { method: 'POST', headers: { authorization: `vapid t=${head}.${sig}, k=${pub}`, ttl: '1800', urgency: 'high', 'content-length': '0' } });
  if (r.status === 404 || r.status === 410) await d.prepare('DELETE FROM push_subs WHERE endpoint = ?').bind(endpoint).run();
  return r.status;
}
// sunset for a day and place (the SunCalc formulas)
function sunsetAt(date, lat, lon) {
  const RAD = Math.PI / 180, DAY = 864e5, J1970 = 2440588, J2000 = 2451545, E = RAD * 23.4397, J0 = 0.0009;
  const d = date.valueOf() / DAY - 0.5 + J1970 - J2000, lw = RAD * -lon, phi = RAD * lat;
  const n = Math.round(d - J0 - lw / (2 * Math.PI)), ds = J0 + lw / (2 * Math.PI) + n;
  const M = RAD * (357.5291 + 0.98560028 * ds), C = RAD * (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 0.0003 * Math.sin(3 * M));
  const L = M + C + RAD * 102.9372 + Math.PI, dec = Math.asin(Math.sin(E) * Math.sin(L));
  const w = Math.acos((Math.sin(-0.833 * RAD) - Math.sin(phi) * Math.sin(dec)) / (Math.cos(phi) * Math.cos(dec)));
  const Jset = J2000 + J0 + (w + lw) / (2 * Math.PI) + n + 0.0053 * Math.sin(M) - 0.0069 * Math.sin(2 * L);
  return isFinite(Jset) ? new Date((Jset + 0.5 - J1970) * DAY) : null;
}
async function pushApi(request, env, url) {
  const d = await db(env); if (!d) return json({ ok: false }, 503);
  if (url.pathname === '/api/push/key') return json({ ok: true, key: (await vapid(d)).pub });
  if (url.pathname === '/api/push/msg') {
    const e = String(url.searchParams.get('e') || ''); const m = await d.prepare('SELECT title, body, url FROM push_msgs WHERE endpoint = ?').bind(e).first();
    return json({ ok: true, title: m?.title || 'Golden hour soon', body: m?.body || 'The light is about to get good. Tap for spots that face the sunset.', url: m?.url || '/?sun=1' });
  }
  let b; try { b = await request.json(); } catch { return json({ ok: false }, 400); }
  const ep = String(b.sub?.endpoint || b.endpoint || '');
  if (!/^https:\/\//.test(ep) || ep.length > 600) return json({ ok: false }, 400);
  if (url.pathname === '/api/push/unsub') { await d.prepare('DELETE FROM push_subs WHERE endpoint = ?').bind(ep).run(); return json({ ok: true }); }
  if (url.pathname === '/api/push/sub') {
    const lat = +b.lat, lon = +b.lon; if (!isFinite(lat) || !isFinite(lon)) return json({ ok: false }, 400);
    await d.prepare('INSERT OR REPLACE INTO push_subs (endpoint, sub, lat, lon, tz, last, created) VALUES (?, ?, ?, ?, ?, (SELECT last FROM push_subs WHERE endpoint = ?), ?)')
      .bind(ep, JSON.stringify(b.sub).slice(0, 2000), Math.round(lat * 100) / 100, Math.round(lon * 100) / 100, str(b.tz, 40) || 'UTC', ep, Date.now()).run();
    return json({ ok: true });
  }
  return json({ ok: false }, 404);
}
// every 15 minutes: anyone whose sunset is 35–50 minutes away gets one alert a day
async function goldenHour(env) {
  const d = await db(env); if (!d) return;
  const now = Date.now(), subs = (await d.prepare('SELECT endpoint, lat, lon, tz, last FROM push_subs').all()).results || [];
  for (const u of subs) {
    const set = sunsetAt(new Date(now), u.lat, u.lon); if (!set) continue;
    const mins = (set - now) / 60000, today = new Date(now).toLocaleDateString('en-CA', { timeZone: u.tz || 'UTC' });
    if (mins < 35 || mins >= 50 || u.last === today) continue;
    const t = set.toLocaleTimeString('en-AU', { timeZone: u.tz || 'UTC', hour: 'numeric', minute: '2-digit' }).replace(/\s/g, ' ').toLowerCase();
    await d.batch([
      d.prepare('INSERT OR REPLACE INTO push_msgs (endpoint, title, body, url, at) VALUES (?, ?, ?, ?, ?)').bind(u.endpoint, 'Golden hour starts now', `Sunset at ${t}. Tap for spots near you that face it.`, '/?sun=1', now),
      d.prepare('UPDATE push_subs SET last = ? WHERE endpoint = ?').bind(today, u.endpoint),
    ]);
    try { await sendPush(d, u.endpoint); } catch {}
  }
}

/* ---------------- fair use: a few requests a minute per address for the costly routes ---------------- */
const HITS = new Map();
function limited(request, group, max) {
  const ip = request.headers.get('cf-connecting-ip') || 'anon', k = group + '|' + ip, now = Date.now(), h = HITS.get(k);
  if (!h || now - h.t > 60000) { HITS.set(k, { t: now, n: 1 }); if (HITS.size > 5000) HITS.clear(); return false; }
  return ++h.n > max;
}

/* ---------------- a short written memory of a finished trip ---------------- */
async function recap(request, env) {
  let b; try { b = await request.json(); } catch { return json({ ok: false }, 400); }
  const stops = (Array.isArray(b.stops) ? b.stops : []).slice(0, 10).map(s => ({ name: str(s.name, 60), kind: str(s.kind, 30), time: str(s.time, 12) }));
  if (!stops.length) return json({ ok: false }, 400);
  const place = str(b.place, 60), weather = str(b.weather, 40), sunset = str(b.sunset, 12), when = str(b.when, 40);
  const fallback = `${when ? when + ': ' : ''}${stops.map(s => s.name).join(', then ')}${sunset ? `, with sunset at ${sunset}` : ''}.`;
  if (!env.AI) return json({ ok: true, text: fallback });
  const sys = 'Write a warm, specific two-sentence memory of a day out, like a journal line, from the facts given. Second person ("you"). Mention the places in order. Never invent food, views, people, feelings or events that are not given. No hashtags, no emoji, no exclamation marks. Under 45 words.';
  try {
    const r = await Promise.race([env.AI.run('@cf/meta/llama-3.3-70b-instruct-fp8-fast', { messages: [{ role: 'system', content: sys }, { role: 'user', content: JSON.stringify({ area: place, when, weather, sunset, stops }) }], max_tokens: 120, temperature: 0.6 }), new Promise((_, no) => setTimeout(() => no(new Error('slow')), 9000))]);
    const text = String(r?.response || '').replace(/^["\s]+|["\s]+$/g, '').slice(0, 320);
    return json({ ok: true, text: text || fallback });
  } catch { return json({ ok: true, text: fallback }); }
}

async function intent(request, env) {
  let b; try { b = await request.json(); } catch { return json({ ok: false }, 400); }
  const text = String(b.text || '').slice(0, 200).trim();
  if (!text || !env.AI) return json({ ok: false }, 400);
  const sys = 'Turn a short description of a day out into search filters. Reply with JSON only.';
  const user = `Description: "${text}"
Return {"place":the suburb, city or landmark to start from if one is named, else null,"vibes":[subset of "scenic","nature","beaches","food","culture"],"diets":[subset of "halal","vegetarian","vegan","gluten_free","kosher"],"access":[subset of "wheelchair","dogs","free"],"hours":number of hours or null,"start":"HH:MM" 24h or null,"day":"today" or "tomorrow" or null,"radius":km or null,"gems":true if they want quiet or hidden or local spots else null}. Only include what the description asks for.`;
  try {
    const r = await Promise.race([env.AI.run('@cf/meta/llama-3.3-70b-instruct-fp8-fast', { messages: [{ role: 'system', content: sys }, { role: 'user', content: user }], max_tokens: 220, temperature: 0 }), new Promise((_, no) => setTimeout(() => no(new Error('slow')), 9000))]);
    const t = typeof r?.response === 'string' ? r.response : JSON.stringify(r?.response || {});
    const j = JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1));
    const only = (arr, ok) => (Array.isArray(arr) ? arr : []).filter(x => ok.includes(x));
    return json({ ok: true, place: typeof j.place === 'string' && j.place.trim().length > 1 ? j.place.trim().slice(0, 80) : null,
      vibes: only(j.vibes, ['scenic', 'nature', 'beaches', 'food', 'culture']), diets: only(j.diets, Object.keys(DIETS)), access: only(j.access, Object.keys(ACCESS)),
      hours: +j.hours > 0 && +j.hours <= 14 ? +j.hours : null, start: /^\d{1,2}:\d{2}$/.test(j.start || '') ? j.start : null,
      day: j.day === 'tomorrow' ? 'tomorrow' : j.day === 'today' ? 'today' : null, radius: +j.radius > 0 && +j.radius <= 40 ? Math.round(+j.radius) : null, gems: j.gems === true ? true : null });
  } catch { return json({ ok: false }, 503); }
}

async function curateApi(request, env) {
  let b; try { b = await request.json(); } catch { return json({ ok: false, error: 'Bad request.' }, 400); }
  const str = (v, n) => String(v ?? '').slice(0, n);
  const spots = (Array.isArray(b.spots) ? b.spots : []).slice(0, 12).map(c => ({ id: str(c.id, 20), name: str(c.name, 70), kind: str(c.kind, 20), cat: str(c.cat, 12), facts: str(c.facts, 120), diets: (Array.isArray(c.diets) ? c.diets : []).slice(0, 5).map(x => str(x, 30)), hidden: !!c.hidden, fame: +c.fame || 0, note: str(c.note, 160), suburb: str(c.suburb, 40) })).filter(c => c.id && c.name);
  if (!spots.length) return json({ ok: false, error: 'No places.' }, 400);
  const vibes = (Array.isArray(b.vibes) ? b.vibes : []).map(v => str(v, 20)).slice(0, 6);
  try {
    const diets = (Array.isArray(b.diets) ? b.diets : []).filter(d => DIETS[d]);
    const ai = await curate(env, { place: str(b.place, 80), mode: b.mode === 'transit' ? 'transit' : 'drive', vibes, extra: str(b.extra, 120), spots, diets });
    if (!ai) return json({ ok: false, error: 'AI unavailable.' }, 503);
    return json({ ok: true, by: ai.by, plan: ai.plan, whys: ai.whys });
  } catch (e) { return json({ ok: false, error: 'AI unavailable.', detail: String(e?.message || e) }, 503); }
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    try {
      const busy = () => json({ ok: false, error: 'Too many requests. Try again in a minute.' }, 429);
      if (request.method === 'POST' && /^\/api\/(intent|curate|recap)$/.test(url.pathname) && limited(request, 'ai', 20)) return busy();
      if (request.method === 'POST' && /^\/api\/(gems|plans)/.test(url.pathname) && limited(request, 'write', 40)) return busy();
      if (url.pathname.startsWith('/api/push')) return await pushApi(request, env, url);
      if (url.pathname === '/api/thumb') { if (limited(request, 'thumb', 60)) return busy(); return await cached(request, ctx, 86400, () => thumb(url)); }
      if (url.pathname === '/api/geo') return await cached(request, ctx, 86400, () => geo(url, request, env));
      if (url.pathname === '/api/scout') return await cached(request, ctx, 3600, () => scout(url, env));
      if (url.pathname === '/api/curate' && request.method === 'POST') return await curateApi(request, env);
      if (url.pathname.startsWith('/api/gems')) return await gemsApi(request, env, url);
      if (url.pathname === '/api/intent' && request.method === 'POST') return await intent(request, env);
      if (url.pathname === '/api/photo') return await cached(request, ctx, 604800, () => photo(url, env));
      if (url.pathname === '/api/open' && request.method === 'POST') return await openApi(request, env);
      if (url.pathname.startsWith('/api/plans')) return await plansApi(request, env, url);
      if (url.pathname === '/api/recap' && request.method === 'POST') return await recap(request, env);
      if (url.pathname === '/api/status') return json({ ok: true, places: env.GEOAPIFY_KEY ? 'geoapify' : 'overpass (unreliable)', ai: env.ANTHROPIC_API_KEY ? 'claude' : env.AI ? 'workers-ai' : 'off', gems: !!env.DB, photos: env.MAPILLARY_TOKEN ? 'wikimedia+mapillary' : 'wikimedia' });
      if (url.pathname.startsWith('/api/')) return json({ ok: false, error: 'not found' }, 404);
    } catch (e) { return json({ ok: false, error: 'Something went wrong.', detail: String(e?.message || e) }, 500); }
    return env.ASSETS.fetch(request);
  },
  async scheduled(event, env, ctx) { ctx.waitUntil(goldenHour(env)); },
};
