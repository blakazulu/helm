/* The website's demo (site/demo): the opening scene. Runs after Helm's own script; tools/build-site.mjs adds it and
   checks that the names it uses are still in the page, page/ (NEEDS there: keep both in step).
   Claude's question comes first: Claude has the full height on the right, with two terminals on the left, or one
   terminal and a folded sidebar when the page is narrower than 1100 px. Ready means the windows are still and Claude's
   answers are on screen. Anything that goes wrong, or takes 10 s, ends in Helm's normal demo instead ('fallback').
   Terminals keep Tab for themselves, so F8 goes to Claude's question, and Shift+F8 leaves an embedded demo. */
(() => {
  const site = window.__helmSite;
  site.taken = true;
  const { embedded } = site;
  const GAP = 12, LIMIT = 10000;
  let finished = false, timer = 0;

  if (embedded) {
    const style = document.createElement('style');
    style.textContent = '.banner{display:none!important}';
    document.head.append(style);
  }

  function finish(scene) {
    if (finished) return;
    finished = true;
    clearTimeout(timer);
    if (scene === 'fallback' && !site.windows()) {
      try { createTerm({ cwd: dfull('nebula-app'), x: GAP, y: 58, type: 'git status' }); } catch (e) { console.error(e); }
    }
    site.finish(scene);
  }

  /* a timer, not animation frames: a wait must also end when those stop */
  const until = (test) => new Promise((resolve, reject) => {
    const look = () => {
      if (finished) return;
      try {
        if (test()) resolve(); else setTimeout(look, 50);
      } catch (e) { reject(e); }
    };
    look();
  });
  /* true once the same value has come back for 300 ms */
  function steady(read) {
    let last = null, since = 0;
    return () => {
      const now = performance.now(), value = read();
      if (value === null || value !== last) { last = value; since = now; return false; }
      return now - since >= 300;
    };
  }

  async function play() {
    /* startDemo opens its windows two frames after it runs */
    await until(steady(() => (tiles.length ? String(tiles.length) : null)));
    /* on a phone-sized page the scene has no room: Helm's own layout stays */
    if (innerWidth < 720) { finish('fallback'); return; }

    /* the bar's height depends on how many windows are open, and it hides when there are none: so measure it with
       as many windows as the scene will have */
    const full = innerWidth >= 1100, count = full ? 3 : 2;
    setCollapsed(!full);
    tiles.slice(count).forEach((t) => closeTile(t));
    await until(() => tiles.length <= count);
    const bar = document.querySelector('#strip');
    await until(steady(() => JSON.stringify([board.clientWidth, board.clientHeight, bar?.getBoundingClientRect()])));
    const barTop = bar && !bar.hidden ? bar.getBoundingClientRect().top : Infinity;
    tiles.slice().forEach((t) => closeTile(t));
    await until(() => tiles.length === 0);

    const box = board.getBoundingClientRect();
    const banner = embedded ? null : document.querySelector('.banner');
    const top = banner ? Math.max(GAP, Math.round(banner.getBoundingClientRect().bottom - box.top) + GAP) : GAP;
    const bottom = Math.min(board.clientHeight, Math.floor(barTop - box.top)) - GAP;
    const height = bottom - top;
    const left = Math.round((board.clientWidth - 3 * GAP) * (full ? 0.48 : 0.42));
    const right = board.clientWidth - 3 * GAP - left;
    const termHeight = full ? Math.floor((height - GAP) / 2) : height;

    createTerm({ cwd: dfull('nebula-app'), x: GAP, y: top, w: left, h: termHeight, type: 'git status' });
    if (full) createTerm({ cwd: dfull('orbit-api'), x: GAP, y: top + termHeight + GAP, w: left, h: termHeight, type: 'git status' });
    openAgent(DEMO_ROOT + '/src', { x: 2 * GAP + left, y: top, w: right, h: height });

    await until(steady(() => {
      const tray = document.querySelector('.ck-tray.on');
      if (!tray || !tray.querySelector('button')) return null;
      const r = tray.getBoundingClientRect();
      return JSON.stringify([r.x, r.y, r.width, r.height, tiles.map((t) => [t.x, t.y, t.w, t.h])]);
    }));
    finish(full ? 'full' : 'narrow');
  }

  /* before the terminals see the key */
  addEventListener('keydown', (e) => {
    if (e.key !== 'F8' || e.ctrlKey || e.altKey || e.metaKey || (e.shiftKey && !embedded)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.shiftKey) window.parent.postMessage({ type: 'helm-demo-leave' }, location.origin);
    else ckCycle(true);
  }, true);
  if (!embedded) {
    const hint = document.createElement('span');
    hint.textContent = " F8 goes to Claude's question.";
    document.querySelector('.banner')?.append(hint);
  }

  function begin() {
    timer = setTimeout(() => finish('fallback'), LIMIT);
    play().catch((e) => { console.error(e); finish('fallback'); });
  }
  /* in a background tab Helm's windows wait for the first frame, so the scene and its limit wait too */
  if (document.hidden) {
    document.addEventListener('visibilitychange', function shown() {
      if (document.hidden) return;
      document.removeEventListener('visibilitychange', shown);
      begin();
    });
  } else begin();
})();
