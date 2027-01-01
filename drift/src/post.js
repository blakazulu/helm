import*as T from'three';
import{W_pass}from'./water.js';
import{F,V3}from'./util.js';
const VS='varying vec2 vUv;void main(){vUv=position.xy*.5+.5;gl_Position=vec4(position.xy,0.,1.);}';
export class Post{
  constructor(W){this.W=W;const L=W.L,o={depthTest:false,depthWrite:false,vertexShader:VS};
    this.vol=new T.ShaderMaterial({...o,uniforms:{...W.U,tDepth:{value:null},iPV:{value:new T.Matrix4()},cp:{value:new T.Vector3()},px:{value:new T.Vector2()},bP:{value:new T.Vector3(0,-999,0)},bD:{value:new T.Vector3(1,0,0)},hP:{value:new T.Vector3()},hD:{value:new T.Vector3(0,0,1)},steps:{value:W.G.vol}},
      /* light in the mist: walk each view ray and ask the coast whether the sun reaches that point */
      fragmentShader:W.GL.replace(/cameraPosition/g,'cp').replace('uniform sampler2D tLand','uniform vec3 cp;uniform sampler2D tLand')+`varying vec2 vUv;uniform sampler2D tDepth;uniform mat4 iPV;uniform vec2 px;uniform vec3 bP,bD,hP,hD;uniform float steps;
      void main(){float z=texture2D(tDepth,vUv).r;vec4 q=iPV*vec4(vUv*2.-1.,z*2.-1.,1.);vec3 wp=q.xyz/q.w,v=wp-cp;float len=length(v);vec3 d=v/len;float mx=min(len,${L.night?'620.':'900.'});
        float j=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))+time*7.13);
        float mu=dot(d,SUN),g=${F(L.vol.g)},ph=mix((1.-g*g)/pow(1.+g*g-2.*g*mu,1.5),(1.-.09)/pow(1.09-.6*mu,1.5),.25)*.0796;
        vec3 s=vec3(0.);float tr=1.,p0=0.;
        for(float i=0.;i<steps;i++){float f=(i+j)/steps,t=mx*pow(f,1.55),dt=t-p0;p0=t;vec3 p=cp+d*t;
          float n=texture2D(tNoise,p.xz*.0046+vec2(time*.004,p.y*.004)).r*.65+texture2D(tNoise,p.xz*.019-vec2(time*.009,p.y*.014)).g*.35;
          float de=${F(L.vol.d)}*exp(-max(p.y,0.)/${F(L.vol.h)})*mix(1.,smoothstep(.22,.74,n)*2.1,${F(L.vol.noise)});
          vec3 li=SUNC*landSun(p)*ph*${L.night?'3.2':'3.6'}+flash*vec3(.5,.6,.9)*.4;
          ${L.night?`{vec3 b=p-bP;float bl=length(b);float c=abs(dot(b/bl,bD));li+=vec3(1.,.86,.58)*smoothstep(.9962,.9997,c)*20./(1.+bl*.011)*(.10+.90*smoothstep(10.,120.,length(p-cp)))*(1.-.86*smoothstep(.40,.92,abs(dot(d,bD))));}
          {vec3 b=p-hP;float bl=length(b);float c=dot(b/bl,hD);li+=vec3(1.,.93,.82)*smoothstep(.945,.998,c)*smoothstep(2.,16.,bl)*.95/(1.+bl*bl*.0011);}`:''}
          float ab=de*dt;s+=li*ab*tr;tr*=exp(-ab*.8);}
        gl_FragColor=vec4(s,len);}`});
    this.blur=new T.ShaderMaterial({...o,uniforms:{t:{value:null},px:{value:new T.Vector2()}},fragmentShader:'varying vec2 vUv;uniform sampler2D t;uniform vec2 px;void main(){vec4 c=texture2D(t,vUv);vec3 s=c.rgb;float w=1.;for(int i=-2;i<=2;i++)for(int j=-2;j<=2;j++){if(i==0&&j==0)continue;vec4 q=texture2D(t,vUv+vec2(float(i),float(j))*px);float k=exp(-abs(q.a-c.a)/(c.a*.06+.4));s+=q.rgb*k;w+=k;}gl_FragColor=vec4(s/w,c.a);}'});
    this.down=new T.ShaderMaterial({...o,uniforms:{t:{value:null},px:{value:new T.Vector2()},first:{value:0}},fragmentShader:`varying vec2 vUv;uniform sampler2D t;uniform vec2 px;uniform float first;vec3 S(float x,float y){vec3 c=min(texture2D(t,vUv+vec2(x,y)*px).rgb,vec3(40.));return c;}float K(vec3 c){return 1./(1.+max(c.r,max(c.g,c.b))*first);}
      void main(){vec3 a=(S(-2.,-2.)+S(0.,-2.)+S(-2.,0.)+S(0.,0.))*.25,b=(S(2.,-2.)+S(0.,-2.)+S(2.,0.)+S(0.,0.))*.25,c=(S(-2.,2.)+S(0.,2.)+S(-2.,0.)+S(0.,0.))*.25,d=(S(2.,2.)+S(0.,2.)+S(2.,0.)+S(0.,0.))*.25,e=(S(-1.,-1.)+S(1.,-1.)+S(-1.,1.)+S(1.,1.))*.25;
      float wa=K(a)*.125,wb=K(b)*.125,wc=K(c)*.125,wd=K(d)*.125,we=K(e)*.5;gl_FragColor=vec4(max((a*wa+b*wb+c*wc+d*wd+e*we)/(wa+wb+wc+wd+we),0.),1.);}`});
    this.up=new T.ShaderMaterial({...o,blending:T.CustomBlending,blendSrc:T.OneFactor,blendDst:T.OneFactor,transparent:true,uniforms:{t:{value:null},px:{value:new T.Vector2()}},fragmentShader:'varying vec2 vUv;uniform sampler2D t;uniform vec2 px;void main(){vec3 s=texture2D(t,vUv).rgb*4.;for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++){if(i==0&&j==0)continue;s+=texture2D(t,vUv+vec2(float(i),float(j))*px).rgb*((i==0||j==0)?2.:1.);}gl_FragColor=vec4(s/16.*.92,1.);}'});
    this.out=new T.ShaderMaterial({...o,uniforms:{t:{value:null},tV:{value:null},tB:{value:null},rush:{value:0},time:W.U.time,fade:{value:0},asp:{value:1},hole:{value:new T.Vector4()},still:{value:0},ring:{value:9}},
      fragmentShader:`varying vec2 vUv;uniform sampler2D t,tV,tB;uniform float rush,time,fade,asp,still,ring;uniform vec4 hole;
      vec3 aces(vec3 c){c=mat3(.59719,.076,.0284,.35458,.90834,.13383,.04823,.01566,.83777)*c;c=(c*(c+.0245786)-.000090537)/(c*(.983729*c+.4329510)+.238081);return clamp(mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602)*c,0.,1.);}
      void main(){vec2 q=vUv-.5;float r=length(q*vec2(asp,1.)/max(asp,1.)*1.3);vec3 c=vec3(0.);vec2 U=vUv;
        if(hole.w>0.){vec2 d=(vUv-hole.xy)*vec2(asp,1.);float l=length(d),e=hole.z;U-=d/max(l,.0001)*(e*e*1.02/max(l,e))*smoothstep(e*1.35,e*1.9,l)*(1.-smoothstep(e*4.,e*8.,l))*hole.w/vec2(asp,1.);}
        float rg=0.;if(ring<2.){vec2 d=q*vec2(asp,1.);float l=length(d);rg=exp(-pow((l-ring)/.05,2.));U-=d/max(l,.001)*rg*.035/vec2(asp,1.);}
        if(rush>.01){float k=rush*.052*smoothstep(.12,.75,r);float w=0.;float j=fract(sin(dot(gl_FragCoord.xy,vec2(12.9,78.2)))*43758.5);for(int i=0;i<9;i++){float f=(float(i)+j)/9.;vec2 u=U-q*k*f;c+=vec3(texture2D(t,u-q*k*.05).r,texture2D(t,u).g,texture2D(t,u+q*k*.05).b);w+=1.;}c/=w;}else c=texture2D(t,U).rgb;
        float dk=hole.w>0.?mix(1.,smoothstep(hole.z*.90,hole.z*1.0,length((U-hole.xy)*vec2(asp,1.))),hole.w):1.;c+=texture2D(tV,U).rgb*dk;c=mix(c,texture2D(tB,U).rgb*.36,dk*${F(L.bloom)}*2.2);
        c*=${F(L.exposure)}*${V3(L.tint)}*1.35;c*=1.-smoothstep(.35,1.05,r)*.42;c=aces(c);float l=dot(c,vec3(.2126,.7152,.0722));c=max(mix(vec3(l),c,${F(L.sat)}),0.);c=mix(c,mix(vec3(l),c,.12)*vec3(.80,.94,1.10)*(1.04-.35*r),still);c+=rg*vec3(.10,.14,.18);
        c=mix(12.92*c,1.055*pow(max(c,vec3(.0001)),vec3(1./2.4))-.055,step(.0031308,c));c+=(fract(sin(dot(gl_FragCoord.xy+fract(time)*91.,vec2(12.9898,78.233)))*43758.5)-.5)*.014;
        gl_FragColor=vec4(c*fade,1.);}`});
  }
  size(w,h){const H=T.HalfFloatType;for(const r of[this.main,this.v1,this.v2,...(this.b||[])])r?.dispose();this.w=w;this.h=h;
    this.main=new T.WebGLRenderTarget(w,h,{type:H,samples:this.W.G.msaa});this.main.depthTexture=new T.DepthTexture(w,h);this.main.depthTexture.type=T.UnsignedIntType;
    const vw=Math.ceil(w/this.W.G.volDiv),vh=Math.ceil(h/this.W.G.volDiv),q={type:H,depthBuffer:false};this.v1=new T.WebGLRenderTarget(vw,vh,q);this.v2=new T.WebGLRenderTarget(vw,vh,q);
    this.b=[];let a=w,b=h;for(let i=0;i<7;i++){a=Math.max(2,a>>1);b=Math.max(2,b>>1);this.b.push(new T.WebGLRenderTarget(a,b,q));}}
  run(cam){const W=this.W,u=this.vol.uniforms,V=(m,k,v)=>{m.uniforms[k].value=v;};
    u.tDepth.value=this.main.depthTexture;u.iPV.value.copy(cam.projectionMatrixInverse).premultiply(cam.matrixWorld);u.cp.value.copy(cam.position);W_pass(W,this.vol,this.v1);
    V(this.blur,'t',this.v1.texture);this.blur.uniforms.px.value.set(1/this.v1.width,1/this.v1.height);W_pass(W,this.blur,this.v2);
    let s=this.main;this.b.forEach((r,i)=>{V(this.down,'t',s.texture);this.down.uniforms.px.value.set(1/s.width,1/s.height);V(this.down,'first',i?0:1);W_pass(W,this.down,r);s=r;});
    const ac=W.r.autoClear;W.r.autoClear=false;for(let i=this.b.length-1;i>0;i--){V(this.up,'t',this.b[i].texture);this.up.uniforms.px.value.set(1/this.b[i].width,1/this.b[i].height);W_pass(W,this.up,this.b[i-1]);}W.r.autoClear=ac;
    V(this.out,'t',this.main.texture);V(this.out,'tV',this.v2.texture);V(this.out,'tB',this.b[0].texture);V(this.out,'asp',this.w/this.h);W_pass(W,this.out,null);}
}
