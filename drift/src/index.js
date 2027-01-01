/* What Nova gets as NovaDrift: mount(host, options) gives a handle. The game knows nothing about Nova: it draws in the element it
   is given and says what happened through on.*. One mount at a time.
   options: last (the map of the race before: the start screen has it chosen), kind any|silly|wild, level high|medium|low, sound, best {map: seconds}, mem (what
     the draw remembers), quiet() (true: a quarter of the volume), test (tiny pictures, whatever the level says, and handle.test)
   on: state(s), goTo(), raceOn(), left(), keep(what changed), log(event, data), fail('webgl'|'lost'|'threw')
     goTo and left only say it: hold() and stop() are the caller's. After 'threw' the game has stopped itself
   handle: start(self: true when somebody else starts it, not the user's own key or click) pause() resume() hold() back(self) stop() ask({title, text, more} or null: the card adds that the race waits, if one does) key(e) release() info()
     back(true): somebody else brings the race back, not the user's own key or click
   state: start load race count pause ask done held fail off */
import css from'./race.css';
import startCss from'./start.css';
import f500 from'@fontsource/barlow-condensed/files/barlow-condensed-latin-500-normal.woff2';
import f600 from'@fontsource/barlow-condensed/files/barlow-condensed-latin-600-normal.woff2';
import f700 from'@fontsource/barlow-condensed/files/barlow-condensed-latin-700-normal.woff2';
import f700i from'@fontsource/barlow-condensed/files/barlow-condensed-latin-700-italic.woff2';
import{LOOKS,ORDER}from'./looks.js';
import{LAPS}from'./race.js';
import{drawRun}from'./runs.js';
import{Sound}from'./audio.js';
import{clamp,wrapA}from'./util.js';
import{wrap}from'./stunts.js';
import{makeScene,NO_GL}from'./scene.js';
import{makeHud,INTRO}from'./hud.js';
import{makeEvents}from'./events.js';
import{makeCards,PAGE}from'./cards.js';
import{makeStart}from'./start.js';
const KEY={KeyW:'up',ArrowUp:'up',KeyS:'down',ArrowDown:'down',KeyA:'left',ArrowLeft:'left',KeyD:'right',ArrowRight:'right',Space:'drift',ShiftLeft:'boost',ShiftRight:'boost',KeyQ:'boost'};
const BELOW={high:'medium',medium:'low'};
/* A card that opens by itself comes under fingers that steer and fire: for so long no key presses a button of it, in ms */
const REST=800,PRESS=new Set(['Enter',' ','Escape']),COVERS=new Set(['start','pause','ask','done','fail']);
/* a build that nobody waits for any more ends with this */
const GONE=new Error('not wanted any more');
let current=null;

export function mount(host,options){
  current?.stop();
  const o=options,on=o.on||{},tell=(k,...a)=>on[k]?.(...a);
  const root=host.shadowRoot||host.attachShadow({mode:'open'}),style=document.createElement('style'),box=document.createElement('div');
  style.textContent=css+startCss;box.className='box';box.innerHTML=PAGE;root.replaceChildren(style,box);
  /* a page with Nova's rules takes no font from an address, but it takes one made from bytes */
  const faces=[[f500,'500','normal'],[f600,'600','normal'],[f700,'700','normal'],[f700i,'700','italic']].map(([b,weight,style])=>new FontFace('Barlow Condensed',b,{weight,style}));
  for(const f of faces)document.fonts.add(f);

  const timers=new Map(),cancel=k=>{clearTimeout(timers.get(k));timers.delete(k);};
  const mem=o.mem&&typeof o.mem==='object'?structuredClone(o.mem):{},best={...o.best},down=new Set(),inp={up:0,down:0,left:0,right:0,drift:0,boost:0};
  const game={host,root,o,faces,$:s=>root.querySelector(s),$$:s=>root.querySelectorAll(s),RM:matchMedia('(prefers-reduced-motion:reduce)'),
    W:null,L:null,run:null,snd:null,drawn:0,kind:['silly','wild'].includes(o.kind)?o.kind:'any',level:['high','medium','low'].includes(o.level)?o.level:'high',sound:o.sound!==false,
    /* the only way to wait: one timer for each name, and none is left after stop() */
    later(k,f,ms){cancel(k);timers.set(k,setTimeout(safe(()=>{timers.delete(k);f();}),ms));},
    /* the graphics card took the picture away */
    lost:e=>{e.preventDefault();safe(failed)('lost');},
    best(t){best[game.L.id]=t;tell('keep',{best:{[game.L.id]:t}});},
    finished(b){game.later('results',results,2600);const W=game.W;tell('log','over',{map:game.L.id,place:b.pos,time:+b.fin.toFixed(2),hits:b.hits,fps:W.secs?Math.round(W.pics/W.secs):0,level:game.level});}};
  game.hud=makeHud(game);game.event=makeEvents(game);
  const scene=makeScene(game),cards=makeCards(game),hud=game.hud,{$}=game,
    start=makeStart(game,best,{race:()=>{if(state!=='start')return;tell('keep',{map:game.L.id});load();},leave:()=>tell('left'),kind:k=>{game.kind=k;tell('keep',{kind:k});}});
  /* q: the question that waits. went: the user goes to it. rest: until then the card takes no key that presses */
  let state='off',dead=false,raf=0,last=0,fps=0,gen=0,building=false,going=null,wake=null,bad=null,told=false,paused=false,q=null,went=false,lowered=false,frozen=false,trip=false,rest=0;

  /* an error of the game ends the game, never what is around it */
  const safe=f=>(...a)=>{if(dead)return;try{return f(...a);}catch(e){threw(e);}};
  function threw(e){if(dead)return;if(game.W?.r.getContext().isContextLost())return failed('lost');console.error('Drift stopped:',e);tell('log','failed',{reason:'threw'});stop();tell('fail','threw');}
  function set(s){if(state===s)return;state=s;tell('state',s);}
  /* nothing moves and nothing is heard */
  function halt(){cancelAnimationFrame(raf);raf=0;cancel('count');cancel('results');game.snd?.live(false);release();}
  function release(){down.clear();for(const k in inp)inp[k]=0;}

  /* ---- loading ---- */
  const step=mine=>async(t,p)=>{if(mine!==gen)throw GONE;if(t)cards.load(t,p);await new Promise(r=>{wake=r;timers.set('step',setTimeout(r,16));});if(mine!==gen)throw GONE;};
  /* it never rejects: the buttons that start it do not wait for it. An error anywhere in it ends the game like any other */
  async function load(){
    if(building||dead)return;
    const mine=++gen;building=true;
    try{await build(mine);}
    catch(e){if(mine!==gen)return;building=false;if(e===NO_GL)safe(failed)('webgl');else threw(e);}
  }
  async function build(mine){
    const mode=game.W?.camS?.mode||0,t0=performance.now();bad=null;paused=false;halt();
    cards.load('Finding a course',.04);cards.show('',true);start.hide();game.$('.race').dataset.look=game.L.id;cards.labels();set('load');
    await scene.build(game.L,step(mine));
    if(mine!==gen)return;
    building=false;game.W.camS.mode=mode;game.W.race.best=best[game.L.id]??null;
    tell('log','started',{ms:Math.round(performance.now()-t0),map:game.L.id,level:game.level});
    ready(true);cards.loaded();
    if(state==='held')return;
    if(q)openAsk();else if(paused)openPause();else go('race');
  }
  /* the race at its start: a new draw, or the same weapons again on the same map */
  function ready(same){const{W,L}=game,fresh=!same||game.run?.map!==L.id;
    if(fresh){const run=drawRun(game.kind,W.toys.kind,mem);run.map=L.id;game.run=run;tell('keep',{mem:structuredClone(mem)});}
    const run=game.run;W.race.setRun(run);W.arms.setRun(run);W.toys.show(run.toys);W.race.reset();W.perils.set(run.peril);
    cancel('results');cancel('keys');W.over=false;W.secs=W.pics=0;W.low=null;$('#splat').textContent='';$('#keys').classList.remove('off');
    W.camS={mode:W.camS.mode,yaw:0,y:0,fov:62,roll:0};W.post.out.uniforms.fade.value=0;
    if(fresh){W.race.clock=-INTRO;hud.showDeal();}else hud.noDeal();hud.hud(true);}
  function again(same){halt();ready(same);cards.show('',true);go('race');}

  /* ---- running ---- */
  function go(s){set(s);if(dead)return;last=0;frozen=false;game.snd?.live(true);cancelAnimationFrame(raf);raf=requestAnimationFrame(loop);}
  const loop=safe(ts=>{raf=requestAnimationFrame(loop);const W=game.W,raw=last?(ts-last)/1000:.016;last=ts;fps+=(1/Math.max(raw,.001)-fps)*(fps?.05:1);
    game.snd?.duck(!!o.quiet?.());const slow=scene.pace(raw);tick(Math.min(.05,raw));
    if(game.W!==W)return;
    if(state==='race'){W.secs+=raw;W.pics++;}
    if(slow&&state==='race'&&!lowered&&BELOW[game.level]){lowered=true;tell('keep',{level:BELOW[game.level],by:'auto'});}});
  function tick(dt){const{W,snd}=game,R=W.race;if(trip)throw new Error('asked for by a test');
    W.U.time.value+=dt*(R.stop>0?.012:1);hud.deal(dt);if(R.stop>0){W.tk=(W.tk||0)-dt;if(W.tk<=0){W.tk=.42;snd?.tone(1900,.03,.16,'square');}}
    R.step(dt,inp);if(game.W!==W)return;scene.cam(dt);scene.frame(dt);W.ht=(W.ht||0)-dt;if(W.ht<=0){W.ht=.07;hud.hud();hud.map();}
    if(snd){const b=R.me,sp=Math.hypot(b.vx,b.vz);snd.engine(clamp(b.rpm,0,1.4),b.th,sp,b.wet,b.boosting);let n=null,nd=1e9;for(const c of R.boats)if(c!==b){const d=Math.hypot(c.x-b.x,c.z-b.z);if(d<nd){nd=d;n=c;}}if(n){const dx=(n.x-b.x)/nd,dz=(n.z-b.z)/nd;snd.rival(nd,(n.vx-b.vx)*dx+(n.vz-b.vz)*dz,Math.hypot(n.vx,n.vz));}}}

  /* ---- what covers the race ---- */
  /* own: the user's own key or click opened the card, so it answers at once */
  const opened=own=>{rest=own?0:performance.now()+REST;};
  /* the start screen. A race that was there is gone: take and own as for a card */
  function openStart(take,own){halt();scene.drop();bad=null;/* the next race draws anew, on the same map too: the weapons may be others now */game.run=null;$('.race').classList.add('intro');cards.show('',false);start.show(take);set('start');opened(own);}
  function openPause(take,own){halt();if(game.W.post.out.uniforms.fade.value<1)scene.still();cards.show('#pause',take);set('pause');opened(own);}
  /* also over the failure card, as over the results: closing it brings that one back. It always rests, also when the user came back
     to the race: nobody can have read the question before */
  function openAsk(take){const W=game.W;halt();went=false;if(W&&!bad&&W.post.out.uniforms.fade.value<1)scene.still();if(!W)start.under();cards.ask(q,take,!!W&&!bad);set('ask');opened();sayFail();}
  function results(){const W=game.W;if(state!=='race'||!W?.race.me.fin||W.over)return;W.over=true;cards.results();cards.show('#res');set('done');opened();}
  function failed(why){gen++;building=false;halt();cards.loaded();scene.drop();bad=why;told=false;/* no numbers of a race that is gone */$('.race').classList.add('intro');if(state==='held')return;if(q)openAsk();else openFail();}
  function openFail(take,own){cards.fail(bad,take);set('fail');opened(own);sayFail();}
  function sayFail(){if(bad&&!told){told=true;tell('log','failed',{reason:bad});tell('fail',bad);}}

  function pause(own){if(state==='load')paused=true;else if(state==='race'||state==='count')openPause(false,own);
    else if(state==='done'&&!frozen){frozen=true;cancelAnimationFrame(raf);raf=0;game.snd?.live(false);}}
  function resume(){
    if(state==='load')paused=false;
    else if(state==='done'&&frozen)go('done');
    if(state!=='pause'&&state!=='ask')return;
    if(state==='ask'&&q){q=null;tell('raceOn');if(q||dead||state!=='ask')return;}
    q=null;if(bad){openFail(false,true);return;}
    const W=game.W;if(!W){openStart(false,true);return;}
    if(W.over){cards.show('#res',true);go('done');opened(true);return;}
    cards.show('',true);if(W.race.clock<0){go('race');return;}set('count');
    let n=3;const f=()=>{if(state!=='count')return;if(n){hud.say(String(n--),'',480);game.later('count',f,480);}else{go('race');if(W.race.me.fin)game.later('results',results,700);}};f();
  }
  function ask(v){
    if(!v){const open=state==='ask'&&q;q=null;if(open){cards.ask(null,false,!!game.W&&!bad);opened();}return;}
    const was=q;q={title:String(v.title??''),text:String(v.text??''),more:String(v.more??'')};went=false;
    /* other words on the card that is up: its buttons mean something else now. Nova says the same ones again at every repaint */
    if(state==='ask'){cards.ask(q,false,!!game.W&&!bad);if(!was||['title','text','more'].some(k=>was[k]!==q[k]))opened();}else if(['start','race','count','pause','done','fail'].includes(state))openAsk();
  }
  function hold(){if(dead||state==='held'||state==='off')return;if(state!=='load')halt();if(went)q=null;went=false;set('held');}
  function back(self){if(state!=='held')return;
    if(building){cards.show('',true);set('load');return;}
    if(bad){if(q)openAsk(true);else openFail(true,!self);return;}
    if(!game.W){if(q)openAsk(true);else openStart(true,!self);return;}
    scene.still();
    if(q)openAsk(true);else if(game.W.over){cards.show('#res',true);go('done');opened(!self);}else openPause(true,!self);}

  /* ---- keys and buttons ---- */
  function key(e){const c=e.code;
    /* Windows leaves out the release of one Shift when both were down */
    if(!e.shiftKey){down.delete('ShiftLeft');down.delete('ShiftRight');}
    const used=press(e,c);for(const k in inp)inp[k]=0;for(const k of down)inp[KEY[k]]=1;if(used)e.preventDefault();return used;}
  function press(e,c){const{W}=game;
    if(e.type==='keyup')return down.delete(c);
    if(e.ctrlKey||e.altKey||e.metaKey)return false;
    /* Tab never leaves the race for the page around it: it goes round the buttons of the card, and does nothing without one */
    if(e.key==='Tab'){if(state==='start')start.tab(e.shiftKey);else if(COVERS.has(state))cards.tab(e.shiftKey);return true;}
    /* a repeat is a key that went down before: never a press of what is up now */
    if(COVERS.has(state)&&PRESS.has(e.key)&&(e.repeat||performance.now()<rest))return true;
    /* a sheet that lay over the card has closed and left the keyboard nowhere: the key is for the card's first button */
    if(COVERS.has(state)&&PRESS.has(e.key)&&document.activeElement===document.body){if(state==='start')start.focus();else cards.tab(false);}
    if(state==='start')return start.key(e);
    if(c==='Escape'){if(!['race','count','pause','ask','done'].includes(state))return false;if(!e.repeat){if(state==='race'||state==='count')pause(true);else if(state!=='done')resume();}return true;}
    if(state==='race'&&W.dl&&W.race.clock<-3.65&&(c==='Enter'||c==='Space'||c==='KeyE')){/* not the Enter of the start screen, still down */if(!e.repeat)W.race.clock=-3.62;return true;}
    if((state==='race'||state==='count')&&KEY[c]){down.add(c);return true;}
    if(state!=='race'&&state!=='done')return false;
    if(c==='KeyC'){if(!e.repeat)W.camS.mode=(W.camS.mode+1)%3;}
    else if(c==='KeyM'){if(!e.repeat)mute();}
    else if(c==='KeyH'){if(!e.repeat)honk();}
    else if(state!=='race')return false;
    else if(c==='KeyR'){if(!e.repeat&&W.race.go&&!W.race.auto){W.race.rescue(W.race.me);W.camS.init=0;}}
    else if(c==='KeyE'||c==='KeyF'||c==='Enter'){if(!e.repeat&&!W.race.auto)W.arms.use(W.race.me);}
    else return false;
    return true;}
  function mute(){game.sound=!game.sound;if(game.snd){game.snd.on=game.sound;game.snd.live(raf>0);}cards.labels();tell('keep',{sound:game.sound});}
  function honk(){const{W,snd}=game,b=W.race.me,t=W.race.clock;if(t-(W.honked??-99)<.35&&t>=W.honked)return;W.honked=t;snd?.say('horn');if(!W.toys.honk(b)){const c=W.race.boats.filter(c=>!c.me&&Math.hypot(c.x-b.x,c.z-b.z)<40)[0];if(c&&Math.random()<.6)W.words.add(c.x,c.y+3,c.z,['Honk yourself!','What?','I am racing here!'][Math.random()*3|0],{on:c,say:1});}}
  box.addEventListener('click',safe(e=>{const b=e.target.closest('button');if(!b||building)return;const{a,want,level}=b.dataset;
    if(a==='resume')resume();
    else if(a==='again')again();
    else if(a==='same')again(true);
    else if(a==='maps')openStart(true,true);
    else if(a==='retry')load();
    else if(a==='sound')mute();
    else if(a==='go'){went=true;tell('goTo');}
    else if(a==='leave'){halt();tell('left');}
    else if(want){game.kind=want;cards.labels();tell('keep',{kind:want});again();}
    /* the level that is on already is a pick too: it stays, and a slow race no longer lowers it */
    else if(level){const other=level!==game.level;game.level=level;lowered=true;tell('keep',{level,by:'user'});if(other)load();}}));
  const eye=new ResizeObserver(safe(()=>{if(state==='held')return;/* this comes after the frame and before the paint */if(scene.size()&&!building)scene.frame(0);}));eye.observe(host);

  /* ---- the handle ---- */
  function begin(self){return going||=(async()=>{if(dead)return;try{
    game.L=LOOKS[ORDER.includes(o.last)?o.last:ORDER[0]];
    try{game.snd=new Sound(game.sound);}catch{/* a PC without sound still races */}
    openStart(true,!self);}catch(e){threw(e);}})();}
  /* every step runs, whatever the one before it did, so nothing of the game stays */
  function stop(){if(dead)return;dead=true;gen++;building=false;if(current===handle)current=null;const snd=game.snd;let err=null;
    for(const f of[halt,()=>{for(const k of[...timers.keys()])cancel(k);},()=>wake?.(),()=>eye.disconnect(),()=>snd?.close(),scene.drop,()=>root.replaceChildren(),()=>{for(const f of faces)document.fonts.delete(f);}])try{f();}catch(e){err||=e;}
    game.snd=null;if(err){console.error('Drift did not stop cleanly:',err);tell('log','failed',{reason:'stop'});}set('off');}
  function info(){const b=game.W?.race?.me;return{state,map:game.L?.id||null,kind:game.kind,level:game.level,clock:b?game.W.race.clock:null,lap:b?clamp(b.lap,1,LAPS):null,place:b?b.pos:null,drawn:game.drawn,fps:Math.round(fps),sound:game.sound};}
  const handle={start:begin,stop,info,pause:safe(()=>pause()),resume:safe(resume),hold:safe(hold),back:safe(back),ask:safe(ask),release,key:e=>!!safe(key)(e)};
  if(o.test){
    /* the race alone: no picture, no sound */
    const run=safe(until=>{if(state!=='race')return false;const{W,snd}=game,R=W.race,dt=1/60;game.snd=null;let t=0;try{for(;!until(t)&&t<1200;t+=dt){W.U.time.value+=dt;R.step(dt,inp);W.sim.acc=0;}}finally{game.snd=snd;}hud.deal(0);W.camS.init=0;hud.hud(true);hud.map();return true;});
    handle.test={/* Race on the start screen */race:safe(id=>{if(id)start.set(id);start.go();}),
      run:s=>{run(t=>t>=s);},
      /* the user's boat before stunt n, steered at it for 9 seconds by steer(boat) or by itself: was it on it, did it come off, did it need help.
         No special rule and no hazard, and always the same waves. steer(boat, seconds, said) gives {up, left, right, down, drift}, and what the boat does is said in said: [event, its text or tricks] */
      stunt(n,steer){const W=game.W,s=W?.stunts.list[n];if(!s||state!=='race')return null;const{C,stunts:S,race:R}=W,b=R.me,i=Math.round(s.i)-18,w=C.w[(i+C.M)%C.M]*.7,p=C.at(i,clamp(s.o,-w,w)),said=[],ev=R.ev,input=R.input,help=R.rescue;
        let on=false,off=false,rescued=false,t=0,low=99;R.clock=Math.max(R.clock,.01);R.setRun(null);W.perils.set(null);W.U.time.value=100;S.t=0;S.step(0,R);R.rescue(b);
        Object.assign(b,{x:p.x,z:p.z,yaw:p.yaw,vx:Math.sin(p.yaw)*42,vz:Math.cos(p.yaw)*42,idx:(i+C.M)%C.M,y:R.wave(p.x,p.z)+.3,stun:0,boost:.3});b.sPrev=b.y;/* never over the line for the last time */b.lap=1;b.fin=0;
        R.rescue=c=>{if(c===b)rescued=true;help.call(R,c);};
        const near=()=>Math.abs(wrap(b.idx-s.i,C.M))<45;
        R.ev=(k,c,x,y)=>{if(c===b){if(k==='stunt'&&near())on=true;if(['stunt','trick','clean','badland'].includes(k))said.push([k,Array.isArray(x)?[...x]:x||y]);}ev(k,c,x,y);};
        if(!steer)R.input=(c,_,dt)=>{const a=C.at(c.idx+6,s.o),d=wrapA(Math.atan2(a.x-c.x,a.z-c.z)-c.yaw);input.call(R,c,{up:1},dt);c.st=clamp(-d*4,-.8,.8);};
        try{for(;t<9;t+=1/60){W.U.time.value+=1/60;R.step(1/60,steer?steer(b,t,said):inp);W.sim.acc=0;
          for(const c of R.boats)if(c!==b){c.x=9999;c.z=9999;}/* nobody in the way */
          if(b.deck&&near())on=true;if(on&&!b.deck&&b.wet&&!b.lift)off=true;low=Math.min(low,Math.hypot(b.vx,b.vz));}}
        finally{R.ev=ev;R.input=input;R.rescue=help;R.setRun(game.run);W.perils.set(game.run.peril);W.camS.init=0;}
        return{name:s.n,on,off,rescued,said,low,boost:b.boost};},
      /* somebody else steers the user's boat */
      finish(){if(state!=='race')return;const R=game.W.race;R.auto=true;run(()=>R.boats.every(b=>b.fin));cancel('results');safe(results)();},
      /* the next picture throws */
      fail(){trip=true;}};
  }
  return current=handle;
}
