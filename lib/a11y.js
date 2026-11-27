/* Campus SOS — display preferences shared by every page.
 *
 * Calm, large text and high contrast are stored in this browser only. The
 * module never fetches, never measures and never hides an emergency call
 * action; it only sets classes on <html> so CSS can respond.
 */
(() => {
  "use strict";

  const KEY = "campussos.display";
  const DEFAULTS = { calm: false, large: false, contrast: false };
  const prefs = { ...DEFAULTS };

  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || "null");
    if (saved && typeof saved === "object") {
      Object.keys(DEFAULTS).forEach((key) => {
        if (saved[key] === true) prefs[key] = true;
      });
    }
  } catch (_) {
    /* Storage blocked (private mode, quota): run with the defaults. */
  }

  const root = document.documentElement;

  function apply() {
    root.classList.toggle("a11y-calm", prefs.calm);
    root.classList.toggle("a11y-large", prefs.large);
    root.classList.toggle("a11y-contrast", prefs.contrast);
  }

  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(prefs));
    } catch (_) {
      /* The setting still applies for this page view. */
    }
  }

  function announce(text) {
    const live = document.getElementById("a11yStatus");
    if (!live) return;
    live.textContent = "";
    window.setTimeout(() => {
      live.textContent = text;
    }, 40);
  }

  apply();

  const OPTIONS = [
    { key: "calm", label: "Calm mode", desc: "Stops the ticker and decorative motion. Call buttons stay visible." },
    { key: "large", label: "Large text", desc: "Bigger body text, labels and controls." },
    { key: "contrast", label: "High contrast", desc: "Black and white surfaces with one yellow accent; links underlined." },
  ];

  function build() {
    const slot = document.getElementById("a11ySlot");
    if (!slot) return;
    slot.classList.add("a11y");
    slot.innerHTML = `
      <button class="a11y__toggle" type="button" id="a11yToggle" aria-expanded="false" aria-controls="a11yPanel">
        <span class="a11y__icon" aria-hidden="true">◐</span><span>Display</span>
      </button>
      <div class="a11y__panel" id="a11yPanel" role="group" aria-label="Display settings" hidden>
        <p class="a11y__title" id="a11yTitle">Display settings</p>
        ${OPTIONS.map(
          (option) => `
          <button class="a11y__opt" type="button" data-pref="${option.key}" aria-pressed="${prefs[option.key]}" aria-describedby="a11yDesc-${option.key}">
            <span class="a11y__optLabel">${option.label}</span>
            <span class="a11y__optState" data-state>${prefs[option.key] ? "On" : "Off"}</span>
            <span class="a11y__optDesc" id="a11yDesc-${option.key}">${option.desc}</span>
          </button>`
        ).join("")}
        <p class="a11y__note">Saved in this browser only. These settings never hide the 112 call buttons.</p>
      </div>`;

    const toggle = document.getElementById("a11yToggle");
    const panel = document.getElementById("a11yPanel");
    if (!toggle || !panel) return;

    const setOpen = (open) => {
      panel.hidden = !open;
      toggle.setAttribute("aria-expanded", open ? "true" : "false");
    };

    toggle.addEventListener("click", () => setOpen(panel.hidden));

    slot.addEventListener("click", (event) => {
      const option = event.target.closest("[data-pref]");
      if (!option) return;
      const key = option.dataset.pref;
      const meta = OPTIONS.find((item) => item.key === key);
      if (!meta || !(key in DEFAULTS)) return;
      prefs[key] = !prefs[key];
      apply();
      save();
      option.setAttribute("aria-pressed", String(prefs[key]));
      const state = option.querySelector("[data-state]");
      if (state) state.textContent = prefs[key] ? "On" : "Off";
      announce(`${meta.label} ${prefs[key] ? "on" : "off"}.`);
    });

    document.addEventListener("keydown", (event) => {
      if (event.key !== "Escape" || panel.hidden) return;
      event.preventDefault();
      setOpen(false);
      toggle.focus({ preventScroll: true });
    });

    document.addEventListener("click", (event) => {
      if (panel.hidden || slot.contains(event.target)) return;
      setOpen(false);
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", build, { once: true });
  } else {
    build();
  }
})();
