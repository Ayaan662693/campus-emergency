// Location-panel tests. Run with: node --test scripts/test-location.mjs
// No framework, no npm install — node:test and node:assert are built in.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("../lib/location-core.js", import.meta.url), "utf8");
const sandbox = { window: {} };
vm.createContext(sandbox);
vm.runInContext(source, sandbox);
const Core = sandbox.window.CampusLocationCore;

const CAMPUS = "Indian Institute of Technology Bombay";
const CAMPUS_LOC = { lat: 19.1326, lng: 72.915, accuracy: null, source: "campus" };
const gps = (accuracy) => ({ lat: 19.13261, lng: 72.91502, accuracy, source: "gps" });

/* ---------------------------------------------------------------- Plus Code */

test("Plus Code: 10-digit codes have the AAAA0000+00 shape and decode back to the point", () => {
  const points = [
    [19.1326, 72.915], // Mumbai
    [28.6883, 77.2148], // Delhi
    [8.497, 76.949], // Thiruvananthapuram
    [34.1339, 74.8367], // Srinagar
    [-33.8688, 151.2093], // southern hemisphere
  ];
  for (const [lat, lng] of points) {
    const code = Core.encodePlusCode(lat, lng);
    assert.match(code, /^[23456789CFGHJMPQRVWX]{8}\+[23456789CFGHJMPQRVWX]{2}$/, `bad shape for ${code}`);
    const box = Core.decodePlusCode(code);
    assert.ok(box, `could not decode ${code}`);
    assert.ok(box.latLo <= lat && lat < box.latHi, `lat outside cell for ${code}`);
    assert.ok(box.lngLo <= lng && lng < box.lngHi, `lng outside cell for ${code}`);
    assert.equal(box.resolution, 0.000125);
  }
});

test("Plus Code: unusable input returns null so the UI can say unavailable", () => {
  assert.equal(Core.encodePlusCode(NaN, 72.9), null);
  assert.equal(Core.encodePlusCode(19.1, undefined), null);
  assert.equal(Core.encodePlusCode(91, 72.9), null);
  assert.equal(Core.encodePlusCode("19.1", 72.9), null);
  assert.equal(Core.decodePlusCode("not-a-code!"), null);
  assert.equal(Core.decodePlusCode(""), null);
});

test("Plus Code: matches reference encoding vectors published by the Open Location Code project", () => {
  const vectors = [
    [47.36559, 8.524997, "8FVC9G8F+6X"],
    [47.365562, 8.524813, "8FVC9G8F+6W"],
    [20.3700625, 2.7821875, "7FG49QCJ+2V"],
    [47.0000625, 8.0000625, "8FVC2222+22"],
    [-41.2730625, 174.7859375, "4VCPPQGP+Q9"],
    [-89.9999375, -179.9999375, "22222222+22"],
    [1, 1, "6FH32222+22"], // 10-digit truncation of the reference 11-digit code
  ];
  for (const [lat, lng, expected] of vectors) {
    assert.equal(Core.encodePlusCode(lat, lng), expected, `${lat},${lng}`);
  }
});

/* --------------------------------------------------------------- accuracy UI */

test("Accuracy bands: under 50 m is good, 50–200 m moderate, over 200 m low", () => {
  assert.equal(Core.accuracyBand(5).label, "Good GPS accuracy");
  assert.equal(Core.accuracyBand(49.9).label, "Good GPS accuracy");
  assert.equal(Core.accuracyBand(50).label, "Moderate GPS accuracy");
  assert.equal(Core.accuracyBand(200).label, "Moderate GPS accuracy");
  assert.equal(Core.accuracyBand(201).label, "Low GPS accuracy — use a landmark");
  assert.equal(Core.accuracyBand(1200).id, "low");
});

/* ------------------------------------------------------- requested scenarios */

test("GPS unavailable: falls back to the campus pin, never labelled exact", () => {
  // No navigator.geolocation → the panel keeps the campus location.
  assert.equal(Core.confidenceLabel(CAMPUS_LOC), "Campus location");
  const message = Core.buildEmergencyMessage(CAMPUS_LOC, CAMPUS, null);
  assert.match(message, /^Emergency at Indian Institute of Technology Bombay\./);
  assert.match(message, /This is the campus pin, not a live GPS fix\.$/);
  assert.doesNotMatch(message, /GPS accuracy/);
  assert.equal(Core.accuracyBand(null), null);
});

test("Permission denied: explains the denial and keeps the campus fallback usable", () => {
  assert.equal(
    Core.GEO_ERRORS[1],
    "Location permission was denied. You can use the campus location or enter a landmark manually."
  );
  assert.match(Core.GEO_ERRORS[1], /landmark/i);
  // After a denial the app switches to campus mode, which is never "exact".
  assert.equal(Core.confidenceLabel(CAMPUS_LOC), "Campus location");
  assert.notEqual(Core.confidenceLabel(CAMPUS_LOC), "Exact GPS location");
  assert.equal(Core.GEO_ERRORS[3], "GPS took too long to respond. Try again or use the campus location.");
  assert.equal(
    Core.GEO_ERRORS[2],
    "Your device could not determine a GPS location. You can use the campus location or enter a landmark manually."
  );
});

test("Accuracy missing: an unreported accuracy is approximate, not exact, and omits the metres clause", () => {
  const fix = gps(null);
  assert.equal(Core.confidenceLabel(fix), "Approximate location");
  assert.equal(Core.accuracyBand(null), null);
  const message = Core.buildEmergencyMessage(fix, CAMPUS, null);
  assert.doesNotMatch(message, /metres/);
  assert.match(message, /campus pin, not a live GPS fix/);
});

test("Approximate campus pin: 1200 m fallback is labelled as campus, never as the user's position", () => {
  const loc = { ...CAMPUS_LOC };
  assert.equal(Core.confidenceLabel(loc), "Campus location");
  const message = Core.buildEmergencyMessage(loc, CAMPUS, "");
  assert.ok(message.includes("72.915"));
  assert.ok(!message.includes("GPS accuracy"));
  // A 10-digit Plus Code for the campus pin is still available, but the source stays "campus".
  assert.equal(typeof Core.encodePlusCode(loc.lat, loc.lng), "string");
  assert.equal(loc.source, "campus");
});

test("Manual landmark selected: the typed landmark reaches the share message", () => {
  const fix = gps(18);
  const message = Core.buildEmergencyMessage(fix, CAMPUS, "Main Gate");
  assert.match(message, /^Emergency at Indian Institute of Technology Bombay, near Main Gate\./);
  assert.match(message, /GPS accuracy: approximately 18 metres\.$/);
  assert.ok(!message.includes("campus pin"));
});

test("Clipboard unsupported: copyText resolves false instead of throwing", async () => {
  // This sandbox has no navigator.clipboard and no document.execCommand.
  const result = await Core.copyText("Emergency at test");
  assert.equal(result, false);
});
