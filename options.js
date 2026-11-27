/* Local-only options. No analytics, fetch, storage, map requests or auto-location. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  let position = null;
  let generation = 0;
  let locationTimer;
  const status = text => { $('quietStatus').textContent = text; };
  const coords = () => `${position.lat.toFixed(6)}, ${position.lng.toFixed(6)}`;
  const locationText = () => position ? `Location: ${coords()}. Estimated accuracy: ${Math.round(position.accuracy)} metres. Captured ${new Date(position.time).toLocaleTimeString()}; not live tracking.` : 'Device location not available.';
  const message = () => `I need emergency assistance and cannot speak safely. Please use text if possible. ${locationText()}${$('quietLandmark').value.trim() ? ` Landmark/address: ${$('quietLandmark').value.trim()}.` : ' Landmark/address not provided.'}`;
  function reset() {
    generation++;
    clearTimeout(locationTimer);
    position = null;
    $('quietLandmark').value = '';
    $('quietCopyText').value = '';
    $('quietFallback').hidden = true;
    $('quietCopyCoords').disabled = $('quietShare').disabled = true;
    $('quietLocate').disabled = false;
    $('quietLocation').textContent = 'No device location added. You can use a landmark instead.';
    status('');
  }
  function leave(event) {
    event.preventDefault();
    reset();
    location.replace('index.html');
  }
  $('quickExit').addEventListener('click', leave);
  $('quietBrand').addEventListener('click', leave);
  window.addEventListener('pagehide', reset);
  window.addEventListener('pageshow', event => { if (event.persisted) reset(); });
  document.addEventListener('keydown', event => { if (event.key === 'Escape') leave(event); });
  $('quietLocate').addEventListener('click', () => {
    if (!navigator.geolocation) { status('Location is unavailable. Enter a landmark or address instead.'); return; }
    const request = ++generation;
    position = null;
    $('quietCopyCoords').disabled = $('quietShare').disabled = true;
    $('quietLocation').textContent = 'No device location added.';
    $('quietCopyText').value = '';
    $('quietFallback').hidden = true;
    $('quietLocate').disabled = true;
    // Browser timeouts may exclude time spent waiting for permission.
    locationTimer = setTimeout(() => {
      if (request !== generation) return;
      generation++;
      $('quietLocate').disabled = false;
      status('Location request timed out. You can retry or use a landmark. A browser permission prompt may still be open.');
    }, 15000);
    status('Waiting for device location. You can exit at any time.');
    navigator.geolocation.getCurrentPosition(result => {
      if (request !== generation) return;
      clearTimeout(locationTimer);
      const { latitude: lat, longitude: lng, accuracy } = result.coords;
      $('quietLocate').disabled = false;
      if (![lat, lng, accuracy].every(Number.isFinite) || Math.abs(lat) > 90 || Math.abs(lng) > 180 || accuracy < 0) { status('Location is unavailable. Use a landmark instead.'); return; }
      position = { lat, lng, accuracy, time: result.timestamp };
      $('quietLocation').textContent = locationText();
      $('quietCopyCoords').disabled = $('quietShare').disabled = false;
      status('Location added on this page only. Nothing has been sent.');
    }, () => {
      if (request !== generation) return;
      clearTimeout(locationTimer);
      $('quietLocate').disabled = false;
      status('Location was not obtained. Check permissions if safe, or use a landmark.');
    }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 });
  });
  async function copy(text) {
    const request = generation;
    $('quietCopyText').value = '';
    $('quietFallback').hidden = true;
    const ok = await window.CampusLocationCore.copyText(text);
    if (request !== generation) return;
    if (ok) { status('Copied to clipboard. Nothing sent; paste it in your chosen app.'); return; }
    $('quietFallback').hidden = false;
    $('quietCopyText').value = text;
    $('quietCopyText').focus();
    $('quietCopyText').select();
    status('Automatic copy is unavailable. Select and copy the text below.');
  }
  $('quietCopyMessage').addEventListener('click', () => copy(message()));
  $('quietCopyCoords').addEventListener('click', () => { if (position) copy(coords()); });
  $('quietHideCopy').addEventListener('click', () => { $('quietCopyText').value = ''; $('quietFallback').hidden = true; $('quietCopyMessage').focus(); });
  $('quietShare').addEventListener('click', async () => {
    if (!position) return;
    const text = message();
    const request = generation;
    if (!navigator.share) { status('Device sharing is unavailable. Use Copy emergency message instead.'); return; }
    try {
      await navigator.share({ text });
      if (request === generation) status('Share sheet closed. Campus SOS cannot confirm delivery or a response.');
    } catch (error) {
      if (request === generation) status(error && error.name === 'AbortError' ? 'Sharing cancelled.' : 'Sharing is unavailable. Use Copy emergency message instead.');
    }
  });
  // Direct visits also prepare an offline copy. Updates never interrupt this screen.
  const offlineStatus = $('quietOffline');
  let registration;
  function availability() {
    offlineStatus.textContent = navigator.onLine
      ? 'Online. Preparing the offline copy…'
      : 'Offline. Copy actions still work; calls and external channels need their own connection.';
  }
  availability();
  window.addEventListener('offline', availability);
  window.addEventListener('online', () => {
    availability();
    if (registration) registration.update().catch(() => {});
  });
  if ('serviceWorker' in navigator && window.isSecureContext && !new URLSearchParams(location.search).has('no-sw')) {
    navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then(reg => {
      registration = reg;
      const updateState = () => {
        $('quietUpdate').hidden = !reg.waiting;
        if (navigator.onLine) offlineStatus.textContent = reg.waiting
          ? 'An offline update is ready. Apply it when you no longer need the details on this page.'
          : reg.active ? 'Offline copy ready. External services still need a connection.' : 'Preparing the offline copy…';
      };
      updateState();
      reg.addEventListener('updatefound', () => {
        const worker = reg.installing;
        if (worker) worker.addEventListener('statechange', updateState);
      });
      navigator.serviceWorker.ready.then(updateState);
      window.addEventListener('online', updateState);
      $('quietUpdate').addEventListener('click', () => {
        if (!reg.waiting) return;
        reset();
        navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true });
        reg.waiting.postMessage({ type: 'SKIP_WAITING' });
      });
    }).catch(() => { offlineStatus.textContent = 'Offline setup could not complete. Try again online before relying on an offline copy.'; });
  } else {
    offlineStatus.textContent = 'Offline setup is unavailable or disabled in this browser.';
  }
})();
