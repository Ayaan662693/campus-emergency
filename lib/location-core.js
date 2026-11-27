/* Campus SOS — pure location helpers.
 * No dependencies, no bundler. Loaded before app.js and attached to window so the
 * browser and the Node test file can use exactly the same logic.
 */
(function (global) {
  "use strict";

  // Open Location Code alphabet: no I, L, O or U.
  const OLC_ALPHABET = "23456789CFGHJMPQRVWX";
  const OLC_RESOLUTIONS = [20, 1, 0.05, 0.0025, 0.000125];
  const OLC_SEPARATOR = "+";

  // Plain-language messages for the three GeolocationPositionError codes.
  const GEO_ERRORS = {
    1: "Location permission was denied. You can use the campus location or enter a landmark manually.",
    2: "Your device could not determine a GPS location. You can use the campus location or enter a landmark manually.",
    3: "GPS took too long to respond. Try again or use the campus location.",
  };

  function normalizeLng(lng) {
    let value = lng;
    while (value < -180) value += 360;
    while (value >= 180) value -= 360;
    return value;
  }

  // 10-digit Open Location Code (~13.9 m × 13.9 m cell), formatted AAAA0000+00.
  // Returns null for unusable input so callers can honestly say "unavailable"
  // instead of displaying a made-up value.
  function encodePlusCode(lat, lng, digits = 10) {
    if (typeof lat !== "number" || typeof lng !== "number") return null;
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    if (lat < -90 || lat > 90) return null;
    if (digits < 2 || digits > 10 || digits % 2 !== 0) return null;

    let latVal = lat + 90;
    let lngVal = normalizeLng(lng) + 180;
    let code = "";

    for (let i = 0; i < digits / 2; i += 1) {
      const res = OLC_RESOLUTIONS[i];
      // The tiny epsilon only absorbs binary floating-point noise, so a point that
      // sits exactly on a cell edge lands in the cell that actually contains it.
      const dLat = Math.floor(latVal / res + 1e-9);
      const dLng = Math.floor(lngVal / res + 1e-9);
      if (dLat < 0 || dLat > 19 || dLng < 0 || dLng > 19) return null;
      code += OLC_ALPHABET.charAt(dLat) + OLC_ALPHABET.charAt(dLng);
      latVal -= dLat * res;
      lngVal -= dLng * res;
    }

    return code.slice(0, 8) + OLC_SEPARATOR + code.slice(8);
  }

  // Decoder is used by the tests to prove the encoder is sane (round-trip),
  // and by anyone who needs the cell bounds.
  function decodePlusCode(code) {
    if (typeof code !== "string") return null;
    const clean = code.replace(OLC_SEPARATOR, "");
    if (!clean || clean.length < 2 || clean.length % 2 !== 0 || clean.length > 10) return null;

    let lat = -90;
    let lng = -180;
    for (let i = 0; i < clean.length / 2; i += 1) {
      const dLat = OLC_ALPHABET.indexOf(clean.charAt(i * 2));
      const dLng = OLC_ALPHABET.indexOf(clean.charAt(i * 2 + 1));
      if (dLat < 0 || dLng < 0) return null;
      lat += dLat * OLC_RESOLUTIONS[i];
      lng += dLng * OLC_RESOLUTIONS[i];
    }

    const res = OLC_RESOLUTIONS[clean.length / 2 - 1];
    return { lat, lng, latLo: lat, latHi: lat + res, lngLo: lng, lngHi: lng + res, resolution: res };
  }

  // "Under 50 m", "50–200 m", "Over 200 m" → three plain-language bands.
  function accuracyBand(accuracy) {
    if (typeof accuracy !== "number" || !Number.isFinite(accuracy)) return null;
    if (accuracy < 50) return { id: "good", label: "Good GPS accuracy" };
    if (accuracy <= 200) return { id: "moderate", label: "Moderate GPS accuracy" };
    return { id: "low", label: "Low GPS accuracy — use a landmark" };
  }

  // A GPS fix with unknown accuracy must never be called "exact".
  function confidenceLabel(loc) {
    if (!loc) return null;
    if (loc.source !== "gps") return "Campus location";
    if (typeof loc.accuracy === "number" && Number.isFinite(loc.accuracy) && loc.accuracy < 50) {
      return "Exact GPS location";
    }
    return "Approximate location";
  }

  function mapsLink(lat, lng) {
    return `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
  }

  function osmLink(lat, lng) {
    return `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=17/${lat}/${lng}`;
  }

  function buildEmergencyMessage(loc, campusName, landmark) {
    if (!loc) return "";
    const near = landmark ? `, near ${landmark}` : "";
    const hasAccuracy = loc.source === "gps" && typeof loc.accuracy === "number" && Number.isFinite(loc.accuracy);
    const tail = hasAccuracy
      ? ` GPS accuracy: approximately ${Math.round(loc.accuracy)} metres.`
      : " This is the campus pin, not a live GPS fix.";
    return `Emergency at ${campusName}${near}. My location: ${mapsLink(loc.lat, loc.lng)}.${tail}`;
  }

  // Clipboard is optional: the Clipboard API, then execCommand, then an honest false.
  async function copyText(text) {
    const nav = typeof navigator !== "undefined" ? navigator : null;
    const doc = typeof document !== "undefined" ? document : null;

    try {
      if (nav && nav.clipboard && typeof nav.clipboard.writeText === "function") {
        await nav.clipboard.writeText(text);
        return true;
      }
    } catch (_) { /* fall through to the legacy path */ }

    if (!doc || typeof doc.createElement !== "function" || typeof doc.execCommand !== "function") {
      return false;
    }
    try {
      const ta = doc.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.top = "-1000px";
      doc.body.appendChild(ta);
      ta.select();
      const ok = doc.execCommand("copy");
      ta.remove();
      return Boolean(ok);
    } catch (_) {
      return false;
    }
  }

  const api = {
    encodePlusCode,
    decodePlusCode,
    accuracyBand,
    confidenceLabel,
    mapsLink,
    osmLink,
    buildEmergencyMessage,
    copyText,
    GEO_ERRORS,
    OLC_ALPHABET,
  };

  if (typeof window !== "undefined") {
    window.CampusLocationCore = api;
  } else {
    global.CampusLocationCore = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
