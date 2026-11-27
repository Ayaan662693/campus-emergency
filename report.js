/* Campus SOS — private hazard and data reporting.
 *
 * No backend, no account, no public feed and no storage: the report exists only
 * in this page. Values are cleaned and length-capped, inserted with textContent,
 * and URI-encoded into a mailto link only when a campus publishes an official
 * reporting email.
 */
(() => {
  "use strict";

  const COLLEGES = [
    ...(Array.isArray(window.COLLEGES) ? window.COLLEGES : []),
    ...(Array.isArray(window.UNIVERSITIES) ? window.UNIVERSITIES : []),
  ];
  const Profile = window.CampusProfile || null;
  const $ = (selector) => document.querySelector(selector);

  const CATEGORIES = [
    { id: "wrong-number", label: "Wrong emergency number" },
    { id: "wrong-pin", label: "Wrong campus pin" },
    { id: "blocked-gate", label: "Blocked gate" },
    { id: "lighting", label: "Unsafe lighting" },
    { id: "accessibility", label: "Accessibility obstruction" },
    { id: "hazard", label: "Fire, chemical, electrical or water hazard" },
    { id: "closed-service", label: "Closed or relocated service" },
    { id: "missing-marker", label: "Missing safety marker" },
    { id: "other", label: "Other data issue" },
  ];

  const MAX_DETAILS = 900;
  const MAX_SOURCE = 300;

  let position = null; // memory only, cleared on uncheck, reset and page unload

  const esc = (value) =>
    String(value ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));

  // Control characters out, whitespace collapsed, length capped. Used for both
  // the visible preview and the mailto body.
  function cleanLine(value, max) {
    return String(value ?? "")
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, max);
  }

  function cleanBlock(value, max) {
    return String(value ?? "")
      .replace(/\r\n?/g, "\n")
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, " ")
      .replace(/[ \t]{2,}/g, " ")
      .replace(/\n{3,}/g, "\n\n")
      .trim()
      .slice(0, max);
  }

  function validEmail(value) {
    const raw = String(value ?? "").trim();
    if (!raw || raw.length > 254 || /[\s<>"',;:\\]/.test(raw)) return null;
    return /^[^@]+@[^@]+\.[a-z]{2,}$/i.test(raw) ? raw : null;
  }

  function announce(text) {
    const live = $("#a11yStatus");
    if (!live) return;
    live.textContent = "";
    setTimeout(() => {
      live.textContent = text;
    }, 40);
  }

  function note(text) {
    const el = $("#reportSendNote");
    if (el) el.textContent = text;
  }

  function campusById(id) {
    return COLLEGES.find((campus) => campus.id === id) || null;
  }

  /* ------------------------------------------------- official reporting email */

  // Only an official, published reporting contact can receive an automatic
  // email. Demo profiles and unreviewed contacts never qualify.
  function reportingContact(campus) {
    if (!campus || campus.profileExample || !Profile || typeof Profile.normalizeProfile !== "function") return null;
    let profile;
    try {
      profile = Profile.normalizeProfile(campus);
    } catch (_) {
      return null;
    }
    const official = (profile.contacts || [])
      .map((row) => row.contact)
      .filter(
        (contact) =>
          contact &&
          contact.email &&
          contact.mailto &&
          (contact.status.id === "institution_verified" || contact.status.id === "official_website")
      );
    return official.find((contact) => /report|grievance|complaint|feedback|maintenance|estate/i.test(contact.label)) || null;
  }

  function refreshRecipientHint() {
    const el = $("#reportRecipientHint");
    if (!el) return;
    const campus = campusById($("#reportCampus").value);
    const contact = reportingContact(campus);
    if (!campus) {
      el.textContent =
        "Choose a campus to check whether an official reporting email is published. Without one, the report is a copyable template.";
      return;
    }
    el.textContent = contact
      ? `An official reporting email is published for ${campus.short}: ${contact.label}. Creating the report will offer a prefilled email.`
      : `No official reporting email is published for ${campus.short} in the saved data. You will get a copyable report template.`;
  }

  /* ----------------------------------------------------------------- content */

  function fillOptions() {
    const campusSelect = $("#reportCampus");
    campusSelect.innerHTML =
      `<option value="">Campus not specified</option>` +
      COLLEGES.map((campus) => `<option value="${esc(campus.id)}">${esc(campus.name)}</option>`).join("");

    const categorySelect = $("#reportCategory");
    categorySelect.innerHTML =
      `<option value="">Category not specified</option>` +
      CATEGORIES.map((category) => `<option value="${esc(category.id)}">${esc(category.label)}</option>`).join("");
  }

  function collect() {
    const include = $("#reportIncludeLocation").checked;
    return {
      campus: campusById($("#reportCampus").value),
      category: CATEGORIES.find((item) => item.id === $("#reportCategory").value) || null,
      details: cleanBlock($("#reportDetails").value, MAX_DETAILS),
      source: cleanLine($("#reportSource").value, MAX_SOURCE),
      include,
      location: include ? position : null,
    };
  }

  function istStamp(date) {
    try {
      const human = new Intl.DateTimeFormat("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
        timeZone: "Asia/Kolkata",
      }).format(date);
      return `${human} IST`;
    } catch (_) {
      return date.toISOString();
    }
  }

  function istTime(stamp) {
    try {
      return (
        new Intl.DateTimeFormat("en-IN", {
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
          hour12: false,
          timeZone: "Asia/Kolkata",
        }).format(new Date(stamp)) + " IST"
      );
    } catch (_) {
      return new Date(stamp).toISOString();
    }
  }

  function compose(data) {
    const now = new Date();
    const lines = [
      "Campus SOS data report",
      "",
      `Category: ${data.category ? data.category.label : "Not specified"}`,
      `Campus: ${data.campus ? `${data.campus.name} (${data.campus.short})` : "Not specified"}`,
      `Details: ${data.details || "Not provided"}`,
      `Source or page: ${data.source || "Not provided"}`,
    ];

    if (data.location) {
      lines.push(
        `Location (included by the reporter): ${data.location.lat.toFixed(5)}, ${data.location.lng.toFixed(
          5
        )} (±${Math.round(data.location.accuracy)} m, captured ${istTime(data.location.time)})`
      );
    } else {
      lines.push(data.include ? "Location: requested, but no position was available" : "Location: not included");
    }

    lines.push(
      "",
      `Reported: ${istStamp(now)}`,
      `Timestamp: ${now.toISOString()}`,
      // Never write a filesystem path into the report when opened from disk.
      `Report page: ${/^https?:$/.test(location.protocol) ? `${location.origin}${location.pathname}` : "report.html (opened locally)"}`,
      "",
      "Sent by the reporter from Campus SOS. No account is attached and nothing is published automatically."
    );

    const subject = `Campus SOS report — ${data.category ? data.category.label : "Data issue"}${
      data.campus ? ` — ${data.campus.short}` : ""
    }`;
    return { body: lines.join("\n"), subject: cleanLine(subject, 160) };
  }

  // Keep the link usable in mail clients with small URL limits.
  function mailtoHref(email, subject, body) {
    const to = validEmail(email);
    if (!to) return null;
    const head = `mailto:${to}?subject=${encodeURIComponent(cleanLine(subject, 160))}&body=`;
    let encoded = encodeURIComponent(body);
    const max = 1900;
    if (head.length + encoded.length > max) {
      const approx = Math.max(120, Math.floor((max - head.length) / 3));
      encoded = encodeURIComponent(body.slice(0, approx) + "\n\n[Report shortened to fit an email link.]");
    }
    return head + encoded;
  }

  /* -------------------------------------------------------------------- view */

  function hidePreview() {
    const out = $("#reportOut");
    const send = $("#reportSend");
    if (out) out.hidden = true;
    if (send) {
      send.hidden = true;
      send.removeAttribute("href");
    }
    note("");
  }

  function showReport() {
    const data = collect();
    if (!data.category && !data.details) {
      note("Add a category or a short description before creating the report.");
      $("#reportDetails").focus();
      return;
    }

    const report = compose(data);
    $("#reportText").value = report.body;

    const contact = reportingContact(data.campus);
    const send = $("#reportSend");
    const recipient = $("#reportRecipient");

    if (contact) {
      const href = mailtoHref(contact.email, report.subject, report.body);
      if (href) {
        send.href = href;
        send.textContent = `Open in email app — ${contact.email}`;
        send.hidden = false;
        recipient.textContent = `Official reporting email: ${contact.label} (${contact.status.label}).`;
        note("Opening your email app only fills in the message. Nothing is sent until you press Send there.");
      } else {
        send.hidden = true;
        recipient.textContent = "The published reporting address could not be used, so this report is a template.";
        note("Copy the report and send it to the campus office yourself.");
      }
    } else {
      send.hidden = true;
      send.removeAttribute("href");
      recipient.textContent = data.campus
        ? `No official reporting email is published for ${data.campus.short} in the saved data, so this report is a template to send yourself.`
        : "No campus selected, so this report is a template to send yourself.";
      note("Copy the report and send it to the campus office or the source you named. Campus SOS cannot send it for you.");
    }

    const out = $("#reportOut");
    out.hidden = false;
    out.focus({ preventScroll: false });
    announce(contact ? "Report ready. An official email address is available." : "Report ready as a copyable template.");
  }

  async function copyReport() {
    const area = $("#reportText");
    if (!area || !area.value) return;
    let ok = false;
    try {
      await navigator.clipboard.writeText(area.value);
      ok = true;
    } catch (_) {
      /* fall through to the manual selection path */
    }
    if (!ok) {
      area.focus();
      area.select();
      try {
        ok = document.execCommand("copy");
      } catch (_) {
        ok = false;
      }
    }
    note(ok ? "Report copied." : "Copy was blocked — the text is selected, copy it manually.");
    announce(ok ? "Report copied." : "Copy blocked. The report text is selected.");
  }

  /* ---------------------------------------------------------------- location */

  function setLocationStatus(text) {
    const el = $("#reportLocStatus");
    if (el) el.textContent = text;
  }

  function clearLocation() {
    position = null;
    setLocationStatus("");
    const button = $("#reportLocate");
    if (button) button.disabled = false;
  }

  function requestLocation() {
    const button = $("#reportLocate");
    if (!navigator.geolocation) {
      setLocationStatus("This browser cannot provide a location. Describe the place instead.");
      return;
    }
    button.disabled = true;
    setLocationStatus("Asking your browser for one position…");
    navigator.geolocation.getCurrentPosition(
      (fix) => {
        position = {
          lat: fix.coords.latitude,
          lng: fix.coords.longitude,
          accuracy: Number.isFinite(fix.coords.accuracy) ? fix.coords.accuracy : 0,
          time: fix.timestamp || Date.now(),
        };
        button.disabled = false;
        setLocationStatus(
          `Added to this report only: ${position.lat.toFixed(5)}, ${position.lng.toFixed(
            5
          )} (±${Math.round(position.accuracy)} m). Not saved.`
        );
        hidePreview();
        announce("Location added to this report only.");
      },
      (error) => {
        button.disabled = false;
        position = null;
        const messages = {
          1: "Location permission was denied. You can describe the place instead.",
          2: "Location is unavailable on this device. You can describe the place instead.",
          3: "The location request timed out. Try again, or describe the place.",
        };
        setLocationStatus(messages[error && error.code] || "No location was added. Describe the place instead.");
        hidePreview();
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
    );
  }

  /* ------------------------------------------------------------------- init */

  function init() {
    fillOptions();
    refreshRecipientHint();

    const form = $("#reportForm");
    const include = $("#reportIncludeLocation");
    const locBox = $("#reportLocBox");

    form.addEventListener("submit", (event) => {
      event.preventDefault();
      showReport();
    });

    // Any edit invalidates a preview so a stale report can never be sent.
    form.addEventListener("input", hidePreview);

    $("#reportCampus").addEventListener("change", () => {
      refreshRecipientHint();
      hidePreview();
    });

    include.addEventListener("change", () => {
      locBox.hidden = !include.checked;
      if (!include.checked) {
        clearLocation();
        hidePreview();
      }
    });

    $("#reportLocate").addEventListener("click", requestLocation);
    $("#reportCopy").addEventListener("click", copyReport);
    $("#reportReset").addEventListener("click", () => {
      form.reset();
      clearLocation();
      locBox.hidden = true;
      refreshRecipientHint();
      hidePreview();
      $("#reportDetails").value = "";
      $("#reportSource").value = "";
      $("#reportDetails").focus();
      announce("Report cleared.");
    });

    window.addEventListener("pagehide", clearLocation);

    if ("serviceWorker" in navigator) {
      const host = location.hostname;
      const loopback = host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "[::1]";
      if ((location.protocol === "https:" || (location.protocol === "http:" && loopback)) && !new URLSearchParams(location.search).has("no-sw")) {
        navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).catch(() => {});
      }
    }
  }

  init();
})();
