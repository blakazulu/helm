import{ARMS}from'./arms-list.js';
import{LAPS}from'./race.js';
import{KIND,PERIL,TWIST,isWild}from'./runs.js';
import{clamp,TAU}from'./util.js';
/* What is read while racing: messages, numbers, the map, the draw, and what lands on the screen. */
/* how long the draw is shown before the start signal, with the countdown in it */
export const INTRO=9.2;
export const tm=t=>t==null||!isFinite(t)?'-:--.--':`${t/60|0}:${(t%60).toFixed(2).padStart(5,'0')}`;
export function makeHud(game){
const{$,RM}=game;
const say=(t,sub='',ms=1500,small)=>{const m=$('#msg');m.classList.toggle('small',!!small);m.textContent='';const b=document.createElement('b');b.textContent=t;m.append(b);if(sub){const s=document.createElement('span');s.textContent=sub;m.append(s);}m.classList.remove('on');void m.offsetWidth;m.classList.add('on');game.later('say',()=>m.classList.remove('on'),ms);};
let hs={};const set=(id,v)=>{if(hs[id]!==v){hs[id]=v;$(id).textContent=v;}};
function hud(all){const{W,run,snd}=game;if(!W)return;if(all)hs={};const R=W.race,b=R.me,sp=Math.hypot(b.vx,b.vz);set('#pos b',String(b.pos));set('#lap b',`${clamp(b.lap,1,LAPS)}/${LAPS}`);set('#time',tm(Math.max(0,(b.fin||R.clock))));set('#best',R.best?tm(R.best):'none yet');set('#spd b',String(Math.round(sp*3.6)));
  $('#boost i').style.transform=`scaleX(${b.boost.toFixed(3)})`;$('#boost').classList.toggle('hot',b.boosting);
  const o=R.order.map(q=>q.name).join();if(hs.o!==o){hs.o=o;$('#stand').innerHTML=R.order.map(q=>`<li class="${q.me?'me':''}" style="--c:${q.chip}"><i></i>${q.name}</li>`).join('');}
  const wr=b.fin?'':b.away>.5?'Off course':b.wrong>1.2?'Wrong way':'';if(hs.w!==wr){hs.w=wr;$('#wrong').hidden=!wr;$('#wrong').textContent=wr;}
  /* the weapon you hold, and what is coming for you */
  let ks=run?.arms||Object.keys(ARMS);if(run?.kind==='both')ks=ks.filter(k=>isWild(k)===!!b.box);const wd=W.arms.wild,busy=R.stop>0?['Time stands still',R.stop]:b.fly>0?['You are flying',b.fly]:wd.surf?.own===b?['Riding the wave',Math.max(0,3.9-wd.surf.t)]:b.mirror>0?['The mirror is up',b.mirror]:b.shield>0?['Flamingo on duty',b.shield]:null,it=b.roll>0?ks[(W.U.time.value*12|0)%ks.length]:b.item,sl=(b.roll>0?'r':'')+(it||'')+b.n+(busy?busy[0]+Math.ceil(busy[1]):'');if(hs.a!==sl){hs.a=sl;const a=$('#arm');a.classList.toggle('has',!!it&&!b.roll);a.classList.toggle('roll',b.roll>0);$('#arm svg').innerHTML=it?ARMS[it].icon:'';$('#arm b').textContent=b.roll>0?'':it?ARMS[it].name+(b.n>1?` x${b.n}`:''):busy?busy[0]:'No weapon';$('#arm span').textContent=b.roll>0?'':it?ARMS[it].tip:busy?`${Math.ceil(busy[1])} s`:'Drive into a crate';}
  const al=W.arms.alarm,ab=W.arms.above,ww=wd.warn,pw=W.perils.warn,at=b.fin||b.held?'':ab?`${ab} is falling on you`:ww?ww:al!=null?`Shark behind you, ${Math.round(al/5)*5} m`:pw||'';if(hs.al!==at){hs.al=at;$('#alarm').hidden=!at;$('#alarm').textContent=at;$('#alarm').classList.toggle('soft',!!at&&at===pw&&!ww);}if(at&&(ab||ww||al!=null)){W.beep=(W.beep||0)-.07;if(W.beep<=0){W.beep=ab?.16:ww?wd.urge:clamp(al/160,.12,.6);snd?.tone(1250,.07,.2,'square');}}}
let mp=null;
function map(re){const{W}=game,c=$('#map');if(!W)return;const{C,race:R}=W,d=devicePixelRatio||1,w=c.clientWidth||190,h=c.clientHeight||150;
  if(re||!mp){c.width=w*d;c.height=h*d;let a=1e9,b=1e9,e=-1e9,f=-1e9;for(let i=0;i<C.M;i++){a=Math.min(a,C.px[i]);e=Math.max(e,C.px[i]);b=Math.min(b,C.pz[i]);f=Math.max(f,C.pz[i]);}const s=Math.min((w-22)/(e-a),(h-22)/(f-b));mp={s,x:w/2-(a+e)/2*s,y:h/2-(b+f)/2*s};
    const p=mp.p=new Path2D();for(let i=0;i<=C.M;i++){const j=i%C.M,x=C.px[j]*s+mp.x,y=C.pz[j]*s+mp.y;i?p.lineTo(x,y):p.moveTo(x,y);}mp.c=null;if(C.cut){const p=mp.c=new Path2D();C.cut.px.forEach((x,i)=>i?p.lineTo(x*s+mp.x,C.cut.pz[i]*s+mp.y):p.moveTo(x*s+mp.x,C.cut.pz[i]*s+mp.y));}}
  const g=c.getContext('2d');g.setTransform(d,0,0,d,0,0);g.clearRect(0,0,w,h);g.lineJoin='round';g.strokeStyle='rgba(6,10,16,.72)';g.lineWidth=9;g.stroke(mp.p);g.strokeStyle='rgba(255,255,255,.88)';g.lineWidth=3.2;g.stroke(mp.p);if(mp.c){g.strokeStyle='rgba(255,255,255,.88)';g.lineWidth=1.6;g.setLineDash([3,3]);g.stroke(mp.c);g.setLineDash([]);}
  const X=x=>x*mp.s+mp.x,Y=z=>z*mp.s+mp.y,q=C.at(0,0);g.save();g.translate(X(q.x),Y(q.z));g.rotate(-q.yaw);g.fillStyle='#ffc53d';g.fillRect(-7,-1.6,14,3.2);g.restore();
  for(const s of W.stunts.list){const q=C.at(s.i,s.o);g.save();g.translate(X(q.x),Y(q.z));g.rotate(Math.PI/4);g.fillStyle='#ffc53d';g.fillRect(-2.6,-2.6,5.2,5.2);g.strokeStyle='#0a0e14';g.lineWidth=1;g.strokeRect(-2.6,-2.6,5.2,5.2);g.restore();}
  for(const m of W.arms.mines){g.fillStyle='#ff5a4a';g.fillRect(X(m.x)-1.8,Y(m.z)-1.8,3.6,3.6);}
  if(W.perils.kind&&W.perils.kind!=='meteor'){g.beginPath();g.arc(X(W.perils.x),Y(W.perils.z),6.5,0,7);g.strokeStyle='#ff5a4a';g.lineWidth=2.4;g.stroke();}for(const o of W.arms.wild.holes){g.beginPath();g.arc(X(o.cx),Y(o.cz),5,0,7);g.fillStyle='#000';g.fill();g.strokeStyle='#ffb21e';g.lineWidth=2;g.stroke();}
  for(const b of[...R.boats].reverse()){g.beginPath();g.arc(X(b.x),Y(b.z),b.me?6:4,0,7);g.fillStyle=b.chip;g.fill();g.lineWidth=b.me?2.4:1.4;g.strokeStyle=b.me?'#fff':'#0a0e14';g.stroke();}}
const icon=k=>`<svg viewBox="0 0 24 24" aria-hidden="true">${ARMS[k].icon}</svg>`;
function showDeal(){const{W,run}=game,d=$('#deal'),n=KIND[run.kind];d.dataset.kind=run.kind;d.querySelector('small').textContent=n.label;d.querySelector('h2').textContent=run.title;d.querySelector('ul').innerHTML=run.arms.map(k=>`<li class="${isWild(k)?'w':'s'}">${icon(k)}<span>${ARMS[k].name}</span></li>`).join('');
  const l=[];if(run.peril)l.push([PERIL[run.peril].name,PERIL[run.peril].tip]);if(run.twist)l.push([TWIST[run.twist].name,TWIST[run.twist].tip]);d.querySelector('div').innerHTML=l.map(([a,b])=>`<p><b>${a}</b>${b}</p>`).join('');d.hidden=false;$('.race').classList.add('intro');W.dl={t:0,n:RM.matches?9:0};if(!RM.matches)d.querySelectorAll('li').forEach(e=>e.classList.add('spin'));}
/* the weapons spin and lock one by one, like the wheels of a slot machine */
function deal(dt){const{W,run,snd}=game,q=W.dl;if(!q)return;const d=$('#deal'),R=W.race;if(R.clock>-3.65){d.hidden=true;$('.race').classList.remove('intro');W.dl=null;return;}q.t+=dt;const li=d.querySelectorAll('li');if(q.n<li.length){q.f=(q.f||0)-dt;if(q.f<=0){q.f=.06;const all=Object.keys(ARMS);for(let i=q.n;i<li.length;i++)li[i].querySelector('svg').innerHTML=ARMS[all[Math.random()*all.length|0]].icon;}if(q.t>.75+q.n*.24){const e=li[q.n];e.querySelector('svg').innerHTML=ARMS[run.arms[q.n]].icon;e.classList.remove('spin');snd?.tone(420+q.n*90,.09,.2,'square');if(q.n===5)snd?.tone(1260,.3,.2,'triangle',.08);q.n++;}}}
function noDeal(){game.W.dl=null;$('#deal').hidden=true;$('.race').classList.remove('intro');}
/* what gulls and octopuses leave on your screen */
function splat(n,color){const box=$('#splat'),rr=(a,b)=>a+Math.random()*(b-a),f=v=>v.toFixed(1);for(let i=0;i<n;i++){const s=document.createElementNS('http://www.w3.org/2000/svg','svg'),z=15+Math.random()*17;
  /* a round body, uneven arms with a drop at the end, loose drops, and thin runs of different lengths */
  let h='<circle cx="50" cy="50" r="24"/>';const arms=7+(Math.random()*4|0);
  for(let j=0;j<arms;j++){const a=(j+rr(-.3,.3))/arms*TAU,l=rr(26,44),w=rr(4,9),c=Math.cos(a),q=Math.sin(a),e=rr(2.5,5.5),x=50+c*l,y=50+q*l;h+=`<path d="M${f(50+c*18-q*w)} ${f(50+q*18+c*w)}Q${f(50+c*28)} ${f(50+q*28)} ${f(x-q*e*.6)} ${f(y+c*e*.6)}L${f(x+q*e*.6)} ${f(y-c*e*.6)}Q${f(50+c*28)} ${f(50+q*28)} ${f(50+c*18+q*w)} ${f(50+q*18-c*w)}Z"/><circle cx="${f(x)}" cy="${f(y)}" r="${f(e)}"/>`;if(Math.random()<.5)h+=`<circle cx="${f(50+c*(l+e+6))}" cy="${f(50+q*(l+e+6))}" r="${f(rr(1,2.6))}"/>`;}
  for(const x of[rr(32,40),rr(46,54),rr(60,68)])if(Math.random()<.75){const l=rr(76,112),w=rr(1.2,2.2);h+=`<path d="M${f(x-w*2.4)} 62Q${f(x-w)} 70 ${f(x-w)} ${f(l)}A${f(w*1.5)} ${f(w*1.7)} 0 1 0 ${f(x+w)} ${f(l)}Q${f(x+w)} 70 ${f(x+w*2.4)} 62Z"/>`;}
  s.innerHTML=h;s.style.cssText=`left:${(i+.5)/n*88+Math.random()*10-4}%;top:${12+Math.random()*58}%;width:${z}%;fill:${color}`;box.append(s);const o=[{opacity:.96,transform:RM.matches?'none':'scale(.3)'},{opacity:.96,transform:'none',offset:.05},{opacity:.92,transform:RM.matches?'none':'translateY(4%)',offset:.6},{opacity:0,transform:RM.matches?'none':'translateY(16%)'}];s.animate(o,{duration:3000+Math.random()*1200,easing:'linear',fill:'both'}).finished.then(()=>s.remove(),()=>{});}}
return{say,hud,map,splat,showDeal,deal,noDeal};
}
