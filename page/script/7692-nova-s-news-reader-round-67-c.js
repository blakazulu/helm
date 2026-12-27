/* ==================== Nova AI's news: the stories and the story pane (round 67 C, in the web card since round 77 A) ====================
   The kind 'news' of Nova AI's surface (plan docs/superpowers/plans/2026-12-10-nova-surface-slice-2.md, Task 5; spec
   docs/superpowers/specs/2026-12-10-nova-visual-surface-design.md, "News reader"; the look mockups/round67/c-page-reader.html;
   since docs/superpowers/plans/2026-12-15-nova-web-card.md, Task 3, a pane of the web card, mockups/round77/a-one-feed.html):
   Nova AI shows the news she found with Google Search through show {kind:'news', args:{topic, stories:[{h, src, dek, body,
   n}]}}. The kind has no chip or card of its own (alias 'web'): its stories are rows of the web card's list (part 7690)
   and the selected story shows in this part's pane (WEB_PANES.n): the motif, the topic, the headline, the byline,
   Nova AI's short version, her longer summary, the end line, and a footer (Previous and Next, text size, n of m, Open in
   browser). The keys (J or Down, K or Up, Enter opens the story's source: nova.next, nova.prev, nova.open) are the web
   card's, while a story is selected. A story's link is source n of the turn its call came in (part 767: nsSources, later
   ones through the kind's ground hook, newsGround), opened through nsOpenSource (http and https only, quietly); stories
   kept from an earlier talk keep the link they had (their turn numbers were that talk's: s.sess). Stories live in memory
   only (NEWS, no store key), the newest call first, NEWS_MAX at most. Everything from Nova AI is set as text, never as HTML;
   the motifs are drawn from constants and numbers only. A read without args answers counts only. Logs news {op,
   stories} only: never a topic, headline, story, source, URI or domain. */
const NEWS_MAX=30,NEWS_SIZES=[.92,1,1.1,1.22],NEWS_TOPIC=40,NEWS_H=200,NEWS_SRC=80,NEWS_DEK=600,NEWS_BODY=6000,NEWS_PARAS=12;
/* list: the stories, newest call first; size: the index into NEWS_SIZES; at: when the last call came. Which story shows
   is the web card's selection (WEB.sel, part 7690) */
const NEWS={list:[],size:1,at:0};
let newsSeq=0;
const NEWS_IC={
  news:nsSv('<rect x="2" y="2.5" width="12" height="11" rx="2"/><path d="M5 6h6M5 8.5h6M5 11h3.5"/>'),
  up:nsSv('<path d="M4 10l4-4 4 4"/>'),
  down:nsSv('<path d="M4 6l4 4 4-4"/>'),
  back:nsSv('<path d="M10 3.5L5.5 8l4.5 4.5"/>')};
const newsOf=id=>NEWS.list.find(s=>s.id===id)||null;
/* the selected story (the web card's selection while it is a story), or null */
const newsSel=()=>WEB.sel?.k==='n'?newsOf(WEB.sel.id):null;
const newsUnread=()=>NEWS.list.filter(s=>!s.seen).length;
const newsStories=n=>n===1?'1 story':n+' stories';
/* the longer text: cut to NEWS_BODY, split at blank lines, at most NEWS_PARAS paragraphs (the rest joins the last) */
function newsParas(b){
  const t=ansCut(String(b??'').replace(/\r\n?/g,'\n'),NEWS_BODY);
  const p=t.split(/\n[ \t]*\n/).map(x=>x.replace(/\s+/g,' ').trim()).filter(Boolean);
  if(p.length>NEWS_PARAS)p.splice(NEWS_PARAS-1,p.length,p.slice(NEWS_PARAS-1).join(' '));
  return p;
}
/* "N min read": the words of the short version and the text, 200 a minute, at least 1 */
function newsMin(s){const w=[s.dek,...s.body].join(' ').split(/\s+/).filter(Boolean).length;return Math.max(1,Math.ceil(w/200));}

/* ---- what Nova AI does (show news) ---- */
function newsAct(a,ctx){
  const keys=Object.keys(a||{});
  if(!keys.length){
    /* a read: counts only, never a headline or a story (web text Nova AI would read back) */
    if(!NEWS.list.length)return{ok:true,said:'No news yet.',shown:false};
    return{ok:true,said:'Stories: '+NEWS.list.length+'. Unread: '+newsUnread()+'.'};
  }
  const demo=!!ctx?.demo;
  if(!IN_TAURI&&!demo)return{error:NOVA_APP_ONLY};
  const topic=ansCut(ansLine(a.topic),NEWS_TOPIC)||'News',at=nsClock();
  const turn=demo?null:Number.isInteger(ctx?.turn)?ctx.turn:null,sess=demo?null:NOVA.sess;
  /* the schema refuses more than 12 and an empty headline; kept so here all the same */
  const fresh=[];
  for(const r of (Array.isArray(a.stories)?a.stories:[]).slice(0,12)){
    if(!r||typeof r!=='object'||Array.isArray(r))continue;
    const h=ansCut(ansLine(r.h),NEWS_H);if(!h)continue;
    const s={id:'n'+(++newsSeq),topic,h,src:ansCut(ansLine(r.src),NEWS_SRC),dek:ansCut(ansLine(r.dek),NEWS_DEK),body:newsParas(r.body),
      n:Number.isInteger(r.n)&&r.n>=1?r.n:null,turn,sess,at,seen:false,opened:false,link:null,...(demo?{demo:true}:{})};
    s.link=newsLinkNow(s);
    fresh.push(s);
  }
  /* nothing to show: no empty reader, and the stories there stay (Review Focus 5) */
  if(!fresh.length)return{ok:true,said:'No stories to show.',shown:false};
  /* a replay of the demo's script replaces its stories */
  if(demo)NEWS.list=NEWS.list.filter(s=>!s.demo);
  /* the item Nova made for this search by itself (part 7671) gives way to her stories, as it does to her answer (ansAct);
     one of an earlier search stays (webAutoGive) */
  webAutoGive(Number.isInteger(ctx?.turn)?ctx.turn:null);
  NEWS.list=[...fresh,...NEWS.list].slice(0,NEWS_MAX);
  NEWS.at=at;
  /* the web card selects the first fresh story (read once the open card shows it: webPaint), its narrow form shows that
     story, not the list (as for a new answer, part 7691), and a filter on answers turns back to All */
  WEB.sel={k:'n',id:fresh[0].id};WEB.reading=true;
  if(WEB.f!=='all'&&WEB.f!=='n')WEB.f='all';
  /* Nova AI showed what her search found: Nova adds no item of its own for it (part 7671) */
  wsAutoOff();
  log.info('nova','news',{op:'shown',stories:fresh.length});
  return{ok:true,said:fresh.length===1?'1 story in the reader.':fresh.length+' stories in the reader.'};
}
/* source n of the story's turn, while its talk's sources are kept: {uri, domain} or null. Nova AI often searches, talks,
   and shows the news turns later: a turn without sources of its own takes the last search before it (nsSourcesNear) */
function newsLinkNow(s){
  if(!s||s.n==null||s.turn==null||s.sess!==NOVA.sess)return null;
  const x=nsSourcesNear(s.turn).src[s.n-1];
  return x&&x.uri?{uri:x.uri,domain:x.domain}:null;
}
/* the story's link: from its turn's sources now, else the one it kept (its talk is over) */
function newsLink(s){return newsLinkNow(s)||s?.link||null;}
/* web sources came for a reply's turn of this talk: the stories of that turn take their links; the open web card
   repaints (its rows' sources, the story's byline and footer) when one of them changed */
function newsGround(turn){
  if(!NG.turns.has(turn))return;
  let changed=false;
  for(const s of NEWS.list){
    /* that turn's stories, and later ones that take that turn's sources (nsSourcesNear) */
    if(s.sess!==NOVA.sess||s.turn==null||s.turn<turn||nsNearTurn(s.turn)!==turn)continue;
    const l=newsLinkNow(s);if(l&&(l.uri!==s.link?.uri||l.domain!==s.link?.domain)){s.link=l;changed=true;}
  }
  if(!changed)return;
  const b=NS.chips.get('web')?.card?.querySelector('.ns-body');
  if(b)webPaint(b);
}

/* ---- the motifs (the mockup's art: two lights over a deep tint, a motif in white lines), from constants only ---- */
const NEWS_MOTIFS=['chip','sun','type','bars','orbit','waves'];
const NEWS_PAL=[['#0A84FF','#64D2FF','#2b2a8c'],['#FF9F0A','#FF375F','#7a2a10'],['#30D158','#64D2FF','#0b3d2e'],
  ['#BF5AF2','#5E5CE6','#1d1f5e'],['#FF375F','#5E5CE6','#2a0f3a'],['#5E5CE6','#0A84FF','#FF9F0A']];
/* the SVG of the motif picked by the seed (topic + headline); the seed itself never goes into it */
function newsMotif(seed){
  const m=NEWS_MOTIFS[hashNum(String(seed??''))%NEWS_MOTIFS.length],W8='rgba(255,255,255,';let p='';
  if(m==='chip'){
    const x=150,y=45,s=130;
    for(let i=0;i<8;i++){const o=16+i*14.5;
      p+=`<path d="M${x+o} ${y}v-18M${x+o} ${y+s}v18M${x} ${y+o}h-18M${x+s} ${y+o}h18" stroke="${W8}.5)" stroke-width="2" stroke-linecap="round"/>`;}
    for(const [a,b,c2,d] of [[132,60,40,30],[132,150,60,190],[298,80,350,50],[298,140,370,170],[190,27,170,6],[240,193,280,214]])
      p+=`<path d="M${a} ${b}L${c2} ${b}L${c2} ${d}" fill="none" stroke="${W8}.28)" stroke-width="1.4"/><circle cx="${c2}" cy="${d}" r="3.5" fill="${W8}.6)"/>`;
    p+=`<rect x="${x}" y="${y}" width="${s}" height="${s}" rx="16" fill="${W8}.08)" stroke="${W8}.6)" stroke-width="1.6"/>`+
      `<rect x="${x+35}" y="${y+35}" width="60" height="60" rx="9" fill="${W8}.2)" stroke="${W8}.75)" stroke-width="1.3"/>`+
      `<circle cx="${x+65}" cy="${y+65}" r="10" fill="#fff" opacity=".85"/><circle cx="${x+65}" cy="${y+65}" r="26" fill="#fff" opacity=".12"/>`;
  }else if(m==='sun'){
    for(let i=0;i<12;i++){const a=Math.PI+i*Math.PI/11,r1=70,r2=120;p+=`<path d="M${290+Math.cos(a)*r1} ${150+Math.sin(a)*r1}L${290+Math.cos(a)*r2} ${150+Math.sin(a)*r2}" stroke="${W8}.35)" stroke-width="2.5" stroke-linecap="round"/>`;}
    p+=`<circle cx="290" cy="150" r="54" fill="${W8}.3)"/><circle cx="290" cy="150" r="38" fill="${W8}.55)"/>`;
    for(let i=0;i<5;i++)p+=`<path d="M0 ${158+i*13}H400" stroke="${W8}${(.32-i*.05).toFixed(2)})" stroke-width="${3-i*.4}"/>`;
    p+=`<rect x="0" y="152" width="400" height="80" fill="rgba(11,11,20,.32)"/>`;
  }else if(m==='type'){
    p+=`<path d="M0 158H400M0 70H400" stroke="${W8}.22)" stroke-dasharray="3 5"/>`+
      `<text x="34" y="158" font-family="Georgia,serif" font-size="150" fill="${W8}.85)">Aa</text>`+
      `<text x="236" y="150" font-family="'Segoe UI',Arial,sans-serif" font-size="112" font-weight="700" fill="${W8}.3)">&#1488;&#1489;</text>`+
      `<rect x="226" y="166" width="140" height="10" rx="5" fill="${W8}.35)"/><rect x="226" y="184" width="90" height="10" rx="5" fill="${W8}.2)"/>`;
  }else if(m==='waves'){
    for(let i=0;i<7;i++){const y=60+i*24,a=14+i*3;let d=`M-10 ${y}`;for(let x=-10;x<=410;x+=20)d+=` L${x} ${(y+Math.sin((x+i*30)/38)*a).toFixed(1)}`;
      p+=`<path d="${d}" fill="none" stroke="${W8}${(.15+i*.08).toFixed(2)})" stroke-width="${1.2+i*.35}" stroke-linecap="round"/>`;}
    p+=`<circle cx="320" cy="46" r="18" fill="${W8}.5)"/>`;
  }else if(m==='orbit'){
    for(let i=0;i<4;i++)p+=`<ellipse cx="200" cy="112" rx="${60+i*40}" ry="${22+i*15}" fill="none" stroke="${W8}${(.42-i*.08).toFixed(2)})" transform="rotate(-14 200 112)"/>`;
    p+=`<circle cx="200" cy="112" r="16" fill="${W8}.8)"/><circle cx="200" cy="112" r="32" fill="${W8}.12)"/>`;
    for(let i=0;i<10;i++)p+=`<circle cx="${(318-i*9).toFixed(1)}" cy="${(54+i*4.2).toFixed(1)}" r="${(5-i*.42).toFixed(2)}" fill="${W8}${(.9-i*.08).toFixed(2)})"/>`;
    for(const [x,y] of [[40,40],[90,180],[350,190],[370,90],[30,130],[150,26]])p+=`<circle cx="${x}" cy="${y}" r="1.6" fill="#fff" opacity=".7"/>`;
  }else{
    p+=`<circle cx="310" cy="58" r="24" fill="${W8}.7)"/>`;
    const H=[60,90,48,120,76,104,58,84,132,70,96,54];let x=8;
    for(const h of H){const w=28;p+=`<rect x="${x}" y="${150-h}" width="${w}" height="${h}" rx="3" fill="${W8}.18)"/>`;
      for(let k=0;k<3;k++)if((x+k*7+h)%3===0)p+=`<rect x="${x+6}" y="${150-h+10+k*16}" width="5" height="5" fill="#ffd27a" opacity=".85"/>`;x+=w+4;}
    for(let i=0;i<5;i++)p+=`<path d="M${30+i*50} ${164+i*9}h${120-i*14}" stroke="${W8}${(.3-i*.04).toFixed(2)})" stroke-width="2" stroke-linecap="round"/>`;
  }
  return `<svg viewBox="0 0 400 220" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${p}</svg>`;
}
/* a story's art: the motif on one of six fixed palettes, both picked by its topic and headline */
function newsArt(s,cls){
  const seed=s.topic+s.h,pal=NEWS_PAL[(hashNum(seed)>>>3)%NEWS_PAL.length],e=ansEl('span','ns-nw-art '+cls);
  e.setAttribute('aria-hidden','true');
  e.style.setProperty('--a1',pal[0]);e.style.setProperty('--a2',pal[1]);e.style.setProperty('--a3',pal[2]);
  e.innerHTML=newsMotif(seed);
  return e;
}

/* ---- the story pane (the web card's reader while a story is selected) ---- */
/* the shown source of a story: its publisher, else its link's domain */
const newsSrc=s=>s.src||newsLink(s)?.domain||'Unknown source';
const newsMark=s=>nsFav(newsLink(s)?.domain||s.src);
/* the open web card's story pane, or null */
function newsRoot(){return webRoot()?.querySelector('.ns-wb-p>.ns-nw-p')||null;}
/* the pane's frame (WEB_PANES.n.frame, once per card body): the story's scroller and the footer (Previous and Next,
   text size, n of m, Open in browser; the narrow card's Back is the web card's own); its clicks wired here */
function newsPaneFrame(){
  const p=document.createElement('section');p.className='ns-nw-p';
  p.innerHTML=`<div class="ns-nw-sc"></div><footer class="ns-nw-ft">`+
    `<button type="button" class="ns-nw-ib" data-nw="step" data-v="-1" data-tip="Previous (K)" aria-label="Previous story">${NEWS_IC.up}</button>`+
    `<button type="button" class="ns-nw-ib" data-nw="step" data-v="1" data-tip="Next (J)" aria-label="Next story">${NEWS_IC.down}</button>`+
    `<span class="ns-nw-sz"><button type="button" data-nw="size" data-v="-1" aria-label="Smaller text">A</button><button type="button" data-nw="size" data-v="1" aria-label="Larger text">A</button></span>`+
    `<span class="ns-nw-pos"></span><button type="button" class="ns-nw-open" data-nw="open" aria-label="Open in browser"><span>Open in browser</span>${ANS_IC.open}</button></footer>`;
  p.addEventListener('click',e=>{
    const btn=e.target.closest('[data-nw]');if(!btn||!p.contains(btn))return;
    const k=btn.dataset.nw;
    if(k==='step')newsStep(+btn.dataset.v);
    else if(k==='size')newsSize(+btn.dataset.v);
    else if(k==='open')newsOpen();
  });
  return p;
}
/* the story s in the pane p (WEB_PANES.n.fill): the motif, the topic, the headline, the byline, Nova AI's short version,
   the paragraphs, the end line, then the footer. A repaint of the same story keeps where it was read; a story chosen
   (sel, from webSelect) starts at the top and fades in as the reader's did */
function newsPaneFill(p,s,sel){
  const sc=p.querySelector('.ns-nw-sc');if(!sc)return;
  p.style.setProperty('--fs',String(NEWS_SIZES[NEWS.size]));
  if(!s){sc.replaceChildren();p._sid=null;newsFoot(p);return;}
  const top=p._sid===s.id&&!sel?sc.scrollTop:0;
  const inn=ansEl('div','ns-nw-in');
  const h=ansEl('h2',null,s.h);h.setAttribute('dir','auto');
  const kick=ansEl('span','ns-nw-k',s.topic);kick.setAttribute('dir','auto');
  inn.append(kick,h,ansEl('div','ns-nw-by'));
  if(s.dek){
    const sum=ansEl('div','ns-nw-sum'),lab=ansEl('span');lab.innerHTML=PAD_IC.mic;lab.append("Nova AI's short version");
    const q=ansEl('p',null,s.dek);q.setAttribute('dir','auto');sum.append(lab,q);inn.append(sum);
  }
  for(const t of s.body){const q=ansEl('p','ns-nw-para',t);q.setAttribute('dir','auto');inn.append(q);}
  const end=ansEl('div','ns-nw-end','End of the story · '+newsSrc(s));end.setAttribute('dir','auto');inn.append(end);
  sc.replaceChildren(newsArt(s,'ns-nw-pa'),inn);sc.scrollTop=top;p._sid=s.id;
  newsByline(p);newsFoot(p);
  if(sel&&!RM.matches)sc.animate([{opacity:0,transform:'translateY(6px)'},{opacity:1,transform:'none'}],{duration:240,easing:NS_OUT});
}
WEB_PANES.n={frame:newsPaneFrame,fill:newsPaneFill};
/* the story the pane shows */
const newsIn=p=>p&&p._sid?newsOf(p._sid):null;
function newsByline(p){
  const s=newsIn(p),by=p.querySelector('.ns-nw-by');if(!s||!by)return;
  const b=ansEl('b',null,newsSrc(s));b.setAttribute('dir','auto');
  by.replaceChildren(newsMark(s),b,ansEl('span',null,newsMin(s)+' min read'));
  if(s.opened){const o=ansEl('span','ns-nw-rd');o.innerHTML=ANS_IC.ok;o.append('Opened');by.append(o);}
}
/* the footer: where the story is in the list the filter shows (n of m, as Previous and Next step through it), the size
   buttons, Open in browser (disabled with no link, its tip says why) */
function newsFoot(p){
  const s=newsIn(p),l=webItems(),i=s?l.findIndex(it=>it.k==='n'&&it.id===s.id):-1,link=s?newsLink(s):null,o=p.querySelector('.ns-nw-open');
  p.querySelector('.ns-nw-pos').textContent=i>=0?(i+1)+' of '+l.length:'';
  o.disabled=!link;
  o.dataset.tip=link?(link.domain?'Opens '+link.domain+' in your browser':'Opens the story in your browser'):'No link for this story';
  for(const b of p.querySelectorAll('[data-nw=step]'))b.disabled=l.length<2;
  const [sm,lg]=p.querySelectorAll('[data-nw=size]');sm.disabled=NEWS.size<=0;lg.disabled=NEWS.size>=NEWS_SIZES.length-1;
}
/* the next (d 1) or previous (d -1) item: the web card's selection (part 7690) */
function newsStep(d){webStep(d);}
/* the selected story's source in the browser (http and https only, quietly), then marked Opened */
function newsOpen(){
  const s=newsSel(),l=s&&newsLink(s);if(!l)return false;
  if(!nsOpenSource(l.uri,'news'))return false;
  s.opened=true;
  const p=newsRoot();if(p&&p._sid===s.id)newsByline(p);
  return true;
}
function newsSize(d){
  NEWS.size=clamp(0,NEWS.size+d,NEWS_SIZES.length-1);
  const p=newsRoot();if(p){p.style.setProperty('--fs',String(NEWS_SIZES[NEWS.size]));newsFoot(p);}
}

nsReg('news',{
  opens:true,
  /* act only: the chip, the card and its words are the web card's (part 7690) */
  title:'News',icon:NEWS_IC.news,color:'var(--teal)',
  line:'news stories from a web search. args: topic, stories (list of {h headline, src publisher, dek your one-line short version, body your longer summary, n its source number})',
  params:{type:'object',properties:{topic:{type:'string'},stories:{type:'array',maxItems:12,items:{type:'object',properties:{h:{type:'string'},src:{type:'string'},dek:{type:'string'},body:{type:'string'},n:{type:'integer',minimum:1}},required:['h']}}}},
  act:(a,ctx)=>newsAct(a,ctx),
  ground:turn=>newsGround(turn),
  /* no chip or card of its own: what it shows lands on the web card's chip (alias, nsKindOf); memory only, so a restart starts empty */
  alias:'web',
  nd:a=>Array.isArray(a.stories)?'News: '+newsStories(a.stories.length):'News'});
