import{LOOKS,ORDER}from'./looks.js';
import{LAPS}from'./race.js';
import{tm}from'./hud.js';
/* The markup, and what covers the race: loading, pause, somebody asks, results, failure. */
export const PAGE=`<section class="race intro" tabindex="-1" aria-label="Boat race"><canvas id="gl"></canvas><div id="splat" aria-hidden="true"></div>
<div class="pl" id="pos"><b>6</b><span>of 6</span><ol id="stand"></ol></div>
<div class="pl" id="lap"><div>Lap <b>1/3</b></div><div id="time">0:00.00</div><div>Best lap <span id="best">none yet</span></div></div>
<div class="pl" id="spd"><b>0</b><span>km/h</span><div id="boost"><i></i></div><small>Boost</small></div>
<canvas id="map" aria-hidden="true"></canvas><div class="pl" id="wrong" hidden>Wrong way</div><div class="pl" id="msg" role="status"></div>
<div class="pl" id="arm"><kbd>E</kbd><svg viewBox="0 0 24 24" aria-hidden="true"></svg><div><b>No weapon</b><span>Drive into a crate</span></div></div><div class="pl" id="alarm" role="alert" hidden></div>
<div class="pl" id="deal" role="status" hidden><small></small><h2></h2><ul></ul><div></div><em><kbd>Enter</kbd>skip</em></div>
<div class="pl" id="keys"><span><kbd>W A S D</kbd>or arrows</span><span><kbd>Space</kbd>drift, fills boost</span><span><kbd>Shift</kbd>or <kbd>Q</kbd>boost</span><span><kbd>E</kbd>fire</span><span><kbd>H</kbd>honk</span><span><kbd>C</kbd>camera</span><span><kbd>R</kbd>back on course</span><span><kbd>Esc</kbd>pause</span></div>
<div id="shade" hidden>
<div class="card" id="pause" hidden role="dialog" aria-label="Paused"><h2>Paused</h2><button class="main" data-a="resume">Resume</button><button class="alt" data-a="same">Restart, same weapons</button><button class="alt" data-a="again">New race, new weapons</button><button class="alt" data-a="next">Next map</button><button class="alt" data-a="sound">Turn sound off</button><div class="lv" role="group" aria-label="Weapons, starts a new race"><span>Weapons</span><button data-want="any">Surprise me</button><button data-want="silly">Silly</button><button data-want="wild">Awesome</button></div><div class="lv" role="group" aria-label="Graphics, restarts the race"><span>Graphics</span><button data-level="low">Low</button><button data-level="medium">Medium</button><button data-level="high">High</button></div><button class="alt" data-a="leave">Leave, back to the board</button></div>
<div class="card" id="ask" hidden role="dialog" aria-labelledby="who"><h2 id="who"></h2><p></p><button class="main" data-a="go">Go to it</button><button class="alt" data-a="resume">Resume the race</button></div>
<div class="card" id="res" hidden role="dialog" aria-label="Results"><h2></h2><ol></ol><p></p><button class="main" data-a="again">Race again, new weapons</button><button class="alt" data-a="same">Same weapons again</button><button class="alt" data-a="next">Next map</button><button class="alt" data-a="leave">Leave, back to the board</button></div>
<div class="card" id="fail" hidden role="alertdialog" aria-labelledby="why"><h2 id="why"></h2><button class="main" data-a="retry">Start again</button><button class="alt" data-a="leave">Leave</button></div></div>
<div id="load" hidden role="status"><b>Finding a course</b><div><i></i></div></div></section>`;
const FAIL={webgl:'This PC cannot start 3D graphics (WebGL) here.',lost:'The graphics card stopped the race.'};
export function makeCards(game){
const{$,$$}=game,CARDS=['#pause','#ask','#res','#fail'];
/* One card, or none. The keyboard goes to it before the old one is hidden, so it never leaves the race on the way. If it was
   somewhere else already (the user clicked in Nova), it stays there, unless the user just asked for the race: then take is true */
function show(id,take){const old=game.root.activeElement,c=id&&$(id);if(c){$('#shade').hidden=c.hidden=false;$('#shade').classList.toggle('clear',id==='#res');}
  if(old||take)(c?[...c.querySelectorAll('button')].find(b=>!b.hidden):$('.race')).focus({preventScroll:true});
  for(const k of CARDS)if(k!==id)$(k).hidden=true;if(!c)$('#shade').hidden=true;}
/* the next button of the card that is up, or the one before; with the keyboard somewhere else its first or last */
function tab(back){const c=CARDS.map(k=>$(k)).find(c=>!c.hidden);if(!c)return;const l=[...c.querySelectorAll('button')].filter(b=>!b.hidden),i=l.indexOf(game.root.activeElement);l[i<0?back?l.length-1:0:(i+(back?-1:1)+l.length)%l.length].focus();}
function load(t,p){$('#load').hidden=false;$('#load b').textContent=t;$('#load i').style.transform=`scaleX(${p})`;}
const loaded=()=>{$('#load').hidden=true;};
/* q: who waits, where, and how many more. Without it nobody waits any more. race: there is one that goes on after it */
function ask(q,take,race){const c=$('#ask'),[main,alt]=c.querySelectorAll('button');c.querySelector('h2').textContent=q?q.title:'Answered';c.querySelector('p').textContent=q?[q.text,race&&'The race waits.',q.more].filter(Boolean).join(' '):race?'The race waited for you.':'Nothing waits for you now.';main.textContent=q?'Go to it':race?'Resume':'Close';alt.textContent=race?'Resume the race':'Not now';main.dataset.a=q?'go':'resume';
  if(!q&&game.root.activeElement===alt)main.focus({preventScroll:true});alt.hidden=!q;if(c.hidden||take)show('#ask',take);}
function fail(why,take){$('#fail h2').textContent=FAIL[why];const[again,leave]=$('#fail').querySelectorAll('button');again.hidden=why==='webgl';leave.className=again.hidden?'main':'alt';show('#fail',take);}
function labels(){const{L,kind,level,sound}=game,next=LOOKS[ORDER[(ORDER.indexOf(L.id)+1)%ORDER.length]];for(const b of $$('[data-a=next]'))b.textContent=`Next map: ${next.title}`;for(const b of $$('[data-want]'))b.setAttribute('aria-pressed',String(b.dataset.want===kind));for(const b of $$('[data-level]'))b.setAttribute('aria-pressed',String(b.dataset.level===level));$('[data-a=sound]').textContent=sound?'Turn sound off':'Turn sound on';}
/* the one thing everybody will remember about this race */
function award(B){const{W,run}=game,T={hole:[5,'^ saw the inside of a black hole'],laser:[5,'The sky laser cooked *'],dragon:[5,'The dragon roasted *'],meteor:[5,'A meteor found *'],spout:[4,'The waterspout threw * over the bay'],whirl:[4,'The whirlpool swallowed *'],serpent:[4,'^ rammed the sea serpent'],surf:[3,'The monster wave buried *'],ice:[3,'^ drove into the ice'],bolt:[2,'Lightning found *'],swarm:[2,'Missiles rained on *'],cow:[6,'A cow fell on *'],piano:[6,'A piano fell on *'],tub:[6,'A bathtub fell on *'],moose:[5,'^ hit a moose'],cheese:[5,'A cheese fell on *'],slap:[4,'The octopus slapped *'],bonk:[4,'^ got run over while tiny'],gull:[3,'Gulls robbed *'],torp:[2,'A shark bit *'],bubble:[2,'^ floated away in a bubble'],mine:[2,'A duck blew up *']};let best=null;for(const b of B)for(const k in b.by)if(T[k]){const v=T[k][0]*(b.by[k]+(b.me?.5:0));if(!best||v>best.v)best={v,t:T[k][1].replace('*',b.me?'you':b.name).replace('^',b.name),n:b.by[k]};}
  const p=W.race.me.punts,w={duck:'ducks',ball:'beach balls',cheese:'cheeses'}[W.toys.kind];return(best?best.t+(best.n>2?` ${best.n} times`:best.n>1?' twice':'')+'. ':'')+(p>2&&run?.toys?`You sent ${p} ${w} flying.`:'');}
function results(){const{W}=game,R=W.race,C=W.C,me=R.me;const rows=R.boats.map(b=>{const left=(LAPS*C.M-R.total(b))*C.ds;return{b,t:b.fin||R.clock+Math.max(0,left)/45};}).sort((a,b)=>a.t-b.t),p=rows.findIndex(r=>r.b.me)+1;
  $('#res h2').textContent=p===1?'You won':`You finished ${p}${['th','st','nd','rd'][p]||'th'}`;$('#res ol').innerHTML=rows.map((r,i)=>`<li class="${r.b.me?'me':''}" style="--c:${r.b.chip}"><span>${i+1}</span><i></i><b>${r.b.name}</b><s>${r.b.hits} ${r.b.hits===1?'hit':'hits'}</s><em>${i?'+'+(r.t-rows[0].t).toFixed(2):tm(r.t)}</em></li>`).join('');
  $('#res p').textContent=`${award(R.boats)} Best lap ${tm(R.best)}.${R.ghost?' It comes back as a ghost boat if you race here again.':''}`;}
return{show,tab,load,loaded,ask,fail,labels,results};
}
