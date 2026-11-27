/* Campus SOS — pure nearby-service helpers.
 * No dependencies, no bundler. Loaded before app.js and attached to window so the
 * browser and the Node test file exercise exactly the same validation, dedupe,
 * cache and retry logic.
 *
 * Nothing here touches the DOM: every function takes and returns plain data, so a
 * malformed or hostile map response can be checked without a browser.
 */
(function (global) {
  "use strict";

  const LIMITS = {
    radiusKm: 3,
    // Overpass rounds its search circle, so a place just past the radius is kept.
    slackKm: 0.5,
    maxResults: 16,
    maxElements: 500,
    maxBodyChars: 2000000,
    // The global deadline is below the sum of the provider timeouts so the page
    // answers with a fallback instead of waiting forever.
    perMirrorMs: 7000,
    nominatimMs: 8000,
    deadlineMs: 18000,
    // All Overpass mirrors together get this slice, so busy or dead mirrors can
    // never consume the whole deadline and starve the Nominatim fallback.
    overpassMs: 9000,
    retryBaseMs: 700,
    dedupeNameM: 250,
    dedupeTypeM: 60,
    cacheVersion: "v3",
  };

  // The OSM amenity values this page can render. scripts/test-nearby.mjs keeps
  // this list and AMENITY in app.js from drifting apart.
  const AMENITY_TYPES = ["hospital", "clinic", "police", "pharmacy", "fire_station"];

  const isAmenityType = (type) => AMENITY_TYPES.indexOf(type) !== -1;
  const isFiniteNumber = (value) => typeof value === "number" && Number.isFinite(value);
  const isCoordinate = (lat, lng) =>
    isFiniteNumber(lat) && isFiniteNumber(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;

  // Names, hours and phone strings come from a public, editable database: control
  // characters are flattened, length is capped, and markup is escaped at render.
  function clampText(value, max) {
    return String(value ?? "")
      .replace(/[\u0000-\u001f\u007f]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, max);
  }

  function normalizePlaceName(value) {
    return clampText(value, 120)
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  }

  // A number is shown only when it looks dialable. OSM semicolon lists are cut to
  // the first entry so a "phone; mobile" pair never becomes one tel: link.
  function sanitizePhone(raw) {
    const first = String(raw ?? "").split(/[;,]/, 1)[0].trim();
    if (!first || first.length > 40) return "";
    const digits = first.replace(/[^\d+]/g, "");
    if (!/^\+?\d{3,15}$/.test(digits)) return "";
    if (digits.startsWith("+")) return /^\+\d{8,15}$/.test(digits) ? digits : "";
    return /^(?:\d{3,5}|\d{10,13})$/.test(digits) ? digits : "";
  }

  function safeHttpUrl(value) {
    try {
      const url = new URL(String(value));
      if (url.protocol !== "https:" && url.protocol !== "http:") return "";
      if (url.username || url.password || url.href.length > 500) return "";
      return url.href;
    } catch (_) {
      return "";
    }
  }

  function safeHours(raw) {
    const text = clampText(raw, 80);
    return /^[0-9a-z :;,.+\-/]+$/i.test(text) ? text : "";
  }

  function distanceKm(a, b) {
    const R = 6371;
    const dLat = ((b[0] - a[0]) * Math.PI) / 180;
    const dLng = ((b[1] - a[1]) * Math.PI) / 180;
    const sinLat = Math.sin(dLat / 2) ** 2;
    const sinLng = Math.sin(dLng / 2) ** 2;
    const s =
      sinLat + Math.cos((a[0] * Math.PI) / 180) * Math.cos((b[0] * Math.PI) / 180) * sinLng;
    return 2 * R * Math.asin(Math.sqrt(s));
  }

  // The single gate every service passes through, whether it came from Overpass, a
  // Nominatim row or sessionStorage. `dist` is always recomputed by buildCandidate,
  // but a cached entry carries its own, so it is range-checked here too.
  function sanitizeService(service) {
    if (!service || typeof service !== "object") return null;
    const type = isAmenityType(service.type) ? service.type : "";
    const name = clampText(service.name, 120);
    const lat = Number(service.lat);
    const lng = Number(service.lng);
    const dist = Number(service.dist);
    if (!type || name.length < 2) return null;
    if (!isCoordinate(lat, lng)) return null;
    if (!isFiniteNumber(dist) || dist < 0 || dist > LIMITS.radiusKm + LIMITS.slackKm) return null;
    return {
      name,
      type,
      lat,
      lng,
      dist,
      phone: sanitizePhone(service.phone),
      hours: safeHours(service.hours),
      source: service.source === "nominatim" ? "nominatim" : "overpass",
    };
  }

  function sortAndTrim(list) {
    return list.sort((a, b) => a.dist - b.dist).slice(0, LIMITS.maxResults);
  }

  // Builds a card-ready service from raw, untrusted fields, or null when the place
  // is outside the radius or unusable.
  function buildCandidate({ name, type, lat, lng, phone, hours, source, campus }) {
    if (!isAmenityType(type) || !isCoordinate(lat, lng)) return null;
    if (!campus || !isCoordinate(campus.lat, campus.lng)) return null;
    return sanitizeService({
      name,
      type,
      lat,
      lng,
      phone,
      hours,
      source,
      dist: distanceKm([campus.lat, campus.lng], [lat, lng]),
    });
  }

  // Normalized name plus a short distance: the same place returned twice, or two
  // records at the same coordinates, becomes one card.
  function addCandidate(list, candidate) {
    for (const existing of list) {
      if (existing.type !== candidate.type) continue;
      const metres = distanceKm([existing.lat, existing.lng], [candidate.lat, candidate.lng]) * 1000;
      if (metres <= LIMITS.dedupeTypeM) return false;
      if (metres <= LIMITS.dedupeNameM && normalizePlaceName(existing.name) === normalizePlaceName(candidate.name)) {
        return false;
      }
    }
    list.push(candidate);
    return true;
  }

  // null means "this mirror sent something that is not an Overpass answer", which
  // lets the caller try the next mirror instead of showing an empty result.
  function normalizeOverpassPayload(payload, campus) {
    if (!payload || typeof payload !== "object" || !Array.isArray(payload.elements)) return null;
    const elements = payload.elements.slice(0, LIMITS.maxElements);
    if (!elements.length && /error|timeout|out of memory/i.test(String(payload.remark || ""))) return null;

    const list = [];
    for (const element of elements) {
      if (!element || typeof element !== "object") continue;
      const tags = element.tags && typeof element.tags === "object" ? element.tags : {};
      const candidate = buildCandidate({
        name: tags.name || tags["name:en"],
        type: tags.amenity,
        lat: element.lat ?? element.center?.lat,
        lng: element.lon ?? element.center?.lon,
        phone: tags.phone || tags["contact:phone"] || tags["contact:mobile"] || tags.mobile,
        hours: tags.opening_hours,
        source: "overpass",
        campus,
      });
      if (candidate) addCandidate(list, candidate);
    }
    return sortAndTrim(list);
  }

  function normalizeNominatimRow(row, fallbackType, campus) {
    if (!row || typeof row !== "object") return null;
    const lat = Number(row.lat);
    const lng = Number(row.lon);
    if (!isCoordinate(lat, lng)) return null;
    const tags = row.extratags && typeof row.extratags === "object" ? row.extratags : {};
    return buildCandidate({
      name: row.name || String(row.display_name || "").split(",")[0],
      type: isAmenityType(row.type) ? row.type : fallbackType,
      lat,
      lng,
      phone: tags.phone || tags["contact:phone"] || tags.mobile,
      hours: tags.opening_hours,
      source: "nominatim",
      campus,
    });
  }

  /* ------------------------------------------------------------ session cache */

  function cacheKey(id) {
    return `campussos.nearby.${LIMITS.cacheVersion}.${id}`;
  }

  // A stored entry is re-validated on the way out: a corrupted or edited record can
  // never become a card, a link or a phone number.
  function sanitizeCache(data) {
    if (!data || !isFiniteNumber(data.savedAt) || !Array.isArray(data.list)) return null;
    const list = data.list.map(sanitizeService).filter(Boolean);
    if (!list.length && data.list.length) return null;
    return { list, savedAt: data.savedAt, source: data.source === "nominatim" ? "nominatim" : "overpass" };
  }

  function readCache(storage, id) {
    try {
      const raw = storage.getItem(cacheKey(id));
      return raw ? sanitizeCache(JSON.parse(raw)) : null;
    } catch (_) {
      return null;
    }
  }

  function writeCache(storage, id, entry) {
    try {
      storage.setItem(cacheKey(id), JSON.stringify(entry));
      return true;
    } catch (_) {
      // Session storage is optional (private mode, quota): the page still works.
      return false;
    }
  }

  /* --------------------------------------------------------------- aborts */

  function abortError() {
    return new DOMException("Aborted", "AbortError");
  }

  function delay(ms, signal) {
    return new Promise((resolve, reject) => {
      if (signal.aborted) {
        reject(abortError());
        return;
      }
      const onAbort = () => {
        clearTimeout(timer);
        reject(abortError());
      };
      const timer = setTimeout(() => {
        signal.removeEventListener("abort", onAbort);
        resolve();
      }, ms);
      signal.addEventListener("abort", onAbort, { once: true });
    });
  }

  // Ties the caller's signal (campus change or the global deadline) to a
  // per-provider timeout. AbortSignal.any() is used where the browser has it.
  function requestSignal(signal, ms) {
    if (typeof AbortSignal.any === "function") {
      return AbortSignal.any([signal, AbortSignal.timeout(ms)]);
    }
    const controller = new AbortController();
    const abort = (reason) => {
      if (!controller.signal.aborted) controller.abort(reason);
    };
    const timer = setTimeout(() => abort(new DOMException("Timed out", "TimeoutError")), ms);
    controller.signal.addEventListener("abort", () => clearTimeout(timer), { once: true });
    if (signal.aborted) abort(signal.reason);
    else signal.addEventListener("abort", () => abort(signal.reason), { once: true });
    return controller.signal;
  }

  function isRetryableStatus(status) {
    return status === 408 || status === 425 || status === 429 || status >= 500;
  }

  async function withBackoff(task, { signal, retries = 0, baseMs = LIMITS.retryBaseMs } = {}) {
    let lastErr = new Error("request failed");
    for (let attempt = 0; attempt <= retries; attempt += 1) {
      if (signal.aborted) throw abortError();
      try {
        return await task(attempt);
      } catch (err) {
        lastErr = err;
        if (signal.aborted) throw abortError();
        if (attempt === retries) break;
        // A host that timed out will not answer on a second try either: move on to
        // the next mirror instead of spending the budget twice on the same one.
        if (err.name === "TimeoutError" || err.name === "AbortError") break;
        if (err.status && !isRetryableStatus(err.status)) break;
        await delay(baseMs * 2 ** attempt, signal);
      }
    }
    throw lastErr;
  }

  async function readJson(res) {
    const text = await res.text();
    if (text.length > LIMITS.maxBodyChars) throw new Error("response too large");
    try {
      return JSON.parse(text);
    } catch (_) {
      throw new Error("malformed JSON");
    }
  }

  /* -------------------------------------------------------- plain-language UI */

  function friendlyError(err) {
    if (!err) return "The live map service did not answer.";
    if (err.name === "TimeoutError" || err.name === "AbortError") {
      return "The live map service did not answer before the deadline.";
    }
    if (err.status === 429) return "The live map service is rate-limiting requests right now.";
    if (typeof err.status === "number" && err.status >= 500) {
      return "The live map service is temporarily unavailable.";
    }
    if (/malformed JSON|unexpected payload|response too large/i.test(err.message || "")) {
      return "The live map service returned an unreadable response.";
    }
    return "The live map service could not be reached.";
  }

  const api = {
    LIMITS,
    AMENITY_TYPES,
    isAmenityType,
    clampText,
    normalizePlaceName,
    sanitizePhone,
    safeHttpUrl,
    safeHours,
    distanceKm,
    sanitizeService,
    sortAndTrim,
    buildCandidate,
    addCandidate,
    normalizeOverpassPayload,
    normalizeNominatimRow,
    cacheKey,
    sanitizeCache,
    readCache,
    writeCache,
    abortError,
    delay,
    requestSignal,
    isRetryableStatus,
    withBackoff,
    readJson,
    friendlyError,
  };

  if (typeof window !== "undefined") {
    window.CampusNearbyCore = api;
  } else {
    global.CampusNearbyCore = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
