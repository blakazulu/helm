/* ==================== agent cockpit ====================
   Round 7 (mockups/round7-cockpit.html), all three variants combined on one state model (t.ag on each window) and one
   set of actions (ckAnswer, ckFocus, ckCycle, ckStop, ckMute, Ship):
   - the bar: an agent's button turns amber while it waits; hovering it shows its status card; a click shows the window;
   - the cockpit panel (Ctrl+.): Needs you, Running and Ship;
   - the windows: a status strip under each agent's title bar, an answer tray inside a waiting one, the pills (Needs you,
     Running, Ship; Ctrl+J cycles through waiting windows) and Ship as a sheet like Settings.
   State is read from the terminal's own buffer (AGP below): on output-quiet edges, and every 1.5 s for working agents
   in view while Nova has the focus; never per output chunk. Claude Code hooks (Settings > Agents, Nova app) write a
   small state file per window that wins when it is newer. Nothing here logs terminal text or anything typed. */

/* @agp-start: the pure screen reader (no DOM, no globals); e2e/tests/cockpit-parser.spec.ts runs it on captured screens */
const AGP=(()=>{
  const RULE=/^\s*[─━▔═]{8,}\s*$/,SEP=/^\s*[╌┄]{8,}\s*$/,OLDTOP=/^\s*╭[─━]{4,}/;
  /* \s, not a space: the live Claude Code puts a no-break space after its ❯ */
  const PROMPT=/^\s*[❯>](?:\s|$)/,OLDPROMPT=/^\s*│\s*>(?:\s|$)/;
  const OPT=/^\s*[│ ]?\s*([❯›>▸])?\s*(\d{1,2})[.)]\s+(\S.*?)\s*│?\s*$/;
  const MORE=/^\s*[↑↓]\s*\d+\s+more\b/;
  const MARK=/^\s*[│ ]?\s*[❯›]\s/;
  const SPIN=/^\s*([·✢✳✶✻✽✺✹✸*⠂⠐])\s+(\S[^…]*?)(?:…|\.\.\.)/;
  const BUSY=/esc to interrupt|\(\s*(?:\d+h\s+)?(?:\d+m\s+)?\d+(?:\.\d+)?s\b[^)]*(?:tokens|esc|·)[^)]*\)/i;
  /* the turn is over but its background agents still run: no spinner time, no "esc to interrupt" */
  const BGWAIT=/^\s*[·✢✳✶✻✽✺✹✸*⠂⠐]\s+Waiting for \d+ (?:background agents?|dynamic workflows?) to finish/;
  /* a message starts at the left edge; further in it is a hint at the right edge ("● high · /effort") */
  const BULLET=/^\s{0,8}[●⏺]\s+(\S.*?)\s*$/;
  const TODO=/^\s*(?:⎿\s+)?([☐☒■□◼◻✔✓☑])\s+(\S.*?)\s*$/;
  const TOOL=/^([A-Za-z][\w:.-]*)\((.*)\)(?:\s.*)?$/;
  const PLAIN=new Set(['Bash','Read','Edit','MultiEdit','Write','Update','Grep','Glob','Search','WebFetch','Fetch','WebSearch','TodoWrite','NotebookEdit','List','LS','Create','Delete','BashOutput','KillShell','Skill','SlashCommand']);
  const FOOT=/Esc to (cancel|exit|go back)|Enter to (select|confirm|save|submit|expand|continue)/i;
  const HEAD=/^(Bash command|Bash|Edit file|Edit|Write|Write file|Create file|Read file|Fetch|Web ?Fetch|Web ?Search|Tool use|MCP\b.*|Notebook ?edit|Update)\s*$/i;
  const PERM=/^(Do you want to|Would you like to|Allow\b|Do you trust)/i;
  const YESNO=/\b(should I|shall I|want me to|do you want|would you like|ok to|okay to|can I|go ahead|proceed|is that ok)\b/i;
  const SHELLP=[/^PS [^>\n]*>\s*$/,/^[A-Za-z]:\\[^>\n]*>\s*$/,/^[^\s]*[@:~\/][^\s]*\s?[$#%]\s*$/,/^[$#]\s*$/,/^\S+ ❯\s*$/];
  const URL=/\bhttps?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\]|[\w-]+\.local)(?::\d{2,5})[^\s'")\]]*/i;
  const cl=s=>String(s).replace(/\s+/g,' ').trim();
  const label=s=>cl(String(s).split(/\s{2,}/)[0].replace(/[✔✓]\s*$/,'').replace(/\*\*/g,''));
  const unbox=s=>s.replace(/^\s*│/,'').replace(/│\s*$/,'');
  /* the input box: a rule, the ❯ prompt line (and any lines typed), a rule; or the older ╭ │ > ╰ box */
  function box(L){
    for(let i=L.length-1;i>=1;i--){
      if(PROMPT.test(L[i])&&RULE.test(L[i-1]))for(let j=i+1;j<Math.min(L.length,i+10);j++)if(RULE.test(L[j]))return{top:i-1,end:j};
      if(OLDPROMPT.test(L[i])&&OLDTOP.test(L[i-1]))return{top:i-1,end:i+1};
    }
    return null;
  }
  /* a select menu (permission, AskUserQuestion, /model...): numbered options in a row, one marked ❯, or a footer */
  function menu(L,lo){
    let last=-1;for(let i=L.length-1;i>=lo;i--)if(OPT.test(L[i])){last=i;break;}
    if(last<0)return null;
    const opts=[];let first=last,prev=null,gap=0;
    for(let i=last;i>=lo&&gap<=3;i--){
      const m=L[i].match(OPT);
      if(m){const n=+m[2];if(prev!=null&&n!==prev-1)break;opts.unshift({k:m[2],label:label(m[3]),sel:!!m[1]});prev=n;first=i;gap=0;}
      else if(MORE.test(L[i]))gap=0;
      else gap++;
    }
    if(opts.length<2)return null;
    let marked=opts.some(o=>o.sel),foot=false;
    for(let i=first;i<Math.min(L.length,last+7);i++){if(FOOT.test(L[i]))foot=true;if(!OPT.test(L[i])&&MARK.test(L[i]))marked=true;}
    if(!marked&&!foot)return null;
    /* the question: the text right above the options (skipping "↑ n more" and blank lines) */
    let qi=first-1;while(qi>=lo&&(!L[qi].trim()||MORE.test(L[qi])))qi--;
    const ql=[];while(qi>=lo&&L[qi].trim()&&!RULE.test(L[qi])&&!SEP.test(L[qi])&&!OLDTOP.test(L[qi])&&ql.length<3){ql.unshift(cl(unbox(L[qi])));qi--;}
    /* the dialog's header ("Bash command") and its command, under the rule that opens it */
    let head='',cmd='';
    for(let i=qi;i>=Math.max(lo,first-18);i--){
      if(RULE.test(L[i])||OLDTOP.test(L[i])){
        for(let j=i+1;j<first;j++){const t=cl(unbox(L[j]));if(!t)continue;if(!head){head=t;continue;}if(ql.includes(t))break;cmd=t;break;}
        break;}
    }
    const isHead=HEAD.test(head),q=ql.join(' ')||head;
    const sel=opts.find(o=>o.sel);
    return{menu:true,kind:PERM.test(q)||isHead?'permission':'choice',q,head,cmd:isHead?cmd:'',opts:opts.map(o=>({k:o.k,label:o.label})),sel:sel?+sel.k:null,top:Math.max(lo,qi)};
  }
  /* Claude's last message, read as a question it asked before it stopped */
  function prose(block){
    const lines=block.map(l=>l.replace(/^\s*[●⏺]\s+/,'').trim()).filter(Boolean);
    if(!lines.length)return null;
    const OPTL=/^(?:[-*•]\s+)?\(?([0-9]{1,2}|[a-hA-H])[.)]\s+(\S.*)$/;
    let run=[],best=[];
    for(const l of lines){const m=l.match(OPTL);
      if(m){const k=m[1],want=run.length?(/\d/.test(k)?String(+run[run.length-1].k+1):String.fromCharCode(run[run.length-1].k.charCodeAt(0)+1)):null;
        if(!run.length?(k==='1'||k.toLowerCase()==='a'):k.toLowerCase()===String(want).toLowerCase())run.push({k,label:cl(m[2].replace(/\*\*/g,''))});
        else{if(run.length>=best.length)best=run;run=(k==='1'||k.toLowerCase()==='a')?[{k,label:cl(m[2].replace(/\*\*/g,''))}]:[];}}
      else if(run.length&&!/^\s/.test(l)&&l.length<3){}
    }
    if(run.length>=best.length)best=run;
    const opts=best.length>=2?best:[];
    const firstOpt=opts.length?lines.findIndex(l=>OPTL.test(l)&&l.match(OPTL)[2].replace(/\*\*/g,'').trim().startsWith(opts[0].label.slice(0,12))):-1;
    const lead=firstOpt>0?lines[firstOpt-1]:'';
    /* a question mark ends a line, or a sentence that more text follows on the same line ("May I commit? If not, ...") */
    const QMID=/\?["')\]*]*(?:\s+[A-Z"'(“]|\s*$)/;
    const qs=opts.filter(o=>QMID.test(o.label));
    if(qs.length>=2)return{kind:'multi',q:lead&&!OPTL.test(lead)?lead:'A few questions',items:qs.map(o=>o.label.replace(/^(.*\?["')\]*]*)(?:\s+[A-Z"'(“].*)?$/,'$1')),opts:[]};
    const tail=lines.slice(-8),qline=[...tail].reverse().find(l=>QMID.test(l));
    if(!qline)return null;
    /* the whole paragraph the question ends (Claude wraps long lines) */
    const paras=[];let cur=[];
    for(const raw of block.map(l=>l.replace(/^\s*[●⏺]\s+/,'').trim())){if(!raw){if(cur.length)paras.push(cur);cur=[];}else cur.push(raw);}
    if(cur.length)paras.push(cur);
    const para=paras.find(p=>p.includes(qline)&&!OPTL.test(qline));
    const q=OPTL.test(qline)?(lead||qline):para?para.join(' '):qline;
    return{kind:'ask',q:cl(q.replace(/\*\*/g,'')),opts,yesno:YESNO.test(q)&&!opts.length};
  }
  function ctxOf(L){
    for(let i=L.length-1;i>=Math.max(0,L.length-16);i--){const s=L[i];let m;
      if((m=s.match(/(\d{1,3})%\s+[\d.,]+\s*[kKmM]?\s*\/\s*[\d.,]+\s*[kKmM]?\s*tokens/)))return+m[1];
      if((m=s.match(/Context left until auto-compact:\s*(\d{1,3})%/i)))return 100-+m[1];
      if((m=s.match(/(\d{1,3})%\s+context\s+(?:left|remaining)/i)))return 100-+m[1];
      if((m=s.match(/(\d{1,3})%\s+(?:of\s+)?context\b/i)))return+m[1];
      if((m=s.match(/\bcontext[:\s]+(\d{1,3})%/i)))return+m[1];}
    return null;
  }
  /* lines: the bottom of an agent window's buffer, top to bottom */
  function screen(lines){
    const L=lines.map(s=>String(s).replace(/\s+$/,''));
    while(L.length&&!L[L.length-1].trim())L.pop();
    const out={st:'unknown',box:false,ask:null,task:'',todo:null,last:'',ctx:null,error:'',interrupted:false,subs:[],gone:false};
    const n=L.length;if(!n)return out;
    const b=box(L);let end=n;
    /* for the log: lines read, and the non-blank lines under the input box (-1: no box) */
    out.n=n;out.below=b?L.slice(b.end+1).filter(s=>s.trim()).length:-1;
    if(b&&L.slice(b.end+1).filter(s=>s.trim()).length<=10&&!SHELLP.some(r=>r.test(L[n-1]))){out.box=true;end=b.top;}
    /* no menu under a shell prompt: Claude Code has ended there, and a digit must never go to the shell */
    const m=out.box||SHELLP.some(r=>r.test(L[n-1]))?null:menu(L,Math.max(0,n-45));
    if(m){out.ask=m;end=m.top;}
    out.ctx=ctxOf(L);
    /* working: Claude's spinner line ("✻ Pondering… (12s · esc to interrupt)") near the bottom. Only its todos, tips and
       blank lines sit between it and the box: above one of Claude's messages (●) it is an older frame left in the
       scrollback (a window too short for the frame), not work going on */
    let spin=-1;
    if(!m)for(let i=end-1;i>=Math.max(0,end-16);i--){const s=L[i];if(BULLET.test(s))break;if((SPIN.test(s)&&BUSY.test(s))||/esc to interrupt/i.test(s)||BGWAIT.test(s)){spin=i;break;}}
    if(spin>=0){
      out.bg=BGWAIT.test(L[spin]);
      const sm=L[spin].match(SPIN);
      out.task=cl(sm?sm[2]:L[spin].replace(/\(.*$/,'').replace(/^\s*\S\s+/,'').replace(/…\s*$/,''));
      let done=0,total=0,cur='';
      for(let i=spin+1;i<end;i++){const t=L[i].match(TODO);if(!t)continue;total++;if(/[☒✔✓☑]/.test(t[1]))done++;else if(!cur)cur=cl(t[2]);}
      if(total)out.todo={done,total,cur};
    }
    let bi=-1;
    for(let i=(spin>=0?spin:end)-1;i>=Math.max(0,end-90);i--){const x=L[i].match(BULLET);if(x){bi=i;out.last=cl(x[1]).slice(0,200);break;}}
    const tail=L.slice(bi>=0?bi:Math.max(0,end-12),end);
    const err=tail.find(s=>/API Error|^\s*⎿\s+Error\b|^\s*Error:/.test(s));if(err)out.error=cl(err.replace(/^\s*⎿\s+/,'')).slice(0,180);
    out.interrupted=tail.some(s=>/Interrupted\b/.test(s));
    if(out.box&&spin<0&&bi>=0&&!TOOL.test(out.last)&&!out.error)out.ask=prose(L.slice(bi,end));
    if(spin>=0)for(let i=Math.max(0,end-70);i<end;i++){const x=L[i].match(BULLET);const tm=x&&x[1].match(TOOL);if(!tm||PLAIN.has(tm[1]))continue;
      let k=i+1,act=false,fin=false;for(;k<end&&!BULLET.test(L[k]);k++){if(/\+\d+ more tool uses?|\btool uses?\b|Running…/.test(L[k]))act=true;if(/\bDone \(/.test(L[k]))fin=true;}
      if(act&&!fin)out.subs.push({name:tm[1],desc:cl(tm[2]).slice(0,120)});}
    out.st=m?'waiting':spin>=0?'working':out.box?(out.ask?'waiting':'idle'):'unknown';
    if(out.st==='unknown'){const lastL=L[n-1]||'';out.gone=SHELLP.some(r=>r.test(lastL));}
    return out;
  }
  /* a program's own first prompt, before it does anything: does the user trust this folder (Claude Code and Codex). It is the
     last thing on the screen: a question with that word about the folder, choices of which one is marked (Claude Code gives
     them no numbers), and under them the line with the keys, and nothing after that. A program that ended leaves it on the screen,
     with a shell's prompt under it: then it is over, whatever that prompt looks like. Nor is it one with a question after it. no: the marked choice says no, so Enter alone closes the program; null: there is none */
  const PICK=/^\s*[❯›>▸]\s+(\S.*?)\s*$/,/* what a key does, in small letters, or a place in a row of screens */KEY=/^(?:(?:[Pp]ress )?[^\s❯›>]+(?: [a-z]+){1,4}(?:\.{1,3}|…)?|\d+ of \d+)$/,OWNQ=/Type something|Chat about this/i;
  const QS=/(?:[^.?!]|[.?!](?!["')\]]*(?:\s|$)))+\?(?=["')\]]*(?:\s|$))/g,FOLDER='(?:folder|director(?:y|ies)|workspace|project|repo(?:sitory)?|files?|contents?)';
  const TRUSTQ=new RegExp(`\\btrust\\b.{0,80}\\b${FOLDER}\\b|\\b${FOLDER}\\b.{0,80}\\btrust\\b`,'i');
  function trust(lines){
    const L=lines.map(s=>String(s).replace(/\s+$/,''));while(L.length&&!L[L.length-1].trim())L.pop();
    const n=L.length;if(!n||SHELLP.some(r=>r.test(L[n-1])))return null;
    let m=n-1;while(m>=Math.max(0,n-12)&&!PICK.test(L[m]))m--;if(m<Math.max(0,n-12))return null;
    let a=m,b=m;while(a>0&&L[a-1].trim()&&!/\?$/.test(L[a-1])&&!RULE.test(L[a-1]))a--;while(b<n-1&&L[b+1].trim())b++;
    /* one paragraph, broken in a narrow window, of keys and what they do */
    const isKeys=f=>{const keys=cl(f.join(' '));return f.length>0&&f.length<4&&f.every(s=>s.trim())&&/\benter\b/i.test(keys)&&keys.split(/\s*[·•|,()]\s*(?:or |and )?| (?:or|and) /).filter(Boolean).every(s=>KEY.test(s));};
    /* in a low window Claude Code leaves out the blank lines: then the keys are the last of the lines under the choices */
    if(b===n-1)for(let k=1;k<4&&b-k>=m;k++)if(isKeys(L.slice(n-k))){b-=k;break;}
    const opts=L.slice(a,b+1).join(' '),foot=L.slice(b+1);while(foot.length&&!foot[0].trim())foot.shift();
    const ends=isKeys(foot);
    if(b===a||b-a>8||!/\b(?:yes|trust|continue|proceed)\b/i.test(opts)||OWNQ.test(opts)||!ends)return null;
    /* the last question above the choices, in a paragraph of its own */
    const ps=[''];for(let i=a-1;i>=Math.max(0,a-24)&&!RULE.test(L[i]);i--)if(L[i].trim())ps[0]=cl(L[i])+' '+ps[0];else ps.unshift('');
    const last=ps.map(p=>p.trim().match(QS)?.at(-1)).filter(Boolean).at(-1);
    return last&&TRUSTQ.test(last)?{no:/^(?:\d+[.)]\s+)?(?:no|exit|quit|don.t)\b/i.test(L[m].match(PICK)[1])}:null;
  }
  /* a plain terminal: a dev server's localhost address with no shell prompt after it, and what the lines around it
     say (round 11): what it is (Vite 6.0.3, Next.js 15.1.0, Astro 5.1.1, http.server), whether it listens on this PC
     only ("use --host to expose", "Serving HTTP on 127.0.0.1"), the LAN address it prints, and the command typed at
     the prompt before it (Restart runs it again) */
  const FW=[[/\bVITE\s+v(\d[\w.-]*)/,'Vite'],[/\bNext\.js\s+(\d[\w.-]*)/,'Next.js'],[/\bastro\s+v(\d[\w.-]*)/i,'Astro'],[/Serving HTTP on\b/,'http.server'],
    [/Angular Live Development Server/,'Angular'],[/\bwebpack\b.*compiled/i,'webpack'],[/\bSvelteKit\b/,'SvelteKit']];
  const NET=/\bNetwork:?\s+(https?:\/\/\d{1,3}(?:\.\d{1,3}){3}:\d{2,5}\S*)/;
  const CMDP=[/^PS [^>\n]*>\s+(\S.*)$/,/^[A-Za-z]:\\[^>\n]*>(\S.*)$/,/^\S+ ❯\s+(\S.*)$/,/^[^\s]*[@:~\/][^\s]*\s?[$#%]\s+(\S.*)$/,/^[$#]\s+(\S.*)$/];
  function term(lines){
    const L=lines.map(s=>String(s).replace(/\s+$/,'')).filter(s=>s.trim());let url='',ui=-1;
    for(let i=L.length-1;i>=Math.max(0,L.length-40);i--){const x=L[i].match(URL);if(x){url=x[0].replace(/[),.;:]+$/,'');ui=i;break;}}
    const prompt=SHELLP.some(r=>r.test(L[L.length-1]||''));
    if(!url||(prompt&&ui<L.length-1))return{url:'',prompt};
    let fw='',local=null,net='',cmd='';const nets=[];
    for(let i=ui;i>=Math.max(0,ui-30);i--){const s=L[i];
      if(!fw)for(const [re,n] of FW){const m=s.match(re);if(m){fw=n+(m[1]?' '+m[1]:'');break;}}
      if(!cmd&&i<ui)for(const re of CMDP){const m=s.match(re);if(m){cmd=m[1].trim().slice(0,200);break;}}}
    for(let i=Math.max(0,ui-30);i<Math.min(L.length,ui+8);i++){const s=L[i];
      if(/use --host to expose/i.test(s))local=true;
      const n=s.match(NET);if(n){const u=n[1].replace(/[),.;:]+$/,'');if(!net)net=u;if(!nets.includes(u))nets.push(u);local=false;}
      const h=s.match(/Serving HTTP on (\S+) port/);if(h)local=/^(127\.|localhost$|::1$)/.test(h[1]);}
    return{url,prompt,fw,local,net,nets,cmd};
  }
  return{screen,term,trust};
})();
/* @agp-end */

const CK={dir:null,hooks:new Map(),sess:new Map(),sent:[],cyc:-1,tab:'need',panel:false,seq:0,ticker:0,timer:0,hc:null,
  /* the command an agent window starts with (tests point it at a fake Claude) */
  agentCmd:()=>store.get('canvas-terminal-agent-cmd')||'claude'};
const CK_LABEL={starting:'Starting',working:'Working',waiting:'Needs you',idle:'Idle',done:'Finished',failed:'Failed',ended:'Ended'};
const CK_KIND={permission:'Permission',choice:'Question',ask:'Question',multi:'Questions',open:'Asked, then stopped',hook:'Needs you',work:'Waiting on you'};
const ckSleep=ms=>new Promise(r=>setTimeout(r,ms));
const ckAgents=()=>tiles.filter(t=>t.kind==='agent');
/* a keep-alive window (every prompt typed there was just "hi", like the Prism keeper) stays out of the counts and notifications */
const ckKeeper=t=>!!t.ckPrompts&&!t.ckReal;
/* t.ckLine is what was typed since the last Enter, and can have more than the box: a key that deletes a word is not known there. t.ckSure has only what
   is in the box for sure (ttSends, part 3241), so any key that can take more than Nova can count empties it */
const CK_ODD=/[\u0300-\u036f\u0591-\u05c7\u200d\ufe0f\ud800-\udfff]/,CK_WORD=/^\x1b(?:[\x7f\bdD]|\[3;\d+~|\[[\d;:]+u)/,ckLess=s=>CK_ODD.test(s)?'':s.slice(0,-1);
function ckTyped(t,d){
  t.ckSure??='';
  /* a second Esc within a second clears Claude Code's input box ("Esc again to clear"; Ctrl+U and Ctrl+C below clear
     it at once); other sequences are keys, not text */
  if(d.startsWith('\x1b')){
    /* text that was pasted into the box: the next Enter sends it */
    if(d.startsWith('\x1b[200~')&&!t.ag?.ask?.menu){t.ckPasted=true;const x=d.slice(6).replace(/\x1b\[201~$/,'');/* a long one can be one thing to the program, which one key takes away */t.ckSure=(t.ckSure+(/[\r\n]/.test(x)||x.length>200?'p':x)).slice(0,64);}
    else if(d==='\x1b[3~')t.ckSure=ckLess(t.ckSure);else if(CK_WORD.test(d))t.ckSure='';
    /* Esc ends the turn, and Nova does not install Claude Code's hook that says so */
    if(/^\x1b+$/.test(d)){t.tmSentAt=0;const now=t.tmEnded=Date.now();if(d.length>1||now-(t.ckEscAt||0)<1000){t.ckLine=t.ckSure='';t.ckPasted=false;t.ckEscAt=0;}else t.ckEscAt=now;}
    return;}
  t.ckTypedAt=Date.now();
  t.ckLine??='';
  for(const ch of d){
    if(ch==='\r'){const w=t.ckLine.trim().toLowerCase(),pasted=t.ckPasted;t.ckLine=t.ckSure='';t.ckPasted=false;
      /* a team's agent that waits for the user has its answer; a command of Claude Code's own is none */
      if((w||pasted)&&!/^[/!]/.test(w)&&!t.ag?.ask?.menu)ttHeard(t);
      if(!w)continue;t.ckPrompts=(t.ckPrompts||0)+1;capAct();if(w!=='hi')t.ckReal=true;}
    else if(ch==='\x7f'||ch==='\b'){t.ckLine=t.ckLine.slice(0,-1);t.ckSure=ch==='\b'?'':ckLess(t.ckSure);}
    else if(ch==='\x03'||ch==='\x15'){t.ckLine=t.ckSure='';t.ckPasted=false;if(ch==='\x03'){t.tmSentAt=0;t.tmEnded=Date.now();}}
    /* only what moves the cursor, a new line and Tab take nothing away */
    else if(ch<' '){if(!'\t\n\x01\x02\x05\x06'.includes(ch))t.ckSure='';}
    /* keys typed while a menu is up pick in the menu, they never land in the input box */
    else if(!t.ag?.ask?.menu){if(t.ckLine.length<64)t.ckLine+=ch;if(t.ckSure.length<64)t.ckSure+=ch;}}
}
const ckWaiting=()=>ckAgents().filter(t=>t.ag?.st==='waiting'&&!ckKeeper(t));
const ckAlive=t=>t.ag&&t.ag.st!=='ended';
const ckName=t=>{const r=t.cwd&&repoFor(t.cwd);return baseName(r?r.top:t.cwd||'');};
function ckFmt(s){s=Math.max(0,Math.floor(s));const h=Math.floor(s/3600),m=Math.floor(s%3600/60),x=s%60;return h?`${h}:${String(m).padStart(2,'0')}:${String(x).padStart(2,'0')}`:`${m}:${String(x).padStart(2,'0')}`;}
const ckAgo=ms=>{const s=Math.max(0,(Date.now()-ms)/1000);return s<60?Math.floor(s)+'s':s<3600?Math.floor(s/60)+'m':Math.floor(s/3600)+'h';};
function ckRing(p,c0){if(p==null)return '';const c=2*Math.PI*7,col=c0?c0:p>=85?'var(--orange)':p>=60?'var(--yellow)':'var(--teal)';
  return `<svg class="ck-ring" viewBox="0 0 20 20" style="--rc:${col}" aria-hidden="true"><circle class="bg" cx="10" cy="10" r="7"/><circle class="fg" cx="10" cy="10" r="7" stroke-dasharray="${(c*p/100).toFixed(1)} ${c.toFixed(1)}"/></svg>${p}%`;}
/* elapsed: the run that is going (or how long the last one took); waiting: since when */
function ckTimeHTML(a){
  if(a.st==='waiting')return `<span class="ck-tm" data-ck-w="${a.since}">waiting ${ckAgo(a.since)}</span>`;
  if(a.runAt)return `<span class="ck-tm" data-ck-t0="${a.runAt}"${a.st==='working'?'':` data-ck-t1="${a.endAt||Date.now()}"`}>${ckFmt(((a.st==='working'?Date.now():a.endAt||Date.now())-a.runAt)/1000)}</span>`;
  return `<span class="ck-tm" data-ck-t0="${a.born}">${ckFmt((Date.now()-a.born)/1000)}</span>`;}
function ckOf(t){return t.ag||(t.ag={st:'starting',scr:'unknown',scrAt:0,since:Date.now(),born:Date.now(),runAt:0,endAt:0,worked:false,seen:false,task:'',todo:null,last:'',ctx:null,ask:null,err:'',subs:[],muted:false,src:'screen',sig:''});}
/* the bottom of a terminal's buffer, as plain lines (wrapped rows joined) */
/* Rows the terminal wrapped are joined back into one line, but only those. A program that fills its rows to the last
   column (Claude Code's rules, its prompt, its status lines) makes xterm mark the next row as wrapped too: in a
   full-screen program every row is its own, and elsewhere a row after a rule or after padding, or a rule itself, is. */
const CK_RULE=/[─━▔═]{8}/;
function ckLines(t,max=90){
  const b=t.term?.buffer?.active;if(!b)return [];
  /* up to the cursor's row, or the last written row below it in view (status lines), never the blank rest */
  let end=b.baseY+b.cursorY+1;
  for(let y=b.length-1;y>=end;y--){const l=b.getLine(y);if(l&&l.translateToString(true).trim()){end=y+1;break;}}
  const out=[];const from=Math.max(0,end-max);
  for(let y=from;y<end;y++){const l=b.getLine(y);if(!l)continue;const s=l.translateToString(true);
    const prev=l.isWrapped&&out.length&&b.type!=='alternate'?b.getLine(y-1).translateToString():'';
    if(prev&&!prev.endsWith('  ')&&!CK_RULE.test(prev.slice(-8))&&!CK_RULE.test(s.slice(0,8)))out[out.length-1]+=s;else out.push(s);}
  return out;
}
/* ---- reading ---- */
function ckScan(t){
  if(!t.term||t.state==='dead'&&t.kind!=='agent')return;
  if(t.kind!=='agent'){const p=AGP.term(ckLines(t,60)),was=t.dev||'';t.dev=p.url;
    /* a dev server: what it is, whether it listens on this PC only, its LAN address, the command that started it */
    if(p.url){t.svWant=null;if(p.fw)t.svFw=p.fw;if(p.local!=null)t.svLocal=p.local;t.svNets=p.nets||[];if(p.cmd&&!t.svOwn)t.svCmd=p.cmd;}
    if(was!==t.dev){ckPaint();svDetected(t,was);}return;}
  const p=AGP.screen(ckLines(t));ckApply(t,p);
}
const ckDue=new Map();
function ckSoon(t,ms){const at=Date.now()+ms,cur=ckDue.get(t);if(cur&&cur.at<=at)return;if(cur)clearTimeout(cur.id);
  ckDue.set(t,{at,id:setTimeout(()=>{ckDue.delete(t);if(tiles.includes(t))ckScan(t);},ms)});}
/* the session's busy and idle edges (output flowing or quiet): one coalesced read each, never per chunk */
function ckEdge(t,prev,s){
  if(s==='busy'){t.busySince=Date.now();ckSoon(t,t.kind==='agent'?700:4000);ckTickSync();}
  else if(prev==='busy'){t.busySince=0;ckSoon(t,150);}
  if(t.kind!=='agent')ckPaint();
}
const HOOK_ST={UserPromptSubmit:'working',Stop:'idle'};
const ckSigOf=a=>JSON.stringify([a.st,a.task,a.todo,a.last,a.ctx,a.err,a.subs,a.askKey,a.src,a.since]);
function ckApply(t,p){
  const a=ckOf(t),now=Date.now(),prev=a.st,sig0=ckSigOf(a);
  /* ended: until Claude Code shows up again in that window (claude run once more at its shell) */
  if(a.st==='ended'&&(t.state==='dead'||!(p.box||p.ask||p.st==='working')))return;
  if(p.box||p.ask||p.st==='working')a.seen=true;
  let scr=p.st;
  if(scr==='unknown')scr=a.seen?(p.gone?'ended':a.scr):'starting';
  if(scr!==a.scr){a.scr=scr;a.scrAt=now;}
  /* hooks win when newer than the screen's last change; a menu on screen always means waiting */
  const h=t.aid&&CK.hooks.get(t.aid);let st=scr;a.src='screen';
  /* the last Stop of this window's session, with what still ran then (a later Notification has no counts) */
  const stopped=h?.event==='Stop'&&h.ts>(a.stop?.ts||0)&&(!a.owed||h.session===a.owed);if(stopped)a.stop=h;
  /* (the Stop hook fires while background agents still run: the screen's waiting line outweighs that "idle") */
  if(h&&h.ts>a.scrAt&&scr!=='ended'&&!(p.ask&&p.ask.menu)){const hs=h.event==='Notification'?(h.kind==='permission'?'waiting':h.kind==='idle'?'idle':null):HOOK_ST[h.event];if(hs&&!(p.bg&&hs==='idle')){st=hs;a.src='hooks';}}
  /* typed in this window since its last turn ended: you are answering already, so a question in Claude's reply (read
     off the screen, or from the mod, whose read comes seconds late) is no "Needs you"; a menu on screen and the hooks'
     permission still are */
  const answering=prev!=='working'&&!!a.offAt&&(t.ckTypedAt||0)>a.offAt;
  if(answering&&a.src==='screen'&&st==='waiting'&&!p.ask?.menu)st='idle';
  let ask=st==='waiting'||st==='idle'?p.ask:null;
  if(answering&&ask&&!ask.menu)ask=null;
  /* the mod's questions and steps say more than a question read off the screen; a menu on screen comes first, and
     so does a question you have begun to answer */
  if((st==='waiting'||st==='idle')&&!answering&&!ask?.menu&&!(a.ask&&a.ask.kind!=='work'&&a.picks?.some(Boolean)))ask=wkAsk(t)||ask;
  if(st==='idle'&&ask)st='waiting';
  /* "Needs you" comes with a reply (the user's rule): straight out of work, a menu on screen, the hooks' permission, or
     the mod's read of the reply that just ended. A plain question read again later off a settled screen (a re-read after
     typing, a scroll, a resize) is no new reply. */
  const settled=prev==='done'||prev==='idle'||prev==='failed';
  if(st==='waiting'&&settled&&a.src==='screen'&&!ask?.menu&&ask?.kind!=='work'){st='idle';ask=null;}
  if(st==='waiting'&&!ask)ask={kind:'hook',q:'Claude needs you in this window',opts:[]};
  if(st==='idle'&&p.error&&a.worked)st='failed';
  else if(st==='idle'&&a.worked)st='done';
  if(p.task)a.task=p.task;if(p.todo)a.todo=p.todo;
  if(p.last)a.last=p.last;if(p.ctx!=null&&!t.sl)a.ctx=p.ctx;a.err=p.error;a.subs=st==='working'?p.subs:[];
  a.ask=st==='waiting'?ask:null;
  /* a new question shows the tray again and clears the picks */
  /* the key names the exact question: its kind, the tool and its command (two permission dialogs with the same
     question and options are still different answers), the question, the options */
  /* what you typed in the tray is yours: the question going away for a moment (Claude starting a turn on its own when a
     background task finished) keeps the picks for it, and the note stays until it is sent (ckAnswer clears both) */
  const ak0=a.askKey,ak=a.ask?JSON.stringify([a.ask.kind,a.ask.head||'',a.ask.cmd||'',a.ask.q,a.ask.opts,a.ask.items]):'';if(ak!==a.askKey){a.askKey=ak;a.trayOff=false;if(ak&&ak!==a.pickKey){a.pickKey=ak;a.picks=[];}}
  /* Nova AI's digest: the key changed while the window stayed waiting (no new note): its ask row follows (part 7693) */
  if(prev==='waiting'&&st==='waiting'&&ak!==ak0)dgRekey(t,ak0,ak);
  /* another question while the window stays waiting (a second permission menu right after the first): counted (askN), for the
     race (drWaits). The placeholder that becomes the menu, a menu that cannot be read for a moment, and the mod's words for a
     question of the screen are the same one */
  if(st!=='waiting')a.menuKey='';
  else if(a.ask.kind!=='hook'){if(a.menuKey&&ak!==a.menuKey)a.askN=(a.askN||0)+1;a.menuKey=a.ask.menu?ak:'';}
  if(st!==prev){
    a.st=st;a.since=now;clearTimeout(a.doneT);a.owed='';
    if(st==='ended')a.stop=null;
    if(st==='working'&&!a.runAt||st==='working'&&prev!=='working'&&prev!=='waiting'){a.runAt=now;a.endAt=0;}
    if(st==='working')a.worked=true;
    if(prev==='working'){a.offAt=now;capReply(now-(a.runAt||now));}
    if(st==='waiting')capCount('ask');
    if(prev==='working'&&st!=='working'&&st!=='waiting')a.endAt=now;
    /* turning to waiting is rare and the one state a wrong reading costs the user: always logged, with why (no screen text) */
    if(st==='waiting')log.info('agents','state',{from:prev,to:st,src:a.src,scr:p.st,box:!!p.box,lines:p.n,below:p.below,ask:p.ask?.kind||'',menu:!!p.ask?.menu,
      hook:h?.event||'',hookKind:h?.kind||'',hookAge:h?Math.round((now-h.ts)/1000):null,scrAge:Math.round((now-a.scrAt)/1000),busy:t.state==='busy'});
    else log.debug('agents','state',{from:prev,to:st,src:a.src});
    /* just answered: the screen may still show the question for a moment, so no second ping for it */
    if(st==='waiting'&&!(now<(a.quietUntil||0)&&a.askKey===a.answeredKey))ckNotify(t,'waiting',a.ask?.q||'');
    else if(st==='done'&&prev==='working')ckDoneNote(t,h);
    else if(st==='failed')ckNotify(t,'failed',a.err||a.last||'');
    if(st==='waiting'&&CK.cyc>=0)CK.cyc=Math.min(CK.cyc,ckWaiting().length-1);
    if(st==='ended'){CK.sess.delete(t.aid);slEnd(t);}
    ckDot(t);
  }
  /* still done, and the turn that a finish waited for has ended now */
  else if(stopped&&a.owed&&st==='done')ckDoneSay(t);
  /* Nova AI's pad: the to-dos sent to this window follow it (a state change only) */
  if(a.st!==prev)nsAgentState(t,prev,a.st);
  /* Nova AI's task card: the tasks handed to this window follow it (part 76991; a state change only) */
  if(a.st!==prev)tkAgentState(t,prev,a.st);
  /* Nova AI's digest: a question answered marks its row (part 7693) */
  if(a.st!==prev)dgState(t,prev,a.st,ak0);
  /* repaint only when something shown changed */
  if(ckSigOf(a)!==sig0){ckPaint();tkSeen(t);}
}
/* the window's dot and its bar button follow the agent's state (amber while it waits) */
function ckDot(t){
  brTold(t);
  const a=t.ag,wait=(a?.st||t.aiSt)==='waiting'||!!t.tmWait,extra=wait?' waiting':a?.st==='failed'?' failed':'';
  const d=t.el.querySelector('.bar .state');if(d)d.className='state '+t.state+(t.state==='dead'?'':extra||'');
  const b=[...strip.querySelectorAll('.items button')].find(x=>x._tile===t);
  if(b){b.querySelector('.state').className='state '+t.state+(t.state==='dead'?'':extra||'');b.classList.toggle('waiting',wait);b.classList.toggle('failed',a?.st==='failed');if(b._over)hubOverMark();}
  t.el.classList.toggle('need',wait);
}
/* ---- hooks (Nova app): one state file per window under the agents folder, watched ---- */
/* true: they were read */
async function ckHooksRead(){
  if(!IN_TAURI||!desktop?.nova?.agentsStates)return;
  /* a window's hooks belong to the first Claude session that reported there: a nested claude (claude -p run by
     that Claude inherits NOVA_AGENT_ID) writes the same file with another session id, which is ignored */
  try{const list=await desktop.nova.agentsStates(),next=new Map();
    for(const s of list){const known=CK.sess.get(s.id);
      if(!known&&s.session)CK.sess.set(s.id,s.session);
      /* another session id: a nested claude while this one works is ignored; a new session after /clear (the
         window not working) takes the window over */
      if(known&&s.session&&s.session!==known){const w=tiles.find(x=>x.aid===s.id);
        if(w?.ag?.st==='working'){const keep=CK.hooks.get(s.id);if(keep)next.set(s.id,keep);continue;}
        CK.sess.set(s.id,s.session);}
      /* (not a state from before Claude ended there) */
      const w=tiles.find(x=>x.aid===s.id);if(w&&s.ts>(w.slFrom||0))plcSession(w,CK.sess.get(s.id));
      next.set(s.id,s);}
    CK.hooks=next;for(const t of tiles)ttTurns(t,next.get(t.aid));
    for(const t of ckAgents())if(CK.hooks.has(t.aid))ckScan(t);
    for(const t of tiles)if(t.ai==='codex')aiHook(t,next.get(t.aid));
    return true;}
  catch(e){log.warn('agents','hook states could not be read',{reason:e?.message??String(e)});}
}
async function ckHooksStart(){
  if(!IN_TAURI)return;
  cxStart();
  try{const i=await desktop.nova.agentsInfo();CK.dir=i.dir;SL.path=i.settings||'';await tmStart();
    amRead();const read=async()=>{tmRead();await ckHooksRead();slRead();wkRead();};
    let t=0;await desktop.nova.agentsWatch(()=>{clearTimeout(t);t=setTimeout(read,60);});read();}
  catch(e){log.warn('agents','hook watcher failed',{reason:e?.message??String(e)});}
}
/* ---- the status row (Claude Code's status line, drawn by Nova) ----
   A Claude window Nova opens starts with `claude --settings <file>` (slCmd): that file's status line is this Nova
   (nova.exe --status-line, statusline.rs). It writes the window's numbers to <agents dir>\<id>.status, runs the user's
   own status line unseen, and prints nothing. The hook watcher sees the file. t.sl is the window's newest reading; the
   limits are the account's, so every row shows the newest reading of any window. Git comes from what Nova already knows. */
const SL={path:'',lim:null,timer:0};
const SL_SHELLS=new Set(['pwsh','powershell','cmd','gitbash','vsps','vscmd']);
/* the line typed to start Claude. Only a plain `claude ...` with no --settings of its own, in a shell that takes a
   Windows path, and only a path every one of them reads as it is between double quotes. role: the window's word in a team.
   Such a window always gets the team's guard, with the row off by a file that has only that (statusline.rs) */
function slCmd(cmd,sh,role=''){
  const off=SET.claudeRow===false;
  if(off&&(!role||role==='helper')||!SL.path||!SL_SHELLS.has(shellBase(sh?.id))||!/^claude(?:\.exe|\.cmd)?(?=\s|$)/i.test(cmd)||/\s--settings\b/.test(cmd))return cmd;
  const p=(off?SL.path.replace(/window\.json$/,'window-team.json'):lookTerm()==='light'?SL.path.replace(/window\.json$/,'window-light.json'):SL.path).replace(/\\/g,'/');if(!/^[\p{L}\p{N} _.:/()~-]+$/u.test(p))return cmd;
  return cmd.replace(/^\S+/,m=>`${m} --settings "${p}"`);
}
/* ---- the mic button beside Claude's prompt (round 23, variant 3) ----
   Nova's window settings turn Claude Code's voice dictation on in tap mode, so a click types the Space that starts and
   stops it. What the window shows is read from the screen, only while the button is in use. It comes with the status row
   (the sign that Claude runs with Nova's settings) and goes when Claude ends. */
const MIC_SVG='<span class="dot"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg></span>';
/* MIC_BUSY: dictation writing down what was said. Claude's own spinner ("Processing... (12s, esc to interrupt)") is
   not it: that kept the button on Writing, refusing clicks, for up to 30 s (the user, 2026-12-07) */
const MIC_REC=/\bREC\b[^\n]{0,6}tap to send|listening\u2026[^\n]{0,6}tap to send/i,MIC_BUSY=/(?:Transcribing|processing)\u2026(?!\s*\()/i,MIC_WAIT=4000;
/* a click on Talk while Nova AI's talk is live or starting ends it, and dictation starts once her microphone is let go
   (the user, 2026-12-07), at most this long after the click */
const MIC_NOVA_MS=2000;
function micScreen(t){
  /* the last lines with text: a new session draws at the top of a tall window, not on its last rows */
  const b=t.term.buffer.active,out=[];
  for(let y=b.baseY+t.term.rows-1;y>=b.baseY&&out.length<10;y--){const s=b.getLine(y)?.translateToString(true)||'';if(s.trim())out.unshift(s);}
  const s=out.join('\n');return MIC_REC.test(s)?'rec':MIC_BUSY.test(s)?'busy':'';
}
function micAdd(t){
  /* the app only: the demo has no microphone behind it */
  if(!IN_TAURI||t.mic||!t.term||t.kind!=='agent')return;
  const b=document.createElement('button');b.type='button';b.className='mic';b.innerHTML=MIC_SVG+'<span class="mic-t"></span>';
  /* the press is the button's from pointerdown to pointerup (pointer capture), and the release acts: the browser's
     click needs the release on the button too, and the button shrinks while pressed (:active), so a release at its
     edge made no click and the click did nothing at all (the user, 2026-12-07) */
  b.addEventListener('pointerdown',e=>{e.preventDefault();e.stopPropagation();if(e.button)return;
    const m=t.mic;if(!m)return;m.down=e.pointerId;try{b.setPointerCapture(e.pointerId);}catch{}});
  b.addEventListener('pointerup',e=>{e.stopPropagation();const m=t.mic;if(!m||m.down!==e.pointerId)return;m.down=null;
    const r=b.getBoundingClientRect(),near=e.clientX>=r.left-12&&e.clientX<=r.right+12&&e.clientY>=r.top-12&&e.clientY<=r.bottom+12;
    if(near){m.upAt=performance.now();micClick(t,e.isTrusted);}else log.info('agents','mic press left',{});});
  b.addEventListener('pointercancel',()=>{const m=t.mic;if(m&&m.down!=null){m.down=null;log.info('agents','mic press cancelled',{});}});
  /* the keyboard's click (Enter or Space on the button: detail 0); a mouse's click was handled at the release */
  let held=false;b.addEventListener('keydown',e=>{held=e.repeat;});
  b.addEventListener('click',e=>{e.stopPropagation();if(e.detail===0&&performance.now()-(t.mic?.upAt??-1e9)>400)micClick(t,e.isTrusted&&!held);});
  t.mic={b,st:'idle',timer:0,since:0,asked:0,down:null,upAt:-1e9,nova:false};micShow(t,'idle');micMount(t);
}
/* the button is the first thing in the status row; it waits detached until the row is drawn (slPaint calls this too) */
function micMount(t){
  const m=t.mic,row=t.slEl;if(!m||!row||m.b.parentNode===row.firstChild)return;
  row.firstChild.prepend(m.b);row.classList.add('has-mic');
}
function micRemove(t){if(!t.mic)return;clearTimeout(t.mic.timer);t.mic.b.remove();t.mic=null;t.slEl?.classList.remove('has-mic');novaWakeHold();}
function micShow(t,st){
  const m=t.mic;if(st==='rec'&&m.st!=='rec')m.since=Date.now();m.st=st;m.b.dataset.st=st;
  const s=Math.floor((Date.now()-m.since)/1000),time=st==='rec'?Math.floor(s/60)+':'+String(s%60).padStart(2,'0'):'';
  m.b.querySelector('.mic-t').textContent={idle:'Talk',wait:'Starting',rec:time+' Send',busy:'Writing'}[st];
  const say={idle:'Talk to Claude',wait:'Starting the microphone',rec:'Recording. Click to send, Esc cancels',busy:'Writing down what you said'}[st];
  m.b.dataset.key='win.talk';m.b.dataset.tl=say;hkHint(m.b);m.b.setAttribute('aria-label',say);m.b.setAttribute('aria-pressed',String(st==='rec'));
  /* dictation has the microphone: the wake word listener holds meanwhile */
  novaWakeHold();
}
/* a click on Talk that does nothing always says why: a toast, and a reason code in the log (never text) */
function micRefuse(reason,msg,ms){log.info('agents','mic refused',{reason});toast(msg,ms);}
/* own: the user's own press, not one that Nova makes later or a key that is held down */
function micClick(t,own=false){
  const m=t.mic;if(!m||t.state==='dead'){micRefuse('ended','Talk is not ready in this window');return;}
  /* one microphone at a time: a click here ends Nova AI's talk and dictation starts after it (the user, 2026-12-07) */
  if(m.nova){micRefuse('nova-stopping','Nova AI is stopping. Dictation starts in a moment');return;}
  if(IN_TAURI&&(NOVA.live||NOVA.starting)){micAfterNova(t);return;}
  if(m.st==='wait'){micRefuse('starting','The microphone is still starting');return;}
  if(m.st==='busy'){micRefuse('writing','Claude is still writing down what you said');return;}
  if(m.st==='idle'){
    if(t.ag?.st==='waiting'){micRefuse('waiting','Claude is waiting for an answer. Answer it first',3200);return;}
    m.asked=Date.now();micShow(t,'wait');log.info('agents','mic start',{});
  }else{m.since=Date.now();micShow(t,'busy');log.info('agents','mic send',{});/* a message of the user's, as Enter is one (ttSends, part 3241) */if(own&&ttOf(t))ttSent(t);}
  t.sess.write(' ');t.term.focus();micWatch(t);
}
/* Nova AI's talk ends (her voice stops at once) and dictation starts when Rust has let her microphone go (her ended
   event), or says why not after MIC_NOVA_MS */
function micAfterNova(t){
  const m=t.mic,t0=performance.now();m.nova=true;log.info('agents','mic ends nova',{starting:!!NOVA.starting});
  if(novaSpeaking())novaHush();
  novaStop();
  const step=()=>{
    if(t.mic!==m||!tiles.includes(t))return;
    if(t.state==='dead'){m.nova=false;return;}
    if(!NOVA.live&&!NOVA.starting){m.nova=false;log.info('agents','mic after nova',{ms:Math.round(performance.now()-t0)});micClick(t);return;}
    if(performance.now()-t0>MIC_NOVA_MS){m.nova=false;micRefuse('nova','Nova AI did not stop in time. Click Talk again',4000);return;}
    setTimeout(step,50);};
  setTimeout(step,50);
}
function micWatch(t){
  const m=t.mic;clearTimeout(m.timer);
  m.timer=setTimeout(()=>{
    if(t.mic!==m||!tiles.includes(t))return;
    const seen=micScreen(t);
    if(m.st==='wait'){
      if(seen==='rec')micShow(t,'rec');
      else if(Date.now()-m.asked>MIC_WAIT){
        /* no recording came: take the typed space back */
        t.sess.write('\x7f');micShow(t,'idle');log.warn('agents','mic did not start',{});
        toast('Voice did not start. It needs an empty prompt; type /voice in this window to check it',5200);return;}
    }else if(m.st==='rec'){
      if(seen==='rec')micShow(t,'rec');else if(seen==='busy'){m.since=Date.now();micShow(t,'busy');}else{micShow(t,'idle');return;}
    }else if(m.st==='busy'){
      /* the screen may still say REC for a moment after the second Space */
      const ms=Date.now()-m.since;if((!seen&&ms>600)||ms>30000){micShow(t,'idle');return;}
    }
    micWatch(t);
  },250);
}
function slTake(list){
  for(const s of list)if((s.five||s.seven)&&s.ts>(SL.lim?.ts||0))SL.lim={ts:s.ts,five:s.five,seven:s.seven};
  for(const s of list){const t=ckAgents().find(x=>x.aid===s.id);
    if(!t||s.ts<=(t.slFrom||0)||s.ts<=(t.sl?.ts||0))continue;
    t.sl=s;ckOf(t).ctx=Math.round(s.pct);micAdd(t);}
  ckPaint();ugPaint();
}
async function slRead(){
  if(!IN_TAURI||!SL.path)return;
  try{slTake(await desktop.nova.agentsStatus());}catch(e){log.warn('agents','status could not be read',{reason:e?.message??String(e)});}
}
/* Claude ended: the row goes, and an older reading never brings it back */
function slEnd(t){t.slFrom=Date.now();t.sl=null;wkClear(t);micRemove(t);}
const slCol=p=>p>=80?'var(--red)':p>=50?'var(--yellow)':'var(--green)';
const slNum=n=>n>=1e6?(n/1e6).toFixed(1)+'M':n>=1000?Math.round(n/1000)+'k':String(n);
/* "1:00pm", or "Sun 1:00pm" on another day */
function slReset(at){
  const d=new Date(at*1000),h=d.getHours(),s=(h%12||12)+':'+String(d.getMinutes()).padStart(2,'0')+(h<12?'am':'pm');
  return d.toDateString()===new Date().toDateString()?s:d.toLocaleDateString('en-US',{weekday:'short'})+' '+s;
}
/* a limit whose window is over is not known until Claude Code reports again */
const slLive=l=>l&&(!l.at||l.at*1000>Date.now())?l:null;
function slLimit(name,l){
  l=slLive(l);if(!l)return '';const p=Math.round(l.pct);
  return `<span class="lim${p>=80?' hot':''}" style="--lc:${slCol(p)}" data-tip="${name==='5h'?'5-hour':'7-day'} limit: ${p}% used${l.at?', resets '+slReset(l.at):''}">${name}<span class="tr"><i style="width:${p}%"></i></span><b>${p}%</b>${l.at?`<span class="rs">${slReset(l.at)}</span>`:''}</span>`;
}
function slPaint(t){
  const s=t.sl;let el=t.slEl;
  if(!s&&!t.wk||!t.term){if(el){t.slRO?.disconnect();t.slRO=null;el.remove();t.slEl=t.wkChip=null;t.slH='';t.body.style.removeProperty('--rowh');t.onFit();}return;}
  const p=s?Math.round(s.pct):0,h=[s?esc(s.model):'',s?`<span data-tip="Context: ${p}% full" style="display:contents">${ckRing(p,slCol(p))}</span>`:'',s?.size?`${slNum(s.used)} / ${slNum(s.size)}`:'',
    /* in the app the limits are in the top bar (442); the demo has none */
    IN_TAURI?'':slLimit('5h',SL.lim?.five)+slLimit('7d',SL.lim?.seven)],sig=h.join('\u0001');
  if(el&&sig===t.slH)return;
  if(!el){el=document.createElement('div');el.className='ck-row';el.setAttribute('role','group');el.setAttribute('aria-label','Claude status');
    el.innerHTML=`<div><span class="mo"></span><span class="ck-cx"></span><span class="tok"></span>${WK_CELLS}<span class="lims"></span></div>`;
    /* the window closed meanwhile */
    const at=t.picEl||t.term?.element?.closest('.term');if(!at)return;at.after(el);t.slEl=el;t.wkChip=el.querySelector('.wk-chip');micMount(t);
    el.addEventListener('click',e=>wkRowClick(t,e));
    for(const x of t.wkList||[])if(!x.kind&&!x.gone)wkFace(t,x,false);wkChipPaint(t);
    /* the row wraps and unwraps: the terminal gets the rest, and the tray and the drawer sit above it */
    let was=0;t.slRO=new ResizeObserver(()=>{const n=el.offsetHeight;if(!n||n===was)return;was=n;t.body.style.setProperty('--rowh',n+8+'px');t.onFit();});t.slRO.observe(el);}
  t.slH=sig;['mo','ck-cx','tok','lims'].forEach((c,i)=>{const e=el.querySelector('.'+c);if(e._h!==h[i]){e._h=h[i];e.innerHTML=h[i];}});
  wkCells(t);slTimer();
}
/* one timer, for the next limit that starts over */
function slTimer(){
  clearTimeout(SL.timer);const at=[SL.lim?.five,SL.lim?.seven].map(l=>slLive(l)?.at||0).filter(Boolean);
  if(at.length)SL.timer=setTimeout(()=>{ckPaint();slTimer();},Math.min(Math.min(...at)*1000-Date.now()+1000,864e5));
}
/* the demo's reading */
const slDemo=id=>{const now=Date.now();return{id,ts:now,cache:Math.floor(now/1000)+42*60-5,model:'Opus 5.5',effort:'medium',used:120000,size:1000000,pct:12,five:{pct:2,at:Math.floor(now/1000)+9000},seven:{pct:17,at:Math.floor(now/1000)+4*86400}};};
/* ---- what runs under a Claude window: the drawer (round 17) ----
   mockups/round17: 2-drawer, moving as 2b and 2a together: the crabs live in the row; open the drawer and they leap
   out, each onto the line of its own card, and walk to where their work is; close it and they leap back.
   t.wk is the window's newest reading, from one of two sources (work.rs reads both):
   - a Claude Code mod (the watch mod). Nova sets NOVA_WORK=1 in the windows that have a row, so the mod leaves its
     pane and band closed and writes <id>.<session>.work; clicks go back through <id>.<session>.do (agents_click).
     Its file is written at least every 30 s; after WK.STALE without one it no longer counts.
   - else Nova's own hooks: which subagents run, and Claude Code's list of background work after each reply. No
     steps, no cache switch, nothing to stop.
   t.wkList are the cards (one object each, with its elements); wkSync brings them in line. Nothing here is logged
   but counts. A click plays the drawer, a key opens it at once, and reduced motion only fades. */
const WK={STALE:120000,ANSWER:12000,DAY:864e5,sm:store.get('canvas-terminal-work-fold')===true,again:0};
const wkLive=t=>!!t.wk?.mod&&Date.now()-t.wk.ts<WK.STALE;
const WK_KINDS={
 'claude':['#D97757',['..K.KK.K..','..KKKKKK..','..KKRRKK..'],{K:'#FACC15',R:'#EF4444'}],
 'general-purpose':['#5AA9F2',['..RR..GG..','....YY....','..PPPPPP..'],{R:'#EF4444',G:'#22C55E',Y:'#FACC15',P:'#8B5CF6'}],
 'Explore':['#2DD4BF',['...KKKK...','..NNNNNN..','KKKKKKKKKK'],{K:'#E2CF9A',N:'#8B6F3E'}],
 'Plan':['#A78BFA',['...YYYY...','...YWWY...','....GG....'],{Y:'#FACC15',W:'#FEF9C3',G:'#9CA3AF'}],
 'code-simplifier':['#F472B6',['..S....S..','....SS....','..RR..RR..'],{S:'#E5E7EB',R:'#EF4444'}],
 'log-analyzer':['#F5B942',['...HhHh...','..hHhHhH..','.HHHHHHHH.'],{H:'#7A4E2D',h:'#A9744A'}],
 'claude-code-guide':['#A3E635',['.WWW..WWW.','.WLWWWWLW.','..CCCCCC..'],{W:'#F8FAFC',L:'#94A3B8',C:'#2563EB'}],
 'context-ow-verify':['#E7E5E4',['.......GG.','.GG...GG..','..GGGGG...'],{G:'#22C55E'}],
 'context-ow-fixer':['#EF4444',['...YYYY...','..YYYYYY..','.yyyyyyyy.'],{Y:'#FACC15',y:'#CA8A04'}],
 'statusline-setup':['#94A3B8',['..O.OO.O..','.OOO..OOO.','..O.OO.O..'],{O:'#FB923C'}]};
const WK_BODY=['.BBBBBBBB.','.BEBBBBEB.','DBBBBBBBBD','.BBBBBBBB.'],WK_LEGS=['.D.D..D.D.','D.D....D.D'];
const WK_MACH={
 shell:['command','#4ADE80',{T:'#64748B',K:'#0F1A12',G:'#4ADE80',C:'#E5E7EB'},['TTTTTT','KGKKKK','KKGKKK','KGKCCK'],['TTTTTT','KGKKKK','KKGKKK','KGKKKK']],
 workflow:['workflow','#C084FC',{A:'#C084FC',a:'#4C2F66',B:'#F472B6',b:'#6B2A4A',L:'#6B7280',c:'#1C5C55'},['AA..bb','AA..bb','.LLLL.','..cc..'],['aa..BB','aa..BB','.LLLL.','..cc..']],
 monitor:['monitor','#FB7185',{R:'#FB7185'},['...R..','..R.R.','RR...R','......'],['.R....','R.R...','...R.R','....R.']],
 cron:['scheduled','#7AA2F7',{B:'#7AA2F7',W:'#E0E7FF',H:'#1E293B'},['.BBBB.','BWHWWB','BWHWWB','.BBBB.'],['.BBBB.','BWWWWB','BWHHWB','.BBBB.']],
 watch:['page watch','#FBBF24',{P:'#F8FAFC',F:'#CBD5E1',L:'#94A3B8',E:'#FBBF24'},['PPPPF.','PLLLP.','PLLPPE','PPPPP.'],['PPPPF.','PLLLP.','PLLPP.','PPPPP.']]};
const WK_TASK=['task','#94A3B8',{S:'#94A3B8',D:'#E5E7EB'},['SSSSSS','S.DD.S','S.DD.S','SSSSSS'],['SSSSSS','S....S','S....S','SSSSSS']];
const WK_HARD={low:['light','#4ADE80'],medium:['medium','#60A5FA'],high:['heavy','#FB923C'],xhigh:['heavy','#FB923C'],max:['heavy','#FB923C']};
const WK_FLAG='<svg class="flag" viewBox="0 0 7 13" shape-rendering="crispEdges" aria-hidden="true"><path fill="#cbd5e1" d="M0 0h1v13H0z"/><path fill="#30D158" d="M1 1h6v1H6v1H5v1h1v1h1v1H1z"/></svg>';
const WK_PARTY=['#FACC15','#30D158','#64D2FF','#F472B6','#FB923C'];
const wkPx=(rows,col,y0=0)=>rows.map((r,y)=>[...r].map((c,x)=>c==='.'?'':`<rect x="${x}" y="${y+y0}" width="1.03" height="1.03" fill="${col(c)}"/>`).join('')).join('');
/* an agent type's crab: a plugin's "name:type" is its type; one we do not know gets a party hat colored by its name */
function wkLook(type){
  const k=Object.hasOwn(WK_KINDS,type)?type:String(type).split(':').pop();let body,hat,pal;
  if(Object.hasOwn(WK_KINDS,k))[body,hat,pal]=WK_KINDS[k];
  else{let h=0;for(const c of String(type))h=(h*31+c.charCodeAt(0))>>>0;h%=360;body=`hsl(${h} 72% 64%)`;hat=['....W.....','....HH....','...HHHH...'];pal={W:'#F8FAFC',H:`hsl(${(h+160)%360} 85% 62%)`};}
  return {body,dark:`color-mix(in srgb,${body} 62%,black)`,hat,pal};
}
function wkCrab(type){
  const l=wkLook(type),col=c=>c==='B'?l.body:c==='D'?l.dark:c==='E'?'#121212':l.pal[c];
  return `<svg viewBox="0 0 10 8" shape-rendering="crispEdges" aria-hidden="true">${wkPx([...l.hat,...WK_BODY],col)}<g class="wk-f">${wkPx([WK_LEGS[0]],col,7)}</g><g class="wk-b">${wkPx([WK_LEGS[1]],col,7)}</g></svg>`;
}
const wkMach=k=>Object.hasOwn(WK_MACH,k)?WK_MACH[k]:[String(k||'task'),...WK_TASK.slice(1)];
function wkMachine(k){const [,,pal,a,b]=wkMach(k),col=c=>pal[c];
  return `<svg viewBox="0 0 6 4" shape-rendering="crispEdges" aria-hidden="true"><g class="wk-f">${wkPx(a,col)}</g><g class="wk-b">${wkPx(b,col)}</g></svg>`;}

/* ---- motion ---- */
const WK_OUT='cubic-bezier(.23,1,.32,1)',WK_DRAWER='cubic-bezier(.32,.72,0,1)',WK_MOVE='cubic-bezier(.77,0,.175,1)';
/* a spring as a CSS easing (bounce 0.1 to 0.3), so it runs off the main thread */
const wkSpring=b=>{const z=1-b,w0=6.9/z,wd=w0*Math.sqrt(1-z*z),f=t=>1-Math.exp(-z*w0*t)*(Math.cos(wd*t)+(z*w0/wd)*Math.sin(wd*t));
  return 'linear('+Array.from({length:41},(_,i)=>i===40?1:f(i/40).toFixed(4)).join(',')+')';};
const WK_POP=wkSpring(.28),WK_SOFT=wkSpring(.15);
/* nobody sees it: a hidden page, or a folded or minimized window */
const wkUnseen=t=>document.hidden||away(t);
const wkStill=t=>RM.matches||wkUnseen(t);
/* an animation's end; never waits for one that a hidden window holds up */
const wkEnd=(a,ms)=>Promise.race([a.finished.catch(()=>{}),ckSleep(ms+300)]);
function wkPlay(t,el,kf,o={}){
  if(!el?.isConnected||wkUnseen(t)||RM.matches&&!o.fade)return Promise.resolve();
  if(RM.matches)kf=[{opacity:kf[0].opacity},{opacity:kf.at(-1).opacity}];
  const d={duration:300,easing:WK_OUT,fill:'backwards',...o};delete d.fade;return wkEnd(el.animate(kf,d),d.duration+(d.delay||0));
}
/* to a state from wherever it is now, so a click half way turns it around */
function wkGo(t,el,to,o={}){
  const cs=getComputedStyle(el),from={};for(const k in to)from[k]=cs[k];el._go?.cancel();Object.assign(el.style,to);
  if(o.now||wkUnseen(t))return Promise.resolve();
  const d=RM.matches?{duration:160,easing:'ease'}:{duration:o.duration||300,easing:o.easing||WK_OUT};
  const a=el._go=el.animate(RM.matches?[{opacity:from.opacity},{opacity:to.opacity}]:[from,to],d);return wkEnd(a,d.duration);
}
/* what stays glides to its new place when something joins or leaves */
function wkFlip(t,els,change){
  const list=wkStill(t)?[]:[...els],was=list.map(x=>x.getBoundingClientRect());change();
  list.forEach((x,i)=>{if(!x.isConnected||!was[i].width)return;const r=x.getBoundingClientRect(),dx=was[i].left-r.left,dy=was[i].top-r.top;
    if(r.width&&(dx||dy))wkPlay(t,x,[{transform:`translate(${dx}px,${dy}px)`},{transform:'none'}],{duration:480,easing:WK_SOFT});});
}
const wkAt=(t,el)=>{const a=t.body.getBoundingClientRect(),r=el.getBoundingClientRect();return [r.left-a.left+r.width/2,r.top-a.top+r.height/2,r.width];};
/* where a crab stands at the start of its line, whatever moves now (layout knows nothing of transforms) */
function wkHome(t,x){let l=x.ic.offsetWidth/2,y=x.ic.offsetHeight/2;for(let e=x.ic;e&&e!==t.body;e=e.offsetParent){l+=e.offsetLeft;y+=e.offsetTop;if(e===t.wkD.el)y-=e.scrollTop;}return [l,y,x.ic.offsetWidth];}
function wkFx(t){if(!t.wkX){t.wkX=document.createElement('div');t.wkX.className='wk-x';t.wkX.setAttribute('aria-hidden','true');t.body.appendChild(t.wkX);}return t.wkX;}
async function wkLeap(t,type,[x0,y0,w0],[x1,y1,w1],o={}){
  if(wkStill(t))return;const h=o.h??Math.min(150,60+Math.abs(x1-x0)*.16),f=document.createElement('span');f.className='fly';f.innerHTML=wkCrab(type);wkFx(t).appendChild(f);
  await wkPlay(t,f,Array.from({length:21},(_,i)=>{const k=i/20,s=(w0+(w1-w0)*k)/40;
    return {transform:`translate(${(x0+(x1-x0)*k-20).toFixed(1)}px,${(y0+(y1-y0)*k-h*4*k*(1-k)-16).toFixed(1)}px) rotate(${((o.spin||0)*k).toFixed(1)}deg) scale(${s.toFixed(3)})`};}),
    {duration:o.duration||520,easing:'linear',delay:o.delay||0,fill:'both'});
  f.remove();
}
const wkLand=(t,el)=>wkPlay(t,el,[{transform:'scale(1.24,.72)'},{transform:'scale(.9,1.14)',offset:.4},{transform:'scale(1.05,.95)',offset:.7},{transform:'none'}],{duration:420});
const wkHop=(t,el,h)=>wkPlay(t,el,[{transform:'scale(1.12,.86)'},{transform:`translateY(${-h}px) scale(.95,1.08)`,offset:.4},{transform:'scale(1.12,.88)',offset:.78},{transform:'none'}],{duration:380});
const wkBump=t=>wkPlay(t,t.wkChip,[{transform:'scale(1.09,.92)'},{transform:'scale(.98,1.03)',offset:.5},{transform:'none'}],{duration:300});
const wkWash=(t,x)=>wkPlay(t,x.el.querySelector('.wk-w'),[{opacity:0},{opacity:.85,offset:.3},{opacity:0}],{duration:800,easing:'ease'});
/* pixels: up like confetti, or a crab falling apart */
function wkBits(t,[x,y],cols,{n=26,up=true,spread=0}={}){
  if(wkStill(t))return;const fx=wkFx(t);n=Math.min(n,90-fx.childElementCount);
  for(let i=0;i<n;i++){const b=document.createElement('i');b.className='bit';b.style.background=cols[i%cols.length];fx.appendChild(b);
    const a=up?-Math.PI*(.12+.76*Math.random()):Math.random()*Math.PI*2,v=(up?70:18)+Math.random()*(up?110:30),dx=Math.cos(a)*v,dy=Math.sin(a)*v,g=up?150:90,sx=x+spread*(Math.random()-.5),sy=y+spread*.8*(Math.random()-.5);
    wkPlay(t,b,Array.from({length:9},(_,k)=>{const p=k/8;return {transform:`translate(${(sx+dx*p).toFixed(1)}px,${(sy+dy*p+g*p*p).toFixed(1)}px) rotate(${Math.round(p*260)}deg)`,opacity:p<.6?1:(1-p)/.4};}),
      {duration:700+Math.random()*300,easing:'linear'}).then(()=>b.remove());}
}
function wkRoll(t,el,v){if(el.textContent===String(v))return;el.textContent=v;wkPlay(t,el,[{transform:'translateY(70%)',opacity:0},{transform:'none',opacity:1}],{duration:260});}

/* ---- reading ---- */
const wkS=(v,n=120)=>String(v??'').slice(0,n),wkN=v=>Number.isFinite(+v)?+v:0,wkL=v=>Array.isArray(v)?v.slice(0,40):[];
/* a button that only says "a" or "2" tells nobody what it means: such a question takes a typed answer instead
   (the watch mod checks the same, clearOptions in hooks/waiting.ts) */
const wkOpts=v=>{const o=wkL(v).slice(0,5).map(o=>({k:wkS(o?.key,8),label:wkS(o?.label,30)})).filter(o=>o.k);return o.some(x=>!x.label.trim()&&/^\W*(?:[a-z]|\d+)\W*$/i.test(x.k))?[]:o;};
function wkFromMod(f){
  const c=f.cache||{};
  return {mod:true,ts:wkN(f.ts),session:wkS(f.session,64),
    cache:{at:wkN(c.at),tokens:wkN(c.tokens),held:wkN(c.held),ping:wkN(c.ping)},
    auto:f.auto&&typeof f.auto.enabled==='boolean'?{on:f.auto.enabled,label:wkS(f.auto.label,40),why:wkS(f.auto.reason,160),...amChoice(f.auto),own:f.auto.own===true}:null,
    agents:wkL(f.agents).map(a=>({k:'a'+wkS(a.id),id:wkS(a.id),type:wkS(a.type,60),title:wkS(a.title),model:wkS(a.model,40),ef:wkS(a.effort,12),n:wkN(a.steps),est:wkN(a.est),tokens:wkN(a.tokens),pct:wkN(a.pct),since:wkN(a.since),stop:true})),
    items:wkL(f.items).map(i=>({k:'i'+wkS(i.id),id:wkS(i.id),kind:wkS(i.kind,20),title:wkS(i.title),detail:wkS(i.detail),since:wkN(i.since),next:wkN(i.next),stop:!!i.stop})),
    waiting:wkL(f.waiting).slice(0,4).map(w=>({t:wkS(w.text),step:w.kind==='action',opts:wkOpts(w.options)})).filter(w=>w.t),
    busy:f.busy&&typeof f.busy==='object'?f.busy:{},ended:wkL(f.ended)};
}
function wkFromHooks(files){
  const jobs=files.filter(f=>f.kind==='jobs').at(-1);
  return {mod:false,ts:wkN(files.at(-1)?.ts),session:wkS(files.at(-1)?.session,64),cache:null,auto:null,waiting:[],busy:{},ended:[],
    agents:files.filter(f=>f.kind==='sub').map(a=>({k:'a'+wkS(a.agent),id:wkS(a.agent),type:wkS(a.type,60)||'agent',title:wkS(a.type,60)||'Agent',model:'',ef:'',n:null,est:0,tokens:0,pct:0,since:wkN(a.ts),stop:false})),
    items:wkL(jobs?.items).map(i=>({k:'i'+wkS(i.id),id:wkS(i.id),kind:wkS(i.kind,20),title:wkS(i.title),detail:wkS(i.detail),since:0,next:0,stop:false}))};
}
/* every window's newest reading. A nested claude -p inherits the window's id, so the window's own session (as its
   hooks know it) comes first, else the newest one */
function wkTake(list){
  const now=Date.now();for(const t of tiles)if(t.ai==='codex')aiSubs(t,list);
  for(const t of ckAgents()){
    if(!t.wkOn)continue;
    const mine=list.filter(f=>f.id===t.aid&&f.ts>(t.slFrom||0)),own=CK.sess.get(t.aid);
    const mods=mine.filter(f=>f.kind==='work'&&now-f.ts<WK.STALE),mod=mods.find(f=>f.session===own)||mods.at(-1);
    /* no hooks: the mod says which session this is, when only one reports */
    if(!own&&mods.length===1)plcSession(t,mods[0].session);
    let wk=null;
    if(mod)wk=wkFromMod(mod);
    else{const rest=mine.filter(f=>f.kind!=='work'),s=rest.some(f=>f.session===own)?own:rest.at(-1)?.session,its=rest.filter(f=>f.session===s);if(its.length)wk=wkFromHooks(its);}
    wkSet(t,wk);
  }
}
function wkSet(t,wk){
  const was=JSON.stringify(t.wk?.waiting||[]);t.wk=wk;
  const key=JSON.stringify(wk?.waiting||[]);if(key==='[]')t.wkDone='';
  wkSync(t);
  if(key!==was&&t.term)ckScan(t);
}
async function wkRead(){
  if(!IN_TAURI||!SL.path)return;
  try{wkTake(await desktop.nova.agentsWork());}catch(e){log.warn('agents','work could not be read',{reason:e?.message??String(e)});}
}
/* a click for the mod; its time is its number, and the mod never acts on an old one */
function wkClick(t,c){
  if(!REAL)return wkDemoClick(t,c);
  if(!wkLive(t))return;
  t.wkNo=Math.max(Date.now(),(t.wkNo||0)+1);t.wkClicks=[...(t.wkClicks||[]),{...c,n:t.wkNo}].slice(-10);
  desktop.nova.agentsClick(t.aid,t.wk.session,t.wkClicks).catch(e=>{log.warn('agents','click not sent',{reason:e?.message??String(e)});toast('Could not reach Claude');});
}

/* ---- the row's cells ---- */
const WK_GEAR='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="3.4"/><circle cx="12" cy="12" r="7.2"/><path d="M12 1.800v3M12 19.200v3M1.800 12h3M19.200 12h3M4.800 4.800l2.100 2.100M17.100 17.100l2.100 2.100M4.800 19.200l2.100-2.100M17.100 6.900l2.100-2.100"/></svg>';
const WK_NAMES={hold:'Keep the cache warm',auto:'Auto-model'};
const WK_CELLS='<button class="wk-c wk-hold" data-wk="hold" aria-label="Keep the cache warm" hidden></button><span class="wk-pair"><button class="wk-c wk-auto" data-wk="auto" aria-label="Auto-model" hidden></button><button class="wk-gear" data-wk="gear" aria-haspopup="dialog" aria-expanded="false" aria-label="Models auto-model may use" data-tip="Choose the models auto-model may use in this session" hidden>'+WK_GEAR+'</button></span><button class="wk-c wk-chip" data-wk="open" aria-expanded="false" aria-label="What runs under this Claude" data-tip="Show or hide what runs under this Claude" hidden><span class="mi"></span><span class="roll"></span></button>';
/* when the cache goes cold: Claude Code's own time, or an hour after the last request or keep-warm ping the mod knows */
function wkCold(t){const c=t.wk?.cache;return Math.max((t.sl?.cache||0)*1000,c?.ping?c.ping+36e5:0,!t.sl?.cache&&c?.at?c.at+36e5:0);}
/* one cell: its look (state) and its text; a new state rolls in */
function wkCell(t,el,state,html,title,off){
  const pend=t.wkPend?.[el.dataset.wk];el.hidden=!html;el.disabled=off||!!pend;el.classList.toggle('pend',!!pend);el.setAttribute('aria-busy',String(!!pend));
  if(el.dataset.tip!==title)el.dataset.tip=title;
  const sig=state+html;if(el._h===sig)return;const turned=el._s!==undefined&&el._s!==state;el._h=sig;el._s=state;
  /* the name keeps what the button shows (its state, its count): Nova AI reads the name, not the pixels */
  {const d=document.createElement('div');d.innerHTML=html;const tx=seeClean(d.textContent);el.setAttribute('aria-label',WK_NAMES[el.dataset.wk]+(tx?': '+tx:''));}
  el.className='wk-c wk-'+el.dataset.wk+(state==='on'?' on':state==='cold'?' cold':'')+(pend?' pend':'');
  if(state==='on'||state==='off')el.setAttribute('aria-pressed',String(state==='on'));else el.removeAttribute('aria-pressed');
  if(!turned){el.innerHTML=html;return;}
  wkFlip(t,t.slEl.firstElementChild.children,()=>{el.innerHTML=html;});
  wkPlay(t,el.lastElementChild,[{transform:'translateY(60%)',opacity:0},{transform:'none',opacity:1}],{duration:240});
  const d=el.querySelector('.d');if(d&&state==='on')wkPlay(t,d,[{transform:'scale(1)'},{transform:'scale(2.1)',offset:.2},{transform:'scale(1)',offset:.45},{transform:'scale(1.7)',offset:.62},{transform:'scale(1)'}],{duration:700});
}
function wkCells(t){
  const row=t.slEl;if(!row)return;const now=Date.now(),live=wkLive(t)||!REAL,c=t.wk?.cache,at=wkCold(t),hold=row.querySelector('.wk-hold'),auto=row.querySelector('.wk-auto');
  const size=c?.tokens||t.sl?.used||0,left=Math.ceil((at-now)/60000),dot=v=>`<span class="d" style="--dc:${v}"></span>`;
  if(at>now)t.wkWarm=true;
  for(const k of ['hold','auto']){const p=t.wkPend?.[k];if(!p)continue;const is=k==='hold'?!!(c?.held>now):!!t.wk?.auto?.on,bad=t.wk?.busy?.[k==='hold'?'warm':'auto'];
    if(is===p.on)delete t.wkPend[k];
    else if(bad?.phase==='fail'||now-p.at>WK.ANSWER){delete t.wkPend[k];toast(bad?.phase==='fail'?wkS(bad.text,60):'Claude did not answer');}}
  if(live&&c?.held>now)wkCell(t,hold,'on',dot('var(--green)')+'<span class="roll">cache kept warm</span>','Kept warm until '+new Date(c.held).toTimeString().slice(0,5)+'. Click to stop',false);
  else if(at>now)wkCell(t,hold,live?'off':'n',dot(left>20?'var(--green)':left>5?'var(--yellow)':'var(--red)')+`<span class="roll">cache <b>${left}m</b>${size?`<span class="wd"> ${slNum(size)}</span>`:''}</span>`,live?'The prompt cache is warm. Click to keep it warm for 6 hours':'How long the prompt cache stays warm',!live);
  else if(t.wkWarm||c?.at)wkCell(t,hold,'cold',dot('var(--faint)')+'<span class="roll">cache cold</span>','The next message reads the whole conversation again',true);
  else wkCell(t,hold,'','','',true);
  const a=live?t.wk?.auto:null;
  if(a)wkCell(t,auto,a.on?'on':'off',`<span class="roll">${a.on?(a.label?'<span class="wd">auto </span>'+esc(a.label):'auto on'):'auto off'}</span>`,a.on?(a.why?a.why+'. ':'')+'Click to turn auto-model off':'Click to turn auto-model on',false);
  else wkCell(t,auto,'','','',true);
  /* the models: an older auto-model says none, and then there is no gear */
  row.querySelector('.wk-gear').hidden=!a?.models?.length;
  const m=t.wkPend?.models;if(m){const bad=t.wk?.busy?.models;
    if(a&&(m.c?a.own&&amSame(a,m.c):!a.own))delete t.wkPend.models;
    else if(bad?.phase==='fail'||now-m.at>WK.ANSWER){delete t.wkPend.models;toast(bad?.phase==='fail'?wkS(bad.text,60):'Claude did not answer');}}
  if(AM.t===t)amPanel();
}
/* the mod has the choice that was sent: the same models on, each with the same limit */
const amSame=(a,c)=>a.models.join()===c.models.join()&&(!a.efforts||!c.efforts||c.models.every(m=>a.efforts[m]===c.efforts[m]));
/* the gear's panel: the models for this session only. One at a time, above its gear (below it without room) */
function amOpen(t,now){
  const same=AM.t===t;amClose(now);if(same)return;
  const g=t.slEl.querySelector('.wk-gear'),el=document.createElement('div');AM.t=t;AM.p=el;AM.g=g;g.setAttribute('aria-expanded','true');
  el.className='am-p'+(now?' now':'');el.setAttribute('role','dialog');el.setAttribute('aria-label','Models auto-model may use in this session');
  el.innerHTML=`<h3>Models auto-model may use</h3><div class="am-r"></div><p class="am-n"></p>`;
  const box=el.querySelector('.am-r');amSliders(box,()=>t.wkPend?.models?null:t.wk?.auto,(c,m)=>amSet(t,c,m));
  el.onclick=e=>{const b=e.target.closest('button');if(!b||b.disabled)return;
    if(b.dataset.amM){const c=amWith(t.wk.auto,box),models=amToggle(c.models,b.dataset.amM,c.list);if(models!==c.models||c!==t.wk.auto)amSet(t,{...c,models},b.dataset.amM);}
    else if(b.dataset.am==='reset'){amWith(t.wk.auto,box);amSet(t,null,'');}
    else if(b.dataset.am==='settings'){amClose(true);PF.last='agents';openPrefs();}};
  document.body.appendChild(el);amPanel();
  el.getBoundingClientRect();el.classList.add('on');
  if(now)el.querySelector('.switch:not(:disabled)')?.focus({preventScroll:true});
}
function amPlace(){
  const r=AM.g.getBoundingClientRect(),w=AM.p.offsetWidth,h=AM.p.offsetHeight,x=clamp(8,r.left+r.width/2-w/2,Math.max(8,innerWidth-w-8)),up=r.top-h-8>=8;
  AM.p.style.left=x+'px';AM.p.style.top=(up?r.top-h-8:clamp(8,r.bottom+8,Math.max(8,innerHeight-h-8)))+'px';
  AM.p.style.setProperty('--ox',r.left+r.width/2-x+'px');AM.p.style.setProperty('--oy',up?'100%':'0%');AM.at=r.left+','+r.top;
}
function amClose(now){
  if(AM.p&&AM.sl&&AM.p.contains(AM.sl.box))AM.sl.send();
  const el=AM.p,g=AM.g;if(!el)return;AM.p=AM.t=AM.g=null;AM.at='';g?.setAttribute('aria-expanded','false');
  if(el.contains(document.activeElement))g?.focus({preventScroll:true});
  el.inert=true;el.classList.remove('on');if(now)el.remove();else setTimeout(()=>el.remove(),200);
}
/* what it shows now. It follows its gear (auto-model's label next to it changes width), and goes when that is gone */
function amPanel(){
  const t=AM.t,a=t?.wk?.auto,g=AM.g;if(!t)return;
  const r=g.isConnected&&!g.hidden&&!away(t)?g.getBoundingClientRect():null;
  if(!a?.models?.length||!tiles.includes(t)||!r?.width){amClose(true);return;}
  const p=t.wkPend?.models;amPaint(AM.p.querySelector('.am-r'),p?.c||a,p?.m||'',!!p);
  const n=AM.p.querySelector('.am-n'),h=(a.own?'This session has its own choice. <button data-am="reset">Use the one in Settings</button>':'Follows <button data-am="settings">Settings</button>. A change here is for this session only, until you change Settings.')+' '+AM_MORE,k=h+!!p;
  if(n._h!==k){const f=n.contains(document.activeElement);n._h=k;n.innerHTML=h;for(const b of n.querySelectorAll('[data-am=reset]'))b.disabled=!!p;if(f)(n.querySelector('button:not(:disabled)')||AM.p.querySelector('.switch:not(:disabled)'))?.focus({preventScroll:true});}
  if(AM.at!==r.left+','+r.top)amPlace();
}
/* a change in the panel (null: follow Settings again). Shown at once, with a ring until Claude answers. Only the models
   that are on go along: one that is off keeps its limit */
function amSet(t,c,m){
  if(t.wkPend?.models||!t.wk?.auto)return;
  (t.wkPend??={}).models={c,m,at:Date.now()};wkClick(t,{act:'models',models:c?c.models:[],...(c?.efforts?{efforts:Object.fromEntries(c.models.map(x=>[x,c.efforts[x]]))}:{})});wkCells(t);
}
/* keys: app.escape (closes the panel) */
addEventListener('keydown',e=>{if(e.key==='Escape'&&AM.p){e.preventDefault();e.stopPropagation();const g=AM.g;amClose(true);g?.focus({preventScroll:true});}},true);
addEventListener('pointerdown',e=>{if(AM.p&&!AM.p.contains(e.target)&&!AM.g?.contains(e.target))amClose();},true);
addEventListener('resize',()=>amClose(true));
function wkRowClick(t,e){
  const b=e.target.closest('[data-wk]');if(!b||b.disabled)return;const k=b.dataset.wk;
  if(k==='open')return void wkToggle(t,!t.wkOpen,e.detail===0);
  if(k==='gear')return void amOpen(t,e.detail===0);
  const on=b.getAttribute('aria-pressed')!=='true';(t.wkPend??={})[k]={on,at:Date.now()};wkClick(t,{act:k,on});wkCells(t);
}
const wkChipOf=(t,x)=>[...t.wkChip.querySelector('.mi').children].find(e=>e.dataset.k===x.k);
/* from or to its place in the row, or the cell itself when it has none (more than fit) */
const wkChipAt=(t,x)=>{const c=wkChipOf(t,x),p=c&&wkAt(t,c);return p&&p[2]?p:[...wkAt(t,t.wkChip).slice(0,2),17];};
const wkSum=list=>{const a=list.filter(x=>!x.kind).length,o=list.length-a;return [a?a+(a===1?' agent':' agents'):'',o?o+' in the background':''].filter(Boolean).join(', ');};
function wkChipPaint(t){
  const n=t.wkList?.length||0,s=wkSum(t.wkList||[]);if(!t.wkChip)return;
  const roll=t.wkChip.querySelector('.roll'),[a,b]=s.split(', ');
  t.wkChip.setAttribute('aria-label','What runs under this Claude'+(s?': '+s:''));
  wkFlip(t,t.wkChip.parentElement.children,()=>{t.wkChip.hidden=!n;if(roll.textContent!==s){wkRoll(t,roll,s);if(b){roll.textContent=a;const w=document.createElement('span');w.className='wd';w.textContent=', '+b;roll.appendChild(w);}}});
  if(t.wkD)t.wkD.el.querySelector('em').textContent=s;
  if(!n&&t.wkOpen)wkToggle(t,false);
}

