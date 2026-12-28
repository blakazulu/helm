/* Films the one clip the website does not have: the usage cards and the models Auto model may use, opened by real clicks in
   Nova's own page with sample data. It uses the website's capture tools (video/nova-capture/lib.mjs).
     node video/nova-film/limits.mjs
   NOVA_PAGE_ROOT  the checkout whose page is shown (default: this one)
   NOVA_CAPTURE    another folder with the capture tools
   Result: video/out/nova-film/in/limits-master.mp4 (git-ignored). film.mjs reads it. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url)), IN = path.resolve(HERE, '../out/nova-film/in');
const L = await import(pathToFileURL(path.join(path.resolve(process.env.NOVA_CAPTURE || path.join(HERE, '../nova-capture')), 'lib.mjs')));
const { js, sleep, until } = L;
fs.mkdirSync(IN, { recursive: true });
fs.mkdirSync(L.TMP, { recursive: true });
await L.buildDemo();
const server = await L.serve();
const n = await L.openNova(server.url, { w: 960, h: 560, dsf: 2, film: true });
try {
  const { page } = n, P = L.pointer(page);
  await js(page, `(__cap.plan=true,globalThis.__t=openAgent(DEMO_ROOT,{x:12,y:12,w:board.clientWidth-24,h:board.clientHeight-100}),0)`);
  await sleep(500);
  await js(page, `(__cap.a.say(C(CLAUDE,'❯ ')+'Show me the login page'),__cap.a.say(C(CLAUDE,'● ')+'It runs on localhost:5173.'),__cap.a.idle(),0)`);
  await sleep(6500);
  await js(page, `(ckApply(__t,AGP.screen(ckLines(__t))),ckPaint(),0)`);
  await js(page, `(wkSet(__t,{...__t.wk,auto:{...__t.wk.auto,models:['haiku','sonnet','opus'],efforts:{haiku:'low',sonnet:'medium',opus:'high',fable:'high'}}}),0)`);
  await sleep(600);
  const marks = [];
  const f = await L.film(page, 'limits', async (at) => {
    const mark = (m) => marks.push(`${m} ${at().toFixed(2)}`);
    const pill = (who) => page.locator('button:visible', { hasText: new RegExp('^\\s*' + who + '\\s*5h') }).first();
    await P.move(560, 200, 300);
    await P.click(pill('Claude'), 700); mark('claude');
    await sleep(1700);
    await P.click(pill('Codex'), 700); mark('codex');
    await sleep(2300);
    await page.keyboard.press('Escape'); mark('closed');
    await P.click(page.locator('.wk-gear:visible').first(), 1000); mark('panel');
    await sleep(1500);
    await P.click(page.locator('.am-p .switch').nth(3), 900); mark('fable');
    await sleep(700); await P.move(700, 330, 900);
    await sleep(3200);
  });
  L.encode(f, path.join(IN, 'limits-master.mp4'), { w: 1920, h: 1120, crf: 13 });
  console.log(`${f.frames} frames, ${f.seconds.toFixed(2)} s; ${marks.join(', ')}`);
} finally { await n.close(); server.close(); }
