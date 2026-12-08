// Cloudflare Worker: /api/* finds places, everything else is the static site in ./site
import { overpassQuery, candidates, pick, route, blurb, facts, cover, geoapifyCategories, fromGeoapify } from '../site/spots.js';

const UA = 'Wander/1.0 (https://github.com/saadsajid-dev/wander)';
const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter'];
const json = (data, status = 200, maxAge = 0) => new Response(JSON.stringify(data), {
  status, headers: { 'content-type': 'application/json', 'cache-control': maxAge ? `public, max-age=${maxAge}` : 'no-store', 'access-control-allow-origin': '*' },
});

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
    const cf = request.cf || {}, bias = cf.longitude ? `&bias=proximity:${cf.longitude},${cf.latitude}` : '';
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
    ? `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&addressdetails=1&q=${encodeURIComponent(q)}`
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

async function geoapify(env, lat, lon, r, vibes) {
  const groups = geoapifyCategories(vibes), radius = Math.round(Math.min(r, 40) * 1000);
  const res = await Promise.allSettled(groups.map(async cats => {
    const u = `https://api.geoapify.com/v2/places?categories=${cats}&filter=circle:${lon},${lat},${radius}&bias=proximity:${lon},${lat}&limit=200&lang=en&apiKey=${env.GEOAPIFY_KEY}`;
    const x = await timed(u, {}, 15000);
    if (!x.ok) throw new Error(`geoapify ${x.status}: ${(await x.text()).slice(0, 120)}`);
    return (await x.json()).features || [];
  }));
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
async function curate(env, { place, mode, vibes, extra, cands }) {
  const LABEL = { scenic: 'scenic views', nature: 'nature', beaches: 'beaches', food: 'food', culture: 'culture and art' };
  const wants = vibes.length ? vibes.map(v => LABEL[v] || v).join(', ') : 'anything';
  const list = cands.slice(0, 36).map(c => ({ id: c.id, name: c.name, kind: c.kind, interest: LABEL[c.cat] || c.cat, facts: c.facts || c.kind, hidden_gem: c.hidden, km_away: c.dist, note: c.note || undefined }));
  const system = 'You plan a day out from a list of real places taken from OpenStreetMap. Choose only from the list, by id. Write only from the facts given for each place: never invent dishes, prices, history, views, crowds or opening hours, and never use empty praise such as charming, unique, trendy, must-visit or hidden unless hidden_gem is true. Reply with JSON only.';
  const user = `Area: ${place}. Getting around by ${mode === 'transit' ? 'public transport' : 'car'}. The user selected: ${wants}. Their wish: ${extra || 'none'}.
Places:\n${JSON.stringify(list)}
Pick 8 to 10 places for a good day built around the selected interests, covering every selected interest at least once and spreading picks fairly between them. Prefer places with more facts; for food, prefer independent places over chains.
For each pick write "why": one sentence, max 18 words, that says what the place is and why it fits the user's selection, using its kind, facts and note (for example the cuisine, suburb, artist or elevation). If the wish is relevant (sunset, coffee, photos, kids), connect to it.
"plan": two short sentences describing the day in terms of the selected interests.
Return {"picks":[{"id":"...","why":"..."}],"plan":"..."}`;
  let text = '';
  if (env.ANTHROPIC_API_KEY) {
    const r = await timed('https://api.anthropic.com/v1/messages', { method: 'POST',
      headers: { 'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'claude-haiku-5-5', max_tokens: 900, temperature: 0.4, system, messages: [{ role: 'user', content: user }] }) }, 20000);
    const j = await r.json(); text = (j.content || []).map(c => c.text || '').join(''); var by = 'claude';
  } else if (env.AI) {
    const ask = (model, ms) => Promise.race([env.AI.run(model, { messages: [{ role: 'system', content: system }, { role: 'user', content: user }], max_tokens: 800, temperature: 0.4 }), new Promise((_, no) => setTimeout(() => no(new Error('slow')), ms))]);
    let r; try { r = await ask('@cf/meta/llama-3.3-70b-instruct-fp8-fast', 22000); } catch { r = await ask('@cf/meta/llama-3.1-8b-instruct-fp8', 12000); }
    text = typeof r?.response === 'string' ? r.response : JSON.stringify(r?.response || ''); var by = 'llama';
  } else return null;
  const j = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
  const byId = new Map(cands.map(c => [c.id, c])), seen = new Set();
  const spots = (j.picks || []).map(p => { const c = byId.get(p.id); if (!c || seen.has(c.id)) return null; seen.add(c.id); return { ...c, why: String(p.why || '').slice(0, 140) || blurb(c) }; }).filter(Boolean);
  if (spots.length < 4) return null;
  return { spots, plan: String(j.plan || '').slice(0, 300), by };
}

async function scout(url, env) {
  const lat = +url.searchParams.get('lat'), lon = +url.searchParams.get('lon');
  const r = Math.max(1, Math.min(40, +url.searchParams.get('r') || 10));
  const mode = url.searchParams.get('mode') === 'transit' ? 'transit' : 'drive';
  const vibes = (url.searchParams.get('v') || '').split(',').filter(Boolean).slice(0, 6);
  const gems = url.searchParams.get('gems') !== '0';
  const extra = (url.searchParams.get('x') || '').slice(0, 120), place = (url.searchParams.get('place') || '').slice(0, 80);
  if (!isFinite(lat) || !isFinite(lon)) return json({ ok: false, error: 'Missing location.' }, 400);
  const centre = { lat, lon };
  let els;
  if (!env.GEOAPIFY_KEY) return json({ ok: false, error: 'No GEOAPIFY_KEY secret set.' }, 503);
  try { els = await geoapify(env, lat, lon, r, vibes); }
  catch (e) { return json({ ok: false, error: env.GEOAPIFY_KEY ? 'Place data didn’t load: ' + String(e.message).slice(0, 140) : 'Map data servers are busy. Add a GEOAPIFY_KEY secret for reliable results.', detail: String(e.message) }, 502); }
  const cands = candidates(els, centre, r, { gems, vibes }).map(c => ({ ...c, facts: facts(c) }));
  let ai = null;
  try { ai = await curate(env, { place, mode, vibes, extra, cands }); } catch (e) { ai = null; }
  const chosen = ai ? cover(ai.spots, cands) : pick(cands, 10).map(c => ({ ...c, why: blurb(c) }));
  return json({ ok: true, found: cands.length, ai: ai?.by || null, plan: ai?.plan || '', spots: route(centre, chosen, mode) }, 200, 3600);
}

async function curateApi(request, env) {
  let b; try { b = await request.json(); } catch { return json({ ok: false, error: 'Bad request.' }, 400); }
  const str = (v, n) => String(v ?? '').slice(0, n);
  const cands = (Array.isArray(b.cands) ? b.cands : []).slice(0, 36).map(c => ({ id: str(c.id, 20), name: str(c.name, 70), kind: str(c.kind, 20), cat: str(c.cat, 12), facts: str(c.facts, 120), hidden: !!c.hidden, dist: +c.dist || 0, note: str(c.note, 160) })).filter(c => c.id && c.name);
  if (cands.length < 4) return json({ ok: false, error: 'Too few places.' }, 400);
  const vibes = (Array.isArray(b.vibes) ? b.vibes : []).map(v => str(v, 20)).slice(0, 6);
  try {
    const ai = await curate(env, { place: str(b.place, 80), mode: b.mode === 'transit' ? 'transit' : 'drive', vibes, extra: str(b.extra, 120), cands });
    if (!ai) return json({ ok: false, error: 'AI unavailable.' }, 503);
    return json({ ok: true, by: ai.by, plan: ai.plan, picks: ai.spots.map(s => ({ id: s.id, why: s.why })) });
  } catch (e) { return json({ ok: false, error: 'AI unavailable.', detail: String(e?.message || e) }, 503); }
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    try {
      if (url.pathname === '/api/geo') return await cached(request, ctx, 86400, () => geo(url, request, env));
      if (url.pathname === '/api/scout') return await cached(request, ctx, 3600, () => scout(url, env));
      if (url.pathname === '/api/curate' && request.method === 'POST') return await curateApi(request, env);
      if (url.pathname === '/api/status') return json({ ok: true, places: env.GEOAPIFY_KEY ? 'geoapify' : 'overpass (unreliable)', ai: env.ANTHROPIC_API_KEY ? 'claude' : env.AI ? 'workers-ai' : 'off' });
      if (url.pathname.startsWith('/api/')) return json({ ok: false, error: 'not found' }, 404);
    } catch (e) { return json({ ok: false, error: 'Something went wrong.', detail: String(e?.message || e) }, 500); }
    return env.ASSETS.fetch(request);
  },
};
