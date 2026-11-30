import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/**
 * "Finished" is only shown when it is: the Stop hook says so at once; the screen alone (which can read idle for a
 * moment in the middle of a turn) waits, and nothing is shown while the hooks say a turn is still open.
 */
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;

test.describe('the finished notification (demo)', { tag: ['@demo', '@cockpit'] }, () => {
  test('Stop shows it at once; the screen alone waits and gives way to more work; an open turn shows nothing', async ({ preview }) => {
    const { page } = preview;
    await expect.poll(() => js(page, `REPOS.size`), { timeout: 15_000 }).toBe(3);
    await js(page, `document.querySelector('.banner')?.remove()`);
    // a window out of sight is the one that notifies
    await js(page, `(t=>{t.el.classList.add('e2e-a');ckOf(t);minimize(t,true);CK.sent.length=0;SET.notify=true;})(openAgent(dfull('nebula-app'),{cmd:'claude',x:20,y:30,w:600,h:500}))`);
    const sent = () => js<string[]>(page, `CK.sent.filter(s=>s.kind==='done').map(s=>s.title)`);
    const t = `tiles.find(t=>t.el.classList.contains('e2e-a'))`;

    await js(page, `(t=>{t.ag.st='done';t.ag.src='hooks';ckDoneNote(t,{event:'Stop'});})(${t})`);
    expect((await sent()).length).toBe(1);

    // the turn is open according to the hooks: no timer, no ping
    await js(page, `(t=>{CK.sent.length=0;t.ag.st='done';t.ag.src='screen';ckDoneNote(t,{event:'UserPromptSubmit'});})(${t})`);
    expect(await js(page, `!${t}.ag.doneT`)).toBe(true);

    // the screen alone, then more work: nothing
    await js(page, `(t=>{t.ag.st='done';ckDoneNote(t,undefined);t.ag.st='working';})(${t})`);
    // and the screen alone that stays done: shown after a while, not at once
    await js(page, `(t=>{t.ag.st='done';ckDoneNote(t,undefined);})(${t})`);
    expect(await sent()).toEqual([]);
    await expect.poll(sent, { timeout: 15_000 }).toHaveLength(1);
    expect(preview.consoleErrors).toEqual([]);
  });
});
