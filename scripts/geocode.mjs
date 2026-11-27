// Verifies campus coordinates against OpenStreetMap and writes data/colleges.js.
// Primary source: Photon (photon.komoot.io, OSM-based). Fallback: Nominatim.
// Resumable: every lookup is cached in data/.geocode-cache.json.
//   node scripts/geocode.mjs            # geocode anything not yet cached, then build colleges.js
//   node scripts/geocode.mjs --build    # rebuild colleges.js from the cache only
//   node scripts/geocode.mjs --refetch  # ignore the cache and re-check every campus
import fs from "node:fs/promises";
// Shared with the browser and the Node tests, so the generator and the UI agree
// on what a valid optional campus profile looks like.
import "../lib/campus-profile.js";

const { validateCampus } = globalThis.CampusProfile;

const UA = "CampusSOS/1.0 (campus emergency directory)";
const CACHE = new URL("../data/.geocode-cache.json", import.meta.url);
const SEED = new URL("../data/seed.json", import.meta.url);
const OUT = new URL("../data/colleges.js", import.meta.url);

const buildOnly = process.argv.includes("--build");
const refetch = process.argv.includes("--refetch");
const seed = JSON.parse(await fs.readFile(SEED, "utf8"));
const profileReports = seed.map(validateCampus).filter((r) => r.errors.length || r.warnings.length);
let manual = {};
try {
  manual = JSON.parse(await fs.readFile(new URL("../data/manual.json", import.meta.url), "utf8"));
  delete manual._comment;
} catch (_) {
  manual = {};
}

let cache = {};
if (!refetch) {
  try {
    cache = JSON.parse(await fs.readFile(CACHE, "utf8"));
  } catch (_) {
    cache = {};
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const STOP = new Set(["the", "of", "and", "for", "at", "in", "india", "campus", "main", "college", "university"]);
const nameTokens = (s) => norm(s).split(" ").filter((t) => t && !STOP.has(t));

const distKm = (a, b) => {
  const R = 6371;
  const dLat = ((b[0] - a[0]) * Math.PI) / 180;
  const dLng = ((b[1] - a[1]) * Math.PI) / 180;
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((a[0] * Math.PI) / 180) * Math.cos((b[0] * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
};

// Accept a hit only when the place name shares nearly all of the institution's
// distinctive words AND it sits close to the expected city. This rejects other
// branch campuses, similarly named universities in other states, and lookalikes.
function pick(features, entry) {
  const want = nameTokens(entry.name);
  const scored = [];
  for (const f of features) {
    const p = f.properties || {};
    const name = p.name || "";
    const have = nameTokens(name);
    let overlap = 0;
    for (const t of want) if (have.includes(t)) overlap += 1;
    const nameScore = want.length ? overlap / want.length : 0;
    const [lng, lat] = f.geometry.coordinates || [];
    if (typeof lat !== "number") continue;
    const dist = distKm([entry.lat, entry.lng], [lat, lng]);
    if (nameScore < 0.8 || dist > 45) continue;
    scored.push({ lat, lng, dist, nameScore, exact: norm(name) === norm(entry.name), name, kind: p.osm_value || p.type || "place" });
  }
  scored.sort((a, b) => b.exact - a.exact || b.nameScore - a.nameScore || a.dist - b.dist);
  const best = scored[0];
  if (!best) return null;
  return {
    lat: best.lat,
    lng: best.lng,
    accuracy: "osm",
    note: `${best.name} [${best.kind}] ${best.dist.toFixed(1)}km`,
  };
}

const keys = (entry) => [norm(entry.city).split(" ")[0], norm(entry.state).split(" ")[0]];

async function photon(entry) {
  const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(entry.q)}&limit=10&lang=en`;
  const res = await fetch(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(12000) });
  if (!res.ok) throw new Error(`photon HTTP ${res.status}`);
  const json = await res.json();
  return pick(json.features || [], entry);
}

async function nominatim(entry) {
  const url =
    "https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&countrycodes=in&q=" +
    encodeURIComponent(entry.q);
  const res = await fetch(url, {
    headers: { "User-Agent": UA, "Accept-Language": "en" },
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) throw new Error(`nominatim HTTP ${res.status}`);
  const list = await res.json();
  const wanted = keys(entry).filter((k) => k.length > 2);
  for (const hit of list) {
    const hay = norm(hit.display_name || "");
    if (wanted.some((k) => hay.includes(k))) {
      return { lat: Number(hit.lat), lng: Number(hit.lon), accuracy: "osm", note: (hit.display_name || "").slice(0, 90) };
    }
  }
  return null;
}

async function lookup(entry) {
  try {
    const hit = await photon(entry);
    if (hit) return hit;
  } catch (err) {
    console.log(`  photon failed for ${entry.short}: ${err.message}`);
  }
  try {
    const hit = await nominatim(entry);
    if (hit) return hit;
  } catch (err) {
    console.log(`  nominatim failed for ${entry.short}: ${err.message}`);
  }
  return null;
}

let queried = 0;
let verified = 0;

if (!buildOnly) {
  for (const entry of seed) {
    if (cache[entry.id]) continue;
    const hit = await lookup(entry);
    cache[entry.id] = hit || { lat: entry.lat, lng: entry.lng, accuracy: "approx", note: "no confident OSM match" };
    if (hit) verified += 1;
    queried += 1;
    await fs.writeFile(CACHE, JSON.stringify(cache, null, 2), "utf8");
    console.log(
      `${String(queried).padStart(3)}. ${hit ? "OK  " : "MISS"} ${entry.short.padEnd(18)} -> ${cache[entry.id].lat}, ${cache[entry.id].lng} | ${cache[entry.id].note}`
    );
    await sleep(350);
  }
}

const round = (n) => Math.round(n * 10000) / 10000;
// Optional blocks pass through exactly as written: nothing is generated, and an
// empty phone stays empty rather than being filled with a guess.
const optionalProfile = (c) => {
  const out = {};
  if (c.profileExample === true) out.profileExample = true;
  if (c.emergency && typeof c.emergency === "object") out.emergency = c.emergency;
  if (c.infrastructure && typeof c.infrastructure === "object") out.infrastructure = c.infrastructure;
  return out;
};

const clean = seed.map((c) => {
  const cached = cache[c.id] || { lat: c.lat, lng: c.lng, accuracy: "approx" };
  const hit = manual[c.id] ? { lat: manual[c.id].lat, lng: manual[c.id].lng, accuracy: "manual" } : cached;
  return {
    id: c.id,
    name: c.name,
    short: c.short,
    city: c.city,
    state: c.state,
    kind: c.kind,
    est: c.est,
    site: c.site,
    lat: round(hit.lat),
    lng: round(hit.lng),
    accuracy: hit.accuracy,
    ...optionalProfile(c),
  };
});

const banner = `// Auto-generated by scripts/geocode.mjs — coordinates checked against OpenStreetMap.
// Add a campus in data/seed.json, then run: node scripts/geocode.mjs
window.COLLEGES = ${JSON.stringify(clean, null, 2)};
`;
await fs.writeFile(OUT, banner, "utf8");

const states = new Set(clean.map((c) => c.state));
console.log(`\nQueried ${queried} this run · newly verified: ${verified}`);
console.log(`Wrote ${clean.length} campuses across ${states.size} states/UTs.`);
console.log(`OSM-verified: ${clean.filter((c) => c.accuracy === "osm").length}/${clean.length}`);
console.log(`Hand-checked: ${clean.filter((c) => c.accuracy === "manual").length}`);
console.log(`Approximate: ${clean.filter((c) => c.accuracy === "approx").map((c) => c.short).join(", ") || "none"}`);

if (profileReports.length) {
  console.log(`\nCampus profile notes (${profileReports.length} campus/campuses):`);
  for (const r of profileReports) {
    for (const e of r.errors) console.log(`  ERROR ${r.id}: ${e}`);
    for (const w of r.warnings) console.log(`  note  ${r.id}: ${w}`);
  }
} else {
  console.log("Campus profiles: no issues.");
}

// Opt-in: node scripts/geocode.mjs --build --links
// Follows every profile URL once and reports the ones that no longer answer.
if (process.argv.includes("--links")) {
  const urls = new Set();
  const collect = (value) => {
    if (typeof value === "string" && /^https?:\/\//i.test(value)) urls.add(value);
  };
  for (const c of seed) {
    const emergency = c.emergency || {};
    for (const key of Object.keys(emergency)) {
      collect(emergency[key] && emergency[key].url);
      collect(emergency[key] && emergency[key].sourceUrl);
    }
    const infra = c.infrastructure || {};
    collect(infra.evacuationMapUrl);
    collect(infra.disasterPlanUrl);
  }

  if (!urls.size) {
    console.log("\nLink check: no profile URLs to test.");
  } else {
    console.log(`\nLink check (${urls.size} URL(s)):`);
    for (const url of urls) {
      const probe = async (method) => {
        const res = await fetch(url, { method, redirect: "follow", headers: { "User-Agent": UA }, signal: AbortSignal.timeout(10000) });
        return res.status;
      };
      try {
        let status = await probe("HEAD");
        if (status === 405 || status === 501) status = await probe("GET"); // some servers refuse HEAD
        console.log(`  ${status >= 200 && status < 400 ? "OK  " : "DEAD"} ${status} ${url}`);
      } catch (err) {
        console.log(`  DEAD ${err.name === "TimeoutError" ? "timeout" : err.message} ${url}`);
      }
    }
  }
}
