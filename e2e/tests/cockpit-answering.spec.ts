import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/* "Needs you" comes only with a reply that asks: a question as Claude's turn ends, a menu on screen (a permission, a
   choice), the hooks' permission or the watch mod's read of the reply just ended. Not a question read again later off a
   settled screen, and nothing from the reply once you have started typing your answer there. */
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;

test.describe('needs you while you answer', { tag: ['@demo', '@cockpit'] }, () => {
  test('typing after the turn ended keeps a late question quiet; menus and untouched windows still ask', async ({ preview }) => {
    const { page, consoleErrors } = preview;
    const got = await js<Record<string, string>>(
      page,
      `(async()=>{const z=()=>new Promise(r=>setTimeout(r,15));const mk=()=>{const t=openAgent(dfull('pixel-notes'));t.term.write=()=>{};return t;};
      const W={st:'working',box:true},I={st:'idle',box:true,n:20,below:1},Q={...I,st:'waiting',ask:{kind:'ask',q:'Run the tests now?',opts:[]}},
        M={...I,st:'waiting',ask:{kind:'permission',q:'Allow?',opts:['Yes','No'],menu:true}};
      const out={};let t,a;
      t=mk();a=ckOf(t);ckTyped(t,'fix it');await z();ckApply(t,W);await z();ckApply(t,I);await z();ckTyped(t,'ye');await z();ckApply(t,Q);out.typedAfterDone=a.st;
      t=mk();a=ckOf(t);ckTyped(t,'fix it');await z();ckApply(t,W);await z();ckApply(t,I);await z();ckApply(t,Q);out.staleReread=a.st;
      t=mk();a=ckOf(t);ckTyped(t,'fix it');await z();ckApply(t,W);await z();ckApply(t,Q);out.straightToQuestion=a.st;
      t=mk();a=ckOf(t);ckApply(t,W);await z();ckApply(t,I);await z();ckTyped(t,'x');await z();ckApply(t,M);out.menuAfterTyping=a.st;
      return out;})()`,
    );
    expect(got).toEqual({ typedAfterDone: 'done', staleReread: 'done', straightToQuestion: 'waiting', menuAfterTyping: 'waiting' });
    expect(consoleErrors).toEqual([]);
  });
});
