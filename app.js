/* Campus SOS — dashboard, live map and helpline logic */
(() => {
  "use strict";

  // Curated, OSM-checked campuses first; then the wider Wikidata-sourced directory.
  const COLLEGES = [
    ...(Array.isArray(window.COLLEGES) ? window.COLLEGES : []),
    ...(Array.isArray(window.UNIVERSITIES) ? window.UNIVERSITIES : []),
  ];
  const $ = (sel, root = document) => root.querySelector(sel);
  // Optional per-campus emergency/infrastructure data; every campus works without it.
  const Profile = window.CampusProfile || null;

  /* ---------------------------------------------------------------- data */

  const HELPLINES = [
    { num: "112", label: "All emergencies", desc: "Single national number — police, fire, ambulance routed by your location.", tone: "lime" },
    { num: "108", label: "Ambulance", desc: "Free emergency ambulance service in most states. Keep the caller on the line.", tone: "pink" },
    { num: "100", label: "Police control room", desc: "Direct line to the district police control room.", tone: "cyan" },
    { num: "101", label: "Fire & rescue", desc: "State fire services for fire, gas leak or building collapse.", tone: "orange" },
    { num: "1091", label: "Women's helpline", desc: "Police women's cell — harassment, stalking, domestic violence.", tone: "violet" },
    { num: "1098", label: "Childline", desc: "A child in danger, abuse or distress — free, 24×7.", tone: "cyan" },
    { num: "14416", label: "Tele-MANAS mental health", desc: "Free mental-health support. Source and last checked date in Student support below.", tone: "pink" },
    { num: "1800-180-5522", label: "UGC anti-ragging", desc: "National anti-ragging helpline run with UGC and the HRD ministry.", tone: "lime" },
    { num: "1078", label: "Disaster control room", desc: "State emergency operations centre — floods, quakes, cyclones.", tone: "orange" },
    { num: "1930", label: "Cyber fraud", desc: "Report UPI/OTP fraud within the first 24 hours to freeze the money.", tone: "violet" },
  ];

  const DESK = [
    { icon: "🛡️", role: "National emergency services", note: "Gate entry, trespass, brawl, suspicious person.", num: "112" },
    { icon: "🚑", role: "Ambulance service", note: "Injury, fainting, seizure, panic attack, overdose.", num: "108" },
    { icon: "🚫", role: "UGC anti-ragging helpline", note: "Ragging, bullying, extortion of juniors.", num: "1800-180-5522" },
    { icon: "💜", role: "Women's helpline", note: "Harassment, stalking, unsafe hostels, unsafe transport.", num: "1091" },
    { icon: "🧯", role: "Fire service", note: "Fire, chemical spill, gas leak, electrical short.", num: "101" },
    { icon: "🫂", role: "Tele-MANAS mental health helpline", note: "Exam stress, depression, self-harm risk.", num: "14416" },
    { icon: "🚔", role: "Police emergency line", note: "Theft, assault, eve-teasing, threats.", num: "100" },
    { icon: "💳", role: "Cyber fraud helpline", note: "UPI/OTP fraud, fake internships, sextortion.", num: "1930" },
  ];

  /* ------------------------------------------------ emergency instructions */

  // Static, offline guidance. Deliberately generic: nothing here claims to be a
  // campus procedure, and nothing asks anyone to go back into a building.
  const SCENARIOS = [
    {
      id: "fire",
      icon: "🔥",
      label: "Fire or smoke",
      first: "Leave by the nearest safe exit and stay low under smoke.",
      avoid: ["Lifts", "Going back for belongings", "Opening a door that is hot to the touch"],
      call: { num: "112", label: "All emergencies", extra: "Fire & rescue 101" },
    },
    {
      id: "earthquake",
      icon: "🌍",
      label: "Earthquake",
      first: "Drop, take cover under sturdy furniture and hold on until the shaking stops.",
      avoid: ["Windows and glass", "Running outside while it is still shaking", "Lifts"],
      call: { num: "112", label: "All emergencies", extra: "Ambulance 108" },
    },
    {
      id: "chemical",
      icon: "🧪",
      label: "Chemical or lab incident",
      first: "Move away from the spill or fumes and get to fresh air, staying upwind if you can.",
      avoid: ["Cleaning up a spill yourself", "Switching electrical equipment on or off near fumes", "Going back inside the lab"],
      call: { num: "112", label: "All emergencies", extra: "Fire & rescue 101" },
    },
    {
      id: "weather",
      icon: "🌧️",
      label: "Severe weather or flooding",
      first: "Move to higher ground or a solid indoor room away from windows.",
      avoid: ["Crossing flooded roads, underpasses or drains", "Sheltering under trees or tin roofs", "Touching wet electrical fittings"],
      call: { num: "112", label: "All emergencies", extra: "Disaster control room 1078" },
    },
    {
      id: "crowd",
      icon: "👥",
      label: "Stampede or crowd emergency",
      first: "Move sideways out of the flow, keep your arms free and stay on your feet.",
      avoid: ["Pushing forward", "Bending down for dropped items", "Stopping in a doorway"],
      call: { num: "112", label: "All emergencies", extra: "Ambulance 108" },
    },
    {
      id: "violence",
      icon: "🚨",
      label: "Active violence or threat",
      first: "Get away if you safely can; if you cannot, hide and lock or block the door.",
      avoid: ["Confronting the person", "Pulling the fire alarm", "Opening the door for anyone you cannot identify"],
      call: { num: "112", label: "Police", extra: "Police control room 100" },
    },
    {
      id: "medical",
      icon: "🚑",
      label: "Medical emergency",
      first: "Call for help and stay with the person until responders arrive.",
      avoid: [
        "Moving someone with a suspected neck or back injury unless they are in immediate danger",
        "Giving food or water",
        "Crowding around",
      ],
      call: { num: "108", label: "Ambulance", extra: "All emergencies 112" },
    },
  ];

  const AMENITY = {
    hospital: { label: "Hospital", emoji: "🏥" },
    clinic: { label: "Clinic", emoji: "🩺" },
    police: { label: "Police", emoji: "🚔" },
    pharmacy: { label: "Pharmacy", emoji: "💊" },
    fire_station: { label: "Fire station", emoji: "🧯" },
  };

  const WEEK_EMOJI = { 0: "☀️", 1: "🌤️", 2: "⛅", 3: "☁️", 45: "🌫️", 48: "🌫️", 51: "🌦️", 53: "🌦️", 55: "🌧️", 61: "🌧️", 63: "🌧️", 65: "🌧️", 80: "🌦️", 81: "🌧️", 82: "⛈️", 95: "⛈️", 96: "⛈️", 99: "⛈️" };
  const WEEK_TEXT = { 0: "clear", 1: "mostly clear", 2: "partly cloudy", 3: "overcast", 45: "fog", 48: "fog", 51: "drizzle", 53: "drizzle", 55: "drizzle", 61: "rain", 63: "rain", 65: "heavy rain", 80: "showers", 81: "showers", 82: "downpour", 95: "thunderstorm", 96: "thunderstorm", 99: "thunderstorm" };

  /* --------------------------------------------------------------- state */

  // A campus id is only restored when storage is readable; private modes that
  // throw on localStorage simply start from the first campus.
  function storedCampusId() {
    try {
      const id = localStorage.getItem("campussos.campus");
      return COLLEGES.some((c) => c.id === id) ? id : null;
    } catch (_) {
      return null;
    }
  }

  const state = {
    id: storedCampusId() || COLLEGES[0]?.id,
    map: null,
    campusLayer: null,
    nearbyLayer: null,
    meLayer: null,
    services: [],
    activeTypes: new Set(Object.keys(AMENITY)),
    infraOff: new Set(),
    scenario: null,
    me: null,
    meAcc: null,
    locMode: "campus",
    geoError: "",
    landmark: "",
    reqSeq: 0,
    nearby: { ctl: null, status: null, loading: false },
  };

  const current = () => COLLEGES.find((c) => c.id === state.id) || COLLEGES[0];

  /* ------------------------------------------------------------- helpers */

  const esc = (s) =>
    String(s ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));

  // A tel: link is only built from a dialable number. Anything else yields an empty
  // string so a malformed record can never become a one-tap call.
  const tel = (num) => {
    const clean = String(num ?? "").trim().replace(/[\s().-]/g, "");
    return /^\+?\d{3,15}$/.test(clean) ? `tel:${clean}` : "";
  };

  // Official sites come from bundled data. Parse instead of concatenating so a bad
  // value cannot smuggle in another scheme, credentials or a broken host.
  function siteHref(site) {
    const raw = String(site ?? "").trim();
    if (!raw || !/^[a-z0-9.-]+(?:[/?#][^\s<>"']*)?$/i.test(raw)) return "";
    try {
      const url = new URL(`https://${raw}`);
      if (url.protocol !== "https:" || url.username || url.password) return "";
      return url.href;
    } catch (_) {
      return "";
    }
  }

  const haversine = (a, b) => {
    const R = 6371;
    const dLat = ((b[0] - a[0]) * Math.PI) / 180;
    const dLng = ((b[1] - a[1]) * Math.PI) / 180;
    const s =
      Math.sin(dLat / 2) ** 2 +
      Math.cos((a[0] * Math.PI) / 180) * Math.cos((b[0] * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(s));
  };

  const km = (n) => (n < 1 ? `${Math.round(n * 1000)} m` : `${n.toFixed(1)} km`);

  let toastTimer;
  function toast(msg) {
    const el = $("#toast");
    el.textContent = msg;
    el.classList.add("is-on");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("is-on"), 2600);
  }

  // One polite channel for campus and nearby changes. Visible text never relies
  // on it, so a browser without live-region support still shows everything.
  function announce(text) {
    const live = $("#a11yStatus");
    if (!live) return;
    live.textContent = "";
    setTimeout(() => {
      live.textContent = text;
    }, 40);
  }

  /* --------------------------------------------------------------- clock */

  const timeFmt = new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
  const tickClock = () => {
    $("#clockText").textContent = timeFmt.format(new Date()).toUpperCase();
  };
  tickClock();
  setInterval(tickClock, 15000);

  /* ------------------------------------------------------------- ticker */

  function renderTicker() {
    const parts = HELPLINES.slice(0, 8)
      .map((h) => `<span><b>${esc(h.num)}</b> ${esc(h.label)}</span><span>✳</span>`)
      .join("");
    $("#tickerTrack").innerHTML = parts + parts;
  }

  /* ------------------------------------------------------------ options */

  function uniqueStates() {
    return [...new Set(COLLEGES.map((c) => c.state))].sort((a, b) => a.localeCompare(b));
  }

  function renderStateOptions() {
    const sel = $("#stateSelect");
    sel.innerHTML =
      `<option value="">All states &amp; UTs</option>` +
      uniqueStates()
        .map((s) => `<option value="${esc(s)}">${esc(s)}</option>`)
        .join("");
  }

  function renderCollegeOptions() {
    const q = $("#collegeSearch").value.trim().toLowerCase();
    const st = $("#stateSelect").value;
    const sel = $("#collegeSelect");
    const pool = COLLEGES.filter((c) => {
      if (st && c.state !== st) return false;
      if (!q) return true;
      return `${c.name} ${c.short} ${c.city} ${c.state}`.toLowerCase().includes(q);
    });

    if (!pool.length) {
      sel.innerHTML = `<option value="">No campus matches that search</option>`;
      return;
    }

    const byState = new Map();
    pool.forEach((c) => {
      if (!byState.has(c.state)) byState.set(c.state, []);
      byState.get(c.state).push(c);
    });

    sel.innerHTML = [...byState.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(
        ([s, list]) =>
          `<optgroup label="${esc(s)}">` +
          list
            .map(
              (c) =>
                `<option value="${esc(c.id)}"${c.id === state.id ? " selected" : ""}>${
                  c.short && c.short !== c.name ? esc(c.short) + " — " : ""
                }${esc(c.name.length > 46 ? c.name.slice(0, 45) + "…" : c.name)}</option>`
            )
            .join("") +
          `</optgroup>`
      )
      .join("");

    if (pool.some((c) => c.id === state.id)) sel.value = state.id;
  }

  /* ------------------------------------------------------------- campus */

  /* ------------------------------------ optional campus emergency profile */

  // Shared footer for any surface that shows contact metadata.
  function dataQualityNote() {
    return `<p class="dataquality"><strong>Data quality:</strong> details come from the source shown and may be out of date. For immediate danger call <a href="tel:112">112</a> — don't wait to check a listing.</p>`;
  }

  // No backend: email the correction when an address exists, otherwise hand over a
  // copyable template. The location line appears only if the reader ticks the box.
  function reportBlock({ label, number, sourceUrl, email, allowLocation }) {
    if (!Profile || typeof Profile.buildReport !== "function") return "";
    const campus = current();
    const report = Profile.buildReport({ campus: campus && campus.name, label, number, sourceUrl, email });
    return `
      <details class="creport" data-report data-label="${esc(label)}" data-number="${esc(number || "")}" data-source="${esc(sourceUrl || "")}" data-email="${esc(email || "")}">
        <summary>Report incorrect information</summary>
        <div class="creport__body">
          ${allowLocation ? `<label class="creport__opt"><input type="checkbox" data-report-loc /> Include my location in the report</label>` : ""}
          <textarea class="creport__text" readonly rows="6" data-report-text aria-label="Report template">${esc(report.body)}</textarea>
          <div class="creport__btns">
            <button class="cpbtn cpbtn--sm" type="button" data-report-copy>Copy report</button>
            ${report.mailto ? `<button class="cpbtn cpbtn--ghost cpbtn--sm" type="button" data-report-email>Email report</button>` : ""}
          </div>
        </div>
      </details>`;
  }

  function reportTextFor(box) {
    const toggle = box.querySelector("[data-report-loc]");
    let location = "";
    if (toggle && toggle.checked) {
      const loc = currentLocation();
      if (loc) {
        const detail = loc.source === "gps" ? `GPS ${loc.lat.toFixed(5)}, ${loc.lng.toFixed(5)}` : `Campus pin ${loc.lat.toFixed(5)}, ${loc.lng.toFixed(5)}`;
        const acc = loc.source === "gps" && loc.accuracy != null ? ` (±${Math.round(loc.accuracy)} m)` : "";
        location = `${detail}${acc} · ${gmaps(loc.lat, loc.lng)}`;
      }
    }
    return Profile.buildReport({
      campus: current().name,
      label: box.dataset.label,
      number: box.dataset.number,
      sourceUrl: box.dataset.source,
      email: box.dataset.email,
      location,
    });
  }

  function refreshReport(box) {
    const report = reportTextFor(box);
    const area = box.querySelector("[data-report-text]");
    if (area) area.value = report.body;
    return report;
  }

  function wireReports() {
    document.addEventListener("change", (e) => {
      if (!e.target.matches("[data-report-loc]")) return;
      const box = e.target.closest("[data-report]");
      if (box && Profile) refreshReport(box);
    });
    document.addEventListener("click", async (e) => {
      const copyBtn = e.target.closest("[data-report-copy]");
      const mailBtn = e.target.closest("[data-report-email]");
      if (!copyBtn && !mailBtn) return;
      const box = e.target.closest("[data-report]");
      if (!box || !Profile) return;
      e.preventDefault();
      const report = refreshReport(box);
      if (copyBtn) {
        const ok = await copyText(report.body);
        toast(ok ? "Report template copied" : "Copy unavailable — select the template text instead");
        return;
      }
      // The profile builder only emits mailto links with an encoded subject and
      // body; check that shape again before handing it to the browser.
      if (
        report.mailto &&
        /^mailto:[^\s@]+@[^\s?]+\?subject=[^&]*&body=/i.test(report.mailto) &&
        !/[\r\n]/.test(report.mailto)
      ) {
        window.location.href = report.mailto;
      }
    });
  }

  // Renders only what the record actually holds: no phone means no call button,
  // and a contact with nothing usable is skipped instead of showing an empty row.
  function campusProfileHtml(c) {
    if (!Profile || typeof Profile.normalizeProfile !== "function") return "";
    const profile = Profile.normalizeProfile(c);
    if (profile.isEmpty) return "";

    const contacts = profile.contacts
      .map(({ heading, contact }) => {
        // Only institution and official-website numbers are one tap. Anything the
        // campus did not publish is shown as text so it cannot be dialled blindly.
        const phonePart = contact.tel
          ? `<a class="cpbtn" href="${esc(contact.tel)}">📞 Call</a>`
          : contact.phone
            ? `<span class="cpcontact__phone">${esc(contact.phone)}</span><span class="cpcontact__warn">Not a one-tap call — confirm this number</span>`
            : "";
        const actions = [
          phonePart,
          contact.mailto ? `<a class="cpbtn" href="${esc(contact.mailto)}">✉️ Email</a>` : "",
          contact.url
            ? `<a class="cpbtn cpbtn--ghost" href="${esc(contact.url)}" target="_blank" rel="noopener">Website ↗</a>`
            : "",
        ]
          .filter(Boolean)
          .join("");
        const source = contact.sourceUrl
          ? `<a href="${esc(contact.sourceUrl)}" target="_blank" rel="noopener">${esc(contact.sourceHost)}</a>`
          : "";
        return `
          <li class="cpcontact cpcontact--${esc(contact.status.tone)}">
            <div class="cpcontact__top">
              <span class="cpcontact__slot">${esc(heading)}</span>
              <span class="cpcontact__status">${esc(contact.status.label)}</span>
            </div>
            <p class="cpcontact__label">${esc(contact.label)}</p>
            <p class="cpcontact__meta">Source: ${esc(contact.sourceType)}${source ? ` · ${source}` : ""}</p>
            <p class="cpcontact__meta">${contact.hours ? `Hours: ${esc(contact.hours)} · ` : ""}${esc(contact.checked)}</p>
            ${actions ? `<div class="cpcontact__actions">${actions}</div>` : ""}
            ${reportBlock({ label: contact.label, number: contact.phone, sourceUrl: contact.sourceUrl, email: contact.email, allowLocation: true })}
          </li>`;
      })
      .join("");

    const infra = profile.infrastructure
      .map(
        ({ label, items }) => `
        <li class="cpinfra">
          <span class="cpinfra__label">${esc(label)}</span>
          <span class="cpinfra__items">${items.map((item) => esc(item.name)).join(" · ")}</span>
        </li>`
      )
      .join("");

    const docs = [
      profile.evacuationMapUrl
        ? `<a class="cpbtn cpbtn--ghost" href="${esc(profile.evacuationMapUrl)}" target="_blank" rel="noopener">Evacuation map ↗</a>`
        : "",
      profile.disasterPlanUrl
        ? `<a class="cpbtn cpbtn--ghost" href="${esc(profile.disasterPlanUrl)}" target="_blank" rel="noopener">Disaster plan ↗</a>`
        : "",
    ]
      .filter(Boolean)
      .join("");

    return `
      <section class="cprofile" id="campusProfile" tabindex="-1" aria-labelledby="cprofileTitle">
        <h3 class="cprofile__title" id="cprofileTitle">Campus emergency profile</h3>
        ${profile.example ? `<p class="cprofile__example">🧪 Example profile — test data, not verified campus information.</p>` : ""}
        ${contacts ? `<ul class="cprofile__list">${contacts}</ul>` : ""}
        ${infra ? `<ul class="cprofile__list cprofile__list--infra">${infra}</ul>` : ""}
        ${infra && !profile.layers.length ? `<p class="cpinfra__hint">No mapped positions yet — these are listed by name only.</p>` : ""}
        ${docs ? `<div class="cprofile__docs">${docs}</div>` : ""}
        ${dataQualityNote()}
      </section>`;
  }

  // Clicking a link whose hash already matches is a browser no-op, so the jump is
  // handled here: it scrolls and focuses the profile every time it is used.
  function wireProfileJump() {
    document.addEventListener("click", (e) => {
      const link = e.target.closest('a[href="#campusProfile"]');
      if (!link) return;
      // Leave middle-click and modifier-clicks to the browser.
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const target = $("#campusProfile");
      if (!target) return;
      e.preventDefault();
      if (typeof target.scrollIntoView === "function") target.scrollIntoView({ block: "start", behavior: "smooth" });
      target.focus({ preventScroll: true });
    });
  }

  function renderCampus() {
    const c = current();
    if (!c) return;
    const pin = {
      osm: { cls: "badge--osm", text: "✓ OSM-verified pin", note: "matched to OpenStreetMap" },
      manual: { cls: "badge--osm", text: "✓ campus-checked pin", note: "hand-checked campus location" },
      approx: { cls: "badge--approx", text: "~ approximate pin", note: "campus-level approximation" },
      wikidata: {
        cls: "badge--approx",
        text: "◇ Wikidata pin",
        note: "coordinates from Wikidata, not campus-verified",
      },
    }[c.accuracy] || { cls: "badge--approx", text: "~ approximate pin", note: "campus-level approximation" };
    // Wikidata-sourced entries link back to the item the coordinate came from.
    const pinSource = /^wd-q\d+$/.test(c.id)
      ? ` · <a href="https://www.wikidata.org/wiki/${esc(c.id.slice(3).toUpperCase())}" target="_blank" rel="noopener">Wikidata source ↗</a>`
      : "";
    const profileHtml = campusProfileHtml(c);
    const site = siteHref(c.site);
    $("#campusCard").innerHTML = `
      <span class="campus__tag">${esc(c.state)}</span>
      <h2>${esc(c.name)}</h2>
      <p class="campus__meta">${c.short && c.short !== c.name ? esc(c.short) + " · " : ""}${esc(c.city)}</p>
      <div class="campus__badges">
        <span class="badge">${esc(c.kind)}</span>
        ${c.est ? `<span class="badge">est. ${esc(c.est)}</span>` : ""}
        <span class="badge ${pin.cls}">${pin.text}</span>
      </div>
      <div class="campus__actions">
        <a class="btn btn--pink" href="tel:112">📞 Call 112</a>
        ${site ? `<a class="btn" href="${esc(site)}" target="_blank" rel="noopener">Official site ↗</a>` : ""}
        <a class="btn btn--ghost" href="https://www.google.com/maps/search/?api=1&query=${c.lat},${c.lng}" target="_blank" rel="noopener">Maps ↗</a>
        ${profileHtml ? `<a class="btn btn--ghost" href="#campusProfile">Emergency profile ↓</a>` : ""}
      </div>
      <p class="campus__pin"><span aria-hidden="true">📍</span> ${c.lat.toFixed(4)}, ${c.lng.toFixed(4)} · ${pin.note}${pinSource}</p>
      ${profileHtml || `<p class="campus__noprofile">Campus emergency contacts are unavailable here. Check the campus website for local contacts. For immediate danger, <a href="tel:112">call national emergency services at 112</a>.</p>`}
    `;
    $("#deskCampus").textContent = c.short;
    document.title = `${c.short} emergency helplines — Campus SOS`;
  }

  function renderDesk() {
    const site = siteHref(current().site);
    $("#deskGrid").innerHTML =
      DESK.map(
        (d) => `
        <a class="desk-card" href="${tel(d.num)}">
          <span class="desk-card__icon" aria-hidden="true">${d.icon}</span>
          <span class="desk-card__role">${esc(d.role)}</span>
          <span class="desk-card__note">${esc(d.note)}</span>
          <span class="desk-card__num">${esc(d.num)} <span class="desk-card__call">CALL</span></span>
        </a>`
      ).join("") +
      (site
        ? `<a class="desk-card desk-card--alt" href="${esc(site)}" target="_blank" rel="noopener">
        <span class="desk-card__icon" aria-hidden="true">🌐</span>
        <span class="desk-card__role">Official campus website</span>
        <span class="desk-card__note">Look up campus security, clinic, and other local contacts.</span>
        <span class="desk-card__num">${esc(current().site)} <span class="desk-card__call">OPEN ↗</span></span>
      </a>`
        : "");
  }

  function renderHelplines() {
    $("#helplineGrid").innerHTML = HELPLINES.map(
      (h) => `
      <a class="hl hl--${h.tone}" href="${tel(h.num)}">
        <span class="hl__num">${esc(h.num)}</span>
        <span class="hl__body">
          <span class="hl__label">${esc(h.label)}</span>
          <span class="hl__desc">${esc(h.desc)}</span>
        </span>
      </a>`
    ).join("");
  }

  /* ------------------------------------------- emergency instructions UI */

  function scenarioById(id) {
    return SCENARIOS.find((s) => s.id === id) || null;
  }

  // Campus-specific parts, or a clearly marked "not available" instead of a guess.
  function campusInstructionData(profile, c) {
    const group = (profile.infrastructure || []).find((g) => g.key === "assemblyPoints");
    const planUrl = profile.disasterPlanUrl || profile.evacuationMapUrl || null;
    return {
      assembly: group
        ? `<span class="eplan__tag eplan__tag--campus">Campus data</span> ${group.items.map((i) => esc(i.name)).join(" · ")}`
        : `<span class="eplan__tag eplan__tag--none">Not available</span> No assembly points are published for ${esc(c.short)}.`,
      plan: planUrl
        ? `<span class="eplan__tag eplan__tag--campus">Campus data</span> <a class="eplan__link" href="${esc(
            planUrl
          )}" target="_blank" rel="noopener">Open the campus emergency plan ↗</a>`
        : `<span class="eplan__tag eplan__tag--none">Not available</span> No campus emergency plan link for ${esc(c.short)}.`,
    };
  }

  function instructionHtml(s, campus) {
    return `
      <div class="eplan__head">
        <h3 class="eplan__title" id="eplan-title-${s.id}">${s.icon} ${esc(s.label)}</h3>
        <span class="eplan__tag eplan__tag--calm">Calm mode on</span>
        <button class="eplan__close" type="button" data-eplan-close>Close<span class="sr-only"> instructions</span></button>
      </div>
      <dl class="eplan__rows">
        <div class="eplan__row"><dt>First action</dt><dd>${esc(s.first)}</dd></div>
        <div class="eplan__row"><dt>What to avoid</dt><dd><ul class="eplan__avoid">${s.avoid
          .map((a) => `<li>${esc(a)}</li>`)
          .join("")}</ul></dd></div>
        <div class="eplan__row"><dt>Where to move</dt><dd>${campus.assembly}</dd></div>
        <div class="eplan__row"><dt>Call</dt><dd>
          <a class="eplan__call" href="${tel(s.call.num)}">${esc(s.call.num)}</a>
          <span class="eplan__callLabel">${esc(s.call.label)}</span>
          <span class="eplan__callExtra">${esc(s.call.extra)}</span>
        </dd></div>
        <div class="eplan__row"><dt>Campus emergency plan</dt><dd>${campus.plan}</dd></div>
      </dl>`;
  }

  function renderInstructions() {
    const tabsHost = $("#eplanTabs");
    const panelHost = $("#eplanPanel");
    const lead = $("#eplanLead");
    const c = current();
    if (!tabsHost || !panelHost || !c) return;
    const profile = Profile && Profile.normalizeProfile ? Profile.normalizeProfile(c) : { infrastructure: [] };
    const campus = campusInstructionData(profile, c);
    // One tab is always reachable with Tab, whether or not a scenario is open.
    const roving = state.scenario || SCENARIOS[0].id;

    tabsHost.innerHTML = SCENARIOS.map((s) => {
      const selected = state.scenario === s.id;
      return `<button class="eplan__tab" type="button" role="tab" id="eplan-tab-${s.id}" aria-controls="eplan-panel-${s.id}" aria-selected="${
        selected ? "true" : "false"
      }" tabindex="${s.id === roving ? "0" : "-1"}" data-scenario="${s.id}"><span aria-hidden="true">${
        s.icon
      }</span> ${esc(s.label)}</button>`;
    }).join("");

    panelHost.innerHTML = SCENARIOS.map((s) => {
      const selected = state.scenario === s.id;
      return `<div class="eplan__panel" role="tabpanel" id="eplan-panel-${s.id}" aria-labelledby="eplan-tab-${s.id}" tabindex="0"${
        selected ? "" : " hidden"
      }>${instructionHtml(s, campus)}</div>`;
    }).join("");

    if (lead) lead.hidden = Boolean(state.scenario);
    // One disclaimer for the whole section, shown only while a scenario is open.
    const disclaimer = $("#eplanDisclaimer");
    if (disclaimer) disclaimer.hidden = !state.scenario;
  }

  // Calm mode: strip the ticker and every decorative animation while open.
  function setCalm(on) {
    document.body.classList.toggle("is-calm", Boolean(on));
  }

  function setScenario(id, { restoreFocus = false } = {}) {
    const previous = state.scenario;
    state.scenario = scenarioById(id) ? id : null;
    renderInstructions();
    setCalm(Boolean(state.scenario));

    const status = $("#eplanStatus");
    if (status) {
      const s = scenarioById(state.scenario);
      status.textContent = s
        ? `Showing ${s.label} instructions. Calm mode on.`
        : "Emergency instructions closed. Calm mode off.";
    }

    if (restoreFocus) {
      const target = document.getElementById(`eplan-tab-${state.scenario || previous}`);
      if (target) target.focus({ preventScroll: true });
    }
  }

  function wireInstructions() {
    const tabs = $("#eplanTabs");
    const panels = $("#eplanPanel");

    if (tabs) {
      tabs.addEventListener("click", (e) => {
        const btn = e.target.closest("[data-scenario]");
        if (!btn) return;
        setScenario(btn.dataset.scenario, { restoreFocus: true });
      });

      // Arrow keys move and select together; Home/End jump to the ends.
      tabs.addEventListener("keydown", (e) => {
        const btn = e.target.closest("[data-scenario]");
        if (!btn) return;
        const index = SCENARIOS.findIndex((s) => s.id === btn.dataset.scenario);
        let next = null;
        if (e.key === "ArrowRight" || e.key === "ArrowDown") next = (index + 1) % SCENARIOS.length;
        else if (e.key === "ArrowLeft" || e.key === "ArrowUp") next = (index - 1 + SCENARIOS.length) % SCENARIOS.length;
        else if (e.key === "Home") next = 0;
        else if (e.key === "End") next = SCENARIOS.length - 1;
        if (next === null) return;
        e.preventDefault();
        setScenario(SCENARIOS[next].id, { restoreFocus: true });
      });
    }

    if (panels) {
      panels.addEventListener("click", (e) => {
        if (!e.target.closest("[data-eplan-close]")) return;
        setScenario(null, { restoreFocus: true });
      });
    }
  }

  /* ---------------------------------------------------------------- map */

  function pinIcon(cls, emoji, size) {
    return L.divIcon({
      className: "pin-wrap",
      html: `<span class="pin ${cls}" aria-hidden="true">${emoji}</span>`,
      iconSize: [size, size],
      iconAnchor: [size / 2, size / 2],
    });
  }

  function ensureMap() {
    if (state.map) return state.map;
    // Offline, the Leaflet bundle is unavailable; the rest of the page still works.
    if (typeof L === "undefined") return null;
    const c = current();
    const map = L.map("map", { scrollWheelZoom: false, zoomControl: true, attributionControl: true }).setView(
      [c.lat, c.lng],
      15
    );
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(map);

    state.campusLayer = L.layerGroup().addTo(map);
    state.infraGroup = L.layerGroup().addTo(map);
    state.nearbyLayer = L.layerGroup().addTo(map);
    state.meLayer = L.layerGroup().addTo(map);
    state.map = map;

    // Leaflet ships icon-only controls; give each one a spoken name.
    const container = map.getContainer();
    [
      [".leaflet-control-zoom-in", "Zoom in on the campus map"],
      [".leaflet-control-zoom-out", "Zoom out of the campus map"],
    ].forEach(([selector, label]) => {
      const control = container.querySelector(selector);
      if (!control) return;
      control.setAttribute("role", "button");
      control.setAttribute("aria-label", label);
      control.setAttribute("title", label);
    });
    const attribution = container.querySelector(".leaflet-control-attribution");
    if (attribution) attribution.setAttribute("aria-label", "Map attribution and copyright");

    map.on("click", () => map.scrollWheelZoom.enable());
    map.on("mouseout", () => map.scrollWheelZoom.disable());
    return map;
  }

  // Leaflet popups are dialogs for assistive tech: named, reachable with Tab, and
  // closable with Esc. Focus moves into the popup, and comes back to the marker
  // that opened it when the popup closes.
  function bindMapPopup(marker, html, label) {
    marker.bindPopup(html, { maxWidth: 270, autoPanPadding: [18, 18] });
    marker.on("popupopen", (e) => {
      const el = e.popup && e.popup.getElement();
      if (!el) return;
      el.setAttribute("role", "dialog");
      el.setAttribute("aria-label", label);
      el.tabIndex = -1;
      // A dialog should close on Esc; Leaflet 1.9 does not do this itself.
      el.addEventListener("keydown", (ev) => {
        if (ev.key !== "Escape" && ev.key !== "Esc") return;
        ev.stopPropagation();
        marker.closePopup();
      });
      // Leaflet's × is an icon-only link; name it after the popup it closes.
      const close = el.querySelector(".leaflet-popup-close-button");
      if (close) {
        close.setAttribute("aria-label", `Close ${label}`);
        close.setAttribute("title", `Close ${label}`);
      }
      try {
        el.focus({ preventScroll: true });
      } catch (_) {
        el.focus();
      }
    });
    marker.on("popupclose", (e) => {
      const el = e.popup && e.popup.getElement();
      // Take focus back only when it is still in this popup or was dropped to the
      // page body; never pull it away from something the user has clicked since.
      const active = document.activeElement;
      if (el && active && active !== document.body && !el.contains(active)) return;
      const pin = marker.getElement();
      if (!pin) return;
      try {
        pin.focus({ preventScroll: true });
      } catch (_) {
        pin.focus();
      }
    });
  }

  // Keyboard markers need an explicit role and name; Leaflet only adds tabindex.
  function nameMarker(marker, label) {
    const el = marker.getElement();
    if (!el) return;
    el.setAttribute("role", "button");
    el.setAttribute("aria-label", `${label} — open details`);
  }

  function plotCampus(c) {
    const map = ensureMap();
    if (!map) {
      renderMapOffline(c);
      return;
    }
    map.setView([c.lat, c.lng], 15);
    state.campusLayer.clearLayers();

    const marker = L.marker([c.lat, c.lng], {
      icon: pinIcon("pin--campus", "🚨", 46),
      title: c.name,
      keyboard: true,
      zIndexOffset: 500,
    }).addTo(state.campusLayer);
    nameMarker(marker, `${c.name} campus pin`);

    bindMapPopup(
      marker,
      `${c.short && c.short !== c.name ? `<b>${esc(c.short)}</b><br />` : ""}${esc(c.name)}<br /><span class="popup__muted">${esc(c.city)}, ${esc(c.state)}</span><br />` +
        `<a class="popup__link" target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&destination=${c.lat},${c.lng}">Get directions →</a>`,
      `${c.name} campus details`
    );

    if (c.accuracy !== "osm") {
      L.circle([c.lat, c.lng], {
        radius: 1200,
        color: "#ff8a3d",
        weight: 1.5,
        dashArray: "6 6",
        fillColor: "#ff8a3d",
        fillOpacity: 0.08,
      }).addTo(state.campusLayer);
    }

    if (state.me) {
      map.fitBounds(
        L.latLngBounds([[c.lat, c.lng], state.me]).pad(0.25)
      );
    }
  }

  /* ------------------------------------------------------ nearby (live) */

  // Live nearby data is best-effort public OpenStreetMap data. This section keeps
  // three promises: a stale response never overwrites a newer campus, a failure
  // never blanks the card or the map, and nothing here is ever called open,
  // verified or endorsed by Campus SOS.
  // Limits, validators, dedupe, cache checks and the retry/abort helpers live in
  // lib/nearby-core.js so the page and the Node tests run exactly the same rules.
  const Nearby = window.CampusNearbyCore;
  const NEARBY = Nearby.LIMITS;
  const { normalizeOverpassPayload, normalizeNominatimRow, safeHttpUrl, readJson, withBackoff, requestSignal, delay } =
    Nearby;

  function overpassQuery(c) {
    return `[out:json][timeout:25];(
      nwr(around:${NEARBY.radiusKm * 1000},${c.lat},${c.lng})["amenity"~"^(hospital|clinic|police|pharmacy|fire_station)$"];
    );out center 80;`;
  }

  const OVERPASS_MIRRORS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
  ];

  // Overpass main is periodically at capacity, so keep the existing mirror order
  // and give each mirror one retry with exponential backoff.
  async function fetchOverpass(query, campus, signal) {
    let lastErr = new Error("no mirror answered");
    for (const host of OVERPASS_MIRRORS) {
      try {
        const payload = await withBackoff(
          async () => {
            const res = await fetch(host, {
              method: "POST",
              headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
              body: "data=" + encodeURIComponent(query),
              signal: requestSignal(signal, NEARBY.perMirrorMs),
              cache: "no-store",
            });
            if (!res.ok) {
              const err = new Error(`${new URL(host).hostname} HTTP ${res.status}`);
              err.status = res.status;
              throw err;
            }
            return readJson(res);
          },
          { signal, retries: 1 }
        );
        const list = normalizeOverpassPayload(payload, campus);
        if (list === null) {
          lastErr = new Error(`${new URL(host).hostname} sent an unexpected payload`);
          continue;
        }
        return list;
      } catch (err) {
        if (signal.aborted) throw err;
        lastErr = err;
      }
    }
    throw lastErr;
  }

  // 112 and 108 stay on screen even when every API fails: the phone network does
  // not depend on the map service.
  function emergencyActionsCard(extra = "") {
    return `<div class="near near--empty near--emergency">
        <div class="near__top"><span class="near__emoji" aria-hidden="true">🚨</span>
          <div><div class="near__name">National emergency actions</div><div class="near__type">Always available</div></div>
        </div>
        <div class="near__actions"><a class="near__link near__link--call" href="tel:112">Call 112</a><a class="near__link near__link--call" href="tel:108">Call 108</a>${extra}</div>
      </div>`;
  }

  function renderNearbyFallback(c, reason) {
    const place = encodeURIComponent(`${c.name}, ${c.city}`);
    const search = (term) => safeHttpUrl(`https://www.google.com/maps/search/${encodeURIComponent(term)}+near+${place}`);
    const items = [
      { emoji: "🏥", label: "Hospitals", term: "hospital" },
      { emoji: "🚔", label: "Police stations", term: "police station" },
      { emoji: "💊", label: "Pharmacies", term: "pharmacy" },
      { emoji: "🧯", label: "Fire stations", term: "fire station" },
    ];
    $("#nearbyList").innerHTML = `
      <p class="near near--empty"><strong>Live nearby services could not load.</strong> ${esc(
        reason
      )} You can still call <a class="near__call" href="tel:112">112</a> for police, fire and rescue, or <a class="near__call" href="tel:108">108</a> for an ambulance.</p>
      ${emergencyActionsCard()}
      ${items
        .map((i) => {
          const url = search(i.term);
          return `<article class="near">
            <div class="near__top"><span class="near__emoji" aria-hidden="true">${i.emoji}</span>
              <div><div class="near__name">${i.label} near ${esc(c.short)}</div><div class="near__type">Search result · opens in Maps</div></div>
            </div>
            <div class="near__badges"><span class="near__badge near__badge--search">Search result</span><span class="near__badge">Hours unknown</span></div>
            <div class="near__actions">${url ? `<a class="near__link" target="_blank" rel="noopener" href="${esc(url)}">Open in Maps</a>` : ""}</div>
          </article>`;
        })
        .join("")}`;
  }

  // Fallback source: Nominatim's bounded search for the same three categories,
  // used when every Overpass mirror is busy. Sequential requests keep within the
  // public usage policy; `answered` distinguishes "no results" from "all failed".
  async function fetchNearbyNominatim(c, signal) {
    const d = 0.022;
    const viewbox = [c.lng - d, c.lat + d, c.lng + d, c.lat - d].join(",");
    const terms = [
      ["hospital", "hospital"],
      ["police station", "police"],
      ["pharmacy", "pharmacy"],
    ];
    const list = [];
    let answered = false;
    for (const [index, [term, fallbackType]] of terms.entries()) {
      // One request at a time, with the policy-friendly gap between them.
      if (index) await delay(400, signal);
      const url =
        "https://nominatim.openstreetmap.org/search?format=jsonv2&limit=8&bounded=1&extratags=1" +
        `&viewbox=${viewbox}&q=${encodeURIComponent(term)}`;
      try {
        const payload = await withBackoff(
          async () => {
            const res = await fetch(url, {
              headers: { Accept: "application/json" },
              signal: requestSignal(signal, NEARBY.nominatimMs),
              cache: "no-store",
            });
            if (!res.ok) {
              const err = new Error(`nominatim HTTP ${res.status}`);
              err.status = res.status;
              throw err;
            }
            return readJson(res);
          },
          { signal, retries: 1, baseMs: 1200 }
        );
        if (!Array.isArray(payload)) continue;
        answered = true;
        for (const row of payload.slice(0, 12)) {
          const candidate = normalizeNominatimRow(row, fallbackType, c);
          if (candidate) Nearby.addCandidate(list, candidate);
        }
      } catch (err) {
        if (signal.aborted) throw err;
      }
    }
    return { list: Nearby.sortAndTrim(list), answered };
  }

  // A saved answer is shown immediately, then refreshed. The stored record is
  // re-validated by the shared core on the way out, so a corrupted or edited entry
  // can never become a card, a link or a phone number.
  function nearbyStorage() {
    try {
      return sessionStorage;
    } catch (_) {
      return null; // storage blocked by the browser: behave as if nothing is cached
    }
  }
  const readNearbyCache = (id) => Nearby.readCache(nearbyStorage(), id);
  const writeNearbyCache = (id, entry) => Nearby.writeCache(nearbyStorage(), id, entry);

  function sinceLabel(ts) {
    if (!Number.isFinite(ts)) return "";
    const seconds = Math.max(0, (Date.now() - ts) / 1000);
    if (seconds < 45) return "just now";
    if (seconds < 3600) return `${Math.max(1, Math.round(seconds / 60))} min ago`;
    if (seconds < 86400) return `${Math.round(seconds / 3600)} hr ago`;
    return formatWhen(ts);
  }

  const friendlyNearbyError = Nearby.friendlyError;

  // Overpass gets its own slice of the deadline: dead or busy mirrors must not eat
  // the whole budget, or the Nominatim fallback would never get a request.
  async function fetchNearby(c, signal) {
    try {
      const list = await fetchOverpass(overpassQuery(c), c, requestSignal(signal, NEARBY.overpassMs));
      return { list, source: "overpass" };
    } catch (overpassErr) {
      if (signal.aborted) throw overpassErr;
      const fallback = await fetchNearbyNominatim(c, signal);
      if (fallback.answered) return { list: fallback.list, source: "nominatim" };
      throw overpassErr;
    }
  }

  function renderNearbyStatus() {
    const text = $("#nearbyStatus");
    const retry = $("#nearbyRetry");
    if (retry) retry.disabled = !!state.nearby.loading;
    if (!text) return;
    const status = state.nearby.status;
    if (!status) {
      text.textContent = state.nearby.loading ? "Checking live map data…" : "Nearby data not loaded yet.";
      delete text.dataset.kind;
      return;
    }
    const at = status.at ? sinceLabel(status.at) : "";
    if (status.kind === "cached") {
      text.textContent = `Cached result · saved ${at || "earlier"}${status.note ? ` · ${status.note}` : ""}`;
    } else if (status.kind === "fallback") {
      text.textContent = `Fallback result · Nominatim search${at ? ` · fetched ${at}` : ""}`;
    } else if (status.kind === "search") {
      text.textContent = `Search result · map links${status.note ? ` · ${status.note}` : ""}`;
    } else {
      text.textContent = `Live result · OpenStreetMap${at ? ` · fetched ${at}` : ""}`;
    }
    text.dataset.kind = status.kind;
  }

  // Straight-line only: no routing source is used, so the popup says so instead of
  // implying a travel time. The order of the list is distance, never "fastest".
  const ROAD_STATUS = "Road route unavailable";
  const DISTANCE_NOTE = "Distances are approximate. Check gates, traffic, and opening hours before travelling.";

  // One description of a service for both the card and the map popup, so the two
  // can never disagree about distance, source or freshness.
  function nearbyPopup(s, status) {
    const meta = AMENITY[s.type];
    const source = s.source === "nominatim" ? "Nominatim search" : "Overpass API";
    const kind = status.kind === "cached" ? "Cached result" : status.kind === "fallback" ? "Fallback result" : "Live result";
    const fetched = status.at ? `Last fetched ${sinceLabel(status.at)}` : "Last fetched time unavailable";
    return (
      `<b>${esc(s.name)}</b>` +
      `<br /><span class="popup__muted">${meta.emoji} ${esc(meta.label)}</span>` +
      `<br /><span class="popup__dist">${km(s.dist)} straight-line</span>` +
      `<br /><span class="popup__muted">${ROAD_STATUS} · not necessarily the quickest to reach</span>` +
      (s.hours ? `<br /><span class="popup__muted">Hours: ${esc(s.hours)} · not live</span>` : "") +
      (s.phone ? `<br /><a class="popup__link" href="${tel(s.phone)}">Call ${esc(s.phone)}</a>` : "") +
      `<br /><a class="popup__link" target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&destination=${s.lat},${s.lng}">Directions →</a>` +
      `<br /><span class="popup__muted">Source: OpenStreetMap · ${source} · ${kind}</span>` +
                    `<br /><span class="popup__muted">${fetched}</span>`
    );
  }

  function plotNearby() {
    if (!state.map) return;
    state.nearbyLayer.clearLayers();
    const status = state.nearby.status || { kind: "live" };
    const visible = state.services.filter((s) => state.activeTypes.has(s.type));
    visible.forEach((s) => {
      const meta = AMENITY[s.type];
      const marker = L.marker([s.lat, s.lng], {
        icon: pinIcon("pin--svc", meta.emoji, 30),
        title: `${meta.label}: ${s.name}`,
        keyboard: true,
      }).addTo(state.nearbyLayer);
      nameMarker(marker, `${meta.label}: ${s.name}`);
      bindMapPopup(marker, nearbyPopup(s, status), `${meta.label}: ${s.name}`);
    });

    if (visible.length && state.campusLayer) {
      const c = current();
      fitSafely(L.latLngBounds([[c.lat, c.lng], ...visible.map((s) => [s.lat, s.lng])]));
    }
  }

  /* ------------------------------------------ campus infrastructure layers */

  // Keep the campus usable: fitting points must never zoom out past level 13.
  function fitSafely(bounds, maxZoom = 16) {
    const map = ensureMap();
    if (!map) return;
    const padded = bounds.pad(0.18);
    map.setView(padded.getCenter(), Math.max(Math.min(map.getBoundsZoom(padded), maxZoom), 13));
  }

  function infraGroups() {
    if (!Profile || typeof Profile.normalizeProfile !== "function") return [];
    return Profile.normalizeProfile(current()).layers || [];
  }

  // Infrastructure popups show only what the campus profile holds. An accessible
  // entrance gets a link labelled as the accessible route; a gate shows its recorded
  // restriction. Missing details are omitted, never guessed.
  function infraPopup(point, group) {
    const isGate = group.key === "gates";
    const accessible = group.key === "accessibleEntrances";
    return [
      `<b>${esc(point.name)}</b>`,
      `<span class="popup__muted">${group.icon} ${esc(group.label)}</span>`,
      point.hours
        ? `<br /><span class="popup__muted">${isGate ? "Gate hours" : "Hours"}: ${esc(point.hours)}</span>`
        : "",
      `<br /><span class="popup__status">${esc(point.status.label)}</span>`,
      `<br /><span class="popup__muted">${esc(point.checked)}</span>`,
      point.note
        ? `<br /><span class="popup__muted">${isGate ? "Gate restriction" : "Note"}: ${esc(point.note)}</span>`
        : "",
      point.sourceUrl
        ? `<br /><a class="popup__link" href="${esc(point.sourceUrl)}" target="_blank" rel="noopener">Source${
            point.sourceHost ? `: ${esc(point.sourceHost)}` : ""
          }</a>`
        : "",
      `<br /><a class="popup__link" target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&destination=${point.lat},${point.lng}">${
        accessible ? "Directions to this accessible entrance →" : "Directions →"
      }</a>`,
    ]
      .filter(Boolean)
      .join("");
  }

  // The chips double as the legend: icon and text together, never colour alone.
  function renderInfraFilters() {
    const host = $("#infraFilters");
    if (!host) return;
    const groups = infraGroups();
    if (!groups.length) {
      host.hidden = true;
      host.innerHTML = "";
      return;
    }
    host.hidden = false;
    host.innerHTML = groups
      .map((group) => {
        const on = !state.infraOff.has(group.key);
        return `<button class="filter" type="button" data-infra="${esc(group.key)}" aria-pressed="${on}"><span aria-hidden="true">${
          group.icon
        }</span> ${esc(group.label)}</button>`;
      })
      .join("");
  }

  function plotInfra() {
    if (!state.infraGroup) return;
    state.infraGroup.clearLayers();
    infraGroups().forEach((group) => {
      if (state.infraOff.has(group.key)) return;
      group.points.forEach((point) => {
        const marker = L.marker([point.lat, point.lng], {
          icon: pinIcon(`pin--infra pin--infra-${group.key}`, group.icon, 30),
          title: `${group.label}: ${point.name}`,
          keyboard: true,
          riseOnHover: true,
        }).addTo(state.infraGroup);
        nameMarker(marker, `${group.label}: ${point.name}`);
        bindMapPopup(marker, infraPopup(point, group), `${group.label}: ${point.name}`);
      });
    });
  }

  function renderNearby() {
    const host = $("#nearbyList");
    if (!host) return;
    if (!state.services.length) return;
    const status = state.nearby.status || { kind: "live" };
    const sourceBadge =
      status.kind === "cached" ? "Cached result" : status.kind === "fallback" ? "Fallback result" : "Live result";
    const sourceBadgeClass =
      status.kind === "cached" ? "near__badge--cached" : status.kind === "fallback" ? "near__badge--fallback" : "near__badge--live";
    const visible = state.services.filter((s) => state.activeTypes.has(s.type));
    if (!visible.length) {
      host.innerHTML = `<p class="near near--empty">No services of that type within 3 km. Try the national helplines above — they work anywhere. Call <a class="near__call" href="tel:112">112</a> or <a class="near__call" href="tel:108">108</a>.</p>`;
      return;
    }
    const fetched = status.at ? `Last fetched ${sinceLabel(status.at)}` : "Last fetched time unavailable";
    host.innerHTML =
      visible
        .map((s) => {
          const meta = AMENITY[s.type];
          const phone = s.phone;
          const sourceType = s.source === "nominatim" ? "Nominatim search" : "Overpass API";
          const osmUrl = `https://www.openstreetmap.org/?mlat=${s.lat}&mlon=${s.lng}#map=19/${s.lat}/${s.lng}`;
          const directions = `https://www.google.com/maps/dir/?api=1&destination=${s.lat},${s.lng}`;
          return `<article class="near">
            <div class="near__top">
              <span class="near__emoji" aria-hidden="true">${meta.emoji}</span>
              <div>
                <div class="near__name">${esc(s.name)}</div>
                <div class="near__type">${esc(meta.label)}</div>
              </div>
              <span class="near__dist">${km(s.dist)}</span>
            </div>
            <div class="near__badges">
              <span class="near__badge">Straight-line distance</span>
              <span class="near__badge">${ROAD_STATUS}</span>
              <span class="near__badge ${sourceBadgeClass}">${sourceBadge}</span>
              <span class="near__badge">${
                s.hours ? `Hours: ${esc(s.hours)} · not live` : "Hours unknown"
              }</span>
            </div>
            <p class="near__meta">Source: <a href="${esc(osmUrl)}" target="_blank" rel="noopener">OpenStreetMap</a> · ${esc(
              sourceType
            )}<br />${esc(fetched)} · Not campus-verified · Not endorsed by Campus SOS</p>
            <div class="near__actions">
              ${phone ? `<a class="near__link near__link--call" href="${tel(phone)}">Call</a><span class="near__phone">${esc(phone)}</span>` : `<span class="near__phone">No public number on OSM</span>`}
              <a class="near__link" target="_blank" rel="noopener" href="${esc(directions)}">Directions</a>
            </div>
            ${reportBlock({ label: `${meta.label}: ${s.name}`, number: phone, sourceUrl: osmUrl, email: "", allowLocation: false })}
          </article>`;
        })
        .join("") +
      `<p class="near__note">${DISTANCE_NOTE}</p>` +
      dataQualityNote();
    $("#nearCountChip").textContent =
      status.kind === "cached" ? `${visible.length} nearby · saved` : `${visible.length} nearby · 3 km`;
  }

  function renderNearbyEmpty(c, note) {
    const host = $("#nearbyList");
    if (!host) return;
    const place = encodeURIComponent(`${c.name}, ${c.city}`);
    const search = safeHttpUrl(`https://www.google.com/maps/search/hospital+near+${place}`);
    host.innerHTML = `
      <p class="near near--empty"><strong>No hospitals, police stations, clinics, pharmacies or fire stations are mapped within 3 km.</strong> ${esc(
        note || ""
      )} Emergency numbers still work: call <a class="near__call" href="tel:112">112</a> for police, fire and rescue, or <a class="near__call" href="tel:108">108</a> for an ambulance.</p>
      ${emergencyActionsCard(
        search
          ? `<a class="near__link" target="_blank" rel="noopener" href="${esc(search)}">Search hospitals in Maps</a>`
          : ""
      )}`;
  }

  async function loadNearby(c, { silent = false, force = false } = {}) {
    if (!c) return;
    const seq = ++state.reqSeq;
    // A newer request, a campus change or the user leaving aborts the previous one.
    if (state.nearby.ctl) state.nearby.ctl.abort();
    const ctl = new AbortController();
    state.nearby.ctl = ctl;
    const deadline = setTimeout(() => {
      if (!ctl.signal.aborted) ctl.abort(new DOMException("Nearby lookup deadline", "TimeoutError"));
    }, NEARBY.deadlineMs);
    state.nearby.loading = true;

    if (isOffline()) {
      clearTimeout(deadline);
      state.nearby.loading = false;
      state.services = [];
      state.nearby.status = { kind: "search", note: "offline" };
      $("#nearCountChip").textContent = "Nearby · offline";
      renderNearbyStatus();
      renderNearbyOffline(c);
      plotNearby();
      if (!silent) announce(`${c.short} selected. You are offline, so live nearby services are unavailable.`);
      return;
    }

    // Stale-while-revalidate: a saved answer is shown immediately, then refreshed.
    const cached = force ? null : readNearbyCache(c.id);
    if (cached) {
      state.services = cached.list;
      state.nearby.status = { kind: "cached", at: cached.savedAt, note: "refreshing…" };
      $("#nearCountChip").textContent = `${cached.list.length} nearby · saved`;
      if (cached.list.length) renderNearby();
      else renderNearbyEmpty(c, `A saved copy from ${sinceLabel(cached.savedAt)} is being refreshed.`);
      plotNearby();
    } else {
      state.services = [];
      state.nearby.status = null;
      plotNearby();
      $("#nearbyList").innerHTML = `<p class="near near--empty">Checking live emergency services around ${esc(c.short)}…</p>`;
      $("#nearCountChip").textContent = "Nearby · scanning…";
    }
    renderNearbyStatus();
    if (!silent && !cached) announce(`Showing ${c.short}. Loading live nearby services.`);

    try {
      const result = await fetchNearby(c, ctl.signal);
      if (seq !== state.reqSeq) return;
      state.services = result.list;
      state.nearby.status = {
        kind: result.source === "nominatim" ? "fallback" : "live",
        at: Date.now(),
      };
      writeNearbyCache(c.id, { savedAt: Date.now(), source: result.source, list: result.list });
      renderNearbyStatus();
      if (result.list.length) renderNearby();
      else renderNearbyEmpty(c, "The live lookup returned no mapped places.");
      plotNearby();
      updateLocationPanel();
      $("#nearCountChip").textContent = result.list.length ? `${result.list.length} nearby · 3 km` : "No OSM services";
      if (!silent) {
        announce(
          result.list.length
            ? `Showing ${c.short}. ${result.list.length} nearby services found within 3 km.`
            : `Showing ${c.short}. No nearby services are mapped. Ambulance 108 still works.`
        );
      }
    } catch (err) {
      if (seq !== state.reqSeq) return;
      const reason = friendlyNearbyError(err);
      if (cached) {
        state.services = cached.list;
        state.nearby.status = { kind: "cached", at: cached.savedAt, note: "live refresh failed" };
        $("#nearCountChip").textContent = `${cached.list.length} nearby · saved`;
        renderNearbyStatus();
        if (cached.list.length) renderNearby();
        else renderNearbyEmpty(c, reason);
        plotNearby();
        if (!silent) announce(`Showing ${c.short}. Saved nearby places are shown; the live refresh failed.`);
      } else {
        state.services = [];
        state.nearby.status = { kind: "search", note: "live data unavailable" };
        $("#nearCountChip").textContent = "Nearby · map search";
        renderNearbyStatus();
        renderNearbyFallback(c, reason);
        plotNearby();
        if (!silent) announce(`Showing ${c.short}. Live nearby services could not load; map search links and 112 are shown instead.`);
      }
    } finally {
      clearTimeout(deadline);
      if (state.nearby.ctl === ctl) {
        state.nearby.ctl = null;
        state.nearby.loading = false;
        renderNearbyStatus();
      }
    }
  }

  /* ---------------------------------------------------------- live weather */

  async function loadWeather(c) {
    const chip = $("#weatherChip");
    if (!chip) return;
    if (isOffline()) {
      applyOfflineWeather();
      return;
    }
    chip.textContent = "☁️ —";
    try {
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${c.lat}&longitude=${c.lng}&current=temperature_2m,weather_code&timezone=Asia%2FKolkata`;
      const res = await fetch(url);
      if (!res.ok) throw new Error("weather " + res.status);
      const j = await res.json();
      const reading = j && typeof j === "object" && j.current && typeof j.current === "object" ? j.current : null;
      const temp = reading ? Math.round(Number(reading.temperature_2m)) : NaN;
      const code = reading ? Number(reading.weather_code) : NaN;
      // A missing or non-numeric reading means the chip says "unavailable" rather
      // than showing "NaN°C".
      if (!Number.isFinite(temp) || !Number.isFinite(code)) throw new Error("no reading");
      chip.textContent = `${WEEK_EMOJI[code] || "🌡️"} ${temp}°C ${WEEK_TEXT[code] || ""} · live`;
      chip.title = `Live conditions at ${c.city}`;
    } catch (_) {
      chip.textContent = "🌤️ Weather unavailable";
      chip.title = "Live conditions could not be fetched";
    }
  }

  /* -------------------------------------------------------------- filters */

  function renderFilters() {
    const host = $("#typeFilters");
    host.innerHTML = Object.entries(AMENITY)
      .map(
        ([key, meta]) =>
          `<button class="filter" type="button" data-type="${key}" aria-pressed="${
            state.activeTypes.has(key) ? "true" : "false"
          }"><span aria-hidden="true">${meta.emoji}</span> ${meta.label}</button>`
      )
      .join("");
  }

  /* ------------------------------------------------------- geo location */

  function setGeoStatus(text) {
    $("#geoStatus").textContent = text;
  }

  /* --------------------------------------------------- GPS test mode (dev only)
   * `?gpsTest=good|moderate|low|denied|unavailable|timeout` feeds a deterministic
   * position, or a geolocation error, into the normal success and error paths, so
   * every GPS state can be screenshotted and asserted on a machine with no fix.
   * This exists only for visual and automated testing: with no such query
   * parameter nothing below is used and navigator.geolocation behaves as before.
   */
  const GPS_TEST_STATES = ["good", "moderate", "low", "denied", "unavailable", "timeout"];
  const GPS_TEST_ERROR_CODES = { denied: 1, unavailable: 2, timeout: 3 };
  // Offsets are degrees from the selected campus: 0 m, ~95 m, ~500 m.
  const GPS_TEST_FIXES = {
    good: { dLat: 0, dLng: 0, accuracy: 25 },
    moderate: { dLat: 0.0006, dLng: 0.0006, accuracy: 120 },
    low: { dLat: 0.0032, dLng: 0.0032, accuracy: 350 },
  };

  function readGpsTestState() {
    try {
      const value = new URLSearchParams(window.location.search).get("gpsTest");
      return GPS_TEST_STATES.indexOf(value) >= 0 ? value : null;
    } catch (_) {
      return null;
    }
  }

  const gpsTest = readGpsTestState();

  function gpsTestPosition(name) {
    const c = current();
    const spec = GPS_TEST_FIXES[name];
    return {
      coords: {
        // 5 dp keeps mock coordinates free of float noise in links and messages.
        latitude: Number((c.lat + spec.dLat).toFixed(5)),
        longitude: Number((c.lng + spec.dLng).toFixed(5)),
        accuracy: spec.accuracy,
        altitude: null,
        altitudeAccuracy: null,
        heading: null,
        speed: null,
      },
      timestamp: Date.now(),
    };
  }

  // Same shape as a real GeolocationPositionError: { code, message }.
  function gpsTestError(code) {
    const message = ["", "User denied Geolocation", "Position unavailable", "Timeout expired"][code] || "GPS error";
    return { code, message };
  }

  function requestPosition(timeout = 12000) {
    return new Promise((resolve, reject) => {
      if (gpsTest) {
        const c = current();
        const code = GPS_TEST_ERROR_CODES[gpsTest];
        if (!c) reject(gpsTestError(2));
        else if (code) reject(gpsTestError(code));
        else resolve(gpsTestPosition(gpsTest));
        return;
      }
      if (!navigator.geolocation) {
        reject(new Error("unsupported"));
        return;
      }
      navigator.geolocation.getCurrentPosition(resolve, reject, {
        enableHighAccuracy: true,
        timeout,
        maximumAge: 30000,
      });
    });
  }

  // Draws the "you are here" pin + accuracy ring and updates the status line.
  function applyPosition(pos, { fit = true } = {}) {
    const lat = pos.coords.latitude;
    const lng = pos.coords.longitude;
    const rawAcc = pos.coords ? pos.coords.accuracy : null;
    const acc = Number.isFinite(rawAcc) ? Math.round(rawAcc) : null;
    state.me = [lat, lng];
    const map = ensureMap();
    state.meLayer.clearLayers();
    L.circle([lat, lng], { radius: Math.max(acc == null ? 25 : acc, 25), color: "#4ce2ff", weight: 1.5, fillColor: "#4ce2ff", fillOpacity: 0.1 }).addTo(state.meLayer);
    L.marker([lat, lng], { icon: pinIcon("pin--me", "🧍", 30), title: "You are here", zIndexOffset: 800 })
      .bindPopup(`<b>You are here</b><br /><span class="popup__muted">${acc != null ? `±${acc} m accuracy` : "accuracy not reported"}</span>`)
      .addTo(state.meLayer);
    const c = current();
    state.meAcc = acc;
    state.locMode = "gps";
    if (fit) map.fitBounds(L.latLngBounds([[c.lat, c.lng], [lat, lng]]).pad(0.3), { maxZoom: 16 });
    updateLocationPanel();
    return acc;
  }

  // Used by the mobile emergency bar: try for a live fix, then share.
  // Sharing is optional and never gates the 112 call.
  async function shareMyLocation() {
    if (!state.me) {
      try {
        const pos = await requestPosition(6000);
        applyPosition(pos, { fit: false });
      } catch (_) { /* denied or unavailable — share the campus pin instead */ }
    }
    await shareLocation();
  }

  /* ------------------------------------------------ emergency location panel */

  // Pure helpers live in lib/location-core.js so the Node tests can exercise the same code.
  const Core = window.CampusLocationCore || null;
  const gmaps = (lat, lng) =>
    Core && Core.mapsLink ? Core.mapsLink(lat, lng) : `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
  const osmLink = (lat, lng) =>
    Core && Core.osmLink
      ? Core.osmLink(lat, lng)
      : `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=17/${lat}/${lng}`;
  const GEO_ERRORS = (Core && Core.GEO_ERRORS) || {};

  // Read from memory only: coordinates are never written to localStorage or sessionStorage.
  function currentLocation() {
    const c = current();
    if (!c) return null;
    if (state.locMode === "gps" && state.me) {
      const loc = { lat: state.me[0], lng: state.me[1], accuracy: state.meAcc, source: "gps" };
      loc.label = Core && Core.confidenceLabel ? Core.confidenceLabel(loc) : "Approximate location";
      return loc;
    }
    return {
      lat: c.lat,
      lng: c.lng,
      accuracy: null,
      label: Core && Core.confidenceLabel ? Core.confidenceLabel({ source: "campus" }) : "Campus location",
      source: "campus",
    };
  }

  function nearestLandmark() {
    const s = state.services && state.services[0];
    if (!s) return null;
    return { name: s.name, type: (AMENITY[s.type] || {}).label || "place", dist: s.dist };
  }

  function buildEmergencyMessage(loc, campus, landmarkName) {
    if (Core && Core.buildEmergencyMessage) {
      return Core.buildEmergencyMessage(loc, campus.name, landmarkName || "");
    }
    const near = landmarkName ? `, near ${landmarkName}` : "";
    return `Emergency at ${campus.name}${near}. My location: ${gmaps(loc.lat, loc.lng)}.`;
  }

  const copyText = (text) => (Core && Core.copyText ? Core.copyText(text) : Promise.resolve(false));

  function chosenLandmark() {
    const manual = (state.landmark || "").trim();
    if (manual) return manual;
    const near = nearestLandmark();
    return near ? near.name : "";
  }

  // Suggestions come from data we actually hold: an optional campus `landmarks`
  // list, plus named places already returned by the live OpenStreetMap lookup.
  function landmarkSuggestions() {
    const c = current();
    const out = [];
    const seen = new Set();
    const push = (name, kind) => {
      const clean = String(name || "").trim();
      if (!clean) return;
      const key = clean.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      out.push({ name: clean, kind });
    };
    if (c && Array.isArray(c.landmarks)) c.landmarks.forEach((item) => push(item, "campus"));
    (state.services || []).forEach((s) => push(s.name, (AMENITY[s.type] || {}).label || "nearby"));
    return out.slice(0, 6);
  }

  function renderLandmarkChips() {
    const host = $("#landmarkChips");
    if (!host) return;
    const manual = (state.landmark || "").trim();
    const items = landmarkSuggestions();
    if (!items.length && !manual) {
      host.hidden = true;
      host.innerHTML = "";
      return;
    }
    host.hidden = false;
    host.innerHTML =
      (manual ? `<button class="locchip locchip--clear" type="button" data-landmark="">Clear</button>` : "") +
      items
        .map((item) => {
          const on = manual && manual.toLowerCase() === item.name.toLowerCase();
          return `<button class="locchip${on ? " is-on" : ""}" type="button" data-landmark="${esc(
            item.name
          )}" aria-pressed="${on ? "true" : "false"}">${esc(item.name)}<span class="locchip__kind">${esc(
            item.kind
          )}</span></button>`;
        })
        .join("");
  }

  function updateLocationPanel() {
    const host = $("#locDetails");
    const c = current();
    if (!host || !c) return;
    const loc = currentLocation();
    const landmark = nearestLandmark();
    const manualLandmark = (state.landmark || "").trim();

    ["#copyLocBtn", "#shareBtn", "#copyMsgBtn"].forEach((sel) => {
      const btn = $(sel);
      if (btn) btn.disabled = !loc;
    });
    renderLandmarkChips();

    if (!loc) {
      host.hidden = true;
      host.innerHTML = "";
      setGeoStatus("No campus selected, so there is nothing to share yet.");
      return;
    }

    const gps = loc.source === "gps";
    const tagClass = !gps ? "loctag--campus" : loc.accuracy != null && loc.accuracy < 50 ? "loctag--gps" : "loctag--approx";
    const plus = Core && Core.encodePlusCode ? Core.encodePlusCode(loc.lat, loc.lng) : null;
    const plusText = plus ? `${plus}${gps ? "" : " · campus pin"}` : "Plus Code unavailable in this browser.";
    const band = gps && Core && Core.accuracyBand ? Core.accuracyBand(loc.accuracy) : null;
    const bandHtml = band
      ? `<p class="locband locband--${band.id}">${esc(band.label)}</p>`
      : gps
        ? `<p class="locband locband--unknown">GPS accuracy not reported</p>`
        : `<p class="locband locband--campus">Campus-level reference — not a GPS fix</p>`;

    host.hidden = false;
    host.innerHTML = `
      <span class="loctag ${tagClass}">${esc(loc.label)}</span>
      ${bandHtml}
      <dl class="locgrid">
        <div><dt>Campus</dt><dd>${esc(c.short)}</dd></div>
        <div><dt>Latitude</dt><dd>${loc.lat.toFixed(5)}</dd></div>
        <div><dt>Longitude</dt><dd>${loc.lng.toFixed(5)}</dd></div>
        <div><dt>GPS accuracy</dt><dd>${loc.accuracy != null ? `±${Math.round(loc.accuracy)} m` : "Not available"}</dd></div>
        <div><dt>Plus Code</dt><dd>${esc(plusText)}</dd></div>
        ${landmark ? `<div><dt>Nearest mapped place</dt><dd>${esc(landmark.name)} · ${km(landmark.dist)}</dd></div>` : ""}
        ${manualLandmark ? `<div><dt>Landmark used</dt><dd>${esc(manualLandmark)}</dd></div>` : ""}
      </dl>
      <div class="loclinks">
        <a href="${gmaps(loc.lat, loc.lng)}" target="_blank" rel="noopener">Google Maps ↗</a>
        <a href="${osmLink(loc.lat, loc.lng)}" target="_blank" rel="noopener">OpenStreetMap ↗</a>
      </div>
    `;

    if (state.geoError) {
      // A real error explanation outranks background re-renders, so it is not lost
      // when the nearby-places lookup finishes a moment after a failed fix.
      setGeoStatus(state.geoError);
    } else if (!gps) {
      setGeoStatus("Using the campus pin, not a live GPS fix. Tap “Get my location” when you can share an exact position.");
    } else if (loc.accuracy == null) {
      setGeoStatus("GPS fix received, but the browser did not report an accuracy. Treat it as approximate.");
    } else if (loc.accuracy > 200) {
      setGeoStatus(`Low-accuracy GPS fix (±${Math.round(loc.accuracy)} m). Add a landmark so people can find you.`);
    } else if (loc.accuracy >= 50) {
      setGeoStatus(`Moderate GPS fix (±${Math.round(loc.accuracy)} m). A landmark alongside it helps.`);
    } else {
      const d = haversine([c.lat, c.lng], [loc.lat, loc.lng]);
      setGeoStatus(`Live GPS fix · you are ${km(d)} from ${c.short}. Kept in this tab only.`);
    }
  }

  function useCampusPin() {
    state.locMode = "campus";
    state.geoError = "";
    state.me = null;
    state.meAcc = null;
    if (state.meLayer) state.meLayer.clearLayers();
    updateLocationPanel();
    toast("Using the campus pin");
  }

  /* Copy fallback: when both the Clipboard API and execCommand refuse, the text
   * is shown already selected so it can still be copied by hand. */
  function showCopyFallback(text) {
    const box = $("#copyFallback");
    const area = $("#copyFallbackText");
    if (!box || !area) return;
    area.value = text;
    box.hidden = false;
    area.focus({ preventScroll: true });
    try {
      area.select();
    } catch (_) {
      /* selection is a convenience, not a requirement */
    }
  }

  function hideCopyFallback() {
    const box = $("#copyFallback");
    if (box) box.hidden = true;
  }

  async function copyWithFallback(text, okMessage) {
    const ok = await copyText(text);
    if (ok) {
      hideCopyFallback();
      toast(okMessage);
      return;
    }
    showCopyFallback(text);
    toast("Copy blocked by the browser — the text is selected below");
  }

  async function copyLocation() {
    const loc = currentLocation();
    if (!loc) return;
    const acc = loc.accuracy != null ? ` (±${Math.round(loc.accuracy)} m)` : "";
    const text = `${loc.lat.toFixed(5)}, ${loc.lng.toFixed(5)}${acc} — ${loc.label}, ${current().name}. ${gmaps(loc.lat, loc.lng)}`;
    await copyWithFallback(text, "Location copied");
  }

  async function copyMessage() {
    const loc = currentLocation();
    if (!loc) return;
    const text = buildEmergencyMessage(loc, current(), chosenLandmark());
    await copyWithFallback(text, "Emergency message copied");
  }

  async function locateMe() {
    const btn = $("#locateBtn");
    if (!navigator.geolocation && !gpsTest) {
      setGeoStatus("This browser has no geolocation. The campus pin below still creates a shareable map link.");
      toast("Location not supported");
      return;
    }
    if (btn) {
      btn.disabled = true;
      btn.textContent = "Getting location…";
    }
    setGeoStatus("Asking your browser for a GPS fix. Nothing leaves this device.");
    state.geoError = "";
    try {
      const pos = await requestPosition(12000);
      state.geoError = "";
      applyPosition(pos);
    } catch (err) {
      state.locMode = "campus";
      state.geoError = GEO_ERRORS[err && err.code] || "Couldn't get a location fix. Use the campus location instead.";
      state.me = null;
      state.meAcc = null;
      if (state.meLayer) state.meLayer.clearLayers();
      updateLocationPanel();
      toast("Using the campus pin");
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = "📍 Get my location";
      }
    }
  }

  async function shareLocation() {
    const loc = currentLocation();
    const c = current();
    if (!loc || !c) return;
    const text = buildEmergencyMessage(loc, c, chosenLandmark());
    const url = gmaps(loc.lat, loc.lng);
    try {
      if (navigator.share) {
        await navigator.share({ title: "Campus SOS — my location", text, url });
        return;
      }
    } catch (err) {
      if (err && err.name === "AbortError") return;
    }
    const ok = await copyText(text);
    if (ok) {
      toast("Sharing not supported here — message copied");
    } else {
      showCopyFallback(text);
      toast("Sharing not supported — the text is selected below");
    }
  }

  /* ------------------------------------------------------------- wiring */

  function selectCampus(id, { fromSelect = false, silent = false } = {}) {
    const c = COLLEGES.find((x) => x.id === id);
    if (!c) return;
    state.id = c.id;
    try { localStorage.setItem("campussos.campus", c.id); } catch (_) { /* Storage is optional. */ }
    state.me = null;
    state.meAcc = null;
    state.locMode = "campus";
    state.geoError = "";
    state.landmark = "";
    state.services = [];
    if (state.meLayer) state.meLayer.clearLayers();
    const landmarkField = $("#landmarkInput");
    if (landmarkField) landmarkField.value = "";
    updateLocationPanel();
    if (!fromSelect) {
      const sel = $("#collegeSelect");
      if (![...sel.options].some((o) => o.value === c.id)) {
        $("#stateSelect").value = "";
        $("#collegeSearch").value = "";
        renderCollegeOptions();
      }
      sel.value = c.id;
    }
    renderCampus();
    renderDesk();
    plotCampus(c);
    renderInfraFilters();
    plotInfra();
    renderInstructions();
    loadWeather(c);
    loadNearby(c, { silent }).catch(() => {});
  }

  /* ------------------------------------------------------- emergency controls */

  function initSosControls() {
    const bar = $("#sosbar");
    const mini = $("#sosMini");
    const minBtn = $("#sosMin");
    const expandBtn = $("#sosExpand");
    const shareBtn = $("#sosShare");
    const deskBtn = $("#sosDesktop");
    const heroDial = $("#heroDial");

    const setMinimized = (min) => {
      if (!bar) return;
      bar.dataset.minimized = min ? "true" : "false";
      if (mini) mini.dataset.open = min ? "true" : "false";
      if (minBtn) minBtn.setAttribute("aria-expanded", min ? "false" : "true");
      if (expandBtn) expandBtn.setAttribute("aria-expanded", min ? "false" : "true");
      document.body.classList.toggle("sos-minimized", min);
    };

    if (minBtn) {
      minBtn.addEventListener("click", () => {
        setMinimized(true);
        if (expandBtn) expandBtn.focus({ preventScroll: true });
      });
    }
    if (expandBtn) {
      expandBtn.addEventListener("click", () => {
        setMinimized(false);
        if (minBtn) minBtn.focus({ preventScroll: true });
      });
    }
    if (shareBtn) shareBtn.addEventListener("click", shareMyLocation);

    // Desktop: keep the shortcut out of the way while the hero quick-dial is visible.
    if (deskBtn && heroDial && "IntersectionObserver" in window) {
      const observer = new IntersectionObserver(
        ([entry]) => {
          deskBtn.classList.toggle("is-muted", entry.isIntersecting);
        },
        { threshold: 0.4 }
      );
      observer.observe(heroDial);
    }
  }

  /* -------------------------------------------------------- help-now flow */

  const HELP_CATEGORIES = [
    {
      id: "danger",
      icon: "🚨",
      label: "Immediate danger or serious injury",
      hint: "Call 112 now and stay on the line. Say where you are. Police, fire, ambulance and rescue all respond to 112.",
      primary: { num: "112", text: "Call 112 — police, fire, ambulance, rescue", label: "Call emergency services at 112" },
    },
    {
      id: "fire",
      icon: "🔥",
      label: "Fire, smoke, chemical leak or explosion",
      hint: "Get out and stay out. Keep low under smoke, stay upwind of a chemical leak, and call 112. Do not go back for belongings.",
      primary: { num: "112", text: "Call 112 — fire and rescue", label: "Call emergency services at 112" },
      alt: { num: "101", text: "State fire control room — 101", label: "Call the fire control room at 101" },
    },
    {
      id: "medical",
      icon: "🚑",
      label: "Medical emergency",
      hint: "Call 108 for an ambulance and give the exact gate or landmark. If the person is unconscious or not breathing, call 112.",
      primary: { num: "108", text: "Call an ambulance — 108", label: "Call an ambulance at 108" },
    },
    {
      id: "harass",
      icon: "💜",
      label: "Harassment, stalking or violence",
      hint: "Move to a crowded, well-lit place. If you are in danger right now, call 112. For ongoing harassment, call 1091.",
      primary: { num: "112", text: "Call 112 — I am in danger now", label: "Call emergency services at 112" },
      alt: { num: "1091", text: "Women's helpline — 1091", label: "Call the women's helpline at 1091" },
    },
    {
      id: "ragging",
      icon: "🚫",
      label: "Ragging",
      hint: "Get to a safe place and tell someone you trust. Call the free national anti-ragging helpline, or 112 if you are being hurt right now.",
      primary: { num: "1800-180-5522", text: "Anti-ragging helpline", label: "Call the national anti-ragging helpline" },
    },
    {
      id: "cyber",
      icon: "💳",
      label: "Cyber fraud or financial scam",
      hint: "Call 1930 within 24 hours — early calls can freeze the money. Then tell your bank and keep screenshots.",
      primary: { num: "1930", text: "Report cyber fraud — 1930", label: "Call the cyber fraud line at 1930" },
    },
    {
      id: "mental",
      icon: "🫂",
      label: "Mental-health crisis",
      hint: "Call Tele-MANAS to speak to a counsellor now — free, 24×7. If you or someone else is in immediate danger, call 112.",
      primary: { num: "14416", text: "Talk to Tele-MANAS — 14416", label: "Call Tele-MANAS mental health support at 14416" },
    },
    {
      id: "unsure",
      icon: "🤷",
      label: "I am not sure",
      hint: "Move to a safe place if possible and call 112 if anyone is in immediate danger.",
      primary: { num: "112", text: "Call 112", label: "Call emergency services at 112" },
    },
  ];

  function initNearMe() {
    const button = $("#nearMeSearch");
    const status = $("#nearMeStatus");
    const results = $("#nearMeResults");
    button.addEventListener("click", async () => {
      button.disabled = true;
      results.hidden = true;
      results.replaceChildren();
      status.textContent = "Getting your location…";
      try {
        const { coords } = await requestPosition();
        const origin = {
          lat: Number(coords.latitude.toFixed(3)),
          lng: Number(coords.longitude.toFixed(3)),
        };
        status.textContent = "Looking for hospitals and police stations…";
        const controller = new AbortController();
        const deadline = setTimeout(() => controller.abort(), NEARBY.deadlineMs);
        try {
          const { list } = await fetchNearby(origin, controller.signal);
          const places = list.filter((place) => place.type === "hospital" || place.type === "police");
          status.textContent = places.length
            ? "Results from OpenStreetMap. Distances are approximate and availability is unconfirmed."
            : "No mapped hospitals or police stations found within 3 km. Try the Maps searches below.";
          results.innerHTML = places.map((place) => `
            <li>${esc(place.name)} · ${esc(AMENITY[place.type].label)} · ${esc(km(place.dist))} straight-line
              <a href="https://www.google.com/maps/dir/?api=1&amp;destination=${place.lat},${place.lng}" target="_blank" rel="noopener">Directions</a>
            </li>`).join("");
          results.hidden = !places.length;
        } catch {
          status.textContent = "Nearby results couldn’t load. Try the Maps searches below.";
        } finally {
          clearTimeout(deadline);
        }
      } catch (error) {
        status.textContent = error?.code === 1
          ? "Location permission was denied. You can allow it and try again, or use the Maps searches below."
          : "Your location couldn’t be found. Try again or use the Maps searches below.";
      } finally {
        button.disabled = false;
      }
    });
  }

  function initHelpFlow() {
    const trigger = $("#helpNow");
    const dialog = $("#sosflow");
    const list = $("#sosflowList");
    const detail = $("#sosflowDetail");
    const grid = $("#sosflowGrid");
    const closeBtn = $("#sosflowClose");
    if (!trigger || !dialog || !grid) return;

    let lastFocus = null;

    const focusables = () =>
      [...dialog.querySelectorAll('a[href], button:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')].filter(
        (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden"
      );

    grid.innerHTML = HELP_CATEGORIES.map(
      (c) => `<button class="sosflow__cat-btn" type="button" data-cat="${c.id}">
        <span class="sosflow__cat-icon" aria-hidden="true">${c.icon}</span>
        <span>${esc(c.label)}</span>
        <span class="sosflow__chev" aria-hidden="true">›</span>
      </button>`
    ).join("") + `
      <button class="sosflow__cat-btn" type="button" data-cat="without-campus">
        Continue without a campus
      </button>`;

    const showList = (focusId) => {
      detail.hidden = true;
      detail.innerHTML = "";
      list.hidden = false;
      if (focusId) {
        const btn = grid.querySelector(`[data-cat="${focusId}"]`);
        if (btn) btn.focus({ preventScroll: true });
      }
    };

    const showDetail = (cat, withoutCampus = false) => {
      const noDup = cat.primary.num !== "112";
      const campus = withoutCampus ? null : current();
      const landmark = withoutCampus ? "" : (state.landmark || "").trim();
      const locationPrompt = campus
        ? `My campus is ${campus.name}.`
        : "";
      const landmarkPrompt = landmark
        ? `My location reference is ${landmark}.`
        : "Location unknown. [Type an address, entrance, or nearby landmark here.]";
      detail.innerHTML = `
        <button class="sosflow__back" type="button" id="sosflowBack">
          <span aria-hidden="true">←</span> Back
        </button>
        <div class="sosflow__icon" aria-hidden="true">${cat.icon}</div>
        <h3 class="sosflow__cat" id="sosflowCat" tabindex="-1">${esc(withoutCampus ? "Emergency help without a campus" : cat.label)}</h3>
        <p class="sosflow__hint">${esc(cat.hint)}</p>
        <a class="sosflow__call" href="${tel(cat.primary.num)}" aria-label="${esc(cat.primary.label)}">
          <span class="sosflow__callnum" aria-hidden="true">${esc(cat.primary.num)}</span>
          <span class="sosflow__calltxt">${esc(cat.primary.text)}</span>
        </a>
        ${cat.id !== "cyber" ? `
          <div class="sosflow__script">
            <label for="sosflowMessage"><strong>What do I say?</strong></label>
            <textarea id="sosflowMessage" rows="4">${esc(
              ["I need help.", locationPrompt, landmarkPrompt, "What happened: [brief description].", "Callback number: [your number]."].filter(Boolean).join(" ")
            )}</textarea>
            <button class="sosflow__back" id="sosflowCopy" type="button">Copy emergency message</button>
            <p id="sosflowCopyStatus" role="status"></p>
          </div>
        ` : ""}
        ${
          cat.alt
            ? `<a class="sosflow__alt" href="${tel(cat.alt.num)}" aria-label="${esc(cat.alt.label)}">${esc(cat.alt.text)}</a>`
            : ""
        }
        ${
          noDup
            ? `<a class="sosflow__safety" href="tel:112" aria-label="Call emergency services at 112">
                 <strong>112</strong>
                 <span>${
                   cat.id === "cyber"
                     ? "If a person is in danger, call 112."
                     : "Immediate danger? Call 112 — police, fire, ambulance, rescue."
                 }</span>
               </a>`
            : ""
        }
      `;
      list.hidden = true;
      detail.hidden = false;
      const heading = $("#sosflowCat");
      if (heading) heading.focus({ preventScroll: true });
      const back = $("#sosflowBack");
      if (back) back.addEventListener("click", () => showList(withoutCampus ? "without-campus" : cat.id));
      const message = $("#sosflowMessage");
      const copy = $("#sosflowCopy");
      if (copy) copy.addEventListener("click", async () => {
        const status = $("#sosflowCopyStatus");
        const text = message.value.trim();
        if (!text) {
          status.textContent = "Type a message to copy.";
          message.focus();
          return;
        }
        if (await copyText(text)) {
          status.textContent = "Emergency message copied.";
        } else {
          message.focus();
          message.select();
          status.textContent = "Message selected. Use your device’s Copy command.";
        }
      });
    };

    // Everything behind the sheet is inert, so neither Tab nor a screen reader's
    // browse mode can reach a control that is visually covered.
    const pageRegions = () =>
      ["header.topbar", "main", "footer.footer", "#sosbar", "#sosMini", "#sosDesktop"]
        .map((selector) => $(selector))
        .filter(Boolean);

    const open = () => {
      lastFocus = document.activeElement && document.activeElement !== document.body ? document.activeElement : trigger;
      dialog.hidden = false;
      document.body.classList.add("sosflow-open");
      pageRegions().forEach((region) => {
        region.inert = true;
      });
      showList();
      dialog.focus({ preventScroll: true });
    };

    const close = () => {
      pageRegions().forEach((region) => {
        region.inert = false;
      });
      dialog.hidden = true;
      document.body.classList.remove("sosflow-open");
      if (lastFocus && typeof lastFocus.focus === "function") lastFocus.focus({ preventScroll: true });
    };

    trigger.addEventListener("click", open);
    if (closeBtn) closeBtn.addEventListener("click", close);
    dialog.addEventListener("click", (e) => {
      if (e.target.closest("[data-close]")) close();
    });

    grid.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-cat]");
      if (!btn) return;
      if (btn.dataset.cat === "without-campus") {
        showDetail(HELP_CATEGORIES[0], true);
        return;
      }
      const cat = HELP_CATEGORIES.find((c) => c.id === btn.dataset.cat);
      if (cat) showDetail(cat);
    });

    dialog.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        close();
        return;
      }
      if (e.key !== "Tab") return;
      const items = focusables();
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || active === dialog)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    });
  }

  // Development-only indicator: styled as a test harness, never as a real
  // location-confidence result, and excluded from copied or shared messages.
  function initGpsTestMode() {
    if (!gpsTest) return;
    const badge = $("#gpsTestBadge");
    if (badge) {
      badge.hidden = false;
      badge.textContent = `GPS TEST MODE: ${gpsTest.toUpperCase()}`;
    }
    locateMe();
  }

  /* --------------------------------------------- offline shell & network */

  // Everything here is deliberately conservative: the page never presents a
  // cached answer as live, and never stores coordinates or reports on disk.
  const net = {
    offline: typeof navigator !== "undefined" && navigator.onLine === false,
    cache: null,
    needRefresh: false,
    updateReady: false,
  };

  function isOffline() {
    return net.offline;
  }

  function formatWhen(ts) {
    try {
      return (
        new Intl.DateTimeFormat("en-IN", {
          day: "numeric",
          month: "short",
          hour: "2-digit",
          minute: "2-digit",
          hour12: false,
          timeZone: "Asia/Kolkata",
        }).format(new Date(ts)) + " IST"
      );
    } catch (_) {
      return new Date(ts).toLocaleString();
    }
  }

  function renderNetBar() {
    const bar = $("#netBar");
    if (!bar) return;
    const text = $("#netBarText");
    const refresh = $("#refreshLiveBtn");
    const update = $("#swUpdateBtn");
    const stamp = net.cache && net.cache.cachedAt ? formatWhen(net.cache.cachedAt) : "";

    if (net.offline) {
      bar.hidden = false;
      bar.dataset.state = "offline";
      text.textContent = `Offline — showing the saved copy${stamp ? ` saved ${stamp}` : ""}. Live nearby services and weather are unavailable.`;
      if (refresh) refresh.hidden = true;
    } else if (net.needRefresh) {
      bar.hidden = false;
      bar.dataset.state = "back";
      text.textContent = "Back online. Live nearby services and weather can load again.";
      if (refresh) refresh.hidden = false;
    } else if (net.updateReady) {
      bar.hidden = false;
      bar.dataset.state = "update";
      text.textContent = "A newer offline copy is ready to install.";
      if (refresh) refresh.hidden = true;
    } else {
      bar.hidden = true;
    }

    if (update) update.hidden = !net.updateReady;
  }

  function renderDataStamp() {
    const el = $("#dataStamp");
    if (!el) return;
    if (!net.cache || !net.cache.cachedAt) {
      el.hidden = true;
      return;
    }
    el.hidden = false;
    el.textContent = `Emergency numbers and the campus list were saved for offline use on this device: ${formatWhen(
      net.cache.cachedAt
    )}${net.offline ? " · you are offline now" : ""}. Helpline numbers can change — reload when you have a connection.`;
  }

  function applyOfflineWeather() {
    const chip = $("#weatherChip");
    if (!chip) return;
    chip.textContent = "🌤️ Weather unavailable offline";
    chip.title = "Live weather needs a connection";
  }

  function renderNearbyOffline(c) {
    const host = $("#nearbyList");
    if (!host) return;
    host.innerHTML = `
      <p class="near near--empty">
        <strong>Live nearby services unavailable offline.</strong>
        Hospitals, police stations and pharmacies are pulled from OpenStreetMap over the network, so they cannot load right now.
        Calling still works: <a href="tel:108">108</a> for an ambulance, <a href="tel:112">112</a> for police, fire and rescue.
      </p>
      <p class="near near--empty">Map searches around ${esc(c.short)} come back when you reconnect — tap “Refresh live data” above.</p>`;
    if (host.firstElementChild) host.firstElementChild.setAttribute("role", "note");
  }

  function renderMapOffline(c) {
    const host = $("#map");
    if (!host || host.querySelector(".map-offline")) return;
    host.innerHTML = `<p class="map-offline">Map tiles need a connection. The campus pin is ${c.lat.toFixed(
      4
    )}, ${c.lng.toFixed(4)} — the helplines and instructions on this page still work offline.</p>`;
  }

  async function readCacheInfo() {
    if (!("caches" in window)) return null;
    try {
      const cache = await caches.open("campussos-meta");
      const res = await cache.match(new URL("./__campus-sos-cache", location.href).href);
      if (!res) return null;
      const info = await res.json();
      return info && info.cachedAt ? info : null;
    } catch (_) {
      return null;
    }
  }

  function refreshCacheInfo() {
    return readCacheInfo().then((info) => {
      if (!info) return;
      net.cache = info;
      renderNetBar();
      renderDataStamp();
    });
  }

  function refreshLiveData() {
    const c = current();
    net.needRefresh = false;
    renderNetBar();
    if (!c) return;
    loadWeather(c);
    loadNearby(c, { force: true }).catch(() => {});
    toast("Refreshing live data");
  }

  let swRegistration = null;
  let swUpdateRequested = false;

  function markUpdateReady() {
    net.updateReady = true;
    renderNetBar();
  }

  // Registered only over HTTPS or on loopback, so a file:// copy or an unusual
  // development proxy never ends up with a stale worker. `?no-sw` opts out.
  function registerServiceWorker() {
    if (!("serviceWorker" in navigator)) return;
    let params = null;
    try {
      params = new URL(location.href).searchParams;
    } catch (_) {
      params = null;
    }
    if (params && params.has("no-sw")) return;
    const host = location.hostname;
    const loopback = host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "[::1]";
    if (location.protocol !== "https:" && !(location.protocol === "http:" && loopback)) return;

    navigator.serviceWorker
      .register("sw.js", { scope: "./", updateViaCache: "none" })
      .then((reg) => {
        swRegistration = reg;
        if (reg.waiting && navigator.serviceWorker.controller) markUpdateReady();
        reg.addEventListener("updatefound", () => {
          const installing = reg.installing;
          if (!installing) return;
          installing.addEventListener("statechange", () => {
            if (installing.state === "installed" && navigator.serviceWorker.controller) markUpdateReady();
          });
        });
        // Checks for a new worker in the background; harmless when offline.
        reg.update().catch(() => {});
      })
      .catch(() => {
        /* The app works without a worker; a failed registration is not an error here. */
      });

    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (swUpdateRequested) location.reload();
    });
  }

  function initOffline() {
    document.body.classList.toggle("is-offline", net.offline);
    renderNetBar();
    renderDataStamp();

    if ("caches" in window) {
      refreshCacheInfo();
      // The first visit writes the cache stamp during install, so read it again
      // once the worker is in control.
      if ("serviceWorker" in navigator) {
        navigator.serviceWorker.ready.then(refreshCacheInfo).catch(() => {});
        navigator.serviceWorker.addEventListener("controllerchange", refreshCacheInfo);
      }
    }

    window.addEventListener("offline", () => {
      net.offline = true;
      net.needRefresh = false;
      if (state.nearby.ctl) state.nearby.ctl.abort();
      document.body.classList.add("is-offline");
      renderNetBar();
      renderDataStamp();
      applyOfflineWeather();
      const c = current();
      if (c) {
        $("#nearCountChip").textContent = "Nearby · offline";
        renderNearbyOffline(c);
      }
    });

    window.addEventListener("online", () => {
      net.offline = false;
      net.needRefresh = true;
      document.body.classList.remove("is-offline");
      renderNetBar();
      renderDataStamp();
      toast("Back online — tap Refresh live data");
    });

    const refresh = $("#refreshLiveBtn");
    if (refresh) refresh.addEventListener("click", refreshLiveData);

    const updateBtn = $("#swUpdateBtn");
    if (updateBtn) {
      updateBtn.addEventListener("click", () => {
        const waiting = swRegistration && swRegistration.waiting;
        if (waiting) {
          swUpdateRequested = true;
          waiting.postMessage({ type: "SKIP_WAITING" });
        } else {
          location.reload();
        }
      });
    }

    const closeCopy = $("#copyFallbackClose");
    if (closeCopy) closeCopy.addEventListener("click", hideCopyFallback);

    registerServiceWorker();
  }

  function init() {
    initNearMe();
    if (!COLLEGES.length) {
      document.body.insertAdjacentHTML(
        "afterbegin",
        `<p class="dataerror">Campus data failed to load. Run <code>node scripts/geocode.mjs</code> to regenerate <code>data/colleges.js</code>.</p>`
      );
      return;
    }

    $("#campusCount").textContent = COLLEGES.length;
    $("#stateCount").textContent = uniqueStates().length;

    renderTicker();
    renderStateOptions();
    renderFilters();
    wireInstructions();
    initSosControls();
    initHelpFlow();

    $("#collegeSearch").addEventListener("input", renderCollegeOptions);
    $("#stateSelect").addEventListener("change", renderCollegeOptions);
    $("#collegeSelect").addEventListener("change", (e) => selectCampus(e.target.value, { fromSelect: true }));
    $("#locateBtn").addEventListener("click", locateMe);
    $("#shareBtn").addEventListener("click", shareLocation);
    const fallbackBtn = $("#fallbackBtn");
    if (fallbackBtn) fallbackBtn.addEventListener("click", useCampusPin);
    const copyLocBtn = $("#copyLocBtn");
    if (copyLocBtn) copyLocBtn.addEventListener("click", copyLocation);
    const copyMsgBtn = $("#copyMsgBtn");
    if (copyMsgBtn) copyMsgBtn.addEventListener("click", copyMessage);

    const landmarkInput = $("#landmarkInput");
    if (landmarkInput) {
      landmarkInput.addEventListener("input", () => {
        state.landmark = landmarkInput.value;
        updateLocationPanel();
      });
    }
    const landmarkChips = $("#landmarkChips");
    if (landmarkChips) {
      landmarkChips.addEventListener("click", (e) => {
        const chip = e.target.closest("[data-landmark]");
        if (!chip) return;
        state.landmark = chip.dataset.landmark || "";
        if (landmarkInput) {
          landmarkInput.value = state.landmark;
          landmarkInput.focus({ preventScroll: true });
        }
        updateLocationPanel();
      });
    }

    $("#typeFilters").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-type]");
      if (!btn) return;
      const type = btn.dataset.type;
      if (state.activeTypes.has(type)) state.activeTypes.delete(type);
      else state.activeTypes.add(type);
      btn.setAttribute("aria-pressed", state.activeTypes.has(type) ? "true" : "false");
      plotNearby();
      renderNearby();
    });

    const nearbyRetry = $("#nearbyRetry");
    if (nearbyRetry) {
      nearbyRetry.addEventListener("click", () => {
        if (isOffline()) {
          toast("Still offline — live nearby services need a connection");
          return;
        }
        loadNearby(current(), { force: true }).catch(() => {});
      });
    }

    const infraFilters = $("#infraFilters");
    if (infraFilters) {
      infraFilters.addEventListener("click", (e) => {
        const btn = e.target.closest("[data-infra]");
        if (!btn) return;
        const key = btn.dataset.infra;
        if (state.infraOff.has(key)) state.infraOff.delete(key);
        else state.infraOff.add(key);
        renderInfraFilters();
        plotInfra();
        const refreshed = $(`#infraFilters [data-infra="${key}"]`);
        if (refreshed) refreshed.focus({ preventScroll: true });
      });
    }

    renderCollegeOptions();
    wireProfileJump();
    wireReports();
    const startId = COLLEGES.some((c) => c.id === state.id) ? state.id : COLLEGES[0].id;
    // The first campus is not a change: no announcement on initial load.
    selectCampus(startId, { silent: true });
    initOffline();
    initGpsTestMode();
  }

  init();
})();
