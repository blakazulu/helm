import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/*
 * Always-present chips (the user, 2026-12-14): the To-dos (pad), Time (time), Answer (answer), News (news) and Digest
 * (digest) chips always sit in Nova's dock, also when they hold nothing. A click opens their card (the To-dos and Time
 * cards' add field lets the user add the first item; an empty Answer, News or Digest card says so in one line, and their
 * chips' labels are quiet: the plain name, never "0 new"); their card's Close only closes the card and never takes the
 * chip away, nor does the end of a talk. Real content fills the chip that is there (no second chip). They can still be
 * reordered and hidden into the tray on purpose. The other event chips (error, claude, plan, command, task) come and go.
 */
const ALWAYS = ['pad', 'time', 'answer', 'news', 'digest'];
const EMPTY: Record<string, { label: string; line: string }> = {
  answer: { label: 'Answer', line: 'No answer yet. Ask Nova a question.' },
  news: { label: 'News', line: 'No news yet. Ask Nova for the news.' },
  digest: { label: 'Digest', line: 'Nothing new while you were away.' },
};

type World = 'app' | 'demo';
type Body = (page: Page, errors: string[], w: World) => Promise<void>;
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;

async function ready(page: Page) {
  await expect.poll(() => js<boolean>(page, "REAL_READY===IN_TAURI&&NOVA.ready&&typeof nsChip==='function'"), { timeout: 30_000 }).toBe(true);
  // the demo's Claude windows can land events in the digest's ring before a test: each test starts with none
  await js(page, "(()=>{closePrefs(true);closeMenu(true);if(SET.nova===false){SET.nova=true;applySettings();}DG.ev=[];if(NS.chips.get('digest')?.card)nsFold('digest');nsRender();return 1})()");
}
/** Waits until no chip or card animation runs (the pulsing dots go on for ever). */
const still = (page: Page) =>
  expect.poll(() => js<number>(page, "document.getAnimations().filter(a=>a.effect?.getTiming?.().iterations!==Infinity&&a.effect?.target?.closest?.('.ns-dock,.ns-card,#hub')).length"), { timeout: 5_000 }).toBe(0);
const both = (page: Page) => js<boolean>(page, `${JSON.stringify(ALWAYS)}.every(k=>NS.chips.has(k)&&NS.chips.get(k).btn.isConnected)`);

const chips: [string, Body][] = [
  [
    'at start the To-dos, Time, Answer, News and Digest chips are in the hub wing, quiet, also with nothing in them',
    async (page, errors) => {
      await ready(page);
      expect(await both(page)).toBe(true);
      expect(await js<boolean>(page, `${JSON.stringify(ALWAYS)}.every(k=>!NS.chips.get(k).btn.classList.contains('new')&&!NS.chips.get(k).unseen)`)).toBe(true);
      expect(await js<boolean>(page, `nsInHub()&&${JSON.stringify(ALWAYS)}.every(k=>HUB.wingR.contains(NS.chips.get(k).btn))`)).toBe(true);
      expect(errors).toEqual([]);
    },
  ],
  [
    "a click opens the card; its Close closes the card and keeps the chip (empty or not)",
    async (page, errors) => {
      await ready(page);
      for (const k of ALWAYS) {
        // the demo's Claude window asks for permission, which lands in the digest's ring: empty it right before
        if (k === 'digest') await js(page, 'DG.ev=[];nsRender();1');
        await page.locator(`#hub .ns-chip[data-kind="${k}"]`).click();
        await expect.poll(() => js<boolean>(page, `!!NS.chips.get('${k}').card`)).toBe(true);
        await still(page);
        // the empty To-dos and Time cards still have their add field; the others say they are empty
        if (EMPTY[k]) await expect(page.locator(`.ns-card[data-kind="${k}"] .ns-empty`)).toHaveText(EMPTY[k].line);
        else expect(await js<boolean>(page, `!!NS.chips.get('${k}').card.querySelector('.ns-add input')`)).toBe(true);
        await page.locator(`.ns-card[data-kind="${k}"] .ns-tools .x`).click();
        await expect.poll(() => js<boolean>(page, `!NS.chips.get('${k}')?.card`)).toBe(true);
        await still(page);
        expect(await both(page)).toBe(true);
      }
      expect(errors).toEqual([]);
    },
  ],
  [
    'the end of a talk keeps them; an event chip still goes',
    async (page, errors) => {
      await ready(page);
      await js(page, "(()=>{nsReg('__ev',{title:'Test',icon:'',color:'var(--gold)',w:300,label:()=>'EV',tip:()=>'t',meta:()=>'m',body:b=>{b.textContent='x'},line:'a test kind',params:{type:'object',properties:{}},act:()=>({ok:true}),nd:()=>'T'});nsChip('__ev',{asked:true});return 1})()");
      await js(page, 'nsTalkEnded()');
      await expect.poll(() => js<boolean>(page, "NS.chips.has('__ev')"), { timeout: 5_000 }).toBe(false);
      expect(await both(page)).toBe(true);
      await js(page, "(()=>{delete NS_KINDS.__ev;NS.S.order=NS.S.order.filter(k=>k!=='__ev');return 1})()");
      expect(errors).toEqual([]);
    },
  ],
  [
    'they can still be hidden into the tray and shown again, and moved in the row',
    async (page, errors) => {
      await ready(page);
      await js(page, "nsHideChip('pad')");
      await expect.poll(() => js<boolean>(page, "nsHidden('pad')&&NS.chips.has('pad')&&!NS.tray.hidden")).toBe(true);
      await js(page, "nsShowChip('pad')");
      await expect.poll(() => js<boolean>(page, "!nsHidden('pad')&&NS.chips.get('pad').btn.isConnected")).toBe(true);
      const before = await js<string[]>(page, 'nsVisKinds()');
      const dir = before.indexOf('pad') === 0 ? 1 : -1;
      await js(page, `nsMoveChip('pad',${dir})`);
      expect(await js<string[]>(page, 'nsVisKinds()')).not.toEqual(before);
      await js(page, `nsMoveChip('pad',${-dir})`);
      expect(await js<string[]>(page, 'nsVisKinds()')).toEqual(before);
      expect(errors).toEqual([]);
    },
  ],
  [
    'empty, the Answer, News and Digest chips are quiet: their plain name, no gold dot, never "0 new"',
    async (page, errors) => {
      await ready(page);
      for (const [k, e] of Object.entries(EMPTY)) {
        await expect(page.locator(`#hub .ns-chip[data-kind="${k}"] .ns-l`)).toHaveText(e.label);
        expect(await js<boolean>(page, `!NS.chips.get('${k}').btn.classList.contains('new')`)).toBe(true);
      }
      expect(await js<string>(page, 'NS_KINDS.digest.tip()')).toBe('Digest: nothing new');
      expect(await js<string>(page, 'NS_KINDS.news.tip()')).toBe('News');
      expect(errors).toEqual([]);
    },
  ],
  [
    'real content fills the chip that is there: no second chip, the card fills, the empty line goes',
    async (page, errors, w) => {
      await ready(page);
      const ctx = w === 'demo' ? { cancelled: false, demo: true } : { cancelled: false, turn: 3 };
      await js(page, "window.__btns={answer:NS.chips.get('answer').btn,news:NS.chips.get('news').btn,digest:NS.chips.get('digest').btn};true");
      try {
        // the answer: Nova's show opens the card on the chip there
        await js(page, `novaRunTool('show',${JSON.stringify({ kind: 'answer', args: JSON.stringify({ q: 'what is it?', a: 'It is this.' }), open: true })},${JSON.stringify(ctx)})`);
        await expect(page.locator('.ns-card[data-kind="answer"] .ns-an-a')).toHaveText('It is this.');
        await expect(page.locator('.ns-card[data-kind="answer"] .ns-empty')).toBeHidden();
        // the news: the reader on the chip there, at the reader's size again
        await js(page, `novaRunTool('show',${JSON.stringify({ kind: 'news', args: JSON.stringify({ topic: 'Tech', stories: [{ h: 'One headline', src: 'Pub' }] }), open: true })},${JSON.stringify(ctx)})`);
        await expect(page.locator('.ns-card[data-kind="news"] .ns-nw')).toBeVisible();
        await expect(page.locator('.ns-card[data-kind="news"] .ns-empty')).toBeHidden();
        expect(await js<number>(page, 'NS_KINDS.news.w')).toBe(860);
        // the digest lands on its chip: the gold dot and its count
        await js(page, "dgPush({k:'ci',at:nsClock()-1000,name:'x',ok:true,src:'remote',top:'x',answered:false},false);DG.from=nsClock()-60000;dgLand();true");
        await expect(page.locator('#hub .ns-chip[data-kind="digest"] .ns-l')).toHaveText(/^(1 new|Morning)$/);
        expect(await js<boolean>(page, "NS.chips.get('digest').btn.classList.contains('new')")).toBe(true);
        // still one chip each, the same buttons
        expect(await js<boolean>(page, "['answer','news','digest'].every(k=>NS.chips.get(k).btn===__btns[k]&&HUB.wingR.querySelectorAll(`.ns-chip[data-kind=${k}]`).length===1)")).toBe(true);
        // the end of a talk folds them and keeps the chips
        await js(page, 'nsTalkEnded()');
        await expect.poll(() => js<boolean>(page, "['answer','news'].every(k=>!NS.chips.get(k).card)")).toBe(true);
        expect(await both(page)).toBe(true);
      } finally {
        await js(page, "(()=>{for(const k of ['answer','news','digest'])if(NS.chips.get(k)?.card)nsFold(k);ANS.list=[];ANS.at=-1;NEWS.list=[];NEWS.sel=null;DG.ev=[];DG.from=0;for(const k of ['answer','news','digest']){const c=NS.chips.get(k);if(c){c.btn.classList.remove('new');c.unseen=false;nsPaintSoon(k);}}delete window.__btns;return 1})()");
      }
      expect(errors).toEqual([]);
    },
  ],
];

test.describe.configure({ mode: 'serial' });
test.describe('Nova: the always-present chips (app)', { tag: ['@app', '@hub', '@novasurface'] }, () => {
  for (const [name, body] of chips) test(name, async ({ app }) => body(app.page, app.consoleErrors, 'app'));
});
test.describe('Nova: the always-present chips (demo)', { tag: ['@demo', '@hub', '@novasurface'] }, () => {
  for (const [name, body] of chips) test(name, async ({ preview }) => body(preview.page, preview.consoleErrors, 'demo'));
});
