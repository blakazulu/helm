/* ==================== Nova AI's surface: the web card ====================
   The kind 'web' of Nova AI's surface (plan docs/superpowers/plans/2026-12-15-nova-web-card.md; the look the user picked,
   mockups/round77/a-one-feed.html): the one chip and card for Nova AI's web answers (ANS, part 7691) and the news stories
   she found (NEWS, part 7692). The kinds 'answer' and 'news' keep their act, params and line (Nova AI's show tool and the
   eval do not change) and carry alias:'web', so what they show lands here (nsKindOf). noShow: Nova AI never shows 'web' by
   name. Its chip is always in the dock (the user, 2026-12-14) and carries the gold notification dot while any answer or
   story is unread (webUnread). The card: one list of answers and stories, newest first (webItems), with the filters All,
   Answers and News, and a reader on the right (the pane host). 960 x 560 at the 16 px size (up to 1,180 wide) when it
   holds anything, else 410 wide with one quiet line. Under 540 px it is one column: the list, or the reader with a Back
   button (.reading). Data stays in ANS.list and NEWS.list (memory only, no store key); WEB is only what the card shows.
   Everything from Nova AI or the web is set as text, never as HTML; dir="auto" on text; the body is .ns-q, so see_app
   names its controls by their labels only. Logs web {op, items}: fixed words and counts only.

   The panes (WEB_PANES): the reader on the right is drawn by the part that owns the item's kind, 'n' a story (7692,
   Task 3 of the plan) and 'a' an answer (7691, Task 4). Each sets WEB_PANES[k] = {frame(), fill(el, x)}:
   - frame(): the pane's element. Asked once per card body (a card opened again has a new body); it may make a new
     element each time or hand back the same one (the answer block, which keeps its follow-up field). This part puts
     it into the pane host .ns-wb-p and shows it only while an item of its kind is selected (class ns-wb-off hides it).
   - fill(el, x, sel): writes the selected item x (the story or the answer object itself) into el, the element frame()
     gave. Called on every select and every repaint of the card (webPaint) while x is selected: it rewrites the content
     and keeps its own controls and their focus. sel is true when the call comes from a select (webSelect: the user or
     a step chose x), false on a repaint (the story pane fades in and starts at the top only on a select).
   A kind whose pane is not set yet (null) leaves the pane host blank; nothing fails.
   The keys (webWire): rows take the keys themselves (the selected row is the one in the Tab order); Enter or Space on
   a row selects it. While anything is selected J or Down and K or Up step through the list, answers and stories alike
   (nova.next, nova.prev); Enter on the card or a story's row opens the story (nova.open; the story pane, part 7692).
   The answer block's follow-up field keeps its own keys (part 7691: its Enter, nova.ask). The filters carry aria-label: the body is .ns-q, where
   see_app names a control by its label only. */
const WEB_IC=nsSv('<circle cx="8" cy="8" r="5.8"/><path d="M2.4 8h11.2M8 2.2c1.7 1.6 2.5 3.6 2.5 5.8S9.7 12.2 8 13.8C6.3 12.2 5.5 10.2 5.5 8S6.3 3.8 8 2.2z"/>');
const WEB_PANES={n:null,a:null};
/* sel: the selected item {k:'a'|'n', id} or null; f: the filter on ('all', 'a' answers, 'n' news); reading: the narrow
   card shows the reader (not the list) */
const WEB={sel:null,f:'all',reading:false};
const WEB_F={all:'All',a:'Answers',n:'News'};
/* the filter's own line when it has nothing */
const WEB_NONE={all:'Nothing from the web yet.',a:'No answers yet. Ask Nova AI a question.',n:'No news yet. Ask Nova AI for the news.'};
const webAll=()=>{
  /* stories newest call first, answers newest first; a stable sort keeps a call's stories in Nova AI's order */
  const out=[];
  for(const s of NEWS.list)out.push({k:'n',id:s.id,at:s.at,x:s});
  for(let i=ANS.list.length-1;i>=0;i--){const x=ANS.list[i];out.push({k:'a',id:x.id,at:x.at,x});}
  return out.sort((p,q)=>q.at-p.at);
};
/* the items the filter on lists, newest first */
function webItems(){const l=webAll();return WEB.f==='all'?l:l.filter(it=>it.k===WEB.f);}
/* answers and stories not read yet: the one shown in the open card counts as read */
function webUnread(){let n=0;for(const s of NEWS.list)if(!s.seen)n++;for(const x of ANS.list)if(!x.seen)n++;return n;}
const webOf=(k,id)=>(k==='n'?NEWS.list:k==='a'?ANS.list:[]).find(x=>x.id===id)||null;
const webCount=(n,one,many)=>n===1?'1 '+one:n+' '+many;
/* the open card's root, or null */
function webRoot(){const c=NS.chips.get('web');return c?.card?.querySelector('.ns-wb')||null;}

/* ---- the card ---- */
/* the frame once (its clicks wired once per card body), then the list */
function webBody(b){
  if(!b._wb){
    b._wb=true;b.classList.add('ns-q');
    b.innerHTML=`<div class="ns-wb" tabindex="0" aria-label="Web results"><aside class="ns-wb-l"><div class="ns-wb-top"><div class="ns-wb-lh"><b>Latest</b><span class="ns-wb-un"></span></div>`+
      `<div class="ns-wb-pills" role="group" aria-label="Show">`+
      Object.entries(WEB_F).map(([v,t])=>`<button type="button" data-wb="f" data-v="${v}" aria-pressed="false" aria-label="${t}">${t}</button>`).join('')+
      `</div></div><ul class="ns-wb-ul" aria-label="Answers and stories"></ul><p class="ns-wb-none" hidden></p></aside>`+
      `<section class="ns-wb-p"><div class="ns-wb-bk"><button type="button" class="ns-wb-back" data-wb="back" data-tip="Back to the list" aria-label="Back to the list">${NEWS_IC.back}<span>Latest</span></button></div></section></div>`;
    webWire(b);
  }
  webPaint(b);
}
/* the controls that had the keys have them again after a repaint: a row by its item, a filter by its value, else the
   card's root. (nsKeepFocus gives a rebuilt row's button the keys; these rows take the keys themselves) */
function webKeep(b,fn){
  const a=document.activeElement;
  if(!a||!b.contains(a)){fn();return;}
  const row=a.closest('.ns-wb-ul li[data-id]'),id=row?.dataset.id,at=row?[...row.parentNode.children].indexOf(row):-1,v=a.dataset?.wb==='f'?a.dataset.v:null;
  fn();
  if(a.isConnected&&document.activeElement===a)return;
  const root=b.querySelector('.ns-wb'),ul=b.querySelector('.ns-wb-ul');
  let to=null;
  if(id)to=ul.querySelector(`li[data-id="${CSS.escape(id)}"]`)||ul.children[Math.min(at,ul.children.length-1)]||null;
  else if(v)to=b.querySelector(`[data-wb="f"][data-v="${CSS.escape(v)}"]`);
  (to&&to.offsetParent!==null?to:root)?.focus({preventScroll:true});
}
/* everything but the panes' own controls: the empty line, the count, the filters, the rows (kept and patched in place,
   so the list keeps its scroll and a focused row its focus), then the selected item's pane and the chip */
function webPaint(b){
  const root=b?.querySelector('.ns-wb');if(!root)return;
  const all=webAll();
  /* its chip is always in the dock (the user, 2026-12-14): with nothing in it the card says so */
  nsEmpty(b,[root],!all.length,'Nothing from the web yet. Ask Nova AI a question.');
  const l=webItems();
  /* the selection: kept while the filter lists it, else the newest listed item */
  let on=WEB.sel&&l.find(it=>it.k===WEB.sel.k&&it.id===WEB.sel.id)||null;
  if(l.length&&!on){on=l[0];WEB.sel={k:on.k,id:on.id};}
  root.classList.toggle('reading',WEB.reading&&!!l.length);
  /* it counts as read once its pane is on screen (an act that selects its new item leaves it unread until then): not
     while the narrow card shows only the list. A body not yet in the page (the card opening) cannot say: it is read on
     the next frame's repaint, once laid out */
  if(on){
    if(!root.isConnected)nsPaintSoon('web');
    /* nobody sees it under a race: it stays unread until the board is back (drUncover paints it again) */
    else if(!DR?.up&&getComputedStyle(root.querySelector('.ns-wb-p')).display!=='none')on.x.seen=true;
  }
  webKeep(b,()=>{
    root.querySelector('.ns-wb-un').textContent=webUnreadText();
    for(const p of root.querySelectorAll('[data-wb="f"]')){const on=p.dataset.v===WEB.f;p.classList.toggle('on',on);p.setAttribute('aria-pressed',String(on));}
    const ul=root.querySelector('.ns-wb-ul'),none=root.querySelector('.ns-wb-none');
    const have=new Map([...ul.children].map(li=>[li.dataset.id,li]));
    l.forEach((it,i)=>{
      let li=have.get(it.id);have.delete(it.id);
      if(!li){li=document.createElement('li');li.tabIndex=-1;}
      webRow(li,it);
      if(ul.children[i]!==li)ul.insertBefore(li,ul.children[i]||null);
    });
    for(const li of have.values())li.remove();
    none.hidden=!!l.length||!all.length;
    if(!none.hidden)none.textContent=WEB_NONE[WEB.f]||WEB_NONE.all;
  });
  webPane(root);
  const c=NS.chips.get('web');if(c)nsPaintChip(c);
}
const webUnreadText=()=>{const u=webUnread();return u?u+' unread':'all read';};
/* a row: the unread dot, the type tag, the source (a story) or "asked" (an answer) and the time, the headline or the
   question; all text */
function webRow(li,it){
  const sel=WEB.sel&&WEB.sel.k===it.k&&WEB.sel.id===it.id,x=it.x;
  li.className=(sel?'on':'')+(x.seen?' seen':'');li.dataset.wbK=it.k;li.dataset.id=it.id;
  li.setAttribute('aria-current',String(!!sel));li.tabIndex=sel?0:-1;
  const m=document.createElement('div');m.className='ns-wb-m';
  const meta=document.createElement('div');meta.className='ns-wb-mt';
  const tag=ansEl('span','ns-wb-tg '+it.k,it.k==='a'?'Answer':'News');
  const src=ansEl('span','ns-wb-sub');
  const sn=ansEl('span','ns-wb-sn',it.k==='n'?newsSrc(x):'asked');if(it.k==='n')sn.setAttribute('dir','auto');
  src.append(sn,ansEl('span',null,'·'),ansEl('span',null,ansHm(it.at)));
  meta.append(tag,src);
  const h=ansEl('b',null,it.k==='a'?x.q:x.h);h.setAttribute('dir','auto');
  m.append(meta,h);
  li.replaceChildren(ansEl('span','ns-wb-u'),m);
}
/* the selected item's pane: its kind's frame shown and filled, the other kind's hidden; none while the filter lists
   nothing or its kind's pane is not there yet */
function webPane(root,sel=false){
  const host=root.querySelector('.ns-wb-p');if(!host)return;
  const l=webItems(),it=WEB.sel&&l.find(i=>i.k===WEB.sel.k&&i.id===WEB.sel.id)||null;
  host._f??={};
  for(const k of ['a','n']){
    const P=WEB_PANES[k];
    if(P&&!host._f[k]){try{host._f[k]=P.frame();}catch(e){log.warn('nova','web',{op:'pane failed',items:0});}}
    const el=host._f[k];if(!el)continue;
    if(el.parentNode!==host)host.append(el);
    const on=!!it&&it.k===k,had=!on&&el.contains(document.activeElement);el.classList.toggle('ns-wb-off',!on);
    /* a pane that had the keys hides (another kind's item selected, say a news call while the follow-up field or the
       story footer has them): the card takes them, so they never drop out of it (a held card would fold) */
    if(had)root.focus({preventScroll:true});
    if(on){try{P.fill(el,it.x,sel);}catch(e){log.warn('nova','web',{op:'fill failed',items:1});}}
  }
}
/* an item chosen: it counts as read; only its row and the row that was on, the count, the pane and the chip are written
   (the list keeps its scroll). An item the filter hides turns the filter back to All */
function webSelect(k,id){
  const x=webOf(k,id);if(!x)return;
  WEB.sel={k,id};x.seen=true;WEB.reading=true;
  const root=webRoot();
  if(root){
    if(WEB.f!=='all'&&WEB.f!==k){WEB.f='all';webPaint(root.closest('.ns-body'));}
    root.classList.add('reading');
    for(const li of root.querySelectorAll('.ns-wb-ul li[data-id]')){
      const on=li.dataset.wbK===k&&li.dataset.id===id;
      li.classList.toggle('on',on);li.setAttribute('aria-current',String(on));li.tabIndex=on?0:-1;
      if(on){li.classList.add('seen');li.scrollIntoView({block:'nearest'});}
    }
    root.querySelector('.ns-wb-un').textContent=webUnreadText();
    webPane(root,true);
  }
  const c=NS.chips.get('web');if(c)nsPaintChip(c);
}
/* the auto item Nova added for a search Nova AI did not show (ansAuto, part 7691) gives way to her own show of that search:
   only the newest item, this talk's, of the turn whose sources a show in turn takes (nsNearTurn); an auto item of an
   earlier search stays in the list. turn: the show's turn (ctx.turn), null when not known (nothing goes) */
function webAutoGive(turn){
  const last=ANS.list.at(-1);
  if(last?.auto&&last.sess===NOVA.sess&&Number.isInteger(turn)&&last.turn===nsNearTurn(turn))ANS.list.pop();
}
/* the next (d 1) or previous (d -1) item the filter lists, round the end */
function webStep(d){
  const l=webItems();if(!l.length)return;
  const i=WEB.sel?l.findIndex(it=>it.k===WEB.sel.k&&it.id===WEB.sel.id):-1,n=l[((i<0?0:i+d)%l.length+l.length)%l.length];
  webSelect(n.k,n.id);
}
/* had: a row had the keys before a select. The narrow card then shows the reader in place of the list, so the hidden row
   lost them: the card takes them (they never drop out of the card, which would count as leaving a held card) */
const webHad=row=>!!row&&row.contains(document.activeElement);
function webKeysIn(root,had){if(had&&!root.contains(document.activeElement))root.focus({preventScroll:true});}
/* the card's clicks and keys (once per card body); the panes wire their own clicks */
function webWire(b){
  b.addEventListener('click',e=>{
    const root=b.querySelector('.ns-wb');if(!root)return;
    const li=e.target.closest('.ns-wb-ul li[data-id]');if(li&&b.contains(li)){const had=webHad(li);webSelect(li.dataset.wbK,li.dataset.id);webKeysIn(root,had);return;}
    const btn=e.target.closest('[data-wb]');if(!btn||!b.contains(btn))return;
    if(btn.dataset.wb==='f'){
      const v=btn.dataset.v;if(!Object.hasOwn(WEB_F,v)||v===WEB.f)return;
      WEB.f=v;WEB.reading=false;webPaint(b);
      log.info('nova','web',{op:'filter',items:webItems().length});
    }else if(btn.dataset.wb==='back'){
      WEB.reading=false;root.classList.remove('reading');
      const on=root.querySelector('.ns-wb-ul li.on');(on||root).focus({preventScroll:true});
    }
  });
  /* keys: nova.next nova.prev nova.open
     inside the card, never with a modifier or from a field (a terminal is outside the card). Enter or Space on a row
     that is not the selected one selects it; on the narrow card's list Enter on the card or the selected row, or Space
     on that row, shows the selected item. While anything is selected: J or Down the next item, K or Up the previous,
     answers and stories alike (a row that had the keys hands them to the row now selected). Enter on the card or the
     row of a selected story opens the story's source (a focused button keeps its own Enter). Esc is the card's (it
     folds) */
  b.addEventListener('keydown',e=>{
    if(e.ctrlKey||e.altKey||e.metaKey||e.shiftKey||e.defaultPrevented||e.isComposing)return;
    const t=e.target,root=t?.closest?.('.ns-wb');
    if(!root||!b.contains(root)||t.closest('input,textarea,select,[contenteditable]:not([contenteditable=false])'))return;
    const row=t.matches('.ns-wb-ul li[data-id]')?t:null,story=WEB.sel?.k==='n',had=webHad(row);
    const space=e.key===' '||e.code==='Space';
    if(space&&row){
      e.preventDefault();
      const p=root.querySelector('.ns-wb-p'),same=WEB.sel&&WEB.sel.k===row.dataset.wbK&&WEB.sel.id===row.dataset.id;
      if(!same||p&&getComputedStyle(p).display==='none'){webSelect(row.dataset.wbK,row.dataset.id);webKeysIn(root,had);}
      return;
    }
    if(e.key==='Enter'){
      if(t!==root&&!row)return;
      if(row&&!(WEB.sel&&WEB.sel.k===row.dataset.wbK&&WEB.sel.id===row.dataset.id)){e.preventDefault();webSelect(row.dataset.wbK,row.dataset.id);webKeysIn(root,had);return;}
      /* narrow, on the list: no item on screen, so Enter shows it */
      const p=root.querySelector('.ns-wb-p');
      if(WEB.sel&&p&&getComputedStyle(p).display==='none'){e.preventDefault();webSelect(WEB.sel.k,WEB.sel.id);webKeysIn(root,had);return;}
      if(story){e.preventDefault();newsOpen();}
      return;
    }
    if(!WEB.sel)return;
    const d=e.key==='ArrowDown'||e.key==='j'||e.code==='KeyJ'?1:e.key==='ArrowUp'||e.key==='k'||e.code==='KeyK'?-1:0;
    if(!d)return;
    e.preventDefault();webStep(d);
    if(row){const on=root.querySelector('.ns-wb-ul li.on');(on&&on.offsetParent!==null?on:root).focus({preventScroll:true});}
  });
}

nsReg('web',{
  noShow:true,
  title:'Web',icon:WEB_IC,color:'var(--teal)',maxw:1180,
  /* the list and reader's size at the 16 px text size; with nothing in it the card is small and as tall as its line */
  get w(){return NEWS.list.length||ANS.list.length?960:410;},get h(){return NEWS.list.length||ANS.list.length?560:0;},
  /* the chip always says Web; anything unread shows as the gold notification dot, gone once everything is read */
  label:()=>'Web',
  chip:b=>b.classList.toggle('new',webUnread()>0),
  tip:()=>NEWS.list.length||ANS.list.length?'Web, '+webUnreadText():'Web',
  meta:()=>{
    const a=ANS.list.length,n=NEWS.list.length;if(!a&&!n)return"Nova AI's web results";
    return ['Reader',...(a?[webCount(a,'answer','answers')]:[]),...(n?[webCount(n,'story','stories')]:[])].join(' · ');
  },
  body:b=>webBody(b),
  /* its chip is always in the dock, also with nothing in it (the user, 2026-12-14); memory only, so a restart starts empty */
  always:true});
