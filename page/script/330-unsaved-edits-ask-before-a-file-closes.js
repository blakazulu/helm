/* unsaved edits: ask before a file closes */
let dialogOpen=false;
/* a small glass dialog; buttons are [id,label,primary?]; Esc or the backdrop answers 'cancel'.
   check ({label}) adds a checkbox above the buttons; its state is left in check.on. */
function askChoice(title,body,buttons,host=surface,check=null,code=null){return new Promise(res=>{
  /* nothing may sit over a question: a race goes on hold, and Settings, Ship and the cockpit panel close first */
  drHold('ask');
  closePrefs(true);closeShip(true);if(host===surface)ckPanel(false,true);cloneWzClose('bg');nwzEnd('covered');dialogOpen=true;
  const scrim=document.createElement('div');scrim.className='peek-scrim dlg-scrim';
  const d=document.createElement('div');d.className='dlg';d.setAttribute('role','alertdialog');d.setAttribute('aria-modal','true');d.setAttribute('aria-label',title);
  d.innerHTML='<h3></h3><p></p><div class="acts"></div>';d.querySelector('h3').textContent=title;d.querySelector('p').textContent=body;
  /* code: text shown as is in a small code box (what Install hooks adds) */
  if(code!=null){const pre=document.createElement('pre');pre.textContent=code;d.querySelector('p').after(pre);d.classList.add('code');}
  if(check){const l=document.createElement('label');l.className='chk';l.innerHTML='<input type="checkbox"> <span></span>';l.querySelector('span').textContent=check.label;d.querySelector('.acts').before(l);}
  /* a key held down (auto-repeat) or pressed in the first 150 ms never answers: a held Enter that confirmed the
     dialog before must not confirm the next one unread (one that ended a race: DR.calm, part 065) */
  const t0=performance.now();
  /* keys: app.dialog */
  const key=e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();done('cancel');return;}
    if((e.key==='Enter'||e.key===' ')&&(e.repeat||performance.now()-t0<150)){e.preventDefault();e.stopPropagation();}};
  const done=r=>{if(check)check.on=!!d.querySelector('.chk input')?.checked;dialogOpen=false;document.removeEventListener('keydown',key,true);scrim.classList.remove('on');d.classList.remove('on');setTimeout(()=>{scrim.remove();d.remove();},220);res(r);peekRelease();};
  let primary=null;if(buttons.length>3)d.classList.add('wide');
  /* a fourth item true: that button takes the focus (a risky action keeps Cancel focused, so Enter cancels). A fifth one:
     only the user's own click or key counts, never one that a program makes */
  let first=null;
  for(const [id,label,pri,foc,own] of buttons){const b=document.createElement('button');b.className='btn'+(pri?'':' ghosty');b.textContent=label;b.dataset.ans=id;if(label.length>28)b.dataset.tip=label;b.onclick=e=>{if(!own||e.isTrusted)done(id);};d.querySelector('.acts').appendChild(b);if(pri)primary=b;if(foc)first=b;}
  if(host===document.body){scrim.classList.add('top');d.classList.add('top');}
  else if(host!==surface){scrim.classList.add('in-win');d.classList.add('in-win');}
  host.append(scrim,d);requestAnimationFrame(()=>{scrim.classList.add('on');d.classList.add('on');(first||primary)?.focus({preventScroll:true});});
  document.addEventListener('keydown',key,true);
  /* a click that was on its way to what was there before is no answer (Nova was busy, or came back from a crash) */
  scrim.onclick=()=>{if(performance.now()-t0>=600)done('cancel');};
});}
const askSave=name=>askChoice('Save changes to '+name+'?',"Your changes will be lost if you don't save them.",[['cancel','Cancel'],['discard',"Don't save"],['save','Save',true]]);
/* before Nova restarts (or closes): each unsaved file gets the save prompt in turn; false when the user cancels or a save fails */
async function confirmUnsavedAll(){
  /* Settings > Nova AI's changes not applied: the same question as closing Settings (Keep editing keeps Nova open) */
  if(!await novaUnappliedOk())return false;
  if(!await cloneCloseOk())return false;
  const views=[];if(peek?.v?.dirty)views.push([peek.path,peek.v]);
  for(const t of tiles)if(t.kind==='file'&&t.view?.dirty)views.push([t.path,t.view]);
  for(const [path,v] of views){if(!v.dirty)continue;const r=await askSave(baseName(path));if(r==='cancel')return false;if(r==='save'&&!(await v.save()))return false;}
  return true;
}
/* Restart now (Nova app): the new Nova follows Start as administrator */
async function restartApp(){
  await ADMIN.saving;
  if(!(await confirmUnsavedAll()))return;
  log.info('admin','restart',{start_admin:ADMIN.start});
  try{await desktop.nova.restartApp();}catch(e){log.error('admin','restart failed',{reason:e.message||String(e)});toast('Could not restart: '+(e.message||e));}
}
