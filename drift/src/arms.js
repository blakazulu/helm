import*as T from'three';
import{mergeGeometries}from'three/examples/jsm/utils/BufferGeometryUtils.js';
import{lit}from'./land.js';
import{model}from'./models.js';
import{shiny}from'./toys.js';
import{Wild}from'./wild.js';
import{isWild}from'./runs.js';
import{ARMS,ODDS,HIT,FOES,HEAVY,SAY,POW,pickOf}from'./arms-list.js';
import{clamp,lerp,smooth,wrapA,rng,TAU}from'./util.js';
const MAXS=20,MAXM=14,tex=f=>{const c=document.createElement('canvas');c.width=c.height=256;f(c.getContext('2d'));const t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;t.anisotropy=8;return t;};
export class Arms{
  constructor(W,race){this.W=W;this.R=race;const{C}=W,g=this.g=new T.Group(),nl=W.L.night;this.m=new T.Matrix4();this.q=new T.Quaternion();this.q2=new T.Quaternion();this.e=new T.Euler();this.v=new T.Vector3();this.s=new T.Vector3();
    /* crates: rows across the course, and one in the short cut */
    this.crates=[];const put=(p,i)=>this.crates.push({x:p.x,z:p.z,y:0,i,off:0,sc:1});
    for(let k=0,n=Math.round(C.len/430);k<n;k++){let i=Math.round((k+.30)/n*C.M);for(let t=0;t<12&&(W.props.ramps.some(r=>Math.abs(r.i-i)<9)||!C.open(C.px[i],C.pz[i],12));t++)i=(i+4)%C.M;const c=clamp(C.line[i]*.5,-C.w[i]*.3,C.w[i]*.3),sp=C.w[i]>32?8:6.2;for(let j=-1.5;j<2;j++){const o=c+j*sp,p=C.at(i,o);if(Math.abs(o)<C.w[i]*.78&&C.open(p.x,p.z,4))put(p,i);}}
    if(C.cut){const B=C.cut,j=B.n>>1;put({x:B.px[j],z:B.pz[j]},Math.round((B.a+B.b)/2));}
    const face=tex(x=>{x.fillStyle='#e8ecef';x.fillRect(0,0,256,256);x.fillStyle='#11181f';x.fillRect(16,16,224,224);x.fillStyle='#e8ecef';x.font='italic 700 210px "Barlow Condensed",Impact,sans-serif';x.textAlign='center';x.textBaseline='middle';x.fillText('?',122,140);x.fillStyle='#19c3b2';for(const[a,b]of[[0,0],[1,0],[0,1],[1,1]]){x.save();x.translate(a*256,b*256);x.scale(a?-1:1,b?-1:1);x.beginPath();x.moveTo(0,0);x.lineTo(74,0);x.lineTo(0,74);x.fill();x.restore();}});
    const inst=(ge,mat,n)=>{const m=new T.InstancedMesh(ge,mat,n);m.frustumCulled=false;m.castShadow=true;g.add(m);return m;};
    this.cm=inst(new T.BoxGeometry(1.9,1.9,1.9),lit(new T.MeshPhysicalMaterial({map:face,roughness:.4,clearcoat:.7,emissiveMap:face,emissive:0xffffff,emissiveIntensity:nl?.75:.28}),W,'crate'),this.crates.length);
    const col=(ge,c)=>{const n=ge.attributes.position.count,a=new Float32Array(n*3);for(let i=0;i<n;i++)a.set(c,i*3);ge.setAttribute('color',new T.BufferAttribute(a,3));return ge.index?ge.toNonIndexed():ge;},metal=k=>lit(new T.MeshStandardMaterial({color:0xffffff,vertexColors:true,roughness:.42,metalness:.45}),W,k);
    const body=(r,l,tip,dark)=>{const p=[col(new T.CylinderGeometry(r,r,l,18),dark),col(new T.SphereGeometry(r,18,10,0,TAU,0,Math.PI/2).scale(1,2.1,1).translate(0,l/2,0),tip),col(new T.ConeGeometry(r,l*.24,18).rotateX(Math.PI).translate(0,-l*.62,0),dark)];for(let i=0;i<4;i++)p.push(col(new T.BoxGeometry(.05,l*.24,r*2).translate(0,-l*.45,r*1.3).rotateY(i*TAU/4),tip));return mergeGeometries(p).rotateX(Math.PI/2);};
    this.rm=inst(body(.20,1.5,[.75,.03,.05],[.80,.78,.70]),metal('rocket'),MAXS);const sh=(k,o)=>shiny(W,'arm-'+k,o);
    this.tm=inst(model('shark'),sh('shark',{roughness:.3}),6);this.mm=inst(model('bad'),sh('bad'),MAXM);this.gm=inst(model('gull'),sh('gull',{roughness:.7,clearcoat:0}),24);this.wm=inst(model('wing'),sh('wing',{roughness:.8,clearcoat:0,side:T.DoubleSide}),48);this.lm=inst(model('lure'),sh('lure'),6);this.pm=inst(model('pole'),sh('pole'),3);
    const one=(k,o)=>{const a=new T.Mesh(model(k),sh(k,o));a.castShadow=true;a.visible=false;a.rotation.order='YXZ';g.add(a);return a;};this.wh=[one('whale',{roughness:.25}),one('whale',{roughness:.25})];this.rg=[0,1,2,3,4,5].map(()=>one('flamingo'));this.hv={};for(const k in HEAVY)this.hv[k]=[one(k,{side:T.DoubleSide,roughness:k==='cow'?.75:.18}),one(k,{side:T.DoubleSide,roughness:k==='cow'?.75:.18})];
    /* where something heavy will land */
    this.tg=[0,1].map(()=>{const a=new T.Mesh(new T.PlaneGeometry(1,1).rotateX(-Math.PI/2),new T.ShaderMaterial({transparent:true,depthWrite:false,uniforms:{k:{value:0},n:{value:nl?1:2.2}},vertexShader:'varying vec2 u;void main(){u=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',fragmentShader:'varying vec2 u;uniform float k,n;void main(){float r=length(u);if(r>1.)discard;float sh=(1.-smoothstep(.2+k*.45,.35+k*.6,r))*(.25+k*.6),e=smoothstep(.80,.84,r)*(1.-smoothstep(.95,.99,r))*step(.5,fract(atan(u.y,u.x)*1.2732+k*3.));gl_FragColor=vec4(vec3(1.,.09,.03)*n*e,max(sh,e));}'}));a.layers.set(1);a.renderOrder=4;a.visible=false;g.add(a);return a;});
    /* glows for crates, shots and mines */
    this.hn=this.crates.length+MAXS*2+MAXM+48;const hg=new T.PlaneGeometry(1,1),hc=this.hc=new T.InstancedBufferAttribute(new Float32Array(this.hn*3),3);hg.setAttribute('hc',hc);
    this.hm=new T.InstancedMesh(hg,new T.ShaderMaterial({transparent:true,depthWrite:false,blending:T.AdditiveBlending,vertexShader:'attribute vec3 hc;varying vec2 u;varying vec3 c;void main(){u=uv*2.-1.;c=hc;vec4 p=viewMatrix*instanceMatrix*vec4(0.,0.,0.,1.);p.xy+=position.xy*length(instanceMatrix[0].xyz);gl_Position=projectionMatrix*p;}',fragmentShader:'varying vec2 u;varying vec3 c;void main(){float a=pow(max(1.-length(u),0.),2.8);gl_FragColor=vec4(c*a,1.);}'}),this.hn);this.hm.frustumCulled=false;this.hm.layers.set(1);this.hm.renderOrder=6;g.add(this.hm);
    /* soap bubbles: a thin skin with all the colors in it */
    this.dome=[];const dm=()=>new T.ShaderMaterial({transparent:true,depthWrite:false,blending:T.AdditiveBlending,uniforms:{k:{value:nl?.42:.62},time:W.U.time,tNoise:W.U.tNoise},vertexShader:'uniform float time;varying vec3 n,v,p;void main(){p=position;vec3 q0=position*(1.+.018*sin(time*7.+position.y*3.)+.016*sin(time*5.3+position.x*3.));n=normalMatrix*normal;vec4 q=modelViewMatrix*vec4(q0,1.);v=-q.xyz;gl_Position=projectionMatrix*q;}',fragmentShader:'uniform float k,time;uniform sampler2D tNoise;varying vec3 n,v,p;void main(){vec3 N=normalize(n);float f=1.-abs(dot(N,normalize(v)));float w=texture2D(tNoise,p.xz*.10+vec2(time*.05,p.y*.16)).r;vec3 c=.5+.5*cos(6.283*(f*1.5+w*1.6+vec3(0.,.33,.67)));float s=smoothstep(.95,.99,dot(N,normalize(vec3(-.45,.62,.64))));gl_FragColor=vec4((c*(pow(f,2.)*1.6+.07)+s*3.)*k,1.);}'});
    for(let i=0;i<14;i++){const d=new T.Mesh(new T.SphereGeometry(1,40,26),dm());d.layers.set(1);d.visible=false;d.renderOrder=6;g.add(d);this.dome.push(d);}
    /* fishing lines */
    this.ls=[0,1,2].map(()=>{const m=new T.Mesh(new T.BufferGeometry(),new T.MeshBasicMaterial({color:new T.Color(1.3,1.3,1.2),side:T.DoubleSide}));m.geometry.setAttribute('position',new T.BufferAttribute(new Float32Array(17*2*3),3));const I=[];for(let i=0;i<16;i++)I.push(i*2,i*2+1,i*2+2,i*2+1,i*2+3,i*2+2);m.geometry.setIndex(I);m.frustumCulled=false;m.visible=false;m.layers.set(1);g.add(m);return m;});
    this.lamp=new T.PointLight(0xffa050,0,110,1.5);g.add(this.lamp);
    /* black crates with gold corners hold the serious weapons */
    const face2=tex(x=>{x.fillStyle='#ffb21e';x.fillRect(0,0,256,256);x.fillStyle='#0b0d11';x.fillRect(16,16,224,224);x.fillStyle='#ffb21e';x.font='italic 700 210px "Barlow Condensed",Impact,sans-serif';x.textAlign='center';x.textBaseline='middle';x.fillText('?',122,140);for(const[a,b]of[[0,0],[1,0],[0,1],[1,1]]){x.save();x.translate(a*256,b*256);x.scale(a?-1:1,b?-1:1);x.beginPath();x.moveTo(0,0);x.lineTo(84,0);x.lineTo(0,84);x.fill();x.restore();}});
    this.cw=inst(new T.BoxGeometry(1.9,1.9,1.9),lit(new T.MeshPhysicalMaterial({map:face2,roughness:.25,metalness:.3,clearcoat:1,emissiveMap:face2,emissive:0xffffff,emissiveIntensity:nl?.9:.55}),W,'crate2'),this.crates.length);
    this.wild=new Wild(W,this);g.add(this.wild.g);this.setRun(null);this.reset();}
  /* which weapons this race has, and which crate holds which kind */
  setRun(run){this.run=run;this.crates.forEach((c,i)=>c.wild=run?.kind==='wild'||run?.kind==='both'&&i%2===0);}
  glow(...a){this.halo?.(...a);}
  shine(x,y,z,p,c=[1,.5,.16]){this.boom=Math.max(this.boom,p);this.W.U.boom.value.set(x,y,z,1);this.W.U.boomC.value.setRGB(...c);this.lamp.color.setRGB(...c);this.lamp.position.set(x,y+1,z);}
  reset(){this.shots=[];this.mines=[];this.pulses=[];this.drops=[];this.whales=[];this.flocks=[];this.boom=0;this.calm=7;this.alarm=null;this.above='';this.tally=null;this.wild?.reset();this.W.words?.clear();this.W.toys?.reset();for(const c of this.crates){c.off=0;c.sc=1;}for(const p of this.W.U.pulse.value)p.set(0,0,0,0);this.W.U.boom.value.set(0,0,0,0);
    for(const b of this.R.boats||[])Object.assign(b,{item:null,n:0,roll:0,shield:0,stun:0,safe:0,flip:0,hits:0,taken:0,wait:0,flat:0,sq:0,bub:0,small:0,sz:1,daze:0,rod:null,pf:0,burn:0,zap:0,ice:0,fly:0,mirror:0,mf:0,held:null,punts:0,by:{}});}
  rise(x,z,b){let y=0;for(const p of this.pulses){if(p.own===b)continue;const e=(Math.hypot(x-p.x,z-p.z)-p.r)/6.5;if(e>-3&&e<3)y+=p.now*Math.exp(-e*e);}const U=this.W.U;for(const v of U.vort.value)if(v.w>0){const w=v.z*.46;y-=v.w*Math.exp(-((x-v.x)**2+(z-v.y)**2)/(w*w));}if(U.surfA.value>0){const s=U.surf.value,dx=x-s.x,dz=z-s.y,f=dx*s.z+dz*s.w,l=(dx*s.w-dz*s.z)/40,e=f/(f>0?6.5:15);y+=U.surfA.value*Math.exp(-e*e-l*l*l*l);}return y;}
  pulse(x,z,amp,v,life,own){if(this.pulses.length>3)this.pulses.shift();this.pulses.push({x,z,amp,now:amp,v,life,t:0,r:own?7:1,own,got:new Set()});}
  roll(b){const o=ODDS[b.pos===1?0:b.pos<4?1:2];let l=(this.run?.arms||Object.keys(ARMS)).filter(k=>b.me||k!=='stop');if(this.run?.kind==='both'&&b.box!=null){const q=l.filter(k=>isWild(k)===b.box);if(q.length)l=q;}
    /* never the same thing three times in a row */if(l.length>2&&b.had?.[0]===b.had?.[1])l=l.filter(k=>k!==b.had?.[0]);const w=l.map(k=>o[k]??.3);let r=Math.random()*w.reduce((a,c)=>a+c,0),k=l[0];for(let i=0;i<l.length;i++){r-=w[i];if(r<=0){k=l[i];break;}}b.had=[k,b.had?.[0]];return k;}
  /* fire what the boat holds; ducks go behind, everything else ahead */
  use(b){if(!b.item||b.stun>0||b.fin||!this.R.go)return false;const k=b.item,fx=Math.sin(b.yaw),fz=Math.cos(b.yaw),sp=Math.hypot(b.vx,b.vz),C=this.W.C,up=()=>{const i=this.R.order.indexOf(b);return[...this.R.order.slice(0,i)].reverse().find(o=>!o.fin);};let what='';
    if(isWild(k)){if(!this.wild.use(b,k))return false;}
    else if(k==='rocket'){if(this.shots.length>=MAXS)return false;const s=b.n%2?1:-1;this.shots.push({k,x:b.x+fx*4.4-fz*s*1.2,y:b.y+1.1,z:b.z+fz*4.4+fx*s*1.2,yaw:b.yaw,v:Math.max(sp,22)+66,own:b,t:0,life:1.9,aim:this.ahead(b,.24,150)});}
    else if(k==='bubble')this.shots.push({k,x:b.x+fx*6,y:b.y+1.4,z:b.z+fz*6,yaw:b.yaw,v:Math.max(sp,20)+34,own:b,t:0,life:2.8,aim:this.ahead(b,.34,130)});
    else if(k==='torp')this.shots.push({k,x:b.x+fx*5,y:b.y,z:b.z+fz*5,yaw:b.yaw,v:76,own:b,t:0,life:9,aim:up()||this.ahead(b,.6,200),idx:b.idx});
    else if(k==='mine'){if(this.mines.length>=MAXM)this.mines.shift();this.mines.push({x:b.x-fx*5.4,z:b.z-fz*5.4,y:0,own:b,t:0,yaw:b.yaw+Math.PI});}
    else if(k==='shield')b.shield=9;
    else if(k==='wave'){const l=this.W.land,s=[1,-1].sort(()=>Math.random()-.5).find(s=>l.at(b.x-fz*s*9+fx*50,b.z+fx*s*9+fz*50)<-2&&C.open(b.x-fz*s*9+fx*50,b.z+fx*s*9+fz*50,5))||0;if(this.whales.length>1)return false;this.whales.push({x:b.x-fz*s*9+fx*17,z:b.z+fx*s*9+fz*17,yaw:b.yaw,v:sp*.94,t:0,own:b});}
    else if(k==='gull'){const o=up()||this.ahead(b,3.2,200);if(!o)return false;this.flocks.push({b:o,own:b,t:0,x:b.x,y:b.y+3,z:b.z,on:0});}
    else if(k==='rod'){const o=this.ahead(b,.75,135)||(up()&&Math.hypot(up().x-b.x,up().z-b.z)<150?up():null);if(!o||o.safe>0)return false;if(o.shield>0){this.hit(o,b,'rod');}else{b.rod={o,t:2.8};o.daze=Math.max(o.daze,.4);this.W.words.add(o.x,o.y+3,o.z,'Hooked!',{on:o});}}
    else if(k==='small'){const i=this.R.order.indexOf(b),l=(i?this.R.order.slice(0,i):this.R.boats).filter(o=>o!==b&&!o.fin);if(!l.length)return false;for(const o of l)this.hit(o,b,'small');}
    else if(k==='drop'){const o=this.R.order.find(o=>o!==b&&!o.fin);if(!o||this.drops.length>1)return false;const free=Object.keys(HEAVY).filter(h=>!this.drops.some(d=>d.h===h));what=pickOf(free);this.drops.push({h:what,b:o,own:b,t:0,x:o.x,z:o.z,rx:Math.random()*6,r:Math.random()*6});}
    b.n--;this.R.ev('fire',b,k,what);if(b.n<=0)b.item=null;return true;}
  ahead(b,cone,far){let best=null,bd=far;for(const o of this.R.boats){if(o===b||o.fin)continue;const d=Math.hypot(o.x-b.x,o.z-b.z);if(d<bd&&Math.abs(wrapA(Math.atan2(o.x-b.x,o.z-b.z)-b.yaw))<cone){bd=d;best=o;}}return best;}
  hit(b,by,k,what,back){if(b.safe>0||b.fin||b.fly>0)return false;const W=this.W;if(b.mirror>0){b.safe=.45;b.mf=1;if(by&&by!==b&&!back){this.wild.ray(b,by);this.hit(by,b,k,what,true);}this.R.ev('mirror',b,by,k);return false;}if(b.shield>0){b.shield=0;b.safe=.9;b.pf=1.3;b.sq=.3;this.R.ev('block',b,by,k);W.words.add(b.x,b.y+3,b.z,'Boing!',{on:b});for(let i=0;i<40;i++){const a=i/40*TAU;W.spray.add(b.x+Math.cos(a)*3,b.y+1,b.z+Math.sin(a)*3,b.vx+Math.cos(a)*12,2+Math.random()*7,b.vz+Math.sin(a)*12,.6,.12,3.3);}return false;}
    const h=HIT[k],s=what||k;b.vx*=h.slow;b.vz*=h.slow;if(h.up){b.vy=Math.max(b.vy,h.up);b.y+=.25;}b.stun=h.stun;b.safe=k==='gull'||k==='small'?1.5:h.stun+4;b.boosting=false;b.boost=Math.min(1,b.boost+.18);b.cut=b.cut&&h.stun<.7;if(h.flip){b.flip=TAU*(Math.random()<.5?-1:1);b.flip0=Math.abs(b.flip);}if(h.spin)b.yr+=(Math.random()<.5?-1:1)*h.spin;
    if(h.flat){b.flat=h.flat;b.vy=Math.min(b.vy,-2);}if(h.bub)b.bub=h.bub;if(h.small)b.small=h.small;if(h.daze)b.daze=h.daze;if(h.burn)b.burn=h.burn;if(h.zap)b.zap=h.zap;if(h.ice)b.ice=h.ice;b.rod=null;
    if(k==='gull'&&by&&b.item){if(!by.item&&!by.roll){by.item=b.item;by.n=b.n;by.wait=1;this.R.ev('steal',b,by,b.item);}b.item=null;b.n=0;}
    if(this.R.mod.pay&&!b.item&&!b.roll)b.roll=.9;
    b.taken++;b.by[s]=(b.by[s]||0)+1;if(by&&by!==b)by.hits++;{const p=POW[s]??POW[k];if(p&&this.run?.kind!=='wild')W.words.add(b.x,b.y+2.6,b.z,p,{on:b});}if(!b.me&&(SAY[s]||SAY[k])&&this.run?.kind!=='wild')W.words.add(b.x,b.y+3,b.z,pickOf(SAY[s]||SAY[k]),{on:b,say:1,wait:.75});this.R.ev('hit',b,by,k,what);return true;}
  blast(x,y,z,size=1,type=4){const fw=type==='fw';const S=this.W.spray,R=Math.random,c=this.W.cam.position,d=Math.hypot(x-c.x,z-c.z);this.boom=Math.max(this.boom,type===0?0:size);this.W.U.boom.value.set(x,y+1.5,z,1);this.W.U.boomC.value.setRGB(1,.5,.16);this.lamp.color.setRGB(1,.36,.08);this.lamp.position.set(x,y+2.5,z);this.pulse(x,z,.55*size,26,1.6,null);this.R.ev('boom',null,d,size,type);if(d>420)return;
    const q=Math.min(1,this.W.G.spray)*(d>200?.4:1);if(fw)for(let i=0;i<240*q;i++){const a=R()*TAU,p=Math.acos(2*R()-1),u=15+R()*9;S.add(x,y+2.4,z,Math.sin(p)*Math.cos(a)*u,Math.cos(p)*u+5,Math.sin(p)*Math.sin(a)*u,.7+R()*.8,.13+R()*.12,3.3);}
    if(type!==0)for(let i=0;i<46*size*q*(fw?.4:1);i++){const a=R()*TAU,u=R()*9*size;S.add(x+Math.cos(a)*.8,y+R()*1.4,z+Math.sin(a)*.8,Math.cos(a)*u,3+R()*10*size,Math.sin(a)*u,.35+R()*.5,(.8+R()*1.3)*size,4,.9);}
    if(type!==0)for(let i=0;i<16*size*q*(fw?.4:1);i++){const a=R()*TAU,u=R()*5;S.add(x,y+1.4,z,Math.cos(a)*u,4+R()*6,Math.sin(a)*u,1.5+R()*1.4,(1+R()*1.1)*size,6,.85);}
    if(type!==0)for(let i=0;i<60*size*q;i++){const a=R()*TAU,u=5+R()*17;S.add(x,y+.6,z,Math.cos(a)*u,3+R()*15,Math.sin(a)*u,.5+R()*.8,.06+R()*.08,fw?3.3:3);}
    /* the column of water it throws up */
    for(let i=0;i<190*size*q;i++){const a=R()*TAU,u=R()*R()*7*size;S.add(x+Math.cos(a),y-.2,z+Math.sin(a),Math.cos(a)*u,(7+R()*15)*Math.sqrt(size),Math.sin(a)*u,.9+R()*1.1,.05+R()*.09,0);}for(let i=0;i<12*q;i++)S.add(x+(R()-.5)*4,y+.5,z+(R()-.5)*4,(R()-.5)*8,3+R()*6,(R()-.5)*8,1.2+R(),1.2+R()*1.2,1,.8);}
  /* what a rival does with a weapon; you are left alone for a while after each shot at you */
  think(b,dt){if(!b.item||b.stun>0||!this.R.go)return;b.wait-=dt;if(b.wait>0)return;const me=this.R.me,P=o=>o!==me||this.calm<=0||this.R.auto,aim=(o,w)=>{if(o===me)this.calm=w;return this.use(b);},i=this.R.order.indexOf(b),up=this.R.order[i-1],near=o=>Math.hypot(o.x-b.x,o.z-b.z);let done=false;const k=b.item;
    if(k==='rocket'||k==='bubble'){const o=this.ahead(b,.16,k==='rocket'?95:70);if(o&&P(o))done=aim(o,9+Math.random()*5);}
    else if(k==='torp'){if(up&&!up.fin&&P(up))done=aim(up,14+Math.random()*7);}
    else if(k==='gull'){if(up&&!up.fin&&near(up)<150&&P(up))done=aim(up,12);}
    else if(k==='rod'){const o=this.ahead(b,.5,110);if(o&&near(o)>22&&P(o))done=aim(o,11);}
    else if(k==='small'){const l=this.R.order.slice(0,i).filter(o=>!o.fin);if(l.length>1&&(!l.includes(me)||P(me)))done=aim(l.includes(me)?me:null,15);}
    else if(k==='mine'){const o=this.R.boats.find(o=>o!==b&&near(o)<48&&Math.abs(wrapA(Math.atan2(o.x-b.x,o.z-b.z)-b.yaw))>2.5);if(o||b.wait<-9)done=this.use(b);}
    else if(k==='shield'){if(this.shots.some(s=>s.aim===b&&near(s)<70)||this.drops.some(d=>d.b===b)||b.wait<-6)done=this.use(b);}
    else if(k==='wave'){const o=this.R.boats.filter(o=>o!==b&&near(o)<46);if((o.length>1||b.wait<-5&&o.length)&&(!o.includes(me)||P(me)))done=aim(o.includes(me)?me:null,12);}
    else if(k==='drop'){const o=this.R.order.find(o=>o!==b&&!o.fin);if(o&&P(o))done=aim(o,18);}
    else if(k==='laser'){const o=this.R.order.find(o=>o!==b&&!o.fin);if(o&&P(o))done=aim(o,16);}
    else if(k==='fly'){let q=0;for(let z=0;z<40;z++)q=Math.max(q,Math.abs(this.W.C.k[(b.idx+z)%this.W.C.M]));if(q<.010||b.wait<-8)done=this.use(b);}
    else if(k==='mirror'){if(this.shots.some(s=>s.aim===b&&near(s)<70)||this.wild.beams.some(q=>q.b===b)||this.wild.wyrm?.l.includes(b)||b.wait<-6)done=this.use(b);}
    else if(k==='ice'){const o=this.R.boats.find(o=>o!==b&&near(o)<60&&Math.abs(wrapA(Math.atan2(o.x-b.x,o.z-b.z)-b.yaw))>2.4);if(o&&P(o)||b.wait<-9)done=aim(o||null,o===me?8:this.calm);}
    else if(isWild(k)){const l=this.wild.prey(b,k==='swarm'?4:3,{hole:150,bolt:170,dragon:420,surf:95,swarm:200}[k]||150,k==='dragon'||k==='surf');if(l.length&&(!l.includes(me)||P(me))||b.wait<-14)done=aim(l.includes(me)?me:null,13);}
    if(!done&&b.wait<-20)done=this.use(b)||(b.item=null,b.n=0,true);
    if(done)b.wait=k==='rocket'||k==='bubble'?.5+Math.random()*.7:1.5+Math.random()*2;}
  step(dt){const{W,R}=this,C=W.C,D=W.land;this.calm-=dt;
    for(const b of R.boats)this.tend(b,dt);
    this.wild.step(dt);
    this.stunts(dt);
    this.waves(dt);}
  /* one boat's own clocks, and the crate it runs into */
  tend(b,dt){const{W,R}=this;{b.stun=Math.max(0,b.stun-dt);b.safe=Math.max(0,b.safe-dt);b.shield=Math.max(0,b.shield-dt);b.daze=Math.max(0,b.daze-dt);b.pf=Math.max(0,b.pf-dt);this.body(b,dt);if(b.flip){const s=Math.sign(b.flip),n=Math.abs(b.flip)-dt*TAU/.95;b.flip=n>0?n*s:0;}
      if(b.roll>0){b.roll-=dt;if(b.roll<=0){b.roll=0;b.item=this.roll(b);b.n=ARMS[b.item].n*R.mod.load;b.wait=.8+Math.random()*3;R.ev('got',b,b.item);}}
      if(!b.me||R.auto)this.think(b,dt);
      if(!b.item&&!b.roll&&!b.fin)for(const c of this.crates)if(c.off<=0&&(c.x-b.x)**2+(c.z-b.z)**2<11.5&&Math.abs(c.y-b.y)<3.4){c.off=5;c.sc=0;b.box=!!c.wild;b.roll=b.me?.8:.4;R.ev('crate',b);for(let i=0;i<24;i++){const a=i/24*TAU;W.spray.add(c.x,c.y,c.z,b.vx*.6+Math.cos(a)*8,1+Math.random()*6,b.vz*.6+Math.sin(a)*8,.6,.12,c.wild?2:3.3);}break;}}}
  waves(dt){const{W,R}=this,C=W.C,D=W.land;
    /* waves that weapons throw */
    for(const p of this.pulses){p.t+=dt;p.r+=p.v*dt;p.now=p.amp*Math.max(0,1-p.t/p.life);if(p.own)for(const b of R.boats)if(b!==p.own&&!p.got.has(b)&&Math.hypot(b.x-p.x,b.z-p.z)<p.r+3){p.got.add(b);this.hit(b,p.own,'wave');}}
    this.pulses=this.pulses.filter(p=>p.t<p.life);W.U.pulse.value.forEach((v,i)=>{const p=this.pulses[i];p?v.set(p.x,p.z,p.r,p.now):v.set(0,0,0,0);});
    for(const s of this.shots){s.t+=dt;let want=s.yaw,turn=0;const a=s.aim&&!s.aim.fin?s.aim:null;
      if(s.k!=='torp'){if(a){want=Math.atan2(a.x+a.vx*.12-s.x,a.z+a.vz*.12-s.z);turn=s.k==='rocket'?1.25:1.0;if(Math.abs(wrapA(want-s.yaw))>.7)turn=0;}}
      else{s.idx=C.near(s.x,s.z,s.idx,10);const d=a?Math.hypot(a.x-s.x,a.z-s.z):1e9;turn=3;if(d<48){const l=d/s.v*.8;want=Math.atan2(a.x+a.vx*l-s.x,a.z+a.vz*l-s.z);if(d<15&&Math.abs(wrapA(want-s.yaw))>1.5)turn=0;}else{const p=C.at(s.idx+8,C.line[(s.idx+8)%C.M]);want=Math.atan2(p.x-s.x,p.z-s.z);}
        if(a===R.me&&(!this.alarm||d<this.alarm))this.alarm=d;}
      s.yaw+=clamp(wrapA(want-s.yaw),-turn*dt,turn*dt);const n=2,h=dt/n;let dead=s.t>s.life;
      for(let i=0;i<n&&!dead;i++){s.x+=Math.sin(s.yaw)*s.v*h;s.z+=Math.cos(s.yaw)*s.v*h;const w=R.wave(s.x,s.z);if(s.k==='torp')s.y=w-.45;else s.y+=(Math.max(w+1,a?a.y+.9:w+1)-s.y)*clamp(h*7);
        for(const b of R.boats){if(b===s.own&&s.t<1.2||b.fin)continue;const dx=b.x-s.x,dz=b.z-s.z;if(dx*dx+dz*dz>30||Math.abs(b.y+.6-s.y)>3)continue;const f=dx*Math.sin(b.yaw)+dz*Math.cos(b.yaw),l=dx*Math.cos(b.yaw)-dz*Math.sin(b.yaw);const wd=s.k==='bubble'?1.2:0;if(Math.abs(f)<4.3+wd&&Math.abs(l)<2.1+wd){dead=true;s.bit=1;this.hit(b,s.own,s.k);break;}}
        if(!dead&&(D.at(s.x,s.z)>s.y-.25||C.hard.some(k=>!k.isle&&!k.off&&(k.x-s.x)**2+(k.z-s.z)**2<k.r*k.r)))dead=true;
        if(!dead)for(const m of this.mines)if(m.t>.6&&(m.x-s.x)**2+(m.z-s.z)**2<20){m.dead=true;dead=true;}}
      if(dead){s.dead=true;if(s.k==='rocket')this.blast(s.x,s.y,s.z,.75,'fw');else if(s.k==='torp')this.blast(s.x,s.y+.3,s.z,.8,0);else this.pop(s.x,s.y,s.z,1.8);}
      else{const c=W.cam.position;if((s.x-c.x)**2+(s.z-c.z)**2<9e4){const fx=Math.sin(s.yaw),fz=Math.cos(s.yaw),r=Math.random;if(s.k==='rocket'){W.spray.add(s.x-fx,s.y,s.z-fz,-fx*6+(r()-.5)*2,(r()-.5)*2,-fz*6+(r()-.5)*2,.13+r()*.08,.34,4);for(let i=0;i<3;i++)W.spray.add(s.x-fx,s.y,s.z-fz,-fx*9+(r()-.5)*6,(r()-.3)*5,-fz*9+(r()-.5)*6,.4+r()*.4,.09,3.3);W.spray.add(s.x-fx*1.4,s.y,s.z-fz*1.4,(r()-.5)*2,.5+r(),(r()-.5)*2,.9+r()*.5,.34+r()*.2,6,.6);}else if(s.k==='torp')for(let i=0;i<5;i++){const o=(r()-.5)*1.4;W.spray.add(s.x-fx*2-fz*o,s.y+.2,s.z-fz*2+fx*o,fx*12-fz*o*3,1.5+r()*4,fz*12+fx*o*3,.5+r()*.5,.03+r()*.04,0);}}}}
    this.shots=this.shots.filter(s=>!s.dead);
    for(const m of this.mines){m.t+=dt;m.y=R.wave(m.x,m.z);if(m.t>.6)for(const b of R.boats){if(b===m.own&&m.t<2||b.fin)continue;if((m.x-b.x)**2+(m.z-b.z)**2<12.5&&Math.abs(m.y-b.y)<2.6){m.dead=true;this.hit(b,m.own,'mine');break;}}if(m.t>45)m.dead=true;if(m.dead)this.blast(m.x,m.y,m.z,1.15);}
    this.mines=this.mines.filter(m=>!m.dead);
    this.boom=Math.max(0,this.boom-dt*2.4);const nk=W.L.night?.22:1;W.U.boom.value.w=this.boom*this.boom*9*nk;this.lamp.intensity=this.boom*this.boom*5200*nk;}
  pop(x,y,z,r){this.R.ev('pop',null,Math.hypot(x-this.R.me.x,z-this.R.me.z));for(let i=0;i<46;i++){const a=Math.random()*TAU,p=Math.acos(2*Math.random()-1),n=[Math.sin(p)*Math.cos(a),Math.cos(p),Math.sin(p)*Math.sin(a)];this.W.spray.add(x+n[0]*r,y+n[1]*r,z+n[2]*r,n[0]*5,n[1]*5+1,n[2]*5,.35+Math.random()*.4,.07+Math.random()*.06,3.3);}}
  /* flat, tiny, or inside a bubble: what a hit does to the boat itself */
  body(b,dt){const W=this.W,sp=b.sq||0;b.flat=Math.max(0,b.flat-dt);const to=b.flat>.25?.82:0;b.sqv=(b.sqv||0)+((to-sp)*(to?420:130)-(b.sqv||0)*(to?34:7))*dt;b.sq=clamp(sp+b.sqv*dt,-.45,.88);
    if(b.small>0){b.small-=dt;if(b.small<=0){b.small=0;this.R.ev('grow',b);}}b.sz+=((b.small>0?.40:1)-b.sz)*clamp(dt*9);
    if(b.bub>0){b.bub-=dt;const y=this.R.wave(b.x,b.z)+4.6+Math.sin(b.bub*3)*.4;b.vy=clamp((y-b.y)*2.6,-4,7)+14.5*this.R.mod.g*dt;const k=Math.exp(-dt*.55);b.vx*=k;b.vz*=k;b.yr=Math.sin(b.bub*2.2)*.9;if(b.bub<=0){b.bub=0;this.pop(b.x,b.y+.8,b.z,4.4);W.words.add(b.x,b.y+2,b.z,'Pop!',{on:b});}}
    if(b.rod){const r=b.rod,o=r.o,dx=o.x-b.x,dz=o.z-b.z,d=Math.hypot(dx,dz)||1;r.t-=dt;if(r.t<=0||o.fin||d>210||b.stun>0){b.rod=null;return;}const v=Math.hypot(b.vx,b.vz),a=v<76?34:0;b.vx+=dx/d*a*dt;b.vz+=dz/d*a*dt;const k=Math.exp(-dt*.42);o.vx*=k;o.vz*=k;b.yaw+=clamp(wrapA(Math.atan2(dx,dz)-b.yaw),-1,1)*dt*1.2;if(d<10.5){b.rod=null;b.boost=Math.min(1,b.boost+.35);b.vx+=Math.sin(b.yaw)*7;b.vz+=Math.cos(b.yaw)*7;this.hit(o,b,'rod');}}}
  /* the whale, the gulls and whatever is falling from the sky */
  stunts(dt){const{W,R}=this,S=W.spray,rn=Math.random;this.alarm=null;this.above='';
    for(const w of this.whales){w.t+=dt;w.x+=Math.sin(w.yaw)*w.v*dt;w.z+=Math.cos(w.yaw)*w.v*dt;const u=w.t/1.25;w.y=-5.5+u*(1-u)*4*12.2;if(!w.up){w.up=1;}
      if(u<.35)for(let i=0;i<8;i++)S.add(w.x+(rn()-.5)*4,.2,w.z+(rn()-.5)*6,(rn()-.5)*7+Math.sin(w.yaw)*w.v*.5,5+rn()*9,(rn()-.5)*7+Math.cos(w.yaw)*w.v*.5,.8+rn()*.7,.06+rn()*.06,0);
      if(u>.80&&!w.hit){w.hit=1;const d=Math.hypot(w.x-R.me.x,w.z-R.me.z);this.pulse(w.x,w.z,3.2,78,1.2,w.own);R.ev('flop',w.own,d);W.words.add(w.x+Math.sin(w.yaw)*20,5,w.z+Math.cos(w.yaw)*20,'Splosh!',{h:3.4});for(let i=0;i<420*W.G.spray;i++){const a=rn()*TAU,v=6+rn()*16;S.add(w.x+Math.cos(a)*3,.2,w.z+Math.sin(a)*4,Math.cos(a)*v,5+rn()*16,Math.sin(a)*v,1+rn()*1.1,.06+rn()*.10,0);}for(let i=0;i<20;i++)S.add(w.x+(rn()-.5)*9,1,w.z+(rn()-.5)*9,(rn()-.5)*12,4+rn()*6,(rn()-.5)*12,1.3+rn(),2+rn()*1.6,1,.85);}
      if(u>1.05)w.dead=true;}this.whales=this.whales.filter(w=>!w.dead);
    for(const f of this.flocks){f.t+=dt;const b=f.b,dx=b.x+b.vx*.1-f.x,dz=b.z+b.vz*.1-f.z,d=Math.hypot(dx,dz)||1;if(!f.on){const v=Math.min(105*dt,d);f.x+=dx/d*v;f.z+=dz/d*v;f.y+=(b.y+4.4-f.y)*clamp(dt*4);f.yaw=Math.atan2(dx,dz);if(d<4||f.t>5){f.on=.001;if(d<14){const ok=this.hit(b,f.own,'gull');if(ok)R.ev('splat',b);}}}
      else{f.on+=dt;if(f.on<2.6){f.x=b.x;f.z=b.z;f.y=b.y+4.2;if(rn()<dt*9)S.add(b.x+(rn()-.5)*4,b.y+4,b.z+(rn()-.5)*4,b.vx,-6,b.vz,.6,.16,0);}else{f.y+=dt*(f.on-2.6)*26;f.x+=dt*20;}if(f.on>5)f.dead=true;}}this.flocks=this.flocks.filter(f=>!f.dead);
    for(const o of this.drops){o.t+=dt;const b=o.b;if(o.t<1.2){const k=.55;o.x=b.x+b.vx*k;o.z=b.z+b.vz*k;}if(b===R.me&&o.t<1.75)this.above=HEAVY[o.h];const F=.8,D=1.75;if(!o.hit){const f=clamp((o.t-F)/(D-F)),l=Math.hypot(b.vx,b.vz)||1;o.f=f;o.y=lerp(44,1,f**1.25);o.ox=b.vx/l*82*(1-f);o.oz=b.vz/l*82*(1-f);}
      if(o.t>=D&&!o.hit){o.hit=1;o.y=R.wave(o.x,o.z)+1;o.vy=9;{const a=b.yaw+(rn()<.5?-.5:.5);o.vx=Math.sin(a)*24;o.vz=Math.cos(a)*24;}let n=0;for(const q of R.boats)if(q!==o.own||q===b){if(Math.hypot(q.x-o.x,q.z-o.z)<5.8&&Math.abs(q.y-o.y)<4&&this.hit(q,o.own,'drop',o.h))n++;}this.blast(o.x,o.y,o.z,1.25,0);R.ev('thud',null,Math.hypot(o.x-R.me.x,o.z-R.me.z),o.h);if(!n){W.words.add(o.x,o.y+3,o.z,'Missed!');if(b.me)R.ev('dodge',b,null,o.h);}}
      if(o.hit){o.vy-=o.y>R.wave(o.x,o.z)-.2?14.5*dt:0;const w=R.wave(o.x,o.z);if(o.y<w)o.vy+=((o.h==='cow'?w-.1:w-.2-(o.t-D)*1.1)-o.y)*30*dt-o.vy*4*dt;o.y+=o.vy*dt;o.r+=dt*.5;const k=Math.exp(-dt*(o.y<w+.3?1.8:.2));o.vx*=k;o.vz*=k;o.x+=o.vx*dt;o.z+=o.vz*dt;}
      if(o.t>D+5)o.dead=true;}this.drops=this.drops.filter(o=>!o.dead);}

  draw(dt,t){const{W,R,m,q,e,v,s}=this;let h=0;const glow=(x,y,z,r,a,b,c)=>{m.makeScale(r,r,r).setPosition(x,y,z);this.hm.setMatrixAt(h,m);this.hc.setXYZ(h,a,b,c);h++;};this.halo=(...q)=>{if(h<this.hn)glow(...q);};
    this.crates.forEach((c,i)=>{if(c.off>0)c.off-=dt;c.sc=c.off>0?0:Math.min(1,c.sc+dt*3);const k=c.sc||1e-4;c.y=R.wave(c.x,c.z)+1.55+Math.sin(t*1.9+i)*.16;e.set(Math.sin(t*1.1+i)*.10,t*1.1+i*.4,Math.cos(t*1.3+i)*.10);this.cm.setMatrixAt(i,m.compose(v.set(c.x,c.y,c.z),q.setFromEuler(e),c.wild?s.set(1e-4,1e-4,1e-4):s.set(k,k,k)));this.cw.setMatrixAt(i,m.compose(v,q,c.wild?s.set(k,k,k):s.set(1e-4,1e-4,1e-4)));if(c.sc>0)c.wild?glow(c.x,c.y,c.z,7*k,1.5,.80,.10):glow(c.x,c.y,c.z,6.4*k,.22,.85,.82);});this.cm.instanceMatrix.needsUpdate=this.cw.instanceMatrix.needsUpdate=true;
    const me=R.me,c0=W.cam.position;let r=0,p=0,bi=0;const bub=(x,y,z,a,b2,c,yaw=0)=>{const d=this.dome[bi++];if(!d)return;d.visible=true;d.position.set(x,y,z);d.scale.set(a,b2,c);d.rotation.y=yaw;};
    for(const o of this.shots){if(o.k==='rocket'){this.rm.setMatrixAt(r++,m.compose(v.set(o.x,o.y,o.z),q.setFromEuler(e.set(0,o.yaw,t*7,'YXZ')),s.set(1,1,1)));glow(o.x-Math.sin(o.yaw),o.y,o.z-Math.cos(o.yaw),3.4,5,2.4,.7);}
      else if(o.k==='bubble'){const k=Math.min(1,o.t*4)*1.75;bub(o.x,o.y+.5,o.z,k*(1+Math.sin(t*9)*.06),k*(1-Math.sin(t*9)*.06),k,o.yaw);}
      else if(p<6){/* only the fin, until it is close enough to bite */const a=o.aim,d=a?Math.hypot(a.x-o.x,a.z-o.z):99,j=smooth(22,8,d),y=Math.sin(j*Math.PI*.72)*2.3;this.tm.setMatrixAt(p++,m.compose(v.set(o.x,o.y-.35+y,o.z),q.setFromEuler(e.set(-.10-j*.55+Math.sin(t*8)*.03,o.yaw+Math.sin(t*11)*.10,Math.sin(t*6)*.08,'YXZ')),s.set(1.25,1.25,1.25)));}}
    this.rm.count=r;this.tm.count=p;this.rm.instanceMatrix.needsUpdate=this.tm.instanceMatrix.needsUpdate=true;
    this.mines.forEach((o,i)=>{const k=Math.min(1,o.t*3)*1.35;this.mm.setMatrixAt(i,m.compose(v.set(o.x,o.y-.12,o.z),q.setFromEuler(e.set(Math.sin(t*2.1+i)*.12,o.yaw+Math.sin(t*.8+i)*.4,Math.cos(t*1.7+i)*.12,'YXZ')),s.set(k,k,k)));const f=.7+.3*Math.sin(t*23+i*3);v.set(.22,2.12,.40).multiplyScalar(k).applyQuaternion(q);glow(o.x+v.x,o.y-.12+v.y,o.z+v.z,1.7*f+.8,6*f,2.6*f,.6*f);if((o.x-c0.x)**2+(o.z-c0.z)**2<9e3&&Math.random()<dt*22)W.spray.add(o.x+v.x,o.y-.12+v.y,o.z+v.z,(Math.random()-.5)*3,1.5+Math.random()*2.4,(Math.random()-.5)*3,.35,.07,3);});this.mm.count=this.mines.length;this.mm.instanceMatrix.needsUpdate=true;
    /* gulls: six to a flock, each on its own circle */
    let gn=0,wn=0;for(const f of this.flocks)for(let i=0;i<6&&gn<24;i++){const a=t*(2.6+i*.23)+i*1.05,rr=f.on?2.4+(i%3)*.9:1.6+i*.5,x=f.x+Math.cos(a)*rr,z=f.z+Math.sin(a)*rr,y=f.y+Math.sin(t*3+i*2)*.7+(i%2)*.8,yw=f.on?-a:f.yaw+Math.sin(a)*.2,fl=Math.sin(t*17+i*1.7)*.75;q.setFromEuler(e.set(-.1,yw,f.on?-.35:0,'YXZ'));this.gm.setMatrixAt(gn++,m.compose(v.set(x,y,z),q,s.set(1.35,1.35,1.35)));for(const d of[1,-1])this.wm.setMatrixAt(wn++,m.compose(v.set(x,y,z),this.q2.setFromEuler(e.set(-.1,yw,fl*d+(f.on?-.35:0),'YXZ')),s.set(1.35*d,1.35,1.35)));}
    this.gm.count=gn;this.wm.count=wn;this.gm.instanceMatrix.needsUpdate=this.wm.instanceMatrix.needsUpdate=true;
    this.wh.forEach((a,i)=>{const w=this.whales[i];a.visible=!!w;if(w){a.scale.setScalar(1.25);const u=w.t/1.25;a.position.set(w.x,w.y,w.z);a.rotation.set(-(1-u*2)*.95,w.yaw,Math.sin(u*3)*.35);}});
    for(const k in this.hv)this.hv[k].forEach((a,i)=>{const o=this.drops.filter(o=>o.h===k)[i];a.visible=!!o&&o.t>.8;if(a.visible){if(o.hit&&(o.x-c0.x)**2+(o.z-c0.z)**2<34){a.visible=false;return;}a.position.set(o.x+(o.hit?0:o.ox),o.y+(o.hit?.4:0),o.z+(o.hit?0:o.oz));const u=o.hit?Math.max(0,1-(o.t-1.75)*1.4):1;a.scale.setScalar(k==='piano'?1.75:k==='cow'?1.55:1.6);a.rotation.set(o.hit?u*.5+Math.sin(t*1.6)*.10+(k==='cow'?0:.25):o.t*5+o.rx,o.r,o.hit?Math.sin(t*1.3)*.12+u*.4:o.t*3);}});
    this.tg.forEach((a,i)=>{const o=this.drops[i];a.visible=!!o&&!o.hit;if(a.visible){a.position.set(o.x,R.wave(o.x,o.z)+.75,o.z);a.scale.setScalar(13.5-Math.min(o.t,1.75)*1.4);a.rotation.y=t*1.4;a.material.uniforms.k.value=clamp(o.t/1.75);}});
    R.boats.forEach((b,i)=>{const a=this.rg[i],k=b.sz;a.visible=b.shield>0||b.pf>0;if(b.shield>0){const u=Math.min(1,(9-b.shield)*5),pl=(u<1?1+Math.sin(u*Math.PI)*.25-(1-u)*.8:1+Math.sin(t*3)*.015)*k*(b.shield<1.6&&Math.sin(t*20)>0?.94:1);a.position.set(b.x,b.y-.1,b.z);a.rotation.set(-b.pitch,b.yaw,b.tilt+(b.flip||0));a.scale.set(pl,pl,pl);}
      else if(b.pf>0){/* it goes the way of all balloons */const u=1-b.pf/1.3,an=u*17+i;if(u<.05||!b.pp)b.pp=[b.x,b.y,b.z];a.position.set(b.pp[0]+b.vx*u*.6+Math.cos(an)*u*9,b.pp[1]+u*13+Math.sin(an*1.7)*2,b.pp[2]+b.vz*u*.6+Math.sin(an)*u*9);a.rotation.set(an*1.3,an,an*.7);const z=(.8-u*.7)*(1+Math.sin(u*70)*.10);a.scale.set(z,z*.8,z);}else b.pp=null;
      if(b.bub>0)bub(b.x,b.y+.9,b.z,4.6*k,4.2*k,4.9*k,b.yaw);});for(;bi<this.dome.length;bi++)this.dome[bi].visible=false;
    /* fishing lines, with a float at the far end */
    let li=0;for(const b of R.boats){if(!b.rod||li>2)continue;const o=b.rod.o,L=this.ls[li],a=L.geometry.attributes.position,x0=b.x+Math.sin(b.yaw)*3,y0=b.y+2.55,z0=b.z+Math.cos(b.yaw)*3,x1=o.x-Math.sin(o.yaw)*3.4*o.sz,y1=o.y+.9,z1=o.z-Math.cos(o.yaw)*3.4*o.sz;L.visible=true;const lx=x1-x0,lz=z1-z0,l=Math.hypot(lx,lz)||1;for(let i=0;i<=16;i++){const f=i/16,x=lerp(x0,x1,f),z=lerp(z0,z1,f),y=lerp(y0,y1,f)-Math.sin(f*Math.PI)*.5+Math.sin(f*26-t*34)*.07,cx=c0.x-x,cy=c0.y-y,cz=c0.z-z,wd=.0011*Math.hypot(cx,cy,cz)+.012;let ux=(0)*cz-lz*cy,uy=lz*cx-lx*cz,uz=lx*cy;const ul=Math.hypot(ux,uy,uz)||1;ux*=wd/ul;uy*=wd/ul;uz*=wd/ul;a.setXYZ(i*2,x-ux,y-uy,z-uz);a.setXYZ(i*2+1,x+ux,y+uy,z+uz);}a.needsUpdate=true;this.lm.setMatrixAt(li,m.compose(v.set(x1,y1,z1),q.setFromEuler(e.set(0,t*2,.4)),s.set(1.6,1.6,1.6)));this.pm.setMatrixAt(li,m.compose(v.set(b.x,b.y,b.z),q.setFromEuler(e.set(0,b.yaw,0)),s.set(1,1,1)));li++;}
    for(let i=li;i<3;i++)this.ls[i].visible=false;this.lm.count=this.pm.count=li;this.pm.instanceMatrix.needsUpdate=true;this.lm.instanceMatrix.needsUpdate=true;
    this.wild.draw(dt,t);W.perils?.draw(dt,t);this.hm.count=h;this.hm.instanceMatrix.needsUpdate=true;this.hc.needsUpdate=true;}
}
