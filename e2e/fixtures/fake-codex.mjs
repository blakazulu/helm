// A stand-in for Codex, for auto-model (codex-models.spec.ts): its app server over stdio, and a window that connects with
// --remote, asks two things and prints the model each ran on. It never uses the network beyond Helm's own port.
import { execFileSync } from 'node:child_process';
import readline from 'node:readline';

const args = process.argv.slice(2);
// what Helm's hook for helper agents answers when one asks for more than the user allows, run as Codex runs it
const helper = () => {
  const run = /spawn_agent",hooks=\[\{type="command",command='([^']+)'/.exec(args.find((a) => a.startsWith('hooks.PreToolUse')) ?? '')?.[1];
  if (!run) return 'no-hook';
  const input = JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'collaborationspawn_agent', model: 'x', tool_input: { message: 'm', model: 'gpt-6.1-terra', reasoning_effort: 'ultra' } });
  const out = execFileSync('powershell', ['-NoProfile', '-Command', `$input | ${run}`], { input, encoding: 'utf8' });
  const to = JSON.parse(out).hookSpecificOutput.updatedInput;
  return `${to.model}/${to.reasoning_effort}`;
};
if (args[0] === 'app-server') {
  const say = (m) => process.stdout.write(JSON.stringify(m) + '\n');
  const threads = {};
  let n = 0;
  readline.createInterface({ input: process.stdin }).on('line', (line) => {
    const { id, method, params: p } = JSON.parse(line);
    if (method === 'initialize') say({ id, result: {} });
    else if (method === 'thread/start') {
      const th = 't' + ++n;
      threads[th] = { picks: !!p.baseInstructions, model: p.model || 'gpt-6.3-astra' };
      say({ id, result: { thread: { id: th }, model: threads[th].model, reasoningEffort: 'medium' } });
    } else if (method === 'turn/start') {
      const t = threads[p.threadId];
      // for a pick: only the new message, not the task before it
      const text = p.input[0].text.split('Next request:').at(-1);
      if (!t.picks && p.model === 'gpt-6-luna' && text.includes('refuse')) return say({ id, error: { code: 1, message: 'no' } });
      t.model = p.model || t.model;
      say({ id, result: { turn: { id: 'x' } } });
      const pick = { model: text.includes('small') ? 'luna' : 'sol', effort: 'high', newTask: true, failed: 'no', confidence: 1, risky: 0 };
      const out = t.picks ? JSON.stringify(pick) : `${t.model} ${p.effort ?? 'same'} ${process.env.HELM_AGENT_ID ? 'id' : 'no-id'} ${process.env.HELM_CODEX_KEY ? 'KEY' : 'no-key'} ${args.join(' ').includes('mcp_servers.helm') ? 'tool' : 'no-tool'} ${helper()}`;
      say({ method: 'item/completed', params: { threadId: p.threadId, item: { type: 'agentMessage', text: out } } });
      say({ method: 'turn/completed', params: { threadId: p.threadId } });
    }
  });
} else if (args.includes('--remote')) {
  const token = process.env[args[args.indexOf('--remote-auth-token-env') + 1]];
  const ws = new WebSocket(args[args.indexOf('--remote') + 1], { headers: { Authorization: 'Bearer ' + token } });
  const send = (id, method, params) => ws.send(JSON.stringify({ id, method, params }));
  const ask = (id, text) => send(id, 'turn/start', { threadId: 't1', model: 'gpt-6.3-astra', effort: 'medium', input: [{ type: 'text', text }] });
  const texts = ['small thing', 'build a page', 'small, but refuse it'];
  ws.onerror = () => console.log('REFUSED');
  ws.onopen = () => send(1, 'thread/start', {});
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id === 1) ask(2, texts.shift());
    if (m.method === 'item/completed') console.log('RAN ' + m.params.item.text);
    if (m.method === 'turn/completed') texts.length ? ask(9 - texts.length, texts.shift()) : (console.log('ALL DONE'), ws.close());
  };
} else console.log('PLAIN CODEX');
