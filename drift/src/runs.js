/* What a race is made of. Every race draws its own weapons, its own trouble, and now and then its own rule. */
export const SILLY=['rocket','torp','mine','shield','wave','bubble','gull','rod','small','drop'];
export const WILD=['laser','hole','bolt','dragon','surf','stop','swarm','fly','mirror','ice'];
export const isWild=k=>WILD.includes(k);
/* a leader needs something worth holding, so every silly or awesome set has at least one of these */
export const GUARD={silly:['mine','shield'],wild:['ice','mirror']};
export const KIND={silly:{label:'Silly race'},wild:{label:'Awesome race'},both:{label:'Anything goes'}};
export const PERIL={meteor:{name:'Meteor shower',tip:'Red rings mark where they land'},whirl:{name:'Whirlpool',tip:'It swallows boats and spits them out'},serpent:{name:'Sea serpent',tip:'Go under its back, not into it'},spout:{name:'Waterspout',tip:'It throws you high and far'}};
export const TWIST={moon:{name:'Moon gravity',tip:'Every jump lasts twice as long'},sea:{name:'High seas',tip:'The waves are almost twice as big'},tank:{name:'Endless boost',tip:'It fills up by itself, for everyone'},load:{name:'Double crates',tip:'Every weapon comes twice'},armed:{name:'Armed at the start',tip:'Everyone gets a weapon at Go'},pay:{name:'Payback',tip:'Get hit and you get a weapon'}};
/* the title of a race is what is in it */
const W={rocket:['Fireworks'],torp:['A very angry shark','Shark trouble'],mine:['Exploding ducks','Ducks that go bang'],shield:['Flamingos on duty'],wave:['A diving whale','Whale weather'],bubble:['Bubble trouble'],gull:['Rude gulls','Gulls with no manners'],rod:['Gone fishing','Hooks and lines'],small:['Tiny boats'],drop:['Falling pianos','Cows from above','Flying bathtubs'],
  laser:['Light from space','The sky on fire'],hole:['A black hole','The hole in the sea'],bolt:['Thunder','Chain lightning'],dragon:['Dragons','Dragon season'],surf:['A wall of water','The monster wave'],stop:['Stopped clocks','The frozen second'],swarm:['Twelve missiles','A sky full of missiles'],fly:['Boats with wings'],mirror:['Smoke and mirrors'],ice:['Sudden winter','The ice wall']};
const P={cheese:['loose cheese','rude moose'],ball:['a grumpy octopus','beach balls'],duck:['the mother duck','seventy ducks'],meteor:['falling stars','meteors'],whirl:['the whirlpool'],serpent:['the sea serpent','something under the water'],spout:['the waterspout']};
/* mem remembers the last few races, so the next one is always a different one. It is the caller's to keep: this changes it in place.
   It may come from a file that anybody wrote, so a list that is none and a kind that is none are dropped */
export function drawRun(want,toys,mem,rnd=Math.random){for(const k of['bag','last'])if(!Array.isArray(mem[k]))mem[k]=[];
  mem.bag=mem.bag.filter(k=>typeof k==='string'&&Object.hasOwn(KIND,k));
  const R=rnd,any=a=>a[R()*a.length|0],shuffle=a=>{a=[...a];for(let i=a.length-1;i>0;i--){const j=R()*(i+1)|0;[a[i],a[j]]=[a[j],a[i]];}return a;};
  let kind=want;if(!KIND[kind]){if(!mem.bag.length){do mem.bag=shuffle(['silly','wild','silly','wild','both']);while(mem.kind&&mem.bag[0]===mem.kind);if(!mem.kind&&mem.bag[0]==='silly'){const i=mem.bag.indexOf('wild');[mem.bag[0],mem.bag[i]]=['wild','silly'];}}kind=mem.bag.shift();}
  const fresh=(l,n,g)=>{const s=l.map(k=>[k,R()+(mem.last.includes(k)?.45:0)]).sort((a,b)=>a[1]-b[1]).map(a=>a[0]),o=s.slice(0,n);if(!o.some(k=>g.includes(k)))o[n-1]=s.find(k=>g.includes(k));return o;};
  const arms=kind==='both'?shuffle([...fresh(SILLY,3,GUARD.silly),...fresh(WILD,3,GUARD.wild)]):fresh(kind==='silly'?SILLY:WILD,6,GUARD[kind]);
  const peril=kind==='silly'?null:any(Object.keys(PERIL).filter(k=>k!==mem.peril)),twist=R()<.7?any(Object.keys(TWIST).filter(k=>k!==mem.twist&&!(k==='moon'&&peril==='meteor')/* a blast in moon gravity keeps you up far too long */)):null;
  const a=any(W[any(arms)]),b=any(P[kind==='silly'||kind==='both'&&R()<.5?toys:peril]);
  Object.assign(mem,{kind,last:arms,peril:peril||mem.peril,twist:twist||mem.twist});
  return{kind,arms,peril,twist,toys:kind!=='wild',title:`${a} and ${b}`};}
