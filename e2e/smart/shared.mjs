/**
 * Shared files (page/order.txt, lib.rs, commands.rs, Cargo.toml, Cargo.lock, tauri.conf.json): what a change in one of them asks for.
 * A line that only adds or changes one part's or one module's entry asks for that part's tags; anything else is the full
 * suite, with the reason. Pure: text in, `{ tags, modules }` or `{ full }` out.
 */
export const SHARED = ['page/order.txt', 'src-tauri/src/lib.rs', 'src-tauri/src/commands.rs', 'src-tauri/Cargo.toml', 'src-tauri/Cargo.lock', 'src-tauri/tauri.conf.json'];
/** What shows or compares Nova's version. */
const VERSION = ['@boot', '@settings', '@update'];

const lines = (t) => t.replace(/\r\n/g, '\n').split('\n');

/** The hunks between two texts, by line: `[{ del, add }]`. */
export function hunks(a, b) {
  a = lines(a); b = lines(b);
  let s = 0, e = 0;
  while (s < a.length && s < b.length && a[s] === b[s]) s++;
  while (e < a.length - s && e < b.length - s && a[a.length - 1 - e] === b[b.length - 1 - e]) e++;
  a = a.slice(s, a.length - e); b = b.slice(s, b.length - e);
  const w = b.length + 1, L = new Uint32Array((a.length + 1) * w);
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--)
    L[i * w + j] = a[i] === b[j] ? L[(i + 1) * w + j + 1] + 1 : Math.max(L[(i + 1) * w + j], L[i * w + j + 1]);
  const out = [];
  let cur = null;
  for (let i = 0, j = 0; i < a.length || j < b.length;) {
    if (i < a.length && j < b.length && a[i] === b[j]) { cur = null; i++; j++; continue; }
    if (!cur) out.push(cur = { del: [], add: [] });
    if (j >= b.length || (i < a.length && L[(i + 1) * w + j] >= L[i * w + j + 1])) cur.del.push(a[i++]);
    else cur.add.push(b[j++]);
  }
  return out;
}

const code = (l) => l.trim() !== '' && !/^\s*(\/\/|#(?!\[))/.test(l);
const entry = (rust, m) => rust[m + '.rs'] ?? rust[m + '/'];
/** The Rust modules a piece of code names (`module::`), as the map knows them. */
const named = (text, rust) => [...new Set([...text.matchAll(/\b([a-z][a-z0-9_]*)::/g)].map((m) => m[1]))].filter((m) => entry(rust, m));
const own = (mods, rust) => mods.filter((m) => entry(rust, m) !== 'full');
const tagsOf = (mods, rust) => [...new Set(mods.flatMap((m) => entry(rust, m).tags))];

/** commands.rs as its functions (by name) and what is outside them, without comments. */
export function items(text) {
  const fns = new Map(), rest = [], uses = [];
  let cur = [];
  for (const l of lines(text).filter(code)) {
    if (/^use |^    .*,$|^\};$/.test(l) && (!cur.length || cur[0].startsWith('use '))) { cur.push(l); if (l.endsWith(';')) { uses.push(cur.join('\n')); cur = []; } continue; }
    cur.push(l);
    if (!/^(\}|.*;\s*$)/.test(l) || /^\s/.test(l)) continue;
    const t = cur.join('\n'), name = /^(?:pub(?:\([a-z]+\))? )?(?:async )?fn (\w+)/m.exec(t)?.[1];
    if (name) fns.set(name, t); else rest.push(t);
    cur = [];
  }
  if (cur.length) rest.push(cur.join('\n'));
  return { fns, uses, rest: rest.join('\n') };
}

function commandsChange(a, b, rust) {
  const x = items(a), y = items(b), mods = new Set();
  if (x.rest !== y.rest) return { full: 'code outside its commands changed' };
  for (const u of [...x.uses.filter((l) => !y.uses.includes(l)), ...y.uses.filter((l) => !x.uses.includes(l))]) {
    const m = /^use crate::(\w+)/.exec(u)?.[1];
    if (!m || !entry(rust, m) || entry(rust, m) === 'full') return { full: 'an import of shared code changed' };
    mods.add(m);
  }
  for (const n of new Set([...x.fns.keys(), ...y.fns.keys()])) {
    if (x.fns.get(n) === y.fns.get(n)) continue;
    const m = own(named(`${x.fns.get(n) ?? ''}\n${y.fns.get(n) ?? ''}`, rust), rust);
    if (!m.length) return { full: `${n} names no module of its own` };
    m.forEach((k) => mods.add(k));
  }
  return { tags: tagsOf([...mods], rust), modules: [...mods] };
}

function libChange(a, b, rust, commands) {
  const mods = new Set(), { fns } = items(commands);
  for (const h of hunks(a, b)) {
    const plain = [];
    for (const [l, gone] of [...h.del.map((l) => [l, true]), ...h.add.map((l) => [l, false])]) {
      if (!code(l)) continue;
      const mod = /^(?:pub )?mod (\w+);$/.exec(l.trim())?.[1], cmd = /^commands::(\w+),?$/.exec(l.trim())?.[1];
      if (mod) { if (!entry(rust, mod) || entry(rust, mod) === 'full') return { full: `module ${mod} has no tags of its own` }; mods.add(mod); continue; }
      if (cmd) {
        const m = own(named(fns.get(cmd) ?? '', rust), rust);
        if (!m.length) { if (gone) continue; return { full: `command ${cmd} names no module of its own` }; }
        m.forEach((k) => mods.add(k));
        continue;
      }
      if (gone) return { full: 'start-up code changed' };
      plain.push(l);
    }
    if (!plain.length) continue;
    const m = named(plain.join('\n'), rust);
    if (!m.length || own(m, rust).length !== m.length) return { full: 'start-up code changed' };
    m.forEach((k) => mods.add(k));
  }
  return { tags: mods.size ? [...tagsOf([...mods], rust), '@boot'] : [], modules: [...mods] };
}

function orderChange(a, b, parts) {
  const x = lines(a).filter(Boolean), y = lines(b).filter(Boolean), tags = new Set();
  if (x.some((l) => !y.includes(l))) return { full: 'a part was taken out' };
  if (y.filter((l) => x.includes(l)).join() !== x.join()) return { full: 'the order of the parts changed' };
  for (const l of y.filter((l) => !x.includes(l))) {
    const p = parts.find((p) => p.file === l);
    if (!p) return { full: `${l} is not in areas.json html.parts` };
    p.tags.forEach((t) => tags.add(t));
  }
  return { tags: tags.size ? [...tags, '@boot'] : [], modules: [] };
}

/** Cargo.toml as `section > key` -> its whole value (a value can go over several lines). */
function toml(text) {
  const out = new Map();
  let sec = '', key = null;
  for (const l of lines(text).filter((l) => l.trim() && !/^\s*#/.test(l))) {
    if (/^\[/.test(l)) { sec = l.trim(); key = null; out.set(sec, ''); }
    else if (/^[\w.-]+\s*=/.test(l)) { key = `${sec} > ${/^[\w.-]+/.exec(l)[0]}`; out.set(key, l); }
    else if (key) out.set(key, out.get(key) + '\n' + l);
  }
  return out;
}

function cargoChange(a, b, rust, users) {
  const x = toml(a), y = toml(b), mods = new Set(), tags = new Set();
  for (const k of new Set([...x.keys(), ...y.keys()])) {
    if (x.get(k) === y.get(k)) continue;
    if (k === '[package] > version') { VERSION.forEach((t) => tags.add(t)); continue; }
    const crate = /dependencies\] > ([\w-]+)$/.exec(k)?.[1];
    if (!crate || /build-dependencies/.test(k)) return { full: `${k} changed` };
    const m = users(crate.replace(/-/g, '_'));
    if (!m.length || m.length > 4 || m.some((n) => !entry(rust, n) || entry(rust, n) === 'full')) return { full: `${crate} is used in many places, or in shared code` };
    m.forEach((n) => mods.add(n));
  }
  if (mods.size) tagsOf([...mods], rust).forEach((t) => tags.add(t));
  return { tags: [...tags], modules: [...mods] };
}

function lockChange(a, b) {
  const set = (t) => new Set([...t.replace(/\r\n/g, '\n').matchAll(/\[\[package\]\]\nname = "([^"]+)"\nversion = "([^"]+)"/g)].filter((m) => m[1] !== 'nova').map((m) => `${m[1]} ${m[2]}`));
  const x = set(a), y = set(b), gone = [...x].filter((p) => !y.has(p));
  return gone.length ? { full: `${gone[0]} was updated or removed` } : { tags: [], modules: [] };
}

/** tauri.conf.json: a new version number only, or everything. */
function confChange(a, b) {
  let x, y;
  try { x = JSON.parse(a); y = JSON.parse(b); } catch { return { full: 'it cannot be read' }; }
  const tags = x.version === y.version ? [] : VERSION;
  delete x.version; delete y.version;
  return JSON.stringify(x) === JSON.stringify(y) ? { tags, modules: [] } : { full: 'more than the version changed' };
}

/** `ctx`: `rust` (areas.json), `parts` (areas.json html.parts), `commands` (commands.rs now), `users(crate)` -> modules. */
export function sharedChange(file, was, now, ctx) {
  if (was == null || now == null) return { full: 'no earlier version to compare with' };
  if (file.endsWith('order.txt')) return orderChange(was, now, ctx.parts);
  if (file.endsWith('lib.rs')) return libChange(was, now, ctx.rust, ctx.commands);
  if (file.endsWith('commands.rs')) return commandsChange(was, now, ctx.rust);
  if (file.endsWith('Cargo.toml')) return cargoChange(was, now, ctx.rust, ctx.users);
  if (file.endsWith('tauri.conf.json')) return confChange(was, now);
  return lockChange(was, now);
}
