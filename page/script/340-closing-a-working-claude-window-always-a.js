/* closing a working Claude window always asks (the close light, the menus, Ctrl+Shift+X). From the keyboard
   (key) any Claude window that has not ended asks, and so does a terminal running a command; a click on a
   terminal's close light closes it as before. Enter answers Close only after the dialog's guard, Esc cancels. */
const stillRunning=(t,key)=>t.state!=='dead'&&(t.kind==='agent'?key||t.ag?.st==='working':t.ai?key||t.state==='busy':key&&t.kind==='term'&&t.state==='busy');
async function requestClose(t,key,nova){
  if(t.tm&&TEAM)return teamCloseOne(t);
  /* also at the end of the team, when the user typed a next goal. Nova AI's close of that window asks further down */
  if(ttOf(t)?.role==='orchestrator'&&(!ttOver()||!(nova||NOVA.pressing)&&ttTyped(TT))){if(await ttCloseOne(t)&&tiles.includes(t))closeTile(t);return;}
  /* another agent of that team: its work ends with its window, so Nova AI asks first, also when it only waits */
  if((nova||NOVA.pressing)&&!ttOver()&&TMR.live(ttOf(t))){if(await ttStopOne(ttOf(t))&&tiles.includes(t))closeTile(t,true);return;}
  /* the last window of a team that is over closes the team, and "Put it in the project" with it */
  if((nova||NOVA.pressing)&&ttOf(t)&&ttOver()&&!TT.agents.some(a=>a.t&&a.t!==t)){await ttAskClose(false);return;}
  /* Nova AI's close (round 54 A) stays hers through the question, which only the user answers */
  nova=!!(nova||NOVA.pressing);
  if(t.kind==='file'&&t.view?.dirty){const r=await askSave(baseName(t.path));if(r==='cancel')return;if(r==='save'&&!(await t.view.save()))return;}
  else if(stillRunning(t,key)){const r=await askChoice('Close '+t.label+'?','It is still running.',[['cancel','Cancel'],['close','Close',true]]);if(r!=='close'||!tiles.includes(t))return;}
  closeTile(t,nova);
}

