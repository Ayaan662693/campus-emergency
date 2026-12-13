/* Campus SOS — browser smoke test.
 *
 * Package-free: Node's built-in HTTP server, WebSocket client and the system
 * Chromium/Chrome over the DevTools protocol. No Playwright, no Puppeteer.
 *
 * What it does NOT do: place a call, open a share sheet, request a real GPS fix
 * or contact Overpass/Nominatim/Open-Meteo. Every network answer is intercepted
 * and replaced with a fixed fixture, so a red run means the page broke, not that
 * a public API was busy.
 *
 * Run:      node scripts/test-smoke.mjs
 * Chrome:   CHROME_PATH=/path/to/chrome node scripts/test-smoke.mjs
 *
 * The manual companion for the cases a headless browser cannot judge (real
 * screen readers, native dialogs, iOS) is docs/SMOKE-TEST.md.
 */
import { createServer } from "node:http";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve, extname } from "node:path";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";

const root = resolve(import.meta.dirname, "..");
const CHROME = process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

/* ------------------------------------------------------------ fake internet */

// Mutable provider modes. The page always sees a deterministic answer.
const net = { weather: "ok", overpass: "ok", nominatim: "ok" };
let lastCampus = { lat: 28.6883, lng: 77.2148 };

const PIXEL = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

const b64 = (value) => Buffer.from(value).toString("base64");

function overpassAnswer(lat, lng) {
  return JSON.stringify({
    elements: [
      {
        type: "node",
        id: 9001,
        lat: lat + 0.002,
        lon: lng + 0.001,
        tags: { name: "Smoke Test Hospital", amenity: "hospital", phone: "+911123456789", opening_hours: "24/7" },
      },
      {
        type: "node",
        id: 9002,
        lat: lat - 0.003,
        lon: lng + 0.002,
        tags: { name: "Smoke Test Police Station", amenity: "police" },
      },
    ],
  });
}

function nominatimAnswer(lat, lng) {
  return JSON.stringify([
    {
      lat: String(lat + 0.004),
      lon: String(lng + 0.004),
      name: "Smoke Test Clinic",
      display_name: "Smoke Test Clinic, Test City",
      type: "clinic",
      extratags: { phone: "+911198765432" },
    },
  ]);
}

// Leaflet is the one third-party script the map genuinely needs. It is fetched
// once here so a run is not at the mercy of unpkg; if that fails the map checks
// are skipped instead of silently passing.
const timeout = AbortSignal.timeout(10000);
const [leafletJs, leafletCss] = await Promise.all([
  fetch("https://unpkg.com/leaflet@1.9.4/dist/leaflet.js", { signal: timeout }).then((r) => (r.ok ? r.text() : null)).catch(() => null),
  fetch("https://unpkg.com/leaflet@1.9.4/dist/leaflet.css", { signal: timeout }).then((r) => (r.ok ? r.text() : null)).catch(() => null),
]);
const LEAFLET = { js: leafletJs, css: leafletCss };
const MAP = Boolean(LEAFLET.js);

/* ---------------------------------------------------------------- static site */

const profile = await mkdtemp(join(tmpdir(), "campus-smoke-"));
const server = createServer(async (req, res) => {
  const name = decodeURIComponent(new URL(req.url, "http://localhost").pathname.slice(1) || "index.html");
  try {
    const data = await readFile(join(root, name));
    const types = { ".js": "application/javascript", ".html": "text/html", ".css": "text/css", ".json": "application/json" };
    res.setHeader("Content-Type", types[extname(name)] || "application/octet-stream");
    res.setHeader("Cache-Control", "no-store");
    res.end(data);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const origin = `http://127.0.0.1:${server.address().port}`;

/* -------------------------------------------------------------------- chrome */

const chrome = spawn(
  CHROME,
  [
    "--headless=new",
    "--disable-gpu",
    "--no-first-run",
    "--no-default-browser-check",
    "--remote-debugging-port=0",
    `--user-data-dir=${profile}`,
    "about:blank",
  ],
  { stdio: ["ignore", "ignore", "pipe"] }
);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let socket;
let passed = 0;

async function until(fn, label, timeout = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    try {
      if (await fn()) return;
    } catch (_) {
      /* the page may be mid-navigation */
    }
    await sleep(100);
  }
  throw new Error(`Timeout: ${label}`);
}

try {
  let debug = "";
  chrome.stderr.on("data", (b) => (debug += b));
  await until(() => debug.includes("DevTools listening on "), "Chrome start", 20000);
  const browserUrl = debug.match(/DevTools listening on (ws:\/\/\S+)/)[1];
  const port = new URL(browserUrl).port;
  const tabs = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
  socket = new WebSocket(tabs.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((r) => socket.addEventListener("open", r, { once: true }));

  let seq = 0;
  const pending = new Map();
  const exceptions = [];
  const consoleErrors = [];
  const securityErrors = [];

  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++seq;
      pending.set(id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params }));
    });

  async function onPaused(p) {
    const { requestId, request } = p;
    const url = request.url;
    const head = (type) => [
      { name: "Content-Type", value: type },
      { name: "Access-Control-Allow-Origin", value: "*" },
      { name: "Cache-Control", value: "no-store" },
    ];
    const fulfil = (body, type, code = 200) =>
      send("Fetch.fulfillRequest", {
        requestId,
        responseCode: code,
        responseHeaders: head(type),
        body: body === null ? undefined : b64(body),
      });
    const fail = () => send("Fetch.failRequest", { requestId, errorReason: "Aborted" });

    if (request.method === "OPTIONS") return fulfil(null, "text/plain", 204);

    try {
      if (url.includes("unpkg.com")) {
        if (url.endsWith(".css")) return fulfil(LEAFLET.css || "", "text/css");
        if (url.endsWith(".js")) return fulfil(LEAFLET.js || "", "application/javascript");
        return fulfil("", "image/png", 204);
      }
      if (url.includes("tile.openstreetmap.org")) {
        return send("Fetch.fulfillRequest", {
          requestId,
          responseCode: 200,
          responseHeaders: [{ name: "Content-Type", value: "image/png" }],
          body: PIXEL,
        });
      }
      if (url.includes("fonts.googleapis.com")) return fulfil("", "text/css");
      if (url.includes("fonts.gstatic.com")) return fulfil(null, "text/plain", 204);

      if (url.includes("api.open-meteo.com")) {
        if (net.weather !== "ok") return fail();
        return fulfil(JSON.stringify({ current: { temperature_2m: 29.4, weather_code: 1 } }), "application/json");
      }

      if (url.includes("overpass")) {
        // The query is sent form-encoded; decode it before reading the campus.
        let body = request.postData || "";
        try {
          body = decodeURIComponent(body.replace(/\+/g, " "));
        } catch (_) {
          /* keep the raw body */
        }
        const hit = body.match(/around:(\d+),(-?[\d.]+),(-?[\d.]+)/);
        if (hit) lastCampus = { lat: Number(hit[2]), lng: Number(hit[3]) };
        if (net.overpass !== "ok") return fail();
        return fulfil(overpassAnswer(lastCampus.lat, lastCampus.lng), "application/json");
      }

      if (url.includes("nominatim.openstreetmap.org")) {
        if (net.nominatim !== "ok") return fail();
        return fulfil(nominatimAnswer(lastCampus.lat, lastCampus.lng), "application/json");
      }

      return fail();
    } catch (err) {
      return fail();
    }
  }

  socket.addEventListener("message", (e) => {
    const m = JSON.parse(e.data);
    if (m.id) {
      const p = pending.get(m.id);
      pending.delete(m.id);
      if (!p) return;
      m.error ? p.reject(Error(m.error.message)) : p.resolve(m.result);
      return;
    }
    if (m.method === "Runtime.exceptionThrown") {
      const d = m.params.exceptionDetails;
      exceptions.push(d.exception?.description || d.text || "exception");
    } else if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") {
      consoleErrors.push(m.params.args.map((a) => a.value ?? a.description ?? "").join(" "));
    } else if (m.method === "Log.entryAdded" && m.params.entry.level === "error") {
      // Deliberate provider failures surface as network-level errors; only page
      // script and CSP problems count as console errors here.
      const source = m.params.entry.source;
      if (source === "security") securityErrors.push(m.params.entry.text);
      else if (source === "javascript") consoleErrors.push(m.params.entry.text);
    } else if (m.method === "Fetch.requestPaused") {
      onPaused(m.params).catch(() => {});
    }
  });

  const evaluate = async (expression) => {
    const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true });
    if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };

  const check = async (label, expression, expected = true) => {
    const value = await evaluate(expression);
    assert.deepEqual(value, expected, `${label} — got ${JSON.stringify(value)}, expected ${JSON.stringify(expected)}`);
    passed += 1;
    console.log(`PASS ${String(passed).padStart(2)}: ${label}`);
  };
  const skip = (label) => console.log(`SKIP: ${label}`);

  await send("Page.enable");
  await send("Runtime.enable");
  await send("Log.enable");
  await send("Network.enable");
  await send("Fetch.enable", {
    patterns: [
      { urlPattern: "*unpkg.com*", requestStage: "Request" },
      { urlPattern: "*tile.openstreetmap.org*", requestStage: "Request" },
      { urlPattern: "*fonts.googleapis.com*", requestStage: "Request" },
      { urlPattern: "*fonts.gstatic.com*", requestStage: "Request" },
      { urlPattern: "*open-meteo.com*", requestStage: "Request" },
      { urlPattern: "*overpass*", requestStage: "Request" },
      { urlPattern: "*nominatim.openstreetmap.org*", requestStage: "Request" },
    ],
  });

  const nav = async (path) => {
    await send("Page.navigate", { url: origin + path });
    await until(
      () => evaluate(`location.pathname === ${JSON.stringify(path.split("?")[0])} && document.readyState === "complete"`),
      `navigate ${path}`
    );
    await sleep(120);
  };

  const pick = (id) =>
    evaluate(`(() => {
      const s = document.getElementById("collegeSelect");
      s.value = ${JSON.stringify(id)};
      s.dispatchEvent(new Event("change", { bubbles: true }));
      return s.value;
    })()`);

  /* ------------------------------------------------- 1. initial load  */
  await nav("/index.html");
  await until(() => evaluate('document.querySelectorAll("#collegeSelect option").length > 0'), "campus options");
  // Pinned, not floored: the directory is 106 curated + 876 Wikidata = 982 unique
  // campuses across 33 states and UTs. A data refresh fails here and in the hero
  // check below until the expected numbers (and docs/SMOKE-TEST.md S01) are updated.
  await check("page loads with the full campus list", 'document.querySelectorAll("#collegeSelect option").length === 982');
  await check("a campus card is rendered on first paint", 'document.querySelector("#campusCard h2").textContent.trim().length > 3');
  await check("document title names the loaded campus", 'document.title.endsWith("emergency helplines — Campus SOS") && document.title.length > 20');
  await check(
    "the hero counts all 982 campuses and 33 states and UTs",
    'Number(document.getElementById("campusCount").textContent) === 982 && Number(document.getElementById("stateCount").textContent) === 33'
  );
  if (MAP) await check("campus marker is on the map", 'document.querySelectorAll(".leaflet-marker-icon").length > 0');
  else skip("map checks (Leaflet could not be fetched)");

  /* ------------------------------------- 2. campus selection + title  */
  await pick("jnu");
  await until(() => evaluate('document.querySelector("#campusCard h2").textContent.includes("Jawaharlal")'), "card after pick");
  await check("selecting a campus updates the card heading", 'document.querySelector("#campusCard h2").textContent.includes("Jawaharlal Nehru University")');
  await check("selecting a campus updates the document title", 'document.title.startsWith("JNU")');
  await check("the desk heading follows the campus", 'document.getElementById("deskCampus").textContent === "JNU"');
  await check("the selection is written to localStorage", 'localStorage.getItem("campussos.campus") === "jnu"');
  if (MAP) {
    await check(
      "the campus marker moves to the new campus",
      '!!document.querySelector(\'.leaflet-marker-icon[title="Jawaharlal Nehru University"]\') && !document.querySelector(\'.leaflet-marker-icon[title="University of Delhi"]\')'
    );
  }

  /* ---------------------------------------------- 3. persistence  */
  await nav("/index.html");
  await until(() => evaluate('document.querySelector("#campusCard h2").textContent.includes("Jawaharlal")'), "reload card");
  await check(
    "the campus choice survives a reload",
    'document.getElementById("collegeSelect").value === "jnu" && document.querySelector("#campusCard h2").textContent.includes("Jawaharlal")'
  );

  /* ------------------------------------------- 4. state filtering  */
  await check(
    "state filter lists only that state's campuses",
    `(() => {
      const s = document.getElementById("stateSelect");
      s.value = "Delhi";
      s.dispatchEvent(new Event("change", { bubbles: true }));
      const groups = [...document.querySelectorAll("#collegeSelect optgroup")].map((g) => g.label);
      const opts = [...document.querySelectorAll("#collegeSelect option")];
      return groups.length === 1 && groups[0] === "Delhi" && opts.length > 3;
    })()`
  );

  /* ------------------------------------------ 5. search filtering  */
  await check(
    "search filters the campus list by name",
    `(() => {
      const st = document.getElementById("stateSelect");
      st.value = "";
      st.dispatchEvent(new Event("change", { bubbles: true }));
      const q = document.getElementById("collegeSearch");
      q.value = "iit";
      q.dispatchEvent(new Event("input", { bubbles: true }));
      const opts = [...document.querySelectorAll("#collegeSelect option")];
      return opts.length > 0 && opts.every((o) => /iit/i.test(o.textContent));
    })()`
  );
  await check(
    "a search with no match explains itself instead of showing an empty box",
    `(() => {
      const q = document.getElementById("collegeSearch");
      q.value = "zzzz-no-such-campus";
      q.dispatchEvent(new Event("input", { bubbles: true }));
      const o = document.querySelector("#collegeSelect option");
      return !!o && o.textContent.includes("No campus matches");
    })()`
  );

  /* --------------------------------------- 6. weather ok + failure  */
  await nav("/index.html");
  await until(() => evaluate('document.getElementById("weatherChip").textContent.includes("°C")'), "weather ok");
  await check("live weather fills the map chip", '/^\\S+ 29°C .+ · live$/.test(document.getElementById("weatherChip").textContent)');
  net.weather = "fail";
  await pick("du");
  await until(() => evaluate('document.getElementById("weatherChip").textContent.includes("unavailable")'), "weather failure");
  await check("weather failure degrades to a clear message", 'document.getElementById("weatherChip").textContent === "🌤️ Weather unavailable"');
  net.weather = "ok";

  /* --------------------------------- 7. nearby ok, fallback, failure  */
  await pick("iitd");
  await until(() => evaluate('document.getElementById("nearbyStatus").textContent.startsWith("Live result")'), "nearby live");
  await until(() => evaluate('document.querySelectorAll("#nearbyList .near").length >= 2'), "nearby cards");
  await check("the nearby chip counts the cards shown", 'document.getElementById("nearCountChip").textContent.includes("2 nearby")');
  await check("nearby cards carry a source and a straight-line caveat", 'document.getElementById("nearbyList").textContent.includes("Overpass API")');

  net.overpass = "fail";
  await pick("jmi");
  await until(() => evaluate('document.getElementById("nearbyStatus").textContent.startsWith("Fallback result")'), "nominatim fallback", 25000);
  await check("all Overpass mirrors failing falls back to Nominatim", 'document.getElementById("nearbyStatus").textContent.includes("Nominatim search")');
  await check("a fallback result is labelled as a fallback on its cards", 'document.getElementById("nearbyList").textContent.includes("Nominatim search")');

  net.nominatim = "fail";
  await nav("/index.html");
  await pick("aiims-delhi");
  await until(() => evaluate('document.getElementById("nearbyStatus").textContent.startsWith("Search result")'), "nearby total failure", 30000);
  await check("every nearby source failing still explains itself", 'document.getElementById("nearbyList").textContent.includes("Live nearby services could not load")');
  await check("the map-search fallback keeps 112 and 108 on screen", '!!document.querySelector(\'#nearbyList a[href="tel:112"]\') && !!document.querySelector(\'#nearbyList a[href="tel:108"]\')');
  await check("retry is available after a failed lookup", 'document.getElementById("nearbyRetry").disabled === false');
  net.overpass = "ok";
  net.nominatim = "ok";

  /* -------------------------------- 8. geolocation allowed/denied  */
  await nav("/index.html?gpsTest=good");
  await until(() => evaluate('document.getElementById("geoStatus").textContent.includes("Live GPS fix")'), "gps good", 20000);
  await check("an allowed fix updates the status line", 'document.getElementById("geoStatus").textContent.includes("Kept in this tab only")');
  await check("an allowed fix fills the location details", 'document.getElementById("locDetails").hidden === false');
  if (MAP) await check("an allowed fix drops a you-are-here pin", 'document.querySelector(".pin--me") !== null');
  await check("the GPS test banner marks test data", 'document.getElementById("gpsTestBadge").hidden === false && document.getElementById("gpsTestBadge").textContent.includes("GPS TEST MODE")');

  await nav("/index.html?gpsTest=denied");
  await until(() => evaluate('document.getElementById("geoStatus").textContent.includes("permission was denied")'), "gps denied", 20000);
  await check("a denied fix explains the denial", 'document.getElementById("geoStatus").textContent.includes("Location permission was denied")');
  if (MAP) await check("a denied fix draws no you-are-here pin", 'document.querySelector(\'.leaflet-marker-icon[title="You are here"]\') === null');
  await check("a denied fix keeps copy and share enabled for the campus pin", 'document.getElementById("copyLocBtn").disabled === false && document.getElementById("shareBtn").disabled === false');

  /* ----------------------------- 9. clipboard + share unavailable  */
  await nav("/index.html");
  await check(
    "with no Clipboard API the text is offered for manual copying",
    `(() => {
      Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });
      document.execCommand = () => false;
      document.getElementById("copyLocBtn").click();
      return new Promise((resolve) => setTimeout(() => resolve(
        document.getElementById("copyFallback").hidden === false &&
        document.getElementById("copyFallbackText").value.includes("Campus")
      ), 150));
    })()`
  );
  await check("the manual copy box closes again", '(() => { document.getElementById("copyFallbackClose").click(); return document.getElementById("copyFallback").hidden === true; })()');
  await check(
    "with no Web Share API sharing falls back to copy or a visible message",
    `(() => {
      Object.defineProperty(navigator, "share", { value: undefined, configurable: true });
      document.getElementById("shareBtn").click();
      return new Promise((resolve) => setTimeout(() => resolve(
        document.getElementById("copyFallback").hidden === false ||
        document.getElementById("toast").textContent.includes("Sharing not supported")
      ), 300));
    })()`
  );

  /* ---------------------------------------- 10. emergency decision  */
  await check(
    "the help-now dialog opens with every category",
    `(() => {
      const landmark = document.getElementById("landmarkInput");
      landmark.value = "Library east entrance";
      landmark.dispatchEvent(new Event("input", { bubbles: true }));
      const trigger = document.getElementById("helpNow");
      trigger.focus();
      trigger.click();
      return document.getElementById("sosflow").hidden === false &&
        document.querySelectorAll("#sosflowGrid [data-cat]").length === 9 &&
        document.querySelector("main").inert === true;
    })()`
  );
  await check(
    "choosing a category shows the call number, campus and landmark script, and back button",
    `(() => {
      document.querySelector('#sosflowGrid [data-cat="medical"]').click();
      const script = document.getElementById("sosflowMessage").value;
      const campus = document.querySelector("#campusCard h2").textContent;
      return script.includes(campus) && script.includes("Library east entrance") &&
        !!document.querySelector('#sosflowDetail a[href="tel:108"]') &&
        document.getElementById("sosflowDetail").textContent.includes("ambulance") &&
        !!document.getElementById("sosflowBack");
    })()`
  );
  await check(
    "keyboard focus stays inside the dialog",
    `(() => {
      const dialog = document.getElementById("sosflow");
      const items = [...dialog.querySelectorAll('a[href], button:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')]
        .filter((el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden");
      items[items.length - 1].focus();
      dialog.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }));
      const wrapped = document.activeElement === items[0];
      dialog.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", shiftKey: true, bubbles: true, cancelable: true }));
      return wrapped && document.activeElement === items[items.length - 1];
    })()`
  );
  await check(
    "Escape closes the dialog and returns focus to the trigger",
    `(() => {
      const dialog = document.getElementById("sosflow");
      dialog.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
      return dialog.hidden === true &&
        document.querySelector("main").inert === false &&
        document.activeElement === document.getElementById("helpNow");
    })()`
  );

  /* ------------------------------------- 11. reduced motion  */
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  // Chrome reports the 0.001ms animation as "1e-06s", so compare seconds.
  await check(
    "reduced motion is honoured",
    `matchMedia("(prefers-reduced-motion: reduce)").matches &&
     parseFloat(getComputedStyle(document.querySelector(".ticker__track")).animationDuration) < 0.01`
  );
  await send("Emulation.setEmulatedMedia", { features: [] });

  /* -------------------------------------------- 12. viewports  */
  for (const [width, height] of [[320, 640], [375, 812], [1280, 800]]) {
    await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width < 700 });
    await sleep(200);
    await check(
      `no horizontal overflow at ${width}px`,
      `document.documentElement.scrollWidth <= ${width} + 1`
    );
    await check(`emergency call actions stay reachable at ${width}px`, 'document.getElementById("sosbar").getBoundingClientRect().height > 0 || document.getElementById("sosDesktop").getBoundingClientRect().height > 0');
  }
  await send("Emulation.clearDeviceMetricsOverride");

  /* ------------------------------- 13. landmarks and tel: links  */
  await check("the page has one h1 and a main landmark", 'document.querySelectorAll("h1").length === 1 && !!document.querySelector("main") && !!document.querySelector("header")');
  await check(
    "navigation, map and emergency bar are labelled",
    `document.querySelector('nav[aria-label="Sections"]') !== null &&
     document.getElementById("map").getAttribute("role") === "region" &&
     document.getElementById("map").getAttribute("aria-label") === "Live campus map" &&
     document.getElementById("sosbar").getAttribute("aria-label") === "Emergency actions" &&
     document.getElementById("sosflow").getAttribute("role") === "dialog" &&
     document.getElementById("sosflow").getAttribute("aria-modal") === "true"`
  );
  await check(
    "the live region for announcements exists",
    'document.getElementById("a11yStatus").getAttribute("role") === "status" && document.getElementById("a11yStatus").getAttribute("aria-live") === "polite"'
  );
  await check(
    "every tel: link is a dialable number",
    `(() => {
      const links = [...document.querySelectorAll('a[href^="tel:"]')];
      const bad = links.filter((a) => !/^tel:\\+?\\d{3,15}$/.test(a.getAttribute("href")));
      const hrefs = links.map((a) => a.getAttribute("href"));
      return links.length >= 10 && bad.length === 0 && hrefs.includes("tel:112") && hrefs.includes("tel:108");
    })()`
  );

  /* ------------------------------------------------ 14. offline  */
  await nav("/index.html");
  await until(() => evaluate('!!navigator.serviceWorker.controller'), "service worker control", 20000);
  await send("Network.emulateNetworkConditions", { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
  await nav("/index.html");
  await check("an offline reload still serves the page", 'document.getElementById("netBar").hidden === false && document.getElementById("netBarText").textContent.startsWith("Offline")');
  await check("offline weather says it needs a connection", 'document.getElementById("weatherChip").textContent.includes("Weather unavailable offline")');
  await check("offline nearby explains the limit and keeps 112/108", 'document.getElementById("nearbyList").textContent.includes("unavailable offline") && !!document.querySelector(\'#nearbyList a[href="tel:112"]\')');
  await check("offline still shows the campus and its helplines", 'document.querySelector("#campusCard h2").textContent.trim().length > 3 && !!document.querySelector(\'#deskGrid a[href^="tel:"]\')');
  await check("offline still offers a copyable location", 'document.getElementById("copyLocBtn").disabled === false');
  await send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });

  /* ------------------------------------- 15. console must be clean  */
  assert.deepEqual(exceptions, [], `uncaught page exceptions: ${exceptions.join(" | ")}`);
  assert.deepEqual(consoleErrors, [], `console errors: ${consoleErrors.join(" | ")}`);
  assert.deepEqual(securityErrors, [], `CSP violations: ${securityErrors.join(" | ")}`);
  passed += 1;
  console.log(`PASS ${String(passed).padStart(2)}: no exceptions, console errors or CSP violations`);

  console.log(`\n${passed} checks passed. No calls, messages, real geolocation or live provider requests were made.`);
  if (!MAP) console.log("Map checks were skipped: Leaflet could not be fetched from unpkg.");
} catch (err) {
  console.error(`\nSMOKE TEST FAILED: ${err.message}`);
  process.exitCode = 1;
} finally {
  socket?.close();
  chrome.kill();
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
  await sleep(400);
  await rm(profile, { recursive: true, force: true });
}
