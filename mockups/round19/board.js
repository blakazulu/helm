/* Round 19 shared board: Helm with the sidebar folded to the rail, two Claude windows that work, finish and ask,
   and a canvas behind the windows for the game. Each mockup calls HELM.start({...}). */
(() => {
const $ = (s, r = document) => r.querySelector(s);
const WINS = [
  { id: 'a', name: 'helm', pc: '#D97757', x: .04, y: .1, w: .42, h: .5 },
  { id: 'b', name: 'prism', pc: '#64D2FF', x: .56, y: .3, w: .38, h: .46 },
];
const TASKS = ['Refactor the search index', 'Fix the flaky clipboard test', 'Add the CSV inspector', 'Write the changelog entry',
  'Tidy the rail chips', 'Speed up git status', 'Split the settings sheet', 'Cache the last commit'];
const STEPS = ['Reading helm.html', 'Searching for "refreshRepo"', 'Editing src-tauri/src/git.rs', 'Running cargo test', 'Reading e2e/areas.json', 'Editing helm.html'];
const SC = { working: 'var(--blue)', waiting: 'var(--amber)', done: 'var(--green)' };
const SL = { working: 'Working', waiting: 'Needs you', done: 'Done' };
const ln = [];
const H = { wins: WINS, game: null, paused: false, on: false, w: 0, h: 0 };
window.HELM = H;

function build(game) {
  document.body.insertAdjacentHTML('beforeend', `<div class="app">
  <div class="topbar"><span class="logo">Helm</span><span class="sp"></span>
    <span class="ms"><span>CPU <b>14%</b></span><span>RAM <b>41%</b></span><span>GPU <b>6%</b></span><span>NET <b>0.2</b></span></span>
    <span class="tbw"><i>&#8212;</i><i>&#9633;</i><i>&#10005;</i></span></div>
  <div class="main">
    <nav class="rail">${WINS.map(w => `<span class="chip" data-chip="${w.id}" style="--c:${w.pc}">${w.name.slice(0, 2).toUpperCase()}</span>`).join('')}
      <span class="chip" style="--c:#8E8E93">NO</span><span class="sp"></span><span class="gear">&#9881;</span></nav>
    <div class="board" id="board"><canvas id="game"></canvas><div class="hud" id="hud"></div>
      <div class="pause" id="pause"><div class="card"></div></div>
      <div class="strip" id="strip"></div></div>
  </div></div>`);
  H.board = $('#board'); H.canvas = $('#game'); H.ctx = H.canvas.getContext('2d');
  for (const w of WINS) {
    w.state = 'working'; w.task = TASKS[Math.floor(Math.random() * TASKS.length)]; w.since = Date.now(); w.step = 0;
    w.el = document.createElement('section'); w.el.className = 'win'; w.el.style.setProperty('--pc', w.pc);
    w.el.innerHTML = `<div class="wbar"><i></i><i></i><i></i><b>&#10043; Claude &middot; ${w.name}</b><span class="st"></span></div><div class="term"></div>`;
    H.board.appendChild(w.el); drag(w); paintWin(w); later(w);
  }
  $('#strip').innerHTML = WINS.map(w => `<button data-win="${w.id}"><i></i>${w.name}</button>`).join('') +
    `<span class="sep"></span><button class="gm on" id="gm" title="Show or hide the game">${game.icon} ${game.name}</button>`;
  $('#strip').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.id === 'gm') setOn(!H.on); else H.flash(WINS.find(w => w.id === b.dataset.win));
  });
  document.querySelector('.cap').insertAdjacentHTML('beforeend', `<div class="sim">
    <button id="s-ask">Claude asks you</button><button id="s-done">Finish a task</button></div>`);
  $('#s-ask').onclick = () => { const w = WINS.find(w => w.state !== 'waiting'); if (w) setState(w, 'waiting'); };
  $('#s-done').onclick = () => { const w = WINS.find(w => w.state === 'working'); if (w) setState(w, 'done'); };
  H.board.addEventListener('click', e => {
    const a = e.target.closest('[data-ans]'); if (!a) return;
    const w = WINS.find(w => w.id === a.dataset.ans); setState(w, 'working');
  });
  $('#pause').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.classList.contains('go')) H.flash(WINS.find(w => w.state === 'waiting')); else resume();
  });
  new ResizeObserver(size).observe(H.board); size();
  paintStrip();
}

function paintWin(w) {
  const st = w.el.querySelector('.st'); st.className = 'st ' + w.state; st.style.setProperty('--sc', SC[w.state]); st.textContent = SL[w.state];
  const t = w.el.querySelector('.term'), secs = Math.floor((Date.now() - w.since) / 1000);
  const head = `<div class="f">&#10095; ${w.task}</div>`;
  if (w.state === 'working') t.innerHTML = head + `<div><span class="c">&#9679;</span> ${STEPS[w.step % STEPS.length]}</div><div><span class="c">&#9679;</span> ${STEPS[(w.step + 1) % STEPS.length]}</div><div class="c">&#10043; Working&hellip; ${Math.floor(secs / 60)}m ${secs % 60}s</div>`;
  else if (w.state === 'done') t.innerHTML = head + `<div><span class="g">&#9679;</span> Done. All 20 tests pass.</div><div>&nbsp;</div><div>&#10095; <span style="display:inline-block;width:8px;height:15px;vertical-align:-3px;background:var(--text)"></span></div>`;
  else t.innerHTML = head + `<div class="ask"><p>Run the database migration now?</p><button data-ans="${w.id}">1 Yes</button><button data-ans="${w.id}">2 No</button></div>`;
}
function paintStrip() {
  for (const w of WINS) $(`[data-win="${w.id}"]`).style.setProperty('--sc', SC[w.state]);
  for (const w of WINS) { const c = $(`[data-chip="${w.id}"]`); c.querySelector('.dt')?.remove(); if (w.state === 'waiting') c.insertAdjacentHTML('beforeend', '<i class="dt"></i>'); }
}
function later(w) {
  clearTimeout(w.tm);
  if (w.state === 'working') w.tm = setTimeout(() => setState(w, 'done'), 14000 + Math.random() * 12000);
  else if (w.state === 'done') w.tm = setTimeout(() => setState(w, 'working'), 5000 + Math.random() * 4000);
}
function setState(w, s) {
  const was = w.state; w.state = s;
  if (s === 'working' && was === 'done') { w.task = TASKS[Math.floor(Math.random() * TASKS.length)]; w.since = Date.now(); }
  paintWin(w); paintStrip(); later(w);
  for (const f of ln) f(s, w, was);
  if (H.game?.handsOn) {
    if (s === 'waiting') pause('need');
    else if (was === 'waiting' && H.paused && !WINS.some(x => x.state === 'waiting')) pause('ready');
  }
}
setInterval(() => { for (const w of WINS) if (w.state === 'working') { if (Math.random() < .25) w.step++; paintWin(w); } }, 1000);

function pause(kind) {
  H.paused = true; const card = $('#pause .card'), w = WINS.find(w => w.state === 'waiting');
  card.innerHTML = kind === 'need'
    ? `<b>Paused</b><span>Claude in ${w.name} is asking you something.</span><button class="go">Go to it</button>`
    : kind === 'ready' ? `<b>Answered</b><span>The game waited for you.</span><button>Resume</button>`
    : `<b>Paused</b><button>Resume</button>`;
  $('#pause').classList.add('on'); H.game.onPause?.(true);
}
function resume() { H.paused = false; $('#pause').classList.remove('on'); H.game.onPause?.(false); }
H.pause = () => pause('user'); H.resume = resume;

function setOn(on) {
  H.on = on; H.board.classList.toggle('off', !on); $('#gm').classList.toggle('on', on);
  if (on) { last = 0; if (!raf && !document.hidden) raf = requestAnimationFrame(frame); } else { cancelAnimationFrame(raf); raf = 0; }
}
function size() {
  const r = H.board.getBoundingClientRect(), d = devicePixelRatio || 1;
  H.w = r.width; H.h = r.height; H.canvas.width = Math.round(r.width * d); H.canvas.height = Math.round(r.height * d);
  H.ctx.setTransform(d, 0, 0, d, 0, 0);
  for (const w of WINS) if (!w.moved) Object.assign(w.el.style, { left: w.x * r.width + 'px', top: w.y * r.height + 'px', width: w.w * r.width + 'px', height: w.h * r.height + 'px' });
  H.game?.resize?.();
}
/* windows are islands: their rects on the board */
H.rects = () => WINS.map(w => ({ x: w.el.offsetLeft, y: w.el.offsetTop, w: w.el.offsetWidth, h: w.el.offsetHeight, win: w }));
H.inWin = (x, y, m = 0) => H.rects().some(r => x > r.x - m && x < r.x + r.w + m && y > r.y - m && y < r.y + r.h + m);
H.flash = w => { if (!w) return; w.el.classList.add('flash'); setTimeout(() => w.el.classList.remove('flash'), 900); };
H.listen = f => ln.push(f);
H.hud = html => { $('#hud').innerHTML = html; };

function drag(w) {
  const bar = w.el.querySelector('.wbar');
  bar.addEventListener('pointerdown', e => {
    const sx = e.clientX - w.el.offsetLeft, sy = e.clientY - w.el.offsetTop; bar.setPointerCapture(e.pointerId); bar.style.cursor = 'grabbing';
    const mv = e => { w.moved = true; w.el.style.left = e.clientX - sx + 'px'; w.el.style.top = Math.max(0, e.clientY - sy) + 'px'; };
    const up = () => { bar.removeEventListener('pointermove', mv); bar.removeEventListener('pointerup', up); bar.style.cursor = ''; };
    bar.addEventListener('pointermove', mv); bar.addEventListener('pointerup', up);
  });
}

/* one frame loop; nothing runs while the game is hidden or Helm is not visible */
let raf = 0, last = 0;
function frame(t) {
  raf = requestAnimationFrame(frame);
  const dt = Math.min(.05, last ? (t - last) / 1000 : 0); last = t;
  H.game.frame(H.paused ? 0 : dt, t / 1000);
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { cancelAnimationFrame(raf); raf = 0; } else if (H.on && !raf) { last = 0; raf = requestAnimationFrame(frame); }
});

H.start = game => { H.game = game; build(game); game.init?.(); setOn(true); };
})();
