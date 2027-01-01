import*as T from'three';
import{lit}from'./land.js';
import{clamp,lerp,smooth,TAU}from'./util.js';
/* A tunnel-hull race boat, built from lofted shapes. Forward is +z, about 7 m long. */
const pw=(v,e)=>Math.sign(v)*Math.pow(Math.abs(v),e);
function loft(sec,{n=64,m=36,cap0=false,cap1=false}={}){
  const P=[],UV=[],I=[];
  for(let i=0;i<=n;i++){const t=i/n,s=sec(t),e=2/(s.e||2);for(let j=0;j<=m;j++){const a=j/m*TAU-Math.PI/2,c=Math.cos(a),q=Math.sin(a);P.push((s.x||0)+pw(c,e)*s.rx,s.y+pw(q,e)*(q<0?(s.rb??s.ry):s.ry),s.z);UV.push(j/m,t);}}
  for(let i=0;i<n;i++)for(let j=0;j<m;j++){const a=i*(m+1)+j,b=a+1,d=a+m+1,e=d+1;I.push(a,b,d,b,e,d);}
  const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(P,3));g.setAttribute('uv',new T.Float32BufferAttribute(UV,2));g.setIndex(I);g.computeVertexNormals();
  const N=g.attributes.normal;for(let i=0;i<=n;i++){const a=i*(m+1),b=a+m,x=N.getX(a)+N.getX(b),y=N.getY(a)+N.getY(b),z=N.getZ(a)+N.getZ(b),l=1/(Math.hypot(x,y,z)||1);N.setXYZ(a,x*l,y*l,z*l);N.setXYZ(b,x*l,y*l,z*l);}
  if(!cap0&&!cap1)return g;
  const p=[...g.attributes.position.array],nn=[...N.array],uv=[...UV],ii=[...I];
  for(const[on,i,s]of[[cap0,0,-1],[cap1,n,1]]){if(!on)continue;const q=sec(i/n),c=p.length/3;p.push(q.x||0,q.y,q.z);nn.push(0,0,s);uv.push(.02,.5);for(let j=0;j<=m;j++){const o=(i*(m+1)+j)*3;p.push(P[o],P[o+1],P[o+2]);nn.push(0,0,s);uv.push(.02,.5);}for(let j=0;j<m;j++)s<0?ii.push(c,c+j+2,c+j+1):ii.push(c,c+j+1,c+j+2);}
  const h=new T.BufferGeometry();h.setAttribute('position',new T.Float32BufferAttribute(p,3));h.setAttribute('normal',new T.Float32BufferAttribute(nn,3));h.setAttribute('uv',new T.Float32BufferAttribute(uv,2));h.setIndex(ii);return h;
}
const taper=(t,a,p)=>Math.pow(clamp(1-Math.pow(clamp((t-a)/(1-a)),p)),.5);
let GEO;
function geos(){
  if(GEO)return GEO;const g={};
  const spon=s=>loft(t=>{const k=taper(t,.42,2.1);return{z:lerp(-2.7,3.7,t),x:s*(1.02-.10*smooth(.5,1,t)),y:lerp(.02,.27,smooth(.45,1,t)),rx:.035+.33*k*(.86+.14*smooth(0,.3,t)),ry:.05+.27*k,rb:.03+.33*k,e:2.9};},{n:80,m:40,cap0:true});
  g.sponL=spon(1);g.sponR=spon(-1);
  /* the wide deck between the hulls, thin like a wing */
  g.deck=loft(t=>({z:lerp(-2.62,1.55,t),y:.27+.05*Math.sin(t*3.1),rx:1.0-.10*smooth(.7,1,t),ry:.085*Math.pow(Math.sin(clamp(.10+t*.9)*Math.PI),.4)+.008,e:3.4}),{n:48,m:44,cap0:true});
  g.body=loft(t=>{const k=taper(t,.30,1.9);return{z:lerp(-2.35,3.05,t),y:lerp(.46,.30,smooth(.3,1,t)),rx:.03+.47*k*lerp(.80,1,smooth(0,.35,t)),ry:.03+.36*k,rb:.03+.26*k,e:2.35};},{n:96,m:48,cap0:true});
  g.canopy=loft(t=>{const k=Math.pow(Math.sin(clamp(t)*Math.PI),.62);return{z:lerp(-.55,1.62,t),y:.60-.12*t,rx:.02+.345*k,ry:.02+.44*k*(1-.22*t),e:2.1};},{n:56,m:40});
  g.cowl=loft(t=>{const k=Math.pow(1-Math.pow(t,3.2),.55);return{z:lerp(-2.55,-.15,t),y:.68,rx:.05+.30*k*(.82+.18*smooth(0,.25,t)),ry:.06+.42*k,e:2.6};},{n:52,m:40,cap0:true});
  g.scoop=loft(t=>({z:lerp(-1.35,-.45,t),y:1.12+.02*t,rx:.17*(.55+.45*smooth(0,.7,t)),ry:.10*(.35+.65*smooth(0,.7,t)),e:3}),{n:20,m:28,cap1:true});
  const foil=(w,c,th,z,y)=>{const n=26,P=[],I=[],pts=[];for(let i=0;i<=n;i++){const a=i/n*TAU,x=(1-Math.cos(a))/2,up=a<Math.PI?1:-1,yy=up*th*2.6*(.2969*Math.sqrt(x)-.126*x-.3516*x*x+.2843*x*x*x-.1036*x**4)*2+.10*c*(x-x*x)*-1.6+x*c*.16;pts.push([z+c*.5-x*c,y+yy]);}
    for(let k=0;k<=10;k++)for(const p of pts)P.push(lerp(-w/2,w/2,k/10),p[1],p[0]);for(let k=0;k<10;k++)for(let i=0;i<n;i++){const a=k*(n+1)+i,b=a+n+1;I.push(a,b,a+1,b,b+1,a+1);}
    const q=new T.BufferGeometry();q.setAttribute('position',new T.Float32BufferAttribute(P,3));q.setAttribute('uv',new T.Float32BufferAttribute(new Float32Array(P.length/3*2).fill(.02),2));q.setIndex(I);q.computeVertexNormals();return q;};
  g.wing=foil(2.5,.62,.05,-2.62,1.52);g.wing2=foil(2.42,.26,.03,-2.98,1.72);
  const plate=(pts,th,x)=>{const s=new T.Shape(pts.map(p=>new T.Vector2(p[0],p[1])));const e=new T.ExtrudeGeometry(s,{depth:th,bevelEnabled:true,bevelSize:.012,bevelThickness:.012,bevelSegments:2});e.rotateY(-Math.PI/2);e.translate(x+th/2,0,0);return e;};
  g.end=[-1.26,1.26].map(x=>plate([[-3.18,1.30],[-2.24,1.36],[-2.20,1.62],[-2.55,1.92],[-3.16,1.92]],.03,x));
  g.strut=[-.80,.80].map(x=>plate([[-2.62,.30],[-2.05,.30],[-2.40,1.56],[-2.86,1.56]],.05,x));
  g.motor=loft(t=>({z:lerp(-3.38,-2.55,t),y:.55,rx:.16+.10*Math.sin(t*3.1),ry:.22+.06*Math.sin(t*3.1),rb:.30,e:3}),{n:24,m:28,cap0:true,cap1:true});
  g.band=loft(t=>({z:lerp(-3.20,-2.92,t),y:.55,rx:.263,ry:.283,rb:.318,e:3}),{n:4,m:36,cap0:true,cap1:true});
  g.rib=[-1.02,1.02].map(x=>{const b=new T.BoxGeometry(.52,.035,.20);b.translate(x,-.10,-2.80);return b;});
  g.leg=plate([[-3.18,-.62],[-2.86,-.62],[-2.70,.40],[-3.22,.40]],.10,0);
  g.pipe=[-.17,.17].map(x=>{const c=new T.CylinderGeometry(.085,.07,.55,20,1,true);c.rotateX(Math.PI/2);c.translate(x,.98,-2.72);return c;});
  g.tail=[-1.02,1.02].map(x=>{const b=new T.BoxGeometry(.40,.055,.03);b.translate(x,.10,-2.735);return b;});
  g.lamp=[-.965,.965].map(x=>{const b=new T.SphereGeometry(.06,14,10);b.scale(.8,.6,2.2);b.translate(x,.36,2.92);return b;});
  g.flame=new T.ConeGeometry(.16,2.4,16,6,true);g.flame.rotateX(-Math.PI/2);g.flame.translate(0,0,-1.2);
  return GEO=g;
}
function paint(o){
  const c=document.createElement('canvas');c.width=512;c.height=1024;const x=c.getContext('2d'),css=a=>a;
  x.fillStyle=css(o.base);x.fillRect(0,0,512,1024);
  /* top is the middle of the canvas, the bow is up */
  x.fillStyle=o.dark;x.fillRect(0,0,92,1024);x.fillRect(420,0,92,1024);x.fillStyle=o.trim;x.fillRect(92,880,328,144);x.fillStyle=o.base;for(let i=0;i<9;i++){x.beginPath();x.moveTo(92+i*42,1024);x.lineTo(113+i*42,1024);x.lineTo(143+i*42,880);x.lineTo(122+i*42,880);x.fill();}
  x.fillStyle=o.trim;for(const s of[1,-1]){x.beginPath();x.moveTo(256+s*92,1024);x.lineTo(256+s*150,1024);x.lineTo(256+s*112,300);x.lineTo(256+s*62,90);x.lineTo(256+s*52,140);x.closePath();x.fill();}
  x.fillStyle=o.dark;x.beginPath();x.moveTo(236,0);x.lineTo(276,0);x.lineTo(276,250);x.lineTo(236,250);x.fill();
  x.fillStyle=o.ink;x.font='italic 700 120px "Barlow Condensed",Impact,sans-serif';x.textAlign='center';x.save();x.translate(256,400);x.scale(.62,1);x.fillText(o.num,0,0);x.restore();
  x.strokeStyle='rgba(0,0,0,.35)';x.lineWidth=2;for(const y of[470,700,880]){x.beginPath();x.moveTo(92,y);x.lineTo(420,y);x.stroke();}
  const t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;t.anisotropy=8;return t;
}
function plateTex(o,w=512,h=128,txt=o.num){const c=document.createElement('canvas');c.width=w;c.height=h;const x=c.getContext('2d');x.fillStyle=o.trim;x.fillRect(0,0,w,h);x.fillStyle=o.dark;x.beginPath();x.moveTo(0,0);x.lineTo(w*.30,0);x.lineTo(w*.24,h);x.lineTo(0,h);x.fill();x.beginPath();x.moveTo(w,0);x.lineTo(w*.76,0);x.lineTo(w*.70,h);x.lineTo(w,h);x.fill();
  x.fillStyle=o.ink2||'#fff';x.font=`italic 700 ${h*.96}px "Barlow Condensed",Impact,sans-serif`;x.textAlign='center';x.textBaseline='middle';x.fillText(txt,w/2,h*.55);const t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;t.anisotropy=8;return t;}
export function makeBoat(W,o,ghost=false){
  const g=geos(),b=new T.Group(),hull=new T.Group();b.add(hull);let M;
  if(ghost){const m=new T.ShaderMaterial({transparent:true,depthWrite:false,blending:T.AdditiveBlending,uniforms:{k:{value:W.L.night?.35:1}},vertexShader:'varying vec3 n,v;void main(){vec4 p=modelViewMatrix*vec4(position,1.);n=normalMatrix*normal;v=-p.xyz;gl_Position=projectionMatrix*p;}',fragmentShader:'varying vec3 n,v;uniform float k;void main(){float f=1.-abs(dot(normalize(n),normalize(v)));gl_FragColor=vec4(vec3(.35,.75,1.)*(pow(f,2.2)*1.3+.10)*k,1.);}'});M={paint:m,carbon:m,glass:m,metal:m,wing:m,tail:m,lamp:m,pipe:m};}
  else{
    const ph=(k,p)=>lit(new T.MeshPhysicalMaterial(p),W,'boat-'+k),nl=W.L.night;
    M={paint:ph('paint',{map:paint(o),roughness:.34,metalness:.12,clearcoat:1,clearcoatRoughness:.05}),
      carbon:ph('carbon',{color:0x15171b,roughness:.42,metalness:.35,clearcoat:.8,clearcoatRoughness:.12}),
      glass:ph('glass',{color:0x05080c,roughness:.04,metalness:.15,clearcoat:1,clearcoatRoughness:.02}),
      metal:ph('metal',{color:0x9a9ea6,roughness:.28,metalness:1}),pipe:ph('pipe',{color:0x4a4038,roughness:.35,metalness:1,side:T.DoubleSide,emissive:0xff5a14,emissiveIntensity:.0}),
      wing:ph('wing',{color:new T.Color(o.trim),roughness:.32,metalness:.1,clearcoat:1,clearcoatRoughness:.06}),
      tail:ph('tail',{color:0x200000,emissive:0xff1408,emissiveIntensity:nl?9:4}),lamp:ph('lamp',{color:0xffffff,emissive:0xfff0d8,emissiveIntensity:nl?26:3})};
  }
  const add=(ge,m,x=0)=>{for(const q of[].concat(ge)){const e=new T.Mesh(q,m);e.castShadow=!ghost;e.receiveShadow=!ghost;hull.add(e);if(ghost)e.layers.set(1);}};
  add([g.sponL,g.sponR,g.body],M.paint);add(g.cowl,M.wing);add([g.deck,...g.strut,g.leg,g.scoop,...g.end],M.carbon);add(g.canopy,M.glass);add([g.wing,g.wing2],M.wing);add(g.motor,M.carbon);add(g.band,M.wing);add(g.rib,M.metal);add(g.pipe,M.pipe);add(g.tail,M.tail);add(g.lamp,M.lamp);
  if(!ghost){
    const nm=ph2=>lit(new T.MeshPhysicalMaterial(ph2),W,'boat-plate');
    const pl=new T.Mesh(new T.PlaneGeometry(1.18,.27),nm({map:plateTex(o),roughness:.4,clearcoat:1,side:T.DoubleSide,emissive:0xffffff,emissiveMap:null,emissiveIntensity:0}));pl.rotation.y=Math.PI;pl.position.set(0,1.40,-2.93);pl.rotation.x=.12;hull.add(pl);
    for(const s of[1,-1]){const e=new T.Mesh(new T.PlaneGeometry(.80,.42),nm({map:plateTex(o,256,128),roughness:.4,clearcoat:1}));e.rotation.y=s*Math.PI/2;e.position.set(s*1.30,1.64,-2.70);hull.add(e);}
    const fm=new T.ShaderMaterial({transparent:true,depthWrite:false,blending:T.AdditiveBlending,side:T.DoubleSide,uniforms:{k:{value:0},time:W.U.time},vertexShader:'varying float z;varying vec3 fn,fv;uniform float time,k;void main(){z=-position.z/2.4;fn=normalMatrix*normal;vec3 p=position;p.xy*=1.+sin(z*22.-time*60.)*.12;p.z*=.4+k*.9;vec4 q=modelViewMatrix*vec4(p,1.);fv=-q.xyz;gl_Position=projectionMatrix*q;}',fragmentShader:'varying float z;varying vec3 fn,fv;uniform float k;void main(){float e=pow(abs(dot(normalize(fn),normalize(fv))),1.7);vec3 c=mix(vec3(.55,.8,1.)*7.,vec3(1.,.42,.08)*4.,smoothstep(.0,.55,z));gl_FragColor=vec4(c*pow(max(1.-z,0.),1.6)*smoothstep(0.,.10,z)*e*k,1.);}'});
    b.userData.flame=fm;for(const x of[-.17,.17]){const f=new T.Mesh(g.flame,fm);f.position.set(x,.98,-2.95);f.layers.set(1);f.renderOrder=6;hull.add(f);}
    b.userData.pipe=M.pipe;
    const gm=new T.ShaderMaterial({transparent:true,depthWrite:false,blending:T.AdditiveBlending,uniforms:{k:fm.uniforms.k},vertexShader:'varying vec2 u;uniform float k;void main(){u=uv*2.-1.;vec4 c=modelViewMatrix*vec4(0.,0.,0.,1.);c.xy+=position.xy*(.5+k);gl_Position=projectionMatrix*c;}',fragmentShader:'varying vec2 u;uniform float k;void main(){float a=pow(max(1.-length(u),0.),2.6);gl_FragColor=vec4(mix(vec3(1.,.35,.08),vec3(.75,.85,1.),k)*a*(.5+k*5.),1.);}'});for(const x of[-.17,.17]){const f=new T.Mesh(new T.PlaneGeometry(1.1,1.1),gm);f.position.set(x,.98,-3.02);f.layers.set(1);f.renderOrder=6;hull.add(f);}
  }
  b.userData.hull=hull;return b;
}
