import fs from 'node:fs';
import path from 'node:path';

/**
 * A stand-in for Claude Code's print mode (`claude -p ... --output-format json`), as npm installs it: `<sandbox>\ai\claude.cmd`, the
 * only Claude Code that Nova runs in sandbox mode. It keeps what it got through its standard input and prints one fixed answer.
 */
export function claudePrint(sandbox: string, answer: object) {
  const ai = path.join(sandbox, 'ai'), input = path.join(ai, 'input.txt');
  fs.mkdirSync(ai, { recursive: true });
  fs.writeFileSync(path.join(ai, 'answer.json'), JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: JSON.stringify(answer) }));
  fs.writeFileSync(path.join(ai, 'claude.cmd'), '@echo off\r\nfindstr "^" >"%~dp0input.txt"\r\ntype "%~dp0answer.json"\r\n');
  return {
    /** what it was given, or '' before it ran */
    given: () => (fs.existsSync(input) ? fs.readFileSync(input, 'utf8') : ''),
    remove: () => { for (const f of ['claude.cmd', 'answer.json', 'input.txt']) fs.rmSync(path.join(ai, f), { force: true }); },
  };
}
