import*as T from'three';
import{F,V3,clamp}from'./util.js';
export const NB=7;
/* The water surface: swell, small wind waves, the mirrored scene, depth color, foam, and the boats' own ripples. */
export function makeWater(W){
  const{L,G}=W,n=G.water,P=new Float32Array((n+1)**2*3),ix=new Uint32Array(n*n*6),R=3400,a=.0215;let k=0;
  const f=u=>{const s=Math.sign(u);u=Math.abs(u);return s*(a*u+(1-a)*Math.pow(u,3.4))*R;};
  for(let j=0;j<=n;j++)for(let i=0;i<=n;i++){const o=(j*(n+1)+i)*3;P[o]=f(i/n*2-1);P[o+2]=f(j/n*2-1);}
  for(let j=0;j<n;j++)for(let i=0;i<n;i++){const a=j*(n+1)+i,b=a+1,d=a+n+1,e=d+1;ix.set([a,d,b,b,d,e],k);k+=6;}
  const g=new T.BufferGeometry();g.setAttribute('position',new T.BufferAttribute(P,3));g.setIndex(new T.BufferAttribute(ix,1));
  const u={...W.U,tWav:{value:W.tex.wave},tRefl:{value:null},tSim:{value:null},reflM:{value:new T.Matrix4()},ctr:{value:new T.Vector2()},simO:{value:new T.Vector2()},simS:{value:1},
    boats:{value:[...Array(NB)].map(()=>new T.Vector4(0,0,0,-99))},headP:{value:new T.Vector3()},headD:{value:new T.Vector3(0,0,1)}};
  const mat=new T.ShaderMaterial({uniforms:u,vertexShader:W.GL+`
    uniform vec2 ctr,simO;uniform float simS;uniform sampler2D tSim;varying vec3 vW;varying float vH;
    void main(){vec2 p=position.xz+ctr;float land=landS(p).r,d=length(position.xz);vec3 w=waves(p)*shoreAmp(land)*(1.-smoothstep(500.,1500.,d));vH=w.x;float y=w.x;
      vec2 s=(p-simO)/simS;vec2 e=smoothstep(vec2(0.),vec2(.05),s)*smoothstep(vec2(0.),vec2(.05),1.-s);if(e.x*e.y>0.)y+=texture2D(tSim,s).r*e.x*e.y;
      vW=vec3(p.x,y,p.y);gl_Position=projectionMatrix*viewMatrix*vec4(vW,1.);}`,
    fragmentShader:W.GL+`
    uniform sampler2D tWav,tRefl,tSim;uniform mat4 reflM;uniform vec2 simO;uniform float simS;uniform vec4 boats[${NB}];uniform vec3 headP,headD;varying vec3 vW;varying float vH;
    vec3 nm(vec2 u){return texture2D(tWav,u).xyz*2.-1.;}
    void main(){
      vec3 toC=cameraPosition-vW;float dist=length(toC);vec3 V=toC/dist;float land=landS(vW.xz).r,dep=max(vW.y-land,0.);
      vec3 w=waves(vW.xz)*shoreAmp(land)*(1.-smoothstep(700.,1900.,dist));
      vec4 sm=vec4(0.);vec2 sl=vec2(0.);vec2 s=(vW.xz-simO)/simS;vec2 e=smoothstep(vec2(0.),vec2(.06),s)*smoothstep(vec2(0.),vec2(.06),1.-s);float se=e.x*e.y;
      if(se>0.){float h=1./${F(G.sim)};sm=texture2D(tSim,s)*se;sl=vec2(texture2D(tSim,s+vec2(h,0.)).r-texture2D(tSim,s-vec2(h,0.)).r,texture2D(tSim,s+vec2(0.,h)).r-texture2D(tSim,s-vec2(0.,h)).r)*se/(2.*simS*h);}
      vec2 wd=vec2(${F(Math.sin(L.windA))},${F(Math.cos(L.windA))});mat2 ro=mat2(wd.y,-wd.x,wd.x,wd.y);vec2 q=ro*vW.xz;
      float fd=1./(1.+dist*.0042),nr=1.-smoothstep(20.,150.,dist);
      vec3 d1=nm(q.yx*.021+vec2(time*.021,0.)),d2=nm(q.yx*.063*vec2(1.,-1.)+vec2(time*.043,.3)),d3=nm(q.yx*.21+vec2(time*.085,time*.01));
      vec2 dn=(d1.yx*.95+d2.yx*vec2(-.72,.72)+d3.yx*.55*nr)*${F(L.style===2?.42:L.style===1?.24:.25)}*fd;dn=transpose(ro)*dn;
      vec2 slope=w.yz+sl*1.15-dn;vec3 N=normalize(vec3(-slope.x,1.,-slope.y));
      float sv=landSun(vW+vec3(0.,.6,0.));
      /* the boats' shadow on the water */
      float bs=1.;for(int i=0;i<${NB};i++){vec2 d=vW.xz-boats[i].xy+SUN.xz/max(SUN.y,.3)*max(boats[i].w+.35,0.);float cs=cos(boats[i].z),sn=sin(boats[i].z);vec2 l=vec2(d.x*cs-d.y*sn,d.x*sn+d.y*cs);l=abs(l)-vec2(.9,2.6);float r=length(max(l,0.))+min(max(l.x,l.y),0.);bs*=mix(1.,smoothstep(-.5,1.1,r),.82/(1.+max(boats[i].w,0.)*.35));}
      sv*=bs;
      float nv=max(dot(N,V),0.),fr=.02+.98*pow(1.-nv,5.);fr=mix(fr,fr*.62,clamp(dist/900.,0.,1.))*${F(L.refl)};
      /* what the water mirrors */
      vec4 rp=reflM*vec4(vW.x,0.,vW.z,1.);vec2 ru=rp.xy/rp.w;ru+=vec2(N.x*V.z-N.z*V.x,-(N.x*V.x+N.z*V.z))*vec2(.16,.26)*(.35+.65*fd);ru=clamp(ru,.003,.997);
      vec3 re=texture2D(tRefl,ru).rgb;
      /* what the water is colored by */
      vec2 bp=vW.xz-V.xz/max(V.y,.3)*min(dep,5.)*.62;float bd=max(vW.y-landS(bp).r,0.),pl=bd*(1.+.55/max(V.y,.28));
      float ca=0.;${L.style===1?`{vec2 c=bp*.055;float a1=texture2D(tNoise,c+time*.012).b,a2=texture2D(tNoise,c*1.31-time*.010+.4).b;ca=pow(min(a1,a2)*1.75,2.6)*2.6*exp(-bd*.28)*(1.-smoothstep(30.,190.,dist));}`:''}
      vec3 light=SUNC*sv*max(SUN.y,.12)*.30+AMB*.55*bs+flash*vec3(.2,.25,.35);
      vec3 bed=${V3(L.bed)}*(.72+.5*texture2D(tNoise,bp*.047).r)*(1.+ca*sv);
      vec3 Tr=exp(-${V3(L.absorb)}*pl);
      vec3 body=mix(${V3(L.scat)}*(1.+.5*texture2D(tNoise,vW.xz*.004).r),bed,Tr)*light;
      float back=pow(max(dot(-V,SUN),0.),3.);body+=${V3(L.scat)}*SUNC*sv*(back*1.1+.18)*smoothstep(-.1,1.,vH/${F(L.waveA*1.6)}+length(slope)*.6);
      vec3 c=mix(body,re,clamp(fr,0.,1.));
      /* the sun on the waves */
      vec3 Hv=normalize(V+SUN);float nh=max(dot(N,Hv),0.),gl=mix(420.,130.,clamp(dist/500.,0.,1.));
      c+=SUNC*sv*pow(nh,gl)*(gl*.02)*(.02+.98*pow(1.-max(dot(V,Hv),0.),5.))*${F(L.night?3:2.4)};
      /* foam: shore, crests, wakes */
      vec2 fu=vW.xz-slope*.7;float f1=texture2D(tNoise,fu*.052+time*.004).b,f2=texture2D(tNoise,fu*.17-time*.006).b,f3=texture2D(tNoise,fu*.55).b,pat=f1*.42+f2*.38+f3*.30*nr+.1*(1.-nr);
      float lap=sin(time*.85+texture2D(tNoise,vW.xz*.012).r*22.)*.5+.5,sh=smoothstep(1.35+lap*.6,.05,dep)*${F(L.style===1?.72:.85)};
      float cr=smoothstep(${F(L.crest[0]*L.waveA)},${F(L.crest[1]*L.waveA)},vH+texture2D(tNoise,vW.xz*.02).g*.2)*.8;
      float vf=0.;for(int i=0;i<2;i++){if(vort[i].w<=0.)continue;vec2 d=vW.xz-vort[i].xy;float r=length(d)/vort[i].z;if(r>1.5)continue;float a=atan(d.y,d.x);float n=texture2D(tNoise,vec2(cos(a+log(r+.08)*2.6-time*1.5),sin(a+log(r+.08)*2.6-time*1.5))*(.10+r*.07)).r;float sp=.5+.5*sin(a*3.+log(r+.08)*8.-time*4.5);vf=max(vf,(.25+.75*sp)*smoothstep(.30,.66,n)*(1.-smoothstep(.75,1.5,r))*min(vort[i].w*.4,1.)*1.1+smoothstep(.20,.05,r)*.7);}
      float fm=max(max(max(sh,cr),vf),clamp(sm.b,0.,1.)),foam=smoothstep(1.-fm,1.38-fm*.72,pat+fm*.18)*smoothstep(0.,.06,fm);foam=max(foam,smoothstep(.62,1.,sm.b)*.72);
      vec3 fc=(SUNC*sv*(.12+.30*max(dot(N,SUN),0.))+AMB*.85*bs+flash*.4)*.92;
      c=mix(c,fc,clamp(foam,0.,1.)*mix(.92,.6,clamp(dist/600.,0.,1.)));c=mix(c,fc*.55+c*.6,clamp(sm.b*.35,0.,.35)*(1.-foam));
      ${L.night?`{vec3 h=vW-headP;float hd=length(h);h/=hd;float cn=smoothstep(.86,.985,dot(h,headD))/(1.+hd*hd*.0012);c+=vec3(1.,.93,.8)*cn*(foam*1.5+.035+.5*pow(max(dot(reflect(h,N),V),0.),24.));}`:''}
      if(boom.w>0.){vec3 b=boom.xyz-vW;float bl=dot(b,b);c+=boomC*boom.w*(.05+foam*.5+.9*pow(max(dot(normalize(V+b/sqrt(bl)),N),0.),60.))/(1.+bl*.012);}
      gl_FragColor=vec4(applyAir(c,vW),1.);}`});
  const m=new T.Mesh(g,mat);m.frustumCulled=false;m.layers.set(1);return m;
}
/* The ripples: a real wave simulation on a patch of water that travels with the player. */
export class Sim{
  constructor(W){this.W=W;const N=this.N=W.G.sim;this.dx=256/N;this.size=256;
    const o={type:T.FloatType,minFilter:T.LinearFilter,magFilter:T.LinearFilter,depthBuffer:false};this.a=new T.WebGLRenderTarget(N,N,o);this.b=new T.WebGLRenderTarget(N,N,o);
    this.o=new T.Vector2(1e9,1e9);this.acc=0;
    const dt=1/60,c2=49/(this.dx*this.dx);
    this.mat=new T.ShaderMaterial({depthTest:false,depthWrite:false,uniforms:{tPrev:{value:null},shift:{value:new T.Vector2()},org:{value:new T.Vector2()},bt:{value:[...Array(NB)].map(()=>new T.Vector4())},bs:{value:[...Array(NB)].map(()=>new T.Vector4())}},
      vertexShader:'void main(){gl_Position=vec4(position.xy,0.,1.);}',
      fragmentShader:`uniform sampler2D tPrev;uniform vec2 shift,org;uniform vec4 bt[${NB}],bs[${NB}];
      vec4 P(ivec2 p){return(p.x<0||p.y<0||p.x>=${N}||p.y>=${N})?vec4(0.):texelFetch(tPrev,p,0);}
      void main(){ivec2 p=ivec2(gl_FragCoord.xy)+ivec2(shift);vec4 c=P(p),l=P(p+ivec2(1,0))+P(p-ivec2(1,0))+P(p+ivec2(0,1))+P(p-ivec2(0,1));
        float v=(c.g+(l.r-4.*c.r)*${F(c2*dt)})*.988,f=mix(c.b,l.b*.25,.035)*${F(Math.exp(-dt/2.4))};
        vec2 w=org+gl_FragCoord.xy*${F(this.dx)};
        for(int i=0;i<${NB};i++){float s=bt[i].w;if(s<=0.)continue;vec2 d=w-bt[i].xy;if(dot(d,d)>90.)continue;float cs=cos(bt[i].z),sn=sin(bt[i].z);float x=d.x*cs-d.y*sn,z=d.x*sn+d.y*cs;
          v-=exp(-(x*x/1.0+z*z/5.))*s*bs[i].x;v+=exp(-(pow(abs(x)-1.7,2.)/.35+pow(z+.6,2.)/6.))*s*bs[i].x*.36;
          float st=smoothstep(1.45,.35,abs(x))*smoothstep(-5.4,-3.,z)*smoothstep(-.6,-1.8,z),ch=exp(-pow((abs(x)-1.25)/.42,2.))*smoothstep(-3.4,-1.6,z)*smoothstep(2.2,.4,z);
          f=max(f,min(1.,max(st*1.05,ch*.85)*bs[i].y));f+=bs[i].z*exp(-dot(d,d)/7.);}
        float h=clamp(c.r+v*${F(dt)},-1.4,1.4)*.9985;vec2 e=min(gl_FragCoord.xy,vec2(${F(N)})-gl_FragCoord.xy);float ed=smoothstep(0.,26.,min(e.x,e.y));
        gl_FragColor=vec4(h*mix(.9,1.,ed),v*mix(.85,1.,ed),min(f,1.3),1.);}`});
  }
  run(dt,x,z,boats){this.acc=Math.min(this.acc+dt,2.01/60);let n=0;
    while(this.acc>=1/60){this.acc-=1/60;const q=this.dx,ox=Math.floor((x-this.size/2)/q)*q,oz=Math.floor((z-this.size/2)/q)*q,u=this.mat.uniforms;
      if(this.o.x>1e8)u.shift.value.set(9999,9999);else u.shift.value.set(Math.round((ox-this.o.x)/q),Math.round((oz-this.o.y)/q));
      this.o.set(ox,oz);u.org.value.copy(this.o);u.tPrev.value=this.a.texture;
      boats.forEach((b,i)=>{if(i>=NB)return;const sp=Math.hypot(b.vx,b.vz),on=b.wet&&!b.ghost;u.bt.value[i].set(b.x,b.z,b.yaw,(on||b.slam>0)&&!b.frozen?clamp(sp/18,.12,1):0);u.bs.value[i].set(3.4+(b.slam>0?b.slam*2.2:0),clamp((sp-5)/16)*(on&&!b.frozen?1:0),b.slam>0?Math.min(b.slam*.22,1):0,0);b.slam=0;});
      W_pass(this.W,this.mat,this.b);[this.a,this.b]=[this.b,this.a];n++;}
    return n;}
}
const qs=new T.Scene(),qc=new T.OrthographicCamera(-1,1,1,-1,0,1),qg=new T.BufferGeometry();qg.setAttribute('position',new T.Float32BufferAttribute([-1,-1,0,3,-1,0,-1,3,0],3));const qm=new T.Mesh(qg);qm.frustumCulled=false;qs.add(qm);
/* the quad keeps the last material, and with it the whole race, and it knows the renderer: let go of both */
export function W_free(){qm.material=null;qg.dispose();}
export function W_pass(W,mat,rt){qm.material=mat;W.r.setRenderTarget(rt);W.r.render(qs,qc);}
/* The mirrored view: the same scene from below the surface, cut at the waterline. */
export class Mirror{
  constructor(W,w,h){this.rt=new T.WebGLRenderTarget(w,h,{type:T.HalfFloatType,samples:0});this.cam=new T.PerspectiveCamera();this.pl=new T.Plane();this.W=W;this.cam.layers.set(0);}
  render(cam,M){const c=this.cam,p=cam.position,d=new T.Vector3(0,0,-1).transformDirection(cam.matrixWorld),u=new T.Vector3(0,1,0).transformDirection(cam.matrixWorld);
    c.position.set(p.x,-p.y,p.z);c.up.set(u.x,-u.y,u.z);c.lookAt(p.x+d.x,-(p.y+d.y),p.z+d.z);c.near=cam.near;c.far=cam.far;c.updateMatrixWorld();c.projectionMatrix.copy(cam.projectionMatrix);c.matrixWorldInverse.copy(c.matrixWorld).invert();
    M.set(.5,0,0,.5,0,.5,0,.5,0,0,.5,.5,0,0,0,1).multiply(c.projectionMatrix).multiply(c.matrixWorldInverse);
    this.pl.set(new T.Vector3(0,1,0),.25).applyMatrix4(c.matrixWorldInverse);const n=this.pl.normal,e=c.projectionMatrix.elements,q=new T.Vector4((Math.sign(n.x)+e[8])/e[0],(Math.sign(n.y)+e[9])/e[5],-1,(1+e[10])/e[14]),k=2/(n.x*q.x+n.y*q.y+n.z*q.z+this.pl.constant*q.w);
    e[2]=n.x*k;e[6]=n.y*k;e[10]=n.z*k+1;e[14]=this.pl.constant*k;c.projectionMatrixInverse.copy(c.projectionMatrix).invert();
    this.W.r.setRenderTarget(this.rt);this.W.r.render(this.W.scene,c);}
}
