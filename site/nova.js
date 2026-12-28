/* Nova's website: the star, the camera, the film, the demo and the feature guide. No library and nothing from another server.
   The page works without this file: every scene is then a plain section (html.still, see nova.css) */
/* Nova AI's star in 3D (WebGL): one shape per state, a camera that can fly into it, and light. Null without WebGL */
function novaStar3D(cv,n){
  const gl=cv.getContext('webgl',{alpha:false,antialias:false,powerPreference:'high-performance'});if(!gl)return null;
  const sh=(t,s)=>{const o=gl.createShader(t);gl.shaderSource(o,s);gl.compileShader(o);if(!gl.getShaderParameter(o,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(o));return o;},prog=(v,f)=>{const p=gl.createProgram();gl.attachShader(p,sh(gl.VERTEX_SHADER,v));gl.attachShader(p,sh(gl.FRAGMENT_SHADER,f));gl.linkProgram(p);if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(p));const u={};for(let i=gl.getProgramParameter(p,gl.ACTIVE_UNIFORMS);i--;){const a=gl.getActiveUniform(p,i).name;u[a]=gl.getUniformLocation(p,a);}return{p,u};};
  const dots=prog(`precision highp float;attribute vec4 r;attribute vec2 k;uniform float t,m,a,b,cam,dpr,H,turn,tilt,fade,born;uniform vec2 c,res;uniform float R;varying float v;varying float soft;
#define TAU 6.2831853
vec3 shape(float s){float i=k.x;
 if(s<.5){float j=mod(i,6.),q=.92+.05*sin(t*.9+j),g=r.x*TAU+t*.16*(mod(j,2.)>.5?1.:-1.);return vec3(cos(g)*q,(j-2.5)*.27+(r.y-.5)*.022,sin(g)*q);}
 if(s<1.5){float u=r.x*2.-1.,e=1.-u*u;return vec3(u*1.5,sin(u*6.+t*2.6+mod(i,2.)*3.14159)*.5*e*(.7+.3*sin(t*1.7))+(r.y-.5)*.05,(r.z-.5)*.5*e);}
 if(s<2.5){float q=sqrt(r.x),g=mod(i,4.)*TAU/4.+q*3.8-t*.55+(r.y-.5)*.3;return vec3(cos(g)*q*1.15,(r.z-.5)*.24*(1.2-q),sin(g)*q*1.15);}
 if(s<3.5){float g=mod(i,7.)/7.*TAU,p=r.x*3.14159;return vec3(sin(p)*cos(g),cos(p),sin(p)*sin(g))*.98;}
 float q=fract(mod(i,6.)/6.+t*.1),g=r.x*TAU;return vec3(cos(g)*(.16+q),sin(g)*(.16+q),(r.y-.5)*.14);}
void main(){vec3 p;
 if(k.y>1.5){p=(vec3(r.x,r.y,r.z)-.5)*vec3(9.,5.,8.);p.x+=sin(t*.05+r.w*9.)*.3;p.y+=cos(t*.04+r.w*7.)*.2;}
 else if(k.y>.5){float g=r.x*TAU,q=acos(2.*r.y-1.),d=.3+r.z*.95;p=vec3(sin(q)*cos(g),cos(q),sin(q)*sin(g))*d;}
 else{float e=clamp((m-r.w*.35)/.65,0.,1.);e=e<.5?4.*e*e*e:1.-pow(-2.*e+2.,3.)/2.;p=mix(shape(a),shape(b),e);p+=normalize(r.xyz-.5)*sin(e*3.14159)*.16*r.w;}
 float w=born*(1.+.5*r.w);p*=k.y>1.5?1.:clamp(w,0.,1.)+.25*sin(clamp(w,0.,1.)*3.14159);
 float flat_=b>.5&&b<1.5||b>3.5?1.:0.,y=turn*(1.-flat_*.85);p.xz=mat2(cos(y),-sin(y),sin(y),cos(y))*p.xz;float q=tilt*(1.-flat_*.7);p.yz=mat2(cos(q),-sin(q),sin(q),cos(q))*p.yz;
 float d=cam-p.z,z=1./max(d,.02);vec2 o=c+p.xy*R*z*2.6;gl_Position=vec4(o.x*res.y/res.x,o.y,0.,1.);if(d<.06)gl_Position=vec4(9.);
 float blur=abs(z-1./3.1)*3.1;float sz=(k.y>1.5?1.5:2.)*dpr*H/900.*z*2.6*(1.+blur*1.1);gl_PointSize=clamp(sz,1.2,64.*dpr);soft=clamp(blur*.5,0.,1.);
 float tw=.72+.28*sin(t*(1.+r.w*2.)+r.x*40.);v=fade*tw*(k.y>1.5?.42:k.y>.5?.5:.8)*(.45+.55*smoothstep(-1.1,1.,p.z))/(1.+blur*blur*2.2)*min(1.,born*3.);}`,
 `precision mediump float;uniform vec3 col;varying float v;varying float soft;void main(){float d=length(gl_PointCoord-.5)*2.;float s=smoothstep(1.,.0,d),f=smoothstep(1.,.82,d)*.7;gl_FragColor=vec4(mix(col*1.12+.06,col,d)*v*mix(s,f,soft),1.);}`);
 const back=prog(`attribute vec2 q;varying vec2 u;void main(){u=q;gl_Position=vec4(q,0.,1.);}`,
 `precision highp float;varying vec2 u;uniform vec3 col;uniform vec2 c,res;uniform float R,t,fade,flare,heat;uniform vec3 g0,g1,g2,g3;
float h(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
void main(){vec2 p=vec2(u.x*res.x/res.y,u.y)-c;float d=length(p)/R;vec2 w=u*.5+.5;w+=.1*vec2(sin(t*.07+w.y*3.),cos(t*.06+w.x*3.));w=smoothstep(0.,1.,clamp(w,0.,1.));vec3 g=mix(mix(g2,g3,w.x),mix(g0,g1,w.x),w.y)*(1.-.16*dot(u,u));
 g+=col*fade*heat*(.52*exp(-d*d*9.)+.17*exp(-d*1.9));g+=vec3(1.,.95,.86)*fade*heat*.34*exp(-d*d*60.);
 g+=mix(col,vec3(.62,.5,1.),.35)*fade*flare*(exp(-abs(p.y)*90.)*exp(-abs(p.x)*1.1)*.85+exp(-abs(p.y)*16.)*exp(-abs(p.x)*1.6)*.16);
 g+=(h(gl_FragCoord.xy+fract(t)*91.)-.5)*.022;gl_FragColor=vec4(g,1.);}`);
  let s=17;const rnd=()=>(s=s*16807%2147483647)/2147483647,D=new Float32Array(n*6);for(let i=0;i<n;i++){const f=i/n;D.set([rnd(),rnd(),rnd(),rnd(),i,f>.93?2:f>.76?1:0],i*6);}
  const vb=gl.createBuffer(),qb=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,vb);gl.bufferData(gl.ARRAY_BUFFER,D,gl.STATIC_DRAW);gl.bindBuffer(gl.ARRAY_BUFFER,qb);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW);
  const S=['rest','listen','think','work','speak'],C=[[1,.77,.33],[.3,.87,.92],[1,.61,.17],[.68,.52,1],[1,.77,.33]];let sky=Array(12).fill(.06),a=0,b=0,at=-9,col=[...C[0]],W=0,H=0,d=1;
  const size=()=>{d=Math.min(devicePixelRatio||1,1.75);W=cv.width=Math.round(cv.clientWidth*d);H=cv.height=Math.round(cv.clientHeight*d);};size();new ResizeObserver(size).observe(cv);
  return{sky(x){sky=x;},state(x,t,now){const i=S.indexOf(x);if(i<0||i===b)return;a=b;b=i;at=now?-9:t;},
    /* v: x, y (0 to 1), r, cam, fade, flare, heat, born, turn, tilt */
    draw(t,v,now){for(let i=0;i<3;i++)col[i]+=(C[b][i]-col[i])*(now?1:.05);gl.viewport(0,0,W,H);const asp=W/H,c=[(v.x*2-1)*asp,1-v.y*2];
      gl.disable(gl.BLEND);gl.useProgram(back.p);let u=back.u,l=gl.getAttribLocation(back.p,'q');gl.bindBuffer(gl.ARRAY_BUFFER,qb);gl.enableVertexAttribArray(l);gl.vertexAttribPointer(l,2,gl.FLOAT,false,0,0);
      gl.uniform3fv(u.col,col);gl.uniform2f(u.c,...c);gl.uniform2f(u.res,W,H);gl.uniform1f(u.R,v.r*2.6/Math.max(.9,v.cam)*1.05);gl.uniform1f(u.t,now?1:t);gl.uniform1f(u.fade,v.fade);gl.uniform1f(u.flare,v.flare);gl.uniform1f(u.heat,v.heat);for(let i=0;i<4;i++)gl.uniform3f(u['g'+i],sky[i*3],sky[i*3+1],sky[i*3+2]);gl.drawArrays(gl.TRIANGLES,0,3);
      gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE);gl.useProgram(dots.p);u=dots.u;gl.bindBuffer(gl.ARRAY_BUFFER,vb);const r=gl.getAttribLocation(dots.p,'r'),k=gl.getAttribLocation(dots.p,'k');gl.enableVertexAttribArray(r);gl.enableVertexAttribArray(k);gl.vertexAttribPointer(r,4,gl.FLOAT,false,24,0);gl.vertexAttribPointer(k,2,gl.FLOAT,false,24,16);
      gl.uniform3fv(u.col,col);gl.uniform2f(u.c,...c);gl.uniform2f(u.res,W,H);for(const [q,z] of [['t',t],['m',now?1:Math.min(1,(t-at)/1.9)],['a',a],['b',b],['cam',v.cam],['dpr',d],['H',H/d],['turn',v.turn],['tilt',v.tilt],['fade',v.fade],['born',v.born],['R',v.r]])gl.uniform1f(u[q],z);gl.drawArrays(gl.POINTS,0,n);}};
}
(()=>{
const root=document.documentElement;
/* anything that goes wrong at the start gives the plain page back */
try{init();window.novaReady=true;}catch(e){console.error(e);root.className='still';for(const v of document.querySelectorAll('video'))v.controls=true;}
function init(){
const $=i=>document.getElementById(i),q=(s,e=document)=>e.querySelector(s),all=(s,e=document)=>[...e.querySelectorAll(s)],STILL=root.classList.contains('still');
root.classList.add('js');
const cl=(v,a=0,b=1)=>Math.min(b,Math.max(a,v)),sm=(a,b,v)=>{v=cl((v-a)/(b-a));return v*v*(3-2*v);},mix=(a,b,k)=>a+(b-a)*k,small=()=>innerWidth<861;
/* gone from view, but not for a screen reader or the Tab key */
const show=(e,o)=>{e.style.opacity=o.toFixed(3);e.style.pointerEvents=o<.4?'none':'';},showCam=(e,o)=>{e.style.opacity=o.toFixed(3);e.style.visibility=o<.01?'hidden':'visible';};
let star=null;if($('star'))try{star=novaStar3D($('star'),small()?15000:26000);}catch(e){console.warn(e);}

/* motion on or off: the visitor's choice here goes over the system's (the first script in the page reads it) */
for(const b of all('[data-motion]')){b.textContent=STILL?'Turn motion on':'Turn motion off';b.onclick=()=>{try{localStorage.setItem('nova-motion',STILL?'on':'off');}catch{}location.reload();};}

if(!$('open')){guidePage();return;}

/* ---- the film ---- */
const v=q('#film-video'),ch=all('[data-at]'),pl=q('[data-play]'),snd=q('[data-sound]'),cc=q('[data-captions]'),ctl=q('.ctl'),lost=q('.lost'),fs=q('[data-full]'),spill=q('.spill'),sx=spill.getContext('2d'),at=ch.map(b=>+b.dataset.at),AUTO=!STILL&&!navigator.connection?.saveData;
let choice=null,near=false,cur=0,lit=0;
const chapter=()=>{const t=v.currentTime;cur=Math.max(0,at.findLastIndex(a=>t>=a-.05));const e=at[cur+1]??(v.duration||60);ch.forEach((b,i)=>{b.style.setProperty('--p',i<cur?1:i>cur?0:cl((t-at[i])/(e-at[i])));b.setAttribute('aria-current',String(i===cur));});};
const label=()=>{pl.dataset.s=v.paused?'play':'pause';pl.setAttribute('aria-label',(v.paused?'Play':'Pause')+' the film');v.loop=v.muted;snd.lastElementChild.textContent=v.muted?'Sound on':'Sound off';snd.dataset.s=v.muted?'off':'on';};
const play=()=>v.play().catch(label),glow=()=>{try{sx.drawImage(v,0,0,40,24);}catch{}};
/* in full screen the page behind does not count */
const full=()=>document.fullscreenElement||v.webkitDisplayingFullscreen,gate=on=>{if(on===near||full())return;near=on;if(on&&(choice??AUTO))play();else if(!on)v.pause();};
ch.forEach((b,i)=>b.onclick=()=>{if(!lost.hidden)return;v.currentTime=at[i]+.01;choice=true;play();chapter();});
pl.onclick=()=>{choice=v.paused;v.paused?play():v.pause();};
snd.onclick=()=>{v.muted=!v.muted;if(!v.muted)v.volume=1;label();};
/* with sound the film ends once, and stays at its end until the visitor plays it again */
v.addEventListener('ended',()=>{choice=false;});
const track=()=>v.textTracks[0],ccs=()=>cc.setAttribute('aria-pressed',String(track()?.mode==='showing'));
cc.onclick=()=>{const t=track();if(t)t.mode=t.mode==='showing'?'hidden':'showing';ccs();};
if(track())track().mode='showing';ccs();
const tr=q('track',v);{const no=()=>{cc.hidden=true;};if(!tr||tr.readyState===3)no();else tr.addEventListener('error',no);}
/* the film does not load: say so, with its words and a new try */
const broken=()=>{const p=document.createElement('p'),d=document.createElement('div'),a=document.createElement('a'),b=document.createElement('button');p.textContent='The film could not load.';d.className='row';a.className=b.className='btn sm';a.href='/features/#film-text';a.textContent='Read it in words';b.type='button';b.classList.add('alt');b.textContent='Try again';b.onclick=()=>{lost.hidden=true;ctl.hidden=false;v.load();choice=true;play();pl.focus({preventScroll:true});};const had=ctl.contains(document.activeElement);d.append(a,b);lost.replaceChildren(p,d);lost.hidden=false;ctl.hidden=true;if(had)a.focus({preventScroll:true});};
/* captions stand above the buttons where those lie on the picture, else above the small "Sample data" in it */
const side=matchMedia('(max-height:540px) and (min-width:480px),(max-height:800px) and (min-width:861px)'),lift=()=>{const H=v.offsetHeight,on=!small()&&innerHeight>540&&H,f=Math.min(30,Math.max(16,Math.min(innerWidth*.021,innerHeight*.037))),up=side.matches?H*.065:76;for(const c of track()?.cues||[]){c.snapToLines=!on;c.line=on?100*(1-(up+f*1.35)/H):'auto';}};tr?.addEventListener('load',lift);addEventListener('resize',lift);lift();
/* the last source fails after the others: then there is no film at all */
{const last=all('source',v).pop();v.addEventListener('error',broken);last.addEventListener('error',()=>{if(v.networkState===3)broken();});if(v.error||v.networkState===3)broken();}
/* a phone that is turned gets the film of the other shape, at the same moment. In full screen it waits until that ends */
{const tall=matchMedia('(max-width:600px) and (max-aspect-ratio:3/4)');let had=tall.matches;
const turn=()=>{if(tall.matches===had||full())return;had=tall.matches;if(!v.currentSrc||v.networkState===3)return;const t=v.currentTime,on=!v.paused;v.load();if(t)v.addEventListener('loadedmetadata',()=>{v.currentTime=t;chapter();},{once:true});if(on)play();label();};
tall.addEventListener('change',turn);document.addEventListener('fullscreenchange',turn);v.addEventListener('webkitendfullscreen',turn);}
if(v.requestFullscreen||v.webkitEnterFullscreen)fs.onclick=()=>v.requestFullscreen?v.requestFullscreen().catch(()=>{}):v.webkitEnterFullscreen();else fs.hidden=true;
for(const e of ['play','pause','volumechange','ended'])v.addEventListener(e,label);v.addEventListener('timeupdate',chapter);v.addEventListener('loadeddata',()=>{glow();v.style.backgroundImage='none';});v.addEventListener('seeked',glow);label();chapter();

/* ---- the camera ---- */
/* A camera path over a picture: [x, y, zoom, tilt x, tilt y, roll]. One smooth curve through every mark (Catmull-Rom, as three.js
   CatmullRomCurve3), walked by distance on the screen and not by mark (as getPointAt), and only slower, never stopped, at a mark.
   Zoom is kept as a logarithm: the picture grows by the same ratio for the same scroll */
function path(M){const K=M.map(m=>[m[0],m[1],Math.log(m[2]),m[3],m[4],m[5]]),n=K.length-1,at=t=>{t=cl(t,0,n);const i=Math.min(n-1,Math.floor(t)),f=t-i,a=K[Math.max(0,i-1)],b=K[i],c=K[i+1],d=K[Math.min(n,i+2)];return b.map((_,j)=>{const m0=(c[j]-a[j])*.5,m1=(d[j]-b[j])*.5,f2=f*f,f3=f2*f;return (2*f3-3*f2+1)*b[j]+(f3-2*f2+f)*m0+(3*f2-2*f3)*c[j]+(f3-f2)*m1;});};
  const N=600,L=[0];let last=at(0),raw=[],sum=0;for(let i=1;i<=N;i++){const c=at(i/N*n),z=Math.exp((c[2]+last[2])/2);const d=Math.hypot((c[0]-last[0])*1.8*z,(c[1]-last[1])*1.1*z,(c[2]-last[2])*.55,(c[3]-last[3])/75,(c[4]-last[4])/75);raw.push(d);sum+=d;last=c;}
  const rest=raw.map((_,i)=>{const t=(i+.5)/N*n,k=Math.round(t);return k?Math.exp(-(((t-k)/.2)**2)):0;}),rs=rest.reduce((a,b)=>a+b);raw.forEach((d,i)=>L.push(L[i]+d/sum*.56+rest[i]/rs*.44));
  return p=>{p=cl(p);let a=0,b=N;while(b-a>1){const m=(a+b)>>1;L[m]<=p?a=m:b=m;}const t=(a+(p-L[a])/Math.max(1e-9,L[b]-L[a]))/N*n;return{t,v:at(t)};};}
const TEAM=path([[.5,.5,.2,34,0,0],[.21,.47,.99,9,12,-1.5],[.5,.37,1.08,6,-5,.7],[.76,.29,.99,8,-12,1.1],[.5,.5,.505,0,0,0]]),WEB=path([[.5,.5,.2,-28,0,0],[.31,.7,1.05,8,11,-1.1],[.27,.33,1.05,7,9,-.7],[.75,.45,.88,4,-8,.6],[.5,.5,.505,0,0,0]]),WEB_S=path([[.5,.5,.2,-28,0,0],[.21,.68,1,6,7,-1],[.18,.33,1,6,7,-.7],[.76,.45,.88,4,-8,.6],[.5,.5,.505,0,0,0]]);
function fly(act,K,p,a=.1){const c=act.querySelector('.cam'),pn=c.firstElementChild;showCam(c,sm(a,a+.06,p));const {t,v:[x,y,lz,rx,ry,rz]}=K((p-a)/(.97-a)),z=Math.exp(lz);
  /* a phone shows the whole screen smaller, and goes there without a step */const whole=(innerWidth-20)/(innerWidth*3)*1.02/.505,fit=small()?z*Math.exp(mix(Math.log(.94),Math.log(whole),cl((lz+.05)/(Math.log(.505)+.05)))):z;pn.style.transform=`translate(-50%,-50%) rotateX(${rx.toFixed(3)}deg) rotateY(${ry.toFixed(3)}deg) rotateZ(${rz.toFixed(3)}deg) scale(${fit.toFixed(5)}) translate(${((.5-x)*100).toFixed(3)}%,${((.5-y)*100).toFixed(3)}%)`;return p<a?-1:t;}
/* a critically damped spring (no overshoot), the same at 60 and 144 frames a second. A hard flick cannot outrun it */
const layoutTop=e=>{let t=-scrollY;for(;e;e=e.offsetParent)t+=e.offsetTop;return t;};/* where it stands before any tilt */
const spring=(o,to,T,dt,max=1.1)=>{const w=2/T,d=Math.min(max*T,Math.max(-max*T,o.x-to)),e=Math.exp(-w*dt),k=(o.v+w*d)*dt;const goal=o.x-d;o.v=(o.v-w*k)*e;o.x=goal+(d+k)*e;return o.x;};
/* the colors of the sky in each scene: top left, top right, bottom left, bottom right */
const hx=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)/255),SKY=[['#22185e','#52205a','#14405c','#643a1c'],['#15285c','#20356e','#14485c','#332266'],['#30207a','#582472','#1c1a58','#4a2060'],['#12465e','#203274','#16465a','#2e2068'],['#40206a','#7a3060','#30205f','#8a4e24'],['#2a1c66','#4c2060','#1c2a62','#3e2050']].map(a=>a.flatMap(hx));
let sky=[...SKY[0]];
const subs=(act,T,p)=>{const s=all('.subs>p',act);let n=-1;T.forEach(([a,b],i)=>{if(p>=a&&p<b)n=i;});s.forEach((e,i)=>e.classList.toggle('on',i===n));return n;};
const A=all('.act'),P=A.map(()=>0),Z=A.map(()=>({x:0,v:0})),dk={x:0,v:0},au={x:0,v:0},nav=q('.nav'),head=q('.head'),scr=q('.screen'),chap=q('.chap'),deck=q('.deck'),auto=q('.auto img'),guide=$('guide'),again=q('.again'),TALK=20;
const V={x:.7,y:.4,r:.36,cam:3.1,fade:1,flare:1,heat:1,born:STILL?1:0,turn:0,tilt:.4},G={...V};
again.onclick=()=>{P[1]=0;};
let mx=0,my=0,last=0,lastY=0,first=true,state='rest';const T0=performance.now();
addEventListener('pointermove',e=>{mx=e.clientX/innerWidth-.5;my=e.clientY/innerHeight-.5;},{passive:true});
function frame(now){
  const t=(now-T0)/1000,dt=Math.min(.1,(now-last)/1000||.016);last=now;const H=innerHeight,y=scrollY,s=small(),gt=guide.getBoundingClientRect().top;
  /* where each act is; the camera follows the scroll a little late, as if it had weight. The talk runs by the clock */
  let live=-1;A.forEach((a,i)=>{const r=a.getBoundingClientRect(),raw=cl(-r.top/Math.max(1,r.height-H)),seen=r.top<H*.5&&r.bottom>H*.5;if(seen)live=i;
    if(i===1)P[1]=seen?Math.min(1,P[1]+dt/TALK):r.top>H||r.bottom<0?0:P[1];else{const o=Z[i];if(first||r.top>H||r.bottom<0){o.x=raw;o.v=0;}P[i]=spring(o,raw,.3,dt);}});
  const [o,n,c,w]=P;Object.assign(G,{x:s?.5:.72,y:s?.27:.335,r:s?.3:.5,cam:3.1,fade:1,flare:.55,heat:1,tilt:.4});state='rest';
  if(!STILL){
    show(head,1-sm(.05,.2,o));head.style.transform=`translateY(${(-o*H*.7).toFixed(1)}px)`;
    const k0=cl((o-.17)/.4),e1=1-(1-k0)**2;show(scr,sm(.17,.25,o));scr.style.transform=`translateY(${mix(-6,0,e1).toFixed(3)}vh) rotateX(${mix(42,0,e1).toFixed(3)}deg) rotateZ(${mix(-5,0,e1).toFixed(3)}deg) scale(${Math.exp(Math.log(.1)*(1-e1)).toFixed(5)})`;show(chap,sm(.52,.6,o));gate(live===0&&o>.36);
    const t1=q('.title',A[1]);show(t1,sm(0,.03,n)*(1-sm(.12,.19,n)));t1.style.transform=`scale(${(1+n*.6).toFixed(4)})`;q('.stage',A[1]).style.setProperty('--bar',sm(.1,.2,n).toFixed(3));again.classList.toggle('on',n>.97);
    const t2=q('.title',A[2]);show(t2,1-sm(.09,.17,c));t2.style.transform=`scale(${(1+c*.9).toFixed(4)})`;subs(A[2],[[.68,1.45],[1.55,2.45],[2.55,3.4],[3.62,9]],fly(A[2],TEAM,c));
    const t3=q('.title',A[3]);show(t3,1-sm(.1,.18,w));t3.style.transform=`scale(${(1+w*.9).toFixed(4)})`;{const m=fly(A[3],s?WEB_S:WEB,w);q('.plane img+img',A[3]).style.opacity=sm(1.35,1.65,m);subs(A[3],[[.68,1.4],[1.6,2.5],[2.62,9]],m);}
    const k=spring(dk,cl((layoutTop(deck)+deck.offsetHeight/2)/H-.5,-1,1),.25,dt,9);deck.style.transform=`rotateY(${(16+k*22).toFixed(2)}deg) rotateX(${(k*10).toFixed(2)}deg)`;deck.lastElementChild.style.transform=`translateZ(${s?20:90}px) translateY(${(k*50).toFixed(1)}px)`;const j=spring(au,cl((layoutTop(auto)+auto.offsetHeight/2)/H-.5,-1,1),.25,dt,9);auto.style.transform=`perspective(1500px) rotateY(${(-15-j*22).toFixed(2)}deg) rotateX(${(j*10).toFixed(2)}deg)`;
  }else if(live===0){const r=v.getBoundingClientRect();gate(r.top<H*.8&&r.bottom>H*.2);}else gate(false);
  /* the star in each act */
  if(live===0){const k=cl(o/.42),f=k*k*(3-2*k);Object.assign(G,{x:mix(G.x,.5,f),y:mix(G.y,.46,f),cam:3.1*Math.exp(Math.log(.35/3.1)*k),fade:mix(1,.3,sm(.36,.55,o)),flare:mix(.55,.9,sm(.1,.3,o))*(1-sm(.4,.55,o)*.8),heat:mix(1,1.5,sm(.1,.32,o))});if(o>.5)state=['speak','work','think','listen'][cur];}
  else if(live===1){const i=STILL?-1:subs(A[1],[[.2,.29],[.31,.42],[.44,.58],[.6,.81],[.83,.9],[.92,2]],n);state=i<0?(n<.2?'rest':'think'):['listen','speak','listen','speak','listen','work'][i];Object.assign(G,{x:.5,y:.43,r:s?.3:mix(.46,.4,sm(.1,.3,n)),cam:mix(3.6,2.7,n),fade:mix(.3,1,sm(.1,.2,n)),flare:.8});}
  else if(live===2){state='work';Object.assign(G,{x:.5,y:.45,r:.5,cam:mix(2.6,1.2,sm(0,.2,c)),fade:mix(.5,.16,sm(.1,.25,c)),flare:.3});}
  else if(live===3){state='listen';Object.assign(G,{x:.5,y:.45,r:.5,cam:2.4,fade:mix(.45,.14,sm(.1,.25,w)),flare:.3});}
  else if(live===-1){Object.assign(G,{x:s?.5:.86,y:.2,r:.4,fade:.28,flare:.2});state='think';}
  if(STILL&&live>0)Object.assign(G,{fade:.3,flare:.15,heat:.5});/* the text stands on it */
  for(const k in G)if(k!=='born')V[k]=first||STILL?G[k]:V[k]+(G[k]-V[k])*(1-Math.exp(-dt*(k==='cam'&&live===0?22:7)));V.born=STILL?1:cl((t-.35)/1.7);if(!STILL&&t<3.2&&live===0){V.flare=mix(3.4,V.flare,sm(.5,3,t))*sm(.05,.45,t);V.heat=mix(2.6,1,sm(.4,2.4,t))*sm(.05,.4,t);}
  V.turn=(STILL?.6:t*.13)+mx*.25;V.tilt=.4+my*.14;
  {const g=SKY[live<0?5:live];for(let i=0;i<12;i++)sky[i]+=(g[i]-sky[i])*(first||STILL?1:1-Math.exp(-dt*1.6));}
  /* from the guide on the page is day and covers the sky */
  if(star&&gt>-H*.75){star.sky(sky);star.state(state,t,STILL);star.draw(STILL?2:t,V,STILL);}
  if(near&&!v.paused&&now-lit>90){lit=now;glow();}
  nav.classList.toggle('day',gt<-H*.3);nav.classList.toggle('over',live<0);
  /* the header makes room for the picture, and comes back on the way up */
  if(Math.abs(y-lastY)>4){nav.classList.toggle('away',!STILL&&y>lastY&&y>H*.35&&live>=0&&live!==4);lastY=y;}
  first=false;if(!STILL&&!document.hidden)requestAnimationFrame(frame);
}
frame(performance.now());v.controls=false;/* the page's own buttons take over */
if(STILL)for(const e of ['scroll','resize'])addEventListener(e,()=>requestAnimationFrame(frame),{passive:true});
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&!STILL){last=0;requestAnimationFrame(frame);}});

/* links into the acts: to the moment, not the edge. The Tab key brings its scene along */
const moment=id=>id==='film'?(STILL?scr.getBoundingClientRect().top+scrollY-cl(innerHeight-scr.offsetHeight-8,8,90):(A[0].offsetHeight-innerHeight)*.66):id==='top'?0:A[4].offsetTop,go=(id,how)=>scrollTo({top:moment(id),behavior:STILL?'auto':how||'smooth'});
document.addEventListener('click',e=>{const a=e.target.closest('a[href="#film"],a[href="#top"],a[href="#get"]');if(!a||e.button||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;const id=a.hash.slice(1),to=id==='top'?'':a.hash;e.preventDefault();if(to!==location.hash){history.replaceState({y:scrollY},'');history.pushState(null,'',location.pathname+to);}go(id);if(id==='film')pl.focus({preventScroll:true});else if(id==='get')q('.btn',A[4]).focus({preventScroll:true});});
if(location.hash==='#film')addEventListener('load',()=>go('film','auto'));
/* turning the phone, another window width, or the end of full screen: whoever was at the film stays at it. Some browsers move
   the page once more a moment later, so it is put back again, unless the visitor has moved it */
{let wide=innerWidth,hands=0;for(const e of ['wheel','touchstart','keydown','pointerdown'])addEventListener(e,()=>{hands=performance.now();},{passive:true,capture:true});
const stay=()=>{if(!near)return;const at=performance.now();go('film','auto');for(const ms of [60,300])setTimeout(()=>{if(hands<at&&!full())go('film','auto');},ms);};
addEventListener('resize',()=>{if(innerWidth!==wide){wide=innerWidth;stay();}});document.addEventListener('fullscreenchange',()=>{if(!full())stay();});v.addEventListener('webkitendfullscreen',stay);}
/* Back and Forward: to the moment again, or to where the visitor was when they left */
addEventListener('popstate',e=>{const id=location.hash.slice(1),y=e.state?.y;if(id==='film'||id==='get')setTimeout(()=>go(id,'auto'),50);else if(y!==undefined)setTimeout(()=>scrollTo({top:y,behavior:'auto'}),50);});
if(!STILL)q('main').addEventListener('focusin',e=>{if(e.target.closest('.screen,.chap')&&P[0]<.45)go('film');else if(e.target.closest('.head')&&P[0]>.15)go('top');});

/* ---- pick a scene: articles become tabs ---- */
const reel=q('.reel'),arts=all('.scenes article');
const TH=[[()=>q('#teams img').src,'62% 22%','250%'],[()=>'','',''],[()=>q('.deck img+img').src,'50% 62%','100%'],[()=>auto.src,'0% 0%','104%'],[()=>q('#browser img+img').src,'96% 30%','170%']];
const pick=i=>{arts.forEach((a,k)=>{a.hidden=k!==i;});[...reel.children].forEach((b,k)=>{b.setAttribute('aria-selected',String(k===i));b.tabIndex=k===i?0:-1;});};
arts.forEach((a,i)=>{const b=document.createElement('button'),s=document.createElement('span');s.textContent=q('h3',a).textContent;b.type='button';b.id='tab-'+a.id;b.setAttribute('role','tab');b.setAttribute('aria-controls',a.id);a.setAttribute('role','tabpanel');a.setAttribute('aria-labelledby',b.id);b.append(s);b.onclick=()=>pick(i);reel.append(b);});
reel.addEventListener('keydown',e=>{const b=[...reel.children],i=b.indexOf(document.activeElement),n={ArrowDown:i+1,ArrowRight:i+1,ArrowUp:i-1,ArrowLeft:i-1,Home:0,End:b.length-1}[e.key];if(n===undefined||i<0)return;e.preventDefault();const k=(n+b.length)%b.length;pick(k);b[k].focus();});
pick(0);
/* their pictures: once the guide comes near */
new IntersectionObserver((l,io)=>{if(!l.some(x=>x.isIntersecting))return;io.disconnect();[...reel.children].forEach((b,i)=>{const [src,p,z]=TH[i],u=src();Object.assign(b.style,u?{backgroundImage:`url("${u}")`,backgroundPosition:p,backgroundSize:z,backgroundRepeat:'no-repeat'}:{backgroundImage:'var(--star)',backgroundColor:'#1b1240',backgroundPosition:'50% 34%',backgroundSize:'190%'});});},{rootMargin:'900px'}).observe(reel);

/* ---- the demo in the page: idle, loading, then ready, or slow after 15 s (a late ready still counts) ---- */
const demo=q('.demo'),status=$('demo-status'),slow=q('.slow',demo),close=$('demo-close'),start=$('demo-start');let fr=null,timer=0;
const set=(s,t)=>{if(s)demo.dataset.state=s;else delete demo.dataset.state;status.textContent=t;slow.hidden=s!=='slow'&&s!=='failed';close.hidden=!s;};
const stop=()=>{clearTimeout(timer);fr?.remove();fr=null;};
const begin=()=>{if(small()||matchMedia('(pointer:coarse)').matches){location.href='/demo/';return;}stop();const mine=fr=document.createElement('iframe');mine.src='/demo/';mine.title='The Nova demo';slow.before(mine);set('loading','Starting the demo');timer=setTimeout(()=>{if(fr===mine){q('p',slow).textContent='The demo is taking longer than usual.';set('slow','The demo is taking longer than usual.');}},15000);close.focus();};
start.onclick=begin;$('demo-again').onclick=begin;close.onclick=()=>{stop();set('','');start.focus();};
addEventListener('message',e=>{if(!fr||e.origin!==location.origin||e.source!==fr.contentWindow)return;if(e.data?.type==='nova-demo-leave'){close.focus();return;}if(e.data?.type!=='nova-demo-ready')return;clearTimeout(timer);if(e.data.scene==='failed'){q('p',slow).textContent='The demo could not start in this browser.';set('failed','The demo could not start in this browser.');if(document.activeElement===close||document.activeElement===fr)$('demo-again').focus();}else{set('ready','The demo is running. F8 goes to its question, Shift+F8 leaves it.');/* its keys work at once, unless the visitor went on */if(document.activeElement===close||document.activeElement===document.body)fr.focus({preventScroll:true});}});

/* ---- /features/: the star at the top, a filter, and where you are in the list ---- */
function guidePage(){
  const top=q('.top'),V={x:.74,y:.36,r:.4,cam:3.1,fade:1,flare:.5,heat:1,born:1,turn:.6,tilt:.4},g=['#22185e','#52205a','#14405c','#643a1c'].flatMap(h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)/255));let on=true,run=false;
  const draw=now=>{run=false;if(!star||!on||document.hidden)return;const t=now/1000;V.x=small()?.5:.76;V.r=small()?.24:.4;V.y=small()?.31:.4;V.turn=STILL?.6:t*.13;star.sky(g);star.draw(STILL?2:t,V,STILL);if(!STILL)kick();},kick=()=>{if(!run){run=true;requestAnimationFrame(draw);}};
  new IntersectionObserver(l=>{on=l[0].isIntersecting;kick();}).observe(top);document.addEventListener('visibilitychange',kick);addEventListener('resize',kick);kick();
  const parts=all('.part'),links=all('.toc a'),find=$('find'),say=$('found'),none=q('.none');
  const where=()=>{let n=parts.find(p=>!p.hidden);for(const p of parts)if(!p.hidden&&p.getBoundingClientRect().top<innerHeight*.35)n=p;links.forEach(a=>{const is=n&&a.hash==='#'+n.id;if(is&&!a.hasAttribute('aria-current')&&small())a.parentElement.scrollTo({left:a.offsetLeft-20,behavior:STILL?'auto':'smooth'});is?a.setAttribute('aria-current','true'):a.removeAttribute('aria-current');});};
  let due=false;addEventListener('scroll',()=>{if(!due){due=true;requestAnimationFrame(()=>{due=false;where();});}},{passive:true});where();
  /* the filter shows every row, picture and paragraph that holds all the words, and a whole part when its title does */
  const BOX='.facts,.scroll,.steps',text=e=>e.textContent.toLowerCase(),units=p=>[...p.children].flatMap(x=>x.matches('h2')?[]:x.matches(BOX)?all('.facts>div,tbody tr,.steps>li',x.parentElement).filter(r=>x.contains(r)):[x]);
  const filter=()=>{const w=find.value.toLowerCase().split(/\s+/).filter(Boolean),has=x=>w.every(k=>x.includes(k));let n=0,m=0;
    for(const p of parts){const whole=!w.length||has(text(q('h2',p)));let hit=0;for(const u of units(p)){u.hidden=!(whole||has(text(u)));if(!u.hidden)hit++;}
      for(const x of all(BOX,p))x.hidden=!units(p).some(u=>x.contains(u)&&!u.hidden);p.hidden=!whole&&!hit;if(!p.hidden){n+=hit;m++;}}
    links.forEach(a=>{a.hidden=$(a.hash.slice(1)).hidden;});none.hidden=!w.length||m>0;say.textContent=!w.length?'':m?`${n} ${n===1?'match':'matches'} in ${m} ${m===1?'part':'parts'}`:'No matches';where();};
  /* a link, Back or Forward into a part that the filter hides brings everything back first */
  let kept='';/* a click in the side list keeps the filter */
  const reveal=h=>{const e=h.length>1&&$(h.slice(1));if(!e||!e.closest('[hidden]')&&(h===kept||!q('[hidden]',e)))return null;find.value='';filter();return e;};
  document.addEventListener('click',e=>{const a=e.target.closest('a[href*="#"]');if(a&&a.origin===location.origin&&a.pathname===location.pathname){kept=a.closest('.toc')?a.hash:'';reveal(a.hash);}},true);
  for(const n of ['popstate','hashchange'])addEventListener(n,()=>{reveal(location.hash)?.scrollIntoView();if(n==='hashchange')kept='';});
  find.addEventListener('input',filter);find.addEventListener('keydown',e=>{if(e.key==='Escape'&&find.value){find.value='';filter();}});
}
}
})();
