import*as T from'three';
import{F,V3,rng,TAU,clamp}from'./util.js';
/* Spray, mist, sparks: each particle's whole flight is worked out on the graphics card from how it was thrown. */
export class Spray{
  constructor(W){this.W=W;const N=this.N=W.G.parts,q=new T.InstancedBufferGeometry();q.setAttribute('position',new T.Float32BufferAttribute([-1,-1,0,1,-1,0,1,1,0,-1,1,0],3));q.setIndex([0,1,2,0,2,3]);q.instanceCount=N;
    const mk=n=>{const a=new T.InstancedBufferAttribute(new Float32Array(N*n),n);a.setUsage(T.DynamicDrawUsage);return a;};
    this.a=mk(4);this.b=mk(4);this.c=mk(4);for(let i=0;i<N;i++)this.a.array[i*4+3]=-99;q.setAttribute('aP',this.a);q.setAttribute('aV',this.b);q.setAttribute('aS',this.c);
    this.i=0;this.from=0;this.n=0;
    const L=W.L,m=new T.ShaderMaterial({transparent:true,depthWrite:false,blending:T.CustomBlending,blendSrc:T.OneFactor,blendDst:T.OneMinusSrcAlphaFactor,uniforms:W.U,
      vertexShader:W.GL+`attribute vec4 aP,aV,aS;varying vec2 vQ;varying vec4 vC;varying float vT;varying vec3 vW;varying float vS;
      void main(){float t=time-aP.w,k=t/aV.w;vQ=position.xy;vT=aS.y;vS=aS.z;if(k<0.||k>1.){gl_Position=vec4(2.,2.,2.,1.);return;}
        float dr=.9,g=-11.;if(vT>.5){dr=2.2;g=-1.1;}if(vT>1.5){dr=1.6;g=-2.;}if(vT>3.5&&vT<4.5){dr=2.6;g=3.;}if(vT>5.5){dr=1.8;g=1.8;}float ex=(1.-exp(-dr*t))/dr;vec3 v0=aV.xyz,p=aP.xyz+v0*ex+vec3(0.,g*(t-ex)/dr,0.),v=v0*exp(-dr*t)+vec3(0.,g*ex,0.);
        float sz=aS.x*(vT<.5?3.8+k*5.:vT<1.5?1.+k*3.6:vT>5.5?1.+k*3.:vT>3.5&&vT<4.5?.7+k*1.7:1.-k*.6),al=smoothstep(0.,.06,k)*(1.-smoothstep(.35,1.,k));al*=smoothstep(-.35,.15,p.y+.3);
        vec4 m=viewMatrix*vec4(p,1.);float d=-m.z;
        if(vT<.5){vec2 s=(viewMatrix*vec4(v,0.)).xy;float l=length(s);vec2 dir=l>.01?s/l:vec2(0.,1.);float st=1.+min(l*.10,2.6);m.xy+=(position.x*vec2(dir.y,-dir.x)+position.y*dir*st)*sz;}
        else{float a=aS.z*6.28+t*(aS.z-.5)*1.6;m.xy+=mat2(cos(a),sin(a),-sin(a),cos(a))*position.xy*sz;}
        float sv=landSun(p+vec3(0.,.5,0.));vec3 V=normalize(cameraPosition-p);float ph=.30+1.9*pow(max(dot(-V,SUN),0.),6.);
        vec3 c=SUNC*sv*ph*(vT<.5?.34:.22)+AMB*.95+flash*.4;if(vT>1.5&&vT<2.5)c=vec3(5.,3.1,.8);if(vT>2.5)c=vec3(3.,1.1,.3);if(vT>3.2&&vT<3.5)c=(.5+.5*cos(6.283*(aS.z+vec3(0.,.33,.67))))*(1.-.4*k)*5.;if(vT>3.5)c=mix(vec3(13.,6.4,1.9),vec3(2.6,.36,.05),smoothstep(0.,.65,k))*${L.night?'.30':'1.'};if(vT>4.5)c=vec3(1.4,4.,7.);if(vT>5.5)c=(SUNC*sv*.10+AMB*.35)*.30+vec3(1.6,.42,.08)*pow(1.-k,7.);
        al*=smoothstep(2.2,7.5,d)*aS.w;vW=p;vC=vec4(applyAir(c,p),al);gl_Position=projectionMatrix*m;}`,
      fragmentShader:`varying vec2 vQ;varying vec4 vC;varying float vT,vS;uniform sampler2D tNoise;
      void main(){float r=length(vQ);if(r>1.)discard;float a;if(vT<.5){/* one quad is a pinch of droplets, not one ball */vec2 q=vQ*.16+vec2(vS*13.7,vS*7.3);float n=texture2D(tNoise,q,-1.).a;a=smoothstep(.60+r*.22,.72+r*.24,n)*(1.-r*r)*.95+pow(1.-r,2.5)*.05;}else if(vT<1.5){float n=texture2D(tNoise,vQ*.11+vS*7.).r;a=pow(1.-r,1.4)*smoothstep(.22,.72,n)*.42;}else if(vT>5.5){float n=texture2D(tNoise,vQ*.12+vS*7.).r;a=pow(1.-r,1.2)*smoothstep(.20,.66,n)*.72;}else if(vT>3.5&&vT<4.5){float n=texture2D(tNoise,vQ*.14+vS*9.).r;a=pow(1.-r,1.15)*smoothstep(.24,.70,n);}else a=pow(1.-r,2.);a*=vC.a;gl_FragColor=vec4(vC.rgb*a,vT>1.5&&vT<5.5?0.:a);}`});
    this.mesh=new T.Mesh(q,m);this.mesh.frustumCulled=false;this.mesh.layers.set(1);this.mesh.renderOrder=5;}
  add(x,y,z,vx,vy,vz,life,size,type,al=1){const o=this.i*4,t=this.W.U.time.value;const a=this.a.array,b=this.b.array,c=this.c.array;a[o]=x;a[o+1]=y;a[o+2]=z;a[o+3]=t;b[o]=vx;b[o+1]=vy;b[o+2]=vz;b[o+3]=life;c[o]=size;c[o+1]=type;c[o+2]=Math.random();c[o+3]=al;this.i=(this.i+1)%this.N;this.n++;}
  flush(){if(!this.n)return;const n=Math.min(this.n,this.N);for(const t of[this.a,this.b,this.c]){if(this.from+n<=this.N)t.addUpdateRange(this.from*4,n*4);else{t.addUpdateRange(this.from*4,(this.N-this.from)*4);t.addUpdateRange(0,(this.from+n-this.N)*4);}t.needsUpdate=true;}this.from=this.i;this.n=0;}
}
export function makeRain(W){
  const n=W.G.rain,q=new T.InstancedBufferGeometry();q.setAttribute('position',new T.Float32BufferAttribute([-1,0,0,1,0,0,1,1,0,-1,1,0],3));q.setIndex([0,1,2,0,2,3]);q.instanceCount=n;const R=rng(9),a=new Float32Array(n*4);for(let i=0;i<a.length;i++)a[i]=R();q.setAttribute('aR',new T.InstancedBufferAttribute(a,4));
  const m=new T.ShaderMaterial({transparent:true,depthWrite:false,blending:T.AdditiveBlending,uniforms:{...W.U,cv:{value:new T.Vector3()}},
    vertexShader:W.GL+`attribute vec4 aR;uniform vec3 cv;varying float vA;varying vec2 vQ;void main(){vec3 B=vec3(46.,30.,46.),fall=vec3(3.5,-25.-aR.w*8.,2.);vec3 p=aR.xyz*B+fall*time;p=mod(p-cameraPosition,B)+cameraPosition-B*.5;vec3 dir=normalize(fall-cv*.55);vec4 m=viewMatrix*vec4(p+dir*position.y*(.55+length(cv)*.018),1.);vec3 s=normalize(cross((viewMatrix*vec4(dir,0.)).xyz,m.xyz));m.xyz+=s*position.x*.0065;vA=smoothstep(1.,5.,-m.z)*(1.-smoothstep(14.,23.,-m.z));vQ=position.xy;gl_Position=projectionMatrix*m;}`,
    fragmentShader:'varying float vA;varying vec2 vQ;uniform float flash;void main(){gl_FragColor=vec4(vec3(.20,.27,.36)*(.55+flash*4.)*vA*(1.-abs(vQ.x))*sin(vQ.y*3.14),1.);}'});
  const e=new T.Mesh(q,m);e.frustumCulled=false;e.layers.set(1);e.renderOrder=7;return e;
}
