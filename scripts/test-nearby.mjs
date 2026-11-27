// Nearby-service tests. Run with: node --test scripts/test-nearby.mjs
// No framework, no npm install — node:test and node:assert are built in.
// Everything runs offline: no Overpass, no Nominatim, no browser.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const SOURCE = readFileSync(new URL("../lib/nearby-core.js", import.meta.url), "utf8");
const APP_SOURCE = readFileSync(new URL("../app.js", import.meta.url), "utf8");
// A genuine Overpass answer, recorded from a real instance:
// POST https://overpass.osm.ch/api/interpreter
// data=[out:json][timeout:25];(nwr(around:1500,47.3769,8.5417)["amenity"~"^(hospital|clinic|police|pharmacy|fire_station)$"];);out center 12;
// Map data © OpenStreetMap contributors, ODbL.
const OVERPASS_FIXTURE = JSON.parse(readFileSync(new URL("./fixtures/overpass-real.json", import.meta.url), "utf8"));

// The core module is browser code: it is loaded into a sandbox with the globals a
// page provides. `noSignalAny` reproduces browsers that have AbortSignal.timeout
// but not AbortSignal.any (Safari 16), which must still abort correctly.
function loadCore({ noSignalAny = false } = {}) {
  const sandbox = {
    window: {},
    setTimeout,
    clearTimeout,
    URL,
    AbortController,
    AbortSignal,
    DOMException,
  };
  if (noSignalAny) sandbox.AbortSignal = { timeout: AbortSignal.timeout.bind(AbortSignal) };
  vm.createContext(sandbox);
  vm.runInContext(SOURCE, sandbox);
  return sandbox.window.CampusNearbyCore;
}

const Core = loadCore();
const FallbackCore = loadCore({ noSignalAny: true });

const CAMPUS = { id: "test", name: "Test Institute of Technology", short: "Test", city: "Delhi", lat: 28.545, lng: 77.1926 };
// 0.001° of latitude is ~111 m, which is the scale the dedupe rules use.
const north = (metres) => CAMPUS.lat + metres / 111_195;

function place(overrides = {}) {
  return Core.buildCandidate({
    name: "City Hospital",
    type: "hospital",
    lat: north(220),
    lng: CAMPUS.lng,
    phone: "+91 11 2345 6789",
    hours: "24/7",
    source: "overpass",
    campus: CAMPUS,
    ...overrides,
  });
}

function memoryStorage() {
  const map = new Map();
  return {
    map,
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
  };
}

/* ------------------------------------------------------------- validators */

test("Phone: only dialable numbers survive, and a semicolon list keeps its first entry", () => {
  assert.equal(Core.sanitizePhone("+91 11 2345 6789"), "+911123456789");
  assert.equal(Core.sanitizePhone("011-2345-6789; 011-9999-9999"), "01123456789");
  assert.equal(Core.sanitizePhone("tel:+911123456789"), "+911123456789");
  assert.equal(Core.sanitizePhone("108"), "108");
  assert.equal(Core.sanitizePhone(""), "");
  assert.equal(Core.sanitizePhone(null), "");
  assert.equal(Core.sanitizePhone(undefined), "");
  assert.equal(Core.sanitizePhone("call the front desk"), "");
  assert.equal(Core.sanitizePhone("+91"), "", "country code alone is not dialable");
  assert.equal(Core.sanitizePhone("12345678901234567890"), "", "more than 15 digits is not a phone");
  assert.equal(Core.sanitizePhone("++911123456789"), "");
  assert.equal(Core.sanitizePhone("9".repeat(41)), "", "absurdly long input is rejected before parsing");
});

test("URL: only plain http(s) links without credentials or padding are kept", () => {
  assert.equal(Core.safeHttpUrl("https://www.openstreetmap.org/?mlat=1"), "https://www.openstreetmap.org/?mlat=1");
  assert.equal(Core.safeHttpUrl(" http://example.com/x "), "http://example.com/x");
  assert.equal(Core.safeHttpUrl("javascript:alert(1)"), "");
  assert.equal(Core.safeHttpUrl("data:text/html,<script>alert(1)</script>"), "");
  assert.equal(Core.safeHttpUrl("https://user:secret@example.com/"), "", "credentials never reach a link");
  assert.equal(Core.safeHttpUrl("not a url"), "");
  assert.equal(Core.safeHttpUrl(`https://example.com/${"a".repeat(500)}`), "");
  assert.equal(Core.safeHttpUrl(null), "");
});

test("Hours: only short printable values are shown, everything else is unknown", () => {
  assert.equal(Core.safeHours("Mo-Su 00:00-24:00"), "Mo-Su 00:00-24:00");
  assert.equal(Core.safeHours("24/7"), "24/7");
  assert.equal(Core.safeHours("Mo-Fr 09:00-17:00; PH off"), "Mo-Fr 09:00-17:00; PH off");
  assert.equal(Core.safeHours("<script>alert(1)</script>"), "");
  assert.equal(Core.safeHours(""), "");
  assert.equal(Core.safeHours(null), "");
  assert.equal(Core.safeHours("9".repeat(200)).length, 80, "values are clamped to 80 characters");
});

test("Names: control characters collapse, accents normalize, markup is left for the renderer to escape", () => {
  const candidate = place({ name: "  St. Mary's\n\nHospital\t<b>  " });
  assert.equal(candidate.name, "St. Mary's Hospital <b>");
  assert.equal(Core.normalizePlaceName("St. MARY'S  Hospital"), "st mary s hospital");
  assert.equal(Core.normalizePlaceName("Hôpital Général"), "hopital general");
  assert.equal(place({ name: "A" }), null, "a one-letter name is not a usable card");
  assert.equal(place({ name: null }), null);
});

test("Candidates: bad coordinates, unknown amenity types and far-away places are dropped", () => {
  assert.equal(place({ lat: 91 }), null);
  assert.equal(place({ lng: 181 }), null);
  assert.equal(place({ lat: "28.5" }), null, "coordinates must be numbers, not strings");
  assert.equal(place({ lat: undefined }), null);
  assert.equal(place({ type: "school" }), null);
  assert.equal(place({ type: "hospital;pharmacy" }), null);
  assert.equal(place({ lat: north(3600) }), null, "3.6 km is outside the search radius");
  const edge = place({ lat: north(3200) });
  assert.ok(edge, "a place just past the radius is kept: Overpass rounds its circle");
  assert.ok(edge.dist > 3 && edge.dist < Core.LIMITS.radiusKm + Core.LIMITS.slackKm);
});

/* ---------------------------------------------------------------- dedupe */

test("Dedupe: same name close by collapses, same name far apart does not", () => {
  const list = [];
  assert.equal(Core.addCandidate(list, place({ name: "City Hospital", lat: north(100) })), true);
  assert.equal(Core.addCandidate(list, place({ name: "city   hospital", lat: north(300) })), false, "200 m apart, same name");
  assert.equal(Core.addCandidate(list, place({ name: "City Hospital", lat: north(500) })), true, "400 m apart is a different site");
  assert.equal(list.length, 2);
});

test("Dedupe: different names at almost the same coordinates collapse", () => {
  const list = [];
  assert.equal(Core.addCandidate(list, place({ name: "City Hospital", lat: north(100) })), true);
  assert.equal(Core.addCandidate(list, place({ name: "District Hospital", lat: north(140) })), false);
  assert.equal(Core.addCandidate(list, place({ name: "District Hospital", lat: north(260) })), true, "160 m apart is not the same building");
  assert.equal(list.length, 2);
});

test("Dedupe: a hospital and a pharmacy on the same spot are both kept", () => {
  const list = [];
  assert.equal(Core.addCandidate(list, place({ name: "City Hospital", lat: north(100) })), true);
  assert.equal(Core.addCandidate(list, place({ name: "City Hospital", type: "pharmacy", lat: north(100) })), true);
  assert.equal(list.length, 2);
});

/* ------------------------------------------------------------ Overpass map */

const element = (overrides = {}) => ({
  type: "node",
  id: 1,
  lat: north(200),
  lon: CAMPUS.lng,
  tags: { amenity: "hospital", name: "City Hospital" },
  ...overrides,
});

test("Overpass payload: unexpected shapes are reported so the next mirror is tried", () => {
  assert.equal(Core.normalizeOverpassPayload(null, CAMPUS), null);
  assert.equal(Core.normalizeOverpassPayload("<html>", CAMPUS), null);
  assert.equal(Core.normalizeOverpassPayload({}, CAMPUS), null);
  assert.equal(Core.normalizeOverpassPayload({ elements: "nope" }, CAMPUS), null);
  assert.equal(Core.normalizeOverpassPayload({ elements: [], remark: "runtime error: Query timed out" }, CAMPUS), null);
});

test("Overpass payload: an empty answer is a valid 'nothing mapped here' result", () => {
  assert.equal(Core.normalizeOverpassPayload({ elements: [] }, CAMPUS).length, 0);
});

test("Overpass payload: noise is dropped, duplicates merged, results sorted by distance", () => {
  const payload = {
    elements: [
      element({ id: 1, lat: north(1500), tags: { amenity: "pharmacy", name: "Far Pharmacy" } }),
      element({ id: 2, lat: north(200), tags: { amenity: "hospital", name: "City Hospital", phone: "n/a", opening_hours: "<b>" } }),
      element({ id: 3, lat: north(210), tags: { amenity: "hospital", name: "city hospital" } }),
      element({ id: 4, lat: north(300), tags: { amenity: "school", name: "Not a service" } }),
      element({ id: 5, lat: undefined, lon: undefined, tags: { amenity: "clinic", name: "No Coordinates Clinic" } }),
      element({ id: 6, lat: north(5000), tags: { amenity: "clinic", name: "Out of Range Clinic" } }),
      null,
      "junk",
    ],
    remark: "",
  };
  const list = Core.normalizeOverpassPayload(payload, CAMPUS);
  assert.deepEqual(
    [...list].map((s) => s.name),
    ["City Hospital", "Far Pharmacy"]
  );
  assert.equal(list[0].phone, "", "a value that is not dialable becomes no number");
  assert.equal(list[0].hours, "", "markup never becomes an opening-hours badge");
  assert.ok(list[0].dist < list[1].dist);
});

test("Real Overpass response: parsed, deduped and sanitized with no invented fields", () => {
  const zurich = { lat: 47.3769, lng: 8.5417 };
  const list = Core.normalizeOverpassPayload(OVERPASS_FIXTURE, zurich);

  assert.equal(OVERPASS_FIXTURE.elements.length, 12);
  assert.equal(list.length, 11, "the two nodes for Dr. Andres Apotheke Stadelhofen collapse into one card");
  assert.ok([...list].every((s) => Core.isAmenityType(s.type)));
  assert.ok([...list].every((s) => s.name.length >= 2), "every real name survives");
  assert.ok([...list].every((s) => s.dist > 0 && s.dist <= Core.LIMITS.radiusKm + Core.LIMITS.slackKm));
  assert.deepEqual(
    [...list].map((s) => s.dist),
    [...list].map((s) => s.dist).sort((a, b) => a - b),
    "nearest first"
  );

  const bellevue = list.find((s) => s.name === "Bellevue Apotheke");
  assert.equal(bellevue.phone, "+41442666222", "a real +41 number is kept in dialable form");
  assert.equal(bellevue.hours, "24/7");

  const odeon = list.find((s) => s.name === "Odeon Apotheke");
  assert.equal(odeon.phone, "", "a record with no phone tag gets no number");
  assert.equal(odeon.hours, "Mo-Su 08:00-20:00");

  const police = list.find((s) => s.type === "police");
  assert.ok(police, "the real police record is kept");
  assert.equal(police.hours, "24/7");

  const withComplexHours = list.find((s) => /Su,PH off/.test(s.hours));
  assert.ok(withComplexHours, "real Swiss opening_hours survive the validator");
});

test("Overpass payload: a larger answer is trimmed to the result limit", () => {
  const elements = Array.from({ length: 40 }, (_, i) =>
    element({ id: i, lat: north(100 + i * 40), tags: { amenity: "hospital", name: `Hospital ${i}` } })
  );
  const list = Core.normalizeOverpassPayload({ elements }, CAMPUS);
  assert.equal(list.length, Core.LIMITS.maxResults);
});

test("Nominatim rows: string coordinates are accepted, display_name supplies the name", () => {
  const row = {
    lat: String(north(400)),
    lon: String(CAMPUS.lng),
    display_name: "Apex Clinic, Sector 12, Delhi, India",
    type: "clinic",
    extratags: { phone: "+91 11 4000 0000" },
  };
  const candidate = Core.normalizeNominatimRow(row, "hospital", CAMPUS);
  assert.equal(candidate.name, "Apex Clinic");
  assert.equal(candidate.type, "clinic");
  assert.equal(candidate.phone, "+911140000000");
  assert.equal(candidate.source, "nominatim");
  assert.equal(Core.normalizeNominatimRow({ lat: "x", lon: "y" }, "hospital", CAMPUS), null);
  assert.equal(Core.normalizeNominatimRow(null, "hospital", CAMPUS), null);
});

/* ----------------------------------------------------------------- cache */

test("Cache: a written entry reads back with the same services and timestamp", () => {
  const storage = memoryStorage();
  const entry = { savedAt: 1_700_000_000_000, source: "overpass", list: [place()] };
  assert.equal(Core.writeCache(storage, "campus-1", entry), true);
  assert.equal(Core.cacheKey("campus-1"), `campussos.nearby.${Core.LIMITS.cacheVersion}.campus-1`);

  const read = Core.readCache(storage, "campus-1");
  assert.equal(read.savedAt, entry.savedAt);
  assert.equal(read.source, "overpass");
  assert.equal(read.list.length, 1);
  assert.equal(read.list[0].name, "City Hospital");
});

test("Cache: entries are versioned and never leak between campuses", () => {
  const storage = memoryStorage();
  Core.writeCache(storage, "campus-1", { savedAt: Date.now(), list: [place()] });
  assert.equal(Core.readCache(storage, "campus-2"), null);
  assert.equal(Core.readCache(storage, "campus-1").list.length, 1);
  assert.match(Core.cacheKey("campus-1"), /\.v3\./);
  assert.ok(Core.cacheKey("a") !== Core.cacheKey("b"));
});

test("Cache: corrupted or edited entries are rejected instead of rendered", () => {
  const storage = memoryStorage();
  storage.setItem(Core.cacheKey("x"), "{not json");
  assert.equal(Core.readCache(storage, "x"), null);

  storage.setItem(Core.cacheKey("x"), JSON.stringify({ list: [place()] }));
  assert.equal(Core.readCache(storage, "x"), null, "no savedAt");

  storage.setItem(Core.cacheKey("x"), JSON.stringify({ savedAt: "yesterday", list: [place()] }));
  assert.equal(Core.readCache(storage, "x"), null, "savedAt must be a number");

  storage.setItem(Core.cacheKey("x"), JSON.stringify({ savedAt: Date.now(), list: "nope" }));
  assert.equal(Core.readCache(storage, "x"), null, "list must be an array");

  storage.setItem(Core.cacheKey("x"), JSON.stringify({ savedAt: Date.now(), list: [{ type: "school", name: "Nope" }] }));
  assert.equal(Core.readCache(storage, "x"), null, "an entry with nothing valid is not a cache hit");
});

test("Cache: each stored service is re-validated, so one bad row cannot spoil the rest", () => {
  const storage = memoryStorage();
  const good = place();
  const stored = {
    savedAt: Date.now(),
    source: "nominatim",
    list: [
      good,
      { ...good, name: "Fake <b>Hospital</b>", phone: "call reception", hours: "<b>always</b>" },
      { ...good, name: "Too Far", dist: 40 },
      { ...good, name: "Unknown Type", type: "school" },
      { ...good, name: "Bad Coords", lat: 999 },
      { ...good, phone: "+911140001111", hours: "24/7" },
    ],
  };
  storage.setItem(Core.cacheKey("c"), JSON.stringify(stored));
  const read = Core.readCache(storage, "c");
  assert.equal(read.source, "nominatim");
  assert.deepEqual(
    [...read.list].map((s) => s.name),
    ["City Hospital", "Fake <b>Hospital</b>", "City Hospital"],
    "far, unknown and unusable rows are dropped; the rest survive"
  );
  assert.equal(read.list[1].phone, "");
  assert.equal(read.list[1].hours, "");
  assert.equal(read.list[2].phone, "+911140001111");
  assert.equal(read.list[2].hours, "24/7");
});

test("Cache: a storage that throws (private mode, quota) degrades to no cache", () => {
  const hostile = {
    getItem() {
      throw new Error("SecurityError");
    },
    setItem() {
      throw new Error("QuotaExceededError");
    },
  };
  assert.equal(Core.readCache(hostile, "campus"), null);
  assert.equal(Core.writeCache(hostile, "campus", { savedAt: Date.now(), list: [] }), false);
});

/* ----------------------------------------------------------------- abort */

test("delay: resolves on time and rejects with AbortError when the signal aborts", async () => {
  await Core.delay(5, new AbortController().signal);

  const controller = new AbortController();
  const pending = Core.delay(5000, controller.signal);
  controller.abort();
  await assert.rejects(pending, (err) => err.name === "AbortError");

  const already = new AbortController();
  already.abort();
  await assert.rejects(Core.delay(5000, already.signal), (err) => err.name === "AbortError");
});

test("withBackoff: retries a 503 once and then succeeds", async () => {
  let attempts = 0;
  const result = await Core.withBackoff(
    async () => {
      attempts += 1;
      if (attempts === 1) throw Object.assign(new Error("overpass HTTP 503"), { status: 503 });
      return "ok";
    },
    { signal: new AbortController().signal, retries: 1, baseMs: 5 }
  );
  assert.equal(result, "ok");
  assert.equal(attempts, 2);
});

test("withBackoff: does not retry a 404, and rethrows the last error once retries run out", async () => {
  let attempts = 0;
  await assert.rejects(
    Core.withBackoff(
      async () => {
        attempts += 1;
        throw Object.assign(new Error("HTTP 404"), { status: 404 });
      },
      { signal: new AbortController().signal, retries: 3, baseMs: 1 }
    ),
    /HTTP 404/
  );
  assert.equal(attempts, 1, "a client error is not retried");

  let retries = 0;
  await assert.rejects(
    Core.withBackoff(
      async () => {
        retries += 1;
        throw new Error("network down");
      },
      { signal: new AbortController().signal, retries: 1, baseMs: 1 }
    ),
    /network down/
  );
  assert.equal(retries, 2);
});

test("withBackoff: aborting during the backoff stops the work immediately", async () => {
  const controller = new AbortController();
  let attempts = 0;
  const started = Date.now();
  const pending = Core.withBackoff(
    async () => {
      attempts += 1;
      throw Object.assign(new Error("overpass HTTP 503"), { status: 503 });
    },
    { signal: controller.signal, retries: 3, baseMs: 200 }
  );
  setTimeout(() => controller.abort(), 10);
  await assert.rejects(pending, (err) => err.name === "AbortError");
  assert.equal(attempts, 1, "no retry may start after the abort");
  assert.ok(Date.now() - started < 150, "the 200 ms backoff is cut short, not waited out");
});

test("withBackoff: a timed-out mirror is not retried, so the fallback still gets time", async () => {
  let attempts = 0;
  await assert.rejects(
    Core.withBackoff(
      async () => {
        attempts += 1;
        throw Object.assign(new Error("the request timed out"), { name: "TimeoutError" });
      },
      { signal: new AbortController().signal, retries: 2, baseMs: 1 }
    ),
    /timed out/
  );
  assert.equal(attempts, 1, "a host that timed out would only time out again");
});

test("Limits keep room for the fallback provider inside the global deadline", () => {
  assert.ok(Core.LIMITS.overpassMs < Core.LIMITS.deadlineMs, "Overpass cannot use the whole deadline");
  assert.ok(
    Core.LIMITS.deadlineMs - Core.LIMITS.overpassMs >= Core.LIMITS.nominatimMs,
    "Nominatim needs at least one full request after the Overpass slice"
  );
  assert.ok(Core.LIMITS.perMirrorMs <= Core.LIMITS.overpassMs);
});

test("Limits still describe the live map the copy promises", () => {
  assert.equal(Core.LIMITS.radiusKm, 3, "the page says 'within 3 km'");
  assert.ok(Core.LIMITS.perMirrorMs < Core.LIMITS.overpassMs);
  assert.ok(Core.LIMITS.nominatimMs < Core.LIMITS.deadlineMs);
});

test("withBackoff: an in-flight request that honours the signal is cancelled, not retried", async () => {
  const controller = new AbortController();
  let attempts = 0;
  const pending = Core.withBackoff(
    async () => {
      attempts += 1;
      await Core.delay(5000, controller.signal); // stands in for fetch honouring the signal
      return "late result";
    },
    { signal: controller.signal, retries: 2, baseMs: 1 }
  );
  setTimeout(() => controller.abort(), 10);
  await assert.rejects(pending, (err) => err.name === "AbortError");
  assert.equal(attempts, 1);
});

test("requestSignal: follows the caller's abort and its own timeout", async () => {
  const caller = new AbortController();
  const linked = Core.requestSignal(caller.signal, 5000);
  assert.equal(linked.aborted, false);
  caller.abort();
  assert.equal(linked.aborted, true, "a campus change cancels the provider request");

  const timed = Core.requestSignal(new AbortController().signal, 10);
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.equal(timed.aborted, true, "the per-provider timeout fires");
  assert.equal(timed.reason.name, "TimeoutError");
  assert.equal(Core.friendlyError(timed.reason), "The live map service did not answer before the deadline.");
});

test("requestSignal: the no-AbortSignal.any path aborts the same way", async () => {
  const caller = new AbortController();
  const linked = FallbackCore.requestSignal(caller.signal, 5000);
  caller.abort();
  assert.equal(linked.aborted, true);

  const timed = FallbackCore.requestSignal(new AbortController().signal, 10);
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.equal(timed.aborted, true);
  assert.equal(timed.reason.name, "TimeoutError");

  const late = new AbortController();
  const cancelled = FallbackCore.requestSignal(late.signal, 5000);
  late.abort();
  assert.equal(cancelled.aborted, true);
});

/* --------------------------------------------------------------- messaging */

test("Failure messages are human-readable and never claim the service is down", () => {
  assert.equal(Core.friendlyError(null), "The live map service did not answer.");
  assert.equal(Core.friendlyError(Object.assign(new Error("x"), { status: 429 })), "The live map service is rate-limiting requests right now.");
  assert.equal(Core.friendlyError(Object.assign(new Error("x"), { status: 503 })), "The live map service is temporarily unavailable.");
  assert.equal(Core.friendlyError(new Error("malformed JSON")), "The live map service returned an unreadable response.");
  assert.equal(Core.friendlyError(new Error("unexpected payload")), "The live map service returned an unreadable response.");
  assert.equal(Core.friendlyError(new Error("bite")), "The live map service could not be reached.");
  for (const err of [null, new Error("x"), { name: "TimeoutError" }]) {
    assert.doesNotMatch(Core.friendlyError(err), /\bopen\b|\bverified\b|\bendorsed\b/i);
  }
});

test("The amenity list in the core matches the one app.js renders", () => {
  const block = APP_SOURCE.match(/const AMENITY = \{([\s\S]*?)\n  \};/);
  assert.ok(block, "AMENITY block not found in app.js");
  const keys = [...block[1].matchAll(/^\s{4}(\w+): \{/gm)].map((match) => match[1]).sort();
  assert.deepEqual(keys, [...Core.AMENITY_TYPES].sort());
});
