/* ---- the map's entry replace_in_files (spec 2026-12-09, piece 6; the look is round 60 C) ----
   find and replace (and project or folder, case, word, regex, include, as the search bar takes them): the first call
   fills the search bar, runs the search to its end and opens the review (rpStart); it answers the counts with
   needs_approval (verb replacing), keyed on the exact find, replacement, folder and options, so an approval never
   runs another replace. The same call again, approved, applies what is ticked in that review (the user may untick
   lines first, or click Apply: then the approval is used up). A review closed or changed meanwhile refuses. undo:true
   is Undo (rpUndo), at once. The answers carry counts only: no file names or text from the files reach Gemini. Both
   worlds (the demo replaces in its sample files). Logs: helm_tool's line only; never the find text or the replacement. */
async function novaReplace(a,ctx){
  if(a.undo===true){
    const u=await rpUndo();if(u.error)return u;
    if(!u.written&&!u.left&&!u.unsaved&&!u.failed)return{ok:true,said:'Nothing to undo: no replace ran in this run, or it was undone already.'};
    return{ok:true,said:(u.written?'Put back '+novaS(u.written,'file','files')+'.':'Nothing was put back.')+
      (u.unsaved?' '+(u.unsaved===1?'1 file has unsaved edits in Helm, so it was not undone yet':u.unsaved+' files have unsaved edits in Helm, so they were not undone yet')+'; once saved or closed, undo again.':'')+
      (u.failed?' '+(u.failed===1?'1 file':u.failed+' files')+' could not be written; undo again to try once more.':'')+
      (u.left?' '+(u.left===1?'1 file was changed since, so it was left as it is.':u.left+' files were changed since, so they were left as they are.'):''),count:u.written};}
  const find=novaStr(a.find).slice(0,500),rep=typeof a.replace==='string'?a.replace.slice(0,500):'';
  if(!find)return{error:'Say what text to find.'};
  if(!rep)return{error:'Say what to replace it with.'};
  if(dialogOpen)return{error:novaBusy};
  if(PF.el)return{error:'Settings is open, and the search bar never opens over it. Close Settings first.'};
  let dir=spRoot(),where='',scope={type:'root'};
  if(novaStr(a.project)){const m=await novaMatch('project',a.project,null,ctx);if(m.error)return m;dir=m.item;where=' in '+m.label;scope={type:'project',path:m.item};}
  else if(novaStr(a.folder)){const f=await novaItem(a.folder,'folder',ctx,{root:true});if(f.error)return f;
    if(!isRoot(f.item.path)){dir=f.item.path;where=' in '+f.label;scope={type:'folder',path:dir};}}
  if(ctx.cancelled)return novaOff;
  const o={q:find,cs:a.case===true,ww:a.word===true,rx:a.regex===true,inc:novaStr(a.include).slice(0,300),scope,where};
  const key='replace|'+JSON.stringify([find,rep,FS.norm(dir),o.cs,o.ww,o.rx,o.inc]);
  if(!rpLive(key)){
    /* a new review gets its own approval: one given for an earlier review of the same words is dropped */
    if(NAP.apr&&String(NAP.apr.key).startsWith(key))NAP.apr=null;
    if(dialogOpen)return{error:novaBusy};
    const r=await rpStart(o,rep,ctx);if(r.error||r===novaOff)return r;if(r.answer)return r.answer;
    /* the review must hold what the key was built from: the user may have typed in the bar while it searched */
    const O=RP.opts||{};
    if(RP.find!==find||RP.rep!==rep||FS.norm(O.dir||'')!==FS.norm(dir)||!!O.case!==o.cs||!!O.word!==o.ww||!!O.regex!==o.rx||(O.include||'')!==o.inc||(O.exclude||''))
      return{error:'The search bar was changed while the review opened, so nothing was asked or replaced. The review on screen is the user\'s now.'};
    RP.key=key;}
  const t=rpTotals(),blk=RP.plan.blk.length,cant=blk?' '+novaS(blk,'file cannot','files cannot')+' change and '+(blk===1?'is':'are')+' left out.':'';
  if(!t.on)return{error:(RP.plan.ok.length?'Nothing is ticked in the review.':'No file with that text can change.')+cant};
  const counts=novaS(t.on,'change','changes')+' in '+novaS(t.fs,'file','files')+where+'.'+cant;
  /* the approval's key holds the ticked set too: re-ticking lines after it was spoken asks again */
  const akey=key+'|'+rpTickSig();
  const g=await novaApprove(ctx,{tool:'helm_tool',key:akey,act:'replacing in '+novaS(t.fs,'file','files'),words:novaSubject(novaWordsOf('replacing in '+novaS(t.fs,'file','files')),t.fs)});
  if(g){if(g.needs_approval)g.said='The review in the search bar shows '+counts+' '+g.said+' The user can untick lines there, or click Apply.';return g;}
  if(!rpLive(key)||key+'|'+rpTickSig()!==akey)return{error:'The review was closed or changed, so nothing was replaced.'};
  const x=await rpApply('nova');if(x.error)return x;
  const left=x.left?' '+(x.left===1?'1 file was changed since the review, so it was left as it is.':x.left+' files were changed since the review, so they were left as they are.'):'';
  if(!x.files)return{error:'Nothing was replaced.'+left};
  return{ok:true,said:'Replaced '+novaS(x.matches,'match','matches')+' in '+novaS(x.files,'file','files')+'.'+left+' Undo is on screen.',count:x.matches};
}
/* use_helm's press on the review's Apply (NOVA_PRESS_ASK): one spoken approval for the set, its phrase the counts and
   the folder's name only (never text from the files). The key starts replace| (rpExit and the user's own Apply drop
   it) and holds what the review was built from (find, replacement, folder, options) and its plan, so an approval is
   never spent on another review */
function rpPressAsk(){
  const O=RP.opts||{},t=rpTotals(),dir=O.dir||'',where=dir&&FS.norm(dir)!==FS.norm(O.root||spRoot())?' in '+baseName(dir):'';
  const act='replacing '+novaS(t.on,'match','matches')+' in '+novaS(t.fs,'file','files')+where;
  return{tool:'use_helm',key:'replace|use|'+JSON.stringify([RP.find,RP.rep,FS.norm(dir),!!O.case,!!O.word,!!O.regex,O.include||'',O.exclude||'',RP.plan?.id??null,rpTickSig()]),
    act,words:novaSubject(novaWordsOf(act),t.fs)};
}
Object.assign(NOVA_MAP,{
  replace_in_files:{line:'replace in files after the user approves a review, or undo it',nd:'Replace in files',main:'find',
    decl:{description:"Replaces text in the files under the sidebar folder (or one project's or folder's), as search in files finds it. The first call opens the review in the search bar (Before and After, files that cannot change listed) and asks the user's approval; the same call again replaces what is ticked there. undo:true puts back what the last replace changed.",
      parameters:{type:'object',properties:{find:{type:'string'},replace:{type:'string'},project:{type:'string'},folder:{type:'string'},
        case:{type:'boolean',description:'Match case'},word:{type:'boolean',description:'Whole word'},regex:{type:'boolean',description:'find is a regular expression; replace may use $1'},
        include:{type:'string',description:'Globs, comma separated'},undo:{type:'boolean'}}}},
    run:(a,ctx)=>novaReplace(a,ctx)}});

