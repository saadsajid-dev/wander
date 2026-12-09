# Wander

Find somewhere worth going. Enter a place or share your location, pick a radius and how you're getting around. Wander finds lookouts, waterfalls, beaches, street art and hidden gems nearby, then links them into a day out on a 3D map.

## How it works

| Step | What happens |
|---|---|
| Place | Typed places and "use my location" are resolved with OpenStreetMap's Nominatim. |
| Spots | The Worker asks Geoapify Places (OpenStreetMap data, free plan of 3,000 requests a day) for real mapped places inside the radius: viewpoints, waterfalls, beaches, jetties, peaks, gardens, markets, museums, murals and more. Private and disused places are left out. |
| Hidden gems | A spot counts as a hidden gem when it's a strong kind of place (a lookout, waterfall or beach, say) that has little or no "fame" in the map data: no Wikipedia or Wikidata link, no website and no photos. |
| AI | Workers AI (Llama 3.3 70B, free allowance) picks 8–10 of the candidates for a varied day and writes one line for each. It can only choose from the real list, so it can't invent places. If the AI is slow or unavailable, a built-in ranking takes over. Add an `ANTHROPIC_API_KEY` secret to use Claude instead. |
| Route | Stops are ordered by nearest neighbour, then 2-opt. Travel times are estimates. **Directions** opens Google Maps from the previous stop. |

Every coordinate comes straight from OpenStreetMap, so pins and links land on the real place.

## How the app flows

1. **Start**: tonight's sunset (or tomorrow's sunrise) near you, with the time, weather and a line on the map showing where the sun goes down. **Gems near you** shows community spots pinned from TikTok and Instagram clips, which play inside the app. **Explored** shows your progress.
2. **Plan**: how long you have (15 min to a full day), what you're into, and an **End at sunset** switch. Short times give the one best place within reach; longer times add stops gradually. Days follow a natural rhythm: variety (no two of the same kind in a row), food at meal times between other stops, the sunset spot last, nothing outdoors after dark.
3. **Your day**: remove any stop with ✕ (with undo), drag stops by the handle to reorder, and tick **Mark done** when you've been. Places you've been still come up, with a subtle "Been here" tag. Milestones (first gem, 10 places, 5 suburbs…) are kept on your device.
2. **Plan**: four rows with smart defaults (When, Getting there, Into, More filters). Tap a row to change it in a focused panel; diets live inside Food. The search area shows on the map with a drag handle.
3. **Results**: a sheet you drag between peek, half and full. Peek shows the summary and **Start in Google Maps**; half and full show a timeline. Tap a stop for details, Swap, Remove and Directions. Share and the ••• menu (Preview in 3D, Save, Add a hidden gem, Change the plan, New search) sit in the header.

## What makes it different

| Feature | How it works |
|---|---|
| Planned around the light | Sunrise and sunset come from Open-Meteo (free, no key). When sunset falls inside your time window, the best lookout, beach or jetty is put last and timed for about 25 minutes before sunset. Selecting an outdoor stop draws a line towards where the sun will set; viewpoints whose mapped direction faces it get a "Faces sunset" tag. |
| Weather-aware | If rain is likely during your window, indoor places rank higher and exposed outdoor spots lower. Ten millimetres or more of rain in the last three days boosts waterfalls ("Flowing after rain"). |
| Time budget | Set in the When row: Today or Tomorrow, a start time and 2 h, 4 h, 6 h or All day. Each kind of place has a typical visit length, so the plan shows arrival times and fits your window. |
| Swap and skip | Each card can be swapped for the next-best place of the same kind, or removed, and the day re-times instantly. Surprise me (the dice) picks random interests and shuffles the picks. |
| Describe your day | Type something like "chill sunset, halal food, 3 hours from 4pm" and tap the sparkle: AI sets the filters for you. |
| Access filters | Wheelchair access, Dogs OK and Free, from OpenStreetMap tags. |
| Share and save | Share offers a 3D video (the fly-through recorded in the browser as a 720×1280 MP4 or WebM, with stops and times on screen), a 1080×1920 story image, or a link that opens the same plan. Save keeps plans on your phone (Saved on the start screen). |
| 3D preview | Preview flies the camera through each stop in order. |
| Community gems | People can drop a pin on a spot, with a TikTok or Instagram link, and upvote others. Community spots are mixed into scouting. Needs the D1 database below. |

## Community gems database (optional)

1. Cloudflare dashboard → Storage & databases → D1 → Create database `wander-db`.
2. Put its ID in `wrangler.jsonc` under `d1_databases` (binding `DB`). Tables are created automatically on first use.

## Project layout

| Path | What it is |
|---|---|
| `site/index.html` | The app: MapLibre 3D map, OpenFreeMap tiles and the glass interface. |
| `site/spots.js` | Query building, scoring, hidden-gem, diet and access logic, and routing. Shared by the browser and the Worker. |
| `site/plan.js` | Sun position, weather, visit lengths, fitting the day into a time budget, plan links. |
| `site/share.js` | The story image. |
| `worker/index.js` | `/api/geo`, `/api/scout` and `/api/status`, with edge caching. |
| `test/*.test.mjs` | Offline tests: `for f in test/*.mjs; do node $f; done`. |

## Deploy on Cloudflare (free)

1. In the Cloudflare dashboard, go to **Workers & Pages → Create → Import a repository**.
2. Pick `saadsajid-dev/wander`. Leave the build command empty; the deploy command is `npx wrangler deploy`.
3. Get a free key at [myprojects.geoapify.com](https://myprojects.geoapify.com) (no card needed), then in Cloudflare open **wander → Settings → Variables and Secrets → Add**: type **Secret**, name `GEOAPIFY_KEY`, value your key. Public Overpass servers are often overloaded, so without this key the app falls back to them and may fail.
4. Deploy. The site runs at `wander.<your-subdomain>.workers.dev`, and every push to `main` redeploys.

Open `/api/status` to check which AI is active.

The site also works as plain static files (for example on GitHub Pages), with the browser calling OpenStreetMap directly. You only lose the AI plan and the caching.

## Credits

Map tiles by OpenFreeMap, © OpenMapTiles, data © OpenStreetMap contributors.


## What's new

- **Photos on every stop**: the place's Wikipedia image or a nearby Wikimedia Commons photo, Mapillary street-level photos if a `MAPILLARY_TOKEN` secret is set (free at mapillary.com/dashboard/developers), or your own photo once you've been.
- **Today's side quest**: one place a day picked from your taste, open now and new to you, with a weekly streak.
- **Loved it / Fine / Not again** after each Done: suggestions learn your taste. **Was it open?** reports (stored in D1) correct hours for everyone.
- **Passport**: stamps for every place (2×, 3×…), a fog-of-war map that lifts around places you've been, % of your area explored, AI-written trip memories, and a monthly reel.
- **Photo tips** at outdoor stops: which way to face, golden and blue hour, cloud cover.
- **Plan with friends**: a shared link where friends vote ▲ on stops (D1).
- **Living map**: tinted by the real sky (golden hour, blue hour, night, rain).
- Installable (Add to Home Screen) and opens offline with your last plan.

New D1 tables (`open_reports`, `plans`, `plan_votes`) are created automatically.
