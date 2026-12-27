/* ---- Settings > Nova AI keys and usage (round 69 E, the user's pick 2026-12-13: mockups/round69/e-nova-api-section.html; plan
   2026-12-11-nova-tavily-web-search.md, Task 7) ----
   Nova AI's Google AI keys, Web answers and Today's Gemini use in a section of their own, the item right after Nova AI: plain
   titled cards (no folds) in that order. The groups are the ones Settings > Nova AI had, moved as built: the key list, the
   add row with Save and test, the up arrow, Remove asking in its row and the AI Studio note (part 100), the Google Search
   and Tavily lanes (part 100, round 69 C) and the use card (part 110), with their handlers as they are (pfClick,
   novaStudioClick -> novaWebClick, the key field's Enter). Key actions act at once; nothing here is part of Nova AI's Apply,
   so a draft on Nova AI stays while the user is here (the dot by Nova AI says so). Every way to the keys (novaKeysOpen) or the
   web key (novaWebOpen) and the strip's facts on Nova AI open this section at their group (novaApiOpen). The use card polls
   only while this section shows (novaUsageArm). */
const NOVA_API={go:''};
const NOVA_API_GROUPS=['keys','web','usage'];
function novaApiHTML(){
  const studio=IN_TAURI?'<button class="mini" data-act="nova-studio">Open AI Studio</button>':`<a class="mini" href="${NOVA_AISTUDIO}" target="_blank" rel="noopener">Open AI Studio</a>`;
  const keys=`<div class="pf-card"><div data-out="novaKeys">${novaKeysHTML()}</div>${novaAddHTML(false)}`+
    `<div class="nova-msg${NOVA.kcls?' '+NOVA.kcls:''}" data-out="novaMsg" role="status">${esc(NOVA.kmsg)}</div>`+
    `<div class="pf-row top"><div class="lb"><small>Free from AI Studio. Kept in ${IN_TAURI?'':'the Nova app, in '}Windows Credential Manager. Nova AI uses the next key only when one stops working, never to go past Google's daily free limit. On Google's free tier, Google may use what you say and what Nova AI finds to improve its products.</small></div>${studio}</div></div>`;
  return `<div class="na" data-nv="api">`+
    `<div class="pf-card-t" data-na="keys" role="heading" aria-level="3" tabindex="-1">Google AI keys<span class="hint">act at once</span></div>${keys}`+
    `<div class="pf-card-t" data-na="web" role="heading" aria-level="3" tabindex="-1">Web answers<span class="hint">key actions act at once</span></div>${novaWebHTML()}`+
    `<div class="pf-card-t" data-na="usage" role="heading" aria-level="3" tabindex="-1">Today's Gemini use</div><div class="pf-card"><div data-out="novaUsage">${novaUsageHTML()}</div></div></div>`;
}
/* the section opened (pfShow): the keys, the web key's state (and the month's credits when due) and today's use are read;
   a group asked for (novaApiOpen) is scrolled into view and gets the focus. Two frames: a sheet that opens with a click
   focuses its side list in the next frame (openPrefs), and the group's title takes it after that */
function novaApiPaint(){
  pfNovaKeys();novaWebOpened();novaUsageRead();
  if(NOVA_API.go)requestAnimationFrame(()=>requestAnimationFrame(()=>{if(PF.el&&PF.cur==='novaapi')novaApiGo();}));
}
/* the asked-for group's title at the top of the sheet's body, with the keyboard focus (as Nova AI's folds focused their
   header): Tab goes on to the group's first control */
function novaApiGo(){
  const g=NOVA_API.go;NOVA_API.go='';
  const t=PF.el?.querySelector(`[data-na="${g}"]`),b=PF.el?.querySelector('.pf-body');if(!t||!b)return;
  b.scrollTop=Math.max(0,b.scrollTop+t.getBoundingClientRect().top-b.getBoundingClientRect().top-4);
  t.focus({preventScroll:true});
}
/* everything that sends the user to the keys (keys), the web key (web) or today's use (usage): Settings > Nova AI keys and usage at
   that group, from a closed sheet or any section */
function novaApiOpen(group){
  const last=PF.last;
  NOVA_API.go=NOVA_API_GROUPS.includes(group)?group:'keys';PF.last='novaapi';
  if(PF.el&&PF.cur==='novaapi'){novaApiGo();return;}
  if(!PF.el)openPrefs();
  /* a dialog kept Settings shut (openPrefs): nothing is left asked for, and the next open goes where it would have */
  if(!PF.el){NOVA_API.go='';PF.last=last;return;}
  /* a Nova AI draft kept from a forced close opens Settings at Nova AI (openPrefs): Nova AI API is what was asked for */
  if(PF.el&&PF.cur!=='novaapi')pfShow('novaapi',false);
}
