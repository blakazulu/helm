import{ARMS,FOES,HEAVY}from'./arms-list.js';
import{LAPS}from'./race.js';
import{isWild}from'./runs.js';
import{tm}from'./hud.js';
import{clamp}from'./util.js';
/* What a hit, a lap or a finish sounds like and says. */
export function makeEvents(game){
const{$}=game,{say,splat}=game.hud;
const loud=d=>1/(1+d*d*.0007),far=b=>b.me?0:Math.hypot(b.x-game.W.race.me.x,b.z-game.W.race.me.z),VO={torp:'chomp',mine:'quack',bubble:'pop',gull:'gull',small:'shrink',rod:'reel',laser:'zap',bolt:'zap',ice:'freeze',serpent:'bonk',whirl:'flop',spout:'flop',cheese:'bonk',moose:'moose',slap:'splat',bonk:'bonk'};
return function event(k,b,x,y,b2){const{W,snd}=game;
  if(k==='count'){say(String(b),'',900);snd?.tone(440,.18,.3);}
  else if(k==='go'){say('Go','',900);snd?.tone(880,.5,.32);game.later('keys',()=>$('#keys').classList.add('off'),7000);}
  else if(k==='land'){if(b.me){snd?.hit(clamp(y/11),320,.55);if(x>1)say(`${x.toFixed(1)} s in the air`,'',1100,true);}}
  else if(k==='wall'){if(b.me){snd?.hit(clamp(x/14),180,.4);W.race.shake=Math.min(1,W.race.shake+x*.05);}const S=W.spray;for(let i=0;i<Math.min(40,x*4);i++)S.add(y,b.y+.4,b.z+(Math.random()-.5),b.vx*.3+(Math.random()-.5)*8,1+Math.random()*4,b.vz*.3+(Math.random()-.5)*8,.4+Math.random()*.4,.05,3);}
  else if(k==='bump'){snd?.hit(clamp(x/9),240,.3);W.race.shake=Math.min(1,W.race.shake+x*.05);}
  else if(k==='boom'){if(b2===0)return;const v=1/(1+x*x*.0016);snd?.hit(clamp(v*y*1.1),150,1.3);if(v>.05)snd?.hit(clamp(v*y*.6),900,.35);W.race.shake=Math.min(1,W.race.shake+v*v*.7*y);}
  else if(k==='crate'){if(b.me){snd?.tone(520,.1,.2);snd?.tone(780,.14,.2,'triangle',.08);}}
  else if(k==='got'){if(b.me){snd?.tone(980,.2,.24);W.slotNew=1;}}
  else if(k==='fire'){const v=loud(far(b));if(x==='drop'){const o=W.race.order.find(o=>o!==b&&!o.fin);snd?.say('fall',o?loud(far(o)):.3);if(b.me)say(`${HEAVY[y]} is on its way`,o?`To ${o.name}`:'',1300,true);}else if(isWild(x)){if(x==='bolt')snd?.say('thunder',v);else if(x==='surf')snd?.say('flop',v);else if(x==='fly')snd?.say('jets',v);else if(x==='mirror')snd?.say('mirror',v);else if(x==='stop'){snd?.say('stop',1);say('Time stops','Only you can move',1400,true);W.tk=.4;}if(b.me&&x==='surf')say('Ride it','Steer, it goes where you go',1500,true);if(b.me&&x==='fly')say('You can fly','',1200,true);if(b.me&&x==='laser')say('Laser called in',W.arms.wild.beams[0]?`On ${W.arms.wild.beams[0].b.name}`:'',1300,true);}else if(v>.06){if(x==='rocket')snd?.say('firework',v);else if(x==='torp')snd?.hit(.7*v,500,.6);else if(x==='mine')snd?.say('squeak',v);else if(x==='gull')snd?.say('gull',v);else if(x==='rod')snd?.say('reel',v);else if(x==='small')snd?.say('shrink',v);else if(x==='bubble')snd?.slide('sine',300,700,.22,.3*v,0,18);else if(x==='shield')snd?.say('squeak',v);else snd?.hit(.45*v,300,.8);}if(b.me&&x==='small')say('Everyone ahead is tiny','Run them over',1500,true);}
  else if(k==='lock')snd?.say('lock',loud(far(b)));
  else if(k==='laser')snd?.say('laser',loud(x));
  else if(k==='hole')snd?.say('hole',Math.max(.25,loud(x)));
  else if(k==='held'){if(b.me)say('Inside a black hole',x.me?'':`Thank ${x.name} for that`,1600,true);else if(x.me)say(`${b.name} fell in`,'',1200,true);}
  else if(k==='unhole'){const v=loud(x);snd?.hit(v,120,1.6);snd?.hit(v*.7,900,.4);W.race.shake=Math.min(1,W.race.shake+v);}
  else if(k==='dragon'){snd?.say('roar',Math.max(.35,loud(x)));if(b.me)say('The dragon is yours','',1300,true);W.race.shake=Math.min(1,W.race.shake+loud(x)*.6);}
  else if(k==='serpent')snd?.say('roar',.6*loud(x));
  else if(k==='missile')snd?.say('missile',loud(x));
  else if(k==='ice'){if(loud(x)>.05&&!b.iced)snd?.say('freeze',loud(x));}
  else if(k==='crack'){const v=loud(far(b));snd?.hit(.7*v,3200,.22,'highpass');snd?.hit(.5*v,900,.2);}
  else if(k==='mirror'){const v=loud(far(b));snd?.say('mirror',v);const n=ARMS[y]?.name;if(b.me)say(x&&x!==b?'Right back at them':'The mirror took it',x&&x!==b?`${x.name} got their own ${n.toLowerCase()}`:'',1500,true);else if(x?.me)say(`${b.name} had a mirror`,`That ${n.toLowerCase()} is yours again`,1500,true);}
  else if(k==='unstop'){snd?.say('unstop',1);W.unstop=1;W.race.shake=Math.min(1,W.race.shake+.3);}
  else if(k==='stunt'){if(!b.me){return;}if(x)say(x,'Boost up',1200,true);if(y==='lily'||y==='whale')snd?.say('boing',y==='whale'?1:.6);else if(y==='spout')snd?.say('flop',.9);else if(y==='fall')snd?.hit(.8,900,1.1);else{snd?.tone(620,.1,.2);snd?.tone(930,.18,.2,'triangle',.07);}}
  else if(k==='trick'){if(b.me){snd?.tone(700+x.length*140,.12,.22,'triangle');say(x.length>1?x.length+' tricks':x[0],x.length>1?x.join(', '):'',1100,true);}}
  else if(k==='clean'){if(b.me){say('Clean landing',x.length>1?x.join(', '):x[0]+', boost up',1300,true);snd?.tone(880,.12,.24);snd?.tone(1320,.25,.24,'triangle',.08);}}
  else if(k==='badland'){if(b.me){say('Belly flop','Let go of Space sooner',1400,true);snd?.hit(1,200,.8);W.race.shake=1;}}
  else if(k==='land0'){}
  else if(k==='block'){if(b.me){say('The flamingo took it',x&&x!==b?`Thank you, flamingo. Bad luck, ${x.name}`:'Thank you, flamingo',1500,true);}else if(x?.me)say(`${b.name} had a flamingo`,'',1300,true);snd?.say('pfft',loud(far(b)));}
  else if(k==='hit'){const w=ARMS[y]?.name||'',v=loud(far(b));if(VO[y])snd?.say(VO[y],v);if(b.me){if(!x)say(...(FOES[y]||['Hit','']),1500,true);else if(x===b)say('Your own duck got you','',1500,true);else if(b2)say(`${HEAVY[b2]} fell on you`,`With love from ${x.name}`,1700,true);else if(y==='small')say('You are tiny',`Blame ${x.name}`,1500,true);else if(y==='gull')say('Gulls',`${x.name} sent them`,1500,true);else if(y==='bonk')say(...FOES.bonk,1500,true);else say(`${x.name} hit you`,w,1500,true);if(y!=='gull'&&y!=='small')W.race.shake=1;if(y==='slap')splat(6,'#1b0a1e');}
    else if(x?.me){if(y!=='small')say(b2?`${HEAVY[b2]} fell on ${b.name}`:y==='rod'?`You reeled in ${b.name}`:y==='bonk'?`You ran over ${b.name}`:y==='bubble'?`${b.name} floats away`:`You hit ${b.name}`,b2||y==='rod'||y==='bubble'||y==='bonk'?'':w,1300,true);snd?.tone(660,.12,.2);snd?.tone(990,.2,.2,'triangle',.09);}}
  else if(k==='splat'){if(b.me)splat(8,'#f1efe6');snd?.say('splat',loud(far(b)));}
  else if(k==='steal'){if(b.me)say('Gulls took your weapon',`${x.name} has your ${ARMS[y].name.toLowerCase()} now`,1700,true);else if(x.me)say(`You stole from ${b.name}`,ARMS[y].name,1500,true);}
  else if(k==='thud'){const v=loud(x);snd?.say({piano:'piano',cow:'moo',tub:'tub'}[y],v);snd?.hit(v,160,.9);W.race.shake=Math.min(1,W.race.shake+v*.8);}
  else if(k==='dodge')say(`${HEAVY[y]} missed you`,'',1300,true);
  else if(k==='flop'){const v=loud(x);snd?.say('flop',v);W.race.shake=Math.min(1,W.race.shake+v*.9);if(b.me)say('Belly flop','',1100,true);}
  else if(k==='slapped')snd?.hit(loud(x),700,.4);
  else if(k==='pop')snd?.say('pop',loud(x));
  else if(k==='grow'){snd?.say('grow',loud(far(b)));if(b.me)say('Full size again','',1000,true);}
  else if(k==='boing'){const v=loud(far(b));snd?.say('boing',v);if(x==='mother')snd?.say('quack',v);W.words.add(b.x,b.y+2.6,b.z,x==='mother'?'Quack!':'Boing!',{on:b});if(b.me){W.race.shake=Math.min(1,W.race.shake+.3);if(x==='octo')splat(3,'#1b0a1e');}}
  else if(k==='punt'){const v=loud(far(b))*(b.me?1:.5);snd?.say(x==='duck'?'squeak':x==='ball'?'boing':'bonk',v*(x==='ball'?.6:.8));}
  else if(k==='plop')snd?.hit(.25*loud(x),500,.16);
  else if(k==='back'){if(b.me){W.camS.init=0;say('Back on course','',1200,true);}}
  else if(k==='buoy')snd?.hit(.35,420,.18);
  else if(k==='light'){snd?.tone(740,.12,.2);snd?.tone(1110,.22,.2,'triangle',.07);}
  else if(k==='lap'){const n=b.lap;if(y)game.best(x);say(n===LAPS?'Final lap':`Lap ${n}`,y&&W.race.best!==x||y?`Best lap ${tm(x)}`:tm(x),2400);snd?.tone(660,.2,.2);}
  else if(k==='finish'){if(y)game.best(x);snd?.tone(660,.2,.25);snd?.tone(990,.5,.25,'triangle',.16);game.finished(b);say(b.pos===1?'You won':`${b.pos}${['th','st','nd','rd'][b.pos]||'th'} place`,tm(b.fin),2600);}
}
}
