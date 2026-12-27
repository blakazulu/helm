import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';
import { sideRow } from '../fixtures/deck';
import { logFiles, sandboxLogs } from '../fixtures/paths';

/**
 * What Nova AI does for each event, by its choice in Settings > Nova AI (round 70 A; the defaults are the user's,
 * 2026-12-13: Claude finished Nothing, failed Chime, needs you Speak, CI and deploys Nothing, timers and reminders Speak).
 * Not the setting's value but the behaviour: for each of the five events and each of Nothing, Chime and Speak, whether
 * the chime sounds (nsChime counted), the glow and the short line show (Claude's events and CI only; a timer has the time
 * chip's own ping), the event lands in the ring (While you were away), a said line goes outside a talk (the app's real
 * nova_say: sandbox mode builds the line from cue_line and answers said; the demo: Nova AI's caption) and a cue goes in a
 * live talk (the app's nova_cue, stubbed: sandbox mode has no talk). Then: Nothing silences that event only; do not
 * disturb and quiet hours hold the chime and the voice over any choice; the master Chime switch mutes only the sound.
 * The app test at the end feeds a real CI and deploy change through remote status (remote_status reads
 * <sandbox>/remote.json) and checks Rust's nova say line.
 */

type Body = (page: Page, errors: string[]) => Promise<void>;
const bodies: [string, Body][] = [];
const appBodies: [string, Body][] = [];
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;

type Ev = 'done' | 'fail' | 'ask' | 'ci' | 'time';
type Mode = 'off' | 'chime' | 'speak';
const EVS: Ev[] = ['done', 'fail', 'ask', 'ci', 'time'];
const MODES: Mode[] = ['off', 'chime', 'speak'];
const KEY: Record<Ev, string> = { done: 'novaTellDone', fail: 'novaTellFail', ask: 'novaTellAsk', ci: 'novaTellCi', time: 'novaTellTime' };
/** The queue kind each event is said as (cue_line's kinds). */
const KIND: Record<Ev, string> = { done: 'done', fail: 'failed', ask: 'waiting', ci: 'ci_ok', time: 'timer' };

async function ready(page: Page) {
  await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI&&NOVA.ready&&typeof dgPush==="function"&&typeof timeAct==="function"&&!!NS_KINDS.time'), { timeout: 30_000 }).toBe(true);
}
/** Everything back: the ring, the queue, the five choices unset, the quiet switches, the spies, the talk, the time card. */
async function reset(page: Page) {
  await js(page, `(()=>{NS.skew=0;DG.ev=[];DG.from=0;DG.awayAt=0;DG.open=null;clearTimeout(DG.gT);DG.gT=0;DG.batch=[];
    DG.q.length=0;clearTimeout(DG.qT);DG.qT=0;
    for(const k of ['novaTellDone','novaTellFail','novaTellAsk','novaTellCi','novaTellTime'])delete SET[k];delete SET.novaDone;
    SET.novaChime=true;SET.novaDnd=false;SET.novaQuiet=false;SET.novaQFrom='22:00';SET.novaQTo='07:00';
    if(globalThis.__nc){nsChime=__nc;delete globalThis.__nc;}
    if(globalThis.__li0){log.info=__li0;delete globalThis.__li0;}
    if(globalThis.__cap0){novaCaption=__cap0;delete globalThis.__cap0;}
    if(globalThis.__cue0){desktop.nova.novaCue=__cue0;delete globalThis.__cue0;}
    if(globalThis.__inTalk){NOVA.live=false;NOVA.state='resting';NOVA.heardAt=0;NOVA.wakeWait=false;NOVA.sess=__inTalk.sess;NOVA.lang=__inTalk.lang;
      if(__inTalk.nova===undefined)delete SET.nova;else SET.nova=__inTalk.nova;delete globalThis.__inTalk;}
    if(Object.hasOwn(document,'hasFocus'))delete document.hasFocus;document.activeElement?.blur?.();
    TIME=TIME_DEF();timeSave();timeArm();
    if(DG.qt){clearTimeout(DG.qtT);DG.qt.classList.remove('on','inc');DG.qt.replaceChildren();}
    for(const e of document.querySelectorAll('.qglow'))e.classList.remove('qglow');
    for(const k of ['digest','time']){const c=NS.chips.get(k);if(c){c.card?.remove();c.btn.remove();NS.chips.delete(k);}}
    if(NS.el)nsRender();return true;})()`);
}
/** Every Claude window closed (the demo's own one asks by itself) and the test's list emptied. */
async function noClaude(page: Page) {
  await js(page, "tiles.filter(t=>t.kind==='agent').forEach(t=>closeTile(t));globalThis.__anT=[];true");
  await expect.poll(() => js<number>(page, "tiles.filter(t=>t.kind==='agent').length")).toBe(0);
}
/**
 * The spies: the chime counted (__ch), the queue's told aloud lines (__tl: {how, kind, n}), the demo's captions (__caps),
 * the app's nova_cue stubbed (__cues: [kind, names, n], answers sent). nova_say stays the real command in the app.
 */
const spy = (page: Page) =>
  js(page, `globalThis.__ch=0;if(!globalThis.__nc)globalThis.__nc=nsChime;nsChime=()=>{__ch++};
    globalThis.__tl=[];if(!globalThis.__li0)globalThis.__li0=log.info;log.info=(a,m,d)=>{if(a==='nova'&&m==='told aloud')__tl.push(d);return __li0(a,m,d);};
    globalThis.__caps=[];if(!globalThis.__cap0)globalThis.__cap0=novaCaption;novaCaption=(t,w)=>{__caps.push(String(t));return __cap0(t,w);};
    globalThis.__cues=[];if(IN_TAURI){if(!globalThis.__cue0)globalThis.__cue0=desktop.nova.novaCue;desktop.nova.novaCue=(k,names,n)=>{__cues.push([k,names,n]);return Promise.resolve('sent');};}
    true`);
/** A live talk as the queue reads it (app): listening, the user quiet for long; reset ends it. */
const inTalk = (page: Page) =>
  js(page, "globalThis.__inTalk||={sess:NOVA.sess,lang:NOVA.lang,nova:SET.nova};NOVA.live=true;NOVA.state='listening';NOVA.heardAt=0;NOVA.wakeWait=false;NOVA.lang='en';true");
const outTalk = (page: Page) => js(page, "NOVA.live=false;NOVA.state='resting';true");
/** Each event's choice: the target set to mode, every other one to rest (so nothing else chimes or speaks). */
const choose = (page: Page, set: Partial<Record<Ev, Mode>>, rest: Mode = 'off') =>
  js(page, `(()=>{const s=${JSON.stringify(Object.fromEntries(EVS.map((e) => [KEY[e], set[e] ?? rest])))};Object.assign(SET,s);return true;})()`);

const chimes = (page: Page) => js<number>(page, '__ch');
const glows = (page: Page) => js<boolean>(page, "!!document.getElementById('nova-ai')?.classList.contains('qglow')");
const lineOn = (page: Page) => js<boolean>(page, "!!DG.qt?.classList.contains('on')");
const lineText = (page: Page) => js<string>(page, "DG.qt?.textContent||''");
const toldKinds = (page: Page, how: string) => js<string[]>(page, `__tl.filter(x=>x.how===${JSON.stringify(how)}).map(x=>x.kind)`);
/** The gather window closed (dgTell ran) and nothing is waiting in the queue or in flight. */
async function settled(page: Page) {
  await expect.poll(() => js<boolean>(page, 'DG.gT===0&&DG.batch.length===0'), { timeout: 10_000 }).toBe(true);
  await expect.poll(() => js<number>(page, 'DG.q.length'), { timeout: 10_000 }).toBe(0);
}

/** A Claude window of this test (its program never matters: the tests call the cockpit's notes). */
const newClaude = (page: Page) =>
  js<number>(page, '(globalThis.__anT||=[]).push((t=>{ckOf(t);return t;})(openAgent(rootPath,{cmd:CK.agentCmd(),w:900,h:420})))-1');
let seq = 0;
/**
 * Fires one event the way Nova does: the cockpit's confirmed note for a Claude window (a fresh question key for an ask),
 * a project's CI run that ended (the remote poll's dgRemote), a timer that came due (show time, then the clock 61 s on and
 * the catch-up). The clock moves 11 s first, so an event never merges into the one before. Its name (window or project).
 */
async function fire(page: Page, ev: Ev, win: number): Promise<string> {
  await js(page, 'NS.skew+=11000;true');
  if (ev === 'time') {
    const r = await js<any>(page, `novaRunTool('show',${JSON.stringify({ kind: 'time', args: JSON.stringify({ minutes: 1, label: 'tea' }) })})`);
    expect(r.ok).toBe(true);
    await js(page, 'NS.skew+=61000;timeCatchUp(false);true');
    return '';
  }
  if (ev === 'ci') {
    const name = `proj${++seq}`;
    await js(page, `dgRemote(${JSON.stringify('C:/code/' + name)},{ci:{state:'run'}},{ci:{state:'ok',url:'https://ci.example/run/1'}});true`);
    return name;
  }
  const kind = { done: 'done', fail: 'failed', ask: 'waiting' }[ev];
  await js(page, `(()=>{const t=__anT[${win}];if(${JSON.stringify(kind)}==='waiting')t.ag.askKey='q'+${++seq};ckNotify(t,${JSON.stringify(kind)},'secret words');return true;})()`);
  return js<string>(page, `ckName(__anT[${win}])`);
}
const LINE: Record<string, string> = { done: 'Claude finished', fail: 'Claude stopped on an error', ask: 'Claude is waiting for you', ci: 'CI passing' };
const RING: Record<string, string> = { done: 'done', fail: 'fail', ask: 'ask', ci: 'ci' };

/* ---- the table: five events x three choices ---- */
for (const ev of EVS) {
  for (const mode of MODES) {
    const loud = mode !== 'off';
    bodies.push([`${ev} set to ${mode}: chime ${loud ? 'yes' : 'no'}, glow and line ${loud && ev !== 'time' ? 'yes' : 'no'}, said outside a talk ${mode === 'speak' ? 'yes' : 'no'}, ${ev === 'time' ? 'the time chip always' : 'in the ring always'}`, async (page, errors) => {
      await ready(page);
      await reset(page);
      await noClaude(page);
      try {
        await spy(page);
        await choose(page, { [ev]: mode });
        const app = await js<boolean>(page, 'IN_TAURI');
        const win = ev === 'time' || ev === 'ci' ? -1 : await newClaude(page);
        const t0 = await js<number>(page, 'nsClock()');
        const name = await fire(page, ev, win);
        await settled(page);
        // the chime: Chime and Speak alike, never Nothing
        await expect.poll(() => chimes(page)).toBe(loud ? 1 : 0);
        if (ev === 'time') {
          // a timer: its chip with the due dot in every choice, no glow and no line (the chip's ping is its glow)
          expect(await js<boolean>(page, "NS.chips.has('time')")).toBe(true);
          expect(await glows(page)).toBe(false);
          expect(await lineOn(page)).toBe(false);
        } else {
          expect(await glows(page)).toBe(loud);
          expect(await lineOn(page)).toBe(loud);
          if (loud) expect(await lineText(page)).toBe(`${name}: ${LINE[ev]}`);
          expect(await lineText(page)).not.toContain('secret words');
          // While you were away: the event is in the ring in every choice, and the digest counts it on a return
          expect(await js<string[]>(page, `dgSince(${t0}).map(e=>e.k)`)).toEqual([RING[ev]]);
          expect(await js<string>(page, `(()=>{dgAway(${t0});dgBack(nsClock()+DG_AWAY);return dgShow().said;})()`)).toMatch(/^1 new: /);
          expect(await js<boolean>(page, "NS.chips.has('digest')")).toBe(true);
        }
        // outside a talk: said only for Speak, once, as the event's own kind (the app: Rust's nova_say answered said)
        await expect.poll(() => toldKinds(page, 'say')).toEqual(mode === 'speak' ? [KIND[ev]] : []);
        expect(await toldKinds(page, 'cue')).toEqual([]);
        expect(await toldKinds(page, 'dropped')).toEqual([]);
        if (!app) {
          const said = await js<string>(page, `dgCueText(${JSON.stringify(KIND[ev])},${JSON.stringify(name ? [name] : [])},1)`);
          expect(await js<string[]>(page, '__caps')).toEqual(mode === 'speak' ? [said] : []);
        }
      } finally {
        await noClaude(page);
        await reset(page);
      }
      expect(errors).toEqual([]);
    }]);

    appBodies.push([`${ev} set to ${mode} in a live talk: ${loud ? 'a cue and the chime' : 'no cue and no chime'}, never a said line`, async (page, errors) => {
      await ready(page);
      await reset(page);
      await noClaude(page);
      try {
        await spy(page);
        await choose(page, { [ev]: mode });
        await inTalk(page);
        const win = ev === 'time' || ev === 'ci' ? -1 : await newClaude(page);
        const name = await fire(page, ev, win);
        await settled(page);
        await expect.poll(() => js<any[]>(page, '__cues')).toEqual(loud ? [[KIND[ev], name ? [name] : [], 1]] : []);
        expect(await toldKinds(page, 'cue')).toEqual(loud ? [KIND[ev]] : []);
        expect(await toldKinds(page, 'say')).toEqual([]);
        expect(await chimes(page)).toBe(loud ? 1 : 0);
        if (ev !== 'time') expect(await glows(page)).toBe(loud);
      } finally {
        await noClaude(page);
        await reset(page);
      }
      expect(errors).toEqual([]);
    }]);
  }
}

/* ---- Nothing silences that event only: the other four set to Speak, all five at once ---- */
for (const ev of EVS) {
  bodies.push([`${ev} set to Nothing while the others are Speak: only ${ev} goes unsaid, the others chime once and are said`, async (page, errors) => {
    await ready(page);
    await reset(page);
    await noClaude(page);
    try {
      await spy(page);
      await choose(page, { [ev]: 'off' }, 'speak');
      const w = [await newClaude(page), await newClaude(page), await newClaude(page)];
      // all five in one gather window (the clock moves only before the first)
      await js(page, 'NS.skew+=11000;true');
      await js(page, `(()=>{ckNotify(__anT[${w[0]}],'done','');ckNotify(__anT[${w[1]}],'failed','');__anT[${w[2]}].ag.askKey='q'+${++seq};ckNotify(__anT[${w[2]}],'waiting','');
        dgRemote('C:/code/iso${seq}',{ci:{state:'run'}},{ci:{state:'ok'}});return true;})()`);
      const r = await js<any>(page, `novaRunTool('show',${JSON.stringify({ kind: 'time', args: JSON.stringify({ minutes: 1, label: 'tea' }) })})`);
      expect(r.ok).toBe(true);
      await js(page, 'NS.skew+=61000;timeCatchUp(false);true');
      await settled(page);
      const want = EVS.filter((e) => e !== ev).map((e) => KIND[e]).sort();
      await expect.poll(async () => (await toldKinds(page, 'say')).sort(), { timeout: 15_000 }).toEqual(want);
      expect(await toldKinds(page, 'dropped')).toEqual([]);
      // one chime for the gathered Claude and CI events, one for the timer; none at all for the silenced one alone
      expect(await chimes(page)).toBe(ev === 'time' ? 1 : 2);
      // the ring still holds every Claude and CI event
      expect((await js<string[]>(page, "DG.ev.map(e=>e.k)")).sort()).toEqual(['ask', 'ci', 'done', 'fail']);
      // the line never names the silenced kind
      if (ev === 'done' || ev === 'fail') expect(await lineText(page)).not.toMatch(ev === 'done' ? /finished/ : /error|failed/);
    } finally {
      await noClaude(page);
      await reset(page);
    }
    expect(errors).toEqual([]);
  }]);
}

/* ---- do not disturb, quiet hours and the Chime switch, over Speak ---- */
type Hush = 'dnd' | 'quiet' | 'chimeoff';
const HUSH: Record<Hush, string> = {
  dnd: 'SET.novaDnd=true;',
  // quiet all day but the last minute, and the clock at noon
  quiet: "SET.novaQuiet=true;SET.novaQFrom='00:00';SET.novaQTo='23:59';(()=>{const d=new Date();d.setHours(12,0,0,0);NS.skew=d.getTime()-Date.now();})();",
  chimeoff: 'SET.novaChime=false;',
};
for (const ev of EVS) {
  for (const h of ['dnd', 'quiet', 'chimeoff'] as Hush[]) {
    const voice = h === 'chimeoff';
    bodies.push([`${ev} set to Speak under ${h}: no chime, ${voice ? 'still said' : 'nothing said'}${ev === 'time' ? '' : ', the glow and the line stay'}`, async (page, errors) => {
      await ready(page);
      await reset(page);
      await noClaude(page);
      try {
        await spy(page);
        await choose(page, { [ev]: 'speak' });
        await js(page, HUSH[h] + 'true');
        const win = ev === 'time' || ev === 'ci' ? -1 : await newClaude(page);
        await fire(page, ev, win);
        await settled(page);
        expect(await chimes(page)).toBe(0);
        if (ev !== 'time') {
          expect(await glows(page)).toBe(true);
          expect(await lineOn(page)).toBe(true);
        }
        await expect.poll(() => toldKinds(page, 'say')).toEqual(voice ? [KIND[ev]] : []);
      } finally {
        await noClaude(page);
        await reset(page);
      }
      expect(errors).toEqual([]);
    }]);
    if (h !== 'chimeoff') {
      appBodies.push([`${ev} set to Speak under ${h} in a live talk: no cue, no chime`, async (page, errors) => {
        await ready(page);
        await reset(page);
        await noClaude(page);
        try {
          await spy(page);
          await choose(page, { [ev]: 'speak' });
          await js(page, HUSH[h] + 'true');
          await inTalk(page);
          const win = ev === 'time' || ev === 'ci' ? -1 : await newClaude(page);
          await fire(page, ev, win);
          await settled(page);
          expect(await js<any[]>(page, '__cues')).toEqual([]);
          expect(await toldKinds(page, 'say')).toEqual([]);
          expect(await chimes(page)).toBe(0);
        } finally {
          await noClaude(page);
          await reset(page);
        }
        expect(errors).toEqual([]);
      }]);
    }
  }
}

/* ---- the defaults, as an untouched install hears them ---- */
bodies.push(['the defaults: finished nothing, failed a chime, needs you said, CI nothing, a timer said', async (page, errors) => {
  await ready(page);
  await reset(page);
  await noClaude(page);
  try {
    await spy(page);
    expect(await js<string[]>(page, "['done','fail','ask','ci','time'].map(dgTellMode)")).toEqual(['off', 'chime', 'speak', 'off', 'speak']);
    const w = await newClaude(page);
    for (const ev of EVS) await fire(page, ev, w);
    await settled(page);
    await expect.poll(async () => (await toldKinds(page, 'say')).sort(), { timeout: 15_000 }).toEqual(['timer', 'waiting']);
    // failed and needs you chime (in one gather window or two), the timer chimes; finished and CI never do
    const n = await chimes(page);
    expect(n).toBeGreaterThanOrEqual(2);
    expect(n).toBeLessThanOrEqual(3);
  } finally {
    await noClaude(page);
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

/* ---- the window you are looking at (the user, 2026-12-13): Nova AI never tells you about it ---- */
/**
 * The user looks at window win: Nova's window has the focus (faked: a sandbox window never takes it, and the demo's
 * headless page is told the same) and the window is in front with the keys inside it (hkFocus, as the keys put them).
 */
const lookAt = (page: Page, win: number) =>
  js<boolean>(page, `document.hasFocus=()=>true;(t=>{bringToFront(t);hkFocus(t);return t.el.contains(document.activeElement);})(__anT[${win}])`);
/** Nova's window lost the focus (another program in front). */
const novaAway = (page: Page) => js(page, 'document.hasFocus=()=>false;true');
const askFresh = (win: number) => `(()=>{const t=__anT[${win}];t.ag.askKey='q'+${++seq}+'-'+Math.random();ckNotify(t,'waiting','secret words');return true;})()`;

bodies.push(["the window you are looking at: its done, failed and waiting give no chime, glow, line or said line, and still land in the ring", async (page, errors) => {
  await ready(page);
  await reset(page);
  await noClaude(page);
  try {
    await spy(page);
    await choose(page, { done: 'speak', fail: 'speak', ask: 'speak' });
    const w = await newClaude(page);
    expect(await lookAt(page, w)).toBe(true);
    const t0 = await js<number>(page, 'nsClock()');
    for (const ev of ['done', 'fail', 'ask'] as Ev[]) {
      await fire(page, ev, w);
      await settled(page);
    }
    expect(await chimes(page)).toBe(0);
    expect(await glows(page)).toBe(false);
    expect(await lineOn(page)).toBe(false);
    expect(await toldKinds(page, 'say')).toEqual([]);
    expect(await js<string[]>(page, '__caps')).toEqual([]);
    // While you were away still has all three
    expect((await js<string[]>(page, `dgSince(${t0}).map(e=>e.k)`)).sort()).toEqual(['ask', 'done', 'fail']);
    // Nova without the focus: the same window's question is said
    await novaAway(page);
    await fire(page, 'ask', w);
    await settled(page);
    await expect.poll(() => toldKinds(page, 'say')).toEqual(['waiting']);
    expect(await chimes(page)).toBe(1);
    // Nova in focus again, but the keys are not in the window: said too
    await js(page, 'document.hasFocus=()=>true;document.activeElement?.blur?.();true');
    await fire(page, 'ask', w);
    await settled(page);
    await expect.poll(() => toldKinds(page, 'say')).toEqual(['waiting', 'waiting']);
  } finally {
    await noClaude(page);
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['two windows wait in one gather: only the one you are not looking at is told', async (page, errors) => {
  await ready(page);
  await reset(page);
  await noClaude(page);
  try {
    await spy(page);
    await choose(page, { ask: 'speak' });
    const w = [await newClaude(page), await newClaude(page)];
    expect(await lookAt(page, w[1])).toBe(true);
    const name = await js<string>(page, `ckName(__anT[${w[0]}])`);
    await js(page, 'NS.skew+=11000;true');
    await js(page, askFresh(w[0]));
    await js(page, askFresh(w[1]));
    await settled(page);
    await expect.poll(() => js<any[]>(page, "__tl.filter(x=>x.how==='say')")).toEqual([{ how: 'say', kind: 'waiting', n: 1 }]);
    expect(await chimes(page)).toBe(1);
    expect(await lineText(page)).toBe(`${name}: Claude is waiting for you`);
    if (!(await js<boolean>(page, 'IN_TAURI'))) expect(await js<string[]>(page, '__caps')).toEqual([await js<string>(page, `dgCueText('waiting',${JSON.stringify([name])},1)`)]);
    expect(await js<number>(page, "DG.ev.filter(e=>e.k==='ask').length")).toBe(2);
  } finally {
    await noClaude(page);
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['seen when it came, left before Nova AI told it: never told late', async (page, errors) => {
  await ready(page);
  await reset(page);
  await noClaude(page);
  try {
    await spy(page);
    await choose(page, { ask: 'speak' });
    const w = await newClaude(page);
    expect(await lookAt(page, w)).toBe(true);
    // the question comes while the user looks, then Nova loses the focus inside the gather window (DG_GATHER)
    await js(page, 'NS.skew+=11000;true');
    await js(page, askFresh(w) + `&&(document.hasFocus=()=>false,true)`);
    await settled(page);
    expect(await chimes(page)).toBe(0);
    expect(await lineOn(page)).toBe(false);
    expect(await toldKinds(page, 'say')).toEqual([]);
    expect(await js<number>(page, "DG.ev.filter(e=>e.k==='ask').length")).toBe(1);
  } finally {
    await noClaude(page);
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

appBodies.push(['in a live talk: no cue for the window you are looking at, and a held cue loses a window once you look at it', async (page, errors) => {
  await ready(page);
  await reset(page);
  await noClaude(page);
  try {
    await spy(page);
    await choose(page, { ask: 'speak' });
    await inTalk(page);
    const w = [await newClaude(page), await newClaude(page), await newClaude(page)];
    const names = await js<string[]>(page, `[${w.join(',')}].map(i=>ckName(__anT[i]))`);
    // looked at: no cue, no chime
    expect(await lookAt(page, w[0])).toBe(true);
    await js(page, 'NS.skew+=11000;true');
    await js(page, askFresh(w[0]));
    await settled(page);
    expect(await js<any[]>(page, '__cues')).toEqual([]);
    expect(await chimes(page)).toBe(0);
    // Nova away: two questions, held while Nova AI thinks; then the user looks at one of them before the cue goes
    await novaAway(page);
    await js(page, "NOVA.state='thinking';NS.skew+=11000;true");
    await js(page, askFresh(w[1]));
    await js(page, askFresh(w[2]));
    await expect.poll(() => js<boolean>(page, 'DG.gT===0&&DG.q.length===1')).toBe(true);
    expect(await lookAt(page, w[1])).toBe(true);
    await js(page, "NOVA.state='listening';dgPump();true");
    await settled(page);
    expect(await js<any[]>(page, '__cues')).toEqual([['waiting', [names[2]], 1]]);
    // held again, and the only window in it is looked at: dropped as seen, never said
    await novaAway(page);
    await js(page, "NOVA.state='thinking';NS.skew+=11000;true");
    await js(page, askFresh(w[2]));
    await expect.poll(() => js<boolean>(page, 'DG.gT===0&&DG.q.length===1')).toBe(true);
    expect(await lookAt(page, w[2])).toBe(true);
    await js(page, "NOVA.state='listening';dgPump();true");
    await settled(page);
    expect(await js<number>(page, '__cues.length')).toBe(1);
    expect(await toldKinds(page, 'seen')).toEqual(['waiting']);
    expect(await toldKinds(page, 'say')).toEqual([]);
  } finally {
    await noClaude(page);
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

test.describe('What Nova AI tells you, by event (app)', { tag: ['@app', '@novasurface', '@cockpit'] }, () => {
  test.describe.configure({ mode: 'serial' });
  for (const [name, body] of [...bodies, ...appBodies]) test(name, async ({ app }) => body(app.page, app.consoleErrors));

  test('a real CI and deploy change through remote status: Nothing says nothing, Speak goes through Rust nova_say', async ({ app, sandbox }) => {
    const { page } = app;
    await ready(page);
    await reset(page);
    const alpha = path.join(sandbox, 'alpha');
    const fixture = (ci: string, deploy: string | null) =>
      fs.writeFileSync(path.join(sandbox, 'remote.json'), JSON.stringify([
        { top: alpha, ci: { state: ci, summary: 'x', detail: '', note: '', url: 'https://github.com/demo/alpha/actions/runs/7', at: Date.now() },
          deploy: deploy ? { state: deploy, summary: 'y', url: 'https://app.netlify.com/sites/alpha/deploys', at: Date.now() } : null, prs: [], release: null, at: 0 },
      ]));
    const rust = (re: RegExp) => logFiles(sandboxLogs(sandbox)).flatMap((f) => fs.readFileSync(f, 'utf8').split('\n')).filter((l) => re.test(l));
    try {
      await expect(page.locator(sideRow(alpha))).toBeVisible({ timeout: 20_000 });
      await spy(page);
      const poll = async () => {
        await js(page, 'rmPoll(true).then(()=>true)');
        await settled(page);
      };
      // the first read seeds
      fixture('running', 'running');
      await poll();
      expect(await js<number>(page, "DG.ev.filter(e=>e.src==='remote').length")).toBe(0);
      // CI and deploys set to Nothing (the default): both land in the ring, no chime, no line, nothing said
      await js(page, 'log.flush().then(()=>true)');
      const before = rust(/nova say/).length;
      fixture('ok', 'fail');
      await poll();
      expect(await js<string[]>(page, "DG.ev.filter(e=>e.src==='remote').map(e=>e.k+':'+e.ok)")).toEqual(['deploy:false', 'ci:true']);
      expect(await chimes(page)).toBe(0);
      expect(await lineOn(page)).toBe(false);
      expect(await toldKinds(page, 'say')).toEqual([]);
      // set to Speak: the chime, the line, and both said through the real nova_say (sandbox mode answers said)
      await js(page, "SET.novaTellCi='speak';true");
      fixture('fail', 'ok');
      await poll();
      await expect.poll(async () => (await toldKinds(page, 'say')).sort(), { timeout: 15_000 }).toEqual(['ci_fail', 'deploy_ok']);
      expect(await chimes(page)).toBe(1);
      expect(await lineText(page)).toBe('2 CI and deploy changes');
      await expect.poll(async () => {
        await js(page, 'log.flush().then(()=>true)');
        return rust(/nova say/).slice(before).map((l) => (/kind="?(\w+)/.exec(l)?.[1] ?? '') + ':' + (/outcome="?(\w+)/.exec(l)?.[1] ?? '')).sort();
      }, { timeout: 15_000 }).toEqual(['ci_fail:said', 'deploy_ok:said']);
      // the project's name never reaches the log
      expect(rust(/nova say|told/).join('\n')).not.toContain('alpha');
    } finally {
      try { fs.rmSync(path.join(sandbox, 'remote.json')); } catch { /* gone */ }
      await reset(page);
    }
    expect(app.consoleErrors).toEqual([]);
  });
});

test.describe('What Nova AI tells you, by event (demo)', { tag: ['@demo', '@novasurface', '@cockpit'] }, () => {
  for (const [name, body] of bodies) test(name, async ({ preview }) => body(preview.page, preview.consoleErrors));
});
