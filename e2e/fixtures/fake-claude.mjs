#!/usr/bin/env node
/**
 * A fake Claude Code for the cockpit's end-to-end tests: it draws what Claude Code
 * draws (the spinner with a todo list, a permission menu, a question at the end of
 * a reply, the input box between two rules) and reacts to keys the way Claude Code
 * does (arrows move the menu, Enter picks, digits pick, Ctrl+C interrupts, typed
 * text plus Enter is a prompt). It never talks to any service.
 *
 * Every input chunk it receives is appended to FAKE_CLAUDE_LOG as a JSON line, so a
 * test can assert exactly what Helm typed. With FAKE_CLAUDE_HOOKS (a settings.json
 * path) it runs the hook commands found there, like Claude Code does, with the
 * same stdin JSON (prompt text included, which Helm must never keep).
 *
 * FAKE_CLAUDE_SCENARIO: "full" (default), "stubborn" (works forever, ignores Ctrl+C) or "loop"
 * (the stress runs: rounds of work, a permission menu it answers itself after a few seconds,
 * a question, idle, then the next round, forever; the transcript keeps its last 400 lines).
 * FAKE_CLAUDE_CTRL: a file the test writes "swap" into to change the open menu
 * (another question, other options), or "swapcmd" for the same question about another command.
 * FAKE_CLAUDE_FIRST_CMD: the command its first permission dialog asks about.
 * FAKE_CLAUDE_HOLD=1: a "push" turn works until the test writes "finish" into FAKE_CLAUDE_CTRL (a turn that ends
 * by the clock can be over before Helm has read the screen once, and then Helm never saw it working).
 * FAKE_CLAUDE_TRUST=1: it starts on Claude Code's "Do you trust the files in this folder?" menu (1 goes on, 2 exits).
 * Usage: node fake-claude.mjs [prompt]
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';

const LOG = process.env.FAKE_CLAUDE_LOG;
const HOOKS = process.env.FAKE_CLAUDE_HOOKS;
const SCENARIO = process.env.FAKE_CLAUDE_SCENARIO || 'full';
const CTRL = process.env.FAKE_CLAUDE_CTRL;
const HOLD = process.env.FAKE_CLAUDE_HOLD === '1';
const record = (o) => {
  if (LOG) fs.appendFileSync(LOG, JSON.stringify({ at: Date.now(), ...o }) + '\n');
};
record({ ev: 'start', args: process.argv.slice(2) });

function hook(event, extra = {}) {
  if (!HOOKS) return;
  let cmds = [];
  try {
    const s = JSON.parse(fs.readFileSync(HOOKS, 'utf8'));
    for (const g of s.hooks?.[event] ?? []) for (const h of g.hooks ?? []) if (h.type === 'command') cmds.push(h.command);
  } catch {
    return;
  }
  const input = JSON.stringify({ hook_event_name: event, session_id: 'fake-session-1', cwd: process.cwd(), ...extra });
  for (const c of cmds) {
    const p = spawn(c, { shell: true, stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true });
    p.stdin.end(input);
    record({ ev: 'hook', event });
  }
}

const GL = '·✢✳✶✻✽';
const tr = [];
let mode = 'idle';
let input = '';
let spin = 0;
let task = '';
let todos = null;
let menu = null;
let t0 = 0;
let timer = null;
let spinT = null;
let next = null;
let round = 0;
let held = null;

const cols = () => process.stdout.columns || 100;
const rows = () => process.stdout.rows || 30;
function draw() {
  const rule = '─'.repeat(Math.min(cols() - 2, 100));
  const bottom = [];
  if (mode === 'working') {
    bottom.push(`${GL[spin % GL.length]} ${task}… (${Math.floor((Date.now() - t0) / 1000)}s · esc to interrupt)`);
    if (todos) todos.forEach((x, i) => bottom.push((i ? '     ' : '  ⎿  ') + (x[1] ? '☒ ' : '☐ ') + x[0]));
    bottom.push('');
  }
  if (mode === 'menu' && menu.trust) {
    bottom.push(rule, ' ' + process.cwd(), '', ' ' + menu.q);
    menu.opts.forEach((o, i) => bottom.push((menu.sel === i ? ' ❯ ' : '   ') + (i + 1) + '. ' + o));
    bottom.push('', ' Enter to confirm · Esc to exit');
  } else if (mode === 'menu') {
    bottom.push(rule, ' Bash command', '', '   ' + menu.cmd, '   Push the commit to origin', '', ' ' + menu.q);
    menu.opts.forEach((o, i) => bottom.push((menu.sel === i ? ' ❯ ' : '   ') + (i + 1) + '. ' + o));
    bottom.push('', ' Esc to cancel · Tab to amend');
  } else bottom.push(rule, '❯ ' + input, rule, '  ? for shortcuts                   Context left until auto-compact: 64%');
  const room = Math.max(1, rows() - bottom.length - 1);
  process.stdout.write('\x1b[H\x1b[2J' + [...tr.slice(-room), ...bottom].join('\r\n'));
}
const say = (...l) => {
  tr.push(...l);
  if (tr.length > 400) tr.splice(0, tr.length - 400);
};
const rand = (a, b) => a + Math.floor(Math.random() * (b - a));
function work(what, ms, then, list) {
  mode = 'working';
  task = what;
  if (list !== undefined) todos = list;
  t0 = Date.now();
  clearInterval(spinT);
  spinT = setInterval(() => {
    spin++;
    draw();
  }, 120);
  draw();
  clearTimeout(timer);
  if (ms != null)
    timer = setTimeout(() => {
      clearInterval(spinT);
      then();
    }, ms);
}
function idle(stop = true) {
  mode = 'idle';
  clearInterval(spinT);
  draw();
  if (stop) hook('Stop');
  if (SCENARIO === 'loop') {
    clearTimeout(timer);
    timer = setTimeout(() => mode === 'idle' && prompt(next ? 'Yes to both' : `round ${round + 1}`), rand(4000, 15000));
  }
}
function loopRound() {
  const td = [
    ['Read the code', false],
    ['Make the change', false],
    ['Run the tests', false],
  ];
  work(`Working on round ${round}`, rand(4000, 16000), () => {
    td[0][1] = true;
    for (let i = 0; i < 30; i++) say(`● Read(src/module${i}.js)`, `  ⎿  Read ${(i * 37) % 500} lines`);
    say('');
    mode = 'menu';
    menu = { q: 'Do you want to proceed?', cmd: 'npm test', opts: ['Yes', "Yes, and don't ask again", 'No, and tell Claude what to do differently (esc)'], sel: 0 };
    draw();
    hook('Notification', { message: 'Claude needs your permission to use Bash', notification_type: 'permission_prompt' });
    timer = setTimeout(() => mode === 'menu' && pick(0), rand(3000, 9000));
  }, td);
}
function prompt(text) {
  say('❯ ' + text, '');
  record({ ev: 'prompt', text });
  hook('UserPromptSubmit', { prompt: text });
  round++;
  if (SCENARIO === 'stubborn') return work('Thinking very hard', null, () => {});
  if (SCENARIO === 'loop' && !next) return loopRound();
  if (next) {
    const f = next;
    next = null;
    return f(text);
  }
  if (text === 'push') {
    const pushed = () => (say('● Pushed main.', ''), idle());
    if (!HOLD) return work('Pushing', 1200, pushed);
    held = pushed;
    return work('Pushing', null, () => {});
  }
  const td = [
    ['Read the spec', false],
    ['Commit the change', false],
    ['Push it', false],
  ];
  work('Reading the spec', 2500, () => {
    td[0][1] = true;
    td[1][1] = true;
    say('● Read(docs/ROADMAP.md)', '  ⎿  Read 139 lines', '', '● Bash(git commit -m "feat: staging seed script")', '  ⎿  [main 4c1e9a2] 2 files changed', '');
    mode = 'menu';
    menu = { q: 'Do you want to proceed?', cmd: process.env.FAKE_CLAUDE_FIRST_CMD || 'git push origin main', opts: ['Yes', "Yes, and don't ask again for git push commands in this project", 'No, and tell Claude what to do differently (esc)'], sel: 0 };
    draw();
    hook('Notification', { message: 'Claude needs your permission to use Bash', notification_type: 'permission_prompt' });
  }, td);
}
function pick(i) {
  record({ ev: 'pick', option: i + 1 });
  if (menu?.trust) {
    menu = null;
    if (i !== 0) process.exit(0);
    return idle(false);
  }
  menu = null;
  if (i === 2) {
    say('  ⎿  Rejected', '', '● Okay. What should I do instead?', '');
    return idle();
  }
  say('● Bash(git push origin main)', '  ⎿  main -> main', '');
  work('Pushing', 1500, () => {
    todos = null;
    say('● Two things before I wire it in:', '', '  1. Keep the old OCR path behind a LEGACY_OCR flag?', '  2. Bump the version to 2.4.0 in this change?', '');
    next = (answer) =>
      work('Wiring it in', 1200, () => {
        say('● Done. Both handled as you said.', '');
        idle();
      });
    idle();
  });
}

process.stdin.setRawMode?.(true);
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => {
  record({ ev: 'key', data: d });
  if (mode === 'menu') {
    if (d === '\x1b[A') menu.sel = Math.max(0, menu.sel - 1);
    else if (d === '\x1b[B') menu.sel = Math.min(menu.opts.length - 1, menu.sel + 1);
    else if (/^[1-9]$/.test(d) && +d <= menu.opts.length) return pick(+d - 1);
    else if (d === '\r') return pick(menu.sel);
    else if (d === '\x1b') {
      menu = null;
      say('  ⎿  Interrupted · What should Claude do instead?', '');
      return idle();
    }
    return draw();
  }
  if (mode === 'working') {
    if ((d === '\x03' || d === '\x1b') && SCENARIO !== 'stubborn') {
      clearTimeout(timer);
      say('  ⎿  Interrupted by user', '');
      idle();
    }
    return;
  }
  for (const ch of d) {
    if (ch === '\r') {
      const a = input.trim();
      input = '';
      if (a === '/exit') process.exit(0);
      if (a) prompt(a);
      else draw();
    } else if (ch === '\x7f' || ch === '\b') input = input.slice(0, -1);
    else if (ch === '\x04') process.exit(0);
    else if (ch >= ' ') input += ch;
  }
  if (mode === 'idle') draw();
});
process.stdout.on('resize', draw);
if (CTRL)
  setInterval(() => {
    let c = '';
    try {
      c = fs.readFileSync(CTRL, 'utf8').trim();
    } catch {
      return;
    }
    // created, but the test has not filled it yet: deleting it now would lose the command
    if (!c) return;
    fs.rmSync(CTRL, { force: true });
    if (c === 'swapcmd' && mode === 'menu') {
      // the same question and options, another command (a second permission dialog in a row)
      menu = { ...menu, cmd: 'rm -rf node_modules', sel: 0 };
      record({ ev: 'swapped-cmd' });
      draw();
    }
    if (c === 'finish' && held && mode === 'working') {
      const f = held;
      held = null;
      clearInterval(spinT);
      record({ ev: 'finished' });
      f();
    }
    if (c === 'swap' && mode === 'menu') {
      menu = { q: 'Do you want to run the deploy script?', cmd: 'npm run deploy -- --prod', opts: ['Yes', 'No, and tell Claude what to do differently (esc)'], sel: 0 };
      record({ ev: 'swapped' });
      draw();
    }
  }, 100);
say(' ▐▛███▛█   Claude Code (fake, for tests)', '▝▜██████▀  no service, no prompts leave this machine', ' ▝▝   ▝▝   ' + process.cwd(), '');
if (process.env.FAKE_CLAUDE_TRUST === '1') {
  mode = 'menu';
  menu = { trust: true, q: 'Do you trust the files in this folder?', opts: ['Yes, proceed', 'No, exit'], sel: 0 };
}
draw();
if (process.argv[2]) setTimeout(() => prompt(process.argv.slice(2).join(' ')), 300);
else if (SCENARIO === 'loop') setTimeout(() => prompt('round 1'), rand(1000, 4000));
