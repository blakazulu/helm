/* Nova's website: the star, the film, the board, the features you can try, the demo and the feature guide. No library and nothing
   from another server. The page works without this file: every scene is then a plain section with a picture (html.still, see nova.css) */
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
 float fa=a>.5&&a<1.5||a>3.5?1.:0.,fb=b>.5&&b<1.5||b>3.5?1.:0.,flat_=mix(fa,fb,smoothstep(0.,1.,m)),y=turn*(1.-flat_*.85);p.xz=mat2(cos(y),-sin(y),sin(y),cos(y))*p.xz;float q=tilt*(1.-flat_*.7);p.yz=mat2(cos(q),-sin(q),sin(q),cos(q))*p.yz;
 float d=cam-p.z,z=1./max(d,.02);vec2 o=c+p.xy*R*z*2.6;gl_Position=vec4(o.x*res.y/res.x,o.y,0.,1.);if(d<.06)gl_Position=vec4(9.);
 float blur=abs(z-1./3.1)*3.1;float sz=(k.y>1.5?1.5:2.)*dpr*H/900.*z*2.6*(1.+blur*1.1);gl_PointSize=clamp(sz,1.2,64.*dpr);soft=clamp(blur*.5,0.,1.);
 float tw=.72+.28*sin(t*(1.+r.w*2.)+r.x*40.);v=fade*tw*(k.y>1.5?.42:k.y>.5?.5:.8)*(.45+.55*smoothstep(-1.1,1.,p.z))/(1.+blur*blur*2.2)*min(1.,born*3.);}`,
 `precision mediump float;uniform vec3 col;varying float v;varying float soft;void main(){float d=length(gl_PointCoord-.5)*2.;float s=smoothstep(1.,.0,d),f=smoothstep(1.,.82,d)*.7;gl_FragColor=vec4(mix(col*1.12+.06,col,d)*v*mix(s,f,soft),1.);}`);
 const back=prog(`attribute vec2 q;varying vec2 u;void main(){u=q;gl_Position=vec4(q,0.,1.);}`,
 `precision highp float;varying vec2 u;uniform vec3 col;uniform vec2 c,res;uniform float R,t,fade,flare,heat;uniform vec3 g0,g1,g2,g3;
float h(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
void main(){vec2 p=vec2(u.x*res.x/res.y,u.y)-c;float d=length(p)/R;vec2 w=u*.5+.5;w+=.1*vec2(sin(t*.07+w.y*3.),cos(t*.06+w.x*3.));w=smoothstep(0.,1.,clamp(w,0.,1.));vec3 g=mix(mix(g2,g3,w.x),mix(g0,g1,w.x),w.y);g*=1.-.16*dot(u,u)*(1.-smoothstep(.25,.7,g.g));
 g+=col*fade*heat*(.52*exp(-d*d*9.)+.17*exp(-d*1.9));g+=vec3(1.,.95,.86)*fade*heat*.34*exp(-d*d*60.);
 g+=mix(col,vec3(.62,.5,1.),.35)*fade*flare*(exp(-abs(p.y)*90.)*exp(-abs(p.x)*1.1)*.85+exp(-abs(p.y)*16.)*exp(-abs(p.x)*1.6)*.16);
 g+=(h(gl_FragCoord.xy+fract(t)*91.)-.5)*.022;gl_FragColor=vec4(g,1.);}`);
  let s=17;const rnd=()=>(s=s*16807%2147483647)/2147483647,D=new Float32Array(n*6);for(let i=0;i<n;i++){const f=i/n;D.set([rnd(),rnd(),rnd(),rnd(),i,f>.93?2:f>.76?1:0],i*6);}
  const vb=gl.createBuffer(),qb=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,vb);gl.bufferData(gl.ARRAY_BUFFER,D,gl.STATIC_DRAW);gl.bindBuffer(gl.ARRAY_BUFFER,qb);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW);
  const S=['rest','listen','think','work','speak'],C=[[1,.77,.33],[.3,.87,.92],[1,.61,.17],[.68,.52,1],[1,.77,.33]];let sky=Array(12).fill(.06),a=0,b=0,m=0,col=[...C[0]],W=0,H=0,d=1,due=true;
  /* a new size empties the canvas, so it is taken right before the next picture is drawn: else a resize shows a black frame */
  const size=()=>{due=false;d=Math.min(devicePixelRatio||1,1.75);W=cv.width=Math.round(cv.clientWidth*d);H=cv.height=Math.round(cv.clientHeight*d);};new ResizeObserver(()=>{due=true;}).observe(cv);
  return{sky(x){sky=x;},/* from shape x to shape y, k (0 to 1) of the way. The page gives k from the scroll, so it runs back the same way */
    shape(x,y,k){a=S.indexOf(x);b=S.indexOf(y);m=a===b?0:k;},
    /* v: x, y (0 to 1), r, cam, fade, flare, heat, born, turn, tilt */
    draw(t,v,now){if(due)size();for(let i=0;i<3;i++)col[i]=C[a][i]+(C[b][i]-C[a][i])*m;gl.viewport(0,0,W,H);const asp=W/H,c=[(v.x*2-1)*asp,1-v.y*2];
      gl.disable(gl.BLEND);gl.useProgram(back.p);let u=back.u,l=gl.getAttribLocation(back.p,'q');gl.bindBuffer(gl.ARRAY_BUFFER,qb);gl.enableVertexAttribArray(l);gl.vertexAttribPointer(l,2,gl.FLOAT,false,0,0);
      gl.uniform3fv(u.col,col);gl.uniform2f(u.c,...c);gl.uniform2f(u.res,W,H);gl.uniform1f(u.R,v.r*2.6/Math.max(.9,v.cam)*1.05);gl.uniform1f(u.t,now?1:t);gl.uniform1f(u.fade,v.fade);gl.uniform1f(u.flare,v.flare);gl.uniform1f(u.heat,v.heat);for(let i=0;i<4;i++)gl.uniform3f(u['g'+i],sky[i*3],sky[i*3+1],sky[i*3+2]);gl.drawArrays(gl.TRIANGLES,0,3);
      if(v.fade<.004)return;gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE);gl.useProgram(dots.p);u=dots.u;gl.bindBuffer(gl.ARRAY_BUFFER,vb);const r=gl.getAttribLocation(dots.p,'r'),k=gl.getAttribLocation(dots.p,'k');gl.enableVertexAttribArray(r);gl.enableVertexAttribArray(k);gl.vertexAttribPointer(r,4,gl.FLOAT,false,24,0);gl.vertexAttribPointer(k,2,gl.FLOAT,false,24,16);
      gl.uniform3fv(u.col,col);gl.uniform2f(u.c,...c);gl.uniform2f(u.res,W,H);for(const [q,z] of [['t',t],['m',m],['a',a],['b',b],['cam',v.cam],['dpr',d],['H',H/d],['turn',v.turn],['tilt',v.tilt],['fade',v.fade],['born',v.born],['R',v.r]])gl.uniform1f(u[q],z);gl.drawArrays(gl.POINTS,0,n);}};
}
/* the QR code of Nova's preview window (page/script, part 460), for the sample of the Phone tab */
const QR=(()=>{
  const ECC=[0,10,16,26,18,24,16,18,22,22,26],NB=[0,1,1,1,2,2,4,4,4,5,5];
  const raw=v=>{let r=(16*v+128)*v+64;if(v>=2){const n=Math.floor(v/7)+2;r-=(25*n-10)*n-55;if(v>=7)r-=36;}return r;};
  const dataCw=v=>Math.floor(raw(v)/8)-ECC[v]*NB[v];
  const mul=(x,y)=>{let z=0;for(let i=7;i>=0;i--){z=(z<<1)^((z>>>7)*0x11D);z^=((y>>>i)&1)*x;}return z;};
  function divisor(d){const r=new Array(d).fill(0);r[d-1]=1;let root=1;
    for(let i=0;i<d;i++){for(let j=0;j<d;j++){r[j]=mul(r[j],root);if(j+1<d)r[j]^=r[j+1];}root=mul(root,2);}return r;}
  function rem(data,div){const r=div.map(()=>0);for(const b of data){const f=b^r.shift();r.push(0);div.forEach((c,i)=>{r[i]^=mul(c,f);});}return r;}
  function align(v){if(v===1)return[];const n=Math.floor(v/7)+2,step=Math.ceil((v*4+4)/(n*2-2))*2,out=[6];
    for(let i=0,p=v*4+10;i<n-1;i++,p-=step)out.splice(1,0,p);return out;}
  const MASK=[(x,y)=>(x+y)%2===0,(x,y)=>y%2===0,x=>x%3===0,(x,y)=>(x+y)%3===0,(x,y)=>(Math.floor(x/3)+Math.floor(y/2))%2===0,
    (x,y)=>x*y%2+x*y%3===0,(x,y)=>(x*y%2+x*y%3)%2===0,(x,y)=>((x+y)%2+x*y%3)%2===0];
  function matrix(text){
    const bytes=[...new TextEncoder().encode(text)];let v=1;
    for(;v<=10;v++)if(4+(v<10?8:16)+bytes.length*8<=dataCw(v)*8)break;
    if(v>10)return null;
    const bits=[],put=(val,n)=>{for(let i=n-1;i>=0;i--)bits.push((val>>>i)&1);},cap=dataCw(v)*8;
    put(4,4);put(bytes.length,v<10?8:16);for(const b of bytes)put(b,8);
    put(0,Math.min(4,cap-bits.length));put(0,(8-bits.length%8)%8);for(let p=0xEC;bits.length<cap;p^=0xEC^0x11)put(p,8);
    const data=[];for(let i=0;i<bits.length;i+=8){let b=0;for(let j=0;j<8;j++)b=b<<1|bits[i+j];data.push(b);}
    const nb=NB[v],ec=ECC[v],rc=Math.floor(raw(v)/8),nShort=nb-rc%nb,shortLen=Math.floor(rc/nb),div=divisor(ec),blocks=[];
    for(let i=0,k=0;i<nb;i++){const d=data.slice(k,k+shortLen-ec+(i<nShort?0:1));k+=d.length;const e=rem(d,div);if(i<nShort)d.push(0);blocks.push(d.concat(e));}
    const cw=[];for(let i=0;i<blocks[0].length;i++)blocks.forEach((b,j)=>{if(i!==shortLen-ec||j>=nShort)cw.push(b[i]);});
    const n=v*4+17,M=[...Array(n)].map(()=>new Array(n).fill(false)),F=[...Array(n)].map(()=>new Array(n).fill(false));
    const set=(x,y,d)=>{M[y][x]=d;F[y][x]=true;};
    for(let i=0;i<n;i++){set(6,i,i%2===0);set(i,6,i%2===0);}
    for(const [cx,cy] of [[3,3],[n-4,3],[3,n-4]])for(let dy=-4;dy<=4;dy++)for(let dx=-4;dx<=4;dx++){const x=cx+dx,y=cy+dy;if(x<0||y<0||x>=n||y>=n)continue;const d=Math.max(Math.abs(dx),Math.abs(dy));set(x,y,d!==2&&d!==4);}
    const al=align(v);al.forEach((a,i)=>al.forEach((b,j)=>{if((i===0&&j===0)||(i===0&&j===al.length-1)||(i===al.length-1&&j===0))return;
      for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++)set(a+dx,b+dy,Math.max(Math.abs(dx),Math.abs(dy))!==1);}));
    const format=mask=>{const d=(0<<3)|mask;let r=d;for(let i=0;i<10;i++)r=(r<<1)^((r>>>9)*0x537);const b=((d<<10)|r)^0x5412,bit=i=>((b>>>i)&1)===1;
      for(let i=0;i<=5;i++)set(8,i,bit(i));set(8,7,bit(6));set(8,8,bit(7));set(7,8,bit(8));for(let i=9;i<15;i++)set(14-i,8,bit(i));
      for(let i=0;i<8;i++)set(n-1-i,8,bit(i));for(let i=8;i<15;i++)set(8,n-15+i,bit(i));set(8,n-8,true);};
    format(0);
    if(v>=7){let r=v;for(let i=0;i<12;i++)r=(r<<1)^((r>>>11)*0x1F25);const b=v<<12|r;
      for(let i=0;i<18;i++){const d=((b>>>i)&1)===1,a=n-11+i%3,c=Math.floor(i/3);set(a,c,d);set(c,a,d);}}
    let i=0;
    for(let right=n-1;right>=1;right-=2){if(right===6)right=5;
      for(let vert=0;vert<n;vert++)for(let j=0;j<2;j++){const x=right-j,up=((right+1)&2)===0,y=up?n-1-vert:vert;
        if(!F[y][x]&&i<cw.length*8){M[y][x]=((cw[i>>>3]>>>(7-(i&7)))&1)===1;i++;}}}
    /* the mask with the lowest penalty (runs, 2x2 blocks, balance) */
    const apply=m=>{for(let y=0;y<n;y++)for(let x=0;x<n;x++)if(!F[y][x]&&MASK[m](x,y))M[y][x]=!M[y][x];};
    const penalty=()=>{let p=0,dark=0;
      for(let a=0;a<2;a++)for(let y=0;y<n;y++){let run=1;for(let x=1;x<=n;x++){const c=x<n&&(a?M[x][y]:M[y][x])===(a?M[x-1][y]:M[y][x-1]);if(c)run++;else{if(run>=5)p+=run-2;run=1;}}}
      for(let y=0;y<n-1;y++)for(let x=0;x<n-1;x++){const c=M[y][x];if(c===M[y][x+1]&&c===M[y+1][x]&&c===M[y+1][x+1])p+=3;}
      for(const row of M)for(const c of row)if(c)dark++;
      return p+Math.floor(Math.abs(dark*20-n*n*10)/(n*n))*10;};
    let best=0,bp=Infinity;for(let m=0;m<8;m++){apply(m);format(m);const p=penalty();if(p<bp){bp=p;best=m;}apply(m);}
    apply(best);format(best);return M;}
  /* an SVG with a quiet zone of 4 modules, dark modules on white */
  function svg(text){const M=matrix(text);if(!M)return '';const n=M.length,s=n+8;let d='';
    for(let y=0;y<n;y++)for(let x=0;x<n;x++)if(M[y][x])d+=`M${x+4} ${y+4}h1v1h-1z`;
    return `<svg viewBox="0 0 ${s} ${s}" shape-rendering="crispEdges" role="img" aria-label="QR code"><rect width="${s}" height="${s}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;}
  return{matrix,svg};
})();
(()=>{
const root=document.documentElement;
/* anything that goes wrong at the start gives the plain page back */
try{init();window.novaReady=true;}catch(e){console.error(e);root.className='still';for(const v of document.querySelectorAll('video'))v.controls=true;}
function init(){
const $=i=>document.getElementById(i),q=(s,e=document)=>e.querySelector(s),all=(s,e=document)=>[...e.querySelectorAll(s)],STILL=root.classList.contains('still');
root.classList.add('js');
const cl=(v,a=0,b=1)=>Math.min(b,Math.max(a,v)),sm=(a,b,v)=>{v=cl((v-a)/(b-a));return v*v*(3-2*v);},mix=(a,b,k)=>a+(b-a)*k,small=()=>innerWidth<861;
const pageTop=e=>{let t=0;for(;e;e=e.offsetParent)t+=e.offsetTop;return t;};/* where it stands before any tilt */

/* motion on or off: the visitor's choice here goes over the system's (the first script in the page reads it) */
for(const b of all('[data-motion]')){b.textContent=STILL?'Turn motion on':'Turn motion off';b.onclick=()=>{try{localStorage.setItem('nova-motion',STILL?'on':'off');}catch{}location.reload();};}

if(!$('console')){guidePage();return;}

/* ---- the film ---- */
const v=q('#film-video'),ch=all('[data-at]'),pl=q('[data-play]'),snd=q('[data-sound]'),big=q('[data-big]'),cc=q('[data-captions]'),ctl=q('.ctl'),lost=q('.lost'),fs=q('[data-full]'),spill=q('.spill'),sx=spill.getContext('2d'),at=ch.map(b=>+b.dataset.at),AUTO=!STILL&&!navigator.connection?.saveData;
let choice=null,near=false,cur=0,lit=0;
const chapter=()=>{const t=v.currentTime;cur=Math.max(0,at.findLastIndex(a=>t>=a-.05));const e=at[cur+1]??(v.duration||60);ch.forEach((b,i)=>{b.style.setProperty('--p',i<cur?1:i>cur?0:cl((t-at[i])/(e-at[i])));b.setAttribute('aria-current',String(i===cur));});};
const label=()=>{pl.dataset.s=v.paused?'play':'pause';pl.setAttribute('aria-label',(v.paused?'Play':'Pause')+' the film');v.loop=v.muted;snd.lastElementChild.textContent=v.muted?'Sound on':'Sound off';snd.dataset.s=v.muted?'off':'on';big.hidden=!lost.hidden||!v.paused&&!v.muted;};
const play=()=>v.play().catch(label),glow=()=>{try{sx.drawImage(v,0,0,40,24);}catch{}};
/* in full screen the page behind does not count */
const full=()=>document.fullscreenElement||v.webkitDisplayingFullscreen,gate=on=>{if(on===near||full())return;near=on;if(on&&(choice??AUTO))play();else if(!on)v.pause();};
ch.forEach((b,i)=>b.onclick=()=>{if(!lost.hidden)return;v.currentTime=at[i]+.01;choice=true;play();chapter();});
pl.onclick=()=>{choice=v.paused;v.paused?play():v.pause();};
snd.onclick=()=>{v.muted=!v.muted;if(!v.muted)v.volume=1;label();};
/* the big button: with sound, and from the start when it was running without it */
big.onclick=()=>{if(!lost.hidden)return;if(v.muted||v.ended)v.currentTime=0;v.muted=false;v.volume=1;choice=true;play();label();pl.focus({preventScroll:true});};
/* with sound the film ends once, and stays at its end until the visitor plays it again */
v.addEventListener('ended',()=>{choice=false;});
const track=()=>v.textTracks[0],ccs=()=>cc.setAttribute('aria-pressed',String(track()?.mode==='showing'));
cc.onclick=()=>{const t=track();if(t)t.mode=t.mode==='showing'?'hidden':'showing';ccs();};
if(track())track().mode='showing';ccs();
const tr=q('track',v);{const no=()=>{cc.hidden=true;};if(!tr||tr.readyState===3)no();else tr.addEventListener('error',no);}
/* the film does not load: say so, with its words and a new try */
const broken=()=>{const p=document.createElement('p'),d=document.createElement('div'),a=document.createElement('a'),b=document.createElement('button');p.textContent='The film could not load.';d.className='row';a.className=b.className='btn sm';a.href='/features/#film-text';a.textContent='Read it in words';b.type='button';b.classList.add('alt');b.textContent='Try again';b.onclick=()=>{lost.hidden=true;ctl.hidden=false;v.load();choice=true;play();pl.focus({preventScroll:true});};const had=ctl.contains(document.activeElement);d.append(a,b);lost.replaceChildren(p,d);lost.hidden=false;ctl.hidden=true;big.hidden=true;if(had)a.focus({preventScroll:true});};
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


/* it plays while enough of it is on the screen, and never by itself when the visitor wants no motion */
new IntersectionObserver(([e])=>gate(e.isIntersecting),{threshold:.35}).observe(q('.screen'));
v.controls=false;/* the page's own buttons take over */

/* ==================== Nova's own screens, as samples to try ==================== */
/* ---- the plan of a team as a map (round 103 C): Nova's own cards, states and words ---- */
const OK='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.500 4.500 4.500L19 7.500"/></svg>',LT='<span class="lt" aria-hidden="true"><i></i><i></i><i></i></span>';
const NEEDS=[['3','1'],['4','2'],['5','3'],['5','4']],COLS=[['1','2'],['3','4'],['5']];
/* [state, word, part at work (1 to 4), who is on it] */
const wait=w=>['wait',w,0,''],run=(w,at,n)=>['run',w,at,n],done=['done','Merged',5,''];
const STEPS=[
 {n:'0 of 5 tasks merged, 3 of 8 agents',t:{1:run('Building',1,'Builder 1: Building'),2:run('Building',1,'Builder 2: Building'),3:wait('Waits for task 1'),4:wait('Waits for task 2'),5:wait('Waits for tasks 3 and 4')}},
 {n:'0 of 5 tasks merged, 4 of 8 agents',need:1,t:{1:['need','Waits for you',1,'Builder 1 waits for you'],2:run('In review, round 1 of 3',3,'Reviewer 1 looks at: is a wrong entry refused'),3:wait('Waits for task 1'),4:wait('Waits for task 2'),5:wait('Waits for tasks 3 and 4')}},
 {n:'2 of 5 tasks merged, 3 of 8 agents',t:{1:done,2:done,3:run('Building',1,'Builder 3: Building'),4:run('Building',1,'Builder 4: Building'),5:wait('Waits for tasks 3 and 4')}},
 {n:'3 of 5 tasks merged, 3 of 8 agents',t:{1:done,2:done,3:run('In review, round 1 of 3',3,'Reviewer 3 looks at: does it work with a keyboard'),4:done,5:wait('Waits for task 3')}},
 {n:'4 of 5 tasks merged, 2 of 8 agents',t:{1:done,2:done,3:done,4:done,5:run('Checking',2,'Builder 5: Checking')}},
 {n:'Goal reached, waiting for your next goal',met:1,far:1,t:{1:done,2:done,3:done,4:done,5:done}}];
const PAGES={login:{goal:'Build a login page for Nebula',tasks:['Choose the look','Sign-in on the server','Login page','Password reset','Try it all together'],page:'login page',title:'Sign in',sub:'Good to see you again.',f:['Email','Password'],b:'Sign in',met:'The login page works, and a wrong password says so.'}};
function map(host,{page='login',onNeed,onMet,foot=true}={}){
  let step=-1,p=PAGES[page];host.classList.add('nvw');
  host.innerHTML=`<section class="nv tmap" aria-label="A team in Nova, with sample data"><div class="bar">${LT}<b>Team</b><span class="goal"></span><span class="num"></span><span class="mini" aria-hidden="true">Orchestrator</span><span class="mini run" aria-hidden="true">Pause</span><span class="mini run" aria-hidden="true">Stop</span><span class="mini" aria-hidden="true">Fold</span></div><div class="far"></div><div class="map" role="list" aria-label="The plan"><svg aria-hidden="true"></svg>${COLS.map(c=>`<div class="col" role="presentation">${c.map(i=>`<div class="task" role="listitem" data-t="${i}"><span class="gl" aria-hidden="true">${OK}</span><b></b><span class="st"></span><span class="trk" aria-hidden="true"><i></i><i></i><i></i><i></i></span><span class="now"></span></div>`).join('')}</div>`).join('')}</div>${foot?'<div class="foot"></div>':''}</section>`;
  const m=q('.map',host),svg=q('svg',m),card=i=>q(`[data-t="${i}"]`,m),ft=q('.foot',host);
  const lines=()=>{const w=m.offsetWidth;if(!w)return;const at=e=>{let x=0,y=0,o=e;for(;o&&o!==m;o=o.offsetParent){x+=o.offsetLeft;y+=o.offsetTop;}return{x,y,w:e.offsetWidth,h:e.offsetHeight};};
    svg.innerHTML=NEEDS.map(([a,b])=>{const A=at(card(b)),B=at(card(a)),sa=STEPS[Math.max(0,step)].t[b][0],sb=STEPS[Math.max(0,step)].t[a][0],c=sa!=='done'?'':sb==='run'?'flow':'done';
      if(B.x>=A.x+A.w){const x=A.x+A.w+4,X=B.x-4,h=(X-x)/2,y=A.y+A.h/2,Y=B.y+B.h/2;return`<path class="${c}" d="M${x} ${y}C${x+h} ${y} ${X-h} ${Y} ${X} ${Y}"/>`;}
      const y=A.y+A.h+3,Y=B.y-3,h=(Y-y)/2,x=A.x+A.w/2,X=cl(x,B.x+20,B.x+B.w-20);return`<path class="${c}" d="M${x} ${y}C${x} ${y+h} ${X} ${Y-h} ${X} ${Y}"/>`;}).join('');};
  function set(n){n=cl(n,0,STEPS.length-1);if(n===step)return;step=n;const s=STEPS[n];q('.num',host).textContent=s.n;q('.goal',host).textContent=p.goal;all('.run',q('.bar',host)).forEach(e=>e.hidden=!!s.met);q('.far',host).style.setProperty('--far',s.far??parseInt(s.n)/5);
    for(const i in s.t){const [st,w,at,now]=s.t[i],e=card(i);e.className='task '+st;q('b',e).textContent=p.tasks[i-1];q('.st',e).textContent=w;q('.now',e).textContent=now;all('.trk i',e).forEach((x,k)=>x.className=k+1<at?'ok':k+1===at?'on':'');}
    if(ft){const tag=onNeed?'button type="button"':'div',end=onNeed?'button':'div';ft.innerHTML=s.need?`<${tag} class="ndp"><span class="tx"><b>Builder 1 waits for you.</b><span>3 designs for the ${p.page} are ready. Which one?</span><small>Builder 2 goes on.</small></span><span class="go">Look at them</span></${end}>`:s.met?`<div class="ndp met"><span class="tx"><b>The goal is met</b><span>${p.met}</span><small>Nothing is pushed.</small></span>${onMet?'<button type="button" class="go">Open on a phone</button>':'<span class="go">What is next?</span>'}</div>`:'';if(s.need&&onNeed)q('.ndp',ft).onclick=onNeed;if(s.met&&onMet)q('.go',ft).onclick=onMet;}
    lines();}
  new ResizeObserver(()=>requestAnimationFrame(lines)).observe(m);set(0);return{set,get step(){return step;},page(x){p=PAGES[x];const n=step;step=-1;set(n);}};}

/* ---- the sample designs, as a computer or a phone shows them ---- */
const mock=(k,page='login',ph)=>{const p=PAGES[page];return`<div class="mkw"><div class="mk mk-${k}${ph?' ph':''}"><header><b>Nebula</b>${k==='b'?'':'<span>Pricing</span><span>Help</span>'}</header><div class="f"><b class="h">${p.title}</b><p>${p.sub}</p><div class="fl">${p.f.map(l=>`<label class="${l==='Message'?'ta':''}">${l}<i></i></label>`).join('')}<div class="go">${p.b}</div></div></div></div></div>`;};
const phone=(k,page)=>`<div class="phone" role="img" aria-label="The chosen design on a phone"><div class="scr">${mock(k,page,true)}</div></div>`;
function picker(host,{page='login',at='b',onPick,onUse,onBack}={}){
  let cur=at;host.classList.add('nvw');host.innerHTML=`<section class="nv" aria-label="Picking a mockup in Nova, with sample designs"><div class="bar">${LT}<b>Builder 1</b><span class="goal">Choose the look</span>${onBack?'<button type="button" class="mini keep bk">Back to the plan</button>':'<span class="mini">Back to the plan</span>'}</div><div class="pick"><div class="pq" role="status"><b class="q"></b><small>Builder 2 goes on.</small></div><div class="pk"><div class="bigm"></div><div class="side" role="group" aria-label="Mockups">${['a','b','c'].map(k=>`<button type="button" class="pi" data-k="${k}"><span class="th"></span><b>${k.toUpperCase()}</b></button>`).join('')}</div></div><div class="pa"><input type="text" aria-label="Add a wish, or say what should change" placeholder="Add a wish, or say what should change"><button type="button" class="mini again">Ask for another round</button><button type="button" class="mini pri use"></button></div></div></section>`;
  const draw=()=>{q('.bigm',host).innerHTML=mock(cur,page);all('.pi',host).forEach(b=>b.setAttribute('aria-pressed',b.dataset.k===cur));q('.use',host).textContent='Use '+cur.toUpperCase();};
  const full=()=>{q('.q',host).textContent=`3 designs for the ${PAGES[page].page} are ready. Which one?`;all('.pi',host).forEach(b=>{q('.th',b).innerHTML=mock(b.dataset.k,page);});draw();};
  all('.pi',host).forEach(b=>b.onclick=()=>{cur=b.dataset.k;draw();onPick?.(cur);});q('.use',host).onclick=()=>{onUse?.(cur);};if(onBack)q('.bk',host).onclick=onBack;q('.again',host).onclick=()=>{const i=q('input',host);if(!i.value.trim())return i.focus();q('.q',host).textContent='This is a sample. In Nova, the builder gets your wish and saves new designs.';i.value='';};
  full();return{page(x){page=x;full();},get at(){return cur;},set(k){cur=k;draw();}};}
/* the Phone tab of Nova's preview window */
function qr(host,k='b'){host.classList.add('nvw');const set=x=>{const u=`http://192.168.1.20:8124/${{a:'a-quiet',b:'b-split',c:'c-night'}[x]}.html`;host.innerHTML=`<section class="nv" aria-label="The Phone tab in Nova, with a sample address"><div class="bar">${LT}<div class="tabs"><span>Mockups</span><span class="on">Phone</span><span>Server</span></div></div><div class="qrp"><div class="qr">${QR.svg(u)}</div><span>On a phone on the same Wi-Fi</span><code>${u.replace("//","//<wbr>").replace(/\/([^/]*)$/,'/<wbr><span>$1</span>')}</code><small>A sample code: it opens nothing.</small></div></section>`;};set(k);return{set};}


/* ---- the console: one window, and the features that pass it ---- */
const con=$('console'),cs=q('.cs'),deck=all('.deck>div'),N=deck.length,rail=q('.rail'),hero=q('.hero'),txt=q('.hero .txt'),bd=q('.bd'),im=q('.bd img'),said=$('console-said');
/* the pictures in these three stand in for them until here, and stay when scripts do not run */
const host=i=>{const h=document.createElement('div');q('.shot',deck[i]).replaceWith(h);return h;};
const m=map(host(0),{onNeed:()=>{to(2,true);said.textContent='Three designs are ready. Pick one.';}});
const pkh=host(2),two=host(3);two.className='both';two.innerHTML='<div></div><div></div>';
const Q=qr(two.firstElementChild,'b'),show=k=>{two.lastElementChild.innerHTML=phone(k,'login');Q.set(k);};show('b');
picker(pkh,{at:'b',onPick:show,onBack:()=>to(0,true),onUse:k=>{show(k);to(3,true);said.textContent=`You chose ${k.toUpperCase()}. It is on the sample phone now.`;}});
/* the headline stands still on a phone. The console also does in a window too low for it, where nobody could reach the end of a feature (nova.css asks for the same windows) */
const LOW=matchMedia('(max-width:860px),(max-height:620px),(max-width:1100px) and (max-height:900px)'),still=()=>small()||STILL,plain=()=>LOW.matches||STILL;
/* to feature i. keys: a button that was pressed is gone in a moment, so the keyboard goes on at the feature */
function to(i,keys){
  const e=plain()?q('h3',deck[i]):q('button',rail.children[i]);
  if(plain())scrollTo({top:pageTop(deck[i])-90,behavior:STILL?'auto':'smooth'});else scrollTo({top:pageTop(con)+(i+.5)/N*(con.offsetHeight-innerHeight),behavior:'smooth'});
  if(keys)e.focus({preventScroll:true});}
deck.forEach((d,i)=>{const h=q('h3',d),p=q('p',d),li=document.createElement('li'),b=document.createElement('button'),t=p.cloneNode(true),box=document.createElement('div');h.tabIndex=-1;
  b.type='button';b.textContent=h.textContent;b.onclick=()=>to(i);box.className='d';box.append(document.createElement('div'));box.firstElementChild.append(t);li.append(document.createElement('i'),b,box);rail.append(li);});
const lis=[...rail.children],tabs=lis.map(l=>q('button',l));let tall=false,wide=false,at0=-1;
/* up and down go through the list. At its ends they scroll the page again */
rail.addEventListener('keydown',e=>{const i=tabs.indexOf(document.activeElement),n=i+({ArrowDown:1,ArrowUp:-1}[e.key]||0);if(i<0||n===i||!tabs[n]||e.ctrlKey||e.altKey||e.metaKey||e.shiftKey)return;e.preventDefault();to(n,true);});
/* the headline is gone from view further down, but not for the Tab key: it comes back with it */
txt.addEventListener('focusin',()=>{if(!still()&&scrollY>innerHeight*.25)scrollTo({top:0,behavior:'smooth'});});

/* ---- the star: ONE line through the whole page. Each key says how it looks when its place on the page reaches its place on the
   screen, and between two keys all of it goes over with the scroll: where it is, its size, its camera, its shape, its color and the
   sky. No scene takes over from another and nothing runs by a clock of its own, so it looks the same on the way down and on the way up.
   key: {el, at (0 to 1 of its height), view (0 to 1 of the screen), v, m (what is other on a phone), s (its shape), sky (top left,
   top right, bottom left, bottom right)} ---- */
const hx=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)/255),BASE={x:.5,y:.4,r:.4,cam:3.1,fade:1,flare:.4,heat:1,tilt:.4};
const O=['#1c1d21','#202126','#08080a','#0a0a0c'],T=O,B=O,U=O,W=O,D=['#18191d','#1b1c20','#0a0a0c','#0c0c0e'],R=D;
/* a phone has text where the star would be: it leaves with the headline and stays faint behind the features */
/* where it stands behind the window for each feature, and its shape there */
const SPOT=[[.66,.24,'work',T],[.97,.26,'listen',B],[.68,.87,'think',U],[.95,.76,'speak',B],[.64,.17,'listen',O],[.96,.5,'rest',W]];
const more=$('more'),end=$('get');
const KEYS=[
 {el:hero,at:0,view:0,v:{x:.5,y:.5,r:.3,flare:.9,tilt:.55},m:{y:.2,r:.23},s:'rest',sky:O},
 {el:hero,at:1,view:1,v:{y:.1,r:.6,cam:2.2,fade:.55,flare:.7,heat:1.1},m:{y:-.24,r:.26,fade:.5,flare:.3},s:'speak',sky:U},
 {el:q('.screen'),view:.5,v:{y:.47,r:.72,cam:1.6,fade:.42,flare:.7,heat:1.3},m:{r:.4},s:'speak',sky:T},
 {el:q('.screen'),at:1,view:.1,v:{y:.4,r:.5,cam:2.4,fade:.75,flare:.5},m:{r:.3,y:.12,fade:.14,flare:.05},s:'speak',sky:T},
 ...SPOT.map(([x,y,s,sky],i)=>({el:con,at:(i+.5)/N*(1-1/7.2),view:0,v:{x,y,r:.42,cam:2.9,fade:.55,flare:.15,heat:.8},m:{x:.5,y:.12,r:.3,fade:.14,flare:.05},s,sky})),
 {el:con,at:1,view:1,v:{x:.7,y:.36,r:.44,cam:2.9,fade:.5,flare:.15,heat:.9},m:{x:.5,y:.2,r:.3,fade:.16},s:'speak',sky:W},
 {el:more,at:0,view:.38,v:{y:.3,r:.6,fade:.4,flare:0},s:'speak',sky:D},
 /* people read here: only the sky stays */
 {el:more,at:0,view:-.15,v:{y:.16,r:.7,fade:0,flare:0},s:'speak',sky:D},
 {el:$('faq'),at:1,view:.95,v:{x:.3,y:1.2,r:.62,cam:3,fade:0,flare:0,tilt:.2},m:{x:.5},s:'speak',sky:D},
 {el:end,at:.62,view:.62,v:{x:.3,y:1.06,r:.62,cam:3,fade:.75,flare:.2,heat:1.2,tilt:.2},m:{r:.4,x:.5},s:'speak',sky:R}].map(k=>({...k,sky:k.sky.flatMap(hx)}));
/* a critically damped spring (no overshoot), the same at 60 and 144 frames a second */
const spring=(o,to,T,dt)=>{const w=2/T,d=o.x-to,e=Math.exp(-w*dt),k=(o.v+w*d)*dt;o.v=(o.v-w*k)*e;o.x=to+(d+k)*e;return o.x;};
const cv=$('star'),nav=q('.nav');let star=null;
const light=()=>{try{star=novaStar3D(cv,small()?15000:26000);}catch(e){console.warn(e);star=null;}root.classList.toggle('gl',!!star);};
/* no WebGL, or the graphics card went away: the drawn star of nova.css and plain grounds take its place */
light();cv.addEventListener('webglcontextlost',e=>{e.preventDefault();star=null;root.classList.remove('gl');});cv.addEventListener('webglcontextrestored',()=>{light();kick();});
let P=[],last=0,moved=true;const s={x:scrollY,v:0},ml={x:0,v:0},mt={x:0,v:0};let clock=0,mx=0,my=0;
const place=()=>{const H=innerHeight;let was=-1e9;P=KEYS.map(k=>was=Math.max(was+1,pageTop(k.el)+(k.at??.5)*k.el.offsetHeight-(k.view??.5)*H));moved=true;};
/* where the features stand under each other, the star is faint: there is text on it */
const val=k=>({...BASE,...k.v,...(small()?k.m:plain()&&k.el===con?{fade:.16,flare:0}:null)});
/* the look at scroll S */
const look=S=>{let i=0;while(i<P.length-2&&S>P[i+1])i++;const k=sm(P[i],P[i+1],S),A=KEYS[i],Z=KEYS[i+1],a=val(A),b=val(Z),V={};
  for(const n in BASE)V[n]=n==='cam'||n==='r'?Math.exp(mix(Math.log(a[n]),Math.log(b[n]),k)):mix(a[n],b[n],k);
  /* at the start it rises from behind the board's edge */
  if(!still()){const w=1-sm(0,innerHeight*.5,S);if(w>0)V.y=mix(V.y,(bd.getBoundingClientRect().top+4)/innerHeight,w);}
  return{V,a:A.s,b:Z.s,k,sky:A.sky.map((c,j)=>mix(c,Z.sky[j],k))};};
/* the page can move under the star: a resize, a turned phone, a link far down. Then it goes out, moves unseen and lights up again */
let shown=null,dim=1,out=false;
const far=(a,b)=>a.a!==b.a||a.b!==b.b||Math.abs(a.k-b.k)>.12||['x','y','fade'].some(n=>Math.abs(a.V[n]-b.V[n])>.05)||Math.abs(Math.log(a.V.r/b.V.r))>.12;
function draw(now){
  /* a slow frame, or a tab that was away, must not throw the star forward */
  const dt=last?Math.min(.05,Math.max(0,(now-last)/1000)):.016,t=clock+=dt;last=now;
  if(STILL)s.x=scrollY;else{if(Math.abs(scrollY-s.x)>innerHeight*2.6){s.x=scrollY;s.v=0;moved=true;}spring(s,scrollY,.26,dt);}
  const S=s.x;frame(S);let L=look(S);
  if(shown&&!STILL){if(moved&&!out&&far(shown,L))out=true;
    if(out){dim-=dt/.16;if(dim<=0){dim=0;out=false;}}else if(dim<1)dim=Math.min(1,dim+dt/.35);
    const g=dt/.2;L={...(out?shown:L),sky:out||dim<1?shown.sky.map((c,j)=>c+(L.sky[j]-c)*Math.min(1,g)):L.sky};}
  moved=false;shown=L;const V={...L.V};V.fade*=dim;
  V.born=STILL?1:cl((t-.15)/1.5);if(!STILL&&t<3){const c=cl(V.flare/.4);V.flare+=2.6*c*(1-sm(.4,2.8,t))*sm(.05,.4,t);V.heat+=1.2*c*(1-sm(.3,2.2,t));}
  V.turn=STILL?.5:.55*Math.sin(t*.11)+spring(ml,mx,.5,dt)*.3;if(!STILL)V.tilt+=spring(mt,my,.5,dt)*.16;
  if(star){star.sky(L.sky);star.shape(L.a,L.b,L.k);star.draw(STILL?2:t,V,STILL);}
  nav.classList.toggle('day',star?L.sky.slice(0,6).reduce((a,b)=>a+b)/6>.52:more.getBoundingClientRect().top<40);nav.classList.toggle('over',scrollY>innerHeight*.12);
  if(near&&!v.paused&&now-lit>90){lit=now;glow();}}
/* the headline, the board and the window of the console */
function frame(S){
  const H=innerHeight;
  if(still()){if(tall){tall=false;for(const e of [txt,bd,im])e.removeAttribute('style');}}
  else{tall=true;
    const p=cl(S/(hero.offsetHeight-H)),e=sm(0,.8,p),o=1-sm(.1,.45,p);txt.style.opacity=o.toFixed(3);txt.style.pointerEvents=o<.4?'none':'';txt.style.transform=`translateY(${(-p*H*.32).toFixed(1)}px)`;
    const from=Math.max(H*.52,txt.offsetTop+txt.offsetHeight+44),fin=(H-bd.offsetHeight)/2+26;bd.style.transform=`translateY(${mix(from,fin,e).toFixed(1)}px)`;im.style.transform=`rotateX(${mix(24,0,e).toFixed(3)}deg) scale(${mix(.94,1,e).toFixed(4)})`;}
  if(plain()){m.set(1);if(wide){wide=false;for(const e of [cs,...deck])e.removeAttribute('style');lis.forEach((l,k)=>{l.removeAttribute('data-on');tabs[k].removeAttribute('aria-current');});deck.forEach(d=>d.classList.remove('on'));at0=-1;}return;}
  wide=true;
  const c=pageTop(con);cs.style.opacity=sm(.46,.84,(c+con.offsetHeight-S)/H).toFixed(3);
  const n=cl((S-c)/(con.offsetHeight-H))*N,i=Math.min(N-1,Math.floor(n));
  /* the window changes in a short time of its own (nova.css), not by the scroll: nobody can stop between two of them */
  if(i!==at0){at0=i;deck.forEach((d,k)=>{d.classList.toggle('on',k===i);d.style.transform=k===i?'none':`translateY(${k<i?-46:46}px) scale(.97)`;});lis.forEach((l,k)=>{l.toggleAttribute('data-on',k===i);k===i?tabs[k].setAttribute('aria-current','true'):tabs[k].removeAttribute('aria-current');});}
  lis.forEach((l,k)=>l.firstElementChild.style.setProperty('--p',cl(n-k).toFixed(4)));
  m.set(n<.16?0:n<.62?1:n<.72?2:n<.8?3:n<.9?4:5);}
let on=false;function kick(){if(!on&&!document.hidden){on=true;requestAnimationFrame(tick);}}
function tick(now){on=false;draw(now);if(!STILL)kick();}
place();new ResizeObserver(()=>{place();kick();}).observe(document.body);addEventListener('resize',()=>{place();kick();});document.fonts?.ready.then(()=>{place();kick();});
addEventListener('pointermove',e=>{mx=e.clientX/innerWidth-.5;my=e.clientY/innerHeight-.5;},{passive:true});
if(STILL)for(const e of ['scroll','load'])addEventListener(e,kick,{passive:true});
document.addEventListener('visibilitychange',()=>{last=0;kick();});kick();

/* ---- the demo in the page: idle, loading, then ready, or slow after 15 s (a late ready still counts) ---- */
const demo=q('.demo'),status=$('demo-status'),slow=q('.slow',demo),close=$('demo-close'),start=$('demo-start');let fr=null,timer=0;
const set=(s,t)=>{if(s)demo.dataset.state=s;else delete demo.dataset.state;status.textContent=t;slow.hidden=s!=='slow'&&s!=='failed';close.hidden=!s;};
const stop=()=>{clearTimeout(timer);fr?.remove();fr=null;};
const begin=()=>{if(small()||matchMedia('(pointer:coarse)').matches){location.href='/demo/';return;}stop();const mine=fr=document.createElement('iframe');mine.src='/demo/';mine.title='The Nova demo';slow.before(mine);set('loading','Starting the demo');timer=setTimeout(()=>{if(fr===mine){q('p',slow).textContent='The demo is taking longer than usual.';set('slow','The demo is taking longer than usual.');}},15000);close.focus();};
start.onclick=begin;$('demo-again').onclick=begin;close.onclick=()=>{stop();set('','');start.focus();};
addEventListener('message',e=>{if(!fr||e.origin!==location.origin||e.source!==fr.contentWindow)return;if(e.data?.type==='nova-demo-leave'){close.focus();return;}if(e.data?.type!=='nova-demo-ready')return;clearTimeout(timer);if(e.data.scene==='failed'){q('p',slow).textContent='The demo could not start in this browser.';set('failed','The demo could not start in this browser.');if(document.activeElement===close||document.activeElement===fr)$('demo-again').focus();}else{set('ready','The demo is running. F8 goes to its question, Shift+F8 leaves it.');/* its keys work at once, unless the visitor went on */if(document.activeElement===close||document.activeElement===document.body)fr.focus({preventScroll:true});}});


/* ---- /features/: the star at the top, a filter, and where you are in the list ---- */
function guidePage(){
  let star=null;try{star=novaStar3D($('star'),small()?15000:26000);}catch(e){console.warn(e);}
  /* a lost picture card leaves the drawn star of nova.css */$('star').addEventListener('webglcontextlost',()=>{star=null;});
  const top=q('.top'),V={x:.74,y:.36,r:.4,cam:3.1,fade:1,flare:.5,heat:1,born:1,turn:.6,tilt:.4},g=['#1c1d21','#202126','#08080a','#0a0a0c'].flatMap(h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)/255));let on=true,run=false;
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
