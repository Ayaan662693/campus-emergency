// Builds data/universities.js: the wider Indian university directory, from Wikidata.
//
// The curated 106 campuses in data/seed.json stay hand-maintained and are geo-checked
// against OpenStreetMap by scripts/geocode.mjs. This script adds the rest of India's
// university system (central, state, private, deemed, technology and open universities)
// with Wikidata as the stated source. Nothing here invents a coordinate, phone number or
// website: entries without a coordinate or a resolvable state are dropped.
//
//   node scripts/build-universities.mjs            # fetch (cached) and rebuild
//   node scripts/build-universities.mjs --refresh  # ignore the cached SPARQL responses
//
// Coordinates are marked accuracy "wikidata" so the UI never calls them campus-verified.

import fs from "node:fs/promises";

const UA = "CampusSOS/1.0 (campus emergency directory)";
const ENDPOINT = "https://query.wikidata.org/sparql";
const CACHE = new URL("../data/.universities-cache.json", import.meta.url);
const SEED = new URL("../data/seed.json", import.meta.url);
const OUT = new URL("../data/universities.js", import.meta.url);

const refresh = process.argv.includes("--refresh");

const STATES = [
  "Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar", "Chhattisgarh", "Goa",
  "Gujarat", "Haryana", "Himachal Pradesh", "Jharkhand", "Karnataka", "Kerala",
  "Madhya Pradesh", "Maharashtra", "Manipur", "Meghalaya", "Mizoram", "Nagaland",
  "Odisha", "Punjab", "Rajasthan", "Sikkim", "Tamil Nadu", "Telangana", "Tripura",
  "Uttar Pradesh", "Uttarakhand", "West Bengal",
  "Andaman and Nicobar Islands", "Chandigarh",
  "Dadra and Nagar Haveli and Daman and Diu", "Delhi", "Jammu and Kashmir",
  "Ladakh", "Lakshadweep", "Puducherry",
];

const ALIASES = {
  orissa: "Odisha",
  pondicherry: "Puducherry",
  uttaranchal: "Uttarakhand",
  "nct of delhi": "Delhi",
  "national capital territory of delhi": "Delhi",
  "delhi division": "Delhi",
  "andaman & nicobar islands": "Andaman and Nicobar Islands",
  "dadra and nagar haveli": "Dadra and Nagar Haveli and Daman and Diu",
  "daman and diu": "Dadra and Nagar Haveli and Daman and Diu",
  "jammu & kashmir": "Jammu and Kashmir",
};

const norm = (value) => String(value || "").toLowerCase().replace(/[^a-z0-9&]+/g, " ").trim();
const stateLookup = new Map(STATES.map((state) => [norm(state), state]));
for (const [alias, state] of Object.entries(ALIASES)) stateLookup.set(norm(alias), state);

// University classes only. Affiliated colleges, polytechnics, seminaries, military
// academies and Bible colleges are deliberately not in this list.
const UNIVERSITY_CLASSES = [
  "Q3918", "Q7603893", "Q131389368", "Q3520135", "Q3351682", "Q1371037",
  "Q15936437", "Q902104", "Q6755402", "Q557206", "Q1916585", "Q10829188",
  "Q11057861", "Q11582604", "Q141498944", "Q3354859",
];

const CLASS_KIND = {
  "central university": "Central",
  "state public university": "State",
  "state private university": "Private",
  "deemed university": "Deemed",
  "open university": "Open",
  "university of technology": "Institute",
  "university of engineering and technology": "Institute",
  "medical university": "Medical",
  "research university": "Research",
  "private university": "Private",
};

const DETAILS_QUERY = `
SELECT ?u ?uLabel ?coord ?classLabel ?site ?inception ?placeLabel ?d1Label ?d2Label ?d3Label WHERE {
  VALUES ?class { ${UNIVERSITY_CLASSES.map((id) => `wd:${id}`).join(" ")} }
  ?u wdt:P31 ?class ; wdt:P625 ?coord ; wdt:P17 wd:Q668 .
  FILTER NOT EXISTS { ?u wdt:P576 ?d }
  OPTIONAL { ?u wdt:P856 ?site }
  OPTIONAL { ?u wdt:P571 ?inception }
  OPTIONAL { ?u wdt:P131 ?place }
  OPTIONAL { ?u wdt:P131 ?place . ?place wdt:P131 ?d1 }
  OPTIONAL { ?u wdt:P131 ?place . ?place wdt:P131 ?d1 . ?d1 wdt:P131 ?d2 }
  OPTIONAL { ?u wdt:P131 ?place . ?place wdt:P131 ?d1 . ?d1 wdt:P131 ?d2 . ?d2 wdt:P131 ?d3 }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
}`;

const ANCESTOR_QUERY = `
SELECT ?u ?aLabel WHERE {
  VALUES ?class { ${UNIVERSITY_CLASSES.map((id) => `wd:${id}`).join(" ")} }
  ?u wdt:P31 ?class ; wdt:P625 ?coord ; wdt:P17 wd:Q668 .
  FILTER NOT EXISTS { ?u wdt:P576 ?d }
  ?u wdt:P131+ ?a .
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
}`;

async function sparql(query) {
  const url = `${ENDPOINT}?${new URLSearchParams({ query })}`;
  const res = await fetch(url, {
    headers: { "User-Agent": UA, Accept: "application/sparql-results+json" },
    signal: AbortSignal.timeout(180000),
  });
  if (!res.ok) throw new Error(`Wikidata HTTP ${res.status}`);
  return res.json();
}

let cache = {};
try {
  cache = JSON.parse(await fs.readFile(CACHE, "utf8"));
} catch (_) {
  cache = {};
}
if (refresh || !cache.details || !cache.ancestors) {
  console.log("Querying Wikidata (two queries)…");
  cache = {
    fetchedAt: new Date().toISOString(),
    details: await sparql(DETAILS_QUERY),
    ancestors: await sparql(ANCESTOR_QUERY),
  };
  await fs.writeFile(CACHE, JSON.stringify(cache), "utf8");
} else {
  console.log(`Using cached Wikidata response from ${cache.fetchedAt}.`);
}

/* ------------------------------------------------------------------ parse */

const entities = new Map();
for (const row of cache.details.results.bindings) {
  const qid = row.u.value.split("/").pop();
  if (!entities.has(qid)) {
    entities.set(qid, {
      qid,
      name: "",
      lat: null,
      lng: null,
      classes: new Set(),
      sites: new Set(),
      years: new Set(),
      places: new Set(),
      labels: new Set(),
    });
  }
  const entry = entities.get(qid);
  if (row.uLabel) entry.name = row.uLabel.value;
  const point = (row.coord && row.coord.value.match(/Point\(([-\d.]+) ([-\d.]+)\)/)) || null;
  if (point) {
    entry.lng = Number(point[1]);
    entry.lat = Number(point[2]);
  }
  if (row.classLabel) entry.classes.add(row.classLabel.value);
  if (row.site) entry.sites.add(row.site.value);
  if (row.inception) entry.years.add(Number(row.inception.value.slice(0, 4)));
  for (const key of ["placeLabel", "d1Label", "d2Label", "d3Label"]) {
    if (!row[key]) continue;
    entry.labels.add(row[key].value);
    if (key === "placeLabel") entry.places.add(row[key].value);
  }
}

const ancestors = new Map();
for (const row of cache.ancestors.results.bindings) {
  const qid = row.u.value.split("/").pop();
  if (!ancestors.has(qid)) ancestors.set(qid, new Set());
  if (row.aLabel) ancestors.get(qid).add(row.aLabel.value);
}

// Comparison key for duplicate detection: expands common acronyms, drops leading
// "The", parentheticals, and generic words. "IIT (ISM) Dhanbad" and "Indian
// Institute of Technology (ISM) Dhanbad" collapse to the same key.
const ABBREVIATIONS = {
  iit: "indian institute of technology",
  nit: "national institute of technology",
  iiit: "indian institute of information technology",
  iim: "indian institute of management",
  iiser: "indian institute of science education and research",
  aiims: "all india institute of medical sciences",
  nift: "national institute of fashion technology",
};
const GENERIC = new Set(["the", "of", "and", "for", "at", "in", "university", "vishwavidyalaya", "deemed"]);
const canon = (name) =>
  String(name || "")
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/[^a-z0-9 ]+/g, " ")
    .split(/\s+/)
    .filter((word) => word && !GENERIC.has(word))
    .flatMap((word) => (ABBREVIATIONS[word] ? ABBREVIATIONS[word].split(" ") : [word]))
    .filter((word) => word && !GENERIC.has(word))
    .join(" ");

const CLEAN_CITY =
  /\b(district|division|taluk|tehsil|subdivision|community development block|municipal corporation|city corporation|ward no\.?|panchayat|constituency)\b/i;
const BAD_NAME =
  /polytechnic|seminary|\bbible\b|madrasa|pre university|higher secondary|public school|matriculation|mahavidyalaya|degree college|junior college|academy of design|nursing school|teachers training|military academy|air force academy|college of (engineering|technology|arts|science|commerce|education)|school of sports/i;
// Units inside a university (departments, faculties, constituent colleges) are not
// separate universities. They are recognised either by their prefix or by the parent
// university named after the comma.
const UNIT_PREFIX = /^(department|faculty|school|centre|center) of\b/i;

function cleanCity(entry) {
  for (const place of entry.places) {
    if (stateLookup.has(norm(place))) continue;
    if (CLEAN_CITY.test(place)) {
      const stripped = place.replace(/\s+(district|division|taluk|tehsil|subdivision)$/i, "").trim();
      if (!stateLookup.has(norm(stripped))) return stripped;
      continue;
    }
    return place.trim();
  }
  return entry.state;
}

function pickSite(sites) {
  const list = [...sites].filter((url) => /^https?:\/\/[^\s]+$/i.test(url));
  if (!list.length) return "";
  const https = list.find((url) => url.startsWith("https://")) || list[0];
  return https.replace(/^https?:\/\//i, "").replace(/\/+$/, "").slice(0, 120);
}

function pickYear(years) {
  const valid = [...years].filter((year) => Number.isFinite(year) && year >= 1500 && year <= 2026);
  return valid.length ? Math.min(...valid) : null;
}

function kindFor(classes) {
  for (const [label, kind] of Object.entries(CLASS_KIND)) {
    if (classes.has(label)) return kind;
  }
  return "University";
}

/* ------------------------------------------------------------------ build */

const seed = JSON.parse(await fs.readFile(SEED, "utf8"));
const seedNames = new Set(seed.map((campus) => norm(campus.name)));
const seedKeys = new Set(seed.map((campus) => canon(campus.name)));
const seedIds = new Set(seed.map((campus) => campus.id));

const cleaned = [];
const seenNames = new Set();
const skipped = { noState: 0, noCoord: 0, badName: 0, ancient: 0, duplicate: 0, unlistable: 0 };

for (const entry of entities.values()) {
  if (entry.lat == null || entry.lng == null) {
    skipped.noCoord += 1;
    continue;
  }
  if (entry.lat < 6 || entry.lat > 38 || entry.lng < 68 || entry.lng > 98) {
    skipped.noCoord += 1;
    continue;
  }
  entry.name = entry.name.replace(/\s+/g, " ").trim();
  if (!entry.name || BAD_NAME.test(entry.name)) {
    skipped.badName += 1;
    continue;
  }
  if (/college/i.test(entry.name) && !/universit/i.test(entry.name)) {
    skipped.badName += 1;
    continue;
  }
  if (UNIT_PREFIX.test(entry.name)) {
    skipped.unlistable += 1;
    continue;
  }
  // "Anna University, Chennai" or "Institute of X, Banaras Hindu University": drop
  // when either side of the comma is already in the directory.
  const knownNames = new Set([...seedNames, ...seenNames]);
  const parts = entry.name.split(",");
  if (
    parts.length > 1 &&
    (knownNames.has(norm(parts.slice(0, -1).join(","))) || knownNames.has(norm(parts[parts.length - 1])))
  ) {
    skipped.duplicate += 1;
    continue;
  }
  const allLabels = new Set([...entry.labels, ...(ancestors.get(entry.qid) || [])]);
  for (const label of allLabels) {
    const match = stateLookup.get(norm(label));
    if (match) {
      entry.state = match;
      break;
    }
  }
  if (!entry.state) {
    skipped.noState += 1;
    continue;
  }
  const universityLike =
    [...entry.classes].some((label) => CLASS_KIND[label]) ||
    /universit|vishwavidyalaya|vidyapeeth/i.test(entry.name);
  if (!universityLike) {
    skipped.unlistable += 1;
    continue;
  }
  const year = pickYear(entry.years);
  if (year && year < 1700) {
    skipped.ancient += 1;
    continue;
  }
  const normalized = norm(entry.name);
  const key = canon(entry.name);
  if (seedNames.has(normalized) || seenNames.has(normalized) || seedKeys.has(key) || seenNames.has(key)) {
    skipped.duplicate += 1;
    continue;
  }
  seenNames.add(normalized);
  seenNames.add(key);

  const id = `wd-${entry.qid.toLowerCase()}`;
  if (seedIds.has(id)) {
    skipped.duplicate += 1;
    continue;
  }

  cleaned.push({
    id,
    name: entry.name,
    short: entry.name,
    city: cleanCity(entry),
    state: entry.state,
    kind: kindFor(entry.classes),
    est: year,
    site: pickSite(entry.sites),
    lat: Math.round(entry.lat * 10000) / 10000,
    lng: Math.round(entry.lng * 10000) / 10000,
    accuracy: "wikidata",
  });
}

cleaned.sort((a, b) => a.state.localeCompare(b.state) || a.name.localeCompare(b.name));

if (cleaned.length < 800) {
  throw new Error(`Only ${cleaned.length} entries survived filtering — refusing to write an incomplete directory.`);
}

const banner = `// Auto-generated by scripts/build-universities.mjs — do not hand-edit.
// Source: Wikidata (https://www.wikidata.org), CC0. Every id is "wd-q<QID>"; the campus
// card links back to that item. Coordinates are accuracy "wikidata": a source record,
// not a campus-verified pin. Entries without a coordinate or a resolvable state are
// omitted, as are polytechnics, seminaries and affiliated colleges.
// Curated, OpenStreetMap-checked campuses live in data/colleges.js.
// Regenerate: node scripts/build-universities.mjs --refresh
window.UNIVERSITIES = ${JSON.stringify(cleaned)};
`;

await fs.writeFile(OUT, banner, "utf8");

const byState = new Map();
for (const entry of cleaned) byState.set(entry.state, (byState.get(entry.state) || 0) + 1);
const size = (await fs.stat(OUT)).size;

console.log(`Wrote ${cleaned.length} universities across ${byState.size} states/UTs (${Math.round(size / 1024)} KB).`);
console.log(`Skipped: ${skipped.duplicate} duplicates of the curated list, ${skipped.badName} colleges/other, ${skipped.ancient} pre-1700, ${skipped.noState} without a state, ${skipped.noCoord} without coordinates, ${skipped.unlistable} unclassified.`);
console.log(
  [...byState.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([state, count]) => `${state} ${count}`)
    .join(" · ")
);
const missingSite = cleaned.filter((entry) => !entry.site).length;
const missingYear = cleaned.filter((entry) => !entry.est).length;
console.log(`No website: ${missingSite} · no founding year: ${missingYear}`);
