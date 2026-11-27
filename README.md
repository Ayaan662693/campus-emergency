# Campus SOS

Emergency information for Indian campuses: national helplines, a campus directory,
live nearby services, an offline copy of the essentials, and a private way to report
a wrong number or a hazard.

> **In immediate danger, call 112.** Campus SOS does not dispatch responders by
> itself. Live map, service and weather data may be delayed or unavailable. Follow
> official campus and emergency-responder instructions.

## Project purpose

Campus SOS exists so that a student, staff member or visitor on any Indian campus can
reach the right emergency number in one tap, understand what is nearby, and share a
usable location — including when the network is poor or absent. It is a static,
student-built information layer that sits beside official services; it never replaces
them and never claims to send help.

Plain HTML, CSS and JavaScript. No build step, no bundler, no npm packages, and no
runtime dependency of our own: Leaflet is loaded from unpkg with Subresource
Integrity, fonts from Google Fonts, and live data from public OpenStreetMap and
Open-Meteo endpoints. Everything else ships as static files.

---

## What the site can do

- **One-tap national numbers** — 112 (all emergencies), 108 (ambulance), 100
  (police), 101 (fire), 1091 (women's helpline), 1098 (Childline), 14416
  (Tele-MANAS), 1800-180-5522 (UGC anti-ragging), 1078 (disaster control room) and
  1930 (cyber fraud). These are plain `tel:` links and work without data.
- **Campus picker** — search, filter by state/UT, and choose from a curated list of
  106 campuses plus a wider Wikidata directory. The choice is remembered on the
  device.
- **Campus card and map** — the selected campus on an OpenStreetMap map, with an
  accuracy badge (`osm`, `manual`, `approx` or `wikidata`) and a one-pin-at-a-time
  marker.
- **Campus emergency desk** — routes each kind of incident (security, health,
  anti-ragging, women's cell, fire, mental health, police, cyber fraud) to a number.
- **Nearby services** — hospitals, clinics, police stations, pharmacies and fire
  stations within 3 km, read live from OpenStreetMap, with straight-line distance,
  a Maps directions link and a clear "not campus-verified" label.
- **Location sharing you control** — an explicit **Get my location** button, a
  landmark field, and copy/share actions for a ready-made emergency message.
- **"I need help now"** — a two-step dialog (what is happening → one number to call)
  with static, offline safety instructions and no form.
- **Student support** — counselling and mental-health routes for the selected
  campus, with sources and check dates, plus a low-profile **Contact options** page
  for someone who cannot speak safely.
- **Private reporting** — a report page that builds a message on the device and
  either copies it or opens the user's email app. No account, no upload, no feed.
- **Offline shell** — the pages, styles, scripts, campus data and icons are
  precached by a service worker, so the numbers and campus details still work
  without a connection.
- **Display options** — calm mode, large text and high contrast, stored per browser.

## What the site cannot do

- **It cannot send help.** There is no backend, no dispatch integration and no
  message delivery. Copy, share and report actions only prepare text; the user still
  has to send it or make the call.
- **It cannot confirm that a number answers**, that a hospital has a free bed, that
  an ambulance is available, or that a service is open. OSM hours are shown as
  recorded, not live.
- **It cannot verify nearby places.** They come from public OpenStreetMap data and
  are explicitly not campus-verified or endorsed.
- **It does not store reports, incidents or personal data**, and it has no public
  incident feed or moderation queue.
- **It does not provide counselling or medical advice.** It only lists published
  helplines and generic safety steps.
- **It has no accounts, roles or admin panel.** Updates happen through the data
  files and a rebuild.
- **It is not an official government or university service**, and no listing implies
  endorsement by a campus or agency.
- **The interface is English only.** There is no Hindi or other language UI, and no
  automatic translation.
- **It is not a native app**, and it does not include offline map tiles or cached
  live results.

## How to run it locally

The site is static, but the service worker and the JSON data files need an HTTP
origin. From the project root:

```sh
python3 -m http.server 5173 --bind 127.0.0.1
```

Open <http://127.0.0.1:5173/index.html>.

- A `file://` copy will not register a service worker, so offline behaviour cannot
  be tested that way.
- Service workers need a secure context: `https://`, `http://localhost` or
  `http://127.0.0.1`.
- Node is only needed for the data scripts and tests; the site itself has no build
  step. Node 20.11 or newer is required.

## How to rebuild campus data

| File | What it is |
| --- | --- |
| `data/seed.json` | Hand-maintained curated campuses — the editable source of truth. Currently **106 campuses across 32 states and UTs**. |
| `data/manual.json` | Hand-checked pins that override the geocoder, each with a `source` note. |
| `data/colleges.js` | Generated by `scripts/geocode.mjs` from the seed plus manual pins. |
| `data/universities.js` | Generated by `scripts/build-universities.mjs` from Wikidata (CC0). Currently **876 records**, so the combined directory is **982 unique campuses across 33 states and UTs** (checked 19 Nov 2026). |
| `data/.geocode-cache.json` | Geocoder cache; written by `geocode.mjs`. |
| `data/.universities-cache.json` | Wikidata response cache; written by `build-universities.mjs`. |

Regeneration needs Node and network access:

```sh
node scripts/geocode.mjs            # geocode uncached campuses, then rebuild colleges.js
node scripts/geocode.mjs --build    # rebuild colleges.js from the local cache only
node scripts/geocode.mjs --build --links   # also probe every profile URL once
node scripts/build-universities.mjs            # fetch (cached) and rebuild universities.js
node scripts/build-universities.mjs --refresh  # ignore the Wikidata cache
```

`geocode.mjs` asks Photon first and Nominatim second, waits 350 ms between lookups,
and writes a new cache entry after each campus. A campus it cannot match keeps its
seed coordinates and is marked `accuracy: "approx"` rather than being given a guessed
pin. Manual pins always win.

The generated banner in each output file says it is generated; do not hand-edit
`colleges.js` or `universities.js`, because the next rebuild overwrites them.

## How to validate data

```sh
node scripts/validate-data.mjs
```

Package-free, read-only and offline. It loads the data files the way the browser
does and checks:

- required fields, id format and duplicate ids; coordinate ranges and state names;
- founding years, website hosts and accuracy values;
- duplicate campuses;
- pins that sit unusually far from the other campuses in the same city;
- campus-profile verification metadata (source URL, check date, status);
- map-layer coordinates and duplicate nearby-service records in the recorded
  Overpass fixture.

Errors are printed first and make the command exit with **code 1**. Warnings are
printed separately and do not change the exit code. Run it after any data change and
after every rebuild.

## How live services work

| Service | Used for | Notes |
| --- | --- | --- |
| **Overpass API** (`overpass-api.de`, `overpass.kumi.systems`, `overpass.private.coffee`) | Nearby hospitals, clinics, police, pharmacies and fire stations within 3 km | POST query, one retry per mirror, tried in order. Public endpoints can be busy or rate-limited. |
| **Nominatim** (`nominatim.openstreetmap.org`) | Fallback nearby search when every Overpass mirror fails | Three sequential bounded searches (hospital, police station, pharmacy) with a 400 ms gap, in line with the public usage policy. |
| **Open-Meteo** (`api.open-meteo.com`) | Current temperature and condition for the selected campus | Coordinate-based, current conditions only; no forecast, no history. |
| **OpenStreetMap tiles** (`tile.openstreetmap.org`) | Map background | Third-party; never cached by the service worker. |
| **Leaflet 1.9.4** (unpkg) | Map interaction | Pinned by SRI; deliberately not precached, so an offline load shows a coordinate summary instead of a map. |
| **Google Maps links** | Directions and map-search fallbacks | Only opened in a new tab at the user's request; no API key and no embedded tracking. |

The whole nearby lookup has an **18-second deadline**. Overpass gets its own slice so
a dead mirror cannot starve the fallback. Answers are cached **per tab** in
`sessionStorage`; live responses are marked `live`, `fallback` or `cached`, and a
stale response never overwrites a newer campus selection.

The Content-Security-Policy in each page restricts scripts, styles, images and
connections to exactly the hosts above. Adding a new provider means updating both
the CSP and this table.

## How fallback behaviour works

1. **Overpass mirror fails** → the next mirror is tried, then the remaining one.
2. **All mirrors fail** → Nominatim is tried. Its results are labelled
   `Fallback result · Nominatim search`; if it answers with no usable rows, the page
   says no mapped places were found rather than claiming every source failed.
3. **A previous answer exists for this tab** → it is shown as
   `Cached result … live refresh failed`, clearly labelled, never as live.
4. **Every source fails** → the page keeps 112 and 108 on screen and shows four
   "Open in Maps" search cards (hospitals, police, pharmacies, fire) instead of blank
   space or invented distances. **Retry live search** becomes available.
5. **Weather fails** → the chip reads `🌤️ Weather unavailable` and the rest of the
   page is unaffected.
6. **Offline** → a bar explains that the saved copy is being shown, weather says it
   is unavailable offline, nearby explains that live data needs a connection, and the
   map is replaced by the campus coordinate sentence. Reconnecting offers
   **Refresh live data**.

No fallback ever labels a map search as a verified service.

## How to add a campus

1. Add one object to `data/seed.json`. All fields are required except the optional
   profile blocks:

   ```json
   {
     "id": "example-univ",
     "name": "Example University",
     "short": "Example Univ",
     "city": "Examplepur",
     "state": "Example State",
     "kind": "State",
     "est": 1965,
     "site": "example.ac.in",
     "lat": 12.3456,
     "lng": 78.9012
   }
   ```

   - `id` is lowercase letters, digits and hyphens; it is also the saved selection
     key and the `?campus=` value. Never reuse or rename an existing id.
   - `state` must be one of the 28 states or 8 union territories, spelled as the
     validator expects.
   - `site` is a hostname or URL, not a full page with tracking parameters.
   - Coordinates must be inside India and should be the campus, not a city office.

2. If the geocoder's best match is wrong (a city office, a satellite campus, another
   institution with a similar name), add the correct pin to `data/manual.json` with
   a `source` note saying where the coordinate came from.

3. Rebuild and validate:

   ```sh
   node scripts/geocode.mjs
   node scripts/validate-data.mjs
   ```

4. Run the browser smoke test (below), then commit both the seed change and the
   regenerated `data/colleges.js`.

Adding a university to the Wikidata directory is not something this repository does
by hand; it comes from the Wikidata query in `scripts/build-universities.mjs`. Those
records carry `accuracy: "wikidata"` and are deliberately not presented as
campus-verified.

## How to add a verified campus contact

Campus contacts are optional and live in the same `seed.json` object. Edit the seed,
never `colleges.js`.

```json
{
  "id": "example-univ",
  "name": "Example University",
  "...": "the required fields above",
  "emergency": {
    "security": {
      "label": "Campus security control room",
      "phone": "+91 11 2345 6789",
      "email": "security@example.ac.in",
      "url": "https://example.ac.in/security",
      "hours": "24×7",
      "sourceUrl": "https://example.ac.in/security",
      "verifiedAt": "2026-11-19",
      "verificationStatus": "institution_verified"
    }
  },
  "infrastructure": {
    "gates": [{ "name": "Main gate", "note": "North side, open 24×7" }],
    "securityPosts": [{ "name": "Security post, library" }],
    "clinics": [{ "name": "Campus health centre" }],
    "assemblyPoints": [{ "name": "Assembly point A" }]
  }
}
```

Recognised `emergency` slots: `security`, `campusClinic`, `ambulance`,
`fireControl`, `womenCell`, `antiRagging`, `counsellor`, `reporting`,
`officialDirectory`. Recognised `infrastructure` arrays include `gates`,
`securityPosts`, `clinics`, `ambulanceBays`, `aedLocations`, `fireEquipment`,
`assemblyPoints`, `accessibleEntrances`, `hostels` and `safeStaffedBuildings`, plus
`evacuationMapUrl` and `disasterPlanUrl`.

Then rebuild and check:

```sh
node scripts/geocode.mjs --build
node scripts/geocode.mjs --build --links   # optional: confirm every profile URL answers
node scripts/validate-data.mjs
```

### Required source and verification metadata

Every contact that shows a phone, email or URL **must** carry:

| Field | Requirement |
| --- | --- |
| `label` | What the contact is, in plain words. |
| `phone` | Only a number that was actually published. Leave it empty if unknown — never guess. |
| `sourceUrl` | The `http(s)` page where the number was read. Required whenever a phone or email is present; `javascript:` and other schemes are rejected. |
| `verifiedAt` | ISO date (`YYYY-MM-DD`) of the check that matched that page. Required whenever a phone or email is present. |
| `verificationStatus` | One of `institution_verified`, `official_website`, `community_submitted`, `needs_review`. |

Rules enforced by `lib/campus-profile.js` and the validator, not just documented:

- `institution_verified` is **downgraded** unless both `sourceUrl` and `verifiedAt`
  exist.
- Only `institution_verified` and `official_website` numbers are dialled in one tap.
  Community and unreviewed numbers are shown as text with a warning so they cannot
  be dialled blindly.
- Only `http(s)` URLs survive; empty phones stay empty; nothing is invented.
- `profileExample: true` marks demo data. It is never shown as real campus
  information and is excluded from "institution verified" counts.

## Privacy rules for location

- **Nothing is requested until the user acts.** There is no geolocation call on
  load; the page starts on the campus pin. The report page keeps its location
  checkbox off until the user ticks it, and even then only reveals a button.
- **Coordinates live in memory.** A GPS fix is never written to `localStorage`,
  `sessionStorage`, IndexedDB, the service worker cache or any server. Reloading
  loses it.
- **Only the campus id and display preferences are stored**: `campussos.campus` and
  `campussos.display` in `localStorage`, both readable and clearable by the user.
- **Nearby answers are cached per tab** in `sessionStorage`; they contain public OSM
  data, not the user's position.
- **Copy and share are user-initiated.** The page prepares text and hands it to the
  browser; it does not send it. Share sheets and messaging apps may keep their own
  copies, and Campus SOS cannot delete those.
- **The service worker never caches API responses or personal data.** Live API
  answers are always fetched fresh.
- **No accounts, cookies, analytics or third-party scripts beyond the listed
  providers.** Emergency numbers are plain links; opening the page does not place a
  call.

## Emergency disclaimer

Campus SOS is an informational directory, not an emergency service.

- **In immediate danger, call 112.**
- The site **does not dispatch responders**, alert police or campus security, or
  confirm that anyone received a message.
- Copying or sharing a location **does not summon help**. Only a call or a message
  the user actually sends can do that.
- Phone numbers, hours and locations can change without notice. A listed number may
  be wrong, busy or disconnected.
- Nearby services are public OpenStreetMap records, not a live availability feed,
  and are **not campus-verified**.
- Generic safety steps are not a substitute for instructions from responders, campus
  authorities or a qualified professional.
- **Follow official campus and emergency-responder instructions.** If they conflict
  with anything here, follow them.

## Offline limitations

The service worker precaches the page shell, styles, scripts, campus data and icons.
That keeps helplines, the campus card, the desk numbers, the emergency dialog and
saved contact details working without a connection.

It does not provide:

- **Live nearby services or weather** — both need the network and say so.
- **An interactive map** — Leaflet and OSM tiles are third-party and deliberately not
  precached, so an offline load shows the campus coordinates instead.
- **Fresh data** — the offline copy is whatever was cached at the last successful
  load; the network bar reports when it was saved.
- **Reports or sharing** — the page can prepare text, but sending needs the user's
  own app and connection.
- **An offline fallback for a page that was never cached** — `offline.html` appears
  instead.

Service workers require a secure context (`https://`, `localhost` or `127.0.0.1`)
and iOS 15.5+ for `inert`-based focus handling. Private browsing may block storage,
in which case the site still works but does not remember the campus or preferences.

## Map and data attribution

- **Map data and tiles:** © [OpenStreetMap](https://www.openstreetmap.org/copyright)
  contributors, available under the Open Database Licence (ODbL). Tiles are served
  by the OpenStreetMap Foundation under its tile usage policy.
- **Nearby queries:** [Overpass API](https://overpass-api.de/) mirrors and
  [Nominatim](https://nominatim.org/), both using OpenStreetMap data, under their
  public usage policies.
- **Weather:** [Open-Meteo](https://open-meteo.com/), CC BY 4.0.
- **University directory:** [Wikidata](https://www.wikidata.org/), CC0.
- **Map library:** [Leaflet](https://leafletjs.com/) 1.9.4, BSD-2-Clause.
- **Typefaces:** Archivo Black, Space Grotesk and JetBrains Mono via Google Fonts,
  under the SIL Open Font Licence.

The dashboard footer repeats the OpenStreetMap and Open-Meteo credits, and each
nearby card links back to its OSM object and names its source.

## Testing checklist

```sh
node --test scripts/test-nearby.mjs scripts/test-campus-profile.mjs scripts/test-location.mjs
node scripts/test-discreet.mjs
node scripts/test-smoke.mjs
node scripts/validate-data.mjs
```

| Check | What it proves |
| --- | --- |
| `test-nearby.mjs` | Radius, dedupe, distance maths, fallback ordering, deadline budget and error wording. |
| `test-campus-profile.mjs` | Contact normalisation, downgrade rules, one-tap eligibility, report text. |
| `test-location.mjs` | Coordinate formatting, Plus Codes, map links and permission error mapping. |
| `test-discreet.mjs` | Quiet-exit page in headless Chromium with fake location and share APIs; nothing is sent. |
| `test-smoke.mjs` | 54 assertions in headless Chrome: first load, campus select and persistence, filters, marker updates, weather and nearby success/failure, Nominatim fallback, GPS states, clipboard/share fallbacks, dialog keyboard trap, reduced motion, 320/375/desktop widths, landmarks, `tel:` links, offline reload and console cleanliness. All provider answers are mocked, so a failure means the page broke, not that an API was slow. |
| `validate-data.mjs` | Dataset integrity as described above. |

The harness serves the site on a random loopback port and uses the system Chrome;
set `CHROME_PATH` to point at another Chrome or Chromium build. Provider requests are
intercepted. Leaflet is the only real network fetch, and its absence only downgrades
pin assertions to `SKIP`.

The manual companion is [docs/SMOKE-TEST.md](docs/SMOKE-TEST.md): real permission
prompts, native share sheets, screen-reader output, iOS and Firefox behaviour, and
the `?gpsTest=good|moderate|low|denied|unavailable|timeout` hook. The harness asserts
"more than 100 campuses and at least 25 states", not the exact counts, so update it
if the sticker count is meant to be pinned.

Before a release, also confirm in a real browser: 112 and 108 are reachable on every
page, no console errors, one unblocked live data run, and an offline reload with a
cached campus.

## Known limitations

- **No dispatch, delivery or acknowledgement.** Nothing on the site can confirm that
  help is coming.
- **Third-party data quality.** OSM records can be incomplete, stale or misplaced;
  Wikidata coordinates can point at an administrative office. The accuracy badges
  describe provenance, not correctness.
- **Public endpoints.** Overpass, Nominatim and Open-Meteo are free services with
  rate limits and occasional outages; the page degrades rather than retries
  indefinitely, and a real lookup can take up to ~18 seconds.
- **Campus-specific numbers.** Only one campus currently ships an example emergency
  profile, and it is explicitly marked as example data. The campus desk otherwise
  routes to national numbers.
- **Visual issues documented but not fixed** in
  [docs/VISUAL-REVIEW.md](docs/VISUAL-REVIEW.md): on wide screens the map stretches
  to the sidebar's height so its sticky behaviour never engages; a map popup can be
  clipped in landscape on short phones; quick-dial labels truncate at 320 px; the
  mobile nav scrolls without a visible affordance; large-text mode does not enlarge
  the emergency bar. These are known defects, not intended behaviour.
- **English-only interface**, with no RTL or translation layer.
- **No automated accessibility audit** beyond attribute checks; screen-reader
  wording and order need a manual pass.
- **No hospital capacity, ambulance availability, blood bank stock or live service
  status.** Never infer availability from a listing.
- **The sticker count** reflects the combined curated + Wikidata directory (982
  campuses, 33 states and UTs at the time of writing). The curated seed alone is 106
  campuses across 32 states and UTs. Both numbers are expected to drift as data is
  rebuilt, so prefer the live count over any figure copied into documentation.

## For university representatives: how to request updates

Campus SOS has no backend, no admin login and no inbox of its own. Corrections are
data changes, and they need a source.

1. Open **Report an issue** (`report.html`) on the deployed site.
2. Select the campus and the closest category — usually *Wrong emergency number*,
   *Wrong campus pin*, *Closed or relocated service* or *Missing safety marker*.
3. Describe the correct detail factually: which gate, desk, number or building, and
   what it should say instead. Do not include student names, medical details or
   personal phone numbers.
4. Add the **official source URL** where the correct detail is published — a campus
   security page, a notice, a directory entry, or an official PDF. Requests without a
   verifiable source cannot be marked verified.
5. Choose **Create report**, then **Open in email app** if it appears, or **Copy
   report** and send it from your official institutional address through the contact
   channel published by whoever operates this deployment.

What to expect:

- A submission is a **suggestion**, not a live edit. Nothing changes until the data
  files are updated, validated, rebuilt and redeployed.
- Contacts need `sourceUrl` and `verifiedAt` before they can show as
  *Institution verified*, and only institution or official-website numbers get
  one-tap dialling. Everything else stays visible but undialled.
- Coordinate changes should include a map link or the gate/building name; a campus
  pin should be the campus, not a city office or a satellite site.
- If you operate this deployment, make the change in `data/seed.json` (or
  `data/manual.json` for a pin), run the rebuild and validation commands above, then
  redeploy. Do not hand-edit the generated files.
- For anything urgent, **call 112**. A data request is not an emergency channel and
  will not dispatch help.

---

Built for students, by students. Not an official government or university service.
In a life-threatening emergency, dial [112](tel:112) first.
