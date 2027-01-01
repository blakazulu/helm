import*as T from'three';
import{mergeGeometries,mergeVertices}from'three/examples/jsm/utils/BufferGeometryUtils.js';
import{clamp,lerp,smooth,TAU}from'./util.js';
/* The cast: every model is one mesh with its colors in the corners (linear light). Forward is +z, the water line y = 0. */
const paint=(ge,c)=>{ge=ge.index?ge.toNonIndexed():ge;for(const k of Object.keys(ge.attributes))if(k!=='position'&&k!=='normal')ge.deleteAttribute(k);const p=ge.attributes.position,n=ge.attributes.normal,a=new Float32Array(p.count*3);for(let i=0;i<p.count;i++)a.set(typeof c==='function'?c(p.getX(i),p.getY(i),p.getZ(i),n.getX(i),n.getY(i),n.getZ(i)):c,i*3);ge.setAttribute('color',new T.BufferAttribute(a,3));return ge;};
/* a ball pushed into shape by f(x,y,z) */
const blob=(c,f,s=36)=>{const g=new T.SphereGeometry(1,s,Math.round(s*.66));g.deleteAttribute('uv');g.deleteAttribute('normal');const m=mergeVertices(g,1e-4),p=m.attributes.position;for(let i=0;i<p.count;i++){const v=f(p.getX(i),p.getY(i),p.getZ(i));p.setXYZ(i,v[0],v[1],v[2]);}m.computeVertexNormals();return paint(m,c);};
const egg=(c,rx,ry,rz,x=0,y=0,z=0,s=20,e=[0,0,0])=>paint(new T.SphereGeometry(1,s,Math.round(s*.7)).scale(rx,ry,rz).rotateX(e[0]).rotateY(e[1]).rotateZ(e[2]).translate(x,y,z),c),
  box=(c,w,h,d,x,y,z,e=[0,0,0])=>paint(new T.BoxGeometry(w,h,d).rotateX(e[0]).rotateY(e[1]).rotateZ(e[2]).translate(x,y,z),c),
  cone=(c,r,h,x,y,z,e=[0,0,0],r2=0,s=14)=>paint(new T.CylinderGeometry(r2,r,h,s).rotateX(e[0]).rotateY(e[1]).rotateZ(e[2]).translate(x,y,z),c),
  tube=(c,pts,r,n=28,k=12,closed=false)=>paint(new T.TubeGeometry(new T.CatmullRomCurve3(pts.map(p=>new T.Vector3(...p)),closed),n,r,k,closed),c),
  slab=(c,pts,d,m,curve=true)=>{const s=new T.Shape();if(curve){s.moveTo(...pts[0]);s.splineThru([...pts.slice(1),pts[0]].map(p=>new T.Vector2(...p)));}else{pts.forEach((p,i)=>i?s.lineTo(...p):s.moveTo(...p));s.closePath();}const g=new T.ExtrudeGeometry(s,{depth:d,bevelEnabled:true,bevelSize:d*.3,bevelThickness:d*.3,bevelSegments:2,curveSegments:14});g.translate(0,0,-d/2);if(m)m(g);return paint(g,c);},
  both=f=>[f(1),f(-1)].flat(),all=(...a)=>{const g=mergeGeometries(a.flat(9));g.computeBoundingSphere();return g;};
const mir=g=>{g.scale(-1,1,1);for(const k of Object.keys(g.attributes)){const a=g.attributes[k],n=a.itemSize;for(let i=0;i<a.count;i+=3)for(let j=0;j<n;j++){const p=(i+1)*n+j,q=(i+2)*n+j,t=a.array[p];a.array[p]=a.array[q];a.array[q]=t;}}};
const BK=[.012,.012,.014],WH=[.86,.86,.84];
/* two round eyes with somewhere to look */
const eyes=(x,y,z,r,look=[0,0],lid=null)=>both(s=>[egg(WH,r,r,r,s*x,y,z,18),egg(BK,r*.52,r*.52,r*.35,s*x+look[0]*r*.4+s*r*.12,y+look[1]*r*.4,z+r*.80,14),egg([1,1,1],r*.15,r*.15,r*.1,s*x+s*r*.12+r*.18,y+r*.2+look[1]*r*.4,z+r*1.10,8),lid?egg(lid,r*1.08,r*1.08,r*1.08,s*x,y+r*.42,z-r*.12,16):[]]);

const duck=(Y,O,bad)=>all(
  blob(Y,(x,y,z)=>{const t=smooth(-.25,-1,z),k=1-t*.55;return[x*.98*k,y*.72+(y<0?-y*.18:0)+t*t*.62+.12,z*1.18];},40),
  egg(Y,.60,.58,.58,0,1.12,.50,28),blob(O,(x,y,z)=>[x*.31*(1-.25*Math.max(z,0)),.98+y*.10+Math.max(z,0)**2*.10,1.04+z*.34],22),blob(O.map(v=>v*.6),(x,y,z)=>[x*.25,.885+y*.07,.98+z*.25],16),
  both(s=>[blob(Y.map(v=>v*.88),(x,y,z)=>{const t=smooth(0,-1,z);return[s*(.90-t*.20)+x*.14,.34+y*.34+t*.30,-.12+z*.60];},20),egg(BK,.105,.135,.08,s*.27,1.24,.96,14,[-.2,s*.4,0]),egg([1,1,1],.035,.035,.03,s*.27+.03,1.30,1.03,8),
    bad?box(BK,.36,.085,.10,s*.24,1.455,.97,[0,0,s*.50]):[]]),
  bad?[tube([.35,.28,.18],[[0,1.66,.45],[.03,1.85,.42],[.14,1.98,.36],[.22,2.12,.40]],.045,12,8),cone([.05,.05,.05],.16,.16,0,1.70,.46)]:[]);
const shark=()=>{const G=[.085,.12,.16],B=[.62,.64,.64],top=(x,y,z)=>y>-.05+.12*Math.sin(z*1.1)?G:B;
  return all(blob(top,(x,y,z)=>{const t=smooth(.3,-1,z),n=smooth(.35,1,z);return[x*.80*(1-t*.86)*(1-n*.12),y*.80*(1-t*.80)+(y<-.1?n*.38:n*.10),z*3+.1];},44),
    /* a mouth far too big for it */
    blob([.42,.02,.025],(x,y,z)=>[x*.60,-.40+y*.32,1.95+z*.80],24),blob(B,(x,y,z)=>[x*.68,-.86+y*.17+smooth(0,-1,z)*.34,1.55+z*1.12],24),
    ...[...Array(9)].map((_,i)=>{const a=lerp(-1.25,1.25,i/8),x=Math.sin(a)*.58,z=1.95+Math.cos(a)*.80;return[cone(WH,.10,.30,x,-.36,z,[Math.PI,0,0],0,6),cone(WH,.09,.24,x*1.04,-.66,z-.12,[0,0,0],0,6)];}),
    slab(G,[[-.75,0],[.60,0],[-.45,1.45],[-.95,1.55]],.10,g=>g.rotateY(-Math.PI/2).translate(0,.62,.15)),
    slab(G,[[.55,0],[-.55,1.25],[-1.0,1.35],[-.55,0],[-.95,-.85],[-.60,-.85]],.09,g=>g.rotateY(-Math.PI/2).translate(0,.08,-2.75)),
    both(s=>[slab(G,[[0,0],[.95,-.75],[1.10,-1.05],[-.05,-.72]],.09,g=>{g.rotateX(Math.PI/2);if(s<0)mir(g);g.translate(s*.55,-.32,.75);}),egg(WH,.17,.19,.14,s*.52,.34,1.98,14),egg(BK,.085,.10,.08,s*.60,.33,2.08,10),box(G,.40,.08,.30,s*.52,.53,2.0,[.1,0,s*.42])]));};
const whale=()=>{const D=[.028,.085,.18],L=[.55,.60,.62];
  return all(blob((x,y,z)=>y<-.45-.10*z*.2?(Math.sin(x*7)>.55?L.map(v=>v*.55):L):D,(x,y,z)=>{const t=smooth(.15,-1,z),n=smooth(.1,1,z);return[x*2.5*(1-t*.88),y*2.25*(1-t*.82)+t*.9-(y<0?n*.35:0),z*6.4];},56),
    both(s=>[tube([.012,.03,.06],[[s*.2,-.35,6.25],[s*1.55,-.45,5.0],[s*2.12,-.15,3.6],[s*2.38,.55,2.5]],.085,26,8),egg(WH,.34,.36,.24,s*2.06,.85,3.30,16),egg(BK,.17,.19,.14,s*2.26,.82,3.40,12),
      slab(D,[[0,0],[2.4,-1.0],[2.9,-1.9],[1.6,-1.6],[-.1,-1.2]],.22,g=>{g.rotateX(Math.PI/2);if(s<0)mir(g);g.translate(s*2.0,-.9,1.9);}),
      slab(D,[[0,.3],[1.5,.2],[2.6,-.9],[1.5,-.75],[0,-.7]],.20,g=>{g.rotateX(Math.PI/2);if(s<0)mir(g);g.translate(0,.95,-6.0);})]),
    cone([.02,.05,.10],.35,.14,0,2.28,2.3,[0,0,0],.28));};
const moose=()=>{const F=[.17,.085,.038],M=[.26,.15,.085],A=[.66,.48,.24];
  return all(blob(F,(x,y,z)=>[x*.95,y*.75+.10+smooth(-.2,.7,z)*.55*Math.max(y,0),z*1.9-1.1],32),blob(F,(x,y,z)=>[x*.46,.95+y*.75+z*.35,.95+z*.75],22),
    blob((x,y,z)=>z>2.75?M:F,(x,y,z)=>{const n=smooth(-.1,1,z);return[x*(.42+n*.10),1.62+y*(.44+n*.10)-n*.42-z*.10,2.10+z*1.15];},30),
    both(s=>[egg(BK,.09,.13,.07,s*.24,1.38,3.24,10),egg(F,.10,.36,.16,s*.52,2.02,1.42,12,[0,0,-s*1.0]),
      slab(A,[[.10,0],[.55,.28],[1.10,.40],[1.25,1.05],[1.48,.62],[1.72,1.32],[1.92,.72],[2.22,1.20],[2.22,.42],[2.42,.30],[2.10,-.10],[1.55,-.32],[.90,-.22]],.10,g=>{if(s<0)mir(g);g.rotateX(-.35).translate(0,2.12,1.42);},false),cone(A,.13,.50,s*.22,2.10,1.44,[0,0,-s*1.05],.10)]),
    eyes(.32,1.93,2.02,.17,[0,-.4],F),egg(F,.13,.42,.16,0,.78,1.72,12),egg(F,.10,.16,.12,0,.55,-3.0,10));};
const cow=()=>{const W=[.80,.78,.74],P=[.85,.33,.30],spots=[[.9,.5,.6,.62],[-.8,.7,-.5,.70],[.7,-.1,-1.1,.5],[-.6,-.2,.9,.55],[.1,1,-.1,.55],[-.9,.1,.2,.4]],c=(x,y,z)=>spots.some(s=>(x-s[0])**2+(y-s[1])**2+(z-s[2])**2<s[3]**2)?BK:W;
  return all(blob(c,(x,y,z)=>[x*.98,y*.86-(y<0?.10*(1-z*z):0),z*1.62],56),blob(W,(x,y,z)=>[x*.42,.62+y*.42,1.72+z*.52],20),blob((x,y,z)=>z>2.72?P:x>.12?BK:W,(x,y,z)=>{const n=smooth(-.2,1,z);return[x*(.46-n*.06),1.02+y*(.44-n*.08)-n*.20,2.25+z*.78];},34),
    both(s=>[egg(BK,.05,.07,.05,s*.16,.86,3.00,8),egg(s>0?BK:W,.30,.12,.17,s*.66,1.22,1.84,12,[0,0,-s*.35]),cone([.70,.62,.45],.10,.38,s*.28,1.58,1.86,[0,0,-s*.5],.02),
      [1,-1].map(f=>[cone(W,.20,1.25,s*(.72),-1.02,f*.98,[-f*.55,0,s*.42],.17),cone(BK,.22,.24,s*.98,-1.58,f*1.32,[-f*.55,0,s*.42],.20)])]),
    eyes(.27,1.28,2.36,.19,[0,.25]),egg(P,.42,.26,.46,0,-.88,-.62,16),[[-.16,-.45],[.16,-.45],[-.16,-.80],[.16,-.80]].map(([x,z])=>cone(P,.06,.20,x,-1.16,z)),tube(W,[[0,.45,-1.55],[0,.9,-1.95],[.25,1.35,-2.05],[.55,1.25,-2.0]],.055,16,8),egg(BK,.13,.17,.13,.62,1.18,-2.0,10));};
const piano=()=>{const B=[.010,.010,.012],G=[.62,.36,.06],S=[[-1.5,1.55],[1.5,1.55],[1.5,.2],[1.1,-.5],[.35,-.95],[.05,-1.75],[-.65,-2.05],[-1.35,-1.75],[-1.5,-.6]],flat=y=>g=>g.rotateX(Math.PI/2).translate(0,y,0);
  return all(slab(B,S,.62,flat(0),false),slab(G,S.map(p=>[p[0]*.90,p[1]*.84-.12]),.05,flat(.42),false),
    slab(B,S,.07,g=>g.translate(1.5,0,0).rotateX(Math.PI/2).rotateZ(.85).translate(-1.5,.42,0),false),box([.28,.16,.05],.05,1.75,.05,.35,1.15,-.1,[0,0,-.5]),
    box(B,3.0,.16,.62,0,-.02,1.86),box(WH,2.72,.10,.44,0,.10,1.90),[...Array(19)].filter((_,i)=>![2,6,9,13,16].includes(i)).map((i,k)=>{const q=[0,1,3,4,5,7,8,10,11,12,14,15,17,18][k];return box(B,.075,.10,.26,-1.26+q*.14,.18,1.80);}),
    [...Array(18)].map((_,i)=>box([.10,.10,.10],.012,.012,.43,-1.29+i*.152,.152,1.90)),[[-1.2,1.2],[1.2,1.2],[-.6,-1.5]].map(([x,z])=>[cone(B,.10,1.15,x,-.95,z,[0,0,0],.16),egg(G,.11,.11,.11,x,-1.55,z,12)]),box(B,1.6,.75,.06,0,.80,1.10,[-.25,0,0]),box(WH,.9,.6,.02,0,.86,1.16,[-.25,0,0]));};
const tub=()=>{const pr=[[.02,-.82],[.60,-.80],[.86,-.55],[.98,0],[1.04,.52],[1.14,.62],[1.12,.70],[.98,.66],[.92,.40],[.84,-.10],[.70,-.52],[.02,-.58]].map(p=>new T.Vector2(...p)),G=[.66,.40,.09],Y=[1,.60,.02],g=new T.LatheGeometry(pr,48);g.scale(1.05,1,1.95);
  return all(paint(g,WH),egg([.30,.72,.80],.94,.04,1.76,0,.34,0,30),both(s=>[1,-1].map(f=>[egg(G,.17,.13,.20,s*.62,-.98,f*1.1,12),egg(G,.13,.20,.13,s*.60,-.82,f*1.05,12)])),tube(G,[[0,.6,-1.95],[0,1.15,-1.95],[0,1.35,-1.70],[0,1.18,-1.48]],.075,18,10),both(s=>egg(G,.12,.12,.12,s*.32,.80,-1.98,12)),
    [...Array(16)].map((_,i)=>{const a=i*2.4,r=.25+(i%5)*.14;return egg([.92,.95,.97],r*.62,r*.5,r*.62,Math.cos(a)*(.30+i%3*.18),.42,Math.sin(a)*(.6+i%4*.24),12);}),egg(Y,.22,.17,.28,.25,.66,.9,14),egg(Y,.14,.14,.14,.25,.88,1.02,12),egg([1,.17,.01],.08,.03,.10,.25,.86,1.17,8));};
const cheese=()=>{const Y=[1,.52,.06],H=[.62,.26,.02],R=[.42,.018,.012],w=.62,g=new T.CylinderGeometry(1.4,1.4,.95,44,1,false,w/2,TAU-w);
  const hole=(x,y,z,r,e)=>egg(H,r,r*.30,r,x,y,z,12,e),face=s=>{const a=s*w/2,q=new T.PlaneGeometry(1.4,.95).rotateY(-Math.PI/2).translate(0,0,.7).rotateY(a);return paint(q,Y);};
  return all(paint(g,(x,y,z,nx,ny)=>Math.abs(ny)>.5?Y:R),face(1),face(-1),[1,-1].map(s=>[[.7,-.5,.22],[-.6,-.4,.28],[-.3,.75-1.3,.15],[.55,.35-1.1,.16],[-.95,.2,.17],[.95,.25,.20],[0,-.95,.24]].map(([x,z,r])=>hole(x,s*.48,z,r,[0,0,0]))),both(s=>[.45,.95].map((d,i)=>{const a=s*w/2,n=a-s*Math.PI/2;return egg(H,.13,.13,.05,Math.sin(a)*d,i?.14:-.16,Math.cos(a)*d,10,[0,n,0]);}))).rotateZ(Math.PI/2);};
const ball=()=>all(paint(new T.SphereGeometry(1,48,30),WH));
const ballCol=g=>{const C=[[.85,.02,.02],[.86,.86,.84],[.02,.16,.80],[.95,.50,.02],[.86,.86,.84],[.02,.42,.12]],p=g.attributes.position,c=g.attributes.color;for(let i=0;i<p.count;i+=3){let x=0,y=0,z=0;for(let k=0;k<3;k++){x+=p.getX(i+k);y+=p.getY(i+k);z+=p.getZ(i+k);}const q=Math.abs(y/3)>.965?WH:C[Math.floor(((Math.atan2(x,z)/TAU+1)%1)*6)%6];for(let k=0;k<3;k++)c.setXYZ(i+k,...q);}return g;};
/* a pool ring that fits round a race boat, flamingo and all */
const flamingo=()=>{const P=[.95,.10,.22],E=[];for(let i=0;i<24;i++){const a=i/24*TAU;E.push([Math.sin(a)*2.55,.45,Math.cos(a)*4.5]);}
  return all(tube((x,y,z,nx,ny)=>Math.sin(Math.atan2(x/2.55,z/4.5)*12)>.86?[.96,.42,.50]:P,E,.52,120,18,true),tube(P,[[0,.5,4.5],[0,1.1,5.2],[0,1.75,5.05],[0,2.2,4.65],[0,2.6,4.8]],.27,30,14),egg(P,.46,.44,.56,0,2.78,4.72,22),blob((x,y,z)=>z<4.0?BK:[.9,.86,.8],(x,y,z)=>{const n=Math.max(-z,0);return[x*.24*(1-n*.4),2.68+y*.20-n*n*.42,4.16+z*.46];},18),
    eyes(.27,2.95,-4.42,.15,[0,-.2]).flat(9).map(g=>g.rotateY(Math.PI)),blob(P.map(v=>v*.9),(x,y,z)=>[x*.55,1.0+y*.32-z*.32,-4.8+z*.5],16),both(s=>blob(P.map(v=>v*.86),(x,y,z)=>[s*3.0+x*.16,.86+y*.36-z*.22,.2+z*1.1],18)));};
const gull=()=>all(blob((x,y,z)=>z<-.62?BK:WH,(x,y,z)=>{const t=smooth(-.2,-1,z);return[x*.24*(1-t*.5),y*.21+t*.05,z*.78];},22),egg(WH,.19,.18,.22,0,.16,.66,16),cone([1,.42,.02],.07,.30,0,.12,.95,[Math.PI/2,0,0],.01,10),both(s=>[egg(BK,.04,.05,.04,s*.14,.21,.76,8),box(BK,.12,.03,.05,s*.13,.28,.77,[0,0,s*.45]),cone([1,.35,.02],.025,.24,s*.09,-.26,-.1)]),slab(WH,[[-.18,0],[.18,0],[.34,.55],[-.34,.55]],.03,g=>g.rotateX(-Math.PI/2).translate(0,.04,-.55),false));
const wing=()=>slab((x)=>x>1.28?BK:[.42,.44,.47],[[0,.26],[.7,.34],[1.65,-.02],[1.0,-.14],[0,-.24]],.035,g=>g.rotateX(Math.PI/2).translate(.12,.08,.06));
const octo=()=>{const P=[.30,.035,.20],Q=[.52,.10,.34];return all(blob((x,y,z)=>[[2,4,3],[-2.5,5.4,1.6],[.4,7.4,1.6],[-3,3,-2],[3.2,5.4,-1.6],[1,6.4,-3],[-1.4,7,-1.4]].some(s=>(x-s[0])**2+(y-s[1])**2+(z-s[2])**2<1.1)?Q:P,(x,y,z)=>{const k=1+.16*smooth(-.2,.8,y)-.12*smooth(.1,-.7,y);return[x*4.1*k,3.1+y*4.9,z*4.1*k-smooth(.2,1,y)*1.2];},56),
  eyes(1.55,3.7,3.55,1.02,[0,-.25],P),both(s=>box([.14,.012,.09],2.3,.42,.6,s*1.6,5.15,3.95,[0,0,s*.38])),tube([.10,.01,.06],[[-1,1.35,4.35],[-.4,1.75,4.5],[.4,1.75,4.5],[1,1.35,4.35]],.14,18,8));};
const pole=()=>all(tube([.20,.09,.03],[[0,1.15,-.1],[0,1.75,.9],[0,2.35,1.9],[0,2.55,3.0]],.055,20,8),cone([.03,.03,.035],.13,.5,0,1.35,.2,[.98,0,0],.11),cone([.75,.05,.03],.17,.12,.17,1.55,.5,[0,0,1.57],.17));
const lure=()=>all(paint(new T.SphereGeometry(.34,18,12),(x,y)=>y>0?[.85,.02,.02]:WH),cone(BK,.04,.5,0,.42,0),tube([.5,.5,.5],[[0,-.3,0],[0,-.75,0],[.18,-1,0],[.38,-.8,0],[.36,-.6,0]],.045,16,6));
/* ---- the serious cast ---- */
const flatten=g=>{g=g.index?g.toNonIndexed():g;g.computeVertexNormals();return g;};
const FIRE=[9,2.6,.35];
const facet=g=>{g.computeVertexNormals();return g;};
const dragonHead=()=>{const D=[.075,.009,.011],E=[.21,.030,.016],H=[.50,.41,.27],c=(x,y,z)=>y<-.22?E:Math.sin(z*17)+Math.sin(x*13+y*9)>.9?[.13,.016,.014]:D;
  return all(facet(blob(c,(x,y,z)=>[x*(.80-.12*smooth(0,-1,y)),y*.52+.10*Math.max(z,0),z*1.15],22)),
    facet(blob(c,(x,y,z)=>{const n=smooth(-.4,1,z),f=Math.abs(x)<.35&&y>0?.10:0;return[x*(.58-n*.24),.10+y*(.34-n*.10)+Math.max(0,z-.72)*.42+f*(1-n*.5),1.45+z*1.25];},22)),
    facet(blob(E,(x,y,z)=>[x*(.48-.18*smooth(-.2,1,z)),-.60+y*.14-z*.36+smooth(.6,1,z)*.10,1.15+z*1.15],18)),blob(FIRE,(x,y,z)=>[x*.36,-.30+y*.16-z*.10,.95+z*.80],18),
    both(s=>[tube(H,[[s*.40,.42,-.40],[s*.66,.86,-1.15],[s*.72,1.02,-2.15],[s*.52,1.42,-3.15]],.15,22,8),cone(H,.15,.7,s*.44,1.60,-3.42,[-1.05,0,s*.2],0,8),tube(H,[[s*.62,.12,-.50],[s*1.02,.14,-1.15],[s*1.12,.22,-1.95]],.10,14,8),cone(H,.10,.5,s*1.12,.27,-2.18,[-1.5,0,0],0,8),
      [0,1,2].map(i=>cone(H,.10,.62-i*.1,s*(.78-i*.05),-.18-i*.16,-.10+i*.34,[-1.0,0,-s*1.0],0,6)),
      egg([26,11,.9],.13,.055,.17,s*.56,.33,.86,12,[.12,s*.35,-s*.30]),facet(box(D,.30,.17,.95,s*.52,.50,.78,[.22,s*.12,-s*.34])),egg(BK,.05,.05,.10,s*.15,.40,2.42,8),
      ...[0,1,2,3,4,5].map(i=>cone(WH,.070,i===5?.50:.30,s*(.47-i*.052),-.14+i*.045,.95+i*.28,[Math.PI,0,0],0,6)),...[0,1,2,3,4].map(i=>cone(WH,.060,i===4?.40:.22,s*(.40-i*.05),-.58-i*.085,1.05+i*.27,[0,0,0],0,6))]),
    ...[0,1,2,3,4].map(i=>slab(H,[[0,0],[.40,0],[-.22,.72-i*.08]],.05,g=>g.rotateY(-Math.PI/2).translate(0,.50-i*.04,.45-i*.42),false)));};
/* a bat wing in two parts, so it can fold at the wrist: x is out, z is forward */
const flatWing=(P,B,c,b)=>all(slab(c,P,.045,g=>g.rotateX(Math.PI/2),false),B.map(([p,q,r])=>tube(b,[[p[0],.02,p[1]],[(p[0]+q[0])/2,.10,(p[1]+q[1])/2],[q[0],.02,q[1]]],r,8,7)));
const wingIn=()=>flatWing([[0,.7],[3.4,1.7],[3.4,-2.7],[1.8,-1.75],[0,-2.6]],[[[0,.7],[3.4,1.7],.17],[[3.4,1.7],[3.4,-2.7],.08]],[.34,.030,.018],[.10,.012,.012]);
const wingOut=()=>flatWing([[0,1.7],[2.2,1.5],[5.8,-.9],[3.9,-1.15],[3.2,-2.7],[1.9,-1.7],[0,-2.7]],[[[0,1.7],[5.8,-.9],.12],[[0,1.7],[3.2,-2.7],.07],[[0,1.7],[0,-2.7],.08]],[.40,.040,.020],[.10,.012,.012]);
const serpentHead=()=>{const D=[.012,.085,.090],E=[.42,.36,.16],F=[.02,.30,.26];
  return all(facet(blob((x,y,z)=>y<-.25?E:D,(x,y,z)=>[x*1.10,y*.80,z*1.6],24)),facet(blob((x,y,z)=>y<-.2?E:D,(x,y,z)=>{const n=smooth(-.4,1,z);return[x*(.88-n*.40),.05+y*(.44-n*.14)+n*n*.22,2.05+z*1.75];},24)),
    blob(E,(x,y,z)=>[x*(.80-.24*smooth(-.2,1,z)),-.88+y*.22-z*.34,1.6+z*1.5],26),blob([.35,.02,.03],(x,y,z)=>[x*.62,-.45+y*.22-z*.12,1.4+z*1.1],20),
    both(s=>[egg([9,16,1.2],.18,.085,.24,s*.70,.50,1.10,14,[.1,s*.3,-s*.28]),box(D,.46,.16,.95,s*.62,.72,.95,[.1,0,-s*.36]),
      slab(F,[[0,.9],[1.9,1.5],[1.35,.55],[2.1,.1],[1.3,-.30],[1.6,-1.0],[0,-.8]],.07,g=>{if(s<0)mir(g);g.rotateY(s*.75).translate(s*.95,.1,-.55);},false),
      ...[0,1,2,3,4,5].map(i=>cone(WH,.095,.42,s*(.80-i*.075),-.30+i*.012,1.05+i*.38,[Math.PI,0,0],0,6)),...[0,1,2,3,4].map(i=>cone(WH,.08,.34,s*(.66-i*.07),-.78-i*.08,1.15+i*.38,[0,0,0],0,6))]),
    slab(F,[[1.2,0],[.2,1.15],[-.4,.75],[-.9,1.35],[-1.3,.6],[-1.9,.7],[-1.6,0]],.07,g=>g.rotateY(-Math.PI/2).translate(0,.72,-.2),false));};
const jets=()=>{const A=[.045,.050,.060],B=[1,.20,.01],M=[.30,.31,.33];
  return all(both(s=>[slab(A,[[0,1.5],[1.1,.8],[4.6,-1.5],[4.7,-2.2],[1.4,-1.7],[0,-2.0]],.11,g=>{if(s<0)mir(g);g.rotateX(Math.PI/2).rotateZ(s*.10).translate(s*1.15,.30,0);},false),
      slab(B,[[3.6,-.84],[4.6,-1.5],[4.7,-2.2],[3.7,-2.05]],.14,g=>{if(s<0)mir(g);g.rotateX(Math.PI/2).rotateZ(s*.10).translate(s*1.15,.31,0);},false),
      slab(A,[[0,0],[1.25,0],[.35,1.15],[-.15,1.25]],.08,g=>g.rotateY(Math.PI/2).rotateZ(-s*.22).translate(s*5.55,.72,-1.30),false),
      cone(M,.40,2.3,s*2.3,.05,-1.25,[Math.PI/2,0,0],.33,20),cone(BK,.34,.30,s*2.3,.05,-2.45,[Math.PI/2,0,0],.42,20),egg(M,.33,.33,.5,s*2.3,.05,-.10,16),egg([8,3.2,.8],.27,.27,.06,s*2.3,.05,-2.58,14)]));};
const missile=()=>all(cone([.80,.80,.78],.17,1.5,0,0,0,[Math.PI/2,0,0],.17,14),cone([.85,.05,.02],.17,.50,0,0,1.0,[Math.PI/2,0,0],0,14),cone(BK,.13,.16,0,0,-.80,[Math.PI/2,0,0],.17,12),[0,1,2,3].map(i=>box([.85,.05,.02],.04,.30,.30,0,.22,-.56).rotateZ(i*TAU/4)));
const crystal=()=>{const g=flatten(new T.CylinderGeometry(.16,.52,1,6,1).translate(0,.5,0)),t=flatten(new T.ConeGeometry(.16,.24,6).translate(0,1.12,0)),c=(x,y)=>{const k=smooth(0,1.1,y);return[lerp(.06,.62,k),lerp(.30,.86,k),lerp(.46,.98,k)];};return all(paint(g,c),paint(t,c));};
const iceblock=()=>{const g=new T.BoxGeometry(3.7,2.7,8.2,3,2,6),p=g.attributes.position;for(let i=0;i<p.count;i++){const x=p.getX(i),y=p.getY(i),z=p.getZ(i),k=1-.10*Math.abs(z/4.1)-.06*Math.abs(y/1.35),j=a=>Math.sin(x*3.1+y*5.3+z*2.3+a)*.17;p.setXYZ(i,x*k+j(0),y*k+j(2)+.75,z+j(4));}return all(paint(flatten(g),[.55,.82,.95]));};
const meteor=()=>{const g=new T.IcosahedronGeometry(1,13),p=g.attributes.position;for(let i=0;i<p.count;i++){const x=p.getX(i),y=p.getY(i),z=p.getZ(i),n=1+.13*Math.sin(x*4.1+y*2.3)*Math.cos(z*3.7-x)+.08*Math.sin(y*8+z*6.1)+.05*Math.sin(x*13+z*11);p.setXYZ(i,x*n,y*n,z*n);}g.computeVertexNormals();
  return all(paint(g,(x,y,z)=>{const q=Math.sin(x*5+Math.sin(y*4)*1.8)*Math.cos(y*5.2+Math.sin(z*3.5)*1.6)+Math.sin(z*6+x*2)*.4,k=1-smooth(.02,.20,Math.abs(q));return[lerp(.030,8,k*k),lerp(.022,1.7,k*k),lerp(.020,.15,k*k)];}));};
const cache={};
export const MODEL={duck:()=>duck([1,.56,.015],[1,.17,.008]),bad:()=>duck([.95,.40,.01],[.75,.05,.01],1),shark,whale,moose,cow,piano,tub,cheese,ball:()=>ballCol(ball()),flamingo,gull,wing,octo,lure,pole,dragonHead,wingIn,wingOut,serpentHead,jets,missile,crystal,iceblock,meteor};
export const model=k=>(cache[k]||=MODEL[k]()).clone();
