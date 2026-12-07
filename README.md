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

## Project layout

| Path | What it is |
|---|---|
| `site/index.html` | The app: MapLibre 3D map, OpenFreeMap tiles and the glass interface. |
| `site/spots.js` | Query building, scoring, hidden-gem logic and routing. Shared by the browser and the Worker. |
| `worker/index.js` | `/api/geo`, `/api/scout` and `/api/status`, with edge caching. |
| `test/spots.test.mjs` | Offline test: `node test/spots.test.mjs`. |

## Deploy on Cloudflare (free)

1. In the Cloudflare dashboard, go to **Workers & Pages → Create → Import a repository**.
2. Pick `saadsajid-dev/wander`. Leave the build command empty; the deploy command is `npx wrangler deploy`.
3. Get a free key at [myprojects.geoapify.com](https://myprojects.geoapify.com) (no card needed), then in Cloudflare open **wander → Settings → Variables and Secrets → Add**: type **Secret**, name `GEOAPIFY_KEY`, value your key. Public Overpass servers are often overloaded, so without this key the app falls back to them and may fail.
4. Deploy. The site runs at `wander.<your-subdomain>.workers.dev`, and every push to `main` redeploys.

Open `/api/status` to check which AI is active.

The site also works as plain static files (for example on GitHub Pages), with the browser calling OpenStreetMap directly. You only lose the AI plan and the caching.

## Credits

Map tiles by OpenFreeMap, © OpenMapTiles, data © OpenStreetMap contributors.
