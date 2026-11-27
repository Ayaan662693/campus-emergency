#!/usr/bin/env node
/* Campus SOS — dataset validator.
 *
 *   node scripts/validate-data.mjs
 *
 * Node only: no npm install, no build step, no network. Everything below reads
 * the shipped data files, reports, and exits. Nothing is written or regenerated.
 *
 * Exit code 1 means at least one error; warnings never change the exit code.
 * Run this before committing data/seed.json, data/colleges.js or
 * data/universities.js, and after node scripts/geocode.mjs.
 */
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import vm from "node:vm";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const file = (name) => join(ROOT, name);
const CURRENT_YEAR = new Date().getUTCFullYear();

/* ------------------------------------------------------------- constants */

// All 28 states and 8 union territories, plus the spellings older data may use.
const STATE_ALIASES = {
  orissa: "Odisha",
  pondicherry: "Puducherry",
  uttaranchal: "Uttarakhand",
  "nct of delhi": "Delhi",
  "national capital territory of delhi": "Delhi",
  "jammu & kashmir": "Jammu and Kashmir",
  "andaman & nicobar islands": "Andaman and Nicobar Islands",
  "dadra and nagar haveli": "Dadra and Nagar Haveli and Daman and Diu",
  "daman and diu": "Dadra and Nagar Haveli and Daman and Diu",
};
const STATES = new Set(
  [
    "Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar", "Chhattisgarh", "Goa", "Gujarat",
    "Haryana", "Himachal Pradesh", "Jharkhand", "Karnataka", "Kerala", "Madhya Pradesh",
    "Maharashtra", "Manipur", "Meghalaya", "Mizoram", "Nagaland", "Odisha", "Punjab",
    "Rajasthan", "Sikkim", "Tamil Nadu", "Telangana", "Tripura", "Uttar Pradesh",
    "Uttarakhand", "West Bengal",
    "Andaman and Nicobar Islands", "Chandigarh", "Dadra and Nagar Haveli and Daman and Diu",
    "Delhi", "Jammu and Kashmir", "Ladakh", "Lakshadweep", "Puducherry",
  ].map((s) => s.toLowerCase())
);

// The accuracy values the UI understands (see scripts/geocode.mjs and the badge map in app.js).
const ACCURACIES = new Set(["osm", "manual", "approx", "wikidata"]);

const REQUIRED = ["id", "name", "short", "city", "state", "kind", "lat", "lng"];
const LABELS = ["name", "short", "city", "kind"];
const ID_PATTERN = /^[a-z0-9][a-z0-9-]*$/;

// A campus further than this from the centre of the other campuses in the same
// city is probably pinned in the wrong place. City labels here are often
// districts, so the limit is generous and the finding is a warning.
const CITY_RADIUS_KM = 50;
// A map-layer point this far from its own campus is probably a bad coordinate.
const LAYER_RADIUS_KM = 25;
// Two campuses this close are worth a look even when their names differ.
const DUPLICATE_METRES = 100;

const INDIA = { minLat: 6, maxLat: 36.5, minLng: 68, maxLng: 98 };

/* --------------------------------------------------------------- helpers */

const errors = [];
const warnings = [];
const err = (where, message) => errors.push(`[${where}] ${message}`);
const warn = (where, message) => warnings.push(`[${where}] ${message}`);

function readGlobal(relativePath, globalName) {
  const source = readFileSync(file(relativePath), "utf8");
  const sandbox = { window: {} };
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox, { filename: relativePath });
  const value = sandbox.window[globalName];
  if (!Array.isArray(value)) throw new Error(`${relativePath} did not define window.${globalName} as an array`);
  return value;
}

function readJson(relativePath) {
  return JSON.parse(readFileSync(file(relativePath), "utf8"));
}

const text = (value) => (typeof value === "string" ? value.trim() : "");
const isNum = (value) => typeof value === "number" && Number.isFinite(value);

// Haversine, rounded to metres so equal points compare cleanly.
function distanceKm(a, b) {
  const R = 6371.0088;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function normalizeName(value) {
  return text(value)
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function nameTokens(value) {
  return new Set(normalizeName(value).split(" ").filter((word) => word.length > 1));
}

function nameSimilarity(a, b) {
  const A = nameTokens(a);
  const B = nameTokens(b);
  if (!A.size || !B.size) return 0;
  let shared = 0;
  for (const word of A) if (B.has(word)) shared += 1;
  return shared / Math.min(A.size, B.size);
}

/* ---------------------------------------------------------------- checks */

// The id is the map key, the localStorage value and the ?campus= parameter.
function checkIds(campus, where) {
  const id = campus.id;
  if (typeof id !== "string" || !id.trim()) {
    err(where, "id is required");
    return;
  }
  if (!ID_PATTERN.test(id)) err(where, `id "${id}" must be lowercase letters, digits and dashes`);
}

function checkRequired(campus, where, { seed = false } = {}) {
  for (const field of REQUIRED) {
    const value = campus[field];
    if (field === "lat" || field === "lng") continue;
    if (typeof value !== "string" || !value.trim()) err(where, `${field} is required and must not be empty`);
  }
  for (const field of LABELS) {
    if (typeof campus[field] === "string" && campus[field] !== campus[field].trim()) {
      warn(where, `${field} has leading or trailing spaces`);
    }
  }
  if (!seed && !ACCURACIES.has(campus.accuracy)) {
    err(where, `accuracy "${campus.accuracy}" is not one of ${[...ACCURACIES].join(", ")}`);
  }
}

function checkCoordinates(campus, where) {
  const { lat, lng } = campus;
  if (!isNum(lat) || Math.abs(lat) > 90) err(where, `lat ${JSON.stringify(lat)} is not a latitude`);
  if (!isNum(lng) || Math.abs(lng) > 180) err(where, `lng ${JSON.stringify(lng)} is not a longitude`);
  if (!isNum(lat) || !isNum(lng)) return;
  if (lat === 0 && lng === 0) {
    err(where, "lat/lng are 0,0 — the coordinate was never filled in");
    return;
  }
  if (lat < INDIA.minLat || lat > INDIA.maxLat || lng < INDIA.minLng || lng > INDIA.maxLng) {
    warn(where, `coordinate ${lat.toFixed(4)}, ${lng.toFixed(4)} falls outside India`);
  }
}

function checkState(campus, where) {
  const state = text(campus.state);
  if (!state) return;
  const key = state.toLowerCase();
  const canonical = STATE_ALIASES[key] || state;
  if (!STATES.has(canonical.toLowerCase())) err(where, `state "${state}" is not an Indian state or union territory`);
  else if (canonical !== state) warn(where, `state "${state}" should be written "${canonical}"`);
}

function checkEstablished(campus, where, { seed = false } = {}) {
  if (campus.est === undefined || campus.est === null || campus.est === "") {
    if (!seed) warn(where, "est is missing — the card will show no founding year");
    return;
  }
  // Some institutions are older than the first Indian universities, so the floor
  // only catches typos and swapped digits.
  const est = campus.est;
  if (!Number.isInteger(est)) err(where, `est ${JSON.stringify(est)} must be a whole year`);
  else if (est < 1000 || est > CURRENT_YEAR) err(where, `est ${est} is outside 1000–${CURRENT_YEAR}`);
}

// data/geocode.mjs and app.js prepend https:// to `site`, so the value must be a
// bare host (optionally with a path), never a scheme or a javascript: payload.
function checkSite(campus, where, { seed = false } = {}) {
  if (campus.site === undefined) {
    if (!seed) warn(where, "site is missing — the card will have no website link");
    return;
  }
  const site = text(campus.site);
  if (!site) {
    warn(where, "site is empty — remove the field or fill it in");
    return;
  }
  if (/[\s<>"']/.test(site)) {
    err(where, `site "${site}" contains characters a hostname cannot have`);
    return;
  }
  if (/^[a-z][a-z0-9+.-]*:/i.test(site) || site.startsWith("//")) {
    err(where, `site "${site}" must be a bare hostname, not a URL with a scheme`);
    return;
  }
  const host = site.split("/")[0];
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(host) || host.startsWith(".") || host.includes("..")) {
    err(where, `site "${site}" does not look like a domain`);
  }
}

function checkCampus(campus, index, source, options = {}) {
  const where = `${source}[${index}]${text(campus && campus.id) ? ` ${campus.id}` : ""}`;
  if (!campus || typeof campus !== "object" || Array.isArray(campus)) {
    err(where, "entry must be an object");
    return;
  }
  checkIds(campus, where);
  checkRequired(campus, where, options);
  checkCoordinates(campus, where);
  checkState(campus, where);
  checkEstablished(campus, where, options);
  checkSite(campus, where, options);
}

// Duplicate ids break routing; duplicate names and pins mean the same campus was
// added twice (typically once by hand and once from Wikidata).
function checkDuplicates(list, source) {
  const ids = new Map();
  const names = new Map();
  const sites = new Map();
  for (const campus of list) {
    const id = text(campus.id);
    if (!id) continue;
    if (ids.has(id)) err(source, `id "${id}" is used twice (also ${ids.get(id)})`);
    else ids.set(id, campus.name);

    const name = normalizeName(campus.name);
    if (name) {
      if (names.has(name) && names.get(name) !== id) {
        err(source, `"${campus.name}" duplicates ${names.get(name)} — same campus name, two entries`);
      } else names.set(name, id);
    }

    const site = text(campus.site).replace(/^www\./i, "").toLowerCase();
    if (site) {
      if (sites.has(site) && sites.get(site) !== id) {
        warn(source, `"${campus.id}" and "${sites.get(site)}" share the website ${site}`);
      } else sites.set(site, id);
    }
  }

  const placed = list.filter((c) => isNum(c.lat) && isNum(c.lng));
  let reported = 0;
  for (let i = 0; i < placed.length; i += 1) {
    for (let j = i + 1; j < placed.length; j += 1) {
      const a = placed[i];
      const b = placed[j];
      const metres = distanceKm(a, b) * 1000;
      if (metres > DUPLICATE_METRES) continue;
      if (nameSimilarity(a.name, b.name) < 0.6) continue;
      if (reported >= 10) {
        warn(source, "more near-identical campuses exist — output cut at 10");
        return;
      }
      warn(source, `"${a.id}" and "${b.id}" are ${Math.round(metres)} m apart and share a name`);
      reported += 1;
    }
  }
}

// City labels in the Wikidata file are often districts, so the expected position
// is derived from the other campuses that claim the same city.
function checkCityDistance(list, source) {
  const groups = new Map();
  for (const campus of list) {
    if (!isNum(campus.lat) || !isNum(campus.lng)) continue;
    const key = `${text(campus.state).toLowerCase()}|${text(campus.city).toLowerCase()}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(campus);
  }

  for (const [, group] of groups) {
    if (group.length < 3) continue;
    const middle = (values) => values.slice().sort((a, b) => a - b)[Math.floor(values.length / 2)];
    const centre = { lat: middle(group.map((c) => c.lat)), lng: middle(group.map((c) => c.lng)) };
    for (const campus of group) {
      const km = distanceKm(campus, centre);
      if (km > CITY_RADIUS_KM) {
        warn(
          source,
          `"${campus.id}" is ${Math.round(km)} km from the other ${group.length - 1} campuses in ${text(campus.city)} — check the pin`
        );
      }
    }
  }
}

// Reuses lib/campus-profile.js — the same rules the app applies at runtime — and
// adds two source checks for institution-specific contacts.
function checkProfiles(list) {
  const { CampusProfile } = loadModule("lib/campus-profile.js");
  let profiles = 0;

  for (const campus of list) {
    const hasProfile = campus.emergency !== undefined || campus.infrastructure !== undefined;
    if (!hasProfile) continue;
    profiles += 1;
    const where = `profile ${campus.id}`;
    const result = CampusProfile.validateCampus(campus);
    for (const message of result.errors) err(where, message);
    for (const message of result.warnings) warn(where, message);

    const contacts = campus.emergency && typeof campus.emergency === "object" ? campus.emergency : {};
    for (const [slot, contact] of Object.entries(contacts)) {
      if (!contact || typeof contact !== "object") continue;
      const hasDetail = Boolean(text(contact.phone) || text(contact.email));
      // A number someone might dial has to be traceable to a source.
      if (hasDetail && !CampusProfile.safeUrl(contact.sourceUrl)) {
        err(where, `emergency.${slot} lists a phone or email without a sourceUrl`);
      }
      if (text(contact.sourceUrl) && !text(contact.verifiedAt)) {
        warn(where, `emergency.${slot} has no verifiedAt date for its source`);
      }
    }

    const infra = campus.infrastructure && typeof campus.infrastructure === "object" ? campus.infrastructure : {};
    for (const [layer, items] of Object.entries(infra)) {
      if (!Array.isArray(items)) continue;
      items.forEach((item, i) => {
        if (!item || typeof item !== "object") return;
        if (!isNum(item.lat) || !isNum(item.lng)) return;
        const km = distanceKm(campus, item);
        if (km > LAYER_RADIUS_KM) {
          warn(where, `infrastructure.${layer}[${i}] "${text(item.name)}" is ${Math.round(km)} km from the campus pin`);
        }
      });
    }
  }

  return profiles;
}

function loadModule(relativePath) {
  const source = readFileSync(file(relativePath), "utf8");
  const sandbox = { window: {} };
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox, { filename: relativePath });
  return sandbox.window;
}

// The recorded Overpass answer is real OSM data, so duplicates in it are expected
// — the point is that the app's dedupe rule catches them. Reported as warnings.
function checkNearbyFixture() {
  const relativePath = "scripts/fixtures/overpass-real.json";
  if (!existsSync(file(relativePath))) {
    console.log("Nearby fixture: not present, duplicate-service check skipped.");
    return;
  }

  let payload;
  try {
    payload = readJson(relativePath);
  } catch {
    warn(relativePath, "fixture is not valid JSON — duplicate-service check skipped");
    return;
  }

  const elements = Array.isArray(payload && payload.elements) ? payload.elements : [];
  if (!elements.length) {
    warn(relativePath, "fixture has no elements — duplicate-service check skipped");
    return;
  }

  const { CampusNearbyCore } = loadModule("lib/nearby-core.js");
  const campus = { lat: 47.3769, lng: 8.5417 };
  const kept = [];
  const duplicates = [];

  for (const element of elements) {
    if (!element || typeof element !== "object") continue;
    const tags = element.tags && typeof element.tags === "object" ? element.tags : {};
    const candidate = CampusNearbyCore.buildCandidate({
      name: tags.name || tags["name:en"],
      type: tags.amenity,
      lat: element.lat ?? (element.center && element.center.lat),
      lng: element.lon ?? (element.center && element.center.lon),
      phone: tags.phone || tags["contact:phone"] || tags["contact:mobile"] || tags.mobile,
      hours: tags.opening_hours,
      source: "overpass",
      campus,
    });
    if (!candidate) continue;
    if (!CampusNearbyCore.addCandidate(kept, candidate)) duplicates.push(candidate);
  }

  if (!duplicates.length) {
    console.log(`Nearby fixture: ${kept.length} records, no duplicates (${elements.length} raw elements).`);
    return;
  }

  console.log(`Nearby fixture: ${duplicates.length} duplicate record(s) of ${kept.length} kept — the app merges these.`);
  for (const duplicate of duplicates.slice(0, 5)) {
    warn(relativePath, `"${duplicate.name}" (${duplicate.type}) repeats an earlier record within the dedupe radius`);
  }
}

/* ------------------------------------------------------------------ main */

let colleges;
let universities;
let seed;
try {
  colleges = readGlobal("data/colleges.js", "COLLEGES");
  universities = readGlobal("data/universities.js", "UNIVERSITIES");
  seed = readJson("data/seed.json");
} catch (error) {
  console.error(`Could not load the dataset: ${error.message}`);
  process.exit(1);
}

colleges.forEach((campus, index) => checkCampus(campus, index, "colleges"));
universities.forEach((campus, index) => checkCampus(campus, index, "universities"));
if (Array.isArray(seed)) seed.forEach((campus, index) => checkCampus(campus, index, "seed", { seed: true }));
else err("seed", "data/seed.json must be an array");

const curated = colleges.concat(universities);
checkDuplicates(colleges, "colleges");
checkDuplicates(universities, "universities");
checkCityDistance(colleges, "colleges");
checkCityDistance(universities, "universities");

// ids must also be unique across both files: one id, one campus.
const owner = new Map();
for (const campus of curated) {
  const id = text(campus.id);
  if (!id) continue;
  if (owner.has(id)) err("dataset", `id "${id}" exists in both ${owner.get(id)} and its sibling file`);
  else owner.set(id, campus.name);
}

// Only the shipped curated file: seed.json is its input, so checking both would
// report every profile twice.
const profiles = checkProfiles(colleges);
checkNearbyFixture();

/* --------------------------------------------------------------- report */

console.log(`Campus SOS dataset check — ${colleges.length} curated, ${universities.length} Wikidata, ${Array.isArray(seed) ? seed.length : 0} seed entries, ${profiles} campus profile(s).`);

if (errors.length) {
  console.log(`\nERRORS (${errors.length})`);
  for (const message of errors) console.log(`  ✗ ${message}`);
}
if (warnings.length) {
  console.log(`\nWARNINGS (${warnings.length})`);
  for (const message of warnings) console.log(`  ! ${message}`);
}
if (!errors.length && !warnings.length) console.log("\nNo problems found.");

const summary = `${errors.length} error(s), ${warnings.length} warning(s).`;
console.log(`\n${summary}`);
if (errors.length) {
  console.error("Dataset check failed. Fix the errors above before publishing.");
  process.exit(1);
}
console.log("Dataset check passed.");
