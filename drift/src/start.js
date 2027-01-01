import{LOOKS,ORDER}from'./looks.js';
import{makeCourse}from'./course.js';
import{outline}from'./stunts.js';
import{tm}from'./hud.js';
import fjord from'./img/fjord.webp';
import lagoon from'./img/lagoon.webp';
import storm from'./img/storm.webp';
/* The screen that Drift opens on: the three coasts side by side, the chosen one the widest. Nothing of a race is built for it. */
const PIC={fjord,lagoon,storm},KINDS=[['any','Any'],['silly','Silly'],['wild','Awesome']];
/* the course as a drawing, with a diamond for every stunt */
function track(id,w=300,h=220,pad=14){
  const C=makeCourse(LOOKS[id]),x0=Math.min(...C.px),x1=Math.max(...C.px),z0=Math.min(...C.pz),z1=Math.max(...C.pz),s=Math.min((w-pad*2)/(x1-x0),(h-pad*2)/(z1-z0)),
    X=x=>((x-(x0+x1)/2)*s+w/2).toFixed(1),Y=z=>((z-(z0+z1)/2)*s+h/2).toFixed(1),a=C.at(0,0);
  let p='';for(let i=0;i<C.M;i+=3)p+=(i?'L':'M')+X(C.px[i])+' '+Y(C.pz[i]);
  return`<svg viewBox="0 0 ${w} ${h}" aria-hidden="true"><path d="${p}Z" class="tk0"/><path d="${p}Z" class="tk"/>${outline(id).map(q=>{const t=C.at(q.i,q.o);return`<rect class="st" x="-4.5" y="-4.5" width="9" height="9" transform="translate(${X(t.x)} ${Y(t.z)}) rotate(45)"/>`;}).join('')}<rect class="line" x="-9" y="-2" width="18" height="4" transform="translate(${X(a.x)} ${Y(a.z)}) rotate(${(-a.yaw*180/Math.PI).toFixed(1)})"/></svg>`;}

/* race() and leave(): what the user chose. kind(k): the weapons they want */
export function makeStart(game,best,{race,leave,kind}){
  const box=game.$('#start');let again=null;
  box.innerHTML=`<h1>Drift</h1><div class="row" role="radiogroup" aria-label="Map">${ORDER.map(id=>`<button type="button" class="map" role="radio" data-id="${id}"><img src="${PIC[id]}" alt="" draggable="false"><span class="in"><span class="tr">${track(id)}</span><strong>${LOOKS[id].title}</strong><em>${LOOKS[id].line}</em><small></small></span></button>`).join('')}</div>
<div class="foot"><button type="button" class="go">Race</button><div class="kinds" role="group" aria-label="Weapons"><span>Weapons</span>${KINDS.map(([k,n])=>`<button type="button" data-kind="${k}">${n}</button>`).join('')}</div><button type="button" class="quiet" data-any>Pick a map for me</button><button type="button" class="quiet" data-out>Back to the board</button></div>`;
  const maps=[...box.querySelectorAll('.map')],chosen=()=>maps.find(m=>m.dataset.id===game.L.id);
  function paint(){for(const m of maps){const on=m.dataset.id===game.L.id,t=best[m.dataset.id];m.setAttribute('aria-checked',String(on));m.tabIndex=on?0:-1;m.querySelector('small').textContent=t?`Best lap ${tm(t)}`:'No lap yet';}
    for(const b of box.querySelectorAll('[data-kind]'))b.setAttribute('aria-pressed',String(b.dataset.kind===game.kind));}
  /* the keyboard goes with the choice, unless it is on one of the buttons below */
  function set(id){again=null;const at=game.root.activeElement;game.L=LOOKS[id];paint();if(at?.matches('.map'))chosen().focus({preventScroll:true});chosen().scrollIntoView({block:'nearest'});}
  const step=d=>set(ORDER[(ORDER.indexOf(game.L.id)+d+ORDER.length)%ORDER.length]);
  box.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;
    if(b.dataset.id){if(again===b)return race();set(b.dataset.id);again=b;}
    else if(b.dataset.kind){kind(b.dataset.kind);paint();}
    else if(b.matches('.go'))race();
    else if('any'in b.dataset){const l=ORDER.filter(id=>id!==game.L.id);set(l[Math.random()*l.length|0]);}
    else leave();});
  return{set,go:race,
    /* take: as for a card (cards.js) */
    show(take){const old=game.root.activeElement;again=null;box.hidden=box.inert=false;paint();if(old||take)chosen().focus({preventScroll:true});},
    /* under a question it stays in sight, and out of reach */
    under(){box.inert=true;},
    hide(){box.hidden=true;},
    focus(){chosen().focus({preventScroll:true});},
    tab(back){const l=[...box.querySelectorAll('button')].filter(b=>b.tabIndex>=0),i=l.indexOf(game.root.activeElement);l[i<0?back?l.length-1:0:(i+(back?-1:1)+l.length)%l.length].focus();},
    /* the keys that are not a press of the button with the keyboard */
    key(e){if(/^Arrow(Right|Down)$/.test(e.code))step(1);else if(/^Arrow(Left|Up)$/.test(e.code))step(-1);
      else if(e.key==='Enter'&&!game.root.activeElement?.matches('button:not(.map)'))race();else if(e.key==='Escape')leave();else return false;return true;}};
}
