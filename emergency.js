"use strict";

const message = document.getElementById("emergencyMessage");
const copyStatus = document.getElementById("copyEmergencyStatus");

document.getElementById("copyEmergency").addEventListener("click", async () => {
  const text = message.value.trim();
  if (!text) {
    copyStatus.textContent = "Type a message to copy.";
    message.focus();
    return;
  }
  if (await window.CampusLocationCore.copyText(text)) {
    copyStatus.textContent = "Emergency message copied.";
    return;
  }
  message.focus();
  message.select();
  copyStatus.textContent = "Message selected. Use your device’s Copy command.";
});

async function prepareOffline() {
  const status = document.getElementById("emergencyOfflineStatus");
  const activate = document.getElementById("activateEmergencyOffline");
  try {
    const registration = await navigator.serviceWorker.register("sw.js", { scope: "./", updateViaCache: "none" });
    const refreshStatus = async () => {
      activate.hidden = !registration.waiting;
      const saved = navigator.serviceWorker.controller && !registration.waiting && !registration.installing &&
        await caches.match(new URL("emergency.html", location.href));
      status.textContent = saved ? "Saved for offline use on this device." : "Preparing this page for offline use…";
    };
    const watchInstall = () => {
      registration.installing?.addEventListener("statechange", refreshStatus);
    };
    activate.addEventListener("click", () => {
      registration.waiting?.postMessage({ type: "SKIP_WAITING" });
      activate.hidden = true;
    });
    navigator.serviceWorker.addEventListener("controllerchange", refreshStatus);
    registration.addEventListener("updatefound", watchInstall);
    watchInstall();
    await refreshStatus();
  } catch {
    status.textContent = "Offline setup is unavailable in this browser. Keep this page open if you need it.";
  }
}

prepareOffline();
