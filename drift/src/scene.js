import*as T from'three';
import{makeWaves}from'./looks.js';
import{makeCourse,makeLand,shadeLand}from'./course.js';
import{common}from'./glsl.js';
import{noiseTex,rockTex,waveTex}from'./tex.js';
import{makeSky,skyEnv}from'./sky.js';
import{makeGround,makePlants,makeRocks,makeCabins}from'./land.js';
import{makeWater,Sim,Mirror,W_free}from'./water.js';
import{Spray,makeRain}from'./fx.js';
import{Post}from'./post.js';
import{makeBoat}from'./boat.js';
import{Props}from'./props.js';
import{Race,CREW}from'./race.js';
import{Arms}from'./arms.js';
import{Toys,Words}from'./toys.js';
import{Perils}from'./perils.js';
import{Sights}from'./sights.js';
import{Stunts}from'./stunts.js';
import{clamp,lerp,smooth,wrapA,TAU}from'./util.js';
/* Building, sizing, drawing and dropping one race. test: just enough for the boats to find their way, nothing for the eye */
export const LEVEL={
  high:{n:769,chunk:96,water:340,sim:1024,parts:22000,spray:1.25,plants:1,rain:3200,msaa:4,vol:36,volDiv:2,refl:.6,shadow:2048,scale:1},
  medium:{n:513,chunk:64,water:240,sim:1024,parts:12000,spray:.8,plants:.7,rain:1800,msaa:4,vol:22,volDiv:2,refl:.45,shadow:2048,scale:.85},
  low:{n:385,chunk:48,water:170,sim:512,parts:6000,spray:.45,plants:.4,rain:900,msaa:0,vol:12,volDiv:3,refl:.3,shadow:1024,scale:.66},
  test:{n:193,chunk:48,water:32,sim:64,parts:400,spray:.05,plants:.02,rain:60,msaa:0,vol:2,volDiv:4,refl:.1,shadow:128,scale:.2}};
export const NO_GL=new Error('no WebGL');
const SLOWEST=.5;
export function makeScene(game){
const{$,RM}=game;let W=null,vw=1280,vh=720,dpr=0;
/* step shows how far it is and gives the page a moment; it throws when this build is not wanted any more */
async function build(L,step){
  drop();await step(`${L.title}: ${L.map.name}`,.08);
  await Promise.all(game.faces.map(f=>f.load())).catch(()=>{});
  const G=LEVEL[game.o.test?'test':game.level],C=makeCourse(L);await step('Carving the coast',.2);
  const land=makeLand(C,L,G.n);await step('Setting the sun',.5);
  const a=C.at(4).yaw+L.az,sl=Math.sqrt(1-L.elev**2),sun=new T.Vector3(Math.sin(a)*sl,L.elev,Math.cos(a)*sl),D=shadeLand(land,sun);
  const tl=new T.DataTexture(D,G.n,G.n,T.RGBAFormat,T.FloatType);tl.magFilter=tl.minFilter=T.LinearFilter;tl.needsUpdate=true;
  let r;const gl=$('#gl');try{r=new T.WebGLRenderer({canvas:gl,antialias:false,powerPreference:'high-performance'});}catch{throw NO_GL;}
  gl.addEventListener('webglcontextlost',game.lost);game.W=W={L,G,C,land,r,sun};
  r.setPixelRatio(1);r.shadowMap.enabled=true;r.shadowMap.type=T.PCFShadowMap;r.shadowMap.autoUpdate=false;r.info.autoReset=false;
  const waves=makeWaves(L);await step('Painting rock and water',.62);
  Object.assign(W,{tex:{noise:noiseTex(),rock:rockTex(),wave:waveTex()},scene:new T.Scene(),cam:new T.PerspectiveCamera(62,1,.35,9000)});
  W.U={tLand:{value:tl},tNoise:{value:W.tex.noise},time:{value:40},flash:{value:0},pulse:{value:[0,1,2,3].map(()=>new T.Vector4())},boom:{value:new T.Vector4()},boomC:{value:new T.Color(1,.5,.16)},vort:{value:[new T.Vector4(),new T.Vector4()]},surf:{value:new T.Vector4(0,0,0,1)},surfA:{value:0},sea:{value:1}};W.GL=common(L,sun.toArray(),G.n,waves);
  const s=W.scene;W.cam.layers.enable(1);s.add(makeSky(W));s.environment=skyEnv(r,W);s.environmentIntensity=L.night?2.1:1.25;
  await step('Growing the shore',.74);
  s.add(makeGround(W),makePlants(W),makeRocks(W),makeCabins(W));
  const d=W.light=new T.DirectionalLight(new T.Color(...L.sunC),L.sunI);d.castShadow=true;d.shadow.mapSize.set(G.shadow,G.shadow);const o=d.shadow.camera;o.left=o.bottom=-84;o.right=o.top=84;o.near=10;o.far=760;d.shadow.normalBias=.12;d.shadow.bias=-.0006;d.shadow.radius=1.6;s.add(d,d.target);
  await step('Launching the boats',.86);
  W.words=new Words(W);W.toys=new Toys(W);W.props=new Props(W);W.stunts=new Stunts(W,W.props);s.add(W.stunts.g,W.props.g,W.toys.g,W.words.g);W.water=makeWater(W);s.add(W.water);W.sim=new Sim(W);W.spray=new Spray(W);s.add(W.spray.mesh);if(L.rain){W.rain=makeRain(W);s.add(W.rain);}
  W.boats=CREW.map(c=>{const b=makeBoat(W,c);b.rotation.order='YXZ';s.add(b);return b;});W.ghost=makeBoat(W,CREW[0],true);W.ghost.rotation.order='YXZ';W.ghost.visible=false;s.add(W.ghost);
  if(L.night){W.head=new T.SpotLight(0xfff0d8,900,190,.44,.7,1.45);s.add(W.head,W.head.target);}
  W.post=new Post(W);W.mirror=new Mirror(W,64,64);W.race=new Race(W,W.props,W.spray,game.event);W.arms=W.race.arms=new Arms(W,W.race);W.sights=new Sights(W);W.perils=new Perils(W);s.add(W.arms.g,W.sights.g,W.perils.g);W.scale=G.scale;W.camS={mode:0,yaw:0,y:0,fov:62,roll:0,in:0};W.slow=0;W.fr=0;W.bolt=5;
  size();await step('Warming up the engines',.95);
  /* draw once behind the loading card, so the first race frame does not wait on the graphics card */
  cam(.016);frame(.016);if(!game.o.test)warm();await step();
}
/* the big effects are hidden until somebody fires them: show them once now, so the first dragon does not stutter */
function warm(){const all=[];for(const g of[W.arms.g,W.perils.g])g.traverse(o=>{if(o.isMesh){all.push([o,o.visible,o.frustumCulled,o.count]);o.frustumCulled=false;if(o.isInstancedMesh)o.count=Math.max(1,o.count);}all.push([o,o.visible]);o.visible=true;});W.r.setRenderTarget(W.post.main);W.r.render(W.scene,W.cam);W.r.shadowMap.needsUpdate=true;W.r.render(W.scene,W.cam);for(const[o,v,f,c]of all.reverse()){o.visible=v;if(f!==undefined)o.frustumCulled=f;if(c!==undefined)o.count=c;}}
function drop(){if(!W)return;const{r}=W,c=$('#gl');c.removeEventListener('webglcontextlost',game.lost);/* giving the context back is not losing it */
  try{W.scene?.traverse(o=>{o.geometry?.dispose?.();for(const m of[].concat(o.material||[]))m.dispose?.();});for(const t of[W.sim?.a,W.sim?.b,W.mirror?.rt,W.post?.main,W.post?.v1,W.post?.v2,...(W.post?.b||[])])t?.dispose();W_free();}
  /* the graphics card gets its picture back in any case */
  finally{game.W=W=null;const gone=r.getContext().isContextLost();try{r.dispose();}finally{if(!gone)r.forceContextLoss();c.replaceWith(c.cloneNode());}}}
/* the place it has on the page; one that is hidden has no size, and then the last one stays. True when the canvas was made anew:
   it is empty then, so whoever calls this draws before the page is painted */
function size(){const w=game.host.clientWidth,h=game.host.clientHeight;if(w&&h){vw=w;vh=h;}if(!W?.race)return false;let anew=false;dpr=devicePixelRatio||1;const p=Math.min(dpr,Math.sqrt(3.9e6/(vw*vh)))*W.scale,a=Math.max(2,Math.round(vw*p)),b=Math.max(2,Math.round(vh*p));
  if(W.post.w!==a||W.post.h!==b){anew=true;W.r.setSize(a,b,false);W.post.size(a,b);W.mirror.rt.setSize(Math.max(2,Math.round(a*W.G.refl)),Math.max(2,Math.round(b*W.G.refl)));}W.cam.aspect=vw/vh;W.cam.updateProjectionMatrix();game.hud.map(true);return anew;}
/* too slow for this PC: draw fewer pixels, never fewer frames. True once that is used up and it was still slow for five seconds.
   Before the frame is drawn, because a new size empties the canvas. One long gap is the PC doing something else; two in a row are a slow race */
function pace(raw){if(game.o.test)return false;if(devicePixelRatio!==dpr)size();
  if(W.fr>40){W.slow=raw>1/48?W.slow+1:Math.max(0,W.slow-.6);if(W.slow>45&&W.scale>SLOWEST){W.scale=Math.max(SLOWEST,W.scale*.85);W.slow=0;W.fr=0;W.low=null;size();}}
  W.gaps=raw>.25?(W.gaps||0)+1:0;if(W.scale>SLOWEST){W.low=null;return false;}if(W.gaps===1)return false;
  const q=W.low||={t:0,n:0,bad:0};q.t+=raw;q.n++;if(q.t<1)return false;q.bad=q.n/q.t<48?q.bad+1:0;q.t=q.n=0;return q.bad>=5;}
/* the picture as it stands, for a race that is not running */
function still(){size();W.post.out.uniforms.fade.value=1;cam(0);frame(0);}
/* ---- camera ---- */
/* lean: with reduced motion the horizon stays level */
const v1=new T.Vector3(),v2=new T.Vector3();
function cam(dt){
  const b=W.race.me,S=W.camS,c=W.cam,sp=Math.hypot(b.vx,b.vz),R=W.race,lean=RM.matches?0:1,vy=sp>5?Math.atan2(b.vx,b.vz):b.yaw,ty=b.yaw+wrapA(vy-b.yaw)*.38;
  if(!S.init){S.yaw=b.yaw;S.y=b.y;S.init=1;}
  S.yaw+=wrapA(ty-S.yaw)*clamp(dt*6.2);S.y+=(b.y-S.y)*clamp(dt*(b.wet?(b.deck?9:5):8));S.fov+=(58+sp*.24+(b.boosting?9:0)-S.fov)*clamp(dt*3.4);S.roll+=(b.st*smooth(10,45,sp)*-.045-S.roll)*clamp(dt*4);
  let D=[8.6,6.1,0][S.mode],H=[3.05,2.0,0][S.mode],y=S.yaw;if(R.auto){S.orb=(S.orb||0)+dt*.22;y+=S.orb+.4;D=10;H=2.7;}
  {const k=.42+.58*b.sz;D*=k;H*=k;}{/* higher and further back on top of the wave, and in the air */const w=W.arms.wild.surf,q=w?.own===b?w.a:b.fly>0?.35:0;S.up=(S.up||0)+(q-(S.up||0))*clamp(dt*(q>(S.up||0)?7:2.5));if(S.mode!==2){D+=S.up*5;H+=S.up*6.2;}}
  const fx=Math.sin(y),fz=Math.cos(y);
  if(S.mode===2&&!R.auto){if(lean){const g=W.boats[0];g.updateMatrixWorld();v1.set(0,1.42,.25).applyMatrix4(g.matrixWorld);v2.set(0,1.05,14).applyMatrix4(g.matrixWorld);}
    /* with reduced motion the driver's head does not nod with the boat: level, and as smooth as the other cameras */
    else{const z=b.sz||1,sx=Math.sin(b.yaw),sz=Math.cos(b.yaw),h=Math.max(S.y,b.y-.25);v1.set(b.x+sx*.25*z,h+1.42*z,b.z+sz*.25*z);v2.set(b.x+sx*14,h+1.42*z-.37,b.z+sz*14);}
    c.position.copy(v1);c.up.set(Math.sin(-b.tilt*.5)*-Math.cos(b.yaw)*lean,1,Math.sin(-b.tilt*.5)*Math.sin(b.yaw)*lean).normalize();c.lookAt(v2);}
  else{
    v1.set(b.x-fx*D,Math.max(S.y+H,R.wave(b.x-fx*D,b.z-fz*D)+.85),b.z-fz*D);v2.set(b.x+fx*7,S.y*.8+b.y*.2+1.05,b.z+fz*7);
    const k=RM.matches?1:smooth(-3.5,-.7,R.clock);if(k<1&&!R.go){const q=1-k,x=b.x+Math.sin(b.yaw+2.5)*30*q,z=b.z+Math.cos(b.yaw+2.5)*30*q;v1.set(lerp(v1.x,x+Math.cos(b.yaw)*14,q),v1.y+q*9,lerp(v1.z,z-Math.sin(b.yaw)*14,q));v2.lerp(new T.Vector3(b.x+Math.sin(b.yaw)*20,2,b.z+Math.cos(b.yaw)*20),q);}
    v1.y=Math.max(v1.y,W.land.at(v1.x,v1.z)+1.2);c.position.copy(v1);c.up.set(Math.cos(y)*S.roll*lean,1,-Math.sin(y)*S.roll*lean).normalize();c.lookAt(v2);}
  if(!RM.matches){const s=R.shake*R.shake*.5+smooth(38,68,sp)*.018,t=W.U.time.value*31;c.rotateX((Math.sin(t*1.3)+Math.sin(t*2.17))*.011*s);c.rotateY((Math.sin(t*1.7+2)+Math.sin(t*2.9))*.009*s);c.rotateZ(Math.sin(t*1.1+4)*.016*s);}
  c.fov=S.fov+(vw/vh<1.2?12:0);c.updateProjectionMatrix();c.updateMatrixWorld();
}
/* ---- one frame ---- */
function frame(real){const dt=real*(W.race.stop>0?.03:1);
  const{L,race:R,U,cam:c,r,props,post:P,water:w}=W;
  R.boats.forEach((b,i)=>{const g=W.boats[i];g.position.set(b.x,b.y,b.z);{const q=b.sq||0,z=b.sz||1;g.scale.set(z*(1+q*.42),z*(1-q),z*(1+q*.16));}g.rotation.set(-b.pitch+(b.tp||0),b.yaw,(b.tr||0)+b.tilt+(b.flip?Math.sign(b.flip)*TAU*smooth(0,1,Math.abs(b.flip)/TAU):0));const f=g.userData.flame.uniforms.k,t=b.boosting?1:b.th*.10;f.value+=(t-f.value)*clamp(dt*9);g.userData.pipe.emissiveIntensity=f.value*5;const q=w.material.uniforms.boats.value[i];q.set(b.x,b.z,b.yaw,b.y-R.wave(b.x,b.z));});
  const gp=R.go&&!R.me.fin&&R.me.lap>1?R.ghostAt(R.clock-R.me.lapAt):null;W.ghost.visible=!!gp;if(gp){W.ghost.position.set(gp[0],gp[1],gp[2]);W.ghost.rotation.set(-gp[4],gp[3],gp[5]);const d=W.ghost.position.distanceTo(c.position);W.ghost.visible=d>7;}
  props.tick(dt,U.time.value,c.position,(x,z)=>R.wave(x,z));W.arms.draw(dt,U.time.value);W.sights.tick(dt,c.position);W.toys.draw(dt,U.time.value);W.words.tick(dt);
  if(L.night){W.bolt-=dt;if(W.bolt<0){W.bolt=6+Math.random()*10;W.ft=.55;game.later('bolt',()=>game.snd?.hit(.9,120,3.2),500+Math.random()*1500);}W.ft=Math.max(0,(W.ft||0)-dt);const q=W.ft/.55;U.flash.value=RM.matches?0:q*q*(Math.sin(W.ft*46)>-.2?1:.25)*1.15;
    const g=W.boats[0];g.updateMatrixWorld();v1.set(0,.55,3.4).applyMatrix4(g.matrixWorld);v2.set(0,-.4,30).applyMatrix4(g.matrixWorld).sub(v1).normalize();W.head.position.copy(v1);W.head.target.position.copy(v1).addScaledVector(v2,20);w.material.uniforms.headP.value.copy(v1);w.material.uniforms.headD.value.copy(v2);P.vol.uniforms.hP.value.copy(v1);P.vol.uniforms.hD.value.copy(v2);P.vol.uniforms.bP.value.copy(props.lh.p);P.vol.uniforms.bD.value.copy(props.lh.d);}
  else{W.ft=Math.max(0,(W.ft||0)-dt);U.flash.value=RM.matches?0:(W.ft/.3)**2*.5;}
  if(W.rain)W.rain.material.uniforms.cv.value.set(R.me.vx,0,R.me.vz);
  W.spray.flush();r.info.reset();
  const b=R.me,cx=b.x+Math.sin(W.camS.yaw)*52,cz=b.z+Math.cos(W.camS.yaw)*52;W.sim.run(real,cx,cz,R.boats);
  const u=w.material.uniforms;u.tSim.value=W.sim.a.texture;u.simO.value.copy(W.sim.o);u.simS.value=W.sim.size;u.ctr.value.set(b.x+Math.sin(W.camS.yaw)*9,b.z+Math.cos(W.camS.yaw)*9);
  /* the sun's sharp shadows travel with the player, a whole texel at a time */
  const l=W.light,tx=168/W.G.shadow,q=l.shadow.camera;v1.set(b.x+Math.sin(W.camS.yaw)*48,0,b.z+Math.cos(W.camS.yaw)*48);q.position.copy(W.sun);q.up.set(0,1,0);q.lookAt(0,0,0);q.updateMatrixWorld();v2.copy(v1).applyMatrix4(q.matrixWorld.clone().setPosition(0,0,0).invert());v2.x=Math.round(v2.x/tx)*tx;v2.y=Math.round(v2.y/tx)*tx;v2.applyMatrix4(q.matrixWorld.clone().setPosition(0,0,0));l.target.position.copy(v2);l.position.copy(v2).addScaledVector(W.sun,380);l.target.updateMatrixWorld();l.updateMatrixWorld();
  r.shadowMap.needsUpdate=true;W.mirror.render(c,u.reflM.value);u.tRefl.value=W.mirror.rt.texture;
  r.setRenderTarget(P.main);r.render(W.scene,c);
  const ru=P.out.uniforms,H=W.hole;if(H){v1.set(H.x,H.y,H.z);const d=v1.distanceTo(c.position);let see=1;for(let i=1;i<9;i++){const f=i/10;if(W.land.at(lerp(c.position.x,H.x,f),lerp(c.position.z,H.z,f))>lerp(c.position.y,H.y,f))see=0;}W.see=(W.see??0)+(see-(W.see??0))*.3;v1.project(c);ru.hole.value.set(v1.x*.5+.5,v1.y*.5+.5,H.r/d/Math.tan(c.fov*Math.PI/360)*.5,v1.z<1?W.see*H.k:0);}else ru.hole.value.w=0;
  ru.still.value+=((R.stop>0?1:0)-ru.still.value)*clamp(real*(R.stop>0?9:7));const age=R.stop0-R.stop;ru.ring.value=RM.matches?9:R.stop>0?age*2.4:W.unstop>0?(1-W.unstop)*1.5:9;W.unstop=Math.max(0,(W.unstop||0)-real*2.2);
  ru.rush.value+=((RM.matches?0:b.boosting?1:smooth(44,62,Math.hypot(b.vx,b.vz))*.35)-ru.rush.value)*clamp(real*5);ru.fade.value=Math.min(1,ru.fade.value+real*1.6);P.run(c);W.fr++;game.drawn++;
}
return{build,drop,size,pace,still,cam,frame};
}
