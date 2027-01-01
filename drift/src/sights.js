import*as T from'three';
import{lit,Geo}from'./land.js';
import{clamp,lerp,smooth,noise2,rng,TAU,F}from'./util.js';
/* What makes each map a place: rock arches and waterfalls, the broken freighter, the platform out at sea. */
const flat=()=>{const P=[],K=[];const t=(a,b,c,k)=>{for(const p of[a,b,c]){P.push(...p);K.push(...k);}},q=(a,b,c,d,k)=>{t(a,b,c,k);t(a,c,d,k);};
  return{t,q,box(x0,x1,y0,y1,z0,z1,k){const v=(x,y,z)=>[x?x1:x0,y?y1:y0,z?z1:z0];q(v(0,0,1),v(1,0,1),v(1,1,1),v(0,1,1),k);q(v(1,0,0),v(0,0,0),v(0,1,0),v(1,1,0),k);q(v(1,0,1),v(1,0,0),v(1,1,0),v(1,1,1),k);q(v(0,0,0),v(0,0,1),v(0,1,1),v(0,1,0),k);q(v(0,1,1),v(1,1,1),v(1,1,0),v(0,1,0),k);q(v(0,0,0),v(1,0,0),v(1,0,1),v(0,0,1),k);},
    done(){const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(P,3));g.setAttribute('color',new T.Float32BufferAttribute(K,3));g.computeVertexNormals();return g;}};};
export class Sights{
  constructor(W){this.W=W;const{C,L,land:D}=W,g=this.g=new T.Group();this.mist=[];this.fire=[];this.em=0;
    for(const[n,a]of C.arches.entries()){const c=C.at(a.i,0),no=noise2(C.seed+n*13+3),R=C.w[a.i]+7,H=R*.62+9,A=52,B=26,P=[],I=[],ux=Math.cos(c.yaw),uz=-Math.sin(c.yaw),fx=Math.sin(c.yaw),fz=Math.cos(c.yaw);
      for(let i=0;i<=A;i++){const t=i/A*Math.PI,x=Math.cos(t)*R,y=Math.sin(t)*H-4,nx=Math.cos(t)/R,ny=Math.sin(t)/H,l=Math.hypot(nx,ny),r=5.6+2.6*Math.abs(Math.cos(t));
        for(let j=0;j<B;j++){const s=j/B*TAU,cs=Math.cos(s),sn=Math.sin(s),k=r*(1+no.fbm(cs*1.2+t*3,sn*1.2+t*2.3,4)*.62+no.ridge(cs*2+t*5,sn*2+7,3)*.16),q=cs*k,d=sn*k*1.35;P.push(c.x+ux*(x+nx/l*q)+fx*d,y+ny/l*q,c.z+uz*(x+nx/l*q)+fz*d);}}
      for(let i=0;i<A;i++)for(let j=0;j<B;j++){const a=i*B+j,b=i*B+(j+1)%B,d=a+B,e=b+B;I.push(a,d,b,b,d,e);}
      const ge=new T.BufferGeometry();ge.setAttribute('position',new T.Float32BufferAttribute(P,3));ge.setIndex(I);ge.computeVertexNormals();const m=new T.Mesh(ge,W.groundMat);m.castShadow=m.receiveShadow=true;g.add(m);}
    if(C.falls.length){const mat=new T.ShaderMaterial({transparent:true,depthWrite:false,side:T.DoubleSide,uniforms:W.U,vertexShader:W.GL+'varying vec2 vU;varying vec3 vW;void main(){vU=uv;vW=position;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}',
        fragmentShader:W.GL+`varying vec2 vU;varying vec3 vW;void main(){float s=vU.x*2.-1.,f=vU.y;vec2 q=vec2(vU.x*.10,f*.55);float a=texture2D(tNoise,q*vec2(1.,.55)+vec2(0.,time*.17)).r,b=texture2D(tNoise,q*vec2(2.7,1.1)+vec2(.3,time*.31)).g,c=texture2D(tNoise,vec2(vU.x*.7,f*.9+time*.42)).b;
          float st=a*.5+b*.35+c*.25,e=1.-smoothstep(.45,1.,abs(s)+(a-.5)*.7);float al=e*smoothstep(.30,.62,st+e*.22)*smoothstep(1.,.95,f);float sv=landSun(vW+vec3(0.,2.,0.));vec3 k=(SUNC*sv*.17+AMB*.95)*(.55+.75*st);gl_FragColor=vec4(applyAir(k,vW),al*.94);}`});
      for(const a of C.falls){let best=null;for(const s of[1,-1]){const p=C.at(a.i,s*(C.w[a.i]+30)),h=D.at(p.x,p.z);if(!best||h>best.h)best={s,h};}
        const s=best.s,w0=C.w[a.i],n=44,m=12,P=[],U=[],I=[],tan=C.at(a.i),tx=Math.sin(tan.yaw),tz=Math.cos(tan.yaw);let foot=null;
        for(let i=0;i<=n;i++){const o=w0-5+i/n*42,p=C.at(a.i,s*o);for(let j=0;j<=m;j++){const u=j/m,wd=(u-.5)*lerp(13,8,i/n),x=p.x+tx*wd,z=p.z+tz*wd,h=D.at(x,z);P.push(x,Math.max(h,-.6)+.75,z);U.push(u,i/n);if(!foot&&h>-.2&&j===6)foot=[x,z];}}
        for(let i=0;i<n;i++)for(let j=0;j<m;j++){const q=i*(m+1)+j;I.push(q,q+1,q+m+1,q+1,q+m+2,q+m+1);}
        const ge=new T.BufferGeometry();ge.setAttribute('position',new T.Float32BufferAttribute(P,3));ge.setAttribute('uv',new T.Float32BufferAttribute(U,2));ge.setIndex(I);const me=new T.Mesh(ge,mat);me.renderOrder=2;g.add(me);if(foot)this.mist.push({x:foot[0],z:foot[1],tx,tz});}}
    if(C.wreck)this.wreck();
  }
  wreck(){const{W,g}=this,{C}=W,i=C.wreck.i,R=rng(5),BL=[.030,.034,.042],RED=[.20,.028,.018],DK=[.055,.050,.046],WH=[.42,.42,.40],IN=[.05,.03,.02],WIN=[-1,-1,-1],BOX=[[.34,.045,.025],[.035,.11,.27],[.34,.20,.025],[.045,.20,.12],[.30,.30,.29]];
    const mat=lit(new T.MeshStandardMaterial({color:0xffffff,vertexColors:true,roughness:.72,metalness:.25,side:T.DoubleSide}),W,'wreck',{
      albedo:'float wn=step(vColor.r,-.5);{float a=texture2D(tNoise,vec2((vW.x+vW.z)*.028,vW.y*.05)).r,b=texture2D(tNoise,vec2((vW.x-vW.z)*.16,vW.y*.03)).g;diffuseColor.rgb=wn>.5?vec3(.03):mix(diffuseColor.rgb*(.7+.6*b),vec3(.17,.055,.02)*(.6+.9*a),smoothstep(.46,.70,a*.6+b*.45)*.85);}',
      glow:'totalEmissiveRadiance+=wn*vec3(1.,.62,.26)*3.4*step(.42,texture2D(tNoise,vW.xz*.031+floor(vW.y*.5)*.17).r);'});
    C.wreck.parts.forEach(([a,b],k)=>{const f=flat(),Lh=b-a,n=26,sg=k?1:-1,X=u=>sg*(u-.5)*Lh,sec=u=>{const bow=k?1-Math.pow(clamp((u-.86)/.14),2)*.35:Math.pow(1-Math.pow(clamp((u-.52)/.48),2.1),.62),jag=u<.02?(R()-.5):0;return{hb:6.3*Math.max(bow,.02),top:7.4+(k?0:Math.pow(clamp((u-.45)/.55),2)*4.2),kb:Math.max(bow-.22,.02)*5.6,jag};};
      const ring=u=>{const s=sec(u),x=X(u),x2=x+(k?0:sg*Math.pow(u,6)*3.4);return[[x2,s.top,-s.hb],[x2,1.2,-s.hb*.98],[x,-4.5,-s.kb],[x,-4.5,s.kb],[x2,1.2,s.hb*.98],[x2,s.top,s.hb]];};
      let p=null;for(let j=0;j<=n;j++){const r=ring(j/n);if(!j)for(const v of r)v[0]-=sg*R()*3.4;if(p){const col=[BL,RED,RED,RED,BL];for(let e=0;e<5;e++)f.q(p[e],r[e],r[e+1],p[e+1],col[e]);const d=v=>[v[0],v[1]-.9,v[2]];f.q(d(p[0]),d(p[5]),d(r[5]),d(r[0]),DK);}p=r;}
      /* the torn end: decks and frames seen from outside */
      for(let y=-3;y<6;y+=2.6){const x=X(0)-sg*(R()*1.6);f.box(Math.min(x,X(.16)),Math.max(x,X(.16)),y,y+.22,-5.7,5.7,IN);}f.box(X(.16)-.1,X(.16)+.1,-4,6.4,-6,6,IN);for(let z=-5;z<6;z+=2.4){const x=X(0)-sg*R()*2;f.box(Math.min(x,X(.1)),Math.max(x,X(.1)),-3.4,6.2,z-.12,z+.12,IN);}
      const xb=(u0,u1,y0,y1,z0,z1,c)=>f.box(Math.min(X(u0),X(u1)),Math.max(X(u0),X(u1)),y0,y1,z0,z1,c);
      if(k){const u=Lh,s=v=>v/u;for(let d=0;d<4;d++){const y=6.5+d*2.7,i0=.60+d*.018,i1=.90-d*.022;xb(i0,i1,y,y+2.62,-5.4+d*.35,5.4-d*.35,WH);const x0=X(i0),x1=X(i1);for(const z of[-(5.42-d*.35),5.42-d*.35])for(let q=0;q<7;q++){const x=lerp(x0,x1,(q+.6)/7.4);f.box(x-.42,x+.42,y+1,y+1.85,z-.03,z+.03,WIN);}for(let q=0;q<6;q++){const z=lerp(-4.3,4.3,q/5),x=x0-sg*.03;f.box(x-.03,x+.03,y+1,y+1.85,z-.5,z+.5,WIN);}}
        xb(.74,.74+s(3.4),17.3,22,-1.7,1.7,RED);xb(.66,.66+s(.3),17.3,26,-.15,.15,WH);xb(.655,.655+s(.6),23.5,23.8,-2.6,2.6,WH);}
      else{for(let q=0;q<9;q++){const u=.08+(q%5)*.115,l=q>4?2.7:0,z=(q*37%3-1)*2.7,c=BOX[q%5];xb(u,u+.105,6.55+l,9.15+l,z-1.25,z+1.25,c);}xb(.30,.30+.012,6,19,-.3,.3,WH);xb(.30,.52,17.6,18,-.14,.14,WH);}
      const m=new T.Mesh(f.done(),mat),c=C.at(i,(a+b)/2);m.castShadow=m.receiveShadow=true;const h=new T.Group();h.position.set(c.x,k?-.6:.3,c.z);h.rotation.y=c.yaw;m.scale.x=-1;m.rotation.set(k?.09:-.17,0,k?-.028:-.075);h.add(m);g.add(h);
      const e=C.at(i,k?a+3:b-3);this.fire.push({x:e.x,y:k?5.5:6.5,z:e.z,s:1});});
    /* loose containers, half sunk */
    const f=flat();for(let q=0;q<5;q++){const o=C.at(i+7+q*4,(q%2?1:-1)*(C.w[i]*.78+R()*5)),y=R()*1.1-1.2;if(!C.free(o.x,o.z,i))continue;const m=new T.Group();const b=flat();b.box(-3,3,y,y+2.6,-1.25,1.25,BOX[q]);const me=new T.Mesh(b.done(),mat);me.rotation.set(R()*.4-.2,R()*6,R()*.5-.25);me.position.set(o.x,0,o.z);me.castShadow=true;m.add(me);g.add(m);}
    const c=C.at(i,0),L=this.lamp=new T.PointLight(0xff8a3a,900,120,1.5);L.position.set(c.x,9,c.z);g.add(L);
    /* the platform, out at sea */
    const p=C.at(i+16,-C.w[i]-210),q=C.at(i+16,C.w[i]+210),o=W.land.at(p.x,p.z)<W.land.at(q.x,q.z)?p:q,r=flat(),ST=[.10,.105,.12],YE=[.34,.22,.03];for(const x of[-16,16])for(const z of[-13,13]){r.box(x-1.7,x+1.7,-8,20,z-1.7,z+1.7,ST);}for(const z of[-13,13])r.box(-16,16,8,9.4,z-.6,z+.6,ST);for(const x of[-16,16])r.box(x-.6,x+.6,8,9.4,-13,13,ST);
    r.box(-23,23,20,23,-18,18,ST);r.box(-20,-4,23,31,-15,2,WH);r.box(2,14,23,28,-14,-4,YE);r.box(-18,-8,31,34,-12,-3,WH);for(let q=0;q<9;q++)for(let d=0;d<2;d++)r.box(-19+q*1.7,-18+q*1.7,24.4+d*3.4,25.6+d*3.4,1.98,2.08,WIN);for(let q=0;q<9;q++)r.box(-21+q*5,-20.2+q*5,21,21.8,17.95,18.1,WIN);
    for(let q=0;q<10;q++){const a=5-q*.42,y=23+q*4;for(const x of[-a,a])for(const z of[-a,a])r.box(x+7-.25,x+7+.25,y,y+4,z+7-.25,z+7+.25,YE);for(const s of[-a,a]){r.box(7-a,7+a,y,y+.3,7+s-.15,7+s+.15,YE);r.box(7+s-.15,7+s+.15,y,y+.3,7-a,7+a,YE);}}r.box(21,44,23,23.8,-.5,.5,ST);r.box(43.4,44.4,23,33,-.5,.5,ST);
    const rm=new T.Mesh(r.done(),mat);rm.position.set(o.x,0,o.z);rm.rotation.y=c.yaw+.5;g.add(rm);rm.updateMatrixWorld();const v=new T.Vector3(44,34,0).applyMatrix4(rm.matrixWorld);this.fire.push({x:v.x,y:v.y,z:v.z,s:3.4,far:1});}
  tick(dt,cam){const S=this.W.spray,R=Math.random;this.em+=dt;if(this.em<.05)return;this.em=0;
    for(const m of this.mist){const d=(m.x-cam.x)**2+(m.z-cam.z)**2;if(d>6.4e4)continue;const o=(R()-.5)*12;S.add(m.x+m.tx*o,.6+R()*1.5,m.z+m.tz*o,(R()-.5)*7,2+R()*3.4,(R()-.5)*7,1.6+R()*1.4,1.5+R()*1.4,1,.8);}
    for(const f of this.fire){const d=(f.x-cam.x)**2+(f.z-cam.z)**2;if(d>(f.far?5e5:1e5))continue;for(let i=0;i<(f.far?1:2);i++)S.add(f.x+(R()-.5)*2.6*f.s,f.y,f.z+(R()-.5)*2.6*f.s,(R()-.5)*2,3+R()*3*f.s,(R()-.5)*2,.7+R()*.6,(.9+R()*.8)*f.s,4,.75);if(!f.far&&R()<.45)S.add(f.x,f.y+3,f.z,2+R()*2,4+R()*2,1+R(),2.6+R()*1.4,1.7+R()*1.3,6,.7);if(!f.far&&R()<.3)S.add(f.x,f.y+1,f.z,(R()-.5)*7,5+R()*5,(R()-.5)*7,1+R(),.09,3);}
    if(this.lamp)this.lamp.intensity=700+R()*420;}
}
