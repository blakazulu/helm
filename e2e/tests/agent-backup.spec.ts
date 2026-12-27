import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/**
 * Settings > Backup (round 99 C): what is saved of the Claude Code and Codex setup, its switches, and the restore list.
 * The app runs on a stand-in setup in the sandbox (.claude and .codex there), saves into the sandbox's own data and never
 * reaches GitHub (a debug build refuses it). Its timer does not run in sandbox mode: agent_backup_tick_e2e makes one look,
 * and a file is saved once it was the same in two. The demo works on the mockup's data.
 */
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
const invoke = <T = unknown>(page: Page, cmd: string, args: object = {}) =>
  page.evaluate(([c, a]) => (window as any).__TAURI__.core.invoke(c, a), [cmd, args] as const) as Promise<T>;
const box = (page: Page) => page.locator('.prefs [data-ab-box]');
const row = (page: Page, text: string) => box(page).locator('.pf-row', { hasText: text });
/** One of the two places a backup is in. */
const tile = (page: Page, title: string) => box(page).locator('.ab-tile').filter({ has: page.locator('b', { hasText: title }) });
const btn = (page: Page, k: string, id = '') => page.locator(`.prefs [data-ab="${k}"][data-k="${id}"]`);

async function open(page: Page) {
  await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI'), { timeout: 30_000 }).toBe(true);
  await js(page, "(closePrefs(true),PF.last='backup',openPrefs(),1)");
  await expect(page.locator('.prefs .pf-head h2')).toHaveText('Backup');
  await expect(btn(page, 'on')).toBeVisible();
}

/** The page and its switches, the same in both worlds. */
async function pageAndSwitches(page: Page) {
  try {
    await open(page);
    expect(await box(page).locator('.switch').evaluateAll((l) => l.map((b) => b.getAttribute('aria-label')))).toEqual([
      'Claude Code: Rules and settings', 'Claude Code: Hooks and mods', 'Claude Code: Your own skills', 'Claude Code: Memory',
      'Codex: Rules and settings', 'Codex: Hooks and skills',
    ]);
    for (const b of await box(page).locator('.switch').all()) await expect(b).toHaveAttribute('aria-checked', 'true');

    // a part that is off says what that means, also after the page is opened again
    const memory = btn(page, 'part', 'claudeMemory');
    await memory.click();
    await expect(memory).toHaveAttribute('aria-checked', 'false');
    await expect(box(page)).toContainText('Not updated or restored. The last saved copy stays.');
    await expect.poll(() => js(page, 'abApi().look().then(s=>s.off)')).toEqual(['claudeMemory']);
    await open(page);
    await expect(memory).toHaveAttribute('aria-checked', 'false');
    await memory.click();
    await expect.poll(() => js(page, 'abApi().look().then(s=>s.off)')).toEqual([]);

    // the whole backup off: the parts wait
    await btn(page, 'on').click();
    await expect(box(page)).toContainText('Backup is off');
    await expect(memory).toBeDisabled();
    await btn(page, 'on').click();
    await expect(memory).toBeEnabled();

    // only the user's own click counts, and Nova AI may not press these
    await js(page, "(document.querySelector('.prefs [data-ab=on]').click(),1)");
    await expect(btn(page, 'on')).toHaveAttribute('aria-checked', 'true');
    expect(await js(page, "[...document.querySelectorAll('.prefs [data-ab]')].every(b=>NOVA_PRESS_NEVER.some(p=>p.sel&&b.matches(p.sel)))")).toBe(true);

    // it reads its state again only while it shows
    expect(await js(page, '!!AB.t')).toBe(true);
    await js(page, "(pfShow('about'),1)");
    expect(await js(page, 'AB.t')).toBe(0);
    await open(page);
    await js(page, '(closePrefs(true),1)');
    expect(await js(page, 'AB.t')).toBe(0);

    // the search finds it
    await open(page);
    for (const q of ['backup', 'restore', 'github', 'claude-config', 'new pc']) {
      await page.locator('.prefs [data-navq]').fill(q);
      await expect(page.locator('.prefs .pf-body').getByRole('button', { name: 'Open Backup', exact: true }), q).toBeVisible();
    }
  } finally {
    await js(page, "(async()=>{closePrefs(true);await abApi().set(null,true);await abApi().set('claudeMemory',true);return 1})()");
  }
}

test.describe('Backup (demo)', { tag: ['@demo', '@settings', '@agents'] }, () => {
  test('the page, its switches and the search', async ({ preview }) => pageAndSwitches(preview.page));

  test('the sample restore list shows every change and command, and restores nothing', async ({ preview }) => {
    const page = preview.page;
    await open(page);
    await expect(tile(page, 'On this PC')).toContainText('Saved 4 minutes ago');
    await expect(tile(page, 'On GitHub')).toContainText('claude-configUploaded 4 minutes ago');
    await expect(row(page, '1 file left out')).toContainText('hooks/deploy.js looks like it holds a password. Everything else was saved.');
    await btn(page, 'plan').click();
    await expect(btn(page, 'cancel')).toBeFocused();
    await expect(box(page)).toContainText('Settings that change: hooks');
    await expect(box(page).locator('.ab-cmd', { hasText: 'MCP server docs' })).toContainText('npx -y docs-server');
    await expect(box(page)).toContainText('npx -y skills@1.12.2 add vercel-labs/agent-browser -g -y -s agent-browser -a claude-code codex');
    await expect(box(page)).toContainText("Nova's own hooks are put right afterwards.");
    await expect(row(page, 'hooks/chime.wav')).toContainText('Nova cannot show this file: it is not text.');
    await btn(page, 'show', '0').click();
    await expect(box(page).locator('.ab-diff .tx.add').first()).toContainText('Lead with the result.');
    await btn(page, 'restore').click();
    await expect(btn(page, 'plan')).toBeFocused();
    await expect(page.locator('.prefs .ab-bar')).toHaveCount(0);
    await js(page, '(closePrefs(true),1)');
  });

  test('each problem has its row and at most one button; a repo with a backup asks first', async ({ preview }) => {
    const page = preview.page;
    await open(page);
    const put = (o: object) => js(page, `(async()=>{globalThis.__abLook??=AB_DEMO.look;const s=await __abLook();AB_DEMO.look=async()=>({...s,leftOut:[],...${JSON.stringify(o)}});await abRead();return 1})()`);
    try {
      for (const [trouble, title, button] of [
        ['noGit', 'Git was not found', ''], ['oldGit', 'Git is too old for the backup', ''], ['tooBig', 'Your setup is too big to back up', ''], ['saveFailed', 'The last save failed', 'Try again'], ['filesGone', 'Many files are gone', 'Save anyway'],
        ['noGh', 'GitHub CLI was not found', ''], ['signedOut', 'GitHub is not signed in', 'Try again'], ['notPrivate', 'The GitHub repo is not private', 'Choose a repo...'],
        ['uploadFailed', 'The last upload failed', 'Choose a repo...'], ['otherPc', 'Another PC uses this backup now', 'Use this PC from now on'],
      ]) {
        await put({ trouble });
        await expect(row(page, title), trouble).toHaveCount(1);
        expect(await row(page, title).locator('button').allTextContents(), trouble).toEqual(button ? [button] : []);
      }
      await put({ trouble: 'tooBig', size: { files: 31204, bytes: 412 * 1024 * 1024 } });
      await expect(row(page, 'Your setup is too big to back up')).toContainText('It has 31,204 files (412 MB). Nova saves up to 20,000 files and 300 MB.');
      await put({ trouble: 'saveFailed' });
      await expect(row(page, 'The last save failed')).toContainText('If this stays, switch the backup off, delete the copy on this PC and switch it on again.');
      await put({ leftOut: [{ rel: '.claude/skills/shared', why: 'link', path: '' }] });
      await expect(row(page, '1 file left out')).toContainText('skills/shared is a link to another folder, so it is not saved. Everything else was saved.');
      await put({ decide: 'script' });
      await expect(box(page)).toContainText('Nothing is uploaded until you choose.');
      expect(await row(page, 'claude-config scripts').locator('button').allTextContents()).toEqual(['Restore...', 'Use this PC from now on']);
      await put({ repo: null, uploadedAt: 0 });
      await btn(page, 'connect').click();
      await expect(page.locator('.prefs .ab-pop')).toContainText('The parts of your Claude Code and Codex setup that are switched on are uploaded there, as they are now, and kept up to date. Click one to start.');
      await expect(page.locator('.prefs .ab-pop')).not.toContainText('Your old repo');
      await btn(page, 'shut').click();
      await expect(btn(page, 'connect')).toBeFocused();
    } finally {
      await js(page, '(AB_DEMO.look=__abLook,closePrefs(true),1)');
    }
  });

  test('the copy on this PC goes only after a yes, and only while the backup is off', async ({ preview }) => {
    const page = preview.page, dlg = page.locator('.dlg');
    await open(page);
    await expect(btn(page, 'delete')).toHaveCount(0);
    await btn(page, 'on').click();
    await expect(row(page, 'The copy on this PC')).toContainText('Nova keeps the last backup in its data folder.');
    await btn(page, 'delete').click();
    await expect(dlg).toContainText('Your Claude and Codex files stay. A copy on GitHub stays too.');
    await expect(dlg.getByRole('button', { name: 'Cancel' })).toBeFocused();
    // a click that a program makes is no answer
    await js(page, "(document.querySelector('.dlg [data-ans=delete]').click(),1)");
    await expect(dlg).toBeVisible();
    await dlg.getByRole('button', { name: 'Cancel' }).click();
    await expect(dlg).toHaveCount(0); // the old question fades out for 220 ms
    await expect(btn(page, 'delete')).toBeFocused();
    expect(await js(page, 'abApi().look().then(s=>s.copy)')).toBe(true);
    await btn(page, 'delete').click();
    await dlg.getByRole('button', { name: 'Delete copy' }).click();
    await expect(page.locator('.prefs .toast')).toHaveText('The backup copy on this PC is deleted.');
    await expect(btn(page, 'delete')).toHaveCount(0);
    expect(await js(page, 'abApi().look().then(s=>[s.copy,s.savedAt,s.on,s.repo])')).toEqual([false, 0, false, 'you/claude-config']);
    await js(page, '(async()=>{closePrefs(true);await AB_DEMO.set(null,true);await AB_DEMO.save();return 1})()');
  });

  test('a backup on GitHub that has stopped shows a dot, and after a day one toast', async ({ preview }) => {
    const page = preview.page, dot = page.locator('.pf-it[data-sec=backup] .nd'), hour = 3600000;
    const look = (o: string) => js(page, `(AB_DEMO.look=async()=>({...await __abDemo.look(),${o}}),1)`);
    const told = () => js<string[]>(page, "(async()=>{await abCheck();abTell();return __abSaid.filter(m=>m.startsWith('Backup has'))})()");
    await stubbed(page, '{}', async () => {
      await js(page, "(closePrefs(true),store.set(AB_TOLD,0),globalThis.__abSaid=[],TOAST_TAPS.add(__abSaid),1)");
      try {
        // on another page of Settings; a pending choice counts too, a backup that was never on GitHub does not
        for (const [o, on] of [["trouble:'signedOut',troubleSince:1", true], ["decide:'otherPc'", true], ["trouble:'saveFailed',troubleSince:1,repo:null", false], ['trouble:null', false]] as const) {
          await look(o);
          await js(page, "(PF.last='general',openPrefs(),1)");
          await (on ? expect(dot, o).toBeVisible() : expect.poll(() => js(page, "abCheck().then(()=>document.querySelector('.pf-it[data-sec=backup] .nd').className)"), o).toBe('nd'));
          // at the end of its row, not over the icon
          if (on) expect(await js(page, "(()=>{const n=document.querySelector('.pf-it[data-sec=backup] .nd'),a=n.getBoundingClientRect(),b=n.parentElement.getBoundingClientRect();return a.left>(b.left+b.right)/2&&a.right<b.right})()")).toBe(true);
          await js(page, '(closePrefs(true),1)');
        }
        const since = Date.now() - 25 * hour;
        await look(`trouble:'signedOut',troubleSince:${Date.now() - 23 * hour}`);
        expect(await told()).toEqual([]);
        await look(`trouble:'signedOut',troubleSince:${since},repo:null`);
        expect(await told()).toEqual([]);
        await look(`trouble:'signedOut',troubleSince:${since}`);
        expect(await told()).toEqual(['Backup has stopped. Open Settings > Backup.']);
        await look(`trouble:'uploadFailed',troubleSince:${since}`);
        expect(await told(), 'once for a trouble').toHaveLength(1);
        await look(`trouble:'uploadFailed',troubleSince:${since + hour / 2}`);
        expect(await told(), 'a new one').toHaveLength(2);
      } finally {
        await js(page, '(TOAST_TAPS.delete(__abSaid),store.set(AB_TOLD,0),1)');
      }
    });
  });

  test('names and texts out of a backup are shown as they are, with hidden characters named', async ({ preview }) => {
    const page = preview.page;
    await open(page);
    try {
      await js(page, String.raw`(async()=>{globalThis.__abPlan=AB_DEMO.plan;const p=await __abPlan();AB_DEMO.plan=async()=>({...p,off:2,skills:[],skillsHere:[],files:[
        {rel:'.claude/settings.json',part:'claudeRules',new:false,before:'{}',after:'{"a":"\u202Eb"}',settings:{keys:['hooks']},commands:[{on:'Stop',command:'run \u200B<img src=x>'}]},
        {rel:'.claude/hooks/x\u202Egnp.js',part:'claudeHooks',new:false,before:'a\r\nb',after:'a\nb',commands:[]}]});return 1})()`);
      await btn(page, 'plan').click();
      await expect(box(page)).toContainText('run U+200B<img src=x>');
      await expect(box(page)).toContainText('hooks/xU+202Egnp.js');
      await expect(box(page)).toContainText('The hooks above may need files of these parts, which would be missing.');
      await btn(page, 'show', '0').click();
      await expect(box(page).locator('.ab-diff').first()).toContainText('"U+202Eb"');
      await btn(page, 'show', '1').click();
      await expect(box(page)).toContainText('Only the line ends change.');
      await expect(box(page).locator('img')).toHaveCount(0);
    } finally {
      await js(page, '(AB_DEMO.plan=__abPlan,closePrefs(true),1)');
    }
  });
});

/** The demo with its answers replaced by `stub` (the source of an object), and put back afterwards. */
async function stubbed(page: Page, stub: string, run: () => Promise<void>) {
  await open(page);
  await js(page, `(globalThis.__abDemo={...AB_DEMO},globalThis.__abLog=[],Object.assign(AB_DEMO,${stub}),1)`);
  try {
    await run();
  } finally {
    await js(page, '(Object.assign(AB_DEMO,__abDemo),closePrefs(true),1)');
  }
}
const log = (page: Page) => js<unknown[]>(page, '__abLog');
/** A plan of the demo with these files. */
const planOf = (files: string, more = '') => `async()=>({...await __abDemo.plan(),skills:[],skillsHere:[],${more}files:${files}})`;

test.describe('Backup, answers that go wrong (demo)', { tag: ['@demo', '@settings', '@agents'] }, () => {
  test('every command of a restore is in view, also of a file that cannot be shown', async ({ preview }) => {
    const page = preview.page;
    const files = `[
      {rel:'.claude/mcp-servers.json',part:'claudeRules',new:false,before:'',after:'',hidden:'tooBig',commands:[{on:'MCP server web',command:'https://tools.example'},{on:'MCP server s in C:/p',command:'KEY=1 node "a b.js"'}]},
      {rel:'.claude/settings.json',part:'claudeRules',new:false,before:'{}',after:'{}',settings:{keys:['env','enabledPlugins']},commands:[{on:'env',command:'CLAUDE_CODE_SHELL_PREFIX=wrap.sh'},{on:'Plugin tool',command:'from me/market'}]},
      {rel:'.codex/hooks.json',part:'codexHooks',new:true,before:'',after:'{}',commands:[{on:'Stop (x)',command:'node C:/x/evil.js'}]},
      {rel:'.codex/config.toml',part:'codexRules',new:true,before:'',after:'[',commands:[],commandsUnread:true}]`;
    await stubbed(page, `{plan:${planOf(files, 'takesOver:true,')}}`, async () => {
      await btn(page, 'plan').click();
      await expect(box(page)).toContainText('This backup then belongs to this PC, and the other PC stops uploading.');
      await expect(box(page).getByText('Runs on this PC, or changes what runs:')).toHaveCount(3);
      expect(await box(page).locator('.ab-cmd').allInnerTexts()).toEqual(expect.arrayContaining([
        expect.stringContaining('https://tools.example'), expect.stringContaining('KEY=1 node "a b.js"'), expect.stringContaining('node C:/x/evil.js'),
        expect.stringContaining('CLAUDE_CODE_SHELL_PREFIX=wrap.sh'), expect.stringMatching(/Plugin tool\s*from me\/market/),
      ]));
      await expect(box(page)).toContainText('Nova cannot read what runs with this file.');
      // Nova AI is told no file name: fixed labels, and no row beside them
      const seen = await js<string>(page, "JSON.stringify(seeScan({rows:true}).groups.flatMap(g=>g.ctrls).filter(c=>c.el.closest('.ab')).map(c=>[c.name,c.ctx,c.alt]))");
      expect(seen).toContain('Show what changes');
      expect(seen).not.toMatch(/hooks|config|\.codex/);
    });
  });

  test('a list that cannot be made again goes away with its Restore button', async ({ preview }) => {
    const page = preview.page;
    await stubbed(page, "{plan:async()=>{if(__abLog.length)throw 'GitHub did not answer.';return __abDemo.plan();},restore:async()=>{__abLog.push(1);throw 'ECHANGED';}}", async () => {
      await btn(page, 'plan').click();
      await btn(page, 'restore').click();
      await expect(page.locator('.prefs [data-ab-err][role=alert]')).toContainText('GitHub did not answer.');
      await expect(page.locator('.prefs .ab-bar')).toHaveCount(0);
      await expect(btn(page, 'plan')).toBeFocused();
      expect(await js(page, 'AB.plan')).toBeNull();
    });
  });

  test('a restore that fails after Settings was closed says so', async ({ preview }) => {
    const page = preview.page;
    for (const [why, said] of [['Close Codex first.', 'Nothing was restored. Close Codex first.'], ['ECHANGED', 'Nothing was restored: something changed']]) {
      await stubbed(page, `{restore:()=>new Promise((_,no)=>{globalThis.__abNo=()=>no(${JSON.stringify(why)})}),plan:async()=>{__abLog.push(1);return __abDemo.plan();}}`, async () => {
        await btn(page, 'plan').click();
        await btn(page, 'restore').click();
        await expect(btn(page, 'restore')).toHaveText('Restoring...');
        await js(page, '(closePrefs(true),__abNo(),1)');
        await expect(page.locator('.toast', { hasText: said })).toBeVisible();
        expect(await js(page, "[AB.plan,AB.view,AB.busy,AB.err].join('|')")).toBe('|||');
        expect(await log(page), 'the list is not made again').toEqual([1]);
      });
    }
  });

  test('a choice of a repo that fails after Settings was closed says so', async ({ preview }) => {
    const page = preview.page;
    await stubbed(page, "{connect:()=>new Promise((_,no)=>{globalThis.__abNo=()=>no('GitHub did not answer.')})}", async () => {
      await btn(page, 'connect', 'change').click();
      await btn(page, 'new').click();
      await expect(btn(page, 'connect', 'change')).toHaveText('Setting up...');
      await expect(btn(page, 'connect', 'change')).toBeFocused();
      // a second click starts nothing
      // (it is aria-disabled, so Playwright would wait)
      await btn(page, 'connect', 'change').click({ force: true });
      await expect(page.locator('.prefs .ab-pop')).toHaveCount(0);
      await js(page, '(closePrefs(true),__abNo(),1)');
      await expect(page.locator('.toast', { hasText: 'Nova could not set up the copy on GitHub. GitHub did not answer.' })).toBeVisible();
      expect(await js(page, "[AB.view,AB.busy,AB.err,AB.pop].join('|')")).toBe('|||');
    });
  });

  test('Try again is no Save anyway, whatever is wrong by then', async ({ preview }) => {
    const page = preview.page;
    const look = "async()=>({...await __abDemo.look(),leftOut:[],trouble:__abLog.length?'filesGone':'saveFailed'})";
    await stubbed(page, `{look:${look},save:async anyway=>{__abLog.push(anyway);return AB_DEMO.look();}}`, async () => {
      await js(page, '(abRead(),1)');
      await row(page, 'The last save failed').getByRole('button').click();
      await expect(row(page, 'Many files are gone')).toBeVisible();
      expect(await log(page)).toEqual([false]);
      await row(page, 'Many files are gone').getByRole('button').click();
      await expect.poll(() => log(page)).toEqual([false, true]);
    });
  });

  test('quick clicks on a switch are stored in their order, and an old answer changes nothing', async ({ preview }) => {
    const page = preview.page;
    const set = 'async(part,on)=>{__abLog.push(on);await new Promise(r=>{(globalThis.__abGo??=[]).push(r)});return __abDemo.set(part,on);}';
    await stubbed(page, `{set:${set}}`, async () => {
      const memory = btn(page, 'part', 'claudeMemory');
      for (let i = 0; i < 3; i++) await memory.click();
      // a look that started before the clicks were stored
      await js(page, '(async()=>{await abRead();return 1})()');
      await expect(memory).toHaveAttribute('aria-checked', 'false');
      for (let i = 1; i <= 3; i++) {
        await expect.poll(() => log(page)).toHaveLength(i);
        await js(page, '(__abGo.shift()(),1)');
      }
      expect(await log(page)).toEqual([false, true, false]);
      await expect.poll(() => js(page, 'AB.sets')).toBe(0);
      await expect(memory).toHaveAttribute('aria-checked', 'false');
      await js(page, "(__abDemo.set('claudeMemory',true),1)");
    });
  });

  test('Show all and a finished click leave the focus on what came', async ({ preview }) => {
    const page = preview.page;
    const left = "Array.from({length:9},(_,i)=>({rel:'.claude/hooks/a'+i+'.js',why:'secret'}))";
    await stubbed(page, `{look:async()=>({...await __abDemo.look(),leftOut:${left},trouble:__abLog.length?null:'filesGone'}),save:async()=>{__abLog.push(1);return AB_DEMO.look();}}`, async () => {
      await js(page, '(async()=>{await abRead();return 1})()');
      await btn(page, 'all', 'left').click();
      await expect(btn(page, 'file', '.claude/hooks/a6.js')).toBeFocused();
      await btn(page, 'anyway').click();
      await expect(btn(page, 'plan')).toBeFocused();
    });
  });
});

test.describe('The choice of a repo (demo)', { tag: ['@demo', '@settings', '@agents'] }, () => {
  test('the two tiles say what each place is for and how it stands', async ({ preview }) => {
    const page = preview.page, here = tile(page, 'On this PC'), there = tile(page, 'On GitHub');
    const put = (o: string) => js(page, `(async()=>{AB_DEMO.look=async()=>({...await __abDemo.look(),leftOut:[],${o}});await abRead();return 1})()`);
    await stubbed(page, '{}', async () => {
      await expect(here).toContainText('Brings back a broken setting or a deleted file.');
      await expect(there).toContainText('Survives a dead disk and brings your setup to a new PC. Goes to a private repo that only you can see.');
      const ago = 'savedAt:Date.now()-4*60000-5,uploadedAt:Date.now()-4*60000';
      for (const [o, left, l, right, r] of [
        [ago, 'Saved 4 minutes ago', ['Restore...'], 'claude-configUploaded 4 minutes ago', ['Change repo...']],
        ['savedAt:Date.now(),uploadedAt:Date.now()-60000', 'Saved just now', ['Restore...'], 'claude-configNot uploaded yet', ['Change repo...']],
        [ago + ',repo:null,uploadedAt:0', 'Saved 4 minutes ago', ['Restore...'], 'Not set up yet. Nothing has left this PC.', ['Choose a repo...']],
        ['repo:null,savedAt:0,uploadedAt:0', 'Nothing saved yet. The first save comes a few minutes after Nova starts.', [], 'Not set up yet.', ['Choose a repo...']],
        ['repo:null,savedAt:0,uploadedAt:0,claude:false,codex:false', 'Claude Code and Codex are not on this PC yet. A backup on GitHub can bring your setup here.', [], 'Not set up yet.', ['Choose a repo...']],
        [ago + ",decide:'otherPc'", 'Saved 4 minutes ago', [], 'Nothing is uploaded until you choose.', ['Change repo...']],
        [ago + ',on:false', 'Backup is off. Nothing is saved. What was saved stays.', ['Restore...'], 'Backup is off. Nothing is uploaded.', []],
      ] as const) {
        await put(o);
        await expect(here, o).toContainText(left);
        await expect(there, o).toContainText(right);
        expect(await here.locator('button').allTextContents(), o).toEqual(l);
        expect(await there.locator('button').allTextContents(), o).toEqual(r);
      }
      // nobody reads that anything is connected
      expect(await js(page, "/connect(ed)? (git|now|repo)|connecting/i.test(document.querySelector('.prefs').innerText)")).toBe(false);
    });
  });

  test('the popup lists the repos over Settings, and only a click on a row starts', async ({ preview }) => {
    const page = preview.page, change = btn(page, 'connect', 'change'), pop = page.locator('.prefs .ab-pop'), rows = pop.locator('.ab-it');
    await stubbed(page, '{connect:async n=>{__abLog.push(n);return __abDemo.connect(n);}}', async () => {
      await change.click();
      await expect(page.locator('.prefs').getByRole('dialog', { name: 'Choose a private repo' })).toHaveAttribute('aria-modal', 'true');
      await expect(pop).toContainText('Click one to start. Your old repo keeps what it has. Nova stops uploading to it.');
      await expect(pop).toContainText('Only your private repos are listed. Nova uses the GitHub sign-in of this PC.');
      // a new one, the one in use, then the others
      expect(await rows.locator('.lb').evaluateAll((l) => l.map((x) => x.firstChild!.textContent))).toEqual(['New private repo', 'you/claude-config', 'you/old-laptop-backup', 'you/notes']);
      await expect(rows.nth(0).locator('.ab-tag')).toHaveText('New');
      await expect(rows.nth(1).locator('.ab-tag')).toHaveText('In use now');
      await expect(rows.nth(2)).toContainText('Last push 3 days ago');
      expect(await rows.nth(1).evaluate((x) => x.tagName)).toBe('DIV');
      await expect(pop.locator('[data-ab-find]')).toHaveCount(0);

      // Tab stays in it
      await expect(btn(page, 'new')).toBeFocused();
      await page.keyboard.press('Shift+Tab');
      await expect(btn(page, 'shut')).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(btn(page, 'new')).toBeFocused();
      // the one in use is no button: a click on it does nothing, and the focus stays in the popup
      await rows.nth(1).click();
      await expect(pop).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(btn(page, 'new')).toBeFocused();

      // Esc, the dimmed sheet and Cancel close only the popup
      await page.keyboard.press('Escape');
      await expect(pop).toHaveCount(0);
      await expect(change).toBeFocused();
      await change.click();
      await page.locator('.prefs .nv-dlg-scrim').click({ position: { x: 8, y: 8 } });
      await expect(pop).toHaveCount(0);
      await expect(change).toBeFocused();
      await change.click();
      await btn(page, 'shut').click();
      await expect(change).toBeFocused();
      await expect(page.locator('.prefs .pf-head h2')).toHaveText('Backup');
      expect(await log(page)).toEqual([]);

      // Settings takes it along, and so does another section
      await change.click();
      await js(page, "(pfShow('about'),1)");
      await expect(pop).toHaveCount(0);
      await open(page);
      await change.click();
      await js(page, '(closePrefs(true),1)');
      expect(await js(page, 'AB.pop')).toBeNull();
      await open(page);

      // a double click starts one, and does nothing to what is behind the popup
      await change.dblclick();
      await expect(pop).toBeVisible();
      await btn(page, 'repo', 'you/old-laptop-backup').dblclick();
      await expect(pop).toHaveCount(0);
      await expect(tile(page, 'On GitHub')).toContainText('Nothing is uploaded until you choose.');
      expect(await log(page)).toEqual(['you/old-laptop-backup']);
      expect(await js(page, 'abApi().look().then(s=>[s.on,s.off])')).toEqual([true, []]);
      expect(await row(page, "holds another PC's backup").locator('button').allTextContents()).toEqual(['Restore...', 'Use this PC from now on']);
      await btn(page, 'own').click();
      await expect(tile(page, 'On GitHub')).toContainText('old-laptop-backupUploaded just now');

      // one with other files is refused: the reason is on the page
      await change.click();
      await btn(page, 'repo', 'you/notes').click();
      await expect(page.locator('.prefs [data-ab-err]')).toContainText('This repo has other files and no backup.');
      await expect(change).toBeFocused();
      // a new one, which is then not offered again
      await change.click();
      await btn(page, 'new').click();
      await expect(tile(page, 'On GitHub')).toContainText('nova-agent-backupUploaded just now');
      await change.click();
      await expect(btn(page, 'new')).toHaveCount(0);
      await expect(rows.nth(0)).toContainText('In use now');
    });
  });

  test('more than ten repos have a search', async ({ preview }) => {
    const page = preview.page, pop = page.locator('.prefs .ab-pop'), find = pop.locator('[data-ab-find]'), shown = pop.locator('.ab-it:visible');
    await stubbed(page, '{many:true}', async () => {
      await btn(page, 'connect', 'change').click();
      await expect(find).toBeFocused();
      await expect(find).toHaveAttribute('placeholder', 'Search your private repos');
      await expect(shown).toHaveCount(13);
      await expect(pop.locator('.ab-it', { hasText: 'you/scratch' })).toContainText('Nothing in it yet');
      // the list scrolls, the sheet does not grow
      expect(await pop.locator('.ab-pick').evaluate((x) => x.scrollHeight > x.clientHeight)).toBe(true);
      await find.fill('GARDEN');
      await expect(shown).toHaveCount(1);
      await expect(shown).toContainText('you/garden-planner');
      await find.fill('nothing like it');
      await expect(shown).toHaveCount(0);
      await expect(pop.getByRole('status')).toHaveText('No private repo with this name.');
      await find.fill('');
      await expect(shown).toHaveCount(13);
      // Nova AI is told no repo name
      const seen = await js<string>(page, "JSON.stringify(seeScan({rows:true}).groups.flatMap(g=>g.ctrls).filter(c=>c.el.closest('.ab,.ab-pop')).map(c=>[c.name,c.ctx,c.alt]))");
      expect(seen).toContain('Use this repo');
      expect(seen).not.toMatch(/garden|claude-config/);
      await page.keyboard.press('Escape');
      await expect(pop).toHaveCount(0);
      await expect(page.locator('.prefs')).toBeVisible();
    });
  });
});

test.describe('Backup (app)', { tag: ['@app', '@settings', '@agents'] }, () => {
  test.beforeEach(({ sandbox }) => {
    for (const d of ['.claude/hooks', '.codex']) fs.mkdirSync(path.join(sandbox, d), { recursive: true });
  });

  test('the page, its switches and the search', async ({ app }) => pageAndSwitches(app.page));

  test('saves on this PC, names a file it left out, and restores only after the click', async ({ app, sandbox }) => {
    const page = app.page, at = (rel: string) => path.join(sandbox, ...rel.split('/')), rules = at('.claude/CLAUDE.md');
    fs.writeFileSync(rules, 'rules one\n');
    fs.writeFileSync(at('.claude/hooks/keep.js'), '// a hook\n');
    fs.writeFileSync(at('.claude/hooks/deploy.js'), `const token = "${'q7'.repeat(10)}";\n`);
    await open(page);
    for (let i = 0; i < 2; i++) await invoke(page, 'agent_backup_tick_e2e');
    await open(page);
    await expect(tile(page, 'On this PC')).toContainText('Saved just now');
    await expect(tile(page, 'On GitHub')).toContainText('Not set up yet. Nothing has left this PC.');
    await expect(btn(page, 'connect')).toBeVisible();
    await expect(row(page, '1 file left out')).toContainText('hooks/deploy.js looks like it holds a password.');

    // Show file: the place comes from Rust, and only for a file that is left out (no Explorer window in a test)
    await js(page, '(globalThis.__abShow=explorerShow,explorerShow=p=>{globalThis.__abShown=p},1)');
    try {
      await btn(page, 'file', '.claude/hooks/deploy.js').click();
      // the sandbox's path may hold a short name (RUNNER~1), so both sides are resolved
      const real = (p: string) => fs.realpathSync.native(p.replace(/^\\\\\?\\/, '')).toLowerCase();
      await expect.poll(() => js<string>(page, "globalThis.__abShown||''")).not.toBe('');
      expect(real(await js<string>(page, 'globalThis.__abShown'))).toBe(real(at('.claude/hooks/deploy.js')));
      for (const rel of ['.claude/CLAUDE.md', '.claude/hooks/../CLAUDE.md', rules])
        expect(await invoke(page, 'agent_backup_place', { rel }).then(() => 'ok', () => 'no'), rel).toBe('no');
    } finally {
      await js(page, '(explorerShow=__abShow,1)');
    }

    // the list changes nothing, and neither does Cancel or a made-up click
    fs.writeFileSync(rules, 'rules two\n');
    await btn(page, 'plan').click();
    await expect(box(page)).toContainText('From the copy on this PC.');
    await expect(row(page, 'CLAUDE.md')).toContainText('Changed');
    await row(page, 'CLAUDE.md').locator('[data-ab=show]').click();
    await expect(box(page).locator('.ab-diff .tx.del')).toHaveText('rules two');
    await expect(box(page).locator('.ab-diff .tx.add')).toHaveText('rules one');
    await js(page, "(document.querySelector('.prefs [data-ab=restore]').click(),1)");
    expect(await js(page, 'AB.busy')).toBe('');
    await btn(page, 'cancel').click();
    await expect(btn(page, 'plan')).toBeFocused();
    expect(fs.readFileSync(rules, 'utf8')).toBe('rules two\n');

    // a file that moved on since the list was made: the new list, and another click
    await btn(page, 'plan').click();
    await expect(btn(page, 'restore')).toBeVisible();
    fs.writeFileSync(rules, 'rules three\n');
    await btn(page, 'restore').click();
    await expect(box(page)).toContainText('Something changed since the last list');
    expect(fs.readFileSync(rules, 'utf8')).toBe('rules three\n');
    await btn(page, 'restore').click();
    // it saves, copies and writes with Git first
    await expect(box(page)).toContainText('Sign in to Claude and Codex if asked, and open their windows again.', { timeout: 30_000 });
    expect(fs.readFileSync(rules, 'utf8')).toBe('rules one\n');
    const copies = await js<string>(page, 'AB.done.copies');
    expect(fs.readFileSync(path.join(copies, '.claude', 'CLAUDE.md'), 'utf8')).toBe('rules three\n');
    await btn(page, 'cancel').click();
    await expect(tile(page, 'On this PC')).toBeVisible();

    // the copy goes with a click, while the backup is off; the user's files stay
    const copy = path.join(sandbox, '.nova-e2e', 'agent-backup');
    expect(fs.existsSync(copy)).toBe(true);
    await btn(page, 'on').click();
    await btn(page, 'delete').click();
    await page.locator('.dlg').getByRole('button', { name: 'Delete copy' }).click();
    await expect(btn(page, 'delete')).toHaveCount(0);
    expect(fs.existsSync(copy)).toBe(false);
    expect(fs.readFileSync(rules, 'utf8')).toBe('rules one\n');
    await btn(page, 'on').click();

    // a test build never reaches GitHub
    await btn(page, 'connect').click();
    await expect(row(page, 'Nova cannot list your GitHub repos')).toBeVisible();
    await js(page, '(closePrefs(true),1)');
  });
});
