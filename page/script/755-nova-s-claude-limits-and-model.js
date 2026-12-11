/* ---- Nova reads Claude's own limits (plan docs/superpowers/plans/2026-12-11-nova-usage-and-model.md, Task 2) ----
   helm_tool claude_usage: the account's 5-hour and 7-day limits, from SL.lim (the newest reading of any Claude window
   Helm opened with its status row; memory only, never stored). The demo with no Claude window yet answers slDemo's
   sample. The answer is fixed words and numbers only (no text from Claude); a window whose reset passed says it started
   over; a reading older than CLU_OLD says how old it is. Logs: how many limits are known, nothing else. */
const CLU_OLD=600000;
function cluLimits(){
  if(SL.lim)return SL.lim;
  if(!IN_TAURI){const d=slDemo('demo');return{ts:d.ts,five:d.five,seven:d.seven};}
  return null;
}
function cluLine(name,l,now){
  if(!l)return '';
  if(l.at&&l.at*1000<=now)return 'Your Claude '+name+' limit started over at '+slReset(l.at)+'; there is no reading since.';
  if(!slLive(l))return '';
  const p=Math.round(l.pct);
  return 'Your Claude '+name+' limit: '+p+'% used, '+(100-p)+'% left'+(l.at?', starts over at '+slReset(l.at)+', in '+novaMins(l.at-now/1000,true):'')+'.';
}
function cluSay(){
  const lim=cluLimits(),now=Date.now();
  log.info('nova','claude limits',{known:lim?(lim.five?1:0)+(lim.seven?1:0):0});
  if(!lim)return{ok:true,said:SET.claudeRow===false
    ?"Claude's status row is off (Settings > Agents), so Helm does not read your Claude limits."
    :'Helm has no reading of your Claude limits yet. Claude Code sends them to a Claude window Helm opened after its first reply, on Pro, Max and Ultra plans.'};
  let said=[cluLine('5-hour',lim.five,now),cluLine('7-day',lim.seven,now)].filter(Boolean).join(' ');
  if(now-lim.ts>CLU_OLD)said+=" Read "+novaMins((now-lim.ts)/1000,true)+" ago, at Claude's last reply in a Helm window; use since then is not in it.";
  return{ok:true,said};
}
Object.assign(NOVA_MAP,{
  claude_usage:{line:"Claude's 5-hour and 7-day limits: % used and when each resets",nd:"Claude's limits",
    decl:{description:"Claude's 5-hour and 7-day usage limits (the user's Claude plan, not Gemini): how much is used and left, and when each starts over. From Helm's status rows.",
      parameters:{type:'object',properties:{}}},
    run:()=>cluSay()}});
