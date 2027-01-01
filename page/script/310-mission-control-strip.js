/* ==================== mission control strip ====================
   The bar of windows: the Nova AI hub's left wing (315), never floating (the user, 2026-12-14) */
var STRIP_LEAD=null;
function renderStrip(){
  watchSoon();railSoon();ebPaint();
  const box=strip.querySelector('.items'),items=tiles.filter(t=>t.kind!=='file'&&t.kind!=='watch'&&!t.tm),files=tiles.filter(t=>t.kind==='file');
  /* nothing open: the dock shows only a big Drift button (Click to play) and Nova AI's chips */
  const idle=!teamOn()&&!items.length&&!files.length&&!cloneBtnOn();
  strip.hidden=false;strip.classList.toggle('empty',idle);hubApply();if(idle){box.innerHTML='';hubFit();return;}
  /* open files: a dropdown at the end of the bar */
  const fb=$('#files-btn');fb.hidden=!files.length;
  if(files.length){const dirty=files.some(t=>t.view?.dirty);
    fb.innerHTML=`<span>Files</span><span class="n">${files.length}</span>${dirty?'<span class="dirty" data-tip="Unsaved changes"></span>':''}<span class="chev">▾</span>`;
    fb.dataset.tip=files.length+' open file'+(files.length>1?'s':'')+(dirty?', some unsaved':'');}
  const busy=items.filter(t=>t.state==='busy').length;
  box.innerHTML=items.length?`<span class="sum">${busy?busy+' working':'All idle'}</span>`:'';
  const order=hkOrder();
  /* the window in focus is the leftmost button (the user, 2026-12-15); a file window or none in focus keeps the last
     one. The key numbers (hkOrder) do not move: each button's tip still names its own */
  if(items.includes(front))STRIP_LEAD=front;
  const lead=items.includes(STRIP_LEAD)?STRIP_LEAD:null,shown=lead?[lead,...items.filter(t=>t!==lead)]:items;
  for(const t of shown){const b=document.createElement('button');b.style.setProperty('--c',t.color);if(t===front)b.className='cur';b._tile=t;
    stripHint(b,t,order);
    b.innerHTML=`<span class="state ${t.state}"></span><span class="g">${t.kind==='agent'?'✻':t.ai?aiSvg(aiOf(t.ai)):t.kind==='dock'?'◈':t.kind==='preview'?'◐':'&gt;_'}</span><span></span>`;b.lastChild.textContent=t.label||'';
    if(t.mz)b.classList.add('mz');
    b.onclick=()=>jump(t);box.appendChild(b);if(t.ag)ckDot(t);}
  teamStrip(box);
  ckSum();
  /* the hub fits its wings at once, so a rebuilt bar never shows a frame unfitted */
  hubFit();
  mcSync();
}
$('#files-btn').addEventListener('click',e=>{
  e.stopPropagation();const fb=e.currentTarget;if(menu&&menu.dataset.from==='files'){closeMenu();return;}
  const files=tiles.filter(t=>t.kind==='file');if(!files.length)return;
  const r=fb.getBoundingClientRect();
  const m=openMenu(r.left,r.top-6,{title:'Open files',noShells:true,groups:[
    {title:'',items:files.map(t=>[fileIcon(baseName(t.path),false),baseName(t.path)+(t.view?.dirty?'  ●':'')+(t.mz?'  (minimized)':''),fileColor(t.path),()=>jump(t),baseName(FS.parent(t.path))])},
    {title:'',items:[['−','Fold all files','#98989D',()=>files.forEach(x=>{if(!x.el.classList.contains('min'))fold(x);})],
      ['×','Close all files','#FF5F57',async()=>{for(const x of files.slice()){await requestClose(x);}}]]}]});
  m.dataset.from='files';fb.setAttribute('aria-expanded','true');
  /* right-click a file in the list: Show, Fold, Close for that window */
  const rows=[...m.querySelectorAll('.mi')];files.forEach((t,i)=>{if(rows[i])rows[i]._tile=t;});
  m.addEventListener('contextmenu',ev=>{const t=ev.target.closest('.mi')?._tile;if(!t)return;ev.preventDefault();ev.stopPropagation();
    /* opens on top of the list; picking an action closes both, Esc or a click elsewhere in the list closes only this one */
    openMenu(ev.clientX,ev.clientY,{sub:true,title:baseName(t.path),noShells:true,groups:[{title:'',items:winItems(t)}]});});
});
/* right-clicking the Files button opens the same list */
$('#files-btn').addEventListener('contextmenu',e=>{e.preventDefault();if(!(menu&&menu.dataset.from==='files'))e.currentTarget.click();});
/* with keys, the bar's menu shows the window shortcuts in its right column, Minimize, Fold and Close only for the front window (the keys act on that one); the Files list's menu shows none */
const winItems=(t,keys)=>{const hs=id=>keys&&t===front?hkSub(id):'',n=hkOrder().indexOf(t)+1;
  return [['◎','Show',t.color,()=>jump(t),keys&&n>=1&&n<=9?hkSub('win.jump',n):''],...(canMin(t)&&!t.mz?[['↓','Minimize',t.color,()=>minimize(t),hs('win.minimize')]]:[]),['−',t.el.classList.contains('min')?'Unfold':'Fold',t.color,()=>fold(t),hs('win.fold')],['×','Close','#FF5F57',()=>requestClose(t),hs('win.close')]];};
/* show a window: back from the bar, unfolded, in front, a ping around it (amber while its agent waits on you; not
   after a restore, which already shows where it went). instant: from a key, no restore animation. The keys go to the window,
   or to the card at its end (ttPopKeys, part 3245). An agent's window of a team stays hidden: then the group has come,
   and has the keys. A race goes on hold first (770) */
function jump(t,instant){drHold('jump');const back=!!t.mz;restore(t,instant);if(t.mz&&ttOf(t)){ttFront();ttKeys();return;}if(t.el.classList.contains('min'))fold(t);t.el.classList.toggle('pa',t.ag?.st==='waiting');bringToFront(t);if(!back)ping(t);if(!ttPopKeys(t))t.term?.focus();}
/* the same for a window that comes without a click or key of that moment: a mockup that an agent saved, a text that waited for
   Claude to finish. A race that is up goes on and keeps the keys, which would reach the shell or a question there: the window
   only comes to the front under it. go: how it shows otherwise */
function jumpLate(t,go=jump){if(!DR?.up){go(t);return;}restore(t,true);if(t.el.classList.contains('min'))fold(t);bringToFront(t);}

{
  /* right-click the bar: this window's actions, then layouts for every window */
  /* keys: win.layouts */
  strip.addEventListener('contextmenu',e=>{e.preventDefault();stripMenu(e.target.closest('.items button')?._tile,e.clientX,e.clientY);});
  $('#drift-btn').addEventListener('contextmenu',e=>{e.preventDefault();e.stopPropagation();stripMenu(null,e.clientX,e.clientY);});
}
/* the five layouts and Free (none is on, nothing moves by itself), for the bar's menu and the hub's Layouts button; the one that is on is checked */
const layoutItems=()=>{const L='#64D2FF',on=m=>[LAY.mode===m?'✓':'',hkSub('win.'+m)].filter(Boolean).join(' ');return[['▦','Grid',L,()=>arrange('grid'),on('grid')],['▥','Side by side',L,()=>arrange('cols'),on('cols')],['▤','Stacked',L,()=>arrange('rows'),on('rows')],['❐','Cascade',L,()=>arrange('cascade'),hkSub('win.cascade')],['◧','Focus front window',L,()=>arrange('focus'),on('focus')],['◇','Free: windows stay put',L,()=>layFree(),[LAY.mode?'':'✓',hkSub('win.free')].filter(Boolean).join(' ')]];};
/* the hub's items: the three dock sizes and the three dock places (the ones in use checked). The places are data-mid
   hub.pos.l, hub.pos.c and hub.pos.r, which Nova AI never presses (NOVA_PRESS_NEVER) */
const hubBarItems=()=>{const G='#98989D';
  /* two inner menus (the user, 2026-12-20): "Dock size" and "Dock position" each open a sub-menu beside them (fn.keep) */
  const inner=(glyph,label,title,list)=>{const f=b=>{if(subMenu?.dataset.at===b.textContent)return;
    const rc=b.getBoundingClientRect(),s=openMenu(rc.right-4,rc.top-6,{sub:true,title,noShells:true,groups:[{title:'',items:list()}]});s.dataset.at=b.textContent;};
    f.keep=true;return[glyph,label,G,f,'›'];};
  return[inner('◫','Dock size','Dock size',()=>[['s','Small'],['m','Normal'],['l','Large']].map(([k,n])=>['◫',n,G,()=>hubSize(k),HUB.size===k?'✓':''])),
    inner('⇤','Dock position','Dock position',()=>[['l','⇤'],['c','↔'],['r','⇥']].map(([p,ic])=>[ic,HUB_POS[p],G,()=>hubPosSet(p,'menu'),HUB.pos===p?'✓':'','hub.pos.'+p]))];};
/* a menu with inner menus: resting on one opens it, resting on another item closes it; the right arrow opens it
   (the window's git menu does the same, 480) */
function hubMenuWire(m){
  let hov=0;
  m.addEventListener('pointerover',e=>{const b=e.target.closest('.mi');if(!b)return;clearTimeout(hov);
    if(b.dataset.keep)hov=setTimeout(()=>{if(menu===m&&subMenu?.dataset.at!==b.textContent)b.click();},140);
    else if(subMenu)closeSub();});
  m.addEventListener('pointerleave',()=>clearTimeout(hov));
  /* keys: app.submenu */
  m.addEventListener('keydown',e=>{const b=e.target.closest?.('.mi');if(e.key==='ArrowRight'&&b?.dataset.keep){e.preventDefault();b.click();}});
  return m;
}
/* the bar's menu: window t's actions (none: no window), then layouts for every window. Without a place (Nova AI's
   win.layouts) it opens over the bar, or the middle of the board while the bar is hidden */
function stripMenu(t,x,y){
  if(x==null){const r=(strip.hidden?surface:strip).getBoundingClientRect();x=r.left+r.width/2;y=strip.hidden?r.top+r.height/2:r.top;}
  const groups=[];
  if(t)groups.push({title:t.label,items:winItems(t,true)});
  groups.push({title:'Arrange windows',items:layoutItems()});
  const all=[['−','Fold all','#98989D',()=>tiles.forEach(x=>{if(!x.mz&&!x.el.classList.contains('min'))fold(x);}),hkSub('win.foldall')],
    ['+','Unfold all','#98989D',()=>tiles.forEach(x=>{if(!x.mz&&x.el.classList.contains('min'))fold(x);}),hkSub('win.foldall')]];
  const dead=tiles.filter(x=>x.state==='dead');if(dead.length)all.push(['×','Close ended windows ('+dead.length+')','#FF5F57',()=>dead.forEach(x=>NOVA.pressing&&ttOf(x)?requestClose(x):closeTile(x))]);
  groups.push({title:'All windows',items:all});
  /* the Nova AI hub: Dock size and Dock place */
  groups.push({title:'',items:hubBarItems()});
  hubMenuWire(openMenu(x,y,{title:t?'Window':'Windows',noShells:true,groups}));
}
/* lay every window out again; sizes jump, positions glide on a critically damped spring. only (Nova AI's media compare):
   just those windows, in the mode's rects for them; every other window stays where it is */
