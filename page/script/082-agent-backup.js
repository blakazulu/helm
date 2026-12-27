/* ---- Settings > Backup (round 99 C): the backup of the user's Claude Code and Codex setup ----
   Rust does the work (agent_backup/): it looks for changes every 5 minutes, saves, uploads and restores. The page shows its
   status (AB.st), read when the page opens, after each action and every 30 s while it shows (abArm, abStop); reading it is
   cheap. AB.view: '' the page, 'plan' what a restore would change, 'done' what it did. AB.pop: the dialog with the user's
   private repos (abPop), over the page.
   Every button (data-ab, data-k) acts only on the user's own click (e.isTrusted; NOVA_PRESS_NEVER names them too).
   What a backup holds is not trusted: its names and texts go through abText, which escapes them and shows characters that
   nobody would see (abMark). Rows that show a file or a repo are .ab-q: Nova AI reads no name there (SEE_QUIET), so their
   buttons have a fixed label, and the row describes them. The demo works on sample data and restores nothing.
   A backup that has a copy on GitHub and has stopped says so outside its page too: a dot in Settings' list (abNavDot) and,
   after a day, one toast (abTell). In the app the status is read for that once an hour (abWatch), and when Settings opens. */
const AB={st:null,bad:'',busy:'',at:'',view:'',pop:null,shut:-1e9,plan:null,done:null,err:null,note:false,all:'',from:'',t:0,n:0,sets:0,q:Promise.resolve()};
const AB_EVERY=30000,AB_FIND=10,AB_LEFT=6,AB_ROWS=200,AB_LINES=2000;
const AB_PARTS=[
 {id:'claudeRules',a:'claude',n:'Rules and settings',s:'CLAUDE.md, settings, connected tools'},
 {id:'claudeHooks',a:'claude',n:'Hooks and mods',s:'What runs around each session'},
 {id:'claudeSkills',a:'claude',n:'Your own skills',s:'Installed skills are saved as a list'},
 {id:'claudeMemory',a:'claude',n:'Memory',s:'Notes from every project'},
 {id:'codexRules',a:'codex',n:'Rules and settings',s:'AGENTS.md, config, approval rules'},
 {id:'codexHooks',a:'codex',n:'Hooks and skills',s:'Skills that come with Codex are skipped'}];
const AB_AGENTS=[['claude','Claude Code'],['codex','Codex']];
/* why nothing is saved or uploaded: title, line (or what makes it from the status), and the one button that helps, if any */
const AB_BAD={
 noGit:['Git was not found','Nothing is saved without it. Install Git for Windows, then start Nova again.'],
 oldGit:['Git is too old for the backup','Nothing is saved without a newer one. Update Git. Nova then goes on by itself.'],
 tooBig:['Your setup is too big to back up',s=>(s.size?'It has '+abN(s.size.files,'file')+' ('+abMB(s.size.bytes)+'). ':'')+'Nova saves up to 20,000 files and 300 MB. Move what does not belong there, or switch a part off.'],
 saveFailed:['The last save failed','Git could not write the backup. Nova tries again every 5 minutes. If this stays, switch the backup off, delete the copy on this PC and switch it on again.','save','Try again'],
 filesGone:['Many files are gone','Saving waits, so the backup keeps them. Put them back, or save without them.','anyway','Save anyway'],
 noGh:['GitHub CLI was not found','Saved on this PC, not uploaded. Install gh and sign in, then start Nova again.'],
 signedOut:['GitHub is not signed in','Saved on this PC, not uploaded. Run gh auth login in a terminal.','save','Try again'],
 notPrivate:['The GitHub repo is not private','Saved on this PC, not uploaded. Make the repo private again, or choose another one.','connect','Choose a repo...'],
 uploadFailed:['The last upload failed','Saved on this PC. GitHub did not answer, or the repo is gone. Nova tries again by itself.','connect','Choose a repo...'],
 otherPc:['Another PC uses this backup now',"Saved on this PC, not uploaded. If you take it over, this PC's files go over the other PC's, which stay in the repo's history.",'own','Use this PC from now on']};
const AB_WHY={secret:'looks like it holds a password.',tooBig:'is over 5 MB.',unreadable:'cannot be read right now.',link:'is a link to another folder, so it is not saved.',notRestored:'was not restored, so the backup keeps its copy. Restore again, or change the file.'};
const AB_HIDDEN={notText:'it is not text',tooBig:'it is over 256 KB',noRoom:'the other files already fill the list'};
const AB_WAIT={save:'Saving...',anyway:'Saving...',connect:'Asking GitHub...',own:'Setting up...',delete:'Deleting...',plan:'Looking...',restore:'Restoring...'};

/* ---- text that is not trusted ---- */
/* control, format and other characters that show nothing or turn the text around (bidi), each as its number */
const AB_SEE=/(?!\t)[\p{Cc}\p{Cf}\p{DI}\p{Zl}\p{Zp}\u2800]/gu;
const abMark=h=>h.replace(AB_SEE,c=>`<span class="ab-u">U+${c.codePointAt(0).toString(16).toUpperCase().padStart(4,'0')}</span>`);
const abText=s=>`<bdi dir="ltr" class="ab-tx">${abMark(esc(String(s)))}</bdi>`;
const abN=(n,one,many=one+'s')=>n.toLocaleString('en-US')+' '+(n===1?one:many);
const abMB=n=>Math.round(n/1048576).toLocaleString('en-US')+' MB';
function abAgo(ms){
  const m=Math.floor((Date.now()-ms)/60000);if(m<1)return 'just now';if(m<60)return abN(m,'minute')+' ago';
  if(m<1440)return abN(Math.floor(m/60),'hour')+' ago';if(m<43200)return abN(Math.floor(m/1440),'day')+' ago';
  return 'on '+new Date(ms).toLocaleDateString('en-US',{year:'numeric',month:'short',day:'numeric'});}
/* a file's name in the backup, without its agent's folder where the card names the agent; else only without Claude Code's */
const abName=(rel,own=true)=>rel==='.claude/mcp-servers.json'?'Connected tools (MCP servers in .claude.json)':rel==='.agents/.skill-lock.json'?'List of installed skills (.agents/.skill-lock.json)':abText(rel.replace(own?/^\.(claude|codex)\/(?=.)/:/^\.claude\/(?=.)/,''));

/* ---- drawing ---- */
/* id: the row shows a name of a file or a repo, and is what its button is about */
const abRow=(t,s,end='',bad=false,id='')=>`<div class="pf-row${id?' ab-q':''}"><div class="lb"${id?` id="${id}"`:''}>${bad?`<span class="ab-w">${t}</span>`:t}${s?`<small>${s}</small>`:''}</div>${end}</div>`;
/* while something runs its button says so, by its name too, and the others wait; none is disabled, so the focus stays */
function abBtn(k,label,{id='',cls='',aria='',by=''}={}){
  const now=AB.busy&&AB.at===k+' '+id&&(AB_WAIT[['plan','own'].includes(AB.busy)?AB.busy:k]||label),name=now||aria;
  return `<button class="mini${cls?' '+cls:''}" data-ab="${k}" data-k="${esc(String(id))}"${name?` aria-label="${esc(name)}"`:''}${by?` aria-describedby="${by}"`:''}${AB.busy?' aria-disabled="true"':''}>${now||label}</button>`;}
const abCard=(t,rows)=>rows.length?(t?`<div class="pf-card-t">${t}</div>`:'')+`<div class="pf-card">${rows.join('')}</div>`:'';
const abRepo=()=>{const r=AB.st?.repo;return r?abText(r.split('/').pop()):'';};
/* the two places a backup is in (round 100 B): what each is for, how it stands, and its button */
const abTile=(ic,t,what,state,end,quiet=false)=>`<div class="ab-tile${quiet?' ab-q':''}"><b><span class="ic" aria-hidden="true">${ic}</span>${t}</b><small>${what}</small><div class="ab-st">${state}</div>${end}</div>`;
const abOk=(t,ok)=>ok?`<span class="ok">${t}</span>`:t;
/* nothing is saved while one of these lasts */
const abNoSave=()=>['noGit','oldGit','tooBig','saveFailed','filesGone'].includes(AB.st.trouble);
function abHere(s){
  const state=!s.on?'Backup is off. Nothing is saved.'+(s.copy?' What was saved stays.':'')
    :s.savedAt?abOk('Saved '+abAgo(s.savedAt),!abNoSave())
    :!s.claude&&!s.codex?'Claude Code and Codex are not on this PC yet.'+(s.repo?'':' A backup on GitHub can bring your setup here.')
    :'Nothing saved yet.'+(abNoSave()?'':' The first save comes a few minutes after Nova starts.');
  return abTile(svIc('desktop'),'On this PC','Brings back a broken setting or a deleted file.',state,(s.savedAt||s.repo)&&!s.decide?abBtn('plan','Restore...'):'');}
function abThere(s){
  const up=!s.uploadedAt||s.uploadedAt<s.savedAt?'Not uploaded yet':abOk('Uploaded '+abAgo(s.uploadedAt),!s.trouble);
  const state=(s.repo?abRepo()+'<br>':'')+(!s.on?'Backup is off. Nothing is uploaded.'+(s.repo?' What is there stays.':''):!s.repo?'Not set up yet. Nothing has left this PC.':s.decide?'Nothing is uploaded until you choose.':up);
  return abTile(CWZ_IC.gh,'On GitHub','Survives a dead disk and brings your setup to a new PC. Goes to a private repo that only you can see.',state,
    !s.on?'':s.repo?abBtn('connect','Change repo...',{id:'change',aria:'Change repo...'}):abBtn('connect','Choose a repo...',{cls:'pri'}),!!s.repo);}
function abTop(){
  const s=AB.st,rows=[],bad=s.on&&!(s.decide&&s.trouble==='otherPc')&&AB_BAD[s.trouble];
  if(!s.on&&s.copy)rows.push(abRow('The copy on this PC','Nova keeps the last backup in its data folder.',abBtn('delete','Delete copy')));
  if(s.on&&s.decide)rows.push(abRow(abRepo()+(s.decide==='script'?' holds a backup of the claude-config scripts':" holds another PC's backup"),"Restore brings it to this PC. Or go on with this PC's files: they go over the ones in the repo, which stay in its history.",
    abBtn('plan','Restore...',{aria:'Restore...',by:'ab-dc'})+abBtn('own','Use this PC from now on',{aria:'Use this PC from now on',by:'ab-dc'}),true,'ab-dc'));
  if(bad)rows.push(abRow(bad[0],typeof bad[1]==='function'?bad[1](s):bad[1],bad[2]?abBtn(bad[2],bad[3],{id:bad[2]==='connect'?'bad':''}):'',true));
  return `<div class="ab-two">${abHere(s)}${abThere(s)}</div>`+abCard('',[...rows,...abLeft(s.leftOut)]);}
/* the files that are left out: one says it all, more get a row each */
function abLeft(l){
  const show=(f,t,s,bad,i=0)=>abRow(t,s,abBtn('file','Show file',{id:f.rel,aria:'Show file in File Explorer',by:'ab-l'+i}),bad,'ab-l'+i);
  /* not while nothing is saved at all */
  const rest=abNoSave()?'':'Everything else was saved.';
  if(l.length<2)return l.map(f=>show(f,'1 file left out',abName(f.rel,false)+' '+(AB_WHY[f.why]||'cannot be saved.')+(f.why==='notRestored'||!rest?'':' '+rest),true));
  const some=AB.all.includes('left')?l:l.slice(0,AB_LEFT);
  return [abRow(l.length.toLocaleString('en-US')+' files left out',rest,some.length<l.length?abBtn('all','Show all',{id:'left'}):'',true),
    ...some.map((f,i)=>show(f,abName(f.rel,false),'It '+(AB_WHY[f.why]||'cannot be saved.'),false,i))];}

/* ---- the choice of a repo (round 100 B): a dialog inside the sheet, over Settings, which stays open. One click on a row
   closes it and starts. The list does not say what a repo holds: the page asks after the click (decide) ---- */
function abPop(l){
  const own=AB.st.repo,all=[...l.filter(r=>r.name===own),...l.filter(r=>r.name!==own)];
  const it=(k,id,t,s,tag,o)=>`<button class="ab-it${o.q?' ab-q':''}" data-ab="${k}" data-k="${esc(id)}" aria-label="${o.aria}"${o.by?` aria-describedby="${o.by}"`:''}><span class="lb"${o.by?` id="${o.by}"`:''}>${t}<small>${s}</small></span>${tag}${SP_CHEV}</button>`;
  const when=r=>r.pushed?'Last push '+abAgo(r.pushed*1000):'Nothing in it yet';
  const rows=[...(own?.endsWith('/nova-agent-backup')?[]:[it('new','','New private repo','nova-agent-backup in your GitHub account','<span class="ab-tag new">New</span>',{aria:'New private repo'})]),
    ...all.map((r,i)=>r.name===own?`<div class="ab-it now ab-q"><span class="lb">${abText(r.name)}<small>${when(r)}</small></span><span class="ab-tag">In use now</span></div>`
      :it('repo',r.name,abText(r.name),when(r),'',{q:true,aria:'Use this repo',by:'ab-r'+i}))];
  const sc=document.createElement('div');sc.className='nv-dlg-scrim';
  sc.innerHTML=`<div class="nv-dlg ab-pop" tabindex="-1" role="dialog" aria-modal="true" aria-labelledby="ab-pop-t" aria-describedby="ab-pop-d"><h3 id="ab-pop-t">Choose a private repo</h3>`+
    `<p id="ab-pop-d">The parts of your Claude Code and Codex setup that are switched on are uploaded there, as they are now, and kept up to date. Click one to start.${own?' Your old repo keeps what it has. Nova stops uploading to it.':''}</p>`+
    (l.length>AB_FIND?'<input class="ab-find" data-ab-find placeholder="Search your private repos" aria-label="Search your private repos" spellcheck="false" autocomplete="off">':'')+
    `<div class="ab-pick">${rows.join('')}</div><p class="ab-none" role="status"></p>`+
    `<div class="bt"><small>Only your private repos are listed. Nova uses the GitHub sign-in of this PC.</small><button class="mini" data-ab="shut" data-k="">Cancel</button></div></div>`;
  /* tabindex: a click on what is no control (the repo in use) keeps the focus in the dialog */
  /* a press that began in the dialog and ends beside it closes nothing */
  sc.addEventListener('pointerdown',e=>{sc._down=e.target===sc;});
  const find=sc.querySelector('input'),its=[...sc.querySelectorAll('.ab-it')],names=[...(all.length<its.length?['new private repo nova-agent-backup']:[]),...all.map(r=>r.name.toLowerCase())];
  find?.addEventListener('input',()=>{const q=find.value.trim().toLowerCase();let n=0;
    its.forEach((x,i)=>{x.hidden=!names[i].includes(q);n+=!x.hidden;});sc.querySelector('.ab-none').textContent=n?'':'No private repo with this name.';sc.querySelector('.ab-pick').hidden=!n;});
  AB.pop=sc;PF.el.append(sc);
  (find||sc.querySelector('button')).focus({preventScroll:true});}
/* back: the focus goes to the button that opened it, or what stands in its place now */
function abPopShut(back=true){
  if(!AB.pop)return;
  AB.pop.remove();AB.pop=null;AB.shut=performance.now();
  if(back&&!abFocus('connect',AB.from))PF.el?.querySelector('.pf-main [data-ab=connect]')?.focus({preventScroll:true});}

/* ---- the page ---- */
function abPage(){
  const s=AB.st;if(!s)return AB.bad?'':abCard('',[abRow('Looking...','')]);
  return abTop()+AB_AGENTS.filter(([a])=>s[a]).map(([a,n])=>abCard(n,AB_PARTS.filter(p=>p.a===a).map(p=>{const on=!s.off.includes(p.id);
    return abRow(p.n,on?p.s:'Not updated or restored. The last saved copy stays.',`<button class="switch" role="switch" data-ab="part" data-k="${p.id}" aria-label="${n}: ${p.n}" aria-checked="${on}"${s.on?'':' disabled'}></button>`);}))).join('');}

/* ---- what a restore would change ---- */
const abNew=f=>f.new?'New':'Changed';
function abFile(f,i){
  const why=f.hidden&&`Nova cannot show this file: ${AB_HIDDEN[f.hidden]||'its text is missing'}.`;
  return `<div class="pf-row ab-q"><div class="lb" id="ab-f${i}">${abName(f.rel)}<small>${abNew(f)}</small>${why?`<small class="warn">${why}</small>`:''}</div>${why?'':`<button class="mini" data-ab="show" data-k="${i}" aria-expanded="false" aria-label="Show what changes" aria-describedby="ab-f${i}">Show</button>`}</div>`+abRuns(f,i);}
/* always in view: what the settings change, and every command, variable and plugin that comes in and is not on this PC
   like that (runs.rs) */
const abLine=c=>`<div class="ab-cmd"><span>${abText(c.on)}</span>${c.command.split('\n').map(abText).join('\n')}</div>`;
function abRuns(f,i,all){
  const l=f.commands,keys=f.settings?.keys||[],n=l.length;
  if(!n&&!keys.length&&!f.commandsUnread)return '';
  return `<div class="ab-set" tabindex="-1">${keys.length?`<p>Settings that change: ${keys.map(abText).join(', ')}</p>`:''}${f.commandsUnread?'<p class="ab-w">Nova cannot read what runs with this file.</p>':''}`+
    (n?`<p class="ab-w">Runs on this PC, or changes what runs:</p>${(all?l:l.slice(0,AB_ROWS)).map(abLine).join('')}`:'')+
    (n>AB_ROWS&&!all?`<p class="ab-w">${(n-AB_ROWS).toLocaleString('en-US')} more <button class="mini" data-ab="cmds" data-k="${i}">Show all</button></p>`:'')+'</div>';}
/* the first rows of a part; the rest comes with a click, so a very long list opens at once */
const abFiles=(l,all)=>(all?l.slice(AB_ROWS):l.slice(0,AB_ROWS)).map(([f,i])=>abFile(f,i));
const abOf=id=>AB.plan.files.map((f,i)=>[f,i]).filter(([f])=>f.part===id);
/* a restore of another PC's backup makes it this PC's, also when there is nothing to write */
const abTakes=()=>AB.plan.takesOver?`<span class="ab-w ab-ln">This backup then belongs to this PC${AB.st?.decide==='script'?'':', and the other PC stops uploading'}.</span>`:'';
function abPlan(){
  const p=AB.plan,n=p.files.filter(f=>f.new).length,c=p.files.length-n,nothing=!p.files.length&&!p.skills.length,no=[];
  const from=p.fromGithub?'From GitHub'+(abRepo()&&', '+abRepo())+'.':'From the copy on this PC.';
  const top=[...(AB.note?[abRow('Something changed since the last list','This is the new one. Look at it before you restore.','',true)]:[]),
    nothing?abRow('Nothing to restore',from+' This PC already has all of it.'+abTakes())
      :abRow([c&&abN(c,'changed file'),n&&abN(n,'new file'),p.skills.length&&abN(p.skills.reduce((s,x)=>s+x.names.length,0),'skill')+' to install'].filter(Boolean).join(', '),from+' Each file it replaces is copied first. Files that are only on this PC stay.'+(p.files.some(f=>['.claude/settings.json','.codex/hooks.json'].includes(f.rel))?" Nova's own hooks are put right afterwards.":'')+abTakes())];
  const parts=AB_PARTS.map(x=>{const l=abOf(x.id),rows=abFiles(l);
    if(l.length>AB_ROWS)rows.push(abRow('',abN(l.length-AB_ROWS,'more file'),`<button class="mini" data-ab="more" data-k="${x.id}">Show all</button>`));
    return abCard(AB_AGENTS.find(a=>a[0]===x.a)[1]+': '+x.n.toLowerCase(),rows);}).join('');
  const calls=p.skills.map(s=>`<div class="pf-row"><div class="lb"><div class="ab-cmd">${abText(['npx',...s.args].join(' '))}</div><small>${abN(s.names.length,'skill')} from ${abText(s.source)} on GitHub</small></div></div>`);
  if(p.off)no.push(abRow(abN(p.off,'file')+' of parts that are off','Turn the part on to restore '+(p.off===1?'it':'them')+'.'+(p.files.some(f=>f.commands.length&&(f.settings?.keys.includes('hooks')||f.rel==='.codex/hooks.json'))?'<span class="ab-w ab-ln">The hooks above may need files of these parts, which would be missing.</span>':'')));
  if(p.skipped.length)no.push(abRow(abN(p.skipped.length,'file')+' cannot be written here','Open in another program, or a link or a folder is in the way: '+p.skipped.map(abText).join(', '),'',true));
  if(p.refused>p.skipped.length)no.push(abRow(abN(p.refused-p.skipped.length,'file')+' Nova does not restore','A backup made by Nova does not have such files.'));
  if(p.mcpSkipped)no.push(abRow('Connected tools','.claude.json cannot be read, or is not as Claude Code writes it.','',true));
  if(p.skillsHere.length)no.push(abRow(abN(p.skillsHere.length,'skill')+' not installed again','A skill folder of that name is here or comes with the files: '+p.skillsHere.map(abText).join(', ')));
  if(p.skillsNoAgent)no.push(abRow(abN(p.skillsNoAgent,'skill')+' not installed','Neither Claude Code nor Codex is on this PC yet. Install one, then restore again.','',true));
  if(p.skillsRefused)no.push(abRow(abN(p.skillsRefused,'installed skill')+' cannot come back','Not from GitHub, with an odd name, or too many.'));
  return abCard('',top)+parts+abCard('Skills, downloaded and installed with these commands',calls)+abCard('Not restored',no);}
function abDiff(f){
  const lines=s=>s.split(/\r?\n/),a=f.new?[]:lines(f.before),b=lines(f.after),el=document.createElement('div');el.className='ab-diff';el.tabIndex=-1;
  if(!f.new&&a.join('\n')===b.join('\n'))el.innerHTML='<p>Only the line ends change.</p>';
  else{const draw=most=>{el.innerHTML=`<div class="sbs">${sbsHTML(a,b,f.rel.split('.').pop().toLowerCase(),'On this PC'+(f.new?' (new file)':''),'After the restore',abMark,most)}</div>`;};
    draw(AB_LINES);el._all=()=>draw(0);}
  return el;}

/* ---- what a restore did ---- */
const abPart=d=>!!(d.failed.length||d.skillsFailed.length||d.mcpSkipped||d.hooksFailed||d.notOwned);
const abTitle=d=>abPart(d)?'Restored, but not everything':'Restored';
function abDone(){
  const d=AB.done,part=abPart(d),rows=[];
  rows.push(abRow(abTitle(d),'Sign in to Claude and Codex if asked, and open their windows again.','',part));
  rows.push(abRow(d.written?abN(d.written,'file')+' restored':'No file had to change',d.copies?'What was replaced is in '+abText(d.copies):''));
  if(d.failed.length)rows.push(abRow(abN(d.failed.length,'file')+' could not be written','As before the restore: '+d.failed.map(abText).join(', '),'',true));
  if(d.mcpSkipped)rows.push(abRow('Connected tools were not restored','.claude.json could not be read or changed safely. It is as it was.','',true));
  if(d.skillsFailed.length)rows.push(abRow('Some skills could not be installed','From '+d.skillsFailed.map(abText).join(', ')+'. Restore again to try them once more.','',true));
  if(d.skillsKept.length)rows.push(abRow(abN(d.skillsKept.length,'skill')+' left alone','A folder of that name came here in the meantime: '+d.skillsKept.map(abText).join(', ')));
  if(d.hooksFailed)rows.push(abRow("Nova's own hooks are not in place",'Install them in Settings > Agents.','',true));
  if(d.notOwned)rows.push(abRow("This backup is not this PC's yet",esc(d.notOwned),'',true));
  if(d.notSaved)rows.push(abRow('Not saved again yet',esc(d.notSaved),'',true));
  return abCard('',rows);}

/* the bar under the list: it stays in view */
function abBar(){
  if(AB.view==='done')return `<span></span>${abBtn('cancel','Done',{cls:'pri'})}`;
  const p=AB.plan,go=p.files.length||p.skills.length||p.takesOver;
  return `<span>${AB.busy==='restore'?'This can take a few minutes. You can close Settings meanwhile.':go?'Nothing changes before you click Restore.':''}</span>${abBtn('cancel',go?'Cancel':'Back')}${go?abBtn('restore','Restore',{cls:'pri'}):''}`;}
/* draws what changed only; the focus stays on the control that had it */
function abPaint(){
  const box=PF.el?.querySelector('[data-ab-in]');if(!box)return;
  abNavDot();
  const main=PF.el.querySelector('.pf-main'),hs=main.querySelector('.pf-hsw'),list=AB.view==='plan'||AB.view==='done',a=document.activeElement,at=a?.dataset?.ab&&main.contains(a)?[a.dataset.ab,a.dataset.k]:null;
  const on=hs.querySelector('[data-ab=on]');
  if(!AB.st||list)hs.innerHTML='';
  else if(on)on.setAttribute('aria-checked',String(AB.st.on));
  else hs.innerHTML=`<button class="switch" role="switch" data-ab="on" data-k="" aria-label="Backup" aria-checked="${AB.st.on}"></button>`;
  const h=AB.view==='plan'?abPlan():AB.view==='done'?abDone():abPage();
  if(box._h!==h){box._h=h;box.innerHTML=h;}
  /* both are said when they change: what runs or was done, and what went wrong */
  const say=AB.busy?AB_WAIT[AB.busy]||'':list?(AB.done&&AB.view==='done'?abTitle(AB.done):AB.note?'Something changed since the last list. This is the new one.':''):AB.st||AB.bad?'':'Looking...',live=PF.el.querySelector('[data-ab-say]');
  if(live.textContent!==say)live.textContent=say;
  const no=AB.err||(!AB.st&&AB.bad?['Nova cannot read the backup',AB.bad]:null),e=no?abCard('',[abRow(no[0],esc(no[1]),'',true)]):'',er=PF.el.querySelector('[data-ab-err]');
  if(er._h!==e){er._h=e;er.innerHTML=e;}
  let bar=main.querySelector('.ab-bar');
  if(!list)bar?.remove();
  else{if(!bar){bar=document.createElement('div');bar.className='ab-bar';main.querySelector('.pf-body').after(bar);}const b=abBar();if(bar._h!==b){bar._h=b;bar.innerHTML=b;}}
  /* its control is gone (a repo that was set up, Save anyway): the repo's button for the one, else the first one */
  if(at&&!a.isConnected&&!abFocus(...at))(at[0]==='connect'&&box.querySelector('[data-ab=connect]')||box.querySelector('[data-ab]:not(:disabled)'))?.focus({preventScroll:true});}
function abFocus(k,id=''){const b=[...PF.el?.querySelectorAll(`.pf-main [data-ab="${k}"]`)||[]].find(b=>b.dataset.k===id);b?.focus({preventScroll:true});return !!b;}
/* another view: from its top, with the focus on a button that changes nothing */
function abGo(view,k,id){AB.view=view;AB.all='';abPaint();const b=abShows()&&PF.el.querySelector('.pf-body');if(b){b.scrollTop=0;if(k)abFocus(k,id);}}

/* ---- reading ---- */
const abApi=()=>IN_TAURI?desktop.nova.backup:AB_DEMO;
const abShows=()=>!!PF.el&&PF.cur==='backup';
const abSaid=e=>String(e?.message||e);
function abOpen(){abPaint();abRead();}
/* one read at a time, none while hidden; an answer from before a click does not count */
async function abRead(){
  const n=++AB.n;clearTimeout(AB.t);
  if(!document.hidden)try{const st=await abApi().look();if(n!==AB.n||AB.busy||AB.sets)return abArm();AB.st=st;AB.bad='';}
    catch(e){if(n!==AB.n)return;AB.bad=abSaid(e);log.warn('backup','the status could not be read');}
  if(AB.view==='')abPaint();
  abNavDot();abArm();}
function abArm(){clearTimeout(AB.t);AB.t=abShows()?setTimeout(abRead,AB_EVERY):0;}
/* the page closes or another section shows: no timer, and the lists go (a plan holds up to 16 MB of text). What runs goes on */
function abStop(){
  clearTimeout(AB.t);AB.t=0;abPopShut(false);PF.el?.querySelector('.ab-bar')?.remove();if(AB.busy)return;
  /* what a restore did stays until Done is clicked */
  if(AB.view!=='done')AB.view='';AB.plan=AB.err=null;AB.note=false;AB.all='';}
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&abShows())abRead();});

/* ---- said outside the page, only where a copy goes to GitHub ---- */
const AB_HOUR=3600000,AB_TOLD='canvas-terminal-backup-told';
const abStuck=()=>{const s=AB.st;return !!(s&&s.on&&s.repo&&(s.trouble||s.decide));};
/* the side list's dot by Backup: something keeps it from going on */
function abNavDot(){
  const n=PF.el?.querySelector('.pf-it[data-sec=backup] .nd');if(!n)return;
  const on=abStuck();n.classList.toggle('on',on);n.dataset.tip=on?'Backup needs you':'';}
/* the status, read for the dot and the toast. A click that runs, or came meanwhile, counts more */
async function abCheck(){
  const n=AB.n;let st;try{st=await abApi().look();}catch{return;}
  if(n===AB.n&&!AB.busy&&!AB.sets)AB.st=st;
  abNavDot();}
/* one toast for a trouble that has lasted a day, by when it began (kept, so a restart does not say it again); a new one has
   another start. It waits until somebody looks at Nova */
function abTell(){
  const s=AB.st;if(!abStuck()||!s.trouble||!s.troubleSince||Date.now()-s.troubleSince<24*AB_HOUR||store.get(AB_TOLD)===s.troubleSince)return;
  if(document.hidden||!document.hasFocus()){addEventListener('focus',abTell,{once:true});return;}
  store.set(AB_TOLD,s.troubleSince);log.info('backup','told that it has stopped',{trouble:s.trouble});
  toast('Backup has stopped. Open Settings > Backup.',8000);}
/* the app: the first time a quarter of an hour after the start, when Rust had time to look and to try again */
function abWatch(){setTimeout(async function look(){await abCheck();abTell();setTimeout(look,AB_HOUR);},AB_HOUR/4);}

/* ---- the clicks ---- */
/* one action at a time. bad: the title when it fails; the answer goes to then. Gives the error, if any */
async function abRun(busy,at,bad,work,then){
  if(AB.busy)return;AB.busy=busy;AB.at=at;AB.err=null;AB.n++;abPaint();
  let r,err=null;try{r=await work();}catch(e){err=e;}
  AB.busy='';AB.n++;
  if(err){log.warn('backup','action failed',{action:busy});AB.err=[bad,abSaid(err)];}else then(r);
  if(abShows()){abPaint();abRead();}
  /* nobody sees the row: a choice of a repo and a delete say it here, a restore by itself (abRestore) */
  else{if(err&&['own','delete'].includes(busy))toast(bad+'. '+abSaid(err),6000);abStop();}
  return err;}
const abGot=st=>{if(!AB.sets)AB.st=st;AB.view='';AB.all='';};
/* the list of a restore. When it cannot be made again the old one goes too */
async function abLoad(at,note=false){
  const err=await abRun('plan',at,'Nova cannot show what a restore would change',()=>abApi().plan(),p=>{if(!abShows())return;AB.plan=p;AB.note=note;abGo('plan','cancel');});
  if(err&&AB.view==='plan'){AB.plan=null;abGo('','plan');}}
function abSwitch(b){
  const id=b.dataset.k,on=b.getAttribute('aria-checked')!=='true',s=AB.st;if(!s)return;
  /* at once, in place, so the switch keeps its motion */
  b.setAttribute('aria-checked',String(on));
  if(id){s.off=s.off.filter(x=>x!==id);if(!on)s.off.push(id);const small=b.parentElement.querySelector('small');if(small)small.textContent=on?AB_PARTS.find(p=>p.id===id).s:'Not updated or restored. The last saved copy stays.';b.closest('[data-ab-in]')._h=abPage();}
  else s.on=on;
  abPaint();
  /* stored one after the other, in the order of the clicks; only the last answer counts, and none that was asked before */
  AB.sets++;AB.q=AB.q.then(()=>abApi().set(id||null,on)).then(st=>{if(--AB.sets)return;AB.n++;AB.st=st;abPaint();},e=>{AB.sets--;AB.n++;toast('Could not save the setting: '+abSaid(e),5000);if(!AB.sets)abRead();});}
async function abRestore(){
  const id=AB.plan.id,said=t=>{if(!abShows())toast(t,6000);};let again=false;
  const err=await abRun('restore','restore ','The restore did not start',async()=>{try{return await abApi().restore(id);}catch(e){if(abSaid(e)!=='ECHANGED')throw e;again=true;}},d=>{
    if(!d)return;AB.plan=null;
    if(!IN_TAURI){abGo('','plan');toast('This is the demo, so nothing was changed.',4000);return;}
    AB.done=d;log.info('backup','restored',{files:d.written,failed:d.failed.length});abGo('done','cancel');said('The restore is done. Settings > Backup says what it did.');});
  /* the files moved on since the list was made: the new list, and another click */
  if(again){if(abShows())abLoad('restore ',true);else said('Nothing was restored: something changed after the list was made. Open it again in Settings > Backup.');}
  else if(err){AB.plan=null;if(abShows())abGo('','plan');else said('Nothing was restored. '+abSaid(err));}}
/* the question closes Settings, so the page opens again after either answer */
async function abDelete(){
  const yes=await askChoice('Delete the backup copy on this PC?','Your Claude and Codex files stay. A copy on GitHub stays too.',[['cancel','Cancel',false,true],['delete','Delete copy',true,false,true]])==='delete';
  PF.last='backup';openPrefs();
  /* once the sheet is in, so the toast shows on it */
  requestAnimationFrame(()=>{if(abShows())abFocus('delete');
    if(yes)abRun('delete','delete ','Nova could not delete the copy',()=>abApi().deleteCopy(),st=>{abGot(st);toast('The backup copy on this PC is deleted.',4000);});});}
/* a click on a control of this page, from pfClick. True when it was one */
function abClick(t,e){
  if(AB.pop&&t===AB.pop){if(e.isTrusted&&e.detail<2&&t._down)abPopShut();return true;}
  const b=t.closest('[data-ab]');if(!b)return false;
  /* the second click of a double click is not meant for what the first one brought or uncovered */
  if(!e.isTrusted||b.disabled||(e.detail>1&&(b.closest('.ab-pop')||performance.now()-AB.shut<500)))return true;
  const k=b.dataset.ab,id=b.dataset.k,at=k+' '+id;
  if(k==='on'||k==='part'){abSwitch(b);return true;}
  if(k==='show'){const row=b.closest('.pf-row'),was=row.nextElementSibling?.matches('.ab-diff')&&row.nextElementSibling;
    if(was)was.remove();else row.after(abDiff(AB.plan.files[+id]));b.setAttribute('aria-expanded',String(!was));b.textContent=was?'Show':'Hide';return true;}
  /* the focus goes on to what came in */
  if(k==='lines'){const d=b.closest('.ab-diff');d._all();d.focus({preventScroll:true});return true;}
  if(k==='cmds'){const c=b.closest('.ab-set'),was=c.previousElementSibling;c.outerHTML=abRuns(AB.plan.files[+id],+id,true);was.nextElementSibling.focus({preventScroll:true});return true;}
  if(k==='more'){const row=b.closest('.pf-row'),card=row.parentElement,was=row.previousElementSibling;row.outerHTML=abFiles(abOf(id),true).join('');
    [...card.querySelectorAll('[data-ab]')].find(x=>was.compareDocumentPosition(x)&4)?.focus({preventScroll:true});return true;}
  if(k==='file'){abApi().place(id).then(p=>explorerShow(p,false),err=>toast(abSaid(err)));return true;}
  if(k==='shut'){abPopShut();return true;}
  if(AB.busy)return true;
  if(k==='all'){AB.all+=id;const was=new Set([...b.closest('[data-ab-in]').querySelectorAll('[data-ab]')].map(x=>x.dataset.ab+x.dataset.k));
    abPaint();[...PF.el.querySelectorAll('[data-ab-in] .ab-q [data-ab]')].find(x=>!was.has(x.dataset.ab+x.dataset.k))?.focus({preventScroll:true});}
  else if(k==='cancel'){AB.plan=AB.done=null;AB.note=false;abGo('','plan');}
  else if(k==='connect'){AB.from=id;abRun('connect',at,'Nova cannot list your GitHub repos',()=>abApi().repos(),l=>{if(abShows()&&AB.view==='')abPop(l);});}
  else if(k==='new'||k==='repo'){abPopShut();abRun('own','connect '+AB.from,'Nova could not set up the copy on GitHub',()=>abApi().connect(k==='new'?null:id),abGot);}
  else if(k==='own')abRun('own',at,'Nova could not take the backup over',()=>abApi().useThisPc(),abGot);
  else if(k==='save'||k==='anyway')abRun('save',at,'Nova could not save',()=>abApi().save(k==='anyway'),abGot);
  else if(k==='delete')abDelete();
  else if(k==='plan')abLoad(at);
  else if(k==='restore')abRestore();
  return true;}

/* ---- the demo: the mockup's data. Its switches and its repos work, on the samples only; the list of a restore is one too, and nothing is restored ---- */
const AB_DEMO=(()=>{
  const now=Date.now(),st={on:true,off:[],repo:'you/claude-config',savedAt:now-4*60000,uploadedAt:now-4*60000,leftOut:[{rel:'.claude/hooks/deploy.js',why:'secret',path:''}],trouble:null,troubleSince:0,size:null,decide:null,claude:true,codex:true,copy:true};
  const look=()=>JSON.parse(JSON.stringify(st)),repo=(name,days)=>({name,private:true,pushed:now/1000-days*86400-240}),repos=[repo('you/claude-config',0),repo('you/old-laptop-backup',3),repo('you/notes',9)];
  const hook='node "C:\\Users\\you\\.claude\\hooks\\session-notes.js"';
  return {look:async()=>look(),set:async(part,on)=>{if(!part)st.on=on;else{st.off=st.off.filter(x=>x!==part);if(!on)st.off.push(part);}return look();},
    save:async()=>{Object.assign(st,{copy:true,savedAt:Date.now()});return look();},place:async()=>'~/.claude/hooks/deploy.js',repos:async()=>[...repos,...(AB_DEMO.many?['dotfiles','garden-planner','invoices','kitchen-timer','old-website','photo-sorter','recipes','scratch','travel-map'].map((n,i)=>i===7?{...repo('you/'+n,0),pushed:0}:repo('you/'+n,20+i*31)):[])],
    /* many: more than ten repos, for the search in the list */
    many:false,deleteCopy:async()=>{Object.assign(st,{copy:false,savedAt:0,leftOut:[]});return look();},
    /* one repo has another PC's backup, one has other files: as Rust answers for them */
    connect:async name=>{if(name==='you/notes')throw new Error('This repo has other files and no backup. Pick an empty one, or let Nova make a new one.');
      if(!name){name='you/nova-agent-backup';if(!repos.some(r=>r.name===name))repos.unshift(repo(name,0));}
      st.repo=name;st.decide=name==='you/old-laptop-backup'?'otherPc':null;if(!st.decide)st.savedAt=st.uploadedAt=Date.now();return look();},
    useThisPc:async()=>{st.decide=null;st.savedAt=st.uploadedAt=Date.now();return look();},
    plan:async()=>({id:'demo',fromGithub:true,takesOver:!!st.decide,refused:0,skipped:[],mcpSkipped:false,off:0,skillsRefused:0,skillsNoAgent:0,skillsHere:['release-notes'],
      skills:[{source:'vercel-labs/agent-browser',names:['agent-browser'],args:['-y','skills@1.12.2','add','vercel-labs/agent-browser','-g','-y','-s','agent-browser','-a','claude-code','codex']}],
      files:[{rel:'.claude/CLAUDE.md',part:'claudeRules',new:false,before:'# Rules\n\n- Keep answers short.\n- Work on the current branch.\n',after:'# Rules\n\n- Keep answers short. Lead with the result.\n- Work on the current branch.\n- Never add an AI line to a commit.\n'},
        {rel:'.claude/settings.json',part:'claudeRules',new:false,before:'{\n  "model": "opus"\n}\n',after:JSON.stringify({model:'opus',hooks:{SessionStart:[{hooks:[{type:'command',command:hook}]}]}},null,2)+'\n',settings:{keys:['hooks']},commands:[{on:'SessionStart',command:hook}]},
        {rel:'.claude/hooks/session-notes.js',part:'claudeHooks',new:true,before:'',after:"const fs = require('fs');\nconsole.log(fs.readFileSync('notes.md', 'utf8'));\n"},
        {rel:'.claude/hooks/chime.wav',part:'claudeHooks',new:true,before:'',after:'',hidden:'notText'},
        {rel:'.claude/mcp-servers.json',part:'claudeRules',new:true,before:'',after:'{\n  "user": {\n    "docs": {\n      "command": "npx",\n      "args": ["-y", "docs-server"]\n    }\n  }\n}\n',commands:[{on:'MCP server docs',command:'npx -y docs-server'}]},
        {rel:'.codex/AGENTS.md',part:'codexRules',new:true,before:'',after:'# Codex\n\nRead CLAUDE.md first.\n'}].map(f=>({commands:[],commandsUnread:false,...f}))}),
    restore:async()=>({written:0,skillsFailed:[],copies:'',failed:[],mcpSkipped:false,hooksFailed:false,notOwned:null,notSaved:null,skillsKept:[]})};})();
