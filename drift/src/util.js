export const clamp=(x,a=0,b=1)=>x<a?a:x>b?b:x,lerp=(a,b,t)=>a+(b-a)*t,
  smooth=(a,b,x)=>{const t=clamp((x-a)/(b-a));return t*t*(3-2*t);},TAU=Math.PI*2,
  wrapA=a=>{a=(a+Math.PI)%TAU;return a<0?a+Math.PI:a-Math.PI;};
export function rng(s){s=(s>>>0)||1;return()=>{s=s+0x6D2B79F5|0;let t=Math.imul(s^s>>>15,1|s);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}
/* gradient noise, -1..1; per>0 makes it repeat every per cells */
export function noise2(seed){
  const R=rng(seed),P=new Uint8Array(512),gx=new Float32Array(256),gy=new Float32Array(256);
  const p=[...Array(256).keys()];for(let i=255;i>0;i--){const j=R()*(i+1)|0;[p[i],p[j]]=[p[j],p[i]];}
  for(let i=0;i<512;i++)P[i]=p[i&255];
  for(let i=0;i<256;i++){const a=R()*TAU;gx[i]=Math.cos(a);gy[i]=Math.sin(a);}
  const n=(x,y,per=0)=>{
    let xi=Math.floor(x),yi=Math.floor(y);const fx=x-xi,fy=y-yi;let x1=xi+1,y1=yi+1;
    if(per){xi=((xi%per)+per)%per;x1=((x1%per)+per)%per;yi=((yi%per)+per)%per;y1=((y1%per)+per)%per;}
    const u=fx*fx*fx*(fx*(fx*6-15)+10),v=fy*fy*fy*(fy*(fy*6-15)+10);
    const a=P[P[xi&255]+(yi&255)],b=P[P[x1&255]+(yi&255)],c=P[P[xi&255]+(y1&255)],d=P[P[x1&255]+(y1&255)];
    const A=gx[a]*fx+gy[a]*fy,B=gx[b]*(fx-1)+gy[b]*fy,C=gx[c]*fx+gy[c]*(fy-1),D=gx[d]*(fx-1)+gy[d]*(fy-1);
    return(A+(B-A)*u+((C+(D-C)*u)-(A+(B-A)*u))*v)*1.5;};
  const fbm=(x,y,o=5,per=0)=>{let s=0,a=.5,t=0;for(let i=0;i<o;i++){s+=a*n(x,y,per);t+=a;x=x*2+17.3*(per?0:1);y=y*2+9.1*(per?0:1);per*=2;a*=.5;}return s/t;};
  const ridge=(x,y,o=6)=>{let s=0,a=.5,t=0,w=1;for(let i=0;i<o;i++){let r=1-Math.abs(n(x,y));r*=r;r*=w;w=clamp(r*1.7);s+=a*r;t+=a;x=x*2.03+31.7;y=y*2.03+11.9;a*=.5;}return s/t;};
  return{n,fbm,ridge};
}
export const F=n=>{const s=Number(n).toFixed(6);return s;},V3=a=>`vec3(${a.map(F).join(',')})`;
