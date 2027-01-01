import*as T from'three';
import{clamp,rng,noise2,TAU}from'./util.js';
const S=512;
function finish(d,fmt=T.RGBAFormat){const t=new T.DataTexture(d,S,S,fmt,T.UnsignedByteType);t.wrapS=t.wrapT=T.RepeatWrapping;t.magFilter=T.LinearFilter;t.minFilter=T.LinearMipmapLinearFilter;t.generateMipmaps=true;t.anisotropy=8;t.needsUpdate=true;return t;}
const norm=a=>{let lo=1e9,hi=-1e9;for(const v of a){if(v<lo)lo=v;if(v>hi)hi=v;}for(let i=0;i<a.length;i++)a[i]=(a[i]-lo)/(hi-lo);return a;};
/* R, G: soft noise; B: foam cells; A: fine noise. All repeat. */
export function noiseTex(){
  const A=noise2(3),B=noise2(4),r=new Float32Array(S*S),g=new Float32Array(S*S),b=new Float32Array(S*S),a=new Float32Array(S*S);
  const cells=(n,seed)=>{const R=rng(seed),p=new Float32Array(n*n*2);for(let i=0;i<p.length;i++)p[i]=R();
    return(x,y)=>{x*=n;y*=n;const xi=Math.floor(x),yi=Math.floor(y);let m=9,m2=9;for(let j=-1;j<=1;j++)for(let i=-1;i<=1;i++){const o=(((yi+j)%n+n)%n*n+((xi+i)%n+n)%n)*2,dx=xi+i+p[o]-x,dy=yi+j+p[o+1]-y,d=dx*dx+dy*dy;if(d<m){m2=m;m=d;}else if(d<m2)m2=d;}return 1-clamp((Math.sqrt(m2)-Math.sqrt(m))*1.5);};};
  const c1=cells(14,5),c2=cells(37,6);
  for(let y=0;y<S;y++)for(let x=0;x<S;x++){const o=y*S+x,u=x/S,v=y/S;
    r[o]=A.fbm(u*5,v*5,6,5);g[o]=B.fbm(u*8,v*8,6,8);a[o]=B.fbm(u*42,v*42,3,42);
    const wx=u+A.fbm(u*9,v*9,2,9)*.03,wy=v+B.fbm(u*9,v*9,2,9)*.03;b[o]=Math.pow(c1(wx,wy),2.2)*.62+Math.pow(c2(wx,wy),2)*.38;}
  [r,g,b,a].forEach(norm);const d=new Uint8Array(S*S*4);
  for(let i=0;i<S*S;i++){d[i*4]=r[i]*255;d[i*4+1]=g[i]*255;d[i*4+2]=b[i]*255;d[i*4+3]=a[i]*255;}return finish(d);
}
function toNormal(h,k){const d=new Uint8Array(S*S*4),w=S-1;
  for(let y=0;y<S;y++)for(let x=0;x<S;x++){const o=y*S+x,nx=(h[y*S+(x+w&w)]-h[y*S+(x+1&w)])*k,ny=(h[(y+w&w)*S+x]-h[(y+1&w)*S+x])*k,l=1/Math.hypot(nx,ny,1);
    d[o*4]=(nx*l*.5+.5)*255;d[o*4+1]=(ny*l*.5+.5)*255;d[o*4+2]=(l*.5+.5)*255;d[o*4+3]=clamp(h[o]*.5+.5)*255;}return finish(d);}
export function rockTex(){const A=noise2(8),h=new Float32Array(S*S);
  for(let y=0;y<S;y++)for(let x=0;x<S;x++){const u=x/S,v=y/S;let s=0,a=.5,f=6;for(let i=0;i<6;i++){s+=a*(1-Math.abs(A.n(u*f,v*f,f))*1.6);a*=.52;f*=2;}h[y*S+x]=s;}return toNormal(h,9);}
/* small wind waves: many sines that all repeat */
export function waveTex(){const R=rng(12),h=new Float32Array(S*S),W=[];
  for(let i=0;i<46;i++){const a=(R()-.5)*2.7,f=2.5+Math.pow(R(),1.5)*34;const kx=Math.round(Math.cos(a)*f),ky=Math.round(Math.sin(a)*f),k=Math.hypot(kx,ky)||1;W.push([kx,ky,R()*TAU,1/Math.pow(k,1.25)]);}
  for(const[kx,ky,p,a]of W){for(let y=0;y<S;y++)for(let x=0;x<S;x++){const s=.5+.5*Math.sin(((kx*x+ky*y)%S)/S*TAU+p);h[y*S+x]+=a*(s*s*2-1);}}
  return toNormal(h,7);}
