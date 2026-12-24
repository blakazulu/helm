/* ---- one tooltip for every control (the user, 2026-12-14) ----
   Every control's tip is Helm's dark .tip (the look the top bar's tips had), never the browser's white one: the page
   writes data-tip where it used to write title. One element, built on first use; one set of delegated listeners on
   the window, no listener per control, nothing per frame, no polling.
   - Text: data-tl (a control with a KEYS id; "{k}" marks where its keys go) or data-tip. Caps: the control's KEYS id
     (data-key, data-key-n), read when the tip shows, so a shortcut changed in Settings shows its new keys at once;
     a tip with no id whose text ends in its keys ("Save (Ctrl+S)") shows those keys as caps too.
   - Timing: TIP_WAIT on the first hover, then at once while the pointer moves from one control to the next with a
     tip up (TIP_WARM); at once on keyboard focus (Tab, Shift, arrows). Hidden on leave, a press, a scroll, a key,
     the window's blur and when its control leaves the page (a ResizeObserver on that one control while it is up).
   - Place: below the control, above it when there is no room, inside the window, never over the pointer.
   - A stray title (links in Word or Markdown previews, anything built elsewhere) becomes data-tip on hover, before
     the browser's own tip could show; a control named only by it gets that as its aria-label.
   - Not inside a terminal (.xterm) or a frame. */
const TIP_WAIT=500,TIP_WARM=400,TIP_GAP=6,TIP_EDGE=4,TIP_LONG=60;
const TIP={el:null,cur:null,on:false,by:'',t:0,warm:-1e9,x:0,y:0,done:null,ro:null,mo:null,key:'',keyAt:-1e9};
const TIP_SKIP='.xterm,iframe,.tip';
/* keys written out at the end of a tip: "(Ctrl+S)", "(F11)", "(Space)", "(A)"; never a bare number ("(2)") */
const TIP_KEYS_RE=/\s*\(((?:(?:Ctrl|Shift|Alt|Win)\+)*(?:F\d{1,2}|[A-Z]|Space|Enter|Esc|Tab|Backspace|Delete|Home|End|PgUp|PgDn|Up|Down|Left|Right|[,./;'`=\[\]\\-])|(?:Ctrl|Shift|Alt|Win)\+[0-9])\)$/;
const TIP_NAV=new Set(['Tab','Shift','ArrowUp','ArrowDown','ArrowLeft','ArrowRight']);
function tipEl(){
  if(!TIP.el){const t=document.createElement('div');t.className='tip';t.setAttribute('aria-hidden','true');document.body.appendChild(t);TIP.el=t;}
  return TIP.el;
}
/* a stray title becomes data-tip (the browser shows its own tip only for a title) */
function tipAdopt(el){
  const t=el.getAttribute('title');el.removeAttribute('title');el.dataset.tip=t||'';
  if(t&&!el.hasAttribute('aria-label')&&!el.hasAttribute('aria-labelledby')&&!el.textContent.trim())el.setAttribute('aria-label',t);
}
/* the control whose tip a node shows (an empty data-tip stops there, as an empty title does) */
function tipFind(n){
  if(!n?.closest||n.closest(TIP_SKIP))return null;
  const el=n.closest('[data-tip],[data-tl],[title]');if(!el)return null;
  if(el.hasAttribute('title'))tipAdopt(el);
  return el;
}
/* the tip's markup: the words, with the keys as caps where "{k}" stands or at the end; '' for no tip */
function tipHTML(el){
  const id=el.dataset.key,n=el.dataset.keyN;
  let caps=id&&typeof hkItem==='function'&&hkItem(id)?hkKeysOf(id,n):[],text;
  if(el.dataset.tl!=null&&el.dataset.tl!=='')text=el.dataset.tl.replace(/\{k:([a-z]+\.[a-z0-9-]+)\}/g,(_,o)=>hkSub(o));
  else{text=el.dataset.tip||'';if(!caps.length&&el.dataset.kbd)caps=el.dataset.kbd.split('+');}
  const m=TIP_KEYS_RE.exec(text);if(m&&!text.includes('{k}')){text=text.slice(0,m.index);if(!caps.length)caps=m[1].split('+');}
  const kb=caps.map(c=>'<kbd>'+esc(c)+'</kbd>').join('');
  const i=text.indexOf('{k}');
  if(i<0)return text.trim()||kb?esc(text.trim())+kb:'';
  let a=text.slice(0,i),b=text.slice(i+3).replace(/\{k\}/g,'');
  if(/\($/.test(a.trimEnd())&&/^\)/.test(b)){a=a.trimEnd().slice(0,-1);b=b.slice(1);}
  a=a.trimEnd();
  if(!kb)return esc((a+b).trim());
  return esc(a)+kb+(b.trim()?'<span>'+esc(b.trim())+'</span>':'');
}
function tipPlace(){
  const el=TIP.cur,tp=TIP.el;if(!el||!tp)return;
  const r=el.getBoundingClientRect(),w=tp.offsetWidth,h=tp.offsetHeight,W=innerWidth,H=innerHeight;
  const cx=v=>Math.min(Math.max(TIP_EDGE,v),W-w-TIP_EDGE);
  /* a website is drawn over the page (part 326): the tips of its panel go up, the others stay left of it */
  const web=BR?.open?BR.el.getBoundingClientRect():null,inWeb=web&&BR.el.contains(el);
  let x=cx(r.left),y=r.bottom+TIP_GAP,up=false;
  if(y+h>H-TIP_EDGE||inWeb){y=r.top-TIP_GAP-h;up=true;}
  if(web&&!inWeb&&r.right<=web.left&&x+w>web.left)x=Math.max(TIP_EDGE,web.left-w-TIP_EDGE);
  /* no room below or above (a control as tall as the window): by the pointer, as the browser's own tip */
  if(y<TIP_EDGE){x=cx(TIP.x);y=TIP.y+18;up=false;if(y+h>H-TIP_EDGE){y=TIP.y-12-h;up=true;}}
  /* never over the pointer */
  if(TIP.by!=='focus'&&TIP.x>=x&&TIP.x<=x+w&&TIP.y>=y&&TIP.y<=y+h){
    const y2=up?TIP.y+18:TIP.y-12-h;if(y2>=TIP_EDGE&&y2+h<=H-TIP_EDGE){y=y2;up=!up;}}
  tp.style.left=Math.round(x)+'px';tp.style.top=Math.round(Math.max(TIP_EDGE,y))+'px';tp.classList.toggle('up',up);
}
function tipShow(by){
  clearTimeout(TIP.t);const el=TIP.cur;if(!el||!el.isConnected){tipLeave();return;}
  const h=tipHTML(el);if(!h){tipHide(true);return;}
  const tp=tipEl();
  if(tp.innerHTML!==h)tp.innerHTML=h;
  tp.classList.toggle('long',tp.textContent.length>TIP_LONG||tp.textContent.includes('\n'));
  TIP.by=by||'hover';tipPlace();
  if(!TIP.on){TIP.on=true;tp.classList.add('on');}
  if(!TIP.ro){TIP.ro=new ResizeObserver(()=>{if(!TIP.cur)return;if(!TIP.cur.isConnected||!TIP.cur.getClientRects().length)tipLeave();else if(TIP.on)tipPlace();});}
  TIP.ro.disconnect();TIP.ro.observe(el);
}
/* the tip goes away (keep: the control stays current, a press or key ended its tip until the pointer leaves it) */
function tipHide(keep){
  clearTimeout(TIP.t);
  if(TIP.on){TIP.on=false;TIP.warm=performance.now();TIP.el.classList.remove('on');}
  TIP.ro?.disconnect();
  if(keep)TIP.done=TIP.cur;
}
function tipWatch(el){
  if(!TIP.mo)TIP.mo=new MutationObserver(()=>{const c=TIP.cur;if(!c)return;if(c.hasAttribute('title'))tipAdopt(c);if(TIP.on)tipShow(TIP.by);});
  TIP.mo.disconnect();if(el)TIP.mo.observe(el,{attributes:true,attributeFilter:['title','data-tip','data-tl','data-kbd','data-key']});
}
function tipLeave(){tipHide();TIP.cur=null;TIP.done=null;tipWatch(null);}
function tipEnter(el,by){
  if(el===TIP.cur)return;
  const warm=TIP.on||performance.now()-TIP.warm<TIP_WARM;
  tipLeave();if(!el)return;
  TIP.cur=el;tipWatch(el);
  if(by==='focus'||warm)tipShow(by);else TIP.t=setTimeout(()=>tipShow('hover'),TIP_WAIT);
}
window.addEventListener('pointerover',e=>{
  if(e.pointerType==='touch')return;
  TIP.x=e.clientX;TIP.y=e.clientY;
  const el=tipFind(e.target);
  if(el===TIP.cur)return;
  tipEnter(el,'hover');
},{capture:true,passive:true});
window.addEventListener('pointerout',e=>{if(!e.relatedTarget&&TIP.cur&&TIP.by!=='focus')tipLeave();},{capture:true,passive:true});
window.addEventListener('pointerdown',()=>{if(TIP.cur)tipHide(true);},{capture:true,passive:true});
window.addEventListener('keydown',e=>{TIP.key=e.key;TIP.keyAt=performance.now();if(TIP.cur)tipHide(true);},{capture:true,passive:true});
window.addEventListener('scroll',()=>{if(TIP.cur)tipHide(true);},{capture:true,passive:true});
window.addEventListener('blur',()=>{if(TIP.cur)tipLeave();});
document.addEventListener('visibilitychange',()=>{if(document.hidden&&TIP.cur)tipLeave();});
/* keyboard focus shows the tip at once (Tab, Shift+Tab, arrows: not a focus some other key's action moved) */
window.addEventListener('focusin',e=>{
  if(!TIP_NAV.has(TIP.key)||performance.now()-TIP.keyAt>1500)return;
  const el=tipFind(e.target);if(!el||el!==e.target||!el.matches(':focus-visible'))return;
  tipEnter(el,'focus');
},{capture:true});
window.addEventListener('focusout',e=>{if(TIP.cur&&TIP.by==='focus'&&e.target===TIP.cur)tipLeave();},{capture:true});
