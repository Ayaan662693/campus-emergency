/* Campus SOS — optional campus emergency profile + contact reliability.
 *
 * Every campus in COLLEGES still works with only the original fields
 * (id, name, short, city, state, kind, est, site, lat, lng, accuracy). The two
 * blocks below are entirely optional and only IIT Delhi ships an example.
 *
 * Schema, as written by a human in data/seed.json (every field is optional):
 *
 *   campus.profileExample: true            // marks demo data, never real info
 *   campus.emergency: {
 *     security, campusClinic, ambulance, fireControl,
 *     womenCell, antiRagging, counsellor, reporting, officialDirectory
 *   }                                      // each one is a contact object
 *
 *   contact: {
 *     label:              "Campus security control room"
 *     phone:              "+91 11 2659 1000"   // empty string if unknown — never guess
 *     email:              "security@example.ac.in"
 *     url:                "https://example.ac.in/security"
 *     hours:              "24×7"
 *     sourceUrl:          "https://example.ac.in/security"   // where it was read
 *     verifiedAt:         "2025-03-12"                       // ISO date of that check
 *     verificationStatus: "institution_verified" | "official_website"
 *                       | "community_submitted" | "needs_review"
 *   }
 *
 *   campus.infrastructure: {
 *     gates, securityPosts, clinics, ambulanceBays, aedLocations,
 *     assemblyPoints, accessibleEntrances, hostels   // arrays of { name, note? }
 *     evacuationMapUrl, disasterPlanUrl              // http(s) links
 *   }
 *
 * Rules enforced below, not just documented:
 *   · nothing is invented — a missing phone stays missing
 *   · "Institution verified" is downgraded unless a source URL and check date exist
 *   · only http(s) URLs survive, so a data file cannot smuggle in javascript:
 *   · a phone is dialled in one tap only when its source is the institution or an
 *     official website — community and unreviewed numbers are shown, not linked
 */
(function (global) {
  "use strict";

  const EMERGENCY_SLOTS = [
    { key: "security", label: "Security" },
    { key: "campusClinic", label: "Campus clinic" },
    { key: "ambulance", label: "Ambulance" },
    { key: "fireControl", label: "Fire control" },
    { key: "womenCell", label: "Women's cell" },
    { key: "antiRagging", label: "Anti-ragging" },
    { key: "counsellor", label: "Counsellor" },
    { key: "reporting", label: "Reporting desk" },
    { key: "officialDirectory", label: "Official directory" },
  ];

  const CONTACT_STATUS = {
    institution_verified: { id: "institution_verified", label: "Institution verified", tone: "verified" },
    official_website: { id: "official_website", label: "Official website", tone: "official" },
    community_submitted: { id: "community_submitted", label: "Community submitted", tone: "community" },
    needs_review: { id: "needs_review", label: "Needs review", tone: "review" },
  };

  // Where the details came from, shown next to the verification status.
  const SOURCE_TYPE = {
    institution_verified: "Institution source",
    official_website: "Official website",
    community_submitted: "Community submission",
    needs_review: "Source not stated",
  };

  // One-tap dialling is limited to sources the institution itself published.
  const CALLABLE_STATUSES = new Set(["institution_verified", "official_website"]);

  // Map layers: key → { label, icon }. The icon is always shown beside the text,
  // so no layer is identified by colour alone.
  const INFRASTRUCTURE = {
    gates: { label: "Emergency gates", icon: "🚪" },
    securityPosts: { label: "Security posts", icon: "🛡️" },
    clinics: { label: "Campus clinic", icon: "🩺" },
    ambulanceBays: { label: "Ambulance bay", icon: "🚑" },
    aedLocations: { label: "AED", icon: "⚡" },
    fireEquipment: { label: "Fire equipment", icon: "🧯" },
    assemblyPoints: { label: "Assembly points", icon: "🏁" },
    accessibleEntrances: { label: "Accessible entrances", icon: "♿" },
    hostels: { label: "Hostels", icon: "🏘️" },
    safeStaffedBuildings: { label: "Safe staffed buildings", icon: "🏢" },
  };

  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const NO_DATE = "Verification date unavailable.";

  function text(value) {
    return typeof value === "string" ? value.trim() : typeof value === "number" ? String(value) : "";
  }

  // Only http(s), so bad data can never inject a javascript: link.
  function safeUrl(value) {
    const raw = text(value);
    if (!/^https?:\/\//i.test(raw)) return null;
    return raw;
  }

  // A tel: link is only built from something that really looks like a number.
  function phoneHref(value) {
    const raw = text(value);
    if (!raw) return null;
    if (!/^[\d\s()+\-./]+$/.test(raw)) return null;
    const digits = raw.replace(/\D/g, "");
    if (digits.length < 3 || digits.length > 15) return null;
    return `tel:${raw.startsWith("+") ? "+" : ""}${digits}`;
  }

  function emailHref(value) {
    const raw = text(value);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(raw)) return null;
    return `mailto:${raw}`;
  }

  function isDate(value) {
    return Number.isFinite(Date.parse(text(value)));
  }

  function formatDate(value) {
    const stamp = value instanceof Date ? value.getTime() : Date.parse(text(value));
    if (!Number.isFinite(stamp)) return "";
    const d = new Date(stamp);
    return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
  }

  function formatChecked(value) {
    const shown = formatDate(value);
    return shown ? `Last checked ${shown}` : NO_DATE;
  }

  function hostOf(url) {
    const safe = safeUrl(url);
    return safe ? safe.replace(/^https?:\/\//i, "").replace(/\/.*$/, "") : "";
  }

  function hasVerificationMeta(contact) {
    return Boolean(safeUrl(contact && contact.sourceUrl) && isDate(contact.verifiedAt));
  }

  // The single place that decides what a contact may be called.
  function resolveStatus(contact) {
    const declared = CONTACT_STATUS[text(contact && contact.verificationStatus)];
    if (!declared) return CONTACT_STATUS.needs_review;
    if (declared.id === "institution_verified" && !hasVerificationMeta(contact)) {
      return CONTACT_STATUS.needs_review;
    }
    return declared;
  }

  // Returns null only when the record holds nothing a caller could use or read.
  function normalizeContact(contact) {
    if (!contact || typeof contact !== "object") return null;
    const label = text(contact.label);
    if (!label) return null;

    const phone = text(contact.phone);
    const mailto = emailHref(contact.email);
    const url = safeUrl(contact.url);
    const hours = text(contact.hours);
    if (!phone && !mailto && !url && !hours) return null;

    const status = resolveStatus(contact);
    const validTel = phoneHref(phone);
    const callable = Boolean(validTel && CALLABLE_STATUSES.has(status.id));

    return {
      label,
      hours,
      status,
      sourceType: SOURCE_TYPE[status.id],
      sourceHost: hostOf(contact.sourceUrl),
      checked: formatChecked(contact.verifiedAt),
      phone,
      tel: callable ? validTel : null,
      callable,
      email: text(contact.email),
      mailto,
      url,
      sourceUrl: safeUrl(contact.sourceUrl),
    };
  }

  // An infrastructure entry is either a plain name or an object with an optional
  // position, hours and verification. Missing fields stay empty — nothing is filled in.
  function normalizeInfraItem(item) {
    if (typeof item === "string") return text(item) ? { name: text(item) } : null;
    if (!item || typeof item !== "object") return null;
    const name = text(item.name) || text(item.label);
    if (!name) return null;

    const hasLat = item.lat !== undefined && item.lat !== null && item.lat !== "";
    const hasLng = item.lng !== undefined && item.lng !== null && item.lng !== "";
    const lat = Number(item.lat);
    const lng = Number(item.lng);
    const placed =
      hasLat && hasLng && Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;

    return {
      name,
      note: text(item.note),
      hours: text(item.hours),
      lat: placed ? lat : null,
      lng: placed ? lng : null,
      placed,
      status: resolveStatus(item),
      checked: formatChecked(item.verifiedAt),
      sourceUrl: safeUrl(item.sourceUrl),
      sourceHost: hostOf(item.sourceUrl),
    };
  }

  function normalizeProfile(campus) {
    const src = campus && typeof campus === "object" ? campus : {};
    const emergency = src.emergency && typeof src.emergency === "object" ? src.emergency : {};
    const infraSrc = src.infrastructure && typeof src.infrastructure === "object" ? src.infrastructure : {};

    const contacts = EMERGENCY_SLOTS.map((slot) => ({
      key: slot.key,
      heading: slot.label,
      contact: normalizeContact(emergency[slot.key]),
    })).filter((row) => row.contact);

    const infrastructure = Object.entries(INFRASTRUCTURE)
      .map(([key, meta]) => {
        const list = Array.isArray(infraSrc[key]) ? infraSrc[key] : [];
        const items = list.map(normalizeInfraItem).filter(Boolean);
        return items.length ? { key, label: meta.label, icon: meta.icon, items } : null;
      })
      .filter(Boolean);

    // A layer needs coordinates; entries without them stay as text on the card only.
    const layers = infrastructure
      .map((group) => ({ ...group, points: group.items.filter((item) => item.placed) }))
      .filter((group) => group.points.length);

    const evacuationMapUrl = safeUrl(infraSrc.evacuationMapUrl);
    const disasterPlanUrl = safeUrl(infraSrc.disasterPlanUrl);

    return {
      example: src.profileExample === true,
      contacts,
      infrastructure,
      layers,
      evacuationMapUrl,
      disasterPlanUrl,
      isEmpty: !contacts.length && !infrastructure.length && !evacuationMapUrl && !disasterPlanUrl,
    };
  }

  /* ------------------------------------------------------------ reporting */

  // A neutral template: who/what/where it came from, and the date. No incident
  // narrative is ever requested, and the caller must pass a location explicitly.
  function buildReport(opts) {
    const o = opts && typeof opts === "object" ? opts : {};
    const campus = text(o.campus) || "not stated";
    const label = text(o.label) || "contact";
    const lines = [
      "Contact correction — Campus SOS",
      `Campus: ${campus}`,
      `Contact: ${label}`,
      `Number: ${text(o.number) || "not listed"}`,
      `Source: ${safeUrl(o.sourceUrl) || "not stated"}`,
      `Reported on: ${formatDate(o.date || new Date())}`,
      "",
      "Please update this listing. This is a correction request only — no personal details are included.",
    ];
    const location = text(o.location);
    if (location) lines.push("", `My location (shared by choice): ${location}`);

    const subject = `Campus SOS correction: ${label} (${campus})`;
    const body = lines.join("\n");
    const to = emailHref(o.email);
    const mailto = to ? `${to}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}` : null;
    return { subject, body, mailto };
  }

  /* ----------------------------------------------------------- validation */

  function validateCampus(campus) {
    const errors = [];
    const warnings = [];
    const src = campus && typeof campus === "object" ? campus : {};
    const id = text(src.id) || "(no id)";

    if (src.profileExample === true) {
      warnings.push("profileExample: true — this is demo data and must be replaced before publishing");
    }

    const emergency = src.emergency;
    if (emergency !== undefined) {
      if (!emergency || typeof emergency !== "object" || Array.isArray(emergency)) {
        errors.push("emergency must be an object");
      } else {
        const known = new Set(EMERGENCY_SLOTS.map((s) => s.key));
        for (const key of Object.keys(emergency)) {
          if (!known.has(key)) warnings.push(`emergency.${key} is not a known slot and is ignored`);
        }
        const seenPhones = new Map();
        const seenLabels = new Map();

        for (const slot of EMERGENCY_SLOTS) {
          const contact = emergency[slot.key];
          if (contact === undefined) continue;
          const where = `emergency.${slot.key}`;
          if (!contact || typeof contact !== "object" || Array.isArray(contact)) {
            errors.push(`${where} must be an object`);
            continue;
          }

          const label = text(contact.label);
          if (!label) errors.push(`${where}.label is required`);
          if (text(contact.phone) && !phoneHref(contact.phone)) {
            errors.push(`${where}.phone is not a usable number: "${text(contact.phone)}"`);
          }
          if (text(contact.email) && !emailHref(contact.email)) {
            errors.push(`${where}.email is not a usable address: "${text(contact.email)}"`);
          }
          if (text(contact.url) && !safeUrl(contact.url)) errors.push(`${where}.url must start with http:// or https://`);
          if (text(contact.sourceUrl) && !safeUrl(contact.sourceUrl)) {
            errors.push(`${where}.sourceUrl must start with http:// or https://`);
          }

          // Empty source metadata is dead weight: keep it out of the file.
          for (const field of ["sourceUrl", "verifiedAt"]) {
            if (Object.prototype.hasOwnProperty.call(contact, field) && !text(contact[field])) {
              warnings.push(`${where}.${field} is empty — remove the field or fill it in`);
            }
          }

          const status = text(contact.verificationStatus);
          if (status && !CONTACT_STATUS[status]) {
            warnings.push(`${where}.verificationStatus "${status}" is unknown — shown as Needs review`);
          }
          if (status === "institution_verified" && !hasVerificationMeta(contact)) {
            errors.push(`${where} claims institution_verified without both sourceUrl and verifiedAt`);
          }
          if (text(contact.verifiedAt)) {
            if (!isDate(contact.verifiedAt)) {
              errors.push(`${where}.verifiedAt is not a parseable date: "${text(contact.verifiedAt)}"`);
            } else if (Date.parse(text(contact.verifiedAt)) > Date.now()) {
              errors.push(`${where}.verifiedAt is in the future: "${text(contact.verifiedAt)}"`);
            }
          }
          if (src.profileExample === true && status === "institution_verified") {
            warnings.push(`${where} is marked verified inside an example profile`);
          }

          // Duplicates: the same number or the same label+link in two slots.
          const digits = text(contact.phone).replace(/\D/g, "");
          if (digits) {
            if (seenPhones.has(digits)) warnings.push(`${where} duplicates the number in emergency.${seenPhones.get(digits)}`);
            else seenPhones.set(digits, slot.key);
          }
          if (label) {
            const key = `${label.toLowerCase()}|${safeUrl(contact.url) || ""}`;
            if (seenLabels.has(key)) warnings.push(`${where} duplicates emergency.${seenLabels.get(key)}`);
            else seenLabels.set(key, slot.key);
          }
        }
      }
    }

    const infra = src.infrastructure;
    if (infra !== undefined) {
      if (!infra || typeof infra !== "object" || Array.isArray(infra)) {
        errors.push("infrastructure must be an object");
      } else {
        for (const key of Object.keys(infra)) {
          if (key === "evacuationMapUrl" || key === "disasterPlanUrl") {
            if (text(infra[key]) && !safeUrl(infra[key])) errors.push(`infrastructure.${key} must start with http:// or https://`);
            continue;
          }
          if (!Object.prototype.hasOwnProperty.call(INFRASTRUCTURE, key)) {
            warnings.push(`infrastructure.${key} is not a known list and is ignored`);
            continue;
          }
          if (!Array.isArray(infra[key])) {
            errors.push(`infrastructure.${key} must be an array`);
            continue;
          }
          const seenNames = new Set();
          infra[key].forEach((item, i) => {
            const where = `infrastructure.${key}[${i}]`;
            const normalised = normalizeInfraItem(item);
            if (!normalised) {
              errors.push(`${where} needs a name`);
              return;
            }
            if (seenNames.has(normalised.name.toLowerCase())) {
              warnings.push(`${where} repeats the name "${normalised.name}" in the same layer`);
            }
            seenNames.add(normalised.name.toLowerCase());

            if (item && typeof item === "object") {
              const hasLat = item.lat !== undefined && item.lat !== null && item.lat !== "";
              const hasLng = item.lng !== undefined && item.lng !== null && item.lng !== "";
              if (hasLat !== hasLng) {
                errors.push(`${where} needs both lat and lng to appear on the map`);
              } else if (hasLat) {
                const lat = Number(item.lat);
                const lng = Number(item.lng);
                if (!Number.isFinite(lat) || Math.abs(lat) > 90) errors.push(`${where}.lat is not a valid latitude`);
                if (!Number.isFinite(lng) || Math.abs(lng) > 180) errors.push(`${where}.lng is not a valid longitude`);
              }
              const status = text(item.verificationStatus);
              if (status && !CONTACT_STATUS[status]) {
                warnings.push(`${where}.verificationStatus "${status}" is unknown — shown as Needs review`);
              }
              if (status === "institution_verified" && !hasVerificationMeta(item)) {
                errors.push(`${where} claims institution_verified without both sourceUrl and verifiedAt`);
              }
              if (text(item.verifiedAt)) {
                if (!isDate(item.verifiedAt)) errors.push(`${where}.verifiedAt is not a parseable date`);
                else if (Date.parse(text(item.verifiedAt)) > Date.now()) errors.push(`${where}.verifiedAt is in the future`);
              }
              if (Object.prototype.hasOwnProperty.call(item, "hours") && !text(item.hours)) {
                warnings.push(`${where}.hours is empty — remove the field or fill it in`);
              }
            }
          });
        }
      }
    }

    return { id, errors, warnings };
  }

  const api = {
    EMERGENCY_SLOTS,
    CONTACT_STATUS,
    SOURCE_TYPE,
    INFRASTRUCTURE,
    phoneHref,
    emailHref,
    safeUrl,
    isDate,
    formatDate,
    formatChecked,
    hasVerificationMeta,
    resolveStatus,
    normalizeContact,
    normalizeProfile,
    buildReport,
    validateCampus,
  };

  if (typeof window !== "undefined") {
    window.CampusProfile = api;
  } else {
    global.CampusProfile = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
