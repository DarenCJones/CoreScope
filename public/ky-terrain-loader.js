(function () {
  if (window.__kyTerrainLoaderStarted) return;

  window.__kyTerrainLoaderStarted = true;
  window.__kyTerrainMaps = new Set();

  if (window.L) {
    L.Map.addInitHook(function () {
      if (this.getContainer().id === 'liveMap') {
        const m = this;
        window.__kyTerrainMaps.add(m);
        m.on('unload',() => window.__kyTerrainMaps.delete(m));
      }
    });
  }

  const loaderScript = document.currentScript;
  const version = new URL(loaderScript.src).searchParams.get('v') || '';
  const script = document.createElement('script');

  script.src = new URL('ky-terrain-profile.js?v=' + encodeURIComponent(version), loaderScript.src).href;

  document.head.appendChild(script);
})();
