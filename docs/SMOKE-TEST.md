# Browser smoke test — Campus SOS

A short, repeatable pass over the dashboard before a release. Two layers:

| Layer | File | Covers |
| --- | --- | --- |
| Automated | `scripts/test-smoke.mjs` | 54 assertions in headless Chrome: load, filtering, persistence, weather/nearby states, GPS states, clipboard/share fallbacks, dialog keyboard behaviour, reduced motion, three viewports, landmarks, `tel:` links, offline reload, console cleanliness |
| Manual | this document | The same journeys plus what a headless browser cannot judge: real permission prompts, native share sheets, screen reader output, iOS behaviour |

Neither layer places a call, sends a message, or requests a real GPS fix.

## Run it

```sh
node scripts/test-smoke.mjs    # exits 1 on failure
```

The harness serves the site itself on a random loopback port, launches the system
Chrome (`CHROME_PATH` overrides the default macOS path), and intercepts every provider
request. The only network it needs is the Leaflet JavaScript and CSS from unpkg; when
those fail, the pin assertions print `SKIP` instead of passing silently.

The manual checklist needs the site on a loopback origin: a `file://` page cannot
register a service worker, so S17 cannot be tested from disk.

```sh
python3 -m http.server 5173 --bind 127.0.0.1
```

## Test hooks

`app.js` accepts `?gpsTest=<state>` for deterministic GPS results. The page shows a
`GPS TEST MODE` badge; never ship a link with this parameter.

| Value | Result |
| --- | --- |
| `good` | fix at the campus, ±25 m |
| `moderate` | ~95 m away, ±120 m |
| `low` | ~500 m away, ±350 m |
| `denied` | error code 1 (permission denied) |
| `unavailable` | error code 2 |
| `timeout` | error code 3 |

Blocking a provider (Chrome DevTools → Network → right-click a request → **Block
request URL**) reproduces the failure cases without touching the code:

- `*overpass*` — all three mirrors fail, Nominatim takes over.
- `*nominatim.openstreetmap.org*` — with Overpass blocked too, the map-search fallback appears.
- `*api.open-meteo.com*` — weather chip degrades.
- `*tile.openstreetmap.org*` — map tiles go blank; pins stay.

---

## Manual checklist

Sign off each line. "Auto" means the harness asserts it; still eyeball it once per
release on a real phone.

### S01 — Initial load

1. Open `http://127.0.0.1:5173/index.html` with a cleared site-data profile.
2. Wait for the page to settle (no spinner text left in `#nearbyStatus`).

Expected: the first campus card renders with a name, state, city, pin badge and
coordinates; the hero sticker reads `INDIA · 982 CAMPUSES · 33 STATES & UTs` (the
combined curated + Wikidata directory — see `README.md`); the campus dropdown is
populated; the map shows one 🚨 pin and OSM tiles; the weather chip resolves to
`…°C … · live`; the nearby section either lists places or explains why not.
**Auto, pinned: the harness asserts exactly 982 campus options, `#campusCount`
982 and `#stateCount` 33. A data change fails it until `scripts/test-smoke.mjs`
and this line are updated in the same change.**

### S02 — No JavaScript console errors

1. Open DevTools → Console, reload, exercise S03–S10 once.

Expected: no `Uncaught`, no CSP `Refused to…`, no Leaflet warnings about missing
containers. Network-level failures you caused on purpose (`net::ERR_FAILED` for a
blocked provider) are expected and are not page errors. The harness fails on
`Runtime.exceptionThrown`, console `error()` calls and CSP violations only. **Auto.**

### S03 — Campus selection

1. Choose a different campus in the third dropdown.

Expected: card heading, city, badges, coordinates, desk heading, map pin and both
selects update together; the title becomes `<short> emergency helplines — Campus SOS`;
the nearby list and weather refresh for the new campus; a polite announcement is made
(`#a11yStatus`). Choosing a campus that the active filter excludes clears the search
and state filter rather than failing. **Partly auto (card, title, desk, storage,
nearby refresh).**

### S04 — State filtering

1. Pick a state in the second dropdown.

Expected: the campus dropdown shows only that state's options under one optgroup; the
"All states & UTs" option returns everything. Selecting a campus inside the filter
keeps the filter applied. **Auto (single-state list).**

### S05 — Search filtering

1. Type `iit`, then `bhu`, then `zzzz`.
2. Combine a search with a state filter.

Expected: matching is case-insensitive across name, short name, city and state;
options are grouped by state. No match shows a single disabled-looking option
`No campus matches that search` — never an empty box. **Auto.**

### S06 — Campus persistence

1. Select a campus, note the id (`localStorage["campussos.campus"]`).
2. Reload. Then open `support.html` and `options.html`.

Expected: the same campus is restored and selected in the dropdown after reload, and
`support.html` shows the same campus name. Clearing site data falls back to the first
campus without an error. **Auto (dashboard only).**

### S07 — Campus title update

1. Watch the tab title while changing campus.

Expected: `DU emergency helplines — Campus SOS`, `JNU …`, `IIT Delhi …`. The title
never keeps a previous campus name and never contains an em dash accident such as
`— —`. **Auto.**

### S08 — Map marker update

1. Change campus twice, zooming out once.

Expected: exactly one 🚨 campus marker, at the new coordinates; the previous campus
marker is gone (not stacked); the map recentres; non-`osm` pins also draw the dashed
1.2 km accuracy circle. Clicking the pin opens a named dialog popup with directions.
Blocking tiles leaves the pin visible on a blank background with a Leaflet attribution.
**Auto (marker identity and removal).**

### S09 — Weather loading and failure

1. Load a campus with the network available.
2. Block `*api.open-meteo.com*` and change campus again.

Expected: success shows `<emoji> <n>°C <condition> · live` with a title naming the
city. Failure shows `🌤️ Weather unavailable`, keeps the chip in place, and never
shows `NaN`, `undefined` or a stale temperature. A malformed JSON body takes the same
failure path. **Auto.**

### S10 — Nearby-service loading and failure

1. With network, select a campus.
2. Block `*overpass*` and `*nominatim.openstreetmap.org*`, then select a fresh campus.

Expected success: status `Live result · OpenStreetMap · fetched just now`, cards with
type, straight-line distance, source, `Road route unavailable`, and "not campus-verified".
Expected total failure: status `Search result · map links · live data unavailable`,
a `Live nearby services could not load` paragraph, 112/108 call buttons, four
"Open in Maps" search cards, and an enabled **Retry live search**. No blank section
and no fake distances. **Auto.**

### S11 — All Overpass mirrors failing

1. Block `*overpass*` only.

Expected: the page tries all three mirrors, then either shows the Nominatim fallback
or the map-search fallback — never a permanent "scanning" state. With a cached answer
from earlier in the tab it shows that answer labelled `Cached result … live refresh failed`
instead of an error. The retry button is enabled when it finishes. **Auto.**

### S12 — Nominatim fallback

1. Block `*overpass*`, leave Nominatim available, select a fresh campus.

Expected: status `Fallback result · Nominatim search`, cards labelled `Fallback result`,
source line `Source: OpenStreetMap · Nominatim search`. Distances are still
straight-line and the three sequential requests keep the 400 ms gap. A Nominatim answer
with no usable rows still counts as answered: the page says no mapped places were
found rather than claiming every source failed. **Auto.**

### S13 — Geolocation allowed

1. Click **Get my location** and allow the prompt (or open `?gpsTest=good`).

Expected: button returns to `📍 Get my location`; status starts `Live GPS fix · you are
… from <short>` and ends `Kept in this tab only.`; a 🧍 pin with an accuracy ring
appears; `#locDetails` shows latitude, longitude, `±25 m`, a Plus Code and both map
links; copying and sharing are enabled. The position is not written to storage —
reloading loses it. **Auto (via the test hook); confirm the real prompt once manually.**

### S14 — Geolocation denied

1. Deny the permission prompt (or `?gpsTest=denied`).

Expected: status `Location permission was denied. You can use the campus location or
enter a landmark manually.`; no 🧍 pin; the campus pin is used; copy/share stay enabled
for the campus pin; the button is not disabled, so a retry is possible. A timeout or
unavailable device gets its own wording. **Auto.**

### S15 — Clipboard unavailable

1. In DevTools run `Object.defineProperty(navigator, "clipboard", {value: undefined}); document.execCommand = () => false;`
2. Click **Copy location**, then **Copy emergency message**.

Expected: the `Copy this text by hand` box opens with the full text already selected,
a toast says copying was blocked, and **Close** hides it. The text contains the campus
name, coordinates and a map link. No unhandled promise rejection. **Auto.**

### S16 — Web Share unavailable

1. Run `Object.defineProperty(navigator, "share", {value: undefined})`.
2. Click **Share location**, then the 📍 Share button in the mobile bar.

Expected: no error dialog. The page falls back to copying the message (toast
`Sharing not supported here — message copied`) or, if copying is also blocked, opens
the manual copy box. A cancelled native share sheet (`AbortError`) is silent. The 112
call is never gated on sharing. **Auto (no-share path).**

### S17 — Offline mode

1. Load the page once and wait for the service worker to take control
   (Application → Service Workers shows `activated and is running`).
2. DevTools → Network → **Offline**, then reload.

Expected: the page still loads from cache; the network bar reads
`Offline — showing the saved copy saved <date> IST. Live nearby services and weather are unavailable.`;
weather shows `🌤️ Weather unavailable offline`; nearby shows the offline explanation
with 112/108; campus card, desk numbers and `tel:` links all work; **Copy location**
still produces text; the map shows the coordinate sentence instead of an interactive
map (Leaflet is third-party and deliberately not precached). Reconnecting changes the
bar to `Back online. Live nearby services and weather can load again.` with a
**Refresh live data** button (and a toast, `Back online — tap Refresh live data`);
that button reloads weather and nearby. Live API answers are never served from cache.
**Auto.**

### S18 — Emergency decision flow

1. Click **I need help now**.
2. Choose each of the eight categories in turn; in one, press **Back**.
3. Repeat with the keyboard only.

Expected: the dialog opens with focus on the dialog, eight labelled categories; choosing
one shows the hint, one primary `tel:` button, an optional alternative number, and a
`112` safety link for non-112 categories; **Back** returns to the list with focus on the
category chosen. Every step is one tap — no form, no confirmation, no location request.
Text stays readable at 320 px. **Auto.**

### S19 — Modal keyboard navigation

1. Open the dialog; press Tab repeatedly; then Shift+Tab from the first control.

Expected: focus cycles within the dialog and never reaches the page behind it (the
regions behind are `inert`); Shift+Tab from the first wraps to the last; the
close button is reachable; focus is visible (outline, not colour alone). Closing
returns focus to **I need help now**. The map popups also take focus when opened and
are named dialogs, with Tab escaping only after closing. **Auto (dialog only).**

### S20 — Escape-to-close

1. Open the dialog, press Escape. Open a map popup, press Escape.

Expected: the dialog closes, `aria-expanded`/`hidden` agree, page scroll is restored,
and focus returns to the trigger. Escape in a popup closes only that popup and returns
focus to its pin. Escape also closes the Display panel. No `keydown` leaks: pressing
Escape twice does not close anything else. **Auto (dialog); popups manual.**

### S21 — Reduced motion

1. Enable the OS setting (macOS: Reduce motion; Windows: Animation effects off) or
   emulate it in DevTools → Rendering → **Emulate CSS prefers-reduced-motion**.
2. Also try **Display → Calm mode**.

Expected: the ticker stops, orbs and grain are hidden/static, transitions collapse to
0.001 ms, smooth scrolling is disabled, and call buttons remain visible and animated
free. Calm mode additionally strips decorative motion while a scenario panel is open.
Nothing becomes invisible or unfocusable. **Auto (media query only; Calm mode manual).**

### S22 — 320 px viewport

1. Responsive mode at 320 × 640, or a 320 px phone.

Expected: no horizontal scrolling (`scrollWidth <= 320`); controls stack; the mobile
emergency bar or desktop shortcut is reachable; the quick-dial buttons, campus select,
map and dialog all fit; long campus names wrap rather than clip; text stays at body
size, not shrunk below 12 px. **Auto (overflow and call-action visibility only).**

### S23 — 375 px viewport

1. 375 × 812 (iPhone-class).

Expected: as S22, with the two-column quick dial/tiles where the layout allows it;
no element overlaps the sticky top bar; the sheet's close button clears the notch area.
**Auto (overflow only).**

### S24 — Desktop viewport

1. 1280 × 800 and 1440 × 900.

Expected: map and side panels sit side by side; the 112 desktop shortcut is muted while
the hero dial is visible and returns when scrolled past; nothing stretches wider than
the content column; hover states are visible; the page does not require a scroll to
reach 112. **Auto (overflow only at 1280).**

### S25 — Screen-reader landmark labels

1. With VoiceOver (⌘F5) or NVDA, use the landmarks/rotor list and tab through the page.

Expected: one `h1`; `main`, `header`, `footer`, `nav` announced as **Sections**;
aria-labels on the quick dial group, map (`Live campus map`), desk, nearby filters,
emergency bar (`Emergency actions`), and the dialog (`I need help now`). Live updates
are announced once through the polite status regions, not on every render. Decorative
emoji are silent (`aria-hidden`). Map markers announce as `<name> — open details` and
zoom controls as `Zoom in on the campus map`. No "button button" or unlabelled link.
**Partly auto (attributes only) — read the page with a real screen reader each release.**

### S26 — All emergency `tel:` links

1. Inspect every `a[href^="tel:"]` on `index.html`, `support.html`, `options.html`.

Expected: every href matches `tel:` plus 3–15 digits with one optional leading `+`;
no spaces, parentheses, letters or empty hrefs; 112 and 108 exist everywhere; the
`Call 112` buttons, quick dial, desk cards and mobile bar all point at the right
number for their label. The harness checks the dashboard; check the other pages by
hand. **Auto (dashboard only).**

---

## Known environment limitations

- **Headless Chrome cannot show** a native share sheet, a permission prompt, or a
  real system clipboard. `scripts/test-smoke.mjs` replaces them with stubs; the manual
  pass is the only proof for the real dialogs.
- **No screen reader** is driven by the harness. S25 is an attribute check; run
  VoiceOver, NVDA or TalkBack for wording and order.
- **Third-party answers are fixtures.** The harness serves fixed Overpass/Nominatim/
  Open-Meteo bodies, so it verifies the app's handling, not today's live data. Do one
  unblocked run per release to confirm the real services still answer.
- **Leaflet is fetched from unpkg at the start of a run.** Offline or air-gapped runs
  print `SKIP` for the pin assertions rather than failing. Tiles are replaced by a 1×1
  pixel; the offline case relies on Leaflet being absent (the service worker never
  caches it), which is the production behaviour.
- **Service workers need a secure context**: `https://` or `http://localhost` /
  `127.0.0.1`. A `file://` copy, a LAN IP over plain HTTP, or a sandboxed iframe will
  not register one, so S17 cannot pass there.
- **Nearby answers are cached per tab** in `sessionStorage`; a reload keeps them, a new
  tab does not. Use a fresh campus when testing a failure state, or the cached answer
  will be shown first.
- **Real provider latency** is 3–18 s depending on mirror health; the page's deadline
  is 18 s. A manual failure test can therefore take up to ~20 s before the fallback
  appears.
- **iOS Safari**: `tel:` opens a confirmation sheet; `inert` needs iOS 15.5+; there is
  no `navigator.clipboard` outside a user gesture, so the manual copy box is the normal
  path. **Firefox** may lack `navigator.share` on desktop, which is the S16 path.
- **Console cleanliness** excludes network-level entries: blocking a provider
  deliberately produces `net::ERR_FAILED` noise. Only uncaught exceptions, page
  `console.error` output and CSP violations count as failures.
- **`?gpsTest` is a development hook** and adds a visible badge; it is not part of the
  production UI and must not appear in a release link.

## Record

| Date | Build | Browser / OS | Auto | Manual | Notes |
| --- | --- | --- | --- | --- | --- |
| 2026-11-19 | local | Chrome 157 / macOS | 54/54 | — | harness reviewed and trimmed |
