import*as T from'three';
import{SIZE,HALF}from'./course.js';
import{clamp,lerp,smooth,rng,noise2,TAU,F,V3}from'./util.js';
const need=(s,a,b)=>{if(!s.includes(a))throw new Error('shader piece missing: '+a.slice(0,50));return s.replace(a,b);};
/* Every lit material goes through here: the coast's long shadow on the sun, and the same air as the sky. */
export function lit(mat,W,key,o={}){
  mat.onBeforeCompile=s=>{
    Object.assign(s.uniforms,W.U,o.uniforms||{});
    s.vertexShader=need(s.vertexShader,'#include <common>','#include <common>\nvarying vec3 vW;varying vec3 vWN;'+(o.vpars||''));
    if(o.vert)s.vertexShader=need(s.vertexShader,'#include <begin_vertex>','#include <begin_vertex>\n'+o.vert);
    s.vertexShader=need(s.vertexShader,'#include <project_vertex>',`#include <project_vertex>
      {vec4 q=vec4(transformed,1.);vec3 nn=objectNormal;
      #ifdef USE_INSTANCING
      q=instanceMatrix*q;nn=mat3(instanceMatrix)*nn;
      #endif
      vW=(modelMatrix*q).xyz;vWN=normalize(mat3(modelMatrix)*nn);}`);
    let f=s.fragmentShader;
    f=need(f,'#include <common>','#include <common>\nvarying vec3 vW;varying vec3 vWN;\n'+W.GL+(o.fpars||''));
    if(o.albedo)f=need(f,'#include <color_fragment>','#include <color_fragment>\n'+o.albedo);
    if(o.rough)f=need(f,'#include <roughnessmap_fragment>','#include <roughnessmap_fragment>\n'+o.rough);
    if(o.normal)f=need(f,'#include <normal_fragment_maps>','#include <normal_fragment_maps>\n'+o.normal);
    if(o.glow)f=need(f,'#include <emissivemap_fragment>','#include <emissivemap_fragment>\n'+o.glow);
    f=need(f,'#include <lights_fragment_begin>','float sunVis=landSun(vW);\n'+need(T.ShaderChunk.lights_fragment_begin,'getDirectionalLightInfo( directionalLight, directLight );','getDirectionalLightInfo( directionalLight, directLight );directLight.color*=sunVis;'));
    if(o.ao)f=need(f,'#include <aomap_fragment>',`{float ao=${o.ao};reflectedLight.indirectDiffuse*=ao;reflectedLight.indirectSpecular*=ao;}`);
    f=need(f,'#include <fog_fragment>','gl_FragColor.rgb=applyAir(gl_FragColor.rgb,vW);');
    s.fragmentShader=f;
  };
  mat.customProgramCacheKey=()=>'race-'+key;return mat;
}
export function groundMat(W){
  const L=W.L;return lit(new T.MeshStandardMaterial({color:0xffffff,roughness:.95,metalness:0}),W,'ground',{
    uniforms:{tNrm:{value:W.tex.rock}},
    fpars:`uniform sampler2D tNrm;vec3 gN;vec3 gB;float gR;float gK;
      vec4 tri(sampler2D t,float s){return texture2D(t,vW.zy*s)*gB.x+texture2D(t,vW.xz*s)*gB.y+texture2D(t,vW.xy*s)*gB.z;}
      vec3 triN(float s){vec3 a=texture2D(tNrm,vW.zy*s).xyz*2.-1.,b=texture2D(tNrm,vW.xz*s).xyz*2.-1.,c=texture2D(tNrm,vW.xy*s).xyz*2.-1.;return vec3(0.,a.y,a.x)*gB.x+vec3(b.x,0.,b.y)*gB.y+vec3(c.x,c.y,0.)*gB.z;}`,
    albedo:`{gN=normalize(vWN);gB=pow(abs(gN),vec3(5.));gB/=dot(gB,vec3(1.));
      vec4 nA=tri(tNoise,.017),nB=tri(tNoise,.11);float mac=texture2D(tNoise,vW.xz*.0027).r,up=gN.y;
      float st=texture2D(tNoise,vec2(vW.y*.030+nA.r*.22,.3+mac*.25)).g;
      vec3 rock=mix(${V3(L.rockA)},${V3(L.rockB)},clamp((st-.5)*1.7+.42+(nA.r-.5)*.9,0.,1.))*(.45+1.05*nB.r);
      vec3 gr=mix(${V3(L.grassA)},${V3(L.grassB)},clamp((nA.g-.5)*1.8+(mac-.5)*1.6+.45,0.,1.))*(.55+.9*nB.g);
      vec3 sd=${V3(L.sand)}*(.78+.4*nB.r);
      float g=smoothstep(${L.style===1?'.50,.68':'.60,.80'},up+(nA.r-.5)*.42+(nB.r-.5)*.12);
      vec3 a=mix(rock,gr,g);gK=mix(1.25,.45,g);gR=mix(.82,.96,g);
      float sa=(1.-smoothstep(${F(L.sandH*.55)},${F(L.sandH*1.35)},vW.y+(nA.g-.5)*2.4))*smoothstep(.55,.82,up);a=mix(a,sd,sa);gK=mix(gK,.3,sa);
      float sn=smoothstep(${F(L.snowH)},${F(L.snowH+22)},vW.y+(nA.r-.5)*64.)*smoothstep(.40,.66,up+(nB.r-.5)*.25);a=mix(a,vec3(.80,.83,.90),sn);gK=mix(gK,.25,sn);gR=mix(gR,.7,sn);
      float wt=1.-smoothstep(.12,.95+nB.r*.7,vW.y);a*=mix(vec3(1.),vec3(.40,.42,.42),wt);gR=mix(gR,.24,wt);
      diffuseColor.rgb=a;}`,
    rough:'roughnessFactor=gR;',
    normal:`{float dd=length(cameraPosition-vW);vec3 q=normalize(gN+(triN(.034)*.85+triN(.19)*.7*(1.-smoothstep(60.,420.,dd)))*gK);normal=normalize((viewMatrix*vec4(q,0.)).xyz);}`,
    ao:'landS(vW.xz).a',
  });
}
export function makeGround(W){
  const{land:D,G}=W,{N,H,cell}=D,g=new T.Group(),m=groundMat(W),c=G.chunk,n=(N-1)/c|0,ix=new Uint16Array(c*c*6);let k=0;
  for(let j=0;j<c;j++)for(let i=0;i<c;i++){const a=j*(c+1)+i,b=a+1,d=a+c+1,e=d+1;if((i+j)&1){ix.set([a,d,b,b,d,e],k);}else ix.set([a,d,e,a,e,b],k);k+=6;}
  const index=new T.BufferAttribute(ix,1),h=(i,j)=>H[clamp(j,0,N-1)*N+clamp(i,0,N-1)];
  for(let cj=0;cj<n;cj++)for(let ci=0;ci<n;ci++){
    const P=new Float32Array((c+1)**2*3),Q=new Float32Array((c+1)**2*3);let o=0,top=-99;
    for(let j=0;j<=c;j++)for(let i=0;i<=c;i++){const a=ci*c+i,b=cj*c+j,y=h(a,b);if(y>top)top=y;P[o]=-HALF+a*cell;P[o+1]=y;P[o+2]=-HALF+b*cell;
      const nx=h(a-1,b)-h(a+1,b),nz=h(a,b-1)-h(a,b+1),ny=2*cell,l=1/Math.hypot(nx,ny,nz);Q[o]=nx*l;Q[o+1]=ny*l;Q[o+2]=nz*l;o+=3;}
    if(top<-1.2)continue;
    const b=new T.BufferGeometry();b.setIndex(index);b.setAttribute('position',new T.BufferAttribute(P,3));b.setAttribute('normal',new T.BufferAttribute(Q,3));b.computeBoundingSphere();
    const e=new T.Mesh(b,m);e.receiveShadow=true;e.matrixAutoUpdate=false;g.add(e);
  }
  W.groundMat=m;return g;
}
export class Geo{constructor(){this.p=[];this.n=[];this.c=[];this.i=[];}
  v(x,y,z,nx,ny,nz,c){this.p.push(x,y,z);const l=1/(Math.hypot(nx,ny,nz)||1);this.n.push(nx*l,ny*l,nz*l);this.c.push(...c);return this.p.length/3-1;}
  t(...a){this.i.push(...a);}
  done(){const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(this.p,3));g.setAttribute('normal',new T.Float32BufferAttribute(this.n,3));g.setAttribute('color',new T.Float32BufferAttribute(this.c,3));g.setIndex(this.i);return g;}}
function pine(seed){const g=new Geo(),R=rng(seed),L=8,br=[.35,.24,.16];
  for(let i=0;i<=5;i++){const a=i/5*TAU,x=Math.cos(a),z=Math.sin(a);g.v(x*.022,-.08,z*.022,x,0,z,br);g.v(x*.012,.5,z*.012,x,0,z,br);if(i)g.t(i*2-2,i*2-1,i*2,i*2,i*2-1,i*2+1);}
  for(let l=0;l<L;l++){const f=l/L,y=.10+f*.80,r=(1-f*.93)*.235*(.88+R()*.24),h=.21-.07*f,n=13,o=R()*TAU,lx=(R()-.5)*.012,lz=(R()-.5)*.012,top=g.v(lx,y+h,lz,0,1,0,[.34,.38,.34]),ring=[];
    for(let i=0;i<=n*2;i++){const a=o+(i%(n*2))/(n*2)*TAU,q=i&1?.60:.86+((i*7919+l*31)%13)/13*.28,x=Math.cos(a),z=Math.sin(a),d=i&1?.35:1.12;ring.push(g.v(x*r*q+lx,y-(i&1?-.012:r*.24),z*r*q+lz,x,.62,z,[d,d,d]));}
    for(let i=0;i<n*2;i++)g.t(top,ring[i+1],ring[i]);}
  return g.done();}
function palm(seed){const g=new Geo(),R=rng(seed),bx=.16+R()*.16,tr=[1.5,1.15,1.6],S=8,cx=f=>bx*f*f;
  for(let s=0;s<=S;s++){const f=s/S,r=.026*(1-f*.42)*(s&1?1.12:.94);for(let i=0;i<=7;i++){const a=i/7*TAU;g.v(cx(f)+Math.cos(a)*r,f*.8-.02,Math.sin(a)*r,Math.cos(a),0,Math.sin(a),tr.map(v=>v*(s&1?.7:1)));}}
  for(let s=0;s<S;s++)for(let i=0;i<7;i++){const a=s*8+i;g.t(a,a+8,a+1,a+1,a+8,a+9);}
  const n=15;for(let k=0;k<n;k++){const a=k/n*TAU*2.02+R()*.4,ca=Math.cos(a),sa=Math.sin(a),lift=k<7?.20+R()*.12:.02+R()*.10,len=.37+R()*.10,q=11;let pr=null;
    for(let s=0;s<=q;s++){const f=s/q,x=f*len,y=.79+lift*f*2.2-(lift*1.4+.42)*f*f,w=.075*Math.sin(Math.min(1,f*1.12+.10)*Math.PI*.96)*(s&1?.52:1.15)+.003,b=[.55+f*.7,.6+f*.55,.55+f*.4],X=cx(1)+ca*x,Z=sa*x;
      const c=[g.v(X,y+.012,Z,0,1,0,b),g.v(X-sa*w,y-w*.62,Z+ca*w,-sa*.55,.8,ca*.55,b),g.v(X+sa*w,y-w*.62,Z-ca*w,sa*.55,.8,-ca*.55,b)];
      if(pr){g.t(pr[0],pr[1],c[0],c[0],pr[1],c[1]);g.t(pr[2],pr[0],c[2],c[2],pr[0],c[0]);}pr=c;}}
  return g.done();}
function rock(seed,det=3){const no=noise2(seed),g=new T.IcosahedronGeometry(1,det),p=g.attributes.position;
  for(let i=0;i<p.count;i++){const x=p.getX(i),y=p.getY(i),z=p.getZ(i);let d=1+no.fbm(x*1.3+y,z*1.3-y,4)*.55;const f=Math.max(Math.abs(x*.8+y*.6),Math.abs(z*.9-y*.3));d*=1-.16*smooth(.75,1,f);p.setXYZ(i,x*d,y*d*.72,z*d);}
  g.deleteAttribute('uv');g.computeVertexNormals();return g;}
export function makePlants(W){
  const{land:D,L,C,G}=W,g=new T.Group(),R=rng(C.seed+400),no=noise2(C.seed+401),K=7,cs=SIZE/K,V=3,buck=Array.from({length:K*K*V},()=>[]);
  const ge=[...Array(V)].map((_,i)=>L.tree==='palm'?palm(i+2):pine(i+2)),want=L.trees*G.plants|0;let c=0;
  for(let t=0;t<want*14&&c<want;t++){const x=(R()-.5)*SIZE*.97,z=(R()-.5)*SIZE*.97,h=D.at(x,z);
    if(h<(L.tree==='palm'?.9:1.3)||h>(L.tree==='palm'?34:L.snowH<900?96:80))continue;const sl=D.slope(x,z);if(sl>(L.tree==='palm'?.75:1.05))continue;
    const i=Math.round((z+HALF)/D.cell)*D.N+Math.round((x+HALF)/D.cell),e=D.E[i];if(e<3||(e>210&&R()<.72))continue;
    if(no.fbm(x/62,z/62,3)<(L.tree==='palm'?-.22:-.06)+R()*.12-(e<40?.12:0))continue;
    const s=lerp(L.treeH[0],L.treeH[1],Math.pow(R(),1.4))*(h>60?.72:1);
    buck[((z+HALF)/cs|0)*K*V+((x+HALF)/cs|0)*V+(R()*V|0)].push([x,h-.2,z,s,s*(.85+R()*.4),R()*TAU,R()]);c++;}
  const mat=lit(new T.MeshStandardMaterial({color:new T.Color(...L.treeC),vertexColors:true,roughness:.85,side:L.tree==='palm'?T.DoubleSide:T.FrontSide}),W,'plant',{
    vpars:'uniform float time;',vert:`{float fw=smoothstep(.15,1.,position.y);
      #ifdef USE_INSTANCING
      vec3 ip=instanceMatrix[3].xyz;transformed.xz+=fw*fw*vec2(sin(time*1.7+ip.x*.06+ip.z*.03),cos(time*1.3+ip.z*.05))*${L.id==='storm'?'.035':'.011'};
      #endif
      }`,ao:'mix(1.,landS(vW.xz).a,.8)'});
  const m4=new T.Matrix4(),q=new T.Quaternion(),e=new T.Euler(),col=new T.Color();
  buck.forEach((b,i)=>{if(!b.length)return;const me=new T.InstancedMesh(ge[i%V],mat,b.length);
    b.forEach((t,j)=>{e.set((t[6]-.5)*.09,t[5],(t[6]*7%1-.5)*.09);m4.compose(new T.Vector3(t[0],t[1],t[2]),q.setFromEuler(e),new T.Vector3(t[4],t[3],t[4]));me.setMatrixAt(j,m4);const v=.68+t[6]*.75;me.setColorAt(j,col.setRGB(v*(1+(t[6]*3%1)*.28),v,v*.92));});
    me.computeBoundingSphere();me.castShadow=me.receiveShadow=true;g.add(me);});
  W.treeCount=c;return g;
}
export function makeRocks(W){
  const{land:D,L,C}=W,g=new T.Group(),R=rng(C.seed+500),ge=[rock(1),rock(2),rock(3)],lists=[[],[],[]];
  for(let t=0,c=0;t<L.rocks*30&&c<L.rocks;t++){const i=R()*C.M|0,s=R()<.5?-1:1,off=s*(C.w[i]+(R()*R()*46-1)),x=C.px[i]-C.tz[i]*off,z=C.pz[i]+C.tx[i]*off,h=D.at(x,z);if(h<-.35||h>16)continue;
    const near=h<1.2,r=(near?.5+R()*R()*2.3:.6+R()*R()*3.6);lists[R()*3|0].push([x,h-r*.12,z,r,R()*TAU,R()]);c++;}
  const q=new T.Quaternion(),e=new T.Euler(),m=new T.Matrix4();
  lists.forEach((l,i)=>{const me=new T.InstancedMesh(ge[i],W.groundMat,l.length);l.forEach((r,j)=>{e.set(r[5]*.5,r[4],r[5]*.7);me.setMatrixAt(j,m.compose(new T.Vector3(r[0],r[1],r[2]),q.setFromEuler(e),new T.Vector3(r[3]*(.8+r[5]*.7),r[3],r[3])));});me.computeBoundingSphere();me.castShadow=me.receiveShadow=true;g.add(me);});
  /* the sea stacks: a tall column cut by the sea, narrow at the waterline */
  for(const s of C.stacks){const no=noise2(s.seed),A=72,B=56,geo=new T.PlaneGeometry(1,1,A,B),p=geo.attributes.position;
    for(let j=0;j<=B;j++)for(let i=0;i<=A;i++){const f=j/B,a=i/A*TAU,ca=Math.cos(a),sa=Math.sin(a),y=lerp(-3,s.h,f),nt=smooth(0,2.4,Math.abs(y-.6)+.2);
      let r=s.r*(f<.84?1.02-.30*f:lerp(.768,0,Math.pow((f-.84)/.16,1.7)))*(.80+.20*nt);r*=1+no.fbm(ca*1.4+y*.05+9,sa*1.4+y*.04+9,4)*.75+no.ridge(ca*2.2+y*.12+4,sa*2.2+4,4)*.16-.06;
      p.setXYZ(j*(A+1)+i,s.x+ca*r,y+no.fbm(ca*1.7+3,sa*1.7+f*2,3)*1.5*f,s.z+sa*r);}
    geo.computeVertexNormals();const n=geo.attributes.normal;for(let j=0;j<=B;j++){const a=j*(A+1),b=a+A,x=n.getX(a)+n.getX(b),y=n.getY(a)+n.getY(b),z=n.getZ(a)+n.getZ(b),l=1/Math.hypot(x,y,z);n.setXYZ(a,x*l,y*l,z*l);n.setXYZ(b,x*l,y*l,z*l);}
    geo.deleteAttribute('uv');const me=new T.Mesh(geo,W.groundMat);me.castShadow=me.receiveShadow=true;g.add(me);}
  return g;
}
export function makeCabins(W){
  const{land:D,L,C}=W,R=rng(C.seed+600),out=[];
  for(let t=0;t<4000&&out.length<L.cabins;t++){const i=R()*C.M|0,s=R()<.5?-1:1,off=s*(C.w[i]+7+R()*26),x=C.px[i]-C.tz[i]*off,z=C.pz[i]+C.tx[i]*off,h=D.at(x,z);
    if(h<1.1||h>13||D.slope(x,z)>.42||out.some(o=>Math.hypot(o[0]-x,o[2]-z)<13))continue;out.push([x,h,z,Math.atan2(-s*-C.tz[i],-s*C.tx[i]),.85+R()*.5]);
    if(R()<.7)for(let k=0;k<2&&out.length<L.cabins;k++){const j=i+(k?5:-5)+(R()*3|0),o2=off+(R()-.5)*8,a=C.at(j,o2),h2=D.at(a.x,a.z);if(h2>1.1&&h2<14&&D.slope(a.x,a.z)<.5)out.push([a.x,h2,a.z,Math.atan2(-s*-C.tz[(j+C.M)%C.M],-s*C.tx[(j+C.M)%C.M]),.8+R()*.4]);}}
  const g=new Geo(),q=(a,b,c,d,n,col)=>{const o=[a,b,c,d].map(p=>g.v(...p,...n,col));g.t(o[0],o[1],o[2],o[0],o[2],o[3]);},w=2.6,l=3.6,h=2.7,p=4.6,o=.45,wall=[1,1,1],roof=[.16,.15,.15],tr=[2.6,8,10];
  q([-w,-1.5,l],[w,-1.5,l],[w,h,l],[-w,h,l],[0,0,1],wall);q([w,-1.5,-l],[-w,-1.5,-l],[-w,h,-l],[w,h,-l],[0,0,-1],wall);q([w,-1.5,l],[w,-1.5,-l],[w,h,-l],[w,h,l],[1,0,0],wall);q([-w,-1.5,-l],[-w,-1.5,l],[-w,h,l],[-w,h,-l],[-1,0,0],wall);
  for(const s of[1,-1]){const a=g.v(-w*s,h,l*s,0,0,s,wall),b=g.v(w*s,h,l*s,0,0,s,wall),c=g.v(0,p,l*s,0,0,s,wall);g.t(a,b,c);q([s*(w+o),h-.35,s*(l+o)],[s*(w+o),h-.35,-s*(l+o)],[0,p+.12,-s*(l+o)],[0,p+.12,s*(l+o)],[s*.6,.8,0],roof);q([s*(w+o),h-.5,-s*(l+o)],[s*(w+o),h-.5,s*(l+o)],[0,p-.03,s*(l+o)],[0,p-.03,-s*(l+o)],[-s*.6,-.8,0],roof);}
  const win=[-1,-1,-1];for(const x of[-1.3,1.3])q([x-.5,.8,l+.03],[x+.5,.8,l+.03],[x+.5,2,l+.03],[x-.5,2,l+.03],[0,0,1],win);for(const s of[1,-1])for(const z of[-1.9,0,1.9])q([s*(w+.03),.8,z+s*.45],[s*(w+.03),.8,z-s*.45],[s*(w+.03),2,z-s*.45],[s*(w+.03),2,z+s*.45],[s,0,0],win);
  const mat=lit(new T.MeshStandardMaterial({color:0xffffff,vertexColors:true,roughness:.8}),W,'cabin',{
    albedo:`float wn=step(vColor.r,-.5);diffuseColor.rgb=wn>.5?vec3(.03):(vColor.r>.5?${V3(L.cabinC)}*(.8+.35*texture2D(tNoise,vec2(vW.y*.9,(vW.x+vW.z)*.02)).g):vColor.rgb*.5);`,
    glow:`totalEmissiveRadiance+=wn*vec3(1.,.55,.20)*${F(L.windows)};`});
  const me=new T.InstancedMesh(g.done(),mat,Math.max(out.length,1)),m=new T.Matrix4(),e=new T.Euler(),qq=new T.Quaternion();me.count=out.length;
  out.forEach((c,i)=>me.setMatrixAt(i,m.compose(new T.Vector3(c[0],c[1],c[2]),qq.setFromEuler(e.set(0,c[3],0)),new T.Vector3(c[4],c[4],c[4]))));me.castShadow=me.receiveShadow=true;me.frustumCulled=false;return me;
}
