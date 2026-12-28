import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/**
 * The window that starts a team (round 95, part 324): one builder as always, or several with "Allow multiple builders", their
 * size, what the team can use of the memory (part 3243, team_mem.rs), and the choices that are kept for next time. What it
 * says is decided in TMR (e2e/team-rules.test.mjs); nothing is started here.
 */
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;

/** all three programs are on, nothing is kept from before, the PC has 21 GB free, Codex has Nova's hooks (__hooks), and a start is only written down */
async function setUp(page: Page) {
  await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI'), { timeout: 30_000 }).toBe(true);
  await js(page, `(globalThis.__k=[aiLook,AIC.info,teamStart,desktop?.nova?.teamMem,...['codex','open'].map(id=>aiOn().some(a=>a.id===id)),desktop?.nova?.codexHooksLook],aiLook=async()=>{},
    AIC.info=Object.fromEntries(['claude','codex','open'].map(k=>[k,{path:k,onPath:true}])),aiSet('codex',true),aiSet('open',true),
    globalThis.__st=[],globalThis.__no=false,teamStart=async(...a)=>{__st.push(a);return __no?null:{}},globalThis.__free=21,globalThis.__hooks=true,desktop?.nova&&(desktop.nova.teamMem=async()=>({free:__free*2**30,used:[]}),desktop.nova.codexHooksLook=async()=>__hooks),
    ['canvas-terminal-team','canvas-terminal-team-setups','canvas-terminal-team-mem'].forEach(k=>localStorage.removeItem(k)),document.querySelector('.banner')?.remove(),1)`);
}
const putBack = (page: Page) =>
  js(page, `(document.querySelector('.tm-sheet [data-a=no]')?.click(),aiSet('codex',__k[4]),aiSet('open',__k[5]),desktop?.nova&&(desktop.nova.teamMem=__k[3],desktop.nova.codexHooksLook=__k[6]),[aiLook,AIC.info,teamStart]=__k,
    ['canvas-terminal-team','canvas-terminal-team-setups','canvas-terminal-team-mem'].forEach(k=>localStorage.removeItem(k)),1)`);
const open = async (page: Page, dir?: string) => {
  await js(page, `(teamSheet(${dir ? JSON.stringify(dir) : 'rootPath'},'All tests pass'),1)`);
  const s = page.locator('.tm-sheet');
  await expect(s).toHaveCount(1);
  return {
    s,
    pick: (k: string, v: string) => s.locator(`[data-k=${k}][data-v="${v}"]`),
    several: s.locator('[data-t=several]'),
    free: s.locator('[data-t=free]'),
    said: s.locator('#tm-fr-s'),
    /** the switch takes a click only some time after it came or moved */
    flip: (to: boolean) =>
      expect(async () => {
        const f = s.locator('[data-t=free]');
        if ((await f.getAttribute('aria-checked')) !== String(to)) await f.click();
        await expect(f).toHaveAttribute('aria-checked', String(to), { timeout: 100 });
      }).toPass({ timeout: 10_000 }),
    mem: s.locator('.tm-mem'),
    go: async () => { await s.locator('[data-a=go]').click(); await expect(page.locator('.tm-sheet')).toHaveCount(0); },
  };
};
/** a git project with one commit */
const project = (sandbox: string, name: string) => {
  const dir = path.join(sandbox, name);
  fs.mkdirSync(dir, { recursive: true });
  const git = (...a: string[]) => execFileSync('git', a, { cwd: dir });
  git('init', '--quiet', '--initial-branch=main');
  for (const [k, v] of [['user.name', 'Nova E2E'], ['user.email', 'e2e@nova.invalid'], ['commit.gpgsign', 'false']]) git('config', k, v);
  fs.writeFileSync(path.join(dir, 'a.txt'), 'one\n');
  git('add', '-A');
  git('commit', '--quiet', '--no-verify', '-m', 'first');
  return dir;
};

for (const w of ['app', 'demo'] as const)
  test.describe(`The window that starts a team (${w})`, { tag: [`@${w}`, '@agents'] }, () => {
    // no error of the page meanwhile
    if (w === 'demo') test.afterEach(({ preview }) => { expect(preview.consoleErrors).toEqual([]); });
    else {
      test.beforeEach(({ app }) => { app.consoleErrors.length = 0; });
      test.afterEach(({ app }) => { expect(app.consoleErrors).toEqual([]); });
    }
    const flow = async (page: Page, dir?: string) => {
      await setUp(page);
      try {
        // one builder, as always
        let t = await open(page, dir);
        await expect(t.several).toHaveAttribute('aria-checked', 'false');
        await expect(t.s.locator('[data-rounds]')).toBeVisible();
        await expect(t.s.locator('.tm-more')).toBeHidden();
        await expect(t.s.locator('[data-n=builder]')).toHaveText('Builder');
        for (const [v, gb] of [['claude', '0.9 GB'], ['codex', '0.4 GB'], ['open', '1 GB']]) await expect(t.pick('manager', v).locator('i')).toHaveText(gb);
        for (const [k, v] of [['manager', 'claude'], ['builder', 'claude'], ['reviewer', 'open'], ['rounds', '3']]) await t.pick(k, v).click();
        await expect(t.mem).toHaveText('The whole team can use about 2.8 GB. 21 GB is free, so it fits.');
        await t.go();
        expect(await js(page, '__st[0].slice(1)')).toEqual(['All tests pass', { manager: 'claude', builder: 'claude', reviewer: 'open' }, 3, '']);

        // several: the default size
        t = await open(page, dir);
        await expect(t.pick('rounds', '3')).toHaveAttribute('aria-pressed', 'true');
        await t.several.click();
        await expect(t.several).toHaveAttribute('aria-checked', 'true');
        await expect(t.s.locator('[data-rounds]')).toBeHidden();
        await expect(t.s.locator('[data-n=builder]')).toHaveText('Builders');
        await expect(t.pick('custom', '')).toHaveAttribute('aria-pressed', 'true');
        await expect(t.s.locator('.tm-cus')).toBeHidden();
        await expect(t.s.locator('[data-size]')).toHaveText('Up to 3 builders, 1 reviewer for each, 8 agents in all.');
        await expect(t.mem).toHaveText('The whole team can use about 7.6 GB. 21 GB is free, so it fits.');

        // working without asking: for every agent, on at first, with what it means for the programs that are picked
        await expect(t.s.locator('#tm-fr')).toHaveText('Work without asking me for permission');
        await expect(t.free).toHaveAttribute('aria-checked', 'true');
        await expect(t.said).toContainText('For every agent: orchestrator, builders and reviewers. You are asked only for decisions, and before a push.');
        await expect(t.said).toContainText("any website in Nova's browser");
        await expect(t.said).not.toContainText('Codex');
        await t.pick('reviewer', 'codex').click();
        await expect(t.said).toContainText("Codex reviewers run without Codex's sandbox");
        await expect(t.said).toContainText("held back from Git by Nova's guard");
        await t.pick('reviewer', 'open').click();
        await expect(t.said).not.toContainText('Codex');
        // only the user's own click, and not one from the moment the switch came or moved
        await js(page, "(document.querySelector('.tm-sheet [data-t=free]').click(),1)");
        await expect(t.free).toHaveAttribute('aria-checked', 'true');
        await js(page, '(globalThis.__now=Date.now,(t=>{Date.now=()=>t;})(Date.now()),1)');
        try {
          await t.pick('custom', '1').click();
          await t.free.click();
          await expect(t.free).toHaveAttribute('aria-checked', 'true');
        } finally {
          await js(page, '(Date.now=__now,1)');
        }
        await t.flip(false);
        await expect(t.said).not.toContainText('website');
        await t.flip(true);

        // a size of the user's own
        await t.pick('custom', '1').click();
        await t.pick('builders', '5').click();
        await expect(t.s.locator('[data-size]')).toHaveText('Up to 5 builders, 1 reviewer for each, 8 agents in all. All at once is 11, so some wait.');
        await expect(t.pick('all', '6')).toBeDisabled();
        await t.pick('all', '12').click();
        await expect(t.mem).toHaveText('The whole team can use about 11.4 GB. 21 GB is free, so it fits.');
        await expect(t.mem).not.toHaveClass(/\blow\b/);
        await t.pick('all', '8').click();
        await t.flip(false);
        await t.s.locator('.tm-set').fill('npm run get');
        // the rows scroll, the memory and Start stay in view
        for (const x of [t.mem, t.s.locator('[data-a=go]')]) await expect(x).toBeInViewport({ ratio: 1 });
        // refused: the window stays, with all that was typed
        await js(page, '(__no=true,1)');
        await t.s.locator('textarea').fill('A goal of my own');
        await t.s.locator('[data-a=go]').click();
        await expect.poll(() => js(page, '__st.length')).toBe(2);
        await expect(t.s.locator('[data-a=go]')).toBeEnabled();
        await expect(t.s.locator('textarea')).toHaveValue('A goal of my own');
        await expect(t.free).toHaveAttribute('aria-checked', 'false');
        await js(page, '(__no=false,__st.pop(),1)');
        await t.go();
        const [, goal, who, rounds, , kept, several] = await js<any[]>(page, '__st[1]');
        expect([goal, who.builder, rounds, kept]).toEqual(['A goal of my own', 'claude', 0, null]);
        expect(several).toEqual({ lim: { builders: 5, reviewers: 1, all: 8 }, free: false, setup: 'npm run get' });

        // kept for next time, the switch for permission too; and an agent that takes more than there is
        await js(page, "(store.set('canvas-terminal-team-mem',{claude:20}),1)");
        t = await open(page, dir);
        await expect(t.several).toHaveAttribute('aria-checked', 'true');
        await expect(t.free).toHaveAttribute('aria-checked', 'false');
        expect(await js(page, "store.get('canvas-terminal-team').free")).toBe(false);
        for (const [k, v] of [['custom', '1'], ['builders', '5'], ['reviewer', 'open']]) await expect(t.pick(k, v)).toHaveAttribute('aria-pressed', 'true');
        await expect(t.s.locator('.tm-set')).toHaveValue('npm run get');
        await expect(t.mem).toHaveClass(/\blow\b/);
        await expect(t.mem).toContainText('21 GB is free. Nova keeps 2 GB for your PC, so some wait.');
        await expect(t.pick('builder', 'claude').locator('i')).toHaveClass('low');
        await expect(t.pick('builder', 'open').locator('i')).not.toHaveClass('low');
        await expect(t.pick('builder', 'claude')).toHaveAttribute('data-tip', /less than the 2 GB/);
        // the demo plays a made-up run (team-view.spec.ts)
        if (w === 'demo') {
          await js(page, '(teamStart=__k[2],1)');
          await t.go();
          await expect(page.locator('.tmg.ttg')).toBeVisible();
          await js(page, 'ttClose().then(()=>1)');
          await expect(page.locator('.tmg')).toHaveCount(0);
        }
      } finally {
        await putBack(page);
      }
    };
    if (w === 'demo') test('one builder or several, their size, the memory, and the choices kept', async ({ preview }) => flow(preview.page));
    else test('one builder or several, their size, the memory, and the choices kept', async ({ app, sandbox }) => flow(app.page, project(sandbox, 'team-start')));
  });

test.describe('What the start window of a team finds out (app)', { tag: ['@app', '@agents'] }, () => {
  test.beforeEach(({ app }) => { app.consoleErrors.length = 0; });
  test.afterEach(({ app }) => { expect(app.consoleErrors).toEqual([]); });

  test('a project that cannot have copies, Codex without its sandbox, and Claude that never asks', async ({ app, sandbox }) => {
    const { page } = app;
    const codex = path.join(sandbox, '.codex', 'config.toml'), claude = path.join(sandbox, '.claude', 'settings.json');
    const was = [codex, claude].map((f) => [f, fs.existsSync(f) ? fs.readFileSync(f) : null] as const);
    const put = (f: string, s: string) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, s); };
    await setUp(page);
    try {
      put(codex, 'model = "x"\n');
      // no git project: the switch stays off, with the reason, and the team of three still starts
      const plain = path.join(sandbox, 'team-plain');
      fs.mkdirSync(plain, { recursive: true });
      let t = await open(page, plain);
      await expect(t.several).toBeDisabled();
      await expect(t.s.locator('#tm-sv-s')).toHaveClass(/tm-warn/);
      await expect(t.s.locator('#tm-sv-s')).not.toBeEmpty();
      await t.pick('builder', 'codex').click();
      await t.go();
      expect(await js(page, '__st[0].length+__st[0][2].builder')).toBe('5codex');

      // Codex could not change files as one of several builders
      const dir = project(sandbox, 'team-own');
      t = await open(page, dir);
      await expect(t.pick('builder', 'codex')).toBeEnabled();
      await t.several.click();
      await expect(t.pick('builder', 'codex')).toBeDisabled();
      await expect(t.pick('reviewer', 'codex')).toBeEnabled();
      await expect(t.s.locator('[data-warn]')).toContainText('sandbox is off');
      await t.s.locator('[data-a=no]').click();
      await expect(t.s).toHaveCount(0);

      // both settings say otherwise now
      put(codex, '[windows]\nsandbox = "unelevated"\n');
      put(claude, '{"permissions":{"defaultMode":"bypassPermissions"}}');
      t = await open(page, dir);
      await t.several.click();
      await t.pick('builder', 'claude').click();
      // the answer about both is there with this line; before it, Codex looks allowed too
      await expect(t.said).toContainText('its own settings say so');
      await expect(t.pick('builder', 'codex')).toBeEnabled();
      await t.pick('builder', 'codex').click();
      await expect(t.pick('builder', 'codex')).toHaveAttribute('aria-pressed', 'true');
      await expect(t.s.locator('[data-warn]')).toBeHidden();
      await t.s.locator('[data-a=no]').click();
      await expect(t.s).toHaveCount(0);

      // the project's own settings win. Codex, off again, shows that the answer is there
      put(codex, 'model = "x"\n');
      put(path.join(dir, '.claude', 'settings.json'), '{"permissions":{"defaultMode":"default"}}');
      t = await open(page, dir);
      await t.several.click();
      await expect(t.pick('builder', 'codex')).toBeDisabled();
      await t.pick('builder', 'claude').click();
      await expect(t.free).toHaveAttribute('aria-checked', 'true');
      await expect(t.said).toContainText('MCP servers');
      await expect(t.said).toContainText('you have to accept it there');
      await t.s.locator('[data-a=no]').click();
      await expect(t.s).toHaveCount(0);

      // Codex without Nova's hooks: nothing holds its agents back from Git, and Settings is where that changes
      await js(page, '(__hooks=false,1)');
      t = await open(page, dir);
      await t.several.click();
      await t.pick('reviewer', 'codex').click();
      await expect(t.said).toContainText("Nothing but their instructions keeps a Codex reviewer from Git. Settings > Agents installs Nova's guard for Codex.");
      expect(fs.readFileSync(claude, 'utf8')).toBe('{"permissions":{"defaultMode":"bypassPermissions"}}');
    } finally {
      for (const [f, b] of was) if (b) fs.writeFileSync(f, b); else fs.rmSync(f, { force: true });
      await putBack(page);
    }
  });
});
