# Visual & responsive review — Campus SOS

Date: 2026-11-19 · Build: local (`python3 -m http.server 5173`) · Chrome 157 / macOS
Status: **findings only — no site code changed.**

Viewports inspected: 320×640, 375×812, 390×844, 430×932, 768×1024, 1024×768,
1280×800, 1440×900, plus landscape 667×375 and 844×390. Also: large-text mode,
calm mode, long campus names, long hospital names, Devanagari substitution,
loading / empty / error states, map popups, emergency sheet, `tel:` and contrast
checks.

## Method and limits

Measurements are DOM geometry (`getBoundingClientRect`, `scrollWidth`), computed
styles, and WCAG relative-luminance maths against the composited background.
Screenshots were taken at 320/375/390; **the capture panel crops anything wider
than ~430 CSS px**, so 768+ layouts were reviewed numerically, not visually.

Not verifiable here: real touch input, native `<select>` pickers, share sheets,
screen readers, OS text scaling, OS reduced-motion, offline reload (needs
network emulation), and IntersectionObserver callbacks — a fresh observer never
fired in this environment, so the desktop 112 shortcut's mute/unmute could not be
judged either way.

## Headline numbers

| Viewport | Page overflow | Map | Fixed emergency bar | Notes |
| --- | --- | --- | --- | --- |
| 320 | none (`scrollWidth` 320) | 260×420 | 320×95, body pad 100 | labels clip, nav scrolls |
| 375 | none | 315×420 | 375×80 | nav 611 wide in 343 |
| 390 | none | 330×420 | 390×80 | nav 611 in 358 |
| 430 | none | 368×420 | 430×80 | nav 611 in 396 |
| 768 | none | 679×520 | hidden; desktop pill 97×44 | controls 3 columns |
| 1024 | none | 524×**1186** | hidden | dash 376 + 552; sticky top 132 |
| 1280 | none | 780×**1212** | hidden | mapcard 808×1336 |
| 1440 | none | 780×**1212** | hidden | dash max-width 1200 |
| 667×375 L | none | 586×420 | 667×80 | popup clipped, see V3 |
| 844×390 L | none | 748×520 | hidden | sheet 560×335 |

No horizontal page overflow at any width. That part is solid.

## 1. Visual defects

### V1 — Desktop map is as tall as the sidebar (all widths ≥ 980)
`@media (min-width: 980px) { #map { height: 100%; min-height: 560px } }` runs
inside a stretched grid row, so the map inherits the left column's height:

- 1024×768 → map **1186 px**, map card 1336 px
- 1280×800 → map **1212 px**, map card 1336 px
- 1440×900 → map **1212 px**, map card 1336 px

Consequences: the map is 1.5 viewports tall, tile requests multiply, and the
map's own sticky positioning can never engage — measured map card `top: -189px`
at `scrollY 1500` while `top: 84px` was expected. The intended "map stays while
you read the left column" behaviour is the opposite of what happens.

Root cause is the `height: 100%` chain: `.mapcard { height: 100% }` →
`#map { height: 100% }` inside `.dash__map`, which is itself sized to the grid
row. A sticky child that equals its containing block has zero travel.

### V2 — Quick-dial labels are clipped at 320 px
`.qdial__label` content box is **48 px** wide on the secondary cards; the string
"AMBULANCE" needs **82 px**, so 34 px is cut ("AMBULAN"), and "WOMEN'S
HELPLINE" loses "HELPLINE". Confirmed numerically and in
`docs/review/320-qdial.png`. The 112 card is unaffected because it spans all
six columns.

### V3 — Map popup is clipped and its close button is unreachable in landscape
At 667×375 (iPhone SE landscape), opening a hospital pin produces a 221 px tall
popup whose top edge is at **y = -14** while `#map` starts at y = 140, i.e. the
popup is painted **154 px above the map** and clipped by `#map { overflow:hidden }`.
The 44 px close button sits at y -14…30 — entirely off-screen. `elementFromPoint`
at its centre returns `header.topbar`, so it cannot be clicked. Only 67 px of the
popup is visible.

Precondition: the map is 420 px tall in a 375 px viewport. Portrait 390×844 does
**not** reproduce (popup fully inside the map, close button hit-testable), so
this is landscape-specific.

### V4 — The sticker counts the combined directory, and the harness now pins it
The live page renders **“INDIA · 982 CAMPUSES · 33 STATES & UTs”**
(`#campusCount` = `COLLEGES.length` = 106 curated + 876 Wikidata = 982 unique;
`#stateCount` = 33). `README.md` and `docs/SMOKE-TEST.md` S01 state the same
982/33 sticker and explain that the curated seed alone is 106 campuses across 32
states and UTs, so the page and both documents agree. `scripts/test-smoke.mjs`
now pins the exact numbers instead of flooring them: the campus option count, the
hero campus count and the hero state count must all equal their pinned values, so
a data refresh — or a regression back to the curated 106/32 list — fails the run
until the harness and the documents are updated together.

At 320 px the sticker wraps to two lines (290×69); in large-text mode it grows to
**292×129** (four lines). Nothing overflows, but the rotated sticker with its
offset shadow looks broken at that size.

### V5 — Emergency-bar subtitle always ellipsizes; label wraps at 320
`.sosbar__calltext em` needs 149 px but receives 65 px at 320, 120 px at 375,
135 px at 390, 126 px at 320 large-text. Every phone shows
"Police · Fire · Ambulance …" (deliberate `text-overflow: ellipsis`), and at 320
"CALL EMERGENCY" wraps onto two lines. Visible in `docs/review/320-qdial.png`.

### V6 — Nav becomes an unmarked horizontal scroller below 1150 px
`.nav` is 611 px wide inside a 343–396 px row at 320–430 px, so the last two
destinations ("Report an issue", "Contact options") sit off-screen. There is no
fade, chevron or scrollbar hint on mobile (the scrollbar is thin/auto-hidden),
and the newline comment in the CSS claims every option "stays reachable without
a separate menu" — reachable only if the user thinks to swipe a nav bar.

### V7 — Map height is unrelated to the viewport
420 px (< 700), 520 px (700–979), 1186–1212 px (≥ 980). At 320 the map is
taller than it is wide (260×420); in landscape it is taller than the screen
(586×420 in a 375 px viewport), which is what triggers V3.

## 2. Usability risks

### U1 — Empty-state copy contradicts the chip when filters are used
With all five type filters off (a plausible mis-tap on 44 px chips), the chip
still reads **“1 nearby · 3 km”** while the list says **“No services of that type
within 3 km. Try the national helplines above…”**. It blames geography for a
filter state and never mentions the filters, so a user can conclude no hospital
exists nearby. There is no "show all" reset.

### U2 — The fixed bar plus header leaves 439 px of content at 320
Top bar 106 px (two rows: brand row + nav row) + bottom bar 95 px = 31 % of a
640 px screen. At 320 the third select sits under the bar while scrolling
(captured in `docs/review/320-dashboard.png`). The bar is justified for
emergencies, but the header's second row doubles the cost.

### U3 — Sticky intent is defeated on desktop (V1), so the map is never visible
while the campus card or location panel is being used. On a 1280×800 laptop the
user scrolls a 1212 px map to reach the filters underneath it.

### U4 — Popup content is dense at phone widths
`.leaflet-popup-content` is 305 px wide at 12.5 px with 7 stacked lines
(distance, road caveat, hours, phone, directions, source, fetch time). Legible,
but the popup dominates a 375 px-tall landscape viewport once V3 is fixed.

## 3. Accessibility risks

### A1 — Large-text mode does not scale the emergency bar
`.a11y-large` raises body text to 20 px (`1.25rem`) and card headings to 32 px,
but the bar's `strong` stays **12 px** and its `em` **9.5 px** (measured with the
class applied). The single most important control on the page is the one that
does not respond to the setting. `.near__name`, `.desk-card__role` and
`.qdial__num` also keep fixed sizes, so scaling is uneven.

### A2 — Type floors are very small
9 px `.near__badge`, 9.5 px `.near__type`, 10 px `.qdial__flag`,
10.5 px `.field__label`, `.nearby__status`, `.mapcard__hint`, 11 px `.chip`.
Contrast is fine (below), but 9 px uppercase mono is hard to read on a phone in
daylight.

### A3 — One touch target below 44 px
`.nearby__retry` is 38 px tall. Everything else measured 44 px or more
(`.filter` 44, `.locbtn` 44, `.nav a` 44, `.near__link` 44).

### A4 — Nav overflow hides destinations from keyboard and swipe users alike
Focus can move into off-screen links (browser scrolls the row), but sighted
keyboard users get no indication that two more pages exist. VoiceOver rotor
still lists them, so this is a sighted-navigation issue rather than a
screen-reader one.

### A5 — Contrast: no failures found
Measured ratios (WCAG AA needs 4.5:1 for normal text):

| Pair | Ratio |
| --- | --- |
| `.sosbar__call` ink/lime | 17.25 |
| `.sosbar__calltext em` | 7.23 |
| `.sosbar__share` | 15.17 |
| `.livepill` / `.qdial__label` | 17.25 |
| `.near__link--call` (ink/pink) | 6.31 |
| `.near__phone` | 6.50 |
| `.section__sub` | 7.04 |
| `.hero__fine` | 7.88 |
| `.field__label` / `.near__type` | 8.81 / 8.89 |
| `.hero__sub` | 9.75 |
| `.near__badge` | 10.28 |
| `.footer__text` | 9.26 |
| `.desk-card__note` | 5.06 (worst) |

High-contrast mode was not visually inspected; its token swap is separate.

### A6 — Focus indicators are good
Global `:where(a, button, input, select, textarea, summary, [tabindex]):focus-visible`
applies a 3 px pink outline with `!important`, plus dedicated rings on dialog
buttons and map popups. No focus defect found.

### A7 — Reduced motion and calm mode are correct
`@media (prefers-reduced-motion: reduce)` collapses animation/transition to
0.001 ms and disables smooth scrolling. Calm mode measured: ticker
`display:none`, ticker track `animation-name:none`, sticker `transform:none`.
Marquee is `aria-hidden`, so it does not chatter.

## 4. Mobile-specific bugs

1. **V3 popup clipping** (landscape, 375 px-tall viewports) — highest severity:
   a popup that cannot be closed except by tapping the map.
2. **V2 quick-dial label truncation** at ≤ 380 px.
3. **V6 nav scroller** hides two destinations with no affordance.
4. **Safe-area gap**: only `.sosbar` adds `env(safe-area-inset-bottom)`; `body`
   keeps a flat `padding-bottom: 100px`. Bar height is 95 px at 320 and 97 px in
   large text, leaving 3–5 px of clearance before the home-indicator inset
   grows the bar further on notched phones.
5. **Sheet in landscape** (844×390): 560×335 sheet, content 377 px tall, so the
   last category row is cut with no visible scrollbar/cue; the close button
   stays visible at the top, which is correct.
6. **Loading state** is fine: `Checking live map data…` + `Checking live
   emergency services around <campus>…` (85 px tall at 320), no layout jump.
7. **Error state** at 320: status wraps to 33 px, retry drops to its own row,
   112/108 stay reachable; the only issue is the 38 px retry height (A3).
8. **Long names** are safe: IIEST Shibpur's 3-line heading (94 px at 320) does
   not overflow; long hospital names wrap to 67 px with `scrollWidth ==
   clientWidth`; select labels truncate with `…` by design.
9. **Hindi expansion** at 390: no overflow; hero paragraph grows to 47 px, bar
   subtitle to 126 px (still ellipsized).

## 5. Recommended changes (exact)

None applied. Suggested order: P0 = V1, V3, V2; P1 = V6, safe-area, A1, U1;
P2 = type floors, sticker, V7.

### CSS — map sizing and sticky (fixes V1, V3, V7)
```css
#map { height: clamp(320px, 52vh, 460px); }

@media (min-width: 700px) {
  #map { height: clamp(380px, 58vh, 520px); }
}

@media (min-width: 980px) {
  #map { height: min(70vh, 640px); min-height: 0; }
  .mapcard { height: auto; top: 96px; }
}

@media (max-height: 500px) {
  #map { height: calc(100vh - 190px); min-height: 220px; }
}

.leaflet-popup-content { max-width: min(260px, 78vw); }
```
Then `.mapcard { position: sticky }` regains travel because the card is shorter
than the grid row. If the sidebar-height look is intentional, replace the sticky
rule entirely instead of leaving it inert.

### JS — popup auto-pan (fixes V3 even before CSS lands)
In `bindMapPopup` (`app.js`):
```js
marker.bindPopup(html, {
  maxWidth: 270,
  autoPanPadding: [18, 18],
  autoPanPaddingTopLeft: [16, 150],   // clears the sticky header
  autoPanPaddingBottomRight: [16, 120],
});
```

### CSS — quick dial at very small widths (fixes V2)
```css
@media (max-width: 379.98px) {
  .qdial { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .qdial__btn--primary { grid-column: span 2; }
  .qdial__btn:not(.qdial__btn--primary) { grid-column: span 1; }
  .qdial__num { font-size: 24px; }
  .qdial__label { font-size: 11px; letter-spacing: 0.03em; }
}
```

### CSS — bar clearance and large text (fixes safe area, A1)
```css
@media (max-width: 699.98px) {
  body { padding-bottom: calc(112px + env(safe-area-inset-bottom)); }
  body.sos-minimized { padding-bottom: env(safe-area-inset-bottom); }
}

html.a11y-large .sosbar__calltext strong { font-size: 1rem; }
html.a11y-large .sosbar__calltext em { font-size: 0.85rem; }

.sosbar__calltext strong { white-space: nowrap; }
```

### CSS — nav affordance (fixes V6)
```css
@media (max-width: 1149.98px) {
  .nav {
    mask-image: linear-gradient(90deg, #000 0, #000 calc(100% - 28px), transparent 100%);
    padding-right: 28px;
  }
}
```
The fade must not clip the focus outline permanently; if that is unacceptable,
swap the two secondary links into a `More` disclosure below 700 px instead.

### CSS — type floors and touch target (fixes A2, A3)
```css
.near__badge { font-size: 10px; }
.near__type { font-size: 10px; }
.nearby__retry { min-height: 44px; }
```

### CSS — sticker (fixes the 320/large-text wrap)
```css
.sticker { font-size: clamp(10px, 3vw, 11.5px); letter-spacing: 0.06em; }
```

### HTML / content
1. **Sticker count.** The page, `README.md` and `docs/SMOKE-TEST.md` S01 agree on
   the combined directory (`INDIA · 982 CAMPUSES · 33 STATES & UTs`; the curated
   seed alone is 106 campuses across 32 states and UTs, documented as such).
   `scripts/test-smoke.mjs` pins those numbers, so a data refresh must update the
   harness and both documents in the same change. If the curated list is preferred
   on the sticker instead, change `#campusCount` / `#stateCount` in `app.js` and
   update the harness, `README.md` and S01 together.
2. **Emergency bar.** Replace the subtitle with `Police · Fire · Ambulance`
   (short enough to survive 65 px? — no: 65 px still truncates; either drop the
   subtitle under 360 px or let it wrap with the bar growing).
3. **Empty state.** In `renderNearby`, when `state.services.length > 0` and every
   type filter is off, say so explicitly, e.g. “All service types are hidden.
   Turn a filter back on to see the N places found.” (and keep the 112/108
   links). Current copy implies nothing exists within 3 km.

## Reproduce

```sh
python3 -m http.server 5173 --bind 127.0.0.1
```

Screenshots kept in `docs/review/` (320 quick dial, 320 dashboard, 375 and 390
hero). Measure again with the same expressions used here if the CSS changes:
`#map` / `.mapcard` heights at 1024–1440, `.qdial__label` `scrollWidth` at 320,
and popup `getBoundingClientRect()` vs `#map` at 667×375.
