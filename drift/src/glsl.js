import{SIZE}from'./course.js';
import{F,V3}from'./util.js';
/* Shared by every shader: sun, air, clouds, the coast's own shadow. */
export function common(L,sun,N,waves){return`
#define WORLD ${F(SIZE)}
#define LN ${F(N)}
const vec3 SUN=${V3(sun)};
const vec3 SUNC=${V3(L.sunC.map(c=>c*L.sunI))};
const vec3 AMB=${V3(L.amb)};
const vec3 AIR=${V3(L.air)};
const vec3 AIRS=${V3(L.airS)};
const vec3 ZEN=${V3(L.zen)};
uniform sampler2D tLand;uniform sampler2D tNoise;uniform float time;uniform float flash;uniform vec4 pulse[4];uniform vec4 boom;uniform vec3 boomC;uniform vec4 vort[2];uniform vec4 surf;uniform float surfA;uniform float sea;
vec4 landS(vec2 p){return texture2D(tLand,(p/WORLD+.5)*(LN-1.)/LN+.5/LN);}
float cloudShade(vec3 p){vec2 c=(p.xz+SUN.xz/max(SUN.y,.2)*(260.-p.y))*.00105+time*.0016;return mix(1.,smoothstep(.36,.60,texture2D(tNoise,c).r),${F(L.cloudSh)});}
float landSun(vec3 p){float s=landS(p.xz).g;return smoothstep(s-2.2,s+2.2,p.y+1.0)*cloudShade(p);}
vec3 airColor(vec3 d){float s=max(dot(d,SUN),0.);return mix(AIR,AIRS,pow(s,5.)*.72+pow(s,42.)*.28)+flash*vec3(.16,.2,.3);}
vec3 applyAir(vec3 c,vec3 wp){vec3 v=wp-cameraPosition;float d=length(v),f=1.-exp(-pow(d*${F(L.airD)},1.25));f*=mix(.42,1.,exp(-max(wp.y,0.)*${F(L.airH)}));return mix(c,airColor(v/max(d,.001)),f);}
vec3 waves(vec2 p){vec3 r=vec3(0.);float a,s,q;
${waves.map(w=>`a=(p.x*${F(w.dx)}+p.y*${F(w.dz)})*${F(w.w)}+time*${F(w.ph)};s=max(.5+.5*sin(a),.0001);q=pow(s,${F(w.k-1)});r+=${F(w.a)}*vec3(2.*q*s-1.,${F(w.k*w.w)}*q*cos(a)*vec2(${F(w.dx)},${F(w.dz)}));`).join('\n')}
r*=sea;
for(int i=0;i<4;i++){if(pulse[i].w<=0.)continue;vec2 v=p-pulse[i].xy;float d=length(v),e=(d-pulse[i].z)/6.5,h=pulse[i].w*exp(-e*e);r+=vec3(h,-2.*e/6.5*h*v/max(d,.01));}
/* a dent under whatever pulls the water down, and one long wall of water */
for(int i=0;i<2;i++){if(vort[i].w<=0.)continue;vec2 v=p-vort[i].xy;float w=vort[i].z*.46,d=length(v),h=vort[i].w*exp(-d*d/(w*w));r+=vec3(-h,2.*h/(w*w)*v);}
if(surfA>0.){vec2 v=p-surf.xy;float f=dot(v,surf.zw),l=dot(v,vec2(surf.w,-surf.z)),w=f>0.?6.5:15.,e=f/w,q=l/40.,h=surfA*exp(-e*e)*exp(-q*q*q*q);r+=vec3(h,-2.*e/w*h*surf.zw);}
return r;}
float shoreAmp(float h){return .1+.9*clamp(-h/2.6,0.,1.);}
`;}
export const skyGL=L=>`
float cloudD(vec2 u){return texture2D(tNoise,u).r*.56+texture2D(tNoise,u*2.7+.31).r*.28+texture2D(tNoise,u*7.3+.7).g*.16;}
vec3 sky(vec3 d,float disc){
  float s=max(dot(d,SUN),0.),y=max(d.y,0.);
  vec3 c=mix(airColor(d),ZEN+flash*vec3(.05,.07,.12),1.-exp(-y*${F(L.skyF)}));
  c+=${V3(L.halo)}*(pow(s,900.)*1.2+pow(s,90.)*.35);
  ${L.stars?`vec2 g=d.xz/(abs(d.y)+.35)*95.;vec2 gi=floor(g);float h=fract(sin(dot(gi,vec2(12.98,78.2)))*43758.5);vec2 gf=fract(g)-.5-(vec2(fract(h*91.),fract(h*57.))-.5)*.7;c+=step(.955,h)*smoothstep(.09,.0,length(gf))*(.25+.9*fract(h*333.))*smoothstep(.02,.3,d.y);`:''}
  c+=SUNC*${F(L.night?14:7)}*smoothstep(${L.night?'.99955,.99975':'.9994,.9998'},s)*disc;
  if(d.y>.004){vec2 u=d.xz/(d.y+.13)*.115+time*.0011;float n=cloudD(u),m=cloudD(u+SUN.xz*.022);
    float cv=smoothstep(${F(1-L.cov)},${F(1-L.cov+.21)},n),lit=clamp((n-m)*3.4+.55,0.,1.);
    vec3 cc=mix(${V3(L.cloudD)},${V3(L.cloudL)},lit*(.55+.45*pow(s,2.)))+pow(s,9.)*${V3(L.cloudL)}*(1.-cv)*.9;
    cc+=flash*vec3(1.3,1.6,2.4)*(.3+n)*smoothstep(-.2,.9,dot(d,vec3(.5,.3,.8)));
    c=mix(c,cc,cv*smoothstep(.0,.17,d.y)*.93);}
  return c;}
`;
