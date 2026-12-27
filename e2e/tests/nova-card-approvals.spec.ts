import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/**
 * Approvals on Nova AI's cards (slice 5 of Nova AI's surface, plan docs/superpowers/plans/2026-12-11-nova-surface-slice-5.md,
 * Task 2; part 7697 and the card's keydown in 764). Only the user approves: a trusted Enter inside a card that waits
 * for approval (nova.approve), never a repeat, a synthetic or a modified one, never Enter in a field or on another
 * button; Esc cancels it (nova.cancel), after Nova AI's hush. A review card takes the focus when it opens only 2 s after
 * the last key typed into a terminal or a field and while no Settings, menu or question is up (ruling P18); otherwise
 * its chip lands with the gold dot. Nova AI's tools never approve: use_app refuses the card's buttons (NOVA_PRESS_NEVER),
 * nova_action refuses nova.approve and nova.cancel (NOVA_SKIP), novaToolCall never passes ctx.userOk, and novaApprove
 * takes the user's context once and registers nothing in a plan context (rulings P9, P10, P17).
 * The tests register their own kind (__review: review, approve, cancel and primary hooks counting their calls) and take
 * it out after. They run in the app and the demo; the hush test needs the app's voice (novaSpeaking).
 */
type World = 'app' | 'demo';
type Body = (page: Page, errors: string[], w: World) => Promise<void>;
const bodies: [string, Body][] = [];
const appBodies: [string, Body][] = [];
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
const CARD = '.ns-card[data-kind=__review]';
type Rv = { on: boolean; ap: string[]; cn: string[] };

/** the test kind: waits for approval while __rv.on; its body has a line, a field, a link, Approve (primary) and Cancel (in .ns-pl,
 *  which see_app names by fixed labels only: SEE_QUIET) */
const KIND =
  `{title:'Review',icon:'',color:'var(--gold)',w:300,label:()=>'R',tip:()=>'Test tip',meta:()=>'m',line:'a test kind',` +
  `params:{type:'object',properties:{}},act:()=>({ok:true}),nd:()=>'Test',` +
  `body:b=>{b.innerHTML='<div class="ns-pl"><p class="pp">A plan to review</p><input class="fld" aria-label="Field"><a class="lnk" href="https://example.invalid/docs" aria-label="Docs link">Docs</a><div class="ns-pl-ft">'+` +
  `'<button type="button" class="ok" aria-label="Approve">Approve</button><button type="button" class="no" aria-label="Cancel">Cancel</button>'+NV_ONLY+'</div></div>';` +
  `b.querySelector('.ok').onclick=()=>__rv.ap.push('click');b.querySelector('.no').onclick=()=>__rv.cn.push('click');},` +
  `review:()=>__rv.on,approve:(by,e)=>{__rv.ap.push(by);__rv.ev.push(e?{trusted:e.isTrusted,key:e.key,ctx:nvUserCtx(e)}:null);},` +
  `cancel:(by,e)=>{if(!__rv.on)return false;__rv.cn.push(by);__rv.cev.push(e?e.isTrusted:null);},` +
  `primary:()=>document.querySelector('${CARD} .ok')}`;

async function ready(page: Page) {
  await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI&&NOVA.ready&&typeof nvReviewOpen==="function"&&tiles.some(t=>t.term)'), { timeout: 30_000 }).toBe(true);
}
/** the kind registered fresh, no chip or card, the guard cleared */
async function setup(page: Page) {
  await clean(page);
  await js(page, `document.activeElement?.blur?.();globalThis.__rv={on:true,ap:[],cn:[],ev:[],cev:[]};nsReg('__review',${KIND});NV.typedAt=-1e9;true`);
}
async function clean(page: Page) {
  await js(page, `(()=>{const c=NS.chips?.get('__review');c?.card?.remove();c?.btn.remove();NS.chips?.delete('__review');delete NS_KINDS.__review;
    document.querySelectorAll('${CARD}').forEach(e=>e.remove());if(NS.el)nsRender();closeMenu(true);if(PF.el)closePrefs(true);return true;})()`);
}
const rv = (page: Page) => js<Rv>(page, '({on:__rv.on,ap:[...__rv.ap],cn:[...__rv.cn]})');
const inCard = (page: Page) => js<boolean>(page, `!!document.activeElement?.closest?.('${CARD}')`);
/** the card opened and focused through the review rule */
async function opened(page: Page) {
  expect(await js<string>(page, "nvReviewOpen('__review')")).toBe('focused');
  await expect(page.locator(CARD)).toHaveCount(1);
  expect(await inCard(page)).toBe(true);
}
/** a terminal of the board, in front, with the keys; __tin counts the Enters it gets */
async function termFocus(page: Page) {
  await js(page, `(()=>{const t=tiles.find(x=>x.term);bringToFront(t);globalThis.__tin=0;globalThis.__tsub?.dispose();
    globalThis.__tsub=t.term.onData(d=>{if(d.includes('\\r'))__tin++;});t.term.focus();return true;})()`);
  await expect.poll(() => js<boolean>(page, '!!document.activeElement?.closest?.(".xterm")')).toBe(true);
}

bodies.push(['a review card takes the focus when it opens', async (page, errors) => {
  await ready(page);
  await setup(page);
  try {
    await opened(page);
    // the chip has no gold dot: the card is open
    expect(await js<boolean>(page, "NS.chips.get('__review').btn.classList.contains('new')")).toBe(false);
    // a kind that does not wait for approval only lands its chip
    await clean(page);
    await setup(page);
    await js(page, '__rv.on=false;true');
    expect(await js<string>(page, "nvReviewOpen('__review')")).toBe('waits');
    await expect(page.locator(CARD)).toHaveCount(0);
  } finally {
    await clean(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['the card does not take the focus within 2 s of typing in a terminal', async (page, errors) => {
  await ready(page);
  await setup(page);
  try {
    await termFocus(page);
    await page.keyboard.press('Backspace');
    expect(await js<number>(page, 'performance.now()-NV.typedAt')).toBeLessThan(NV_GUARD_MS);
    expect(await js<string>(page, "nvReviewOpen('__review')")).toBe('waits');
    await expect(page.locator(CARD)).toHaveCount(0);
    expect(await js<boolean>(page, "NS.chips.get('__review').btn.classList.contains('new')")).toBe(true);
    expect(await js<boolean>(page, '!!document.activeElement?.closest?.(".xterm")')).toBe(true);
    // a synthetic key stamps nothing
    await js(page, `NV.typedAt=-1e9;document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'a',bubbles:true,cancelable:true}));true`);
    expect(await js<number>(page, 'NV.typedAt')).toBe(-1e9);
    // 3 s later, with the keys still in the terminal: it still waits (the user may type on)
    await js(page, 'NV.typedAt=performance.now()-3000;true');
    expect(await js<boolean>(page, '!!document.activeElement?.closest?.(".xterm")')).toBe(true);
    expect(await js<string>(page, "nvReviewOpen('__review')")).toBe('waits');
    expect(await js<boolean>(page, '!!document.activeElement?.closest?.(".xterm")')).toBe(true);
    // 2.1 s later with the keys nowhere it opens with the focus
    await js(page, 'document.activeElement.blur();NV.typedAt=performance.now()-2100;true');
    await opened(page);
  } finally {
    await js(page, 'globalThis.__tsub?.dispose();true');
    await clean(page);
  }
  expect(errors).toEqual([]);
}]);
const NV_GUARD_MS = 2000;

bodies.push(['not while the search bar is open; a stray key on the card holds its Enter', async (page, errors) => {
  await ready(page);
  await setup(page);
  try {
    await js(page, "spOpen('names');true");
    await expect.poll(() => js(page, 'SP.open')).toBe(true);
    expect(await js<string>(page, "nvReviewOpen('__review')")).toBe('waits');
    await expect(page.locator(CARD)).toHaveCount(0);
    await js(page, 'spClose(false,true);document.activeElement?.blur?.();true');
    await expect.poll(() => js(page, 'SP.open')).toBe(false);
    await opened(page);
    // a printable key on the card, then Enter at once: nothing approved; a moment later Enter approves
    await page.keyboard.press('x');
    await page.keyboard.press('Enter');
    expect((await rv(page)).ap).toEqual([]);
    await js(page, 'NV.holdUntil=-1e9;true');
    await page.keyboard.press('Enter');
    expect((await rv(page)).ap).toEqual(['key']);
  } finally {
    await clean(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['not while Settings, a menu or a question is up', async (page, errors) => {
  await ready(page);
  await setup(page);
  try {
    expect(await js<number>(page, 'NV_TYPE_GUARD')).toBe(NV_GUARD_MS);
    // Settings
    await js(page, 'openPrefs();true');
    await expect.poll(() => js<boolean>(page, '!!PF.el')).toBe(true);
    expect(await js<string>(page, "nvReviewOpen('__review')")).toBe('waits');
    await expect(page.locator(CARD)).toHaveCount(0);
    await js(page, 'closePrefs(true);true');
    await expect.poll(() => js<boolean>(page, '!PF.el')).toBe(true);
    // a menu
    await js(page, 'novaMenu(300,300,"btn");true');
    await expect.poll(() => js<boolean>(page, '!!menu')).toBe(true);
    expect(await js<string>(page, "nvReviewOpen('__review')")).toBe('waits');
    await expect(page.locator(CARD)).toHaveCount(0);
    await js(page, 'closeMenu(true);true');
    // a question on screen
    await js(page, 'dialogOpen=true;true');
    try {
      expect(await js<string>(page, "nvReviewOpen('__review')")).toBe('waits');
      await expect(page.locator(CARD)).toHaveCount(0);
    } finally {
      await js(page, 'dialogOpen=false;true');
    }
    // nothing up: it opens
    await opened(page);
  } finally {
    await clean(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['Enter inside the card approves once; Esc cancels', async (page, errors) => {
  await ready(page);
  await setup(page);
  try {
    await opened(page);
    await page.keyboard.press('Enter');
    expect((await rv(page)).ap).toEqual(['key']);
    // on the primary button: the key, never also its click
    await page.locator(`${CARD} .ok`).focus();
    await page.keyboard.press('Enter');
    expect((await rv(page)).ap).toEqual(['key', 'key']);
    // Esc cancels and the card stays open
    await js(page, `document.querySelector('${CARD}').focus();true`);
    await page.keyboard.press('Escape');
    expect((await rv(page)).cn).toEqual(['key']);
    await expect(page.locator(CARD)).toHaveCount(1);
    expect(await js<boolean>(page, "!!NS.chips.get('__review').card")).toBe(true);
    // no longer in review: Enter approves nothing and Esc folds the card as before
    await js(page, '__rv.on=false;true');
    await page.keyboard.press('Enter');
    expect((await rv(page)).ap).toEqual(['key', 'key']);
    await page.keyboard.press('Escape');
    expect((await rv(page)).cn).toEqual(['key']);
    await expect.poll(() => js<boolean>(page, "!NS.chips.get('__review').card")).toBe(true);
  } finally {
    await clean(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['a repeat, a synthetic or a modified Enter approves nothing', async (page, errors) => {
  await ready(page);
  await setup(page);
  try {
    await opened(page);
    // held down: the first keydown approves, the repeats do not
    await page.keyboard.down('Enter');
    await page.keyboard.down('Enter');
    await page.keyboard.down('Enter');
    await page.keyboard.up('Enter');
    expect((await rv(page)).ap).toEqual(['key']);
    await js(page, '__rv.ap.length=0;true');
    // synthetic, on the card and on Approve
    await js(page, `(()=>{for(const s of ['${CARD}','${CARD} .ok'])document.querySelector(s).dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',code:'Enter',bubbles:true,cancelable:true}));return true;})()`);
    expect((await rv(page)).ap).toEqual([]);
    // modified, on the card and on Approve (no click either)
    for (const sel of [CARD, `${CARD} .ok`]) {
      await page.locator(sel).focus();
      for (const k of ['Control+Enter', 'Shift+Enter', 'Alt+Enter']) await page.keyboard.press(k);
    }
    expect((await rv(page)).ap).toEqual([]);
    // a synthetic Esc cancels nothing
    await js(page, `document.querySelector('${CARD}').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',code:'Escape',bubbles:true,cancelable:true}));true`);
    expect((await rv(page)).cn).toEqual([]);
  } finally {
    await clean(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['Enter in a field of the card or on Cancel does not approve; Enter on Cancel cancels', async (page, errors) => {
  await ready(page);
  await setup(page);
  try {
    await opened(page);
    await page.locator(`${CARD} .fld`).focus();
    await page.keyboard.press('Enter');
    expect((await rv(page)).ap).toEqual([]);
    await page.locator(`${CARD} .no`).focus();
    await page.keyboard.press('Enter');
    const r = await rv(page);
    expect(r.ap).toEqual([]);
    // the button's own click (the user's Enter on it)
    expect(r.cn).toEqual(['click']);
    // the header's buttons keep theirs too: Enter on Pin pins, approves nothing
    await page.locator(`${CARD} .ns-tools .pin`).focus();
    await page.keyboard.press('Enter');
    expect((await rv(page)).ap).toEqual([]);
    await expect.poll(() => js<boolean>(page, "nsPinned('__review')")).toBe(true);
    await js(page, "nsPin('__review',false);true");
  } finally {
    await clean(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['Enter with the focus outside the card does nothing to it', async (page, errors) => {
  await ready(page);
  await setup(page);
  try {
    await opened(page);
    await termFocus(page);
    await page.keyboard.press('Enter');
    await expect.poll(() => js<number>(page, '__tin')).toBe(1);
    const r = await rv(page);
    expect(r.ap).toEqual([]);
    expect(r.cn).toEqual([]);
    await page.keyboard.press('Escape');
    expect((await rv(page)).cn).toEqual([]);
  } finally {
    await js(page, 'globalThis.__tsub?.dispose();true');
    await clean(page);
  }
  expect(errors).toEqual([]);
}]);

appBodies.push(['Esc while Nova AI speaks hushes her first', async (page, errors) => {
  await ready(page);
  await setup(page);
  await js(page, 'globalThis.__hush=0;globalThis.__nh0=novaHush;novaHush=()=>{__hush++;return Promise.resolve(true);};globalThis.__nv0={live:NOVA.live,state:NOVA.state};true');
  try {
    await opened(page);
    await js(page, "NOVA.live=true;NOVA.state='speaking';true");
    expect(await js<boolean>(page, 'novaSpeaking()')).toBe(true);
    await page.keyboard.press('Escape');
    expect(await js<number>(page, '__hush')).toBe(1);
    expect((await rv(page)).cn).toEqual([]);
    await expect(page.locator(CARD)).toHaveCount(1);
    // she is quiet: the next Esc cancels
    await js(page, 'NOVA.live=__nv0.live;NOVA.state=__nv0.state;true');
    await page.keyboard.press('Escape');
    expect((await rv(page)).cn).toEqual(['key']);
  } finally {
    await js(page, 'novaHush=__nh0;NOVA.live=__nv0.live;NOVA.state=__nv0.state;true');
    await clean(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['the approve and cancel hooks get the trusted key event, and only it makes a user ctx', async (page, errors) => {
  await ready(page);
  await setup(page);
  try {
    await opened(page);
    await page.keyboard.press('Enter');
    const ev = await js<{ trusted: boolean; key: string; ctx: { userOk: boolean; cancelled: boolean } | null }[]>(page, '__rv.ev');
    // a user ctx whose call was called off approves nothing
    expect(await js(page, `(async()=>{const c=__rv.ev[0].ctx;c.cancelled=true;const r=await novaApprove(c,{tool:'t',key:'k',act:'running t',words:['t']});c.cancelled=false;return r})()`))
      .toEqual({ error: 'Called off.', gate: true });
    expect(ev.length).toBe(1);
    expect(ev[0].trusted).toBe(true);
    expect(ev[0].key).toBe('Enter');
    expect(ev[0].ctx?.userOk).toBe(true);
    expect(ev[0].ctx?.cancelled).toBe(false);
    // an untrusted Enter never reaches the hook, and its own ctx is null
    await js(page, `(()=>{const c=document.querySelector('${CARD}');c.addEventListener('keydown',e=>{globalThis.__syn=nvUserCtx(e);},{once:true});
      c.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',code:'Enter',bubbles:true,cancelable:true}));return true;})()`);
    expect(await js(page, '__syn')).toBeNull();
    expect((await js<unknown[]>(page, '__rv.ev')).length).toBe(1);
    // Esc hands cancel the trusted event too
    await page.keyboard.press('Escape');
    expect(await js<(boolean | null)[]>(page, '__rv.cev')).toEqual([true]);
  } finally {
    await clean(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['Esc in a field of the card does not cancel it', async (page, errors) => {
  await ready(page);
  await setup(page);
  try {
    await opened(page);
    await page.locator(`${CARD} .fld`).focus();
    await page.keyboard.press('Escape');
    // the field keeps its Esc from the cancel: the card's fold runs as before slice 5
    expect((await rv(page)).cn).toEqual([]);
    await expect.poll(() => js<boolean>(page, "!NS.chips.get('__review').card")).toBe(true);
    // a contenteditable too
    await js(page, "NS.chips.get('__review')&&nsOpen('__review',{focus:true});true");
    await expect(page.locator(CARD)).toHaveCount(1);
    await js(page, `(()=>{const d=document.createElement('div');d.className='ce';d.contentEditable='true';d.textContent='msg';document.querySelector('${CARD} .ns-pl').append(d);d.focus();return true;})()`);
    await page.keyboard.press('Escape');
    expect((await rv(page)).cn).toEqual([]);
  } finally {
    await clean(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['use_app cannot press or type into any field or link of the card', async (page, errors) => {
  await ready(page);
  await setup(page);
  try {
    await opened(page);
    const never = { error: "Only you approve: the plan and command cards' buttons are your click." };
    await js(page, `(()=>{const c=document.querySelector('${CARD}');NOVA_SEE.refs.set('b9983',c.querySelector('.fld'));NOVA_SEE.refs.set('b9984',c.querySelector('.lnk'));
      globalThis.__lnk=0;c.querySelector('.lnk').addEventListener('click',e=>{e.preventDefault();__lnk++;});return true;})()`);
    expect(await js(page, "novaRunTool('use_app',{action:'type',ref:'b9983',text:'approve',enter:true})")).toEqual(never);
    expect(await js(page, "novaRunTool('use_app',{action:'press',ref:'b9983'})")).toEqual(never);
    expect(await js(page, "novaRunTool('use_app',{action:'press',ref:'b9984'})")).toEqual(never);
    expect(await js(page, "novaRunTool('use_app',{action:'type',name:'Field',where:'cards',text:'x'})")).toEqual(never);
    expect(await js(page, "novaRunTool('use_app',{action:'press',name:'Docs link',where:'cards'})")).toEqual(never);
    expect(await js<string>(page, `document.querySelector('${CARD} .fld').value`)).toBe('');
    expect(await js<number>(page, '__lnk')).toBe(0);
    const r = await rv(page);
    expect(r.ap).toEqual([]);
    expect(r.cn).toEqual([]);
  } finally {
    await clean(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['use_app and nova_action cannot approve', async (page, errors) => {
  await ready(page);
  await setup(page);
  try {
    await opened(page);
    const never = { error: "Only you approve: the plan and command cards' buttons are your click." };
    for (const [ref, sel] of [['b9981', '.ok'], ['b9982', '.no']])
      expect(await js(page, `(()=>{NOVA_SEE.refs.set('${ref}',document.querySelector('${CARD} ${sel}'));return novaRunTool('use_app',{action:'press',ref:'${ref}'});})()`)).toEqual(never);
    expect(await js(page, "novaRunTool('use_app',{action:'press',name:'Approve',where:'cards'})")).toEqual(never);
    const r = await rv(page);
    expect(r.ap).toEqual([]);
    expect(r.cn).toEqual([]);
    for (const id of ['nova.approve', 'nova.cancel'])
      expect(await js(page, `novaRunTool('nova_action',{id:'${id}'})`)).toEqual({ error: `Nova AI does not run ${id}: only the user approves` });
    expect((await rv(page)).ap).toEqual([]);
  } finally {
    await clean(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['novaApprove takes a user context once and never registers in a plan context', async (page, errors) => {
  await ready(page);
  await setup(page);
  try {
    await opened(page);
    // a trusted click of the user's, inside the card
    await js(page, `document.querySelector('${CARD}').addEventListener('click',e=>{globalThis.__uc=nvUserCtx(e);},{once:true});true`);
    await page.locator(`${CARD} .pp`).click();
    const uc = await js<{ cancelled: boolean; userOk: boolean; t0: number }>(page, '__uc');
    expect(uc.userOk).toBe(true);
    expect(uc.cancelled).toBe(false);
    expect(typeof uc.t0).toBe('number');
    const O = "{tool:'test',key:'test|approvals',act:'running the test',words:['test']}";
    await js(page, 'NAP.apr=null;true');
    expect(await js(page, `novaApprove(__uc,${O})`)).toBeNull();
    const again = await js<{ needs_approval?: boolean }>(page, `novaApprove(__uc,${O})`);
    expect(again.needs_approval).toBe(true);
    await js(page, 'NAP.apr=null;true');
    // a plan context: needs_approval for the card, NAP untouched (none, or one that was there)
    expect(await js(page, `novaApprove({cancelled:false,t0:performance.now(),plan:true},${O})`)).toEqual({ needs_approval: true, card: true, phrase: '', said: '' });
    expect(await js(page, 'NAP.apr')).toBeNull();
    expect(await js<boolean>(page, `(async()=>{const x={sess:NOVA.sess,key:'other',at:performance.now()};NAP.apr=x;await novaApprove({cancelled:false,plan:true},${O});const same=NAP.apr===x;NAP.apr=null;return same;})()`)).toBe(true);
    // never from a synthetic event or a look-alike object
    expect(await js(page, "nvUserCtx(new KeyboardEvent('keydown',{key:'Enter'}))")).toBeNull();
    expect(await js(page, "nvUserCtx(new MouseEvent('click'))")).toBeNull();
    expect(await js(page, 'nvUserCtx({isTrusted:true})')).toBeNull();
    expect(await js(page, 'nvUserCtx(null)')).toBeNull();
  } finally {
    await js(page, 'NAP.apr=null;true');
    await clean(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['novaToolCall never passes userOk', async (page, errors) => {
  await ready(page);
  await js(page, `globalThis.__rt0=novaRunTool;globalThis.__ta0=novaToolAnswer;globalThis.__ctxs=[];
    novaRunTool=async(n,a,ctx)=>{__ctxs.push({keys:Object.keys(ctx),userOk:ctx.userOk,used:ctx.userOkUsed});return{ok:true};};novaToolAnswer=()=>{};true`);
  try {
    await js(page, "novaToolCall({id:'t-approvals-1',name:'list_windows',args:{userOk:true},turn:0})");
    await js(page, "novaToolCall({id:'t-approvals-2',name:'nova_action',args:{id:'nova.approve',userOk:true,userOkUsed:false}})");
    const ctxs = await js<{ keys: string[]; userOk?: boolean; used?: boolean }[]>(page, '__ctxs');
    expect(ctxs.length).toBe(2);
    for (const c of ctxs) {
      expect(c.keys).not.toContain('userOk');
      expect(c.userOk).toBeUndefined();
      expect(c.used).toBeUndefined();
    }
  } finally {
    await js(page, 'novaRunTool=__rt0;novaToolAnswer=__ta0;true');
  }
  expect(errors).toEqual([]);
}]);

for (const w of ['app', 'demo'] as World[]) {
  const tag = w === 'app' ? '@app' : '@demo';
  test.describe(`Nova AI's cards: approvals (${w})`, { tag: [tag, '@novasurface', '@nova'] }, () => {
    if (w === 'app') test.describe.configure({ mode: 'serial' });
    for (const [name, body] of bodies)
      test(name, w === 'app' ? async ({ app }) => body(app.page, app.consoleErrors, 'app') : async ({ preview }) => body(preview.page, preview.consoleErrors, 'demo'));
    if (w === 'app') for (const [name, body] of appBodies) test(name, async ({ app }) => body(app.page, app.consoleErrors, 'app'));
  });
}
