/* ==================== terminal find and Send to Claude ==================== */
/* The search add-on is part of Helm (lib/xterm/addon-search.js) but loads on the first find, not at start: one shared
   promise, a <script> by relative path (the app's CSP allows Helm's own files), never from the network. */
let tfLibP=null;
function tfLib(){
  if(window.SearchAddon)return Promise.resolve();
  return tfLibP||(tfLibP=new Promise((ok,fail)=>{
    const s=document.createElement('script');s.src='lib/xterm/addon-search.js';
    s.onload=()=>window.SearchAddon?ok():(tfLibP=null,fail(new Error('search add-on missing')));
    s.onerror=()=>{tfLibP=null;fail(new Error('search add-on failed to load'));};
    document.head.appendChild(s);
  }));
}

/* ---- the last-Enter mark and the output text (Send to Claude, Copy output) ----
   The mark is an xterm marker on the line where the user last pressed Enter at an idle prompt. It moves only while the
   terminal is idle, so an Enter typed into a running program (a dev server's "press Enter to restart") keeps it at the
   command that started the program. Reading happens on demand only, never per output chunk. */
const TF_CAP=400;
function tfMark(t,d){
  if(!t.term||!d||!d.includes('\r')||t.state==='busy'||t.state==='dead'||t.term.buffer.active.type==='alternate')return;
  const f=t.tf=t.tf||{};
  try{const m=t.term.registerMarker(0);if(!m)return;f.mark?.dispose();f.mark=m;}catch{}
}
/* the prompt is dropped from the command line: what follows the last '> ' or '$ ' */
function tfCmd(line){
  const i=Math.max(line.lastIndexOf('> '),line.lastIndexOf('$ '));
  return (i>=0?line.slice(i+2):line).trim();
}
function tfOutput(t){
  const b=t.term?.buffer.active;if(!b||b.type==='alternate')return null;
  const m=t.tf?.mark;if(!m)return null;
  const fromTop=m.isDisposed||m.line<0;
  let start=fromTop?0:m.line;
  while(start>0&&b.getLine(start)?.isWrapped)start--;
  let end=b.length-1;
  while(end>start&&!(b.getLine(end)?.translateToString(true)))end--;
  const logical=[];
  for(let i=start;i<=end;i++){
    const ln=b.getLine(i);if(!ln)continue;
    const next=i<end&&b.getLine(i+1)?.isWrapped;
    const s=ln.translateToString(!next);
    if(ln.isWrapped&&logical.length)logical[logical.length-1]+=s;else logical.push(s);
  }
  if(!logical.length)return null;
  const first=logical[0],rest=logical.slice(1);
  const dropped=Math.max(0,rest.length-TF_CAP),kept=dropped?rest.slice(dropped):rest;
  return{text:[first.trimEnd(),...kept.map(s=>s.trimEnd())].join('\n'),lines:kept.length,dropped,fromTop,cmd:fromTop?'':tfCmd(first)};
}
function tfMessage(out,project){
  const body=(out.dropped?'('+out.dropped+' earlier lines left out)\n':'')+out.text;
  const fence=body.includes('```')?'````':'```';
  return 'Output of '+(out.cmd?'`'+out.cmd+'`':'the last command')+' in '+project+':\n'+fence+'\n'+body+'\n'+fence;
}
