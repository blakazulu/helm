/* The website's demo (site/demo): runs before Helm's own script. tools/build-site.mjs adds it; the app never gets it.
   - Helm's settings stay in memory, so every visit starts clean. A browser that refuses the stand-in keeps its own
     storage, and only gets the flag that says the welcome tour was seen.
   - A cover hides the page until site-scene.js has the opening scene in place. The cover and the ready message belong
     to this script, so they work even when Helm or site-scene.js does not run. */
(() => {
  const TOUR = 'canvas-terminal-onboarded';
  const kept = new Map([[TOUR, '1']]);
  const memory = {
    getItem: (k) => kept.get(String(k)) ?? null,
    setItem: (k, v) => { kept.set(String(k), String(v)); },
    removeItem: (k) => { kept.delete(String(k)); },
    clear: () => { kept.clear(); },
    key: (i) => [...kept.keys()][i] ?? null,
    get length() { return kept.size; },
  };
  let storage = 'real';
  try {
    Object.defineProperty(window, 'localStorage', { configurable: true, value: memory });
    if (window.localStorage === memory) storage = 'memory';
  } catch { /* this browser keeps its own storage */ }
  if (storage === 'real') {
    try { window.localStorage.setItem(TOUR, '1'); } catch { /* storage is blocked; Helm copes with that too */ }
  }

  const cover = document.createElement('div');
  cover.id = 'helm-site-cover';
  cover.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:#0b0b14';
  document.body.append(cover);

  const embedded = window.parent !== window;
  let finished = false;
  const site = window.__helmSite = {
    embedded,
    storage,
    /* site-scene.js sets this when it runs: from then on it decides when the page is ready */
    taken: false,
    /* how many windows are open; 0 also when Helm's script stopped before it made its list of them */
    windows() {
      try { return tiles.filter((t) => !t.el.classList.contains('closing')).length; } catch { return 0; }
    },
    /* the one end of the start, whatever happened: the cover goes, and a parent page hears about it */
    finish(scene) {
      if (finished) return;
      finished = true;
      const result = site.windows() ? scene : 'failed';
      if (result === 'failed') {
        const box = document.createElement('div');
        box.id = 'helm-site-failed';
        box.style.cssText = 'position:fixed;inset:0;z-index:2147483646;display:grid;place-content:center;gap:12px;padding:24px;text-align:center;background:#0b0b14;color:#fff;font:400 18px/1.5 system-ui,sans-serif';
        box.innerHTML = '<p style="margin:0">The demo could not start in this browser.</p><a style="color:#64D2FF" href="https://github.com/blakazulu/helm" target="_blank" rel="noopener">See Helm on GitHub</a>';
        document.body.append(box);
      }
      cover.remove();
      document.documentElement.dataset.helmScene = result;
      if (embedded) window.parent.postMessage({ type: 'helm-demo-ready', scene: result }, location.origin);
    },
  };

  /* site-scene.js did not run: give Helm 2 s to open its own windows, then show what there is */
  document.addEventListener('DOMContentLoaded', () => {
    if (!site.taken) setTimeout(() => site.finish('fallback'), 2000);
  });
})();
