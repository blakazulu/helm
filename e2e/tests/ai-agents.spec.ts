import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/**
 * Claude Code, Codex and OpenCode (round 87 A and D): the first-launch choice, Settings > Agents, and their windows.
 * In sandbox mode only the fake programs in `<sandbox>\ai` count. Never installs anything.
 */
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
const menuNames = (page: Page) => page.locator('.menu.on .mi .nm').allTextContents();

test.describe('AI agents (app)', { tag: ['@app', '@agents'] }, () => {
  test('finds each agent, starts Codex by its path, and returns to its session', async ({ app, sandbox }) => {
    const { page } = app;
    await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI'), { timeout: 30_000 }).toBe(true);
    const ai = path.join(sandbox, 'ai');
    fs.mkdirSync(ai, { recursive: true });
    fs.writeFileSync(path.join(ai, 'claude.cmd'), '@echo {"loggedIn":false}\r\n');
    fs.writeFileSync(path.join(ai, 'codex.cmd'), '@if "%1"=="login" exit /b 0\r\n@echo fake-codex %*\r\n');
    await js(page, 'aiLook(true)');
    expect(await js(page, "AIS.map(a=>[!!AIC.info[a.id].path,AIC.info[a.id].signed])")).toEqual([[true, false], [true, true], [false, null]]);

    // off until turned on; an agent that is not here opens nothing
    expect(await js(page, 'AIC.on.join()')).toBe('claude');
    expect(await js(page, "aiOpen('open',rootPath)")).toBeNull();
    const text = "(t=>{let s='';const b=t.term.buffer.active;for(let i=0;i<b.length;i++)s+=b.getLine(i).translateToString(true)+'\\n';return s;})";
    await js(page, "(aiSet('codex',true),aiOpen('codex',rootPath).then(t=>{window.__t=t;return 1}))");
    await expect.poll(() => js<string>(page, text + '(__t)'), { timeout: 20_000 }).toMatch(/^fake-codex/m);
    expect(await js(page, '[__t.kind,__t.ai,__t.label.split(" ")[0],__t.color].join()')).toBe('term,codex,Codex,#7AA2FF');

    // its session, from the file Codex writes; the layout keeps it
    const id = '01999999-1111-7222-8333-444444444444', cwd = await js<string>(page, '__t.cwd'), ts = new Date().toISOString();
    const dir = path.join(sandbox, '.codex', 'sessions', '2026', '12', '24');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `rollout-${id}.jsonl`), JSON.stringify({ timestamp: ts, type: 'session_meta', payload: { id, cwd, timestamp: ts, source: 'cli' } }) + '\n');
    await js(page, '(__t.aiSidAt=0,aiSession(__t))');
    expect(await js(page, '__t.sid')).toBe(id);
    await expect.poll(() => js<string>(page, "JSON.stringify((store.get('canvas-terminal-layout')||[]).filter(s=>s.ai).map(s=>[s.ai,s.sid]))")).toBe(JSON.stringify([['codex', id]]));
    await js(page, "aiOpen('codex',rootPath,{sid:__t.sid}).then(t=>{window.__r=t;return 1})");
    await expect.poll(() => js<string>(page, text + '(__r)'), { timeout: 20_000 }).toMatch(new RegExp('^fake-codex [\\s\\S]*resume ' + id, 'm'));

    // Nova AI types no command into it
    expect((await js<{ error?: string }>(page, 'cmTarget({window:__t.wid},{})')).error).toContain('Codex window');
  });
});

for (const w of ['app', 'demo'] as const)
  test.describe(`AI agents: the menus and cards (${w})`, { tag: [`@${w}`, '@agents', '@sidebar'] }, () => {
    const flow = async (page: Page) => {
      await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI&&tiles.length>0'), { timeout: 30_000 }).toBe(true);
      await js(page, "(aiLook=async()=>{},AIC.info={claude:{path:'x',onPath:true,signed:true},codex:{path:'x',onPath:true,signed:true},open:{path:'',onPath:false,signed:null}},aiSet('codex',true),1)");
      await page.locator('#new-btn').click();
      await expect(page.locator('.menu.on')).toBeVisible();
      expect((await menuNames(page)).slice(0, 2)).toEqual(['Claude Code', 'Codex']);
      await page.keyboard.press('Escape');
      await expect(page.locator('.pcard').first().locator('.qa-btn.ai')).toHaveCount(2);
      // off again: gone from the cards
      await js(page, "aiSet('codex',false)");
      await expect(page.locator('.pcard').first().locator('.qa-btn.ai')).toHaveCount(1);
      // Settings > Agents: an agent's own settings, and Claude's models, only while it is on
      await js(page, "(AM.all??=amChoice({models:['opus']}),PF.last='agents',openPrefs(),1)");
      const titles = () => page.locator('.pf-body > .pf-pane > .pf-card-t, .pf-body .pf-fold-h span').allTextContents();
      const sw = (id: string) => page.locator(`.pf-body .ai-ln[data-id="${id}"] [data-ai=on]`);
      // Claude's models show too where the auto-model mod is
      expect((await titles()).filter((t) => /Claude/.test(t))).not.toHaveLength(0);
      await sw('codex').click();
      expect(await titles()).toContain('Codex');
      await sw('claude').click();
      expect(await titles()).toEqual(['Your agents', 'Codex']);
      await expect(sw('claude')).toBeFocused();
      await sw('claude').click();
      // Claude's models show too where the auto-model mod is
      expect((await titles()).filter((t) => /Claude/.test(t))).not.toHaveLength(0);
    };
    if (w === 'app') test('the + menu and the cards', async ({ app }) => flow(app.page));
    else test('the + menu and the cards', async ({ preview }) => flow(preview.page));
  });

for (const w of ['app', 'demo'] as const)
  test.describe(`AI agents: a Codex window that waits for you (${w})`, { tag: [`@${w}`, '@agents'] }, () => {
    // Codex has no hook for the answer: its title says "Action Required", blinking, for as long as it waits
    const flow = async (page: Page) => {
      await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI&&tiles.length>0'), { timeout: 30_000 }).toBe(true);
      const ready = (name: string) =>
        expect.poll(() => js<boolean>(page, `(t=>t.state==='idle'&&!!t.term.buffer.active.getLine(0)?.translateToString(true))(${name})`), { timeout: 20_000 }).toBe(true);
      const title = (name: string, text: string) => js(page, `new Promise(r=>${name}.term.write('\\x1b]0;${text}\\x07',()=>r(1)))`);
      // a time between the last event and the next title; a hook's file is read later than its time (the watcher waits)
      const time = () => js<number>(page, '(async()=>{const z=()=>new Promise(r=>setTimeout(r,10));await z();const at=Math.max(Date.now(),(__t.aiTs||0)+1);await z();return at;})()');
      const hook = async (event: string, at?: number) => js(page, `(aiHook(__t,{event:'${event}',ts:${at ?? (await time())},session:''}),1)`);
      const now = () => js<string>(page, "[__t.aiSt||'',__t.state].join()");
      await js(page, "(window.__t=createTerm({cwd:rootPath,x:40,y:40,w:480,h:260,ai:'codex'}),1)");
      await ready('__t');
      // busy from here to the end, so no new busy edge can end the waiting (aiEdge)
      await js(page, "(setState(__t,'busy'),1)");

      // a title without the words changes nothing by itself
      await hook('UserPromptSubmit');
      await title('__t', '* nebula-app');
      expect(await now()).toBe('working,busy');

      // it waits through every blink, and goes on with the first title without the words
      await hook('PermissionRequest');
      expect(await now()).toBe('waiting,busy');
      for (const x of ['[ ! ] Action Required | nebula-app', '[ . ] Action Required | nebula-app', '[ ! ] Action Required | nebula-app']) {
        await title('__t', x);
        expect(await now()).toBe('waiting,busy');
      }
      await title('__t', '* nebula-app');
      expect(await now()).toBe('working,busy');

      // a second question, whose title comes before its hook
      await title('__t', '[ ! ] Action Required | nebula-app');
      await hook('PermissionRequest');
      expect(await now()).toBe('waiting,busy');
      await title('__t', '* nebula-app');
      expect(await now()).toBe('working,busy');

      // answered before Nova read the hook's file: that question is over
      await hook('UserPromptSubmit');
      const quick = await time();
      await title('__t', '[ ! ] Action Required | nebula-app');
      await title('__t', '* nebula-app');
      await hook('PermissionRequest', quick);
      for (let i = 0; i < 3; i++) {
        expect(await now()).toBe('working,busy');
        await title('__t', `${i} nebula-app`);
      }
      // a new one after it waits, before its title and with it
      await hook('PermissionRequest');
      expect(await now()).toBe('waiting,busy');
      await title('__t', '[ ! ] Action Required | nebula-app');
      expect(await now()).toBe('waiting,busy');

      // two at once: the second one's hook ran while the first was still open, and Codex shows it a moment after the answer
      const second = await time();
      await title('__t', '* nebula-app');
      await hook('PermissionRequest', second);
      await title('__t', '[ ! ] Action Required | nebula-app');
      expect(await now()).toBe('waiting,busy');
      await title('__t', '* nebula-app');
      expect(await now()).toBe('working,busy');
      // the same with the second one's file read while the first was open
      await hook('PermissionRequest');
      await title('__t', '[ ! ] Action Required | nebula-app');
      await hook('PermissionRequest');
      await title('__t', '* nebula-app');
      await title('__t', '[ ! ] Action Required | nebula-app');
      expect(await now()).toBe('waiting,busy');
      await title('__t', '* nebula-app');
      expect(await now()).toBe('working,busy');

      // a turn that is over stays over
      await title('__t', '[ ! ] Action Required | nebula-app');
      await hook('Stop');
      await title('__t', '* nebula-app');
      expect(await now()).toBe('done,busy');
      // only whether the words are there is kept, never the title
      expect(await js(page, "[__t.aiAsk,Object.values(__t).some(v=>typeof v==='string'&&v.includes('Action Required'))]")).toEqual([false, false]);

      // a Claude window, an OpenCode window and a plain terminal ignore titles
      await js(page, "(window.__c=openAgent(rootPath,{cmd:'echo hi'}),window.__o=createTerm({cwd:rootPath,x:80,y:80,w:480,h:260,ai:'open'}),window.__p=createTerm({cwd:rootPath,x:120,y:120,w:480,h:260}),1)");
      for (const name of ['__c', '__o', '__p']) {
        await js(page, `(${name}.aiSt='waiting',1)`);
        await title(name, '[ ! ] Action Required | nebula-app');
        await title(name, '* nebula-app');
        expect(await js(page, `[${name}.aiSt,'aiAsk' in ${name}]`)).toEqual(['waiting', false]);
      }
    };
    if (w === 'app') test('goes on when its title no longer asks', async ({ app }) => flow(app.page));
    else test('goes on when its title no longer asks', async ({ preview }) => flow(preview.page));

    // its subagents hold "finished" until the last one ends; a command that still runs is named (aiDone)
    const ends = async (page: Page) => {
      await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI&&tiles.length>0'), { timeout: 30_000 }).toBe(true);
      const got = await js<Record<string, string[]>>(
        page,
        `(async()=>{const t=createTerm({cwd:rootPath,x:40,y:40,w:640,h:300,ai:'codex'}),note=aiNote,notes=[],out={};let ts=Date.now()+1000;
          aiNote=(w,st,jobs=0)=>{if(w===t)notes.push(st+jobs);};
          const hook=(event,agents=0,session='s')=>aiHook(t,{event,agents,session,ts:ts+=10}),subs=(...a)=>aiSubs(t,a.map(session=>({kind:'sub',id:t.aid,session})));
          const take=async()=>{await new Promise(r=>setTimeout(r,AI_AFTER+250));return notes.splice(0);},write=x=>new Promise(r=>t.term.write(x,r));
          try{
            hook('UserPromptSubmit');hook('Stop');out.plain=await take();
            hook('UserPromptSubmit');hook('Stop',2);subs('s','s');subs('s','x');out.held=await take();subs('x');subs('x');out.last=await take();
            /* a new prompt while they run: that turn has its own end */
            hook('UserPromptSubmit');hook('Stop',1);hook('UserPromptSubmit');subs();out.again=await take();
            /* a subagent asks after the turn, is answered, and ends */
            hook('Stop',1);hook('PermissionRequest');subs('s');aiState(t,'working');subs('s');out.asks=await take();subs();out.asked=await take();
            hook('UserPromptSubmit');hook('Stop',1);hook('Interrupt');subs();out.stopped=await take();
            await write('\\x1b[2J\\x1b[HI saw 3 background terminals running\\r\\n  2 background terminals running · /ps to view · /stop to close\\r\\n');
            hook('UserPromptSubmit');hook('Stop');out.commands=await take();
          }finally{aiNote=note;closeTile(t);}
          return out;})()`,
      );
      expect(got).toEqual({ plain: ['done0'], held: [], last: ['done0'], again: [], asks: ['waiting0'], asked: ['done0'], stopped: [], commands: ['done2'] });
    };
    if (w === 'app') test('its subagents hold "finished", and its commands are named', async ({ app }) => ends(app.page));
    else test('its subagents hold "finished", and its commands are named', async ({ preview }) => ends(preview.page));

    // a window that is resized or comes back is drawn again, which looks like work for a moment (aiEdge)
    const drawn = async (page: Page) => {
      await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI&&tiles.length>0'), { timeout: 30_000 }).toBe(true);
      await js(page, "(window.__d=createTerm({cwd:rootPath,x:40,y:40,w:480,h:260,ai:'codex'}),1)");
      const settled = () => expect.poll(() => js<boolean>(page, "__d.state==='idle'&&!!__d.term.buffer.active.getLine(0)?.translateToString(true)"), { timeout: 20_000 }).toBe(true);
      const title = (text: string) => js(page, `new Promise(r=>__d.term.write('\\x1b]0;${text}\\x07',()=>r(1)))`);
      // it asked a while ago
      const ask = () => js(page, "(aiHook(__d,{event:'PermissionRequest',ts:Math.max(Date.now(),(__d.aiTs||0)+1),session:''}),__d.aiTs-=5000,__d.aiSt)");
      // what `how` does to the window, and then the terminal is busy
      const busy = (how = '') => js<string>(page, `(()=>{${how};aiEdge(__d,'busy');return __d.aiSt;})()`);
      const size = (width: number) => `__d.el.style.width='${width}px';__d.onFit()`, away = 'minimize(__d,true);restore(__d,true)';
      await settled();

      // with the words in its title: whatever is drawn, and whenever
      expect(await ask()).toBe('waiting');
      await title('[ ! ] Action Required | nebula-app');
      expect([await busy(), await busy(size(620)), await busy(away)]).toEqual(['waiting', 'waiting', 'waiting']);
      await title('* nebula-app');
      expect(await js(page, '__d.aiSt')).toBe('working');

      // without them: not by a new size, nor when it comes back
      for (const how of [size(480), away]) {
        expect(await ask()).toBe('waiting');
        expect(await busy(how)).toBe('waiting');
        await settled();
        await new Promise((r) => setTimeout(r, 3500));
        await settled();
        expect(await js(page, '__d.aiSt')).toBe('waiting');
      }
      // real work ends it: at once, and a moment later when the window came back just before
      await js(page, '(__d.drawnAt=0,1)');
      expect(await busy()).toBe('working');
      expect(await ask()).toBe('waiting');
      expect(await busy("__d.drawnAt=Date.now();setState(__d,'busy')")).toBe('waiting');
      await expect.poll(() => js(page, '__d.aiSt'), { timeout: 10_000 }).toBe('working');
    };
    if (w === 'app') test('still waits when its window is drawn again', async ({ app }) => drawn(app.page));
    else test('still waits when its window is drawn again', async ({ preview }) => drawn(preview.page));
  });

for (const w of ['app', 'demo'] as const)
  test.describe(`AI agents: the user's own windows start without asking (${w})`, { tag: [`@${w}`, '@agents'] }, () => {
    const CLAUDE = '--dangerously-skip-permissions', CODEX = '--dangerously-bypass-approvals-and-sandbox', SID = '01999999-1111-7222-8333-444444444444';
    const flow = async (page: Page) => {
      await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI&&tiles.length>0'), { timeout: 30_000 }).toBe(true);
      if (w === 'app') {
        // what the start of the app finds would take the place of what is set below
        await expect.poll(() => js<boolean>(page, '!!AIC.info'), { timeout: 30_000 }).toBe(true);
        // the windows an earlier test left open have a session of the same id, and are the user's own in the layout too
        await js(page, '(tiles.filter(t=>t.ai).forEach(t=>closeTile(t)),1)');
        await expect.poll(() => js(page, 'tiles.filter(t=>t.ai).length')).toBe(0);
      }
      const free = (id: string, cmd: string) => js<string>(page, `agFree('${id}',${JSON.stringify(cmd)})`);
      // a window's session that only notes what is typed: nothing runs
      await js(page, `(globalThis.__k=[aiLook,AIC.info,makeSession,cxaRun,SET.codexAuto,TM.free,TM.cfg],aiLook=async()=>{},TM.free=false,
        AIC.info={claude:{path:'claude.exe',onPath:true},codex:{path:'codex.exe',onPath:true},open:{path:'opencode.exe',onPath:true}},
        makeSession=()=>({onData(f){setTimeout(()=>f('$ '),0);},onState(){},onExit(){},onError(){},write(d){__lines.push(d);},type(){},resize(){},kill(){}}),1)`);
      const line = (open: string) =>
        js<string>(page, `(async()=>{globalThis.__lines=[];const t=await ${open};for(let i=0;i<100&&!__lines.length;i++)await new Promise(r=>setTimeout(r,50));const l=__lines.join('');closeTile(t);return l;})()`);
      const count = (s: string, x: string) => s.split(x).length - 1;
      try {
        await js(page, '(SET.agentFree=true,1)');
        // right after the program's name, once
        expect(await free('claude', 'claude')).toBe(`claude ${CLAUDE}`);
        expect(await free('claude', `claude --resume ${SID}`)).toBe(`claude ${CLAUDE} --resume ${SID}`);
        expect(await free('codex', 'codex')).toBe(`codex ${CODEX}`);
        expect(await free('open', 'opencode')).toBe('opencode --auto');
        // a command that says it already, or that is not the program's plain name, stays as it is
        for (const [id, cmd] of [['claude', `claude ${CLAUDE} --resume a`], ['claude', 'claude --permission-mode plan'], ['claude', 'claude --permission-mode=plan'], ['claude', 'wsl claude'],
          ['claude', 'claude-next'], ['claude', 'C:/x/claude.cmd'], ['claude', "$env:A='1'; node 'claude.mjs'"], ['codex', `codex ${CODEX}`], ['open', 'opencode --auto']]) expect(await free(id, cmd)).toBe(cmd);

        // the lines that are typed: a new window and a session opened again
        const own: [string, string, RegExp][] = [
          ["aiOpen('codex',rootPath)", CODEX, /^codex --d/],
          [`aiOpen('codex',rootPath,{sid:'${SID}'})`, CODEX, new RegExp(`^codex resume ${SID} --d`)],
          ["aiOpen('open',rootPath)", '--auto', /^opencode --auto/],
        ];
        // the demo's Claude window has no start line
        if (w === 'app') own.push(["aiOpen('claude',rootPath)", CLAUDE, /^claude --d/], [`openAgent(rootPath,{cmd:'claude --resume ${SID}'})`, CLAUDE, new RegExp(`^claude --d.* --resume ${SID}`)]);
        for (const [open, flag, start] of own) {
          await js(page, '(SET.agentFree=true,1)');
          const on = await line(open);
          expect(on, open).toMatch(start);
          expect(count(on, flag), open).toBe(1);
          // off: the same line without it
          await js(page, '(SET.agentFree=false,1)');
          expect(await line(open), open).toBe(on.replace(' ' + flag, ''));
        }
        if (w === 'app') {
          // through auto-model too
          await js(page, "(SET.agentFree=true,SET.codexAuto=true,cxaRun=async(env,cwd,l)=>l(' --remote x'),1)");
          expect(await line("aiOpen('codex',rootPath)")).toBe(`codex ${CODEX} --remote x\r`);
        }
        // a helper's and a team's windows never follow this setting, also when Nova has no tool for them
        const cfg = await js<string>(page, 'JSON.stringify(TM.cfg)');
        for (const tool of w === 'app' ? [cfg, 'null'] : ['null'])
          for (const role of ['helper', 'manager', 'maker'])
            for (const id of w === 'app' ? ['claude', 'codex', 'open'] : ['codex', 'open']) {
              const open = `aiOpen('${id}',rootPath,{role:'${role}'})`;
              await js(page, `(TM.cfg=${tool},SET.agentFree=true,1)`);
              const on = await line(open);
              expect(on, open).toMatch(/^(claude|codex|opencode)\b/);
              for (const flag of [CLAUDE, CODEX, '--auto']) expect(on, open).not.toContain(flag);
              await js(page, '(SET.agentFree=false,1)');
              expect(await line(open), open).toBe(on);
            }

        // such a window, closed, is not kept for Reopen, where it would come back as the user's own; the user's own is
        await js(page, '(TM.cfg=null,1)');
        const kept = () => js<number>(page, 'REOPEN.length');
        for (const id of ['claude', 'codex', 'open']) {
          await js(page, '(REOPEN.length=0,1)');
          for (const role of ['helper', 'maker']) await js(page, `aiOpen('${id}',rootPath,{role:'${role}'}).then(t=>(closeTile(t),1))`);
          expect(await kept(), id).toBe(0);
          await js(page, `aiOpen('${id}',rootPath).then(t=>(closeTile(t),1))`);
          expect(await kept(), id).toBe(1);
        }
        await js(page, '(REOPEN.length=0,1)');
        // nor is it in the saved layout, also when Nova has no tool for it (only the app saves one)
        const roles = await js<string[]>(page, `(async()=>{globalThis.__w=[];for(const [id,role] of [['codex',''],['codex','helper'],['claude','maker']])__w.push(await aiOpen(id,rootPath,{role}));
          __w.forEach((t,i)=>{t.sid='${SID}'.slice(0,-1)+i;});saveLayout();return __w.map(t=>t.tmRole||'');})()`);
        expect(roles).toEqual(['', 'helper', 'maker']);
        if (w === 'app')
          await expect.poll(() => js<string[]>(page, `(store.get('canvas-terminal-layout')||[]).map(s=>s.sid||'').filter(s=>s.startsWith('${SID}'.slice(0,-1)))`)).toEqual([SID.slice(0, -1) + '0']);
        await js(page, '(__w.forEach(t=>closeTile(t)),REOPEN.length=0,1)');
      } finally {
        await js(page, '([aiLook,AIC.info,makeSession,cxaRun,SET.codexAuto,TM.free,TM.cfg]=__k,SET.agentFree=true,applySettings(true),1)');
      }
    };
    if (w === 'app') test('the flag of each program, once, and never for a team', async ({ app }) => (test.setTimeout(120_000), flow(app.page)));
    else test('the flag of each program, once, and never for a team', async ({ preview }) => (test.setTimeout(120_000), flow(preview.page)));
  });
