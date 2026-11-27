/* Campus SOS — dedicated student support page. */
(() => {
  "use strict";
  const COLLEGES = [...(window.COLLEGES || []), ...(window.UNIVERSITIES || [])];
  const Profile = window.CampusProfile;
  const $ = selector => document.querySelector(selector);
  const esc = value => String(value ?? "").replace(/[&<>"']/g, ch => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
  let campusId;
  try { campusId = localStorage.getItem("campussos.campus"); } catch (_) {}
  const current = () => COLLEGES.find(c => c.id === campusId) || COLLEGES[0];
  // Source checks are editorial dates, never the date the browser cached a file.
  const SUPPORT_SOURCES = {
    emergency: { url: "https://www.mha.gov.in/emergency-response-support-system-erss", label: "Ministry of Home Affairs", checked: "2026-11-17" },
    telemanas: { url: "https://www.pib.gov.in/PressReleaseIframePage.aspx?PRID=2321522&lang=2&reg=48", label: "Ministry of Health and Family Welfare / PIB", checked: "2026-11-17" }
  };

  // Link only to a parsed http(s) URL, the same rule the campus profiles use.
  function supportSource(source) {
    const url = Profile && typeof Profile.safeUrl === "function" ? Profile.safeUrl(source.url) : "";
    const link = url
      ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(source.label)}</a>`
      : esc(source.label);
    return `<p class="support__meta">National · Source: ${link}<br>Last checked: <time datetime="${esc(source.checked)}">17 Nov 2026</time> (published information)</p>`;
  }

  function renderSupport() {
    const c = current();
    if (!c) return;
    const raw = c.emergency && c.emergency.counsellor;
    const counsellor = Profile && Profile.normalizeContact(raw);
    const checked = raw && /^\d{4}-\d{2}-\d{2}$/.test(raw.verifiedAt || "") &&
      Number.isFinite(Date.parse(raw.verifiedAt)) && raw.verifiedAt <= "2026-11-17";
    const eligible = !c.profileExample && counsellor && checked && counsellor.sourceUrl &&
      counsellor.status.id === "institution_verified" && (counsellor.tel || counsellor.url || counsellor.mailto);
    const campusHelp = eligible ? `<div class="support__contact"><h4>${esc(counsellor.label)}</h4>
      ${counsellor.tel ? `<a class="support__call" href="${esc(counsellor.tel)}">Call ${esc(counsellor.phone)}</a>` : ""}
      ${counsellor.url ? `<p><a href="${esc(counsellor.url)}">Counsellor website</a></p>` : ""}
      ${counsellor.mailto ? `<p><a href="${esc(counsellor.mailto)}">Email ${esc(counsellor.email)}</a> — responses may take time.</p>` : ""}
      ${counsellor.hours ? `<p>Published hours: ${esc(counsellor.hours)}</p>` : "<p>Hours not published in the campus data.</p>"}
      <p class="support__meta">Campus-based · Institution verified<br>Source: <a href="${esc(counsellor.sourceUrl)}">${esc(counsellor.sourceHost)}</a><br>${esc(counsellor.checked)}</p></div>` :
      `<p>No institutionally verified counsellor contact is available in the saved data for ${esc(c.short)}. Use Tele-MANAS for urgent support; do not wait for a campus appointment if you are in danger.</p>`;
    $("#supportCampus").textContent = `Campus support for ${c.name}`;
    $("#supportPaths").innerHTML = `
      <article class="support__path support__path--immediate" aria-labelledby="supportImmediate">
        <h3 id="supportImmediate">1. Immediate risk or life-threatening crisis</h3>
        <p>If you or someone else is in immediate danger, call now. Move to a safer place if possible. Ask someone you trust to stay with you if you can.</p>
        <a class="support__call" href="tel:112">Call 112</a>
        <p>No form or sign-in is needed.</p>${supportSource(SUPPORT_SOURCES.emergency)}
      </article>
      <article class="support__path" aria-labelledby="supportUrgent">
        <h3 id="supportUrgent">2. Need to speak to someone urgently</h3>
        <p>Tele-MANAS offers free mental-health support, 24 hours a day, seven days a week. Multilingual support is published by the provider; ask about your preferred language when connected.</p>
        <a class="support__call" href="tel:14416">Call Tele-MANAS · 14416</a>
        ${supportSource(SUPPORT_SOURCES.telemanas)}${campusHelp}
      </article>
      <article class="support__path" aria-labelledby="supportOngoing">
        <h3 id="supportOngoing">3. Ongoing emotional distress</h3>
        <p>You can seek support before things become a crisis. Ask a counsellor or health professional for an appointment and a follow-up plan. Tele-MANAS, listed above, can help you find further support.</p>
        <p>For a campus appointment, use the verified counsellor details above when available, or ask your campus health centre how to access counselling.</p>
      </article>
      <article class="support__path" aria-labelledby="supportPractical">
        <h3 id="supportPractical">4. Academic, housing, financial, or student-support difficulty</h3>
        <ul><li>Academic: ask your academic adviser or department about workload and deadlines.</li>
        <li>Housing: ask the hostel or accommodation office about a safe place to stay.</li>
        <li>Financial: ask the financial-aid or scholarship office about available help.</li>
        <li>Other concerns: ask student welfare which office can help.</li></ul>
        <p>These are general routes, not confirmed services at ${esc(c.short)}. Dedicated student-support contacts and their verification dates are not available in the saved campus data. Find the relevant office through the <a href="index.html#dashboard">official site on your campus card</a>.</p>
      </article>`;
  }


  const select = $("#supportSelect");
  select.innerHTML = COLLEGES.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join("");
  if (current()) select.value = current().id;
  select.addEventListener("change", () => {
    campusId = select.value;
    try { localStorage.setItem("campussos.campus", campusId); } catch (_) {}
    renderSupport();
  });
  renderSupport();
  if ("serviceWorker" in navigator && window.isSecureContext && !new URLSearchParams(location.search).has("no-sw")) {
    navigator.serviceWorker.register("./sw.js", { updateViaCache: "none" }).catch(() => {});
  }
})();
