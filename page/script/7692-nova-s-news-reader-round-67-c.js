/* ==================== Nova's news: the reader window (round 67 C) ====================
   The kind 'news' of Nova's surface (plan docs/superpowers/plans/2026-12-10-nova-surface-slice-2.md, Task 5; spec
   docs/superpowers/specs/2026-12-10-nova-visual-surface-design.md, "News reader"; the look mockups/round67/c-page-reader.html):
   Nova shows the news she found with Google Search through show {kind:'news', args:{topic, stories:[{h, src, dek, body,
   n}]}}. A wide card (860 x 560 at the 16 px size, up to 1,180 wide): the headlines on the left (Latest, the unread
   count, topic pills, rows with an unread dot, the source and the time Nova found the story, a drawn motif), the story on
   the right (the motif, the topic, the headline, the byline, Nova's short version, her longer summary, the end line) and
   a footer (Back to the list when narrow, Previous and Next, text size, n of m, Open in browser). Keys inside the reader:
   J or Down next, K or Up previous, Enter opens the story's source (nova.next, nova.prev, nova.open). Under 540 px it is
   one column with a back button. A story's link is source n of the turn its call came in (part 767: nsSources, later
   ones through the kind's ground hook, newsGround), opened through nsOpenSource (http and https only, quietly); stories
   kept from an earlier talk keep the link they had (their turn numbers were that talk's: s.sess). Stories live in memory
   only (NEWS, no store key), the newest call first, NEWS_MAX at most. Everything from Nova is set as text, never as HTML;
   the motifs are drawn from constants and numbers only. The body is .ns-q, so see_helm names its controls by their labels
   only. A read without args answers counts only. Logs news {op, stories} only: never a topic, headline, story, source,
   URI or domain. */
const NEWS_MAX=30,NEWS_SIZES=[.92,1,1.1,1.22],NEWS_TOPIC=40,NEWS_H=200,NEWS_SRC=80,NEWS_DEK=600,NEWS_BODY=6000,NEWS_PARAS=12,NEWS_PILLS=6;
/* list: the stories, newest call first; sel: the selected story's id; sec: the topic pill on ('All' or a topic); size:
   the index into NEWS_SIZES; reading: the narrow reader shows the story (not the list); at: when the last call came */
const NEWS={list:[],sel:null,sec:'All',size:1,reading:false,at:0};
let newsSeq=0;
const NEWS_IC={
  news:nsSv('<rect x="2" y="2.5" width="12" height="11" rx="2"/><path d="M5 6h6M5 8.5h6M5 11h3.5"/>'),
  up:nsSv('<path d="M4 10l4-4 4 4"/>'),
  down:nsSv('<path d="M4 6l4 4 4-4"/>'),
  back:nsSv('<path d="M10 3.5L5.5 8l4.5 4.5"/>')};
const newsOf=id=>NEWS.list.find(s=>s.id===id)||null;
const newsSel=()=>newsOf(NEWS.sel);
const newsUnread=()=>NEWS.list.filter(s=>!s.seen).length;
/* the topics present, newest first, the first NEWS_PILLS */
function newsTopics(){const t=[];for(const s of NEWS.list)if(!t.includes(s.topic))t.push(s.topic);return t.slice(0,NEWS_PILLS);}
/* the stories the pill on lists */
const newsList=()=>NEWS.sec==='All'?NEWS.list:NEWS.list.filter(s=>s.topic===NEWS.sec);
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

/* ---- what Nova does (show news) ---- */
function newsAct(a,ctx){
  const keys=Object.keys(a||{});
  if(!keys.length){
    /* a read: counts only, never a headline or a story (web text Nova would read back) */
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
  NEWS.list=[...fresh,...NEWS.list].slice(0,NEWS_MAX);
  fresh[0].seen=true;NEWS.sel=fresh[0].id;NEWS.at=at;NEWS.reading=false;
  if(NEWS.sec!=='All'&&NEWS.sec!==topic)NEWS.sec='All';
  /* Nova showed what her search found: Helm opens no answer card for it by itself (part 7671) */
  wsAutoOff();
  log.info('nova','news',{op:'shown',stories:fresh.length});
  return{ok:true,said:fresh.length===1?'1 story in the reader.':fresh.length+' stories in the reader.'};
}
/* source n of the story's turn, while its talk's sources are kept: {uri, domain} or null. Nova often searches, talks,
   and shows the news turns later: a turn without sources of its own takes the last search before it (nsSourcesNear) */
function newsLinkNow(s){
  if(!s||s.n==null||s.turn==null||s.sess!==NOVA.sess)return null;
  const x=nsSourcesNear(s.turn).src[s.n-1];
  return x&&x.uri?{uri:x.uri,domain:x.domain}:null;
}
/* the story's link: from its turn's sources now, else the one it kept (its talk is over) */
function newsLink(s){return newsLinkNow(s)||s?.link||null;}
/* web sources came for a reply's turn of this talk: the stories of that turn take their links; the open reader repaints
   its byline and footer when it shows one */
function newsGround(turn){
  if(!NG.turns.has(turn))return;
  let shown=false;
  for(const s of NEWS.list){
    /* that turn's stories, and later ones that take that turn's sources (nsSourcesNear) */
    if(s.sess!==NOVA.sess||s.turn==null||s.turn<turn||nsNearTurn(s.turn)!==turn)continue;
    const l=newsLinkNow(s);if(l)s.link=l;
    if(s.id===NEWS.sel)shown=true;
  }
  if(!shown)return;
  const root=newsRoot();
  if(root){newsByline(root);newsFoot(root);}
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

/* ---- the reader ---- */
/* the shown source of a story: its publisher, else its link's domain */
const newsSrc=s=>s.src||newsLink(s)?.domain||'Unknown source';
const newsMark=s=>nsFav(newsLink(s)?.domain||s.src);
/* the open reader's root, or null */
function newsRoot(){const c=NS.chips.get('news');return c?.card?.querySelector('.ns-nw')||null;}
/* the frame once (its keys and clicks wired once per card body), then the stories */
function newsBody(b){
  if(!b._nw){
    b._nw=true;b.classList.add('ns-q');
    b.innerHTML=`<div class="ns-nw" tabindex="0" aria-label="News reader"><aside class="ns-nw-l"><div class="ns-nw-lh"><b>Latest</b><span class="ns-nw-un"></span></div>`+
      `<div class="ns-nw-tp" role="group" aria-label="Topics"></div><ul class="ns-nw-ul"></ul></aside>`+
      `<section class="ns-nw-p"><div class="ns-nw-sc"></div><footer class="ns-nw-ft">`+
      `<button type="button" class="ns-nw-ib ns-nw-back" data-nw="back" data-tip="Back to the list" aria-label="Back to the list">${NEWS_IC.back}</button>`+
      `<button type="button" class="ns-nw-ib" data-nw="step" data-v="-1" data-tip="Previous (K)" aria-label="Previous story">${NEWS_IC.up}</button>`+
      `<button type="button" class="ns-nw-ib" data-nw="step" data-v="1" data-tip="Next (J)" aria-label="Next story">${NEWS_IC.down}</button>`+
      `<span class="ns-nw-sz"><button type="button" data-nw="size" data-v="-1" aria-label="Smaller text">A</button><button type="button" data-nw="size" data-v="1" aria-label="Larger text">A</button></span>`+
      `<span class="ns-nw-pos"></span><button type="button" class="ns-nw-open" data-nw="open" aria-label="Open in browser"><span>Open in browser</span>${ANS_IC.open}</button></footer></section></div>`;
    newsWire(b);
  }
  newsKeep(b,()=>newsPaint(b));
}
/* the controls that had the keys have them again after a repaint: a row by its story, a button by data-nw and data-v,
   else the reader's root */
function newsKeep(b,fn){
  const a=document.activeElement;
  if(!a||!b.contains(a)){fn();return;}
  const id=a.closest('li[data-id]')?.dataset.id,k=a.dataset?.nw,v=a.dataset?.v,tp=a._tp;
  fn();
  if(a.isConnected&&document.activeElement===a)return;
  const root=b.querySelector('.ns-nw');
  const to=id?b.querySelector(`li[data-id="${CSS.escape(id)}"]`):tp!=null?[...b.querySelectorAll('[data-nw=sec]')].find(p=>p._tp===tp):
    k?b.querySelector(`[data-nw="${CSS.escape(k)}"]`+(v!=null?`[data-v="${CSS.escape(v)}"]`:'')):null;
  (to&&to.offsetParent!==null?to:root)?.focus({preventScroll:true});
}
/* everything: the pills, the rows (the list keeps its scroll), the story and the footer */
function newsPaint(b){
  const root=b.querySelector('.ns-nw');if(!root)return;
  /* its chip is always in the dock (the user, 2026-12-14): with no story the card says so */
  nsEmpty(b,[root],!NEWS.list.length,'No news yet. Ask Nova for the news.');
  const tops=newsTopics();
  if(NEWS.sec!=='All'&&!tops.includes(NEWS.sec))NEWS.sec='All';
  let l=newsList();
  if(l.length&&!l.some(s=>s.id===NEWS.sel)){NEWS.sel=l[0].id;l[0].seen=true;}
  l=newsList();
  root.style.setProperty('--fs',String(NEWS_SIZES[NEWS.size]));
  root.classList.toggle('reading',NEWS.reading);
  root.querySelector('.ns-nw-un').textContent=newsUnread()+' unread';
  /* a topic pill is named by its number (Topic 1...), never by Nova's topic text; its visible text is the topic */
  root.querySelector('.ns-nw-tp').replaceChildren(...['All',...tops].map((t,i)=>{
    const p=ansEl('button',t===NEWS.sec?'on':null,t);p.type='button';p.dataset.nw='sec';p._tp=t;p.setAttribute('dir','auto');
    p.setAttribute('aria-label',i?'Topic '+i:'All topics');p.setAttribute('aria-pressed',String(t===NEWS.sec));return p;}));
  const ul=root.querySelector('.ns-nw-ul'),top=ul.scrollTop;
  ul.replaceChildren(...l.map(newsRow));
  ul.scrollTop=top;
  newsPane(root);
}
/* a headline row: the unread dot, the mark, the source and when Nova found it, the headline, the motif */
function newsRow(s){
  const li=ansEl('li',(s.id===NEWS.sel?'on':'')+(s.seen?' seen':''));li.dataset.id=s.id;li.tabIndex=-1;
  const m=ansEl('div','ns-nw-lm'),src=ansEl('span','ns-nw-src'),sn=ansEl('span',null,newsSrc(s));sn.setAttribute('dir','auto');
  src.append(newsMark(s),sn,' · '+ansHm(s.at));
  const h=ansEl('b',null,s.h);h.setAttribute('dir','auto');
  m.append(src,h);
  li.append(ansEl('span','ns-nw-dot'),m,newsArt(s,'ns-nw-th'));
  return li;
}
/* the story pane, its byline and the footer */
function newsPane(root){
  const s=newsSel(),sc=root.querySelector('.ns-nw-sc');
  if(!s){sc.replaceChildren();newsFoot(root);return;}
  const inn=ansEl('div','ns-nw-in');
  const h=ansEl('h2',null,s.h);h.setAttribute('dir','auto');
  const kick=ansEl('span','ns-nw-k',s.topic);kick.setAttribute('dir','auto');
  inn.append(kick,h,ansEl('div','ns-nw-by'));
  if(s.dek){
    const sum=ansEl('div','ns-nw-sum'),lab=ansEl('span');lab.innerHTML=PAD_IC.mic;lab.append("Nova's short version");
    const p=ansEl('p',null,s.dek);p.setAttribute('dir','auto');sum.append(lab,p);inn.append(sum);
  }
  for(const t of s.body){const p=ansEl('p','ns-nw-para',t);p.setAttribute('dir','auto');inn.append(p);}
  const end=ansEl('div','ns-nw-end','End of the story · '+newsSrc(s));end.setAttribute('dir','auto');inn.append(end);
  sc.replaceChildren(newsArt(s,'ns-nw-pa'),inn);sc.scrollTop=0;
  newsByline(root);newsFoot(root);
}
function newsByline(root){
  const s=newsSel(),by=root.querySelector('.ns-nw-by');if(!s||!by)return;
  const b=ansEl('b',null,newsSrc(s));b.setAttribute('dir','auto');
  by.replaceChildren(newsMark(s),b,ansEl('span',null,newsMin(s)+' min read'));
  if(s.opened){const o=ansEl('span','ns-nw-rd');o.innerHTML=ANS_IC.ok;o.append('Opened');by.append(o);}
}
function newsFoot(root){
  const s=newsSel(),l=newsList(),i=s?l.indexOf(s):-1,link=s?newsLink(s):null,o=root.querySelector('.ns-nw-open');
  root.querySelector('.ns-nw-pos').textContent=i>=0?(i+1)+' of '+l.length:'';
  o.disabled=!link;
  o.dataset.tip=link?(link.domain?'Opens '+link.domain+' in your browser':'Opens the story in your browser'):'No link for this story';
  for(const b of root.querySelectorAll('[data-nw=step]'))b.disabled=l.length<2;
  const [sm,lg]=root.querySelectorAll('[data-nw=size]');sm.disabled=NEWS.size<=0;lg.disabled=NEWS.size>=NEWS_SIZES.length-1;
}
/* the chip and the card's header after a change that did not rebuild the body */
function newsRelabel(){const c=NS.chips.get('news');if(!c)return;nsPaintChip(c);if(c.card)nsCardPaint(c,false);}
/* a story chosen: only the pane and the two rows are written (the mockup's rdSelect; the list keeps its scroll) */
function newsSelect(id){
  const s=newsOf(id);if(!s)return;
  NEWS.sel=id;s.seen=true;NEWS.reading=true;
  const root=newsRoot();
  if(root){
    root.classList.add('reading');
    for(const li of root.querySelectorAll('.ns-nw-ul li[data-id]')){
      const on=li.dataset.id===id;li.classList.toggle('on',on);
      if(on){li.classList.add('seen');li.scrollIntoView({block:'nearest'});}
    }
    root.querySelector('.ns-nw-un').textContent=newsUnread()+' unread';
    newsPane(root);
    const sc=root.querySelector('.ns-nw-sc');
    if(!RM.matches)sc.animate([{opacity:0,transform:'translateY(6px)'},{opacity:1,transform:'none'}],{duration:240,easing:NS_OUT});
  }
  newsRelabel();
}
function newsStep(d){
  const l=newsList();if(!l.length)return;
  const i=l.findIndex(s=>s.id===NEWS.sel),n=l[((i<0?0:i+d)%l.length+l.length)%l.length];
  newsSelect(n.id);
}
/* the selected story's source in the browser (http and https only, quietly), then marked Opened */
function newsOpen(){
  const s=newsSel(),l=s&&newsLink(s);if(!l)return false;
  if(!nsOpenSource(l.uri,'news'))return false;
  s.opened=true;
  const root=newsRoot();if(root)newsByline(root);
  return true;
}
function newsSize(d){
  NEWS.size=clamp(0,NEWS.size+d,NEWS_SIZES.length-1);
  const root=newsRoot();if(root){root.style.setProperty('--fs',String(NEWS_SIZES[NEWS.size]));newsFoot(root);}
}
/* the reader's clicks and keys (once per card body) */
function newsWire(b){
  b.addEventListener('click',e=>{
    const root=b.querySelector('.ns-nw');if(!root)return;
    const li=e.target.closest('.ns-nw-ul li[data-id]');if(li&&b.contains(li)){newsSelect(li.dataset.id);return;}
    const btn=e.target.closest('[data-nw]');if(!btn||!b.contains(btn))return;
    const k=btn.dataset.nw;
    if(k==='step')newsStep(+btn.dataset.v);
    else if(k==='size')newsSize(+btn.dataset.v);
    else if(k==='open')newsOpen();
    else if(k==='back'){NEWS.reading=false;root.classList.remove('reading');root.focus({preventScroll:true});}
    else if(k==='sec'){
      /* the pill's own topic, kept on it when it was drawn (a call landing since cannot make it another) */
      const t=btn._tp;if(typeof t!=='string')return;
      NEWS.sec=t;const l=newsList();
      if(l.length&&!l.some(s=>s.id===NEWS.sel)){NEWS.sel=l[0].id;l[0].seen=true;}
      newsKeep(b,()=>newsPaint(b));newsRelabel();
    }
  });
  /* keys: nova.next nova.prev nova.open
     inside the reader, never with a modifier or from a field: J or Down the next story, K or Up the previous, Enter on
     the reader or a row opens the story, or shows it while the narrow reader shows the list (a focused button keeps
     its own Enter); Esc is the card's (it folds) */
  b.addEventListener('keydown',e=>{
    if(e.ctrlKey||e.altKey||e.metaKey||e.shiftKey||e.defaultPrevented||e.isComposing)return;
    const t=e.target;if(!t?.closest?.('.ns-nw')||t.closest('input,textarea,select,[contenteditable]:not([contenteditable=false])'))return;
    if(e.key==='ArrowDown'||e.key==='j'||e.code==='KeyJ'){e.preventDefault();newsStep(1);}
    else if(e.key==='ArrowUp'||e.key==='k'||e.code==='KeyK'){e.preventDefault();newsStep(-1);}
    else if(e.key==='Enter'&&(t.classList.contains('ns-nw')||t.matches('.ns-nw-ul li[data-id]'))){
      e.preventDefault();
      /* narrow, on the list: no story on screen, so Enter shows it (a row's own story, else the selected one) */
      const root=t.closest('.ns-nw'),p=root.querySelector('.ns-nw-p');
      if(p&&getComputedStyle(p).display==='none'){newsSelect(t.dataset.id||NEWS.sel);return;}
      newsOpen();}
  });
}

nsReg('news',{
  opens:true,
  title:'News',icon:NEWS_IC.news,color:'var(--teal)',maxw:1180,
  /* the reader's size; with no story the card is as small as the answer's and as tall as its line */
  get w(){return NEWS.list.length?860:410;},get h(){return NEWS.list.length?560:0;},
  label:()=>{const u=newsUnread();return u?u+' new':'News';},
  tip:()=>NEWS.list.length?'News, '+newsUnread()+' unread':'News',
  meta:()=>NEWS.list.length?'Reader · '+newsStories(NEWS.list.length)+' · '+ansHm(NEWS.at):"Nova's news",
  body:b=>newsBody(b),
  line:'news stories from a web search. args: topic, stories (list of {h headline, src publisher, dek your one-line short version, body your longer summary, n its source number})',
  params:{type:'object',properties:{topic:{type:'string'},stories:{type:'array',maxItems:12,items:{type:'object',properties:{h:{type:'string'},src:{type:'string'},dek:{type:'string'},body:{type:'string'},n:{type:'integer',minimum:1}},required:['h']}}}},
  act:(a,ctx)=>newsAct(a,ctx),
  ground:turn=>newsGround(turn),
  /* its chip is always in the dock, also with no story (the user, 2026-12-14); memory only, so a restart starts empty */
  always:true,
  nd:a=>Array.isArray(a.stories)?'News: '+newsStories(a.stories.length):'News'});
