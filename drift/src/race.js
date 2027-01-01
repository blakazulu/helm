import{clamp,lerp,smooth,wrapA,rng,TAU}from'./util.js';
import{makeWaves}from'./looks.js';
import{wrap}from'./stunts.js';
export const LAPS=3;
export const CREW=[
  {name:'You',num:'1',base:'#eee7d6',trim:'#0a6fe8',dark:'#10141b',ink:'#10141b',chip:'#3f9bff'},
  {name:'Marlin',num:'27',base:'#b3131b',trim:'#f2efe8',dark:'#1a0d0e',ink:'#ffffff',ink2:'#b3131b',chip:'#ff4a4f'},
  {name:'Gannet',num:'8',base:'#f0b400',trim:'#17181c',dark:'#17181c',ink:'#17181c',chip:'#ffc930'},
  {name:'Otter',num:'44',base:'#0e6a57',trim:'#d9f24b',dark:'#08231e',ink:'#d9f24b',ink2:'#08231e',chip:'#2fd0a5'},
  {name:'Skua',num:'63',base:'#20232b',trim:'#ff6a13',dark:'#0c0d10',ink:'#ff6a13',chip:'#ff8a3c'},
  {name:'Pike',num:'16',base:'#5a2f9e',trim:'#f3f0fa',dark:'#1c0f33',ink:'#ffffff',ink2:'#5a2f9e',chip:'#ab7bff'}];
const VMAX=50,ACC=17,BOOST=37;
export class Race{
  constructor(W,props,spray,ev){Object.assign(this,{W,props,spray,ev});this.wv=makeWaves(W.L);this.t=0;this.best=null;this.ghost=null;this.stop=0;this.stop0=1;this.setRun(null);this.reset();}
  /* the rule of this race, if it has one */
  setRun(run){this.run=run;const k=run?.twist;this.mod={g:k==='moon'?.52:1,sea:k==='sea'?(this.W.L.night?1.45:1.8):1,tank:k==='tank',load:k==='load'?2:1,armed:k==='armed',pay:k==='pay'};this.W.U.sea.value=this.mod.sea;}
  /* the same swell the water shader draws */
  wave(x,z,b){const t=this.W.U.time.value,h=this.W.land.at(x,z),am=.1+.9*clamp(-h/2.6);let y=0;for(const w of this.wv){const s=Math.max(.5+.5*Math.sin((x*w.dx+z*w.dz)*w.w+t*w.ph),1e-4);y+=w.a*(2*Math.pow(s,w.k)-1);}y*=this.mod.sea;if(this.arms)y+=this.arms.rise(x,z,b);return y*am;}
  reset(){const C=this.W.C,R=rng(Date.now()&0xffff),mix=a=>{for(let i=a.length-1;i>0;i--){const j=R()*(i+1)|0;[a[i],a[j]]=[a[j],a[i]];}return a;},pace=mix([1.050,1.036,1.022,1.006,.990]),grid=mix([0,1,2,3,4]);/* every race has another favourite and another line-up */
    this.boats=CREW.map((c,i)=>{const slot=i?grid[i-1]:5,row=slot>>1,col=slot&1?1:-1,back=9+row*11+(slot&1)*4,p=C.at(C.M-back/C.ds,col*7.5);
      return{...c,me:!i,x:p.x,z:p.z,y:0,vx:0,vy:0,vz:0,yaw:p.yaw,yr:0,pitch:0,tilt:0,wet:true,airT:0,boost:i?.5:.45,boosting:false,drift:false,slip:0,idx:C.near(p.x,p.z,C.M-Math.round(back/C.ds)),lap:0,fin:0,laps:[],lapAt:0,st:0,th:0,br:0,sPrev:0,slam:0,rpm:0,stuck:0,
        skill:(i?pace[i-1]:1)-(this.W.L.night&&i?.004:0),lane:(R()-.5)*7,laneT:0,think:R()*2,hit:0,emit:0,tp:0,tr:0,grind:0,lift:null,noRail:0,mk:-9,chain:[]};});
    this.stop=0;for(const b of this.boats)b.frozen=false;this.me=this.boats[0];this.clock=-3.6;this.go=false;this.over=false;this.rec=[];this.recT=0;this.auto=false;this.order=[...this.boats];this.shake=0;this.said='';this.boats.forEach(b=>{b.y=this.wave(b.x,b.z);b.sPrev=b.y;b.pref={};});this.arms?.reset();this.rank();}
  total(b){return(b.lap-1)*this.W.C.M+b.idx;}
  rank(){this.order=[...this.boats].sort((a,b)=>a.fin&&b.fin?a.fin-b.fin:a.fin?-1:b.fin?1:this.total(b)-this.total(a));this.order.forEach((b,i)=>b.pos=i+1);}
  step(dt,inp){
    if(this.stop>0){this.still(dt,inp);return;}
    const was=this.clock;this.clock+=dt;if(this.clock>=0&&!this.go){this.go=true;this.ev('go');if(this.mod.armed)for(const b of this.boats)if(!b.item)b.roll=.6+Math.random()*.6;}else if(this.clock<0&&Math.ceil(-was)!==Math.ceil(-this.clock)&&Math.ceil(-this.clock)<=3)this.ev('count',Math.ceil(-this.clock));
    const n=Math.max(1,Math.ceil(dt*120)),h=dt/n;
    for(const b of this.boats){if(b.me&&!this.auto)this.input(b,inp,dt);else this.pilot(b,dt);if(!this.go)b.th=b.me?b.th:.3;if(b.stun>0){b.th=0;b.wantBoost=b.wantDrift=false;b.st*=.4;}}
    for(let k=0;k<n;k++){for(const b of this.boats)this.move(b,h);this.bump();}
    this.W.stunts.step(dt,this);for(const b of this.boats){this.track(b,dt);this.throwWater(b,dt);if(this.mod.tank&&this.go)b.boost=Math.min(1,b.boost+dt*(b.boosting?.16:.13));}
    this.pick();this.rank();this.arms?.step(dt);this.W.toys?.step(dt);this.W.perils?.step(dt);this.shake=Math.max(0,this.shake-dt*2.6);
    if(this.go&&!this.me.fin){this.recT-=dt;if(this.recT<=0){this.recT+=.05;const b=this.me;this.rec.push(b.x,b.y,b.z,b.yaw,b.pitch,b.tilt);}}
  }
  /* time stands still for everything but you: what you fire hangs in the air until it runs again */
  still(dt,inp){for(const o of this.boats)o.frozen=!o.me&&this.stop>dt;const b=this.me,n=Math.max(1,Math.ceil(dt*120)),h=dt/n;this.stop=Math.max(0,this.stop-dt);if(this.auto)this.pilot(b,dt);else this.input(b,inp,dt);if(b.stun>0)b.th=0;for(let k=0;k<n;k++){this.move(b,h);this.bump();}this.track(b,dt);this.throwWater(b,dt);this.pick();this.rank();this.arms.tend(b,dt);this.shake=Math.max(0,this.shake-dt*2.6);if(!this.stop)this.ev('unstop',b);}
  input(b,i,dt){const st=(i.right?1:0)-(i.left?1:0);b.st+=clamp(st-b.st,-dt*(st?5.5:8),dt*(st?5.5:8));b.th=i.up?1:0;b.br=i.down?1:0;b.wantDrift=!!i.drift;b.wantBoost=!!i.boost;b.trick=i.drift?{r:st,p:i.down?-1:i.up&&!st?1:0}:null;}
  pilot(b,dt){const C=this.W.C,sp=Math.hypot(b.vx,b.vz),M=C.M;b.think-=dt;
    if(b.think<0){b.think=1.2+Math.random()*2;b.laneT=(Math.random()-.5)*9;}
    for(const o of this.boats){if(o===b)continue;const dx=o.x-b.x,dz=o.z-b.z,f=dx*Math.sin(b.yaw)+dz*Math.cos(b.yaw),r=dx*-Math.cos(b.yaw)+dz*Math.sin(b.yaw);if(f>0&&f<17&&Math.abs(r)<3.4)b.laneT=clamp(b.lane-(r>=0?1:-1)*6,-13,13);}
    b.lane+=clamp(b.laneT-b.lane,-dt*7,dt*7);
    const lk=(9+sp*.60)/C.ds,i=b.idx+lk,j=((Math.round(i)%M)+M)%M,B=C.cut;let o=C.line[j]+b.lane,km=.0008,p=null;
    /* pick a side of each island, and now and then the short cut */
    for(const s of C.sides){let d=s.i-b.idx;if(d<-M/2)d+=M;if(d<-5||d>30){b.pref[s.i]=0;continue;}if(!b.pref[s.i]){const g=Math.random()<.5?-1:1,f=v=>Math.abs(s.off+v*(s.r+13))<C.w[s.i]*.76;b.pref[s.i]=f(g)?g:-g;}o=s.off+b.pref[s.i]*(s.r+12+Math.abs(b.lane)*.5);}
    if(C.wreck){const d=C.wreck.i-j;if(d<48&&d>-13)o=b.lane*(d>16?.7:.4);}
    /* a stunt ahead: some go for it, the others keep clear */
    for(const s of this.W.stunts.pads){const d=wrap(s.i-b.idx,M)*C.ds;if(d>70||d<-s.L-6||s.cl&&d>20)continue;const k=s.kind==='pipe'||(b.go?.[s.i>>3]??((b.go||={})[s.i>>3]=Math.random()<(s.o*b.lane>0?.55:.3)));const q=Object.keys(b.go).length;if(q>14)b.go={};if(k&&!s.cl)o=s.o;else if(d>-s.L&&Math.abs(o-s.o)<s.w+4)o=s.o-Math.sign(s.o||1)*(s.w+5);}
    if(B){if(b.cutLap!==b.lap&&b.idx>B.a-45&&b.idx<B.a-20){b.cutLap=b.lap;b.cut=Math.random()<.4;}if(b.idx>=B.b-2)b.cut=false;
      if(b.cut&&b.idx>B.a-20){const[c]=B.near(b.x,b.z),go=lk*C.ds-Math.max(0,(B.a-b.idx)*C.ds),n=Math.round(c+go/B.ds);if(go>0&&n<B.n){p={x:B.px[n],z:B.pz[n]};for(let q=c;q<Math.min(B.n,c+sp*1.3/B.ds);q++)km=Math.max(km,Math.abs(B.k[q])*1.12);}else if(go<=0)o=clamp(C.side(B.px[2],B.pz[2],B.a),-C.w[j]*.5,C.w[j]*.5);}}
    const cut=!!p;p=p||C.at(i,clamp(o,-C.w[j]*.76,C.w[j]*.76));const a=wrapA(Math.atan2(p.x-b.x,p.z-b.z)-b.yaw);
    let s=clamp(-a*2.9,-1,1);
    for(const k of C.hard){if(k.off)continue;const dx=k.x-b.x,dz=k.z-b.z;if(dx*dx+dz*dz>2600)continue;const f=dx*Math.sin(b.yaw)+dz*Math.cos(b.yaw),r=dx*-Math.cos(b.yaw)+dz*Math.sin(b.yaw);if(f>-2&&f<34&&Math.abs(r)<k.r+4)s=clamp(s-(r>=0?1:-1)*1.1*(1-f/40),-1,1);}
    for(const k of this.W.perils?.rk||[]){if(!k||k.hit)continue;const dx=k.x-b.x,dz=k.z-b.z,f=dx*Math.sin(b.yaw)+dz*Math.cos(b.yaw),r=dx*-Math.cos(b.yaw)+dz*Math.sin(b.yaw);if(f>-3&&f<70&&Math.abs(r)<11)s=clamp(s-(r>=0?1:-1)*.75*(1-f/90),-1,1);}
    if(b.daze>0)s=clamp(s+Math.sin(this.clock*4.3+b.skill*90)*.7,-1,1);b.st+=clamp(s-b.st,-dt*7,dt*7);
    if(!cut)for(let q=3;q<sp*1.35/C.ds;q++)km=Math.max(km,Math.abs(C.k[(b.idx+q)%M]));
    const gap=(this.total(this.me)-this.total(b))*C.ds,rub=b.me||this.auto?1:1+clamp(gap/900,-.075,.095),v=Math.min(VMAX*b.skill*rub+(b.boosting?9:0),1.02*b.skill*rub/km*(sp>30?.98:1.1));
    b.th=sp<v?1:sp<v+2?.5:0;b.br=sp>v+7?1:0;if(C.wreck){const d=C.wreck.i-b.idx;if(d>0&&d<26&&sp>30&&Math.abs(C.side(b.x,b.z,b.idx))>9+d*.5){b.br=1;b.th=0;b.wantBoost=false;}}b.wantDrift=Math.abs(a)>.42&&sp>26;if(b.fly>0){let q=0;for(let z=2;z<26;z++)q=Math.max(q,Math.abs(C.k[(b.idx+z)%M]));b.br=q>.0125||Math.abs(a)>.5?1:0;}
    if(b.boosting)b.wantBoost=b.boost>.05&&km<.009;else b.wantBoost=b.boost>.55&&km<.0045&&Math.random()<dt*.7;b.boost=Math.min(1,b.boost+dt*.035);b.cap=VMAX*b.skill*rub;
    if(sp<9&&b.stuck>.5)b.cut=false;/* missed the short cut: take the normal way */
    if(this.go&&sp<4&&!b.held){b.stuck+=dt;if(b.stuck>2.2)this.rescue(b);}else b.stuck=0;}
  rescue(b){const C=this.W.C,p=C.at(b.idx,C.line[b.idx]);Object.assign(b,{x:p.x,z:p.z,yaw:p.yaw,vx:Math.sin(p.yaw)*8,vz:Math.cos(p.yaw)*8,vy:0,yr:0,stuck:0,flip:0,cut:false,held:null,fly:0,lift:null,grind:0,tp:0,tr:0,air:null,ai:0,airT:0,y:this.wave(p.x,p.z)+.6});b.sPrev=b.y;}
  move(b,dt){if(b.held)return;const ST=this.W.stunts;if(b.lift){ST.lifting(b,dt,this);return;}const fly=b.fly>0,G=14.5*this.mod.g;
    const L=this.W.land,C=this.W.C,fx=Math.sin(b.yaw),fz=Math.cos(b.yaw),rx=-fz,rz=fx;let vF=b.vx*fx+b.vz*fz,vL=b.vx*rx+b.vz*rz;const sp=Math.hypot(b.vx,b.vz);
    const wc=this.wave(b.x,b.z,b),rp=fly?null:ST.under(b);let sl=null;const wasOn=b.deck;b.deck=null;let s=wc+smooth(6,26,sp)*.17,onR=false;
    if(rp){if(!rp.block){if(rp.h>s-.3&&b.y-rp.h<.9||wasOn===rp.p&&b.y-rp.h<.4){s=rp.h+.18;onR=true;sl=ST.slope(rp,b.yaw);b.deck=rp.p;}else if(rp.h+.18>s)s=rp.h+.18;}
      /* into the side: out again that way. Into the front: back */
      else{const o=rp.l>=0?1:-1,q=C.at(rp.i),c=-Math.cos(q.yaw)*o,n=Math.sin(q.yaw)*o,ed=rp.p.w-Math.abs(rp.l);if(rp.s<2.4&&ed>1.2&&vF>0){this.wall(b,-Math.sin(q.yaw),-Math.cos(q.yaw),.4,b.x,b.z);}else this.wall(b,c,n,Math.min(ed+.05,.5),b.x,b.z);}}
    const sv=clamp((s-b.sPrev)/dt,-13,onR?16:13);b.sPrev=s;
    const fl=Math.max(0,(s-b.y)*95+G-(b.vy-sv)*(b.vy<sv?13:7)),touch=!fly&&b.y-s<.16;
    const vy0=b.vy;if(rp?.p.stick&&!rp.block&&wasOn&&b.y-rp.h<1.6&&b.y-rp.h>.1&&rp.s<rp.p.L-(rp.p.lip||0)){b.vy-=rp.p.stick*dt;b.deck=rp.p;}b.vy+=(fly?(wc+6.6-b.y)*5-b.vy*3.4:(touch?fl:0)-G)*dt;b.y+=b.vy*dt;if(onR&&b.y<s-.12){b.y=s-.12;b.vy=Math.max(b.vy,sv);}
    const wet=!fly&&b.y-s<.32;
    if(fly)b.airT=0;else if(!wet)b.airT+=dt;else{if(b.airT>.22){const im=clamp(sv-vy0,0,16);if(im>2.5){b.slam=Math.max(b.slam,im);b.vx*=1-im*.006;b.vz*=1-im*.006;}this.ev('land',b,b.airT,im);if(b.airT>.55)b.boost=Math.min(1,b.boost+b.airT*.16);this.landed(b);}if(!touch||true)b.airT=0;}
    b.wet=wet;
    b.boosting=b.wantBoost&&b.boost>0&&this.go&&(b.boosting||b.boost>.08);if(b.boosting){b.boost=Math.max(0,b.boost-dt*.26);}
    b.drift=b.wantDrift&&sp>14&&wet&&(Math.abs(b.st)>.15||b.drift);
    if(this.go){
      const vm=(b.cap||VMAX)*(b.small>0?.87:1),ac=b.boosting?BOOST:ACC,dr=ACC/(vm*vm);
      if(wet){vF+=(b.th*(b.boosting?1:1)*ac*(vF<0?1.6:1)+(b.boosting&&!b.th?BOOST:0)-b.br*(vF>1?24:9)*(vF>-9?1:0))*dt;vF-=vF*Math.abs(vF)*dr*dt+vF*.05*dt+(b.th||b.br?0:vF*.22*dt);}
      else if(fly){vF+=((b.br?46:80)-vF)*1.5*dt;}
      else{vF+=b.boosting?9*dt:0;vF-=vF*Math.abs(vF)*dr*.3*dt;}
    }
    if(wet){const gr=b.drift?1.15:3.6,o=Math.abs(vL);vL*=Math.exp(-gr*dt);if(vF>4)vF+=(o-Math.abs(vL))*(b.drift?.62:.35);}
    if(onR&&sl){/* down the slope, and along the rail */const ac=-14.5*.62,sx=sl.up*ac,sy=sl.side*ac;if(rp.p.kind==='wall'||rp.p.kind==='pipe'){vL+=clamp(sy,-9,9)*dt;if(rp.h>2.2){b.boost=Math.min(1,b.boost+dt*.30);vF+=5*dt;b.onWall=(b.onWall||0)+dt;if(b.onWall>.45&&!b.wallSaid){b.wallSaid=1;this.ev('stunt',b,rp.p.kind==='wall'?'Wall ride':'Half-pipe','wall');}}}
      if(rp.p.kind==='flume'&&vF<46)vF+=26*dt;
      if(rp.p.rail){if(!b.grind)this.ev('stunt',b,this.W.L.night?'Chain grind':'Pipe grind','rail');b.grind+=dt;b.boost=Math.min(1,b.boost+dt*.38);vF+=(Math.max(54,vF)-vF)*2*dt;const q=C.at(rp.i);b.yaw+=wrapA(q.yaw-b.yaw)*clamp(9*dt);const mv=-rp.l*clamp(9*dt);b.x+=-C.tz[rp.i]*mv;b.z+=C.tx[rp.i]*mv;vL*=Math.exp(-9*dt);b.yr=0;b.off=Math.abs(b.st)>.9?(b.off||0)+dt:0;if(b.off>.22&&b.grind>.3){b.noRail=.9;b.vy=5.5;vL=Math.sign(b.st)*9;b.off=0;}}}
    if(!onR||!rp?.p.rail)b.grind=0;if(wet&&!onR){b.onWall=0;b.wallSaid=0;}
    if(fly)vL*=Math.exp(-2.6*dt);if(b.ice>0&&wet)vL*=Math.exp(1.2*dt);
    b.slip=sp>6?vL/sp:0;
    const tr=clamp(Math.abs(vF)/9),rate=lerp(1.5,b.drift?1.42:.98,smooth(8,48,sp))*tr*(vF<-.5?-1:1);
    if(wet)b.yr+=(-b.st*rate-b.yr)*clamp((b.drift?5:6.5)*dt);else if(fly)b.yr+=(-b.st*1.12-b.yr)*clamp(5*dt);else b.yr+=(-b.st*rate*.55-b.yr)*clamp(1.6*dt);
    this.twist(b,dt,wet||fly);if(this.go)b.yaw+=b.yr*dt;
    if(b.drift&&Math.abs(b.slip)>.10)b.boost=Math.min(1,b.boost+Math.abs(b.slip)*dt*1.15);
    b.vx=vF*fx+vL*rx;b.vz=vF*fz+vL*rz;b.x+=b.vx*dt;b.z+=b.vz*dt;
    ST.after(b,dt,this);
    /* the coast and the stacks */
    for(const[f,r]of[[3.3,0],[1.2,1.25],[1.2,-1.25],[-2.5,1.1],[-2.5,-1.1]]){const x=b.x+fx*f+rx*r,z=b.z+fz*f+rz*r,h=L.at(x,z);if(h>-.42&&b.y<h+1.3){const g=L.grad(x,z),l=Math.hypot(g[0],g[1])||1,nx=-g[0]/l,nz=-g[1]/l,ov=Math.min((h+.42)/Math.max(l,.12),1.1);this.wall(b,nx,nz,ov,x,z);}}
    for(const k of this.W.C.hard)if(!k.isle&&!k.off&&(k.x-b.x)**2+(k.z-b.z)**2<400)for(const f of[2.4,0,-2]){const x=b.x+fx*f,z=b.z+fz*f,dx=x-k.x,dz=z-k.z,d=Math.hypot(dx,dz),q=k.r*.98+1.0;if(d<q){if(k.soft&&b.y<k.r+1.5)this.W.toys.soft(b,k,dx/d,dz/d,q-d);else if(!k.soft)this.wall(b,dx/d,dz/d,q-d,x,z);}}
    for(const p of this.props.posts){const dx=b.x-p.x,dz=b.z-p.z,d=Math.hypot(dx,dz);if(d<4.1)this.wall(b,dx/d,dz/d,4.1-d,b.x,b.z);}
    /* how the boat sits */
    const sB=this.wave(b.x+fx*2.6,b.z+fz*2.6,b),sS=this.wave(b.x-fx*2.4,b.z-fz*2.4,b),sR=this.wave(b.x+rx,b.z+rz,b),sLf=this.wave(b.x-rx,b.z-rz,b);
    let pt,rt;if(wet){pt=onR?Math.atan(sl.up):Math.atan((sB-sS)/5)*.8+.030*b.th+(b.boosting?.035:0)-b.br*.05*(vF>8?1:0);rt=(onR?-Math.atan(sl.side):Math.atan((sLf-sR)/2)*.6)+b.st*smooth(6,34,sp)*(b.drift?.30:.20);}
    else{pt=clamp(Math.atan2(b.vy,Math.max(sp,8))*.75+.03,-.4,.4);rt=b.st*(fly?.62:.10);}
    b.pitch+=(pt-b.pitch)*clamp((wet?11:2.6)*dt);b.tilt+=(rt-b.tilt)*clamp((wet?7:2)*dt);
    b.rpm+=((b.th*(wet?.45+.55*clamp(sp/55):1.12)+(b.boosting?.22:0)+.06)-b.rpm)*clamp(6*dt);b.hit=Math.max(0,b.hit-dt);
  }
  /* turning over in the air: Space with left or right rolls, with up or down flips. Let go and the boat comes round by itself.
     Space is the drift too: one that goes on over a wave is no trick. can: off a stunt, or Space went down in the air */
  twist(b,dt,down){if(down){b.can=!!b.deck;b.held0=!!b.trick;return;}if(!b.trick)b.held0=false;else if(!b.held0)b.can=true;if(b.stun>0)return;const W=TAU/.82;if(!b.me||this.auto){if(b.airT>.15&&b.airT<.15+dt*1.5&&b.vy>5.5&&Math.random()<.5)b.ai=Math.random()<.5?1:-1;if(b.ai){b.tr+=b.ai*W*dt;if(Math.abs(b.tr)>=TAU){b.tr=0;b.ai=0;b.air=['Barrel roll'];}}return;}
    if(b.airT<.1)return;const t=b.can?b.trick:null;let a=0;if(t?.r){b.tr+=t.r*W*dt;a=1;}else if(t?.p){b.tp+=t.p*W*dt;a=2;}
    for(const k of['tr','tp']){if(a===(k==='tr'?1:2)){while(Math.abs(b[k])>=TAU){const s=Math.sign(b[k]);b[k]-=s*TAU;(b.air||=[]).push(k==='tr'?'Barrel roll':s>0?'Front flip':'Backflip');this.ev('trick',b,b.air);}continue;}if(!b[k])continue;const s=Math.sign(b[k]),far=Math.abs(b[k])>Math.PI;b[k]+=(far?s:-s)*W*.9*dt;if(far&&Math.abs(b[k])>=TAU){b[k]=0;(b.air||=[]).push(k==='tr'?'Barrel roll':s>0?'Front flip':'Backflip');this.ev('trick',b,b.air);}else if(!far&&Math.sign(b[k])!==s)b[k]=0;}}
  landed(b){const u=v=>Math.abs(wrapA(v)),bad=Math.max(u(b.tr),u(b.tp)),n=b.air?.length||0;if(b.me&&bad>1.15){b.vx*=.55;b.vz*=.55;b.slam=Math.max(b.slam,9);b.stun=Math.max(b.stun,.35);this.ev('badland',b);}else if(n){b.boost=Math.min(1,b.boost+.28*n);this.ev('clean',b,b.air);}b.tr=b.tp=0;b.ai=0;b.air=null;}
  wall(b,nx,nz,ov,x,z){b.x+=nx*ov;b.z+=nz*ov;const vn=b.vx*nx+b.vz*nz;if(vn<0){b.vx-=1.38*vn*nx;b.vz-=1.38*vn*nz;const k=1-clamp(-vn/90,0,.22);b.vx*=k;b.vz*=k;
      /* turn the bow away from the rock, so a graze is never a stop */
      const a=wrapA(Math.atan2(b.vx,b.vz)-b.yaw);if(Math.abs(a)<1.7)b.yaw+=a*clamp(-vn*.012,0,.18);
      if(!b.hit&&-vn>2.5){b.hit=.25;this.ev('wall',b,-vn,x,z);}}}
  bump(){const B=this.boats;for(let i=0;i<B.length;i++)for(let j=i+1;j<B.length;j++){const a=B[i],b=B[j];if((a.x-b.x)**2+(a.z-b.z)**2>64||Math.abs(a.y-b.y)>1.6)continue;
      for(const f of[1.7,-1.5])for(const g of[1.7,-1.5]){const dx=a.x+Math.sin(a.yaw)*f-b.x-Math.sin(b.yaw)*g,dz=a.z+Math.cos(a.yaw)*f-b.z-Math.cos(b.yaw)*g,d=Math.hypot(dx,dz);if(d>2.7||d<.01)continue;const nx=dx/d,nz=dz/d,o=(2.7-d)*.5;a.x+=nx*o;a.z+=nz*o;b.x-=nx*o;b.z-=nz*o;const v=(a.vx-b.vx)*nx+(a.vz-b.vz)*nz;if(v<0){const q=-v*.72;a.vx+=nx*q;a.vz+=nz*q;b.vx-=nx*q;b.vz-=nz*q;if(v<-1.5&&(a.small>0)!==(b.small>0)){const[t,o]=a.small>0?[a,b]:[b,a];this.arms.hit(t,o,'bonk');}if((a.me||b.me)&&-v>2&&!a.hit){a.hit=.25;this.ev('bump',a,-v,b);}}}}}
  track(b,dt){const C=this.W.C,o=b.idx,M=C.M,B=C.cut;let on=false;
    /* in the short cut, progress runs from where it leaves the course to where it comes back */
    if(B&&o>=B.a-6&&o<=B.b+6){const[j,d]=B.near(b.x,b.z),q=Math.round(lerp(B.a,B.b,j/(B.n-1))),n=C.near(b.x,b.z,q,60);on=d<B.w+6&&Math.hypot(b.x-C.px[n],b.z-C.pz[n])>C.w[n]*.9;if(on)b.idx=q;}
    if(!on)b.idx=C.near(b.x,b.z,o,b.inCut?60:14);b.inCut=on;
    const out=!on&&Math.hypot(b.x-C.px[b.idx],b.z-C.pz[b.idx])>C.w[b.idx]+24;const od=out?Math.hypot(b.x-C.px[b.idx],b.z-C.pz[b.idx]):0,home=out&&od<(b.od||0)-dt*8;b.od=od;/* on the way back counts slower */b.away=out&&!b.held?(b.away||0)+dt*(home?.35:1):0;if(b.away>3){b.away=0;this.rescue(b);this.ev('back',b);}
    if(o>M*.75&&b.idx<M*.25){b.lap++;if(b.lap>1&&this.go&&!b.fin){const t=this.clock-b.lapAt;b.laps.push(t);b.lapAt=this.clock;if(b.lap>LAPS){b.fin=this.clock;}
        if(b.me){const nb=this.best==null||t<this.best;if(nb){this.best=t;this.ghost=this.rec;}this.rec=[];this.ev(b.fin?'finish':'lap',b,t,nb);if(b.fin){this.auto=true;b.skill=.8;}}}else if(b.lap===1&&b.me)this.rec0=0;}
    else if(o<M*.25&&b.idx>M*.75)b.lap--;
    if(b.me){const a=Math.abs(wrapA(Math.atan2(C.tx[b.idx],C.tz[b.idx])-b.yaw)),sp=Math.hypot(b.vx,b.vz);b.wrong=a>2&&sp>5?(b.wrong||0)+dt:0;}}
  throwWater(b,dt){const S=this.spray,c=this.W.cam.position,d2=(b.x-c.x)**2+(b.z-c.z)**2;if(d2>160*160)return;const sp=Math.hypot(b.vx,b.vz),fx=Math.sin(b.yaw),fz=Math.cos(b.yaw),rx=-fz,rz=fx,R=Math.random,q=this.W.G.spray*(b.me?1:d2<3600?.6:.28);
    if(b.slam>2.5){const n=Math.min(260,b.slam*24)*q|0;for(let i=0;i<n;i++){const s=R()<.5?-1:1,o=1+R()*.6,f=(R()-.35)*5,u=3+R()*b.slam*.9,l=2.5+R()*b.slam*.55;S.add(b.x+fx*f+rx*s*o,b.y-.1,b.z+fz*f+rz*s*o,b.vx*.45+rx*s*l+(R()-.5)*2,u,b.vz*.45+rz*s*l+(R()-.5)*2,.7+R()*.8,.03+R()*.055,0);}for(let i=0;i<14*q;i++)S.add(b.x+(R()-.5)*4,b.y+.2,b.z+(R()-.5)*4,b.vx*.3+(R()-.5)*7,2+R()*3,b.vz*.3+(R()-.5)*7,1+R()*.8,.8+R()*.7,1,.8);if(b.me)this.shake=Math.min(1,this.shake+b.slam*.075);}
    if(b.deck){if(b.grind>0||b.hit>0)for(let i=0;i<(b.me?5:2);i++)S.add(b.x-fx*(R()*3)+(R()-.5),b.y-.1,b.z-fz*(R()*3)+(R()-.5),-b.vx*.05+(R()-.5)*9,1+R()*5,-b.vz*.05+(R()-.5)*9,.35+R()*.4,.05+R()*.05,2);else if(R()<.5)S.add(b.x-fx*3+rx*(R()-.5)*2,b.y,b.z-fz*3+rz*(R()-.5)*2,b.vx*.3,1+R()*2,b.vz*.3,.4+R()*.4,.04,0,.7);return;}
    if(!b.wet||sp<6)return;const k=smooth(6,46,sp),tn=b.st*smooth(10,40,sp);b.emit+=dt*(90+k*980+Math.abs(b.slip)*1100)*q;
    while(b.emit>1){b.emit--;const r=R();
      if(r<.58){const s=R()<.5+tn*.34?-1:1,side=s*(1.2+R()*.25),f=1.9-R()*3.6,o=(2.2+R()*4.2)*k*(1+Math.abs(tn)*.7),u=(1.4+R()*3.6)*k*(1+Math.abs(tn)*.8);S.add(b.x+fx*f+rx*side,b.y+.02,b.z+fz*f+rz*side,b.vx*.52+rx*s*o,u,b.vz*.52+rz*s*o,.45+R()*.6,.018+R()*.034,0,.9);}
      else if(r<.95){const a=(R()-.5)*1.1,u=(3+R()*5.4)*k*(b.boosting?1.35:1);S.add(b.x-fx*3+rx*a,b.y+.02,b.z-fz*3+rz*a,b.vx*.40+rx*a*2.4+(R()-.5)*1.4,u,b.vz*.40+rz*a*2.4+(R()-.5)*1.4,.6+R()*.75,.02+R()*.042,0,.9);}
      else S.add(b.x-fx*(2.6+R()*2)+rx*(R()-.5)*2.4,b.y+.25,b.z-fz*(2.6+R()*2)+rz*(R()-.5)*2.4,b.vx*.28+(R()-.5)*2.4,1.1+R()*2.2,b.vz*.28+(R()-.5)*2.4,.9+R()*.9,.42+R()*.6,1,.75);}
  }
  pick(){const b=this.me;for(const l of this.props.lights){if(l.off>0)continue;for(const o of this.boats){if((l.x-o.x)**2+(l.z-o.z)**2<9.6&&Math.abs(l.y-o.y)<3){l.off=9;l.sc=0;o.boost=Math.min(1,o.boost+.25);if(o===b)this.ev('light',l);for(let i=0;i<26;i++){const a=i/26*TAU;this.spray.add(l.x,l.y,l.z,o.vx*.6+Math.cos(a)*7,1+Math.random()*5,o.vz*.6+Math.sin(a)*7,.7,.13,2);}break;}}}
    for(const y of this.props.buoys)for(const o of this.boats){const dx=y.x-o.x,dz=y.z-o.z,d=dx*dx+dz*dz;if(d<4.6){const l=Math.sqrt(d)||1,sp=Math.hypot(o.vx,o.vz);y.vx+=dx/l*sp*.32;y.vz+=dz/l*sp*.32;y.x=o.x+dx/l*2.2;y.z=o.z+dz/l*2.2;if(!o.hit){o.hit=.2;o.vx*=.965;o.vz*=.965;if(o===b)this.ev('buoy',sp);}}}}
  ghostAt(t){const g=this.ghost;if(!g||t<0)return null;const f=t/.05,i=f|0;if((i+2)*6>g.length)return null;const k=f-i,o=i*6,p=[];for(let j=0;j<6;j++){const a=g[o+j],b=g[o+6+j];p.push(j===3?a+wrapA(b-a)*k:lerp(a,b,k));}return p;}
}
