(function (global) {
  const CHECK_MS = 30000;
  const banner = document.getElementById("update-banner");
  const bootScreen = document.getElementById("boot-screen");
  let checking = false;
  let applying = false;
  let updateReady = false;

  function runningVersion() {
    return typeof global.DT_VERSION === "string" ? global.DT_VERSION.trim() : "";
  }

  function bootDone() {
    return !bootScreen || bootScreen.hidden;
  }

  function versionUrl() {
    const url = new URL("version.json", global.location.href);
    url.searchParams.set("_", String(Date.now()));
    return url.toString();
  }

  function setBannerVisible(visible) {
    if (!banner) return;
    banner.hidden = !visible;
    document.body.classList.toggle("has-update-banner", visible);
  }

  function syncBanner() {
    setBannerVisible(Boolean(updateReady && bootDone() && !applying));
  }

  async function fetchDeployedVersion() {
    const response = await fetch(versionUrl(), {
      cache: "no-store",
      headers: { Accept: "application/json" },
    });
    if (!response.ok) return "";
    const data = await response.json();
    return data && typeof data.version === "string" ? data.version.trim() : "";
  }

  async function checkForUpdate() {
    if (checking || applying) return;
    const current = runningVersion();
    if (!current) return;
    checking = true;
    try {
      const deployed = await fetchDeployedVersion();
      if (!deployed) return;
      updateReady = deployed !== current;
      syncBanner();
    } catch (err) {
      /* Keep the current screen if the version check cannot run. */
    } finally {
      checking = false;
    }
  }

  function stripUpdateParam() {
    try {
      const url = new URL(global.location.href);
      if (!url.searchParams.has("_dt")) return;
      url.searchParams.delete("_dt");
      const next = url.pathname + url.search + url.hash;
      global.history.replaceState(null, "", next);
    } catch (err) {
      /* Leave the address as-is if it cannot be cleaned. */
    }
  }

  async function clearRuntimeCaches() {
    if (global.caches && caches.keys) {
      try {
        const keys = await caches.keys();
        await Promise.all(
          keys.map(function (key) {
            return caches.delete(key);
          })
        );
      } catch (err) {
        /* Cache Storage may be unavailable. */
      }
    }
    if (navigator.serviceWorker && navigator.serviceWorker.getRegistrations) {
      try {
        const registrations = await navigator.serviceWorker.getRegistrations();
        await Promise.all(
          registrations.map(function (registration) {
            return registration.unregister();
          })
        );
      } catch (err) {
        /* No service worker is required for this app. */
      }
    }
  }

  async function reloadFresh() {
    const paths = [
      "./",
      "./index.html",
      "./version.json",
      "./manifest.webmanifest",
      "./css/styles.css",
      "./js/version.js",
      "./js/update.js",
      "./js/config.js",
      "./js/auth.js",
      "./js/store.js",
      "./js/tree.js",
      "./js/app.js",
    ];
    await Promise.all(
      paths.map(function (path) {
        return fetch(new URL(path, global.location.href).toString(), { cache: "reload" }).catch(
          function () {
            return null;
          }
        );
      })
    );
    const url = new URL(global.location.href);
    url.searchParams.set("_dt", String(Date.now()));
    global.location.replace(url.pathname + url.search + url.hash);
  }

  async function applyUpdate() {
    if (applying) return;
    applying = true;
    if (banner) banner.disabled = true;
    try {
      if (typeof global.DTFlushSave === "function") {
        await global.DTFlushSave();
      }
    } catch (err) {
      /* Reload anyway so the person is not stuck on the old version. */
    }
    await clearRuntimeCaches();
    await reloadFresh();
  }

  if (banner) {
    banner.addEventListener("click", function () {
      applyUpdate();
    });
  }

  if (bootScreen && global.MutationObserver) {
    const observer = new MutationObserver(function () {
      syncBanner();
      if (bootDone()) checkForUpdate();
    });
    observer.observe(bootScreen, { attributes: true, attributeFilter: ["hidden"] });
  }

  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "visible") checkForUpdate();
  });
  global.addEventListener("pageshow", function () {
    checkForUpdate();
  });
  global.addEventListener("focus", function () {
    checkForUpdate();
  });
  global.setInterval(checkForUpdate, CHECK_MS);

  stripUpdateParam();
  checkForUpdate();
})(window);
