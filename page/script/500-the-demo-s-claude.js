/* ==================== the demo's Claude: a scripted Claude Code screen ====================
   Prints what Claude Code shows (spinner and todos, a permission menu, a question, the input box) so the cockpit
   reads it the same way as the real one; arrows, Enter and typed answers work as in Claude Code. */
function demoAgent(cwd,cols,rows,sh,cmd,resumed){
  let dataCb=()=>{},stateCb=()=>{},W=Math.max(40,cols||80),H=Math.max(12,rows||24);
  const tr=[],timers=[];let mode='idle',input='',spin=0,spinT=0,task='',todos=null,menuS=null,after=null,t0=0,queued=[];
  const later=(f,ms)=>{const id=setTimeout(f,ms);timers.push(id);return id;};
  const GL='·✢✳✶✻✽',rule='─'.repeat(Math.min(W-2,120));
  const draw=()=>{
    const bottom=[];
    if(mode==='working'){bottom.push(C(CLAUDE,GL[spin%GL.length])+' '+task+'… '+C('#8E8E93','('+Math.floor((Date.now()-t0)/1000)+'s · esc to interrupt)'));
      if(todos)todos.forEach((x,i)=>bottom.push((i?'     ':'  ⎿  ')+(x[1]?'☒ ':'☐ ')+x[0]));bottom.push('');}
    if(mode==='menu'){bottom.push(C('#8E8E93',rule),' '+menuS.head,'','   '+C('#FFD60A',menuS.cmd),'',' '+menuS.q);
      menuS.opts.forEach((o,i)=>bottom.push((menuS.sel===i?C('#64D2FF',' ❯ '):'   ')+(i+1)+'. '+o));bottom.push('',C('#8E8E93',' Esc to cancel'));}
    else{bottom.push(C('#8E8E93',rule),C(CLAUDE,'❯ ')+input,C('#8E8E93',rule),C('#8E8E93','  ? for shortcuts'));}
    const room=Math.max(1,H-bottom.length),lines=tr.slice(-room);
    dataCb('\x1b[H\x1b[2J'+[...lines,...bottom].join('\r\n'));
  };
  const say=(...l)=>{tr.push(...l);};
  const work=(what,ms,next,td)=>{mode='working';task=what;todos=td||todos;t0=Date.now();stateCb('busy');
    clearInterval(spinT);spinT=setInterval(()=>{spin++;draw();},160);timers.push(spinT);draw();later(()=>{clearInterval(spinT);next();},ms);};
  const idle=()=>{mode='idle';clearInterval(spinT);stateCb('idle');draw();};
  const tk=demoTask(cwd);
  function start(prompt){
    say(C(CLAUDE,'❯ ')+prompt,'');
    if(/^push\b/i.test(prompt)){work('Shipping',1800,()=>{say(C(CLAUDE,'● ')+'Demo: in the app, Claude would push this project following your rules.','');idle();});return;}
    if(APPLIED.has(tk.file)){work('Thinking',1400,()=>{say(C(CLAUDE,'● ')+'This is a demo agent. Installed, this window runs the real Claude Code in '+baseName(cwd)+'.','');idle();});return;}
    const td=[['Read '+tk.file,false],['Update '+tk.file,false],['Run the tests',false]];
    /* the file may have been moved or deleted meanwhile (by the user or Nova AI): no edit then */
    const gone=()=>{say(C(CLAUDE,'● ')+tk.file+' is not there any more, so there is nothing to change.','');idle();};
    work('Reading '+baseName(tk.file),2600,()=>{if(FILES[NP+tk.file]==null)return gone();td[0][1]=true;say(C(CLAUDE,'● ')+'Read('+tk.file+')','  ⎿  Read '+FILES[NP+tk.file].split('\n').length+' lines','');
      mode='menu';menuS={head:'Edit file',cmd:tk.file,q:'Do you want to make this edit to '+baseName(tk.file)+'?',opts:['Yes','Yes, allow all edits during this session (shift+tab)','No, and tell Claude what to do differently (esc)'],sel:0,
        pick:i=>{if(i===2){say(C('#FF453A','  ⎿  Rejected'),'',C(CLAUDE,'● ')+'Okay. What should I do instead?','');idle();return;}
          if(FILES[NP+tk.file]==null)return gone();
          APPLIED.add(tk.file);FILES[NP+tk.file]=tk.edit(FILES[NP+tk.file]);refreshChanges();td[1][1]=true;
          say(C(CLAUDE,'● ')+'Update('+tk.file+')','  ⎿  '+C('#30D158','+'+tk.p)+' '+C('#FF453A','-'+tk.m),'');
          work('Running the tests',2200,()=>{td[2][1]=true;say(C(CLAUDE,'● ')+'Bash(npm test)','  ⎿  12 passed','',C(CLAUDE,'● ')+'Done. '+tk.file+' changed; click it in the sidebar for the diff.','  Should I also add the same limit to the signup route?','');
            todos=null;after=a=>{const yes=/^(y|yes|continue|do it|1)\b/i.test(a);work(yes?'Adding it to signup':'Wrapping up',1600,()=>{say(C(CLAUDE,'● ')+(yes?'Added it to the signup route too.':'Okay, leaving signup as it is.'),'');idle();});};idle();},td);}};
      stateCb('idle');draw();},td);
  }
  const s={
    onData(cb){dataCb=cb;setTimeout(()=>{say(C(CLAUDE,'✻ ')+'\x1b[1mClaude Code\x1b[0m'+C('#8E8E93','  demo'),C('#8E8E93',cwd),'');
      if(resumed)say(C(CLAUDE,'Resumed: ')+resumed,'');draw();
      const p=/\spush$/.test(cmd||'')?'push':null;if(p)later(()=>start(p),400);queued.forEach(f=>f());queued=[];},0);},
    onState(cb){stateCb=cb;},onExit(){},onError(){},kill(){timers.forEach(x=>{clearTimeout(x);clearInterval(x);});},
    resize(c,r){W=Math.max(40,c);H=Math.max(12,r);draw();},
    write(d){
      if(mode==='menu'){
        if(d==='\x1b[A'){menuS.sel=Math.max(0,menuS.sel-1);draw();return;}
        if(d==='\x1b[B'){menuS.sel=Math.min(menuS.opts.length-1,menuS.sel+1);draw();return;}
        if(/^[1-9]$/.test(d)&&+d<=menuS.opts.length){menuS.sel=+d-1;d='\r';}
        if(d==='\r'){const m=menuS;menuS=null;mode='idle';m.pick(m.sel);return;}
        if(d==='\x1b'){menuS=null;say(C('#FF453A','  ⎿  Interrupted · What should Claude do instead?'),'');idle();}
        return;}
      if(mode==='working'){if(d==='\x03'||d==='\x1b'){timers.forEach(x=>{clearTimeout(x);clearInterval(x);});say(C('#FF453A','  ⎿  Interrupted by user'),'');idle();}return;}
      if(d.startsWith('\x1b'))return;
      for(const ch of d){
        if(ch==='\r'){const a=input.trim();input='';if(!a){draw();continue;}
          /* /model <alias> and /effort <level> as Claude Code takes them: one line, still idle, the row's reading follows */
          const sl=/^\/(model|effort)\s+(\w+)$/.exec(a),v=sl&&sl[2].toLowerCase();
          if(sl&&(sl[1]==='model'?['haiku','sonnet','opus','fable']:['low','medium','high','xhigh','max']).includes(v)){
            say(C(CLAUDE,'❯ ')+a,'  ⎿  '+(sl[1]==='model'?'Set model to '+v[0].toUpperCase()+v.slice(1):'Set effort level to '+v),'');draw();s.slash?.(sl[1],v);continue;}
          if(after){const f=after;after=null;say(C(CLAUDE,'❯ ')+a,'');f(a);}else start(a);}
        else if(ch==='\x7f'||ch==='\b'){input=input.slice(0,-1);draw();}
        else if(ch==='\x03'){input='';draw();}
        else if(ch>=' '){input+=ch;draw();}
      }}};
  s.type=typer(s);return s;
}

