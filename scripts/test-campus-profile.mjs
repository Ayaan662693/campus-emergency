// Campus SOS — optional campus emergency profile: schema, status rules, validation.
// Run: node --test scripts/test-campus-profile.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

function loadProfile() {
  const code = fs.readFileSync(new URL("../lib/campus-profile.js", import.meta.url), "utf8");
  const sandbox = { window: {} };
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox);
  return sandbox.window.CampusProfile;
}

const Profile = loadProfile();

// A campus with only the original fields — 105 of the 106 records look like this.
const LEGACY = {
  id: "du",
  name: "University of Delhi",
  short: "DU",
  city: "New Delhi",
  state: "Delhi",
  kind: "Central",
  est: 1922,
  site: "du.ac.in",
  lat: 28.6883,
  lng: 77.2148,
  accuracy: "osm",
};

const VERIFIED_CONTACT = {
  label: "Campus security control room",
  phone: "+91 11 2659 1000",
  email: "security@example.ac.in",
  url: "https://example.ac.in/security",
  hours: "24×7",
  sourceUrl: "https://example.ac.in/security",
  verifiedAt: "2025-03-12",
  verificationStatus: "institution_verified",
};

test("Backward compatibility: a campus without a profile renders nothing and validates clean", () => {
  const profile = Profile.normalizeProfile(LEGACY);
  assert.equal(profile.isEmpty, true);
  assert.equal(profile.contacts.length, 0);
  assert.equal(profile.infrastructure.length, 0);
  assert.equal(profile.evacuationMapUrl, null);
  assert.equal(profile.example, false);

  // Values built inside the vm sandbox have that realm's prototypes, so compare
  // content rather than references.
  const report = Profile.validateCampus(LEGACY);
  assert.equal(JSON.stringify(report.errors), "[]");
  assert.equal(JSON.stringify(report.warnings), "[]");
});

test("Never invent a number: an empty phone produces no call action, and a bare label shows nothing", () => {
  const noPhone = Profile.normalizeContact({
    label: "Campus clinic",
    phone: "",
    url: "https://example.ac.in/health",
    verificationStatus: "official_website",
  });
  assert.equal(noPhone.tel, null);
  assert.equal(noPhone.url, "https://example.ac.in/health"); // the website link, not a phone
  assert.equal(noPhone.mailto, null);

  // Nothing usable at all → the whole row is dropped rather than rendered empty.
  assert.equal(Profile.normalizeContact({ label: "Fire control", phone: "", verificationStatus: "needs_review" }), null);
  assert.equal(Profile.normalizeContact({ label: "", phone: "011-2659-1000" }), null);
  assert.equal(Profile.normalizeContact(undefined), null);
});

test("Phone and email are only linked when they are usable", () => {
  assert.equal(Profile.phoneHref("011-2659-1000"), "tel:01126591000");
  assert.equal(Profile.phoneHref("+91 11 2659 1000"), "tel:+911126591000");
  assert.equal(Profile.phoneHref("ask at the gate"), null);
  assert.equal(Profile.phoneHref("12"), null);
  assert.equal(Profile.phoneHref(""), null);
  assert.equal(Profile.emailHref("security@example.ac.in"), "mailto:security@example.ac.in");
  assert.equal(Profile.emailHref("security at example"), null);
  // Only http(s) survives, so data files cannot smuggle a script URL in.
  assert.equal(Profile.safeUrl("javascript:alert(1)"), null);
  assert.equal(Profile.safeUrl("https://example.ac.in"), "https://example.ac.in");
});

test("Never call a contact verified without a source and a check date", () => {
  const claimOnly = Profile.normalizeContact({ label: "Security", phone: "011-2659-1000", verificationStatus: "institution_verified" });
  assert.equal(claimOnly.status.id, "needs_review");
  assert.equal(claimOnly.status.label, "Needs review");

  const noDate = Profile.normalizeContact({ ...VERIFIED_CONTACT, verifiedAt: "" });
  assert.equal(noDate.status.id, "needs_review");

  const noSource = Profile.normalizeContact({ ...VERIFIED_CONTACT, sourceUrl: "" });
  assert.equal(noSource.status.id, "needs_review");

  // With both, the claim stands and the UI shows when it was last checked.
  const real = Profile.normalizeContact(VERIFIED_CONTACT);
  assert.equal(real.status.id, "institution_verified");
  assert.equal(real.status.label, "Institution verified");
  assert.equal(real.checked, "Last checked 12 Mar 2025");
});

test("The four required status labels are the only ones displayed", () => {
  const labels = Object.values(Profile.CONTACT_STATUS).map((s) => s.label).sort();
  assert.deepEqual(labels, ["Community submitted", "Institution verified", "Needs review", "Official website"]);
  // Anything unrecognised falls back to Needs review instead of guessing.
  assert.equal(Profile.resolveStatus({ verificationStatus: "trusted-friend" }).id, "needs_review");
  assert.equal(Profile.resolveStatus({}).id, "needs_review");
});

test("Official website and community submitted stay honest about their provenance", () => {
  const official = Profile.normalizeContact({ label: "Directory", url: "https://example.ac.in/", verificationStatus: "official_website" });
  assert.equal(official.status.label, "Official website");
  assert.equal(official.checked, "Verification date unavailable.");

  const community = Profile.normalizeContact({ label: "Night shuttle desk", phone: "011-2659-1000", verificationStatus: "community_submitted" });
  assert.equal(community.status.label, "Community submitted");
  assert.equal(community.tel, null); // community numbers are never one-tap
  assert.equal(community.phone, "011-2659-1000");
});

test("Missing or unparseable check dates read as unavailable, not as a date", () => {
  assert.equal(Profile.formatChecked(""), "Verification date unavailable.");
  assert.equal(Profile.formatChecked(undefined), "Verification date unavailable.");
  assert.equal(Profile.formatChecked("last term"), "Verification date unavailable.");
  assert.equal(Profile.formatChecked("2026-01-05"), "Last checked 5 Jan 2026");
});

test("Unverified numbers are shown but never turned into one-tap calls", () => {
  const community = Profile.normalizeContact({ label: "Shuttle desk", phone: "011-2659-1000", verificationStatus: "community_submitted" });
  assert.equal(community.callable, false);
  assert.equal(community.tel, null);
  assert.equal(community.phone, "011-2659-1000"); // still displayed, as plain text

  const review = Profile.normalizeContact({ label: "Clinic", phone: "011-2659-1001" });
  assert.equal(review.callable, false);

  const official = Profile.normalizeContact({
    label: "Security",
    phone: "+91 11 2659 1000",
    sourceUrl: "https://example.ac.in/",
    verifiedAt: "2025-03-12",
    verificationStatus: "institution_verified",
  });
  assert.equal(official.callable, true);
  assert.equal(official.tel, "tel:+911126591000");
});

test("A contact missing its source and date is kept and labelled, not removed", () => {
  const kept = Profile.normalizeContact({ label: "Fire control", phone: "011-2659-1002" });
  assert.ok(kept);
  assert.equal(kept.checked, "Verification date unavailable.");
  assert.equal(kept.status.label, "Needs review");
  assert.equal(kept.sourceType, "Source not stated");
  assert.equal(kept.sourceHost, "");
});

test("Source type is reported next to the verification status", () => {
  const verified = Profile.normalizeContact({ ...VERIFIED_CONTACT });
  assert.equal(verified.sourceType, "Institution source");
  assert.equal(verified.sourceHost, "example.ac.in");
});

test("Report template carries campus, label, number, source and date — and no location by default", () => {
  const report = Profile.buildReport({
    campus: "Indian Institute of Technology Delhi",
    label: "Security",
    number: "+91 11 2659 1000",
    sourceUrl: "https://example.ac.in/security",
    email: "security@example.ac.in",
    date: "2026-11-16",
  });
  assert.match(report.body, /Campus: Indian Institute of Technology Delhi/);
  assert.match(report.body, /Contact: Security/);
  assert.match(report.body, /Number: \+91 11 2659 1000/);
  assert.match(report.body, /Source: https:\/\/example\.ac\.in\/security/);
  assert.match(report.body, /Reported on: 16 Nov 2026/);
  assert.doesNotMatch(report.body, /My location/);
  assert.match(report.mailto, /^mailto:security@example\.ac\.in\?subject=/);
  assert.match(report.mailto, /body=/);
});

test("Location enters the report only when the caller passes it explicitly", () => {
  const base = { campus: "DU", label: "Security", number: "011", sourceUrl: "https://example.ac.in/", date: "2026-11-16" };
  assert.doesNotMatch(Profile.buildReport(base).body, /My location/);
  const withLocation = Profile.buildReport({ ...base, location: "GPS 28.68830, 77.21480" });
  assert.match(withLocation.body, /My location \(shared by choice\): GPS 28\.68830/);
});

test("Without an address the report is copy-only, never a broken mailto", () => {
  const report = Profile.buildReport({ campus: "DU", label: "Security", number: "011", sourceUrl: "https://example.ac.in/" });
  assert.equal(report.mailto, null);
  assert.match(report.body, /Contact correction/);
});

test("Every supported layer has an icon and a text label", () => {
  assert.equal(
    JSON.stringify(Object.keys(Profile.INFRASTRUCTURE)),
    JSON.stringify([
      "gates",
      "securityPosts",
      "clinics",
      "ambulanceBays",
      "aedLocations",
      "fireEquipment",
      "assemblyPoints",
      "accessibleEntrances",
      "hostels",
      "safeStaffedBuildings",
    ])
  );
  for (const meta of Object.values(Profile.INFRASTRUCTURE)) {
    assert.ok(meta.icon && meta.label, "each layer needs an icon and a label");
  }
});

test("Only entries with coordinates become map layers", () => {
  const profile = Profile.normalizeProfile({
    ...LEGACY,
    infrastructure: {
      gates: [
        { name: "Gate 1", lat: 28.5455, lng: 77.1902 },
        { name: "Gate 2" }, // no position → text only
      ],
      aedLocations: [
        {
          name: "AED, library lobby",
          lat: 28.546,
          lng: 77.191,
          hours: "24×7",
          sourceUrl: "https://example.ac.in/aed",
          verifiedAt: "2025-02-02",
          verificationStatus: "institution_verified",
        },
      ],
      fireEquipment: [],
      clinics: [{ name: "Health centre", lat: 91, lng: 77.19 }], // out of range → not placed
    },
  });

  assert.equal(JSON.stringify(profile.layers.map((l) => l.key)), JSON.stringify(["gates", "aedLocations"]));
  assert.equal(profile.layers[0].points.length, 1);
  assert.equal(profile.layers[0].points[0].name, "Gate 1");

  const aed = profile.layers[1].points[0];
  assert.equal(aed.hours, "24×7");
  assert.equal(aed.status.label, "Institution verified");
  assert.equal(aed.checked, "Last checked 2 Feb 2025");
  assert.equal(aed.sourceHost, "example.ac.in");

  // The text list still shows every entry, placed or not.
  assert.equal(JSON.stringify(profile.infrastructure.map((i) => i.items.length)), JSON.stringify([2, 1, 1]));
});

test("Layer validation catches half coordinates, bad ranges, duplicates and future dates", () => {
  const report = Profile.validateCampus({
    id: "layers",
    infrastructure: {
      gates: [
        { name: "Main gate", lat: 28.54 },
        { name: "Main gate" },
        { name: "East gate", lat: 28.5, lng: 200 },
      ],
      aedLocations: [{ name: "AED", lat: 28.5, lng: 77.1, verifiedAt: "2999-01-01", verificationStatus: "official_website" }],
    },
  });
  const errors = report.errors.join(" | ");
  const warnings = report.warnings.join(" | ");
  assert.match(errors, /infrastructure\.gates\[0\] needs both lat and lng/);
  assert.match(errors, /infrastructure\.gates\[2\]\.lng is not a valid longitude/);
  assert.match(errors, /infrastructure\.aedLocations\[0\]\.verifiedAt is in the future/);
  assert.match(warnings, /infrastructure\.gates\[1\] repeats the name "Main gate"/);
});

test("Validation rejects future dates, empty source fields and duplicate contacts", () => {
  const report = Profile.validateCampus({
    id: "checks",
    emergency: {
      security: { label: "Security", phone: "011-2659-1000", sourceUrl: "", verifiedAt: "2999-01-01", verificationStatus: "official_website" },
      ambulance: { label: "Security", phone: "011 2659 1000", verificationStatus: "official_website" },
    },
  });
  const errors = report.errors.join(" | ");
  const warnings = report.warnings.join(" | ");
  assert.match(errors, /verifiedAt is in the future/);
  assert.match(warnings, /emergency\.security\.sourceUrl is empty/);
  assert.match(warnings, /emergency\.ambulance duplicates the number in emergency\.security/);
  assert.match(warnings, /emergency\.ambulance duplicates emergency\.security/);
});

test("Infrastructure lists normalise, ignore junk and disappear when empty", () => {
  const profile = Profile.normalizeProfile({
    ...LEGACY,
    infrastructure: {
      gates: ["Main gate", { name: "Gate 2", note: "service vehicles" }, "", null],
      aedLocations: [],
      hostels: ["Block A"],
      evacuationMapUrl: "https://example.ac.in/evac.pdf",
      disasterPlanUrl: "ftp://example.ac.in/plan",
    },
  });
  assert.equal(
    JSON.stringify(profile.infrastructure.map((i) => [i.key, i.items.map((x) => x.name)])),
    JSON.stringify([
      ["gates", ["Main gate", "Gate 2"]],
      ["hostels", ["Block A"]],
    ])
  );
  assert.equal(profile.layers.length, 0); // names without coordinates are not map layers
  assert.equal(profile.evacuationMapUrl, "https://example.ac.in/evac.pdf");
  assert.equal(profile.disasterPlanUrl, null);
  assert.equal(profile.isEmpty, false);
});

test("Validation catches unverifiable claims, bad numbers and malformed blocks", () => {
  const report = Profile.validateCampus({
    id: "broken",
    emergency: {
      security: { label: "Security", phone: "ask reception", verificationStatus: "institution_verified" },
      nonsense: { label: "Nope" },
    },
    infrastructure: { gates: "Main gate", paradeGround: ["x"], evacuationMapUrl: "javascript:alert(1)" },
  });
  const errors = report.errors.join(" | ");
  const warnings = report.warnings.join(" | ");
  assert.match(errors, /emergency\.security\.phone is not a usable number/);
  assert.match(errors, /emergency\.security claims institution_verified without both sourceUrl and verifiedAt/);
  assert.match(errors, /infrastructure\.gates must be an array/);
  assert.match(errors, /infrastructure\.evacuationMapUrl must start with http/);
  assert.match(warnings, /emergency\.nonsense is not a known slot/);
  assert.match(warnings, /infrastructure\.paradeGround is not a known list/);
});

test("The shipped seed adds a profile to exactly one campus and marks it as an example", () => {
  const seed = JSON.parse(fs.readFileSync(new URL("../data/seed.json", import.meta.url), "utf8"));
  const withProfile = seed.filter((c) => c.emergency || c.infrastructure);
  assert.equal(withProfile.length, 1);
  assert.equal(withProfile[0].profileExample, true);
  // The example must not carry an unverified phone number.
  for (const contact of Object.values(withProfile[0].emergency)) {
    assert.equal(contact.phone || "", "");
  }
  // Everything else keeps working untouched.
  assert.equal(seed.length, 106);
  assert.equal(JSON.stringify(Profile.validateCampus(withProfile[0]).errors), "[]");
});
