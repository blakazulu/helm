// A small stand-in for the page's DOM, for the Node tests that draw the map of a team (page/script/3244) without a browser:
// the elements, the markup and the selectors that part uses, and nothing else. It lays nothing out: every size is a fixed number.
// What it does not know throws, so a test never passes because something was quietly left out.
const VOID = new Set(['input', 'br', 'img']);
const camel = (s) => s.replace(/-(\w)/g, (_, c) => c.toUpperCase());

/* the selectors: a list, " " and ">" between parts, and in a part a tag, .class, #id, [attr] or [attr=value], :disabled, :last-child, :not() */
const parts = (sel) => {
  const out = [];
  for (const [, s] of sel.trim().matchAll(/\s*(>|(?:[^\s>[(]|\[[^\]]*\]|\([^)]*\))+)/g)) out.push(s);
  return out;
};
function fits(e, s) {
  for (let rest = s; rest; ) {
    const m = /^(?:(\*|\w+)|\.([\w-]+)|\[([\w-]+)(?:=["']?([^\]"']*)["']?)?\]|:not\(([^)]*)\)|:(disabled|last-child)|#([\w-]+))/.exec(rest);
    if (!m) throw new Error('team-dom does not know the selector ' + s);
    const [all, tag, cls, attr, val, not, state, id] = m;
    if (tag && tag !== '*' && e.tag !== tag || cls && !e.classList.contains(cls) || not && fits(e, not) || id && e.getAttribute('id') !== id) return false;
    if (attr) { const v = e.getAttribute(attr); if (v == null || val !== undefined && v !== val) return false; }
    if (state === 'disabled' && !e.disabled || state === 'last-child' && e.parentElement?.children.at(-1) !== e) return false;
    rest = rest.slice(all.length);
  }
  return true;
}
function matches(e, sel) {
  const at = (e, l) => {
    if (!fits(e, l.at(-1))) return false;
    const up = l.slice(0, -1);
    if (!up.length) return true;
    if (up.at(-1) === '>') return !!e.parentElement && at(e.parentElement, up.slice(0, -1));
    for (let p = e.parentElement; p; p = p.parentElement) if (at(p, up)) return true;
    return false;
  };
  return sel.split(',').some((s) => at(e, parts(s)));
}

export function makeDom() {
  const doc = { activeElement: null, hidden: false, listeners: {}, addEventListener(n, f) { (this.listeners[n] ??= []).push(f); }, hasFocus: () => true, createElement: (tag) => new El(tag), createElementNS: (ns, tag) => new El(tag) };
  class Txt { constructor(s) { this.text = s; this.parentElement = null; } get textContent() { return this.text; } }
  class El {
    constructor(tag) {
      Object.assign(this, { tag, childNodes: [], parentElement: null, attrs: {}, dataset: {}, listeners: {}, className: '', hidden: false, disabled: false, inert: false, value: '', scrollTop: 0, offsetLeft: 0, offsetTop: 0, offsetHeight: 40, offsetWidth: 200, clientHeight: 600, clientWidth: 1400 });
      this.style = { setProperty(k, v) { this[k] = v; } };
      const el = this, list = () => el.className.split(/\s+/).filter(Boolean), set = (l) => { el.className = [...new Set(l)].join(' '); };
      this.classList = { contains: (c) => list().includes(c), add: (...c) => set([...list(), ...c]), remove: (...c) => set(list().filter((x) => !c.includes(x))),
        toggle(c, on = !this.contains(c)) { if (on) this.add(c); else this.remove(c); return on; } };
    }
    setAttribute(k, v) { v = String(v); if (k === 'class') this.className = v; else if (k.startsWith('data-')) this.dataset[camel(k.slice(5))] = v; else if (k === 'hidden' || k === 'disabled') this[k] = true; else this.attrs[k] = v; }
    getAttribute(k) { return k === 'class' ? this.className : k.startsWith('data-') ? this.dataset[camel(k.slice(5))] ?? null : this.attrs[k] ?? null; }
    get children() { return this.childNodes.filter((n) => n instanceof El); }
    get firstChild() { return this.childNodes[0] ?? null; }
    get lastChild() { return this.childNodes.at(-1) ?? null; }
    get firstElementChild() { return this.children[0] ?? null; }
    get lastElementChild() { return this.children.at(-1) ?? null; }
    get nextElementSibling() { const l = this.parentElement?.children ?? []; return l[l.indexOf(this) + 1] ?? null; }
    get textContent() { return this.childNodes.map((n) => n.textContent).join(''); }
    set textContent(s) { this.replaceChildren(...(String(s) ? [new Txt(String(s))] : [])); }
    set innerHTML(s) { this.replaceChildren(...parse(s)); }
    put(l, i) { for (const n of l) { n.remove?.(); n.parentElement = this; } this.childNodes.splice(i, 0, ...l); }
    append(...l) { this.put(l.map((n) => (typeof n === 'string' ? new Txt(n) : n)), this.childNodes.length); }
    appendChild(n) { this.append(n); return n; }
    insertBefore(n, ref) { n.remove(); const i = ref ? this.childNodes.indexOf(ref) : this.childNodes.length; if (i < 0) throw new Error('not a child of this element'); this.put([n], i); return n; }
    replaceChildren(...l) { for (const n of this.childNodes) n.parentElement = null; this.childNodes = []; this.append(...l); }
    replaceWith(n) { const p = this.parentElement; p.insertBefore(n, this); this.remove(); }
    remove() { const p = this.parentElement; if (p && this.contains(doc.activeElement)) doc.activeElement = null; if (p) p.childNodes.splice(p.childNodes.indexOf(this), 1); this.parentElement = null; }
    insertAdjacentHTML(where, s) { const p = this.parentElement, i = p.childNodes.indexOf(this); if (!['beforebegin', 'afterend'].includes(where)) throw new Error('team-dom does not know ' + where); p.put(parse(s), where === 'afterend' ? i + 1 : i); }
    contains(n) { for (; n; n = n.parentElement) if (n === this) return true; return false; }
    matches(sel) { return matches(this, sel); }
    closest(sel) { for (let e = this; e; e = e.parentElement) if (matches(e, sel)) return e; return null; }
    querySelectorAll(sel) { const out = []; for (const c of this.children) { if (matches(c, sel)) out.push(c); out.push(...c.querySelectorAll(sel)); } return out; }
    querySelector(sel) { return this.querySelectorAll(sel)[0] ?? null; }
    addEventListener(n, f) { (this.listeners[n] ??= []).push(f); }
    /* what is hidden, or in something hidden, takes no keys, as in a browser */
    focus() { for (let e = this; e; e = e.parentElement) if (e.hidden || e.inert || e.classList.contains('mz')) return; doc.activeElement = this; }
    blur() { if (doc.activeElement === this) doc.activeElement = null; }
    scrollIntoView() {}
    removeAttribute(k) { delete this.attrs[k]; }
    getBoundingClientRect() { return { top: this.offsetTop, bottom: this.offsetTop + this.offsetHeight }; }
    /* an event of the user's on this element, or one that a script made (trusted false) */
    fire(type, trusted = true, more = {}) {
      let on = true, now = true; const e = { type, target: this, isTrusted: trusted, detail: 1, stopPropagation() { on = false; }, stopImmediatePropagation() { on = now = false; }, preventDefault() {}, ...more };
      for (let n = this; n && on; n = n.parentElement) for (const f of n.listeners[type] ?? []) if (now) f(e);
    }
  }
  function parse(s) {
    const top = [], open = [], add = (n) => { const p = open.at(-1); if (p) p.append(n); else top.push(n); };
    for (const [all, close, tag, attrs, text] of String(s).matchAll(/<(\/?)([a-z][\w-]*)((?:\s+[\w-]+(?:="[^"]*")?)*)\s*>|([^<]+)/g)) {
      if (text !== undefined) { add(new Txt(text.replace(/&(amp|lt|gt|quot|#39);/g, (_, c) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" })[c]))); continue; }
      if (close) { const e = open.pop(); if (e?.tag !== tag) throw new Error('markup that does not close: ' + all); continue; }
      const e = new El(tag);
      for (const [, k, v = ''] of attrs.matchAll(/([\w-]+)(?:="([^"]*)")?/g)) e.setAttribute(k, v);
      add(e);
      if (!VOID.has(tag)) open.push(e);
    }
    if (open.length) throw new Error('markup that does not close: ' + open.at(-1).tag);
    return top;
  }
  return doc;
}
