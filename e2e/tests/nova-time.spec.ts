import type { Page } from '@playwright/test';
import { expect, test, typeText } from '../fixtures';

/**
 * Nova AI's time (round 66 D; spec docs/superpowers/specs/2026-12-10-nova-visual-surface-design.md, "Time"): the kind
 * 'time' of Nova AI's surface. The chip is the timer (a ring and the lead timer's mm:ss, dimmed while paused, the due
 * dot); its card lists every timer and reminder. Nova AI changes it through show {kind:'time', args} (minutes and label,
 * remind with at or in_minutes, item with set, or a read whose rows come back only inside an untrusted block); the user
 * through the card (+1, start or pause, remove, Snooze 10 min, Done, and the add field with Enter, nova.cardadd). Kept
 * in canvas-terminal-nova-time; a broken value starts empty (Review Focus 4). Due: the dot, the chime (nsChime, spied),
 * a Windows notification while Nova is out of focus in the app (sandbox mode answers false), a toast in the demo; once
 * per item. Time that jumps (Review Focus 2): the tests move the clock with NS.skew and call timeCatchUp / timeLoad
 * instead of waiting. Every test runs in the app and the demo.
 */

type Body = (page: Page, errors: string[]) => Promise<void>;
const bodies: [string, Body][] = [];
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;

async function ready(page: Page) {
  await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI&&NOVA.ready&&typeof timeAct==="function"&&!!NS_KINDS.time'), { timeout: 30_000 }).toBe(true);
}
/** Nothing kept, the chip and card gone, the clock back to now, the spies and the focus put back. */
async function reset(page: Page) {
  await js(page, `(()=>{NS.skew=0;TIME=TIME_DEF();timeSave();timeArm();closeMenu(true);
    if(window.__nc){nsChime=window.__nc;delete window.__nc;}
    if(window.__on){desktop.nova.notify=window.__on;delete window.__on;}
    if(Object.hasOwn(document,'hasFocus'))delete document.hasFocus;
    SET.novaChime=true;SET.novaDnd=false;SET.novaQuiet=false;SET.notify=true;SET.notifyText=false;delete SET.novaTellTime;
    DG.q.length=0;clearTimeout(DG.qT);DG.qT=0;
    if(window.__cue0){desktop.nova.novaCue=window.__cue0;delete window.__cue0;}
    if(window.__say0){desktop.nova.novaSay=window.__say0;delete window.__say0;}
    if(window.__inTalk){NOVA.live=false;NOVA.state='resting';NOVA.heardAt=0;NOVA.wakeWait=false;NOVA.lang=__inTalk.lang;delete window.__inTalk;}
    const c=NS.chips.get('time');c?.card?.remove();c?.btn.remove();NS.chips.delete('time');if(NS.el)nsRender();return true;})()`);
}
/** Counts the chime instead of playing it (window.__ch). */
const spyChime = (page: Page) => js(page, 'window.__ch=0;if(!window.__nc)window.__nc=nsChime;nsChime=()=>{window.__ch++};true');
type Answer = { ok?: boolean; said?: string; plan?: string; error?: string; choices?: string[] };
const show = (page: Page, args?: object, open = false) =>
  js<Answer>(page, `novaRunTool('show',${JSON.stringify({ kind: 'time', ...(args ? { args: JSON.stringify(args) } : {}), ...(open ? { open: true } : {}) })})`);
/** A Monday at 10:00 on the surface's clock (2026-12-07). */
const monday = (page: Page) => js(page, 'NS.skew=new Date(2026,11,7,10,0).getTime()-Date.now();true');
const CARD = '.ns-card[data-kind=time]';
const CHIP = '.ns-chip[data-kind=time]';
const toastText = (page: Page) => js<string>(page, "document.querySelector('#toast')?.classList.contains('on')?document.querySelector('#toast').textContent:''");
const dueLogs = (page: Page, t0: number) => js<number>(page, `log.entries().filter(e=>e.t>=${t0}&&e.area==='nova'&&e.msg==='due').length`);
const menuItem = (page: Page, nm: string) =>
  page.locator('.menu.on .mi').filter({ has: page.locator('.nm', { hasText: new RegExp(`^${nm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) }) });

bodies.push(['a timer by voice: the chip is the timer', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    const r = await show(page, { minutes: 8, label: 'pasta' });
    const end = await js<number>(page, 'TIME.timers[0].end');
    const hm = await js<string>(page, `timeHm(${end})`);
    expect(r.said).toMatch(new RegExp(`^8 minutes, pasta\\. Ends ${hm}( tomorrow)?\\.$`));
    expect(await js<any>(page, 'store.get(TIME_KEY).timers[0]')).toMatchObject({ label: 'pasta', total: 480, up: false, nova: true });
    // the chip: mm:ss in mono and a ring; not asked to see it, so the card stays closed
    const chip = page.locator(CHIP);
    await expect(chip).toHaveCount(1);
    await expect(page.locator(CARD)).toHaveCount(0);
    await expect.poll(() => js<string>(page, `document.querySelector('${CHIP} .ns-l').textContent`)).toMatch(/^0(8:00|7:5\d)$/);
    expect(await js<boolean>(page, `document.querySelector('${CHIP} .ns-l').classList.contains('mono')`)).toBe(true);
    expect(await js<boolean>(page, `/monospace|Cascadia|Consolas|Mono|Code/i.test(getComputedStyle(document.querySelector('${CHIP} .ns-l')).fontFamily)`)).toBe(true);
    expect(await js<number>(page, `document.querySelectorAll('${CHIP} .ns-i .rg .pg').length`)).toBe(1);
    // the tip (and aria-label, which see_app reads to Nova AI) holds mm:ss and counts only, never the label
    const tip = await js<string>(page, `document.querySelector('${CHIP}').getAttribute('aria-label')`);
    expect(tip).toMatch(/^Timer, 0[78]:\d\d left$/);
    expect(tip).not.toContain('pasta');
    // pause: the label dims (paused), resume runs it again, +1 adds a minute
    expect((await show(page, { item: 'pasta', set: 'pause' })).said).toBe('Paused.');
    await expect(chip).toHaveClass(/\bpaused\b/);
    const orange = await js<string>(page, "(()=>{const e=document.createElement('i');e.style.color='var(--orange)';document.body.append(e);const c=getComputedStyle(e).color;e.remove();return c;})()");
    expect(await js<string>(page, `getComputedStyle(document.querySelector('${CHIP} .ns-l')).color`)).not.toBe(orange);
    expect(await js<string>(page, `document.querySelector('${CHIP}').getAttribute('aria-label')`)).toMatch(/^Timer paused, 0[78]:\d\d left$/);
    expect((await show(page, { item: '1', set: 'resume' })).said).toBe('Going again.');
    await expect(chip).not.toHaveClass(/\bpaused\b/);
    expect((await show(page, { item: '1', set: 'add_minute' })).said).toBe('One more minute.');
    expect(await js<number>(page, 'TIME.timers[0].total')).toBeGreaterThanOrEqual(539);
    expect((await show(page, { minutes: 1, label: 'egg' })).said).toMatch(/^One minute, egg\. Ends \d\d:\d\d( tomorrow)?\.$/);
    // the badge counts the others; the chip still holds no label
    await expect.poll(() => js<string>(page, `document.querySelector('${CHIP} .ns-tm-n').textContent`)).toBe('1');
    expect(await js<string>(page, `document.querySelector('${CHIP}').getAttribute('aria-label')`)).toMatch(/^Timer, 0[01]:\d\d left\. 1 more$/);
    expect(await js<boolean>(page, "/pasta|egg/.test(log.text())")).toBe(false);
  } finally {
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['the same timer asked twice in a row is one timer', async (page) => {
  await ready(page);
  await reset(page);
  try {
    await show(page, { minutes: 10 });
    const again = await show(page, { minutes: 10 }, true);
    expect(again.said).toMatch(/^That timer is already running, (10:00|9:\d\d) left\. For a second one of the same length, give it its own label\.$/);
    expect(await js<number>(page, 'TIME.timers.length')).toBe(1);
    // another length, another label, and the same one half a minute later are new timers
    await show(page, { minutes: 5 });
    await show(page, { minutes: 10, label: 'tea' });
    await js(page, 'NS.skew+=31e3;true');
    await show(page, { minutes: 10 });
    expect(await js<number>(page, 'TIME.timers.length')).toBe(4);
  } finally {
    await reset(page);
  }
}]);

bodies.push(['a reminder by voice says the absolute time back', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    await monday(page);
    expect((await show(page, { remind: 'Call Dana', at: '2026-12-07T14:30' })).said).toBe('I will remind you at 14:30 today.');
    expect((await show(page, { remind: 'Water the plants', at: '2026-12-08T09:00' })).said).toBe('I will remind you at 09:00 tomorrow.');
    expect((await show(page, { remind: 'Pay rent', at: '2026-12-11T09:00' })).said).toBe('I will remind you at 09:00 on Friday 11 December.');
    expect((await show(page, { remind: 'Stretch', in_minutes: 30 })).said).toBe('I will remind you at 10:30 today.');
    expect(await js<string[]>(page, 'TIME.rem.map(r=>r.st)')).toEqual(['later', 'later', 'later', 'later']);
    // only reminders: the chip says Time, its tip has no reminder text
    await expect.poll(() => js<string>(page, `document.querySelector('${CHIP} .ns-l').textContent`)).toBe('Time');
    expect(await js<string>(page, `document.querySelector('${CHIP}').getAttribute('aria-label')`)).toBe('Timers and reminders');
    // a read: counts to say, the rows only inside the untrusted block
    const r = await show(page);
    const note = await js<string>(page, 'NOVA_UNTRUSTED_NOTE');
    expect(r.said).toBe(`0 running, 0 due. ${note}`);
    expect(r.plan!.startsWith('<untrusted what="time">')).toBe(true);
    expect(r.plan!.endsWith('\n</untrusted>')).toBe(true);
    expect(r.plan!.split('\n').filter((l) => /^\d+\. /.test(l))).toEqual(
      ['1. Stretch at 10:30', '2. Call Dana at 14:30', '3. Water the plants, Tomorrow 09:00', '4. Pay rent, Friday 09:00']);
    expect(await js<boolean>(page, "/Dana|plants|rent|Stretch/.test(log.text())")).toBe(false);
  } finally {
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['a past time is refused', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    await monday(page);
    expect((await show(page, { remind: 'Too late', at: '2026-12-07T09:00' })).error).toBe('time: that time has passed.');
    expect((await show(page, { remind: 'Bad', at: 'Friday' })).error).toBe('time: at must be like 2026-12-12T14:30.');
    expect((await show(page, { remind: 'Nothing' })).error).toBe('time: a reminder needs at (YYYY-MM-DDTHH:MM) or in_minutes.');
    expect((await show(page, { minutes: 2000 })).error).toContain('minutes');
    expect(await js<number>(page, 'TIME.rem.length+TIME.timers.length')).toBe(0);
    // a refused call shows nothing: no card, no gold dot on the Time chip (always in the dock)
    expect(await js<boolean>(page, "!NS.chips.get('time')?.card&&!NS.chips.get('time')?.btn.classList.contains('new')")).toBe(true);
  } finally {
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['due: the dot, the chime, one notification, once', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    await spyChime(page);
    // Nova out of focus; in the app the notification goes to Rust (sandbox mode answers false)
    await js(page, `window.__nt=[];if(IN_TAURI){window.__on=desktop.nova.notify;desktop.nova.notify=(k,t,b,c)=>{__nt.push(k+':'+t);return window.__on(k,t,b,c).then(v=>{__nt.push('shown:'+v);return v;});};}
      document.hasFocus=()=>false;true`);
    expect((await show(page, { remind: 'Stand-up', in_minutes: 1 })).ok).toBe(true);
    const t0 = await js<number>(page, 'Date.now()');
    await js(page, 'NS.skew=61000;timeCatchUp(false);timeCatchUp(false);true');
    expect(await js<string>(page, 'TIME.rem[0].st')).toBe('due');
    expect(await js<number>(page, 'window.__ch')).toBe(1);
    expect(await dueLogs(page, t0)).toBe(1);
    await expect(page.locator(`${CHIP} .dot.due`)).toHaveCount(1);
    expect(await js<string>(page, 'store.get(TIME_KEY).rem[0].st')).toBe('due');
    if (await js<boolean>(page, 'IN_TAURI')) {
      await expect.poll(() => js<string[]>(page, 'window.__nt')).toEqual(['reminder:Reminder', 'shown:false']);
    } else {
      await expect.poll(() => toastText(page)).toBe('Reminder: Stand-up');
    }
    // a focus or a visibility change later finds nothing new
    await js(page, "dispatchEvent(new Event('focus'));timeCatchUp(false);true");
    expect(await js<number>(page, 'window.__ch')).toBe(1);
    expect(await dueLogs(page, t0)).toBe(1);
    // the log has the kind and how late, never the text
    expect(await js<boolean>(page, "/Stand-up/.test(log.text())")).toBe(false);
  } finally {
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['missed while closed', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    await spyChime(page);
    // as Nova left it: one reminder 20 minutes late (missed, no chime) and one 5 minutes late (due, one chime)
    const now = await js<number>(page, 'nsClock()');
    const old = now - 20 * 60e3, fresh = now - 5 * 60e3;
    await js(page, `store.set(TIME_KEY,{timers:[],rem:[{id:'r1',text:'Old one',at:${old},st:'later'},{id:'r2',text:'New one',at:${fresh},st:'later'}],seq:2});timeLoad();true`);
    expect(await js<string[]>(page, 'TIME.rem.map(r=>r.id+":"+r.st)')).toEqual(['r1:missed', 'r2:due']);
    expect(await js<number>(page, 'window.__ch')).toBe(1);
    await js(page, "nsOpen('time');true");
    const rows = page.locator(`${CARD} .ns-tm-r`);
    await expect(rows).toHaveCount(2);
    const when = await js<string>(page, `timeWhen(${old})`);
    await expect(rows.nth(0).locator('small')).toHaveText(`Missed, ${when}`);
    await expect(rows.nth(1).locator('small')).toHaveText(`Due now, ${await js<string>(page, `timeWhen(${fresh})`)}`);
    await expect(rows.nth(1)).toHaveClass(/\bhot\b/);
    // loading again changes nothing and chimes nothing
    await js(page, 'timeLoad();true');
    expect(await js<number>(page, 'window.__ch')).toBe(1);
    // a timer that ended 20 minutes ago is missed (kept with when it ended), quietly; one that ends later keeps its end time
    await js(page, `store.set(TIME_KEY,{timers:[{id:'t1',label:'a',total:60,end:${old},left:60,up:false},{id:'t2',label:'b',total:600,end:${now + 300e3},left:600,up:false}],rem:[],seq:2});timeLoad();true`);
    expect(await js<any>(page, 'TIME.timers.map(t=>[t.id,t.up,t.end,!!t.miss])')).toEqual([['t1', true, null, true], ['t2', false, now + 300e3, false]]);
    expect(await js<boolean>(page, `Math.abs(TIME.timers[0].at-${old})<5000`)).toBe(true);
    expect(await js<any>(page, 'store.get(TIME_KEY).timers[0]')).toMatchObject({ id: 't1', up: true, miss: true });
    expect(await js<number>(page, 'window.__ch')).toBe(1);
    expect(await js<number>(page, 'timeDueN()')).toBe(0);
  } finally {
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['Snooze 10 min and Done on a due reminder', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    await spyChime(page);
    await show(page, { remind: 'Stand-up', in_minutes: 1 }, true);
    await js(page, 'NS.skew=61000;timeCatchUp(false);true');
    const row = page.locator(`${CARD} .ns-tm-r`).first();
    await expect(row).toHaveClass(/\bhot\b/);
    await expect(page.locator(`${CARD} .ns-tm-h em.hot`)).toHaveText('1 due now');
    const snooze = row.locator('[data-tm=snooze]');
    await expect(snooze).toHaveText('Snooze 10 min');
    await expect(snooze).toHaveAttribute('aria-label', 'Snooze reminder 1 for 10 minutes');
    await snooze.click();
    expect(await js<string>(page, 'TIME.rem[0].st')).toBe('later');
    expect(await js<number>(page, 'Math.round((TIME.rem[0].at-nsClock())/60e3)')).toBe(10);
    // the moment, then Nova AI's mark
    await expect(page.locator(`${CARD} .ns-tm-r small`)).toHaveText(`${await js<string>(page, 'timeWhen(TIME.rem[0].at)')}From Nova AI`);
    // it comes due again after the snooze, with its chime
    await js(page, 'NS.skew+=11*60e3;timeCatchUp(false);true');
    expect(await js<string>(page, 'TIME.rem[0].st')).toBe('due');
    expect(await js<number>(page, 'window.__ch')).toBe(2);
    // by voice, another length
    expect((await show(page, { item: '1', set: 'snooze', minutes: 30 })).said).toBe(`Snoozed to ${await js<string>(page, 'timeHm(TIME.rem[0].at)')}.`);
    await js(page, 'NS.skew+=31*60e3;timeCatchUp(false);true');
    await page.locator(`${CARD} .ns-tm-r [data-tm=done]`).click();
    expect(await js<string>(page, 'TIME.rem[0].st')).toBe('done');
    await expect(page.locator(`${CARD} .ns-tm-rl .ns-tm-empty`)).toHaveText('Nothing waiting.');
    await expect(page.locator(`${CARD} .ns-tm-dn`)).toHaveText('1 done today');
    await expect(page.locator(`${CHIP} .dot.due`)).toHaveCount(0);
  } finally {
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['+1, pause and remove on a timer', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    await show(page, { minutes: 5, label: 'tea' }, true);
    const row = page.locator(`${CARD} .ns-tm-t`).first();
    await expect(row).toHaveClass(/\brun\b/);
    await expect(row.locator('small')).toContainText('Running');
    await expect(row.locator('.ns-pd-from')).toHaveText('From Nova AI');
    await row.locator('[data-tm=plus]').click();
    // a minute more left; the ring's whole is never less than what is left (it may have ticked a second already)
    const [total, left] = await js<[number, number]>(page, '[TIME.timers[0].total,timeLeft(TIME.timers[0])]');
    expect(total).toBeGreaterThan(355);
    expect(total).toBeLessThanOrEqual(360);
    expect(total).toBeGreaterThanOrEqual(left);
    expect(await js<number>(page, 'timeLeft(TIME.timers[0])')).toBeGreaterThan(355);
    await row.locator('[data-tm=run]').click();
    expect(await js<boolean>(page, 'timeRuns(TIME.timers[0])')).toBe(false);
    await expect(page.locator(`${CARD} .ns-tm-t`).first()).not.toHaveClass(/\brun\b/);
    await expect(page.locator(`${CARD} .ns-tm-t [data-tm=run]`)).toHaveAttribute('aria-label', 'Start timer 1');
    await expect(page.locator(`${CARD} .ns-tm-t small`)).toContainText('Paused');
    await expect(page.locator(CARD)).toHaveAttribute('aria-label', 'Time, Nothing running');
    // up: the row says so and its button runs it again
    await page.locator(`${CARD} .ns-tm-t [data-tm=run]`).click();
    await js(page, 'NS.skew=400e3;timeCatchUp(false);true');
    await expect(page.locator(`${CARD} .ns-tm-t`)).toHaveClass(/\bend\b/);
    await expect(page.locator(`${CARD} .ns-tm-t small`)).toContainText('Time is up');
    await expect(page.locator(`${CARD} .ns-tm-t [data-tm=run]`)).toHaveAttribute('aria-label', 'Again: timer 1');
    await page.locator(`${CARD} .ns-tm-t [data-tm=del]`).click();
    expect(await js<number>(page, 'TIME.timers.length')).toBe(0);
    await expect(page.locator(`${CARD} .ns-tm-tl .ns-tm-empty`)).toHaveText('No timers. Say "timer 10 minutes".');
  } finally {
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['the add field parses "10 min tea" and "14:00 call Dana"', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    await monday(page);
    // the parser alone
    expect(await js<any>(page, "timeParse('10 min tea')")).toEqual({ timer: { minutes: 10, label: 'tea' } });
    expect(await js<any>(page, "timeParse('25 minutes')")).toEqual({ timer: { minutes: 25, label: 'Timer' } });
    expect(await js<any>(page, "timeParse('stretch')")).toEqual({ timer: { minutes: 5, label: 'stretch' } });
    expect(await js<boolean>(page, "timeParse('14:00 call Dana').remind.at===new Date(2026,11,7,14,0).getTime()")).toBe(true);
    expect(await js<boolean>(page, "timeParse('09:00 stand-up').remind.at===new Date(2026,11,8,9,0).getTime()")).toBe(true);
    expect((await show(page, undefined, true)).said).toBe('No timers or reminders.');
    const input = page.locator(`${CARD} .ns-add input`);
    await expect(input).toHaveAttribute('data-key', 'nova.cardadd');
    await expect(input).toHaveAttribute('aria-label', 'Add a timer or a reminder');
    await expect(input).toHaveAttribute('placeholder', '10 min tea, or 14:00 call Dana');
    await input.focus();
    await typeText(page, '10 min tea');
    await page.keyboard.press('Enter');
    await expect.poll(() => js<number>(page, 'TIME.timers.length')).toBe(1);
    expect(await js<any>(page, 'TIME.timers[0]')).toMatchObject({ label: 'tea', total: 600, nova: false, up: false });
    await expect(input).toHaveValue('');
    expect(await js<boolean>(page, `document.activeElement===document.querySelector('${CARD} .ns-add input')`)).toBe(true);
    await typeText(page, '14:00 call Dana');
    await page.keyboard.press('Enter');
    await expect.poll(() => js<number>(page, 'TIME.rem.length')).toBe(1);
    expect(await js<any>(page, 'TIME.rem[0]')).toMatchObject({ text: 'call Dana', st: 'later', nova: false });
    expect(await js<boolean>(page, 'TIME.rem[0].at===new Date(2026,11,7,14,0).getTime()')).toBe(true);
    await expect(page.locator(`${CARD} .ns-tm-r small`)).toHaveText('14:00');
    await expect(page.locator(`${CARD} .ns-tm-t .ns-tm-m b`)).toHaveText('tea');
  } finally {
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['the time card cannot be closed while it holds something; empty, its Close closes the card and the chip stays', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    await show(page, { minutes: 3 }, true);
    const x = page.locator(`${CARD} .ns-tools .x`);
    await expect(x).toHaveAttribute('aria-label', 'Back to the dock');
    await x.click();
    await expect(page.locator(CARD)).toHaveCount(0);
    await expect(page.locator(CHIP)).toHaveCount(1);
    expect((await show(page, { item: '1', set: 'cancel' })).said).toBe('Cancelled.');
    await js(page, "nsOpen('time');true");
    await expect(page.locator(`${CARD} .ns-tools .x`)).toHaveAttribute('aria-label', 'Close');
    await page.locator(`${CARD} .ns-tools .x`).click();
    // the Time chip is always in the dock (the user, 2026-12-14): Close only closes the card
    await expect(page.locator(CARD)).toHaveCount(0);
    await expect(page.locator(CHIP)).toHaveCount(1);
  } finally {
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(["the chime item left Nova AI's menu; the Settings switch does it", async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    await spyChime(page);
    // ruling 8: the chime moved to Settings > Nova AI
    await js(page, "novaMenu(200,200,'btn');true");
    await expect(page.locator('.menu.on')).toHaveCount(1);
    await expect(menuItem(page, 'Chime for timers and reminders')).toHaveCount(0);
    await js(page, 'closeMenu(true);true');
    // the Settings switch is a draft; Apply turns the chime off and keeps it
    await js(page, "closePrefs(true);NOVA.edit={};openPrefs();pfShow('nova',false);novaFoldGo('tell');true");
    await page.locator('.prefs [data-sw=novaChime]').click();
    expect(await js<boolean>(page, 'SET.novaChime')).toBe(true);
    await page.locator('.prefs [data-act=nova-apply]').click();
    await expect.poll(() => js<boolean>(page, 'SET.novaChime')).toBe(false);
    expect(await js<boolean>(page, "store.get('canvas-terminal-settings').novaChime")).toBe(false);
    await js(page, 'closePrefs(true);true');
    await show(page, { remind: 'Quiet one', in_minutes: 1 });
    await js(page, 'NS.skew=61000;timeCatchUp(false);true');
    expect(await js<string>(page, 'TIME.rem[0].st')).toBe('due');
    expect(await js<number>(page, 'window.__ch')).toBe(0);
  } finally {
    await js(page, "novaDiscard();closePrefs(true);SET.novaChime=true;store.set('canvas-terminal-settings',SET);true");
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(["do not disturb also silences the time card's chime", async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    await spyChime(page);
    await js(page, 'SET.novaDnd=true;true');
    await show(page, { remind: 'Hush', in_minutes: 1 });
    await js(page, 'NS.skew=61000;timeCatchUp(false);true');
    // due as always: the chip and its dot stay, only the chime is held
    expect(await js<string>(page, 'TIME.rem[0].st')).toBe('due');
    await expect(page.locator(CHIP)).toHaveCount(1);
    expect(await js<number>(page, 'window.__ch')).toBe(0);
    // with it off the next one chimes
    await js(page, 'SET.novaDnd=false;true');
    await show(page, { remind: 'Loud', in_minutes: 1 });
    await js(page, 'NS.skew+=61000;timeCatchUp(false);true');
    expect(await js<number>(page, 'window.__ch')).toBe(1);
  } finally {
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['timers and reminders set to Nothing keep the card and the dot, with no chime and no voice; Chime only chimes', async (page, errors) => {
  // round 70 A (the user, 2026-12-13): Timers and reminders has its own choice, Speak by default (as before)
  await ready(page);
  await reset(page);
  try {
    expect(await js<string>(page, "dgTellMode('time')")).toBe('speak');
    await spyChime(page);
    await js(page, "SET.novaTellTime='off';window.__dq=[];window.__dq0=dgQueue;dgQueue=x=>{const r=window.__dq0(x);__dq.push([x.kind,r?r.route:null]);return r;};true");
    await show(page, { remind: 'Hush', in_minutes: 1 });
    await js(page, 'NS.skew=61000;timeCatchUp(false);true');
    expect(await js<string>(page, 'TIME.rem[0].st')).toBe('due');
    await expect(page.locator(CHIP)).toHaveCount(1);
    expect(await js<number>(page, 'window.__ch')).toBe(0);
    expect(await js<any[]>(page, '__dq')).toEqual([['reminder', null]]);
    expect(await js<number>(page, 'DG.q.length')).toBe(0);
    // Chime: the chime, and outside a talk nothing is said
    await js(page, "SET.novaTellTime='chime';__dq.length=0;true");
    await show(page, { remind: 'Ding', in_minutes: 1 });
    await js(page, 'NS.skew+=61000;timeCatchUp(false);true');
    expect(await js<number>(page, 'window.__ch')).toBe(1);
    expect(await js<any[]>(page, '__dq')).toEqual([['reminder', null]]);
  } finally {
    await js(page, 'if(window.__dq0){dgQueue=window.__dq0;delete window.__dq0;}true');
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['a broken saved time starts empty', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    const bad = ['[]', '42', '"time"', '{"timers":"x","rem":[]}', '{"timers":[],"rem":{}}',
      '{"timers":[{"id":1,"label":"x","total":60,"end":null,"left":60,"up":false}],"rem":[]}',
      '{"timers":[],"rem":[{"id":"r1","text":"x","at":"soon","st":"later"}]}',
      '{"timers":[{"id":"t1","label":"x","total":null,"end":null,"left":60,"up":false}],"rem":[]}'];
    // the calls themselves: the log's flood guard folds a second "nova surface" line within 2 s (page start logs one)
    await js(page, "window.__ri=[];window.__li=log.info;log.info=(a,m,d)=>{window.__ri.push({a,m,d});return window.__li(a,m,d);};true");
    for (const b of bad) {
      await js(page, `localStorage.setItem(TIME_KEY,${JSON.stringify(b)});TIME={timers:[{id:'z'}],rem:[],seq:0};timeLoad();true`);
      expect(await js<number>(page, 'TIME.timers.length+TIME.rem.length'), b).toBe(0);
    }
    expect(await js<number>(page, "window.__ri.filter(e=>e.a==='nova'&&e.m==='surface'&&e.d?.what==='reset store'&&e.d?.kind==='time').length")).toBe(bad.length);
    await js(page, 'log.info=window.__li;delete window.__li;delete window.__ri;true');
    // a good timer beside a broken reminder stays; the next id is new
    const end = await js<number>(page, 'nsClock()+600e3');
    await js(page, `store.set(TIME_KEY,{timers:[{id:'t3',label:'keep',total:600,end:${end},left:600,up:false,nova:true}],rem:[{id:'r4',text:5,at:1,st:'later'}],seq:3});timeLoad();true`);
    expect(await js<any>(page, 'TIME')).toMatchObject({ timers: [{ id: 't3', label: 'keep', end, up: false, nova: true }], rem: [] });
    await show(page, { remind: 'new', in_minutes: 5 });
    expect(await js<string>(page, 'TIME.rem[0].id')).toBe('r4');
  } finally {
    await js(page, 'if(window.__li){log.info=window.__li;delete window.__li;delete window.__ri;}true');
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['due with Notifications off: no Windows notification, the chime and the dot still', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    await spyChime(page);
    await js(page, `window.__nt=[];if(IN_TAURI){window.__on=desktop.nova.notify;desktop.nova.notify=(k,t,b,c)=>{__nt.push(k);return window.__on(k,t,b,c);};}
      document.hasFocus=()=>false;SET.notify=false;true`);
    await show(page, { remind: 'Quiet', in_minutes: 1 });
    await js(page, 'NS.skew=61000;timeCatchUp(false);true');
    expect(await js<string>(page, 'TIME.rem[0].st')).toBe('due');
    expect(await js<number>(page, 'window.__ch')).toBe(1);
    await expect(page.locator(`${CHIP} .dot.due`)).toHaveCount(1);
    // give a wrongly sent notification time to show up
    await page.waitForTimeout(300);
    expect(await js<string[]>(page, 'window.__nt')).toEqual([]);
  } finally {
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(["the notification names a timer or reminder only with Show the message", async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    await spyChime(page);
    await js(page, `window.__nt=[];if(IN_TAURI){window.__on=desktop.nova.notify;desktop.nova.notify=(k,t,b,c)=>{__nt.push([k,t,b]);return window.__on(k,t,b,c);};}
      document.hasFocus=()=>false;true`);
    const app = await js<boolean>(page, 'IN_TAURI');
    await show(page, { remind: 'Call Dana', in_minutes: 1 });
    await js(page, 'NS.skew=61000;timeCatchUp(false);true');
    if (app) await expect.poll(() => js<string[][]>(page, 'window.__nt')).toEqual([['reminder', 'Reminder', '']]);
    else await expect.poll(() => toastText(page)).toBe('Reminder: Call Dana');
    // Settings > General > Show the message on: the text goes too
    await js(page, 'SET.notifyText=true;NS.skew=0;true');
    await show(page, { minutes: 1, label: 'Tea' });
    await js(page, 'NS.skew=61000;timeCatchUp(false);true');
    if (app) await expect.poll(() => js<string[][]>(page, 'window.__nt.slice(1)')).toEqual([['timer', 'Time is up', 'Tea']]);
    else await expect.poll(() => toastText(page)).toBe('Time is up: Tea');
  } finally {
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['what comes due together chimes and notifies once', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    await spyChime(page);
    await js(page, `window.__nt=[];if(IN_TAURI){window.__on=desktop.nova.notify;desktop.nova.notify=(k,t,b,c)=>{__nt.push([k,t,b]);return window.__on(k,t,b,c);};}
      document.hasFocus=()=>false;true`);
    await show(page, { remind: 'One', in_minutes: 1 });
    await show(page, { remind: 'Two', in_minutes: 2 });
    await show(page, { minutes: 1.5, label: 'Tea' });
    // the calls themselves: the log's flood guard folds a second "nova due" line within 2 s (an earlier test's)
    await js(page, "window.__dl=[];window.__li=log.info;log.info=(a,m,d)=>{if(a==='nova'&&m==='due')__dl.push(d);return window.__li(a,m,d);};true");
    // asleep past all three: one catch-up finds them together
    await js(page, 'NS.skew=150e3;timeCatchUp(false);timeCatchUp(false);true');
    expect(await js<string[]>(page, 'TIME.rem.map(r=>r.st)')).toEqual(['due', 'due']);
    expect(await js<boolean>(page, 'TIME.timers[0].up')).toBe(true);
    // each fires once (marked fired, the dot), one chime, one due line, one notification or toast
    expect(await js<boolean>(page, '[...TIME.rem,...TIME.timers].every(x=>TIME_FIRED.has(x))')).toBe(true);
    expect(await js<number[]>(page, 'window.__dl.map(d=>d.n)')).toEqual([3]);
    expect(await js<number>(page, 'timeDueN()')).toBe(3);
    await expect(page.locator(`${CHIP} .dot.due`)).toHaveCount(1);
    expect(await js<number>(page, 'window.__ch')).toBe(1);
    if (await js<boolean>(page, 'IN_TAURI')) {
      await expect.poll(() => js<string[][]>(page, 'window.__nt')).toEqual([['reminder', '3 timers and reminders due', '']]);
      await page.waitForTimeout(300);
      expect(await js<number>(page, 'window.__nt.length')).toBe(1);
    } else await expect.poll(() => toastText(page)).toBe('3 timers and reminders due: Tea · One · Two');
    // a later catch-up finds nothing new
    await js(page, "dispatchEvent(new Event('focus'));timeCatchUp(false);true");
    expect(await js<number>(page, 'window.__ch')).toBe(1);
    expect(await js<number>(page, 'window.__dl.length')).toBe(1);
  } finally {
    await js(page, 'if(window.__li){log.info=window.__li;delete window.__li;delete window.__dl;}true');
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['the keys stay on a timer control when the card repaints', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    await show(page, { minutes: 10, label: 'Tea' }, true);
    await show(page, { minutes: 20, label: 'Bread' });
    await expect(page.locator(`${CARD} .ns-tm-t`)).toHaveCount(2);
    const focused = () => js<string>(page, "(()=>{const a=document.activeElement;return (a?.closest('li')?.dataset.id??'none')+':'+(a?.dataset?.tm??a?.tagName)})()");
    // pause from the keys: the row is drawn again, its run button (now Start) has the keys
    await js(page, `(()=>{const b=document.querySelector('${CARD} li[data-id="'+TIME.timers[0].id+'"] [data-tm=run]');b.focus();b.click();return true;})()`);
    await expect.poll(() => js<boolean>(page, 'timeRuns(TIME.timers[0])')).toBe(false);
    await expect.poll(focused).toBe(`${await js<string>(page, 'TIME.timers[0].id')}:run`);
    // remove it: the keys go to the timer now in its place
    await js(page, `(()=>{const b=document.querySelector('${CARD} li[data-id="'+TIME.timers[0].id+'"] [data-tm=del]');b.focus();b.click();return true;})()`);
    await expect.poll(() => js<number>(page, 'TIME.timers.length')).toBe(1);
    await expect.poll(focused).toBe(`${await js<string>(page, 'TIME.timers[0].id')}:del`);
  } finally {
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

/** Nothing of the dock's or time's kept: reloads into a clean page. */
async function cleanReload(page: Page) {
  await js(page, "TIME=TIME_DEF();timeSave();clearTimeout(NS.saveT);NS.saveT=0;localStorage.removeItem(NS_KEY);localStorage.removeItem(TIME_KEY);true");
  await page.reload({ waitUntil: 'load' });
  await ready(page);
}

bodies.push(['a hidden dock stays hidden and in its order when a kept timer comes back at start', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    const end = await js<number>(page, 'Date.now()+600e3');
    await js(page, `clearTimeout(NS.saveT);NS.saveT=0;store.set(NS_KEY,{...NS_DEF(),hidden:true,order:['pad','time']});
      store.set(TIME_KEY,{timers:[{id:'t1',label:'kept',total:900,end:${end},left:900,up:false}],rem:[],seq:1});true`);
    await page.reload({ waitUntil: 'load' });
    await ready(page);
    await expect.poll(() => js<boolean>(page, "NS.chips.has('time')"), { timeout: 10_000 }).toBe(true);
    expect(await js<boolean>(page, 'NS.S.hidden')).toBe(true);
    // the other always-present chips (answer, news, digest) join the order; pad and time keep theirs
    expect(await js<string[]>(page, "NS.S.order.filter(k=>k==='pad'||k==='time')")).toEqual(['pad', 'time']);
    // the Nova AI hub: the right wing collapsed, no tab
    expect(await js<boolean>(page, "nsInHub()&&HUB.wingR.classList.contains('gone')&&[...HUB.wingR.children].every(e=>e===HUB.drift||!e.offsetWidth)")).toBe(true);
    expect(await js<string[]>(page, "store.get(NS_KEY).order.filter(k=>k==='pad'||k==='time')")).toEqual(['pad', 'time']);
    expect(await js<string>(page, 'TIME.timers[0].id')).toBe('t1');
  } finally {
    await cleanReload(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['a timer missed while closed stays missed across reloads', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    const old = await js<number>(page, 'Date.now()-20*60e3');
    await js(page, `store.set(TIME_KEY,{timers:[{id:'t1',label:'bread',total:600,end:${old},left:600,up:false}],rem:[],seq:1});true`);
    for (let k = 0; k < 2; k++) {
      const t0 = await js<number>(page, 'Date.now()');
      await page.reload({ waitUntil: 'load' });
      await ready(page);
      await expect.poll(() => js<boolean>(page, "NS.chips.has('time')"), { timeout: 10_000 }).toBe(true);
      expect(await js<any>(page, 'TIME.timers.map(t=>[t.up,!!t.miss])'), `load ${k + 1}`).toEqual([[true, true]]);
      // no chime and no notification: timeDue never ran, so no due line; no due dot, nothing counts as due
      expect(await js<number>(page, `log.entries().filter(e=>e.t>=${t0}&&e.area==='nova'&&e.msg==='due').length`)).toBe(0);
      expect(await js<number>(page, 'timeDueN()')).toBe(0);
      await expect(page.locator(`${CHIP} .dot.due`)).toHaveCount(0);
      await js(page, "nsOpen('time');true");
      await expect(page.locator(`${CARD} .ns-tm-t small`)).toHaveText(`Missed, ${await js<string>(page, `timeWhen(${old})`)}`);
      await expect(page.locator(CARD)).toHaveAttribute('aria-label', 'Time, Nothing running');
    }
    // running it again makes it a plain timer
    await page.locator(`${CARD} .ns-tm-t [data-tm=run]`).click();
    expect(await js<any>(page, '[TIME.timers[0].up,"miss" in TIME.timers[0],timeRuns(TIME.timers[0])]')).toEqual([false, false, true]);
  } finally {
    await cleanReload(page);
  }
  expect(errors).toEqual([]);
}]);

/* app only: the speak-up queue through the stubbed shims (plan slice 3, Task 6) */
const appBodies: [string, Body][] = [];
appBodies.push(['a due reminder is said in a talk and outside one', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    await spyChime(page);
    await monday(page);
    await js(page, `window.__cues=[];window.__says=[];window.__cue0=desktop.nova.novaCue;window.__say0=desktop.nova.novaSay;
      desktop.nova.novaCue=(k,names,n)=>{__cues.push([k,names,n]);return Promise.resolve('sent');};
      desktop.nova.novaSay=(k,names,n,l)=>{__says.push([k,names,n,l]);return Promise.resolve('said');};
      window.__inTalk={lang:NOVA.lang};NOVA.live=true;NOVA.state='listening';NOVA.heardAt=0;NOVA.wakeWait=false;NOVA.lang='en';true`);
    // in a talk: one cue with no names, the chime as before
    expect((await show(page, { remind: 'Stand-up', in_minutes: 1 })).ok).toBe(true);
    await js(page, 'NS.skew+=61000;timeCatchUp(false);true');
    await expect.poll(() => js<any[]>(page, '__cues')).toEqual([['reminder', [], 1]]);
    expect(await js<number>(page, 'window.__ch')).toBe(1);
    // with no talk: one said line; the text never goes
    await js(page, "NOVA.live=false;NOVA.state='resting';true");
    expect((await show(page, { minutes: 1, label: 'tea' })).ok).toBe(true);
    await js(page, 'NS.skew+=61000;timeCatchUp(false);true');
    await expect.poll(() => js<any[]>(page, '__says')).toEqual([['timer', [], 1, 'en']]);
    expect(JSON.stringify(await js<any[]>(page, '[__cues,__says]'))).not.toMatch(/Stand-up|tea/);
    // at start: a reminder 5 minutes late is said once, one 12 minutes late is due but not said
    await js(page, '__says.length=0;true');
    const now = await js<number>(page, 'nsClock()');
    await js(page, `store.set(TIME_KEY,{timers:[],rem:[{id:'r1',text:'Late',at:${now - 12 * 60e3},st:'later'},{id:'r2',text:'Fresh',at:${now - 5 * 60e3},st:'later'}],seq:2});timeLoad();true`);
    expect(await js<string[]>(page, 'TIME.rem.map(r=>r.id+":"+r.st)')).toEqual(['r1:due', 'r2:due']);
    await expect.poll(() => js<any[]>(page, '__says')).toEqual([['reminder', [], 1, 'en']]);
  } finally {
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

appBodies.push(['timers set to Chime are said in a talk only; Nothing is not said at all', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    await spyChime(page);
    await js(page, `window.__cues=[];window.__says=[];window.__cue0=desktop.nova.novaCue;window.__say0=desktop.nova.novaSay;
      desktop.nova.novaCue=(k,names,n)=>{__cues.push([k,names,n]);return Promise.resolve('sent');};
      desktop.nova.novaSay=(k,names,n,l)=>{__says.push([k,names,n,l]);return Promise.resolve('said');};
      window.__inTalk={lang:NOVA.lang};NOVA.live=true;NOVA.state='listening';NOVA.heardAt=0;NOVA.wakeWait=false;NOVA.lang='en';SET.novaTellTime='chime';true`);
    expect((await show(page, { minutes: 1, label: 'tea' })).ok).toBe(true);
    await js(page, 'NS.skew+=61000;timeCatchUp(false);true');
    await expect.poll(() => js<any[]>(page, '__cues')).toEqual([['timer', [], 1]]);
    // no talk: the chime only
    await js(page, "NOVA.live=false;NOVA.state='resting';true");
    expect((await show(page, { minutes: 1, label: 'tea' })).ok).toBe(true);
    await js(page, 'NS.skew+=61000;timeCatchUp(false);dgPump();true');
    expect(await js<number>(page, 'window.__ch')).toBe(2);
    expect(await js<any[]>(page, '__says')).toEqual([]);
    // Nothing: no cue even in a talk
    await js(page, "SET.novaTellTime='off';NOVA.live=true;NOVA.state='listening';__cues.length=0;true");
    expect((await show(page, { minutes: 1, label: 'tea' })).ok).toBe(true);
    await js(page, 'NS.skew+=61000;timeCatchUp(false);dgPump();true');
    expect(await js<any[]>(page, '__cues')).toEqual([]);
    expect(await js<number>(page, 'window.__ch')).toBe(2);
  } finally {
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

test.describe("Nova AI's time (app)", { tag: ['@app', '@novasurface'] }, () => {
  test.describe.configure({ mode: 'serial' });
  for (const [name, body] of [...bodies, ...appBodies]) test(name, async ({ app }) => body(app.page, app.consoleErrors));
});

test.describe("Nova AI's time (demo)", { tag: ['@demo', '@novasurface'] }, () => {
  for (const [name, body] of bodies) test(name, async ({ preview }) => body(preview.page, preview.consoleErrors));
});
