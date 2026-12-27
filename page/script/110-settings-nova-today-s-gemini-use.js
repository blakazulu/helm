/* ---- Settings > Nova AI keys and usage, today's Gemini use (the usage meter; a card of Nova AI API since round 69 E, part 105) ----
   Google has no API that says how much free use is left, so this shows what Nova itself used today: the app's Rust
   counts it (nova_usage.rs: talks, minutes on the link, the tokens Gemini reports, the text rung's requests and the
   free limits hit, per key and model rung) and answers nova_usage with a report {day, day_start, reset_at, now, talks,
   secs, tokens, keys:[{pos, label, rungs:[{model, name, talks, secs, tokens, requests, hits, hit_at}]}],
   limits:[{model, name, day_cap, day_requests, minute_tokens}], web:{searches, refused, limit_hits}}; the demo makes one up
   (novaUsageDemo). Web searches through Tavily show as one line only when there were any. "Today" is
   Google's day, midnight to midnight Pacific time: the bar is that day, filled up to now, with an orange mark where a
   limit was hit. The free limits are approximate numbers kept in code (nova_ladder::FREE), "unknown" when not known.
   Read when Nova AI API opens, when a talk ends while it shows and once a minute while it shows (novaUsageArm; Settings >
   Nova AI reads it once on opening for the strip's minutes and polls nothing). Keys
   show by label and place here, by place only in Nova AI's answer; never the key. Tokens are what Gemini reported: each
   reply's report counts the talk so far, so a long talk adds up fast. */
const NOVA_AISTUDIO_USAGE='https://aistudio.google.com/usage';
/* the demo's copy of nova_ladder::FREE (the app reads Rust's) */
const NOVA_FREE_DEMO=[['gemini-4-live','Gemini 4 Live','none',null,65000],['gemini-3.8-live','Gemini 3.8 Live','none',null,65000],
  ['gemini-2.5-flash-native-audio-preview-12-2025','Gemini 2.5 native audio','none',null,1000000],['gemini-3.5-flash-lite','Gemini 3.5 Flash Lite','requests',500,null]]
  .map(([model,name,day_cap,day_requests,minute_tokens])=>({model,name,day_cap,day_requests,minute_tokens}));
/* a believable day in the demo: an hour of talks on the first key, one per-minute limit an hour and a half ago */
function novaUsageDemo(){
  const now=Math.floor(Date.now()/1000);
  /* the Pacific clock now: seconds since its midnight (the demo is not exact on the two switch days) */
  const p=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles',hourCycle:'h23',hour:'2-digit',minute:'2-digit',second:'2-digit'}).formatToParts(new Date(now*1000)).map(x=>[x.type,x.value]));
  const since=(+p.hour)*3600+(+p.minute)*60+(+p.second),start=now-since,f=Math.min(1,since/86400);
  const r4={model:'gemini-4-live',name:'Gemini 4 Live',talks:Math.max(1,Math.round(9*f)),secs:Math.round(2580*f)+40,tokens:Math.round(118000*f)+2300,requests:0,hits:since>7200?1:0,hit_at:since>7200?now-5400:null};
  const r38={model:'gemini-3.8-live',name:'Gemini 3.8 Live',talks:0,secs:r4.hits?75:0,tokens:r4.hits?3100:0,requests:0,hits:0,hit_at:null};
  const rungs=[r4,...(r4.hits?[r38]:[])];
  return {day:'',day_start:start,reset_at:start+86400,now,talks:r4.talks,secs:r4.secs+r38.secs,tokens:r4.tokens+r38.tokens,
    keys:[{pos:1,label:'Personal',rungs}],limits:NOVA_FREE_DEMO,web:{searches:4,refused:0,limit_hits:0}};
}
/* reads today's use (the app: Rust; the demo: made up) and paints it */
async function novaUsageRead(){
  if(!IN_TAURI){NOVA.usage=novaUsageDemo();novaUsagePaint();return NOVA.usage;}
  try{NOVA.usage=await desktop.nova.novaUsage();NOVA.usageErr=false;}
  catch(e){NOVA.usageErr=true;log.warn('nova','usage could not be read',{reason:novaCode(e)});}
  novaUsagePaint();return NOVA.usage;
}
/* the card where it shows (Nova AI API, which arms the minute's read), and Nova AI's strip (its minutes fact) */
function novaUsagePaint(){const b=PF.el?.querySelector('[data-out=novaUsage]');if(b){b.innerHTML=novaUsageHTML();novaUsageArm();}novaPaint();}
/* while the meter shows in Nova AI API, it is read again once a minute (the bar, "Resets in" and a talk going on move on):
   one timer, armed by novaUsagePaint, stopped when the section changes or Settings closes (novaUsageStop); no read while
   Nova is hidden */
function novaUsageStop(){clearTimeout(NOVA.usageT);NOVA.usageT=0;}
function novaUsageArm(){
  if(NOVA.usageT||!PF.el||PF.cur!=='novaapi')return;
  NOVA.usageT=setTimeout(()=>{NOVA.usageT=0;
    if(!PF.el||PF.cur!=='novaapi'||!PF.el.querySelector('[data-out=novaUsage]'))return;
    if(document.hidden)novaUsageArm();else novaUsageRead();},60000);
}
/* 52800 -> "52.8K", 65000 -> "65K", 1000000 -> "1M" */
const novaTok=n=>n>=1e6?+(n/1e6).toFixed(1)+'M':n>=1e3?+(n/1e3).toFixed(1)+'K':String(n);
/* seconds as minutes: "under a minute", "19 min", "1 h 5 min" (spoken: "minutes", "hours") */
function novaMins(s,spoken){
  const m=Math.round(s/60);if(m<1)return s>0?'under a minute':(spoken?'no minutes':'0 min');
  const h=Math.floor(m/60),r=m%60,mw=n=>spoken?n+(n===1?' minute':' minutes'):n+' min',hw=n=>spoken?n+(n===1?' hour':' hours'):n+' h';
  return h?hw(h)+(r?' '+mw(r):''):mw(m);
}
const novaTalks=n=>n+(n===1?' talk':' talks');
const novaClock=t=>new Date(t*1000).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'});
const novaLimitOf=(r,model)=>(r.limits||[]).find(l=>l.model===model);
/* the free limit a rung hit: per minute on a Live rung (no daily cap), the day's on the text rung */
const novaHitWord=(r,model)=>novaLimitOf(r,model)?.day_cap==='requests'?'daily':'per-minute';
/* one rung's line: "Gemini 4 Live: 19 min, 6 talks, 52.8K tokens" (the text rung: its requests of the day's cap) */
function novaRungLine(r,x){
  const l=novaLimitOf(r,x.model),parts=[];
  if(x.secs||x.talks)parts.push(novaMins(x.secs));
  if(x.talks)parts.push(novaTalks(x.talks));
  if(x.requests)parts.push(x.requests+(x.requests===1?' request':' requests')+(l?.day_requests?' of about '+l.day_requests:''));
  parts.push(novaTok(x.tokens)+' tokens');
  return x.name+': '+parts.join(', ');
}
/* a rung's free limits: "no daily cap, about 65K tokens a minute"; what is not known says unknown */
const novaLimitLine=l=>l.name+': '+(l.day_cap==='none'?'no daily cap':l.day_cap==='requests'&&l.day_requests?'about '+l.day_requests+' requests a day':'daily cap unknown')+', '+(l.minute_tokens?'about '+novaTok(l.minute_tokens)+' tokens a minute':'tokens a minute unknown');
function novaUsageHTML(){
  const r=NOVA.usage;
  /* a failed read shows that, never the last numbers as if they were now */
  if(!r||(IN_TAURI&&NOVA.usageErr))return `<div class="pf-row"><div class="lb"><small>${NOVA.usageErr?"Could not read today's use.":'Loading...'}</small></div></div>`;
  const len=Math.max(1,r.reset_at-r.day_start),at=t=>Math.max(0,Math.min(100,(t-r.day_start)/len*100)).toFixed(2)+'%';
  const hits=r.keys.flatMap(k=>k.rungs.filter(x=>x.hit_at!=null));
  const sum=r.talks||r.tokens?novaMins(r.secs)+' in '+novaTalks(r.talks)+', '+novaTok(r.tokens)+' tokens Gemini reported':'Nothing yet today';
  /* web searches through Tavily (nova_usage's web, counted apart from Gemini): one line, only when there were any */
  const web=Math.max(0,Math.floor(+r.web?.searches||0));
  const studio=IN_TAURI?'<button class="mini" data-act="nova-usage-studio">Check in AI Studio</button>':`<a class="mini" href="${NOVA_AISTUDIO_USAGE}" target="_blank" rel="noopener">Check in AI Studio</a>`;
  let h=`<div class="pf-row top nu-top"><div class="lb"><span data-nu="sum">${esc(sum)}</span>`+
    `<div class="nu-bar" role="img" aria-label="Google's day, midnight to midnight Pacific time: ${esc(at(r.now))} gone${hits.length?', '+hits.length+(hits.length===1?' limit':' limits')+' hit':''}"><i style="width:${at(r.now)}"></i>${hits.map(x=>`<b style="left:${at(x.hit_at)}" data-tip="${esc(x.name)} hit its free ${novaHitWord(r,x.model)} limit at ${esc(novaClock(x.hit_at))}"></b>`).join('')}</div>`+
    `<small>Counted by Nova on this PC since midnight Pacific time (Google's day). Tokens are what Gemini reported: each reply counts the talk so far. Each voice sample counts as a request: the ones you play here, and the ones Nova fetches ahead when you pick a voice or a personality. Resets in ${esc(novaMins(Math.max(0,r.reset_at-r.now)))}.</small>${web>0?`<small data-nu="web">Web searches today: ${web} (Tavily)</small>`:''}</div>${studio}</div>`;
  for(const k of r.keys){
    const name=k.label!=null?esc(k.label)+` <span class="nu-k">key ${k.pos}</span>`:'A removed key';
    h+=`<div class="pf-row top" data-nu-key="${k.pos??0}"><div class="lb">${name}${k.rungs.map(x=>`<small>${esc(novaRungLine(r,x))}</small>`).join('')}`+
      k.rungs.filter(x=>x.hit_at!=null).map(x=>`<small class="nu-hit">${esc(x.name)} hit its free ${novaHitWord(r,x.model)} limit at ${esc(novaClock(x.hit_at))}${x.hits>1?' ('+x.hits+' times today)':''}</small>`).join('')+'</div></div>';
  }
  h+=`<div class="pf-row top"><div class="lb">Free limits, approximate${(r.limits||[]).map(l=>`<small>${esc(novaLimitLine(l))}</small>`).join('')}`+
    `<small>Google has no way to ask how much free use is left. These numbers are what AI Studio showed and may change; AI Studio shows your key's real use.</small></div></div>`;
  return h;
}
/* what Nova AI says for "how much Gemini have I used today?" (the nova_usage tool): the day in short (said, at most 400
   characters as novaResult keeps it) and the details as items: one per key and model, then the free limits */
function novaUsageSay(r){
  const hits=r.keys.reduce((n,k)=>n+k.rungs.filter(x=>x.hit_at!=null).length,0);
  const said=(r.talks||r.tokens?'Today, since midnight Pacific time: '+novaTalks(r.talks)+', '+novaMins(r.secs,true)+', '+novaTok(r.tokens)+' tokens Gemini reported (each reply counts the talk so far).':'Nothing used yet today (since midnight Pacific time).')+
    (hits?' A free limit was hit today; the items say when.':' No free limit hit today.')+
    ' Google cannot say how much is left; AI Studio shows the real numbers. It resets in '+novaMins(Math.max(0,r.reset_at-r.now),true)+'.';
  const items=[];
  for(const k of r.keys){
    /* by place only: a key's label is the user's own words */
    const who=k.pos!=null?'Key '+k.pos:'A removed key';
    for(const x of k.rungs)items.push(who+', '+novaRungLine(r,x)+(x.hit_at!=null?', hit its free '+novaHitWord(r,x.model)+' limit at '+novaClock(x.hit_at):''));
  }
  for(const l of r.limits||[])items.push('Free limit, approximate: '+novaLimitLine(l));
  return {said,items};
}

