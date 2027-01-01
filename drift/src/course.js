import{CatmullRomCurve3,Vector3}from'three';
import{clamp,lerp,smooth,rng,noise2,TAU}from'./util.js';
export const SIZE=1900,HALF=SIZE/2;
/* A closed course from its drawing: evenly spaced points, how it bends, how wide it is, the racing line, what stands in it. */
const bend=(tx,tz,M,ds,closed)=>{const k0=new Float32Array(M),k=new Float32Array(M),q=i=>closed?(i+M)%M:clamp(i,0,M-1);for(let i=0;i<M;i++){const a=q(i-2),b=q(i+2);k0[i]=((tx[b]-tx[a])*-tz[i]+(tz[b]-tz[a])*tx[i])/(4*ds);}for(let i=0;i<M;i++){let s=0;for(let j=-5;j<=5;j++)s+=k0[q(i+j)];k[i]=s/11;}return k;};
export function makeCourse(L){
  const D=L.map,K=D.k,c=new CatmullRomCurve3(D.pts.map(p=>new Vector3(p[0]*K,p[2]*1e-3,p[1]*K)),true,'catmullrom',.5);c.arcLengthDivisions=1200;
  const len=c.getLength(),M=Math.round(len/4),ds=len/M,sp=c.getSpacedPoints(M).slice(0,M),seed=L.seed,R=rng(seed*31+5);
  let s0=0,bd=1e18;for(let i=0;i<M;i++){const d=(sp[i].x-D.start[0]*K)**2+(sp[i].z-D.start[1]*K)**2;if(d<bd){bd=d;s0=i;}}
  const at=i=>sp[(i+s0)%M],f32=f=>Float32Array.from({length:M},(_,i)=>f(i)),px=f32(i=>at(i).x),pz=f32(i=>at(i).z),w=f32(i=>at(i).y*1e3),tx=new Float32Array(M),tz=new Float32Array(M),line=new Float32Array(M);
  for(let i=0;i<M;i++){const a=(i+M-1)%M,b=(i+1)%M,l=Math.hypot(px[b]-px[a],pz[b]-pz[a]);tx[i]=(px[b]-px[a])/l;tz[i]=(pz[b]-pz[a])/l;}
  const k=bend(tx,tz,M,ds,true),C={seed,M,ds,len,px,pz,tx,tz,k,w,line,K};
  C.at=(i,off=0)=>{i=((i%M)+M)%M;const a=i|0,b=(a+1)%M,t=i-a;return{x:lerp(px[a]-tz[a]*off,px[b]-tz[b]*off,t),z:lerp(pz[a]+tx[a]*off,pz[b]+tx[b]*off,t),yaw:Math.atan2(tx[a],tz[a])};};
  C.near=(x,z,from,span=26)=>{let b=0,bd=1e18;if(from==null){from=0;span=M/2|0;}for(let j=-span;j<=span;j++){const i=((from+j)%M+M)%M,d=(px[i]-x)**2+(pz[i]-z)**2;if(d<bd){bd=d;b=i;}}return b;};
  C.side=(x,z,i)=>(x-px[i])*-tz[i]+(z-pz[i])*tx[i];
  const spot=([x,z])=>{x*=K;z*=K;const i=C.near(x,z);return{x,z,i,off:C.side(x,z,i)};};
  /* the short cut: narrow, and only worth it when driven well */
  if(D.cut){const q=new CatmullRomCurve3(D.cut.pts.map(p=>new Vector3(p[0]*K,0,p[1]*K)),false,'catmullrom',.5),l=q.getLength(),n=Math.round(l/3)+1,p=q.getSpacedPoints(n-1),d=l/(n-1),B=C.cut={n,ds:d,len:l,w:D.cut.w,px:p.map(v=>v.x),pz:p.map(v=>v.z)};
    B.tx=B.px.map((_,i)=>{const a=Math.max(0,i-1),b=Math.min(n-1,i+1);return(B.px[b]-B.px[a])/Math.hypot(B.px[b]-B.px[a],B.pz[b]-B.pz[a]);});B.tz=B.pz.map((_,i)=>{const a=Math.max(0,i-1),b=Math.min(n-1,i+1);return(B.pz[b]-B.pz[a])/Math.hypot(B.px[b]-B.px[a],B.pz[b]-B.pz[a]);});
    B.k=bend(B.tx,B.tz,n,d,false);B.a=C.near(B.px[0],B.pz[0]);B.b=C.near(B.px[n-1],B.pz[n-1]);B.save=(B.b-B.a)*ds-l;
    B.near=(x,z)=>{let b=0,m=1e18;for(let i=0;i<n;i++){const e=(B.px[i]-x)**2+(B.pz[i]-z)**2;if(e<m){m=e;b=i;}}return[b,Math.sqrt(m)];};}
  C.isles=D.isles.map(p=>({...spot(p),r:p[2],isle:1}));
  C.big=(D.big||[]).map(p=>({...spot(p),r:p[2],kind:p[3]}));C.sides=[...C.isles,...C.big];C.moose=(D.moose||[]).map(spot);
  if(D.wreck)C.wreck=spot(D.wreck);
  C.arches=D.arches.map(spot);C.falls=D.falls.map(spot);
  /* sea stacks stand in wide, straight water */
  const stacks=C.stacks=[],apart=(a,b)=>{const d=Math.abs(a-b);return Math.min(d,M-d);};
  for(let t=0;t<1500&&stacks.length<D.stacks;t++){
    const i=45+R()*(M-85)|0;if(Math.abs(k[i])>.0085||w[i]<27)continue;
    if([...stacks,...C.sides,...C.moose,...C.arches,...(C.wreck?[C.wreck]:[])].some(s=>apart(s.i,i)<34)||!clearOf(i,40))continue;
    const side=R()<.5?-1:1,off=side*w[i]*(.12+R()*.42),r=4.2+R()*4.2;
    stacks.push({i,off,side,r,h:11+R()*17,x:px[i]-tz[i]*off,z:pz[i]+tx[i]*off,seed:R()*1e4|0});
  }
  function clearOf(i,pad){for(let j=0;j<M;j+=3)if(apart(i,j)>40&&Math.hypot(px[i]-px[j],pz[i]-pz[j])<w[i]+w[j]+pad*.2)return false;if(C.cut&&apart(i,C.cut.a)<16||C.cut&&apart(i,C.cut.b)<16)return false;return true;}
  /* is this spot, seen from course point i, outside every other stretch of water? */
  C.free=(x,z,i,pad=4)=>{for(let j=0;j<M;j+=3)if(apart(i,j)>30&&Math.hypot(px[j]-x,pz[j]-z)<w[j]+pad)return false;if(C.cut&&C.cut.near(x,z)[1]<C.cut.w+pad)return false;return true;};
  /* the broken ship lies right across the course, with a gap between its halves */
  C.hard=[...stacks.map(s=>({x:s.x,z:s.z,r:s.r})),...C.isles.map(s=>({x:s.x,z:s.z,r:s.r+3,isle:s})),...C.big.map(s=>s.hard={x:s.x,z:s.z,r:s.r,soft:s.kind,room:s.kind==='octo'?26:16})];
  if(C.wreck){const i=C.wreck.i,W=w[i];C.wreck.gap=15;C.wreck.parts=[[-W-8,-17],[17,W+12]];C.ship=[];for(const[a,b]of C.wreck.parts)for(let o=a+4;o<=b-4;o+=5){const p=C.at(i,o);C.ship.push({x:p.x,z:p.z,r:6.4});}C.hard.push(...C.ship);}
  C.open=(x,z,pad=6)=>!C.hard.some(h=>Math.hypot(h.x-x,h.z-z)<h.r+pad+(h.room||0));
  for(let i=0;i<M;i++){let o=Math.tanh(k[i]*48)*w[i]*.52;for(const s of[...stacks,...C.sides]){const f=1-smooth(6,26,apart(i,s.i));if(f>0){const sd=s.side||(s.off>=0?1:-1);o=lerp(o,clamp(s.off-sd*(s.r+11),-w[i]*.66,w[i]*.66),f);}}if(C.wreck){const f=1-smooth(8,30,apart(i,C.wreck.i));o=lerp(o,0,f);}line[i]=o;}
  for(let p=0;p<5;p++){const c=line.slice();for(let i=0;i<M;i++){let s=0;for(let j=-4;j<=4;j++)s+=c[(i+j+M)%M];line[i]=s/9;}}
  return C;
}
/* The coast: ground height, the height below which the sun is hidden, and how open the sky is, on one grid. */
export function makeLand(C,L,N){
  const cell=SIZE/(N-1),H=new Float32Array(N*N),E=new Float32Array(N*N),{px,pz,w,M}=C,no=noise2(C.seed+7),no2=noise2(C.seed+77);
  const q=4,Q=Math.ceil(N/q)+1,near=new Int16Array(Q*Q),B=C.cut,sea=L.map.sea,out=new Uint8Array(Q*Q);
  /* outside the loops, on the sea's side, there is no coast: only open water */
  if(sea)for(let j=0;j<Q;j++)for(let i=0;i<Q;i++){const x=-HALF+i*q*cell,z=-HALF+j*q*cell;let c=0;for(let a=0,b=M-1;a<M;b=a++)if(pz[a]>z!==pz[b]>z&&x<(px[b]-px[a])*(z-pz[a])/(pz[b]-pz[a])+px[a])c^=1;out[j*Q+i]=c?0:1;}
  let bx0=1e9,bx1=-1e9,bz0=1e9,bz1=-1e9;if(B)for(let i=0;i<B.n;i++){bx0=Math.min(bx0,B.px[i]-60);bx1=Math.max(bx1,B.px[i]+60);bz0=Math.min(bz0,B.pz[i]-60);bz1=Math.max(bz1,B.pz[i]+60);}
  for(let j=0;j<Q;j++)for(let i=0;i<Q;i++){const x=-HALF+i*q*cell,z=-HALF+j*q*cell;let b=0,bd=1e18;for(let s=0;s<M;s+=2){const d=(px[s]-x)**2+(pz[s]-z)**2;if(d<bd){bd=d;b=s;}}near[j*Q+i]=b;}
  for(let j=0;j<N;j++)for(let i=0;i<N;i++){
    const x=-HALF+i*cell,z=-HALF+j*cell,c=near[Math.round(j/q)*Q+Math.round(i/q)];let bd=1e18,b=c;
    for(let s=-7;s<=7;s++){const k=(c+s+M)%M,d=(px[k]-x)**2+(pz[k]-z)**2;if(d<bd){bd=d;b=k;}}
    let e0=Math.sqrt(bd)-w[b],h;if(B&&x>bx0&&x<bx1&&z>bz0&&z<bz1){let m=1e18;for(let s=0;s<B.n;s++){const d=(B.px[s]-x)**2+(B.pz[s]-z)**2;if(d<m)m=d;}e0=Math.min(e0,Math.sqrt(m)-B.w);}
    const e=e0+no.fbm(x/42,z/42,4)*8*smooth(-14,2,e0)+no2.fbm(x/12,z/12,3)*2.4*smooth(-6,2,e0);
    if(L.style===1){
      if(e<0)h=-Math.min(6.5,.15-e*.20);
      else{
        const n1=no.fbm(x/95,z/95,4),inl=smooth(8,46,e);
        h=.12+Math.min(e*.085,1.9)+inl*(3+9*clamp(n1+.45))+no2.fbm(x/17,z/17,3)*.8*inl;
        const off=smooth(74,128,e+no.fbm(x/140+9,z/140,3)*70);h=lerp(h,-5.5,off);
        const p=no2.fbm(x/92+4,z/92+8,2),kar=smooth(.13,.30,p+no.fbm(x/16,z/16,3)*.05)*smooth(12,34,e);
        if(kar>0){const top=L.hill*(.45+.75*clamp(no.fbm(x/150+30,z/150,2)+.5));h=Math.max(h,lerp(Math.max(h,-4),top*(.86+.14*no2.fbm(x/20,z/20,3))+no.ridge(x/34,z/34,4)*9,kar));}
      }
    }else{
      const steep=L.style===2?.95:.62;
      if(e<0)h=-Math.min(9,.15-e*.42);
      else{
        const v=.35+.95*clamp(no2.fbm(x/70,z/70,3)+.5),m=smooth(4,230,e),ri=no.ridge(x/310+3,z/310+7,7);
        h=.15+(L.style===2?15:19)*v*(1-Math.exp(-e*steep/(14+10*v)))+m*Math.pow(ri,1.35)*L.hill*1.55+no2.fbm(x/26,z/26,4)*3.6*smooth(3,26,e);
        if(L.id==='fjord'){const g=smooth(29,21,w[b]);if(g>0)h+=g*smooth(1.5,24,e)*(20+44*v)*(.8+.2*no2.ridge(x/18,z/18,3));}
        h=Math.max(h,.12+Math.min(e,6)*.12);
      }
    }
    if(sea){const o=out[Math.round(j/q)*Q+Math.round(i/q)];if(o)h=lerp(h,-7,smooth(-190,40,x*sea[0]+z*sea[1]+no.fbm(x/130+50,z/130,3)*150)*smooth(-2,3,e0+6));}
    for(const s of C.isles){const d=Math.hypot(x-s.x,z-s.z);if(d>s.r*2+16)continue;const a=s.r-d+no2.fbm(x/11+s.x,z/11,3)*s.r*.42;h=Math.max(h,a<0?Math.max(-6.5,a*.34-.05):L.style===1?.08+Math.min(a*.13,1.5)+smooth(4,s.r,a)*(s.r*.22)*(1+no.fbm(x/7,z/7,3)):.1+smooth(0,7,a)*(4+s.r*.7)*(1+no.fbm(x/9,z/9,3)));e0=Math.max(e0,a);}
    for(const s of C.stacks){const d=Math.hypot(x-s.x,z-s.z);if(d<s.r*3)h=Math.max(h,lerp(-1.1,h,smooth(s.r*.8,s.r*2.6,d)));}
    H[j*N+i]=h;E[j*N+i]=e0;
  }
  const at=(x,z)=>{const u=clamp((x+HALF)/cell,0,N-1.001),v=clamp((z+HALF)/cell,0,N-1.001),i=u|0,j=v|0,fx=u-i,fy=v-j,o=j*N+i;return(H[o]*(1-fx)+H[o+1]*fx)*(1-fy)+(H[o+N]*(1-fx)+H[o+N+1]*fx)*fy;};
  return{N,cell,H,E,at,slope:(x,z)=>{const e=cell;return Math.hypot(at(x+e,z)-at(x-e,z),at(x,z+e)-at(x,z-e))/(2*e);},
    grad:(x,z,e=1.2)=>[(at(x+e,z)-at(x-e,z))/(2*e),(at(x,z+e)-at(x,z-e))/(2*e)]};
}
export function shadeLand(D,sun){
  const{N,cell,H}=D,sl=Math.hypot(sun.x,sun.z),dx=sun.x/sl,dz=sun.z/sl,tan=sun.y/sl;let top=0;for(const h of H)if(h>top)top=h;
  const n=N>>1,S0=new Float32Array(n*n),far=top/tan;
  for(let j=0;j<n;j++)for(let i=0;i<n;i++){let s=-50;const x=i*2*cell,z=j*2*cell;
    for(let t=cell*2.2;t<far;t*=1.055,t+=cell*.35){const a=(x+dx*t)/cell|0,b=(z+dz*t)/cell|0;if(a<0||b<0||a>=N||b>=N)break;const v=H[b*N+a]-t*tan;if(v>s)s=v;if(top-t*tan<s)break;}S0[j*n+i]=s;}
  /* open sky: how far the ground sits below its surroundings */
  const W=N+1,I=new Float64Array(W*W);for(let j=0;j<N;j++){let r=0;for(let i=0;i<N;i++){r+=Math.max(H[j*N+i],0);I[(j+1)*W+i+1]=I[j*W+i+1]+r;}}
  const box=(i,j,r)=>{const a=Math.max(0,i-r),b=Math.min(N,i+r+1),c=Math.max(0,j-r),d=Math.min(N,j+r+1);return(I[d*W+b]-I[c*W+b]-I[d*W+a]+I[c*W+a])/((b-a)*(d-c));};
  const out=new Float32Array(N*N*4),r1=Math.round(9/cell),r2=Math.round(42/cell);
  for(let j=0;j<N;j++)for(let i=0;i<N;i++){const o=j*N+i,h=Math.max(H[o],0),u=Math.min(i/2,n-1.001),v=Math.min(j/2,n-1.001),a=u|0,b=v|0,fx=u-a,fy=v-b,p=b*n+a;
    out[o*4]=H[o];out[o*4+1]=(S0[p]*(1-fx)+S0[p+1]*fx)*(1-fy)+(S0[p+n]*(1-fx)+S0[p+n+1]*fx)*fy;out[o*4+2]=D.E[o];
    out[o*4+3]=clamp(1-Math.max(0,box(i,j,r1)-h)*.10-Math.max(0,box(i,j,r2)-h)*.016,.25,1);}
  return out;
}
