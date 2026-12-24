import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/**
 * The Markdown preview: tables, nested and task lists, local pictures, and links that open the browser, a file in Helm
 * or a place in the text. A script is shown, never run, and nothing on a network share is read. The renderer itself is
 * tested in tools/markdown.test.mjs.
 */
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const DOC = `# Guide

| Name | Count |
|------|------:|
| a    | 1     |

1. one
   - inner
2. two

- [x] done

![dot](dot.png)
![share](\\\\\\\\host\\\\x.png)

[other](other.md) [script](setup.ps1) [far](#far-below) [gone](gone.md)

${'filler\n\n'.repeat(80)}
## Far below
`;
const TEXTS: Record<string, string> = { 'guide.md': DOC, 'other.md': '# Other\n', 'setup.ps1': 'Write-Host hi\n' };

/** Writes the files where this world reads them; returns the folder and its separator. */
async function put(page: Page, sandbox?: string): Promise<string> {
  if (sandbox) {
    const dir = path.join(sandbox, 'md');
    fs.mkdirSync(dir, { recursive: true });
    for (const [n, t] of Object.entries(TEXTS)) fs.writeFileSync(path.join(dir, n), t);
    fs.writeFileSync(path.join(dir, 'dot.png'), Buffer.from(PNG, 'base64'));
    return dir + path.sep;
  }
  return js(page, `(()=>{for(const [n,t] of Object.entries(${JSON.stringify(TEXTS)}))FILES['md/'+n]=ORIG['md/'+n]=t;
    FILES['md/dot.png']='';DEMO_BIN['md/dot.png']=()=>b64bytes('${PNG}');return dfull('md/');})()`);
}

type Body = (page: Page, errors: string[], sandbox?: string) => Promise<void>;
const bodies: [string, Body][] = [];
const open = (page: Page, p: string) => js(page, `openPeek(${JSON.stringify(p)},{tab:"Preview"})`);

bodies.push(['a table, lists and a local picture show; nothing on a share is read', async (page, errors, sandbox) => {
  const dir = await put(page, sandbox);
  await js(page, `(()=>{globalThis.__read=[];const a=FS.bytes,k=pathKind;FS.bytes=(p,...r)=>{__read.push(p);return a.call(FS,p,...r);};pathKind=p=>{__read.push(p);return k(p);};})()`);
  await open(page, dir + 'guide.md');
  const md = page.locator('.peek .md');
  await expect(md.locator('table td')).toHaveText(['a', '1']);
  await expect(md.locator('ol > li')).toHaveCount(2);
  await expect(md.locator('ol ul > li')).toHaveText('inner');
  await expect(md.locator('li.task input')).toBeChecked();
  await expect.poll(() => md.locator('img').evaluateAll((l) => l.map((i) => (i as HTMLImageElement).naturalWidth))).toEqual([1]);
  await expect(md.locator('.noimg')).toHaveText('share');
  expect((await js<string[]>(page, '__read')).filter((p) => /host/.test(p))).toEqual([]);
  expect(errors).toEqual([]);
}]);

bodies.push(['links: a place in the text, a script shown and not run, a missing file, another file', async (page, errors, sandbox) => {
  const dir = await put(page, sandbox);
  await open(page, dir + 'guide.md');
  const peek = page.locator('.peek'), md = peek.locator('.md');
  await md.getByRole('link', { name: 'far' }).click();
  await expect(md.locator('#md-far-below')).toBeInViewport();
  await js(page, `document.querySelector('.peek .md').scrollTop=0`);
  await md.getByRole('link', { name: 'gone' }).click();
  await expect(page.getByText('File not found')).toBeVisible();
  await md.getByRole('link', { name: 'other' }).click();
  await expect(page.locator('.peek .md h1', { hasText: 'Other' })).toBeVisible();
  await open(page, dir + 'guide.md');
  await page.locator('.peek .md').last().getByRole('link', { name: 'script' }).click();
  await expect(page.locator('.peek .peek-head b').last()).toHaveText('setup.ps1');
  await expect(page.locator('.peek textarea')).toHaveValue(/Write-Host hi/);
  expect(await js(page, 'dialogOpen')).toBeFalsy();
  expect(errors).toEqual([]);
}]);

bodies.push(['an edit shows in the preview; closing while a picture loads is quiet', async (page, errors, sandbox) => {
  const dir = await put(page, sandbox);
  await open(page, dir + 'other.md');
  const peek = page.locator('.peek');
  await peek.getByRole('button', { name: 'Edit' }).click();
  await peek.locator('textarea').fill('1. changed');
  await peek.getByRole('button', { name: 'Preview' }).click();
  await expect(peek.locator('.md ol > li')).toHaveText('changed');
  await js(page, 'closePeek(true)');
  await expect(peek).toHaveCount(0);
  await js(page, `(()=>{const a=FS.bytes;globalThis.__asked=0;FS.bytes=async(...r)=>{__asked++;await new Promise(ok=>globalThis.__go=ok);return a.apply(FS,r);};})()`);
  await open(page, dir + 'guide.md');
  await expect.poll(() => js(page, '__asked')).toBe(1);
  await js(page, 'closePeek(true)');
  await expect(page.locator('.peek')).toHaveCount(0);
  await js(page, '__go()');
  await page.waitForTimeout(200); // nothing to wait for: no error may come
  expect(errors).toEqual([]);
}]);

test.describe('markdown (app)', { tag: ['@app', '@files', '@previews'] }, () => {
  for (const [name, body] of bodies) test(name, async ({ app, sandbox }) => {
    await expect.poll(() => js(app.page, `typeof REAL!=='undefined'&&REAL`), { timeout: 30_000 }).toBe(true);
    await body(app.page, app.consoleErrors, sandbox);
  });
});
test.describe('markdown (demo)', { tag: ['@demo', '@files', '@previews'] }, () => {
  for (const [name, body] of bodies) test(name, async ({ preview }) => body(preview.page, preview.consoleErrors));
});
