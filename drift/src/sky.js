import*as T from'three';
import{skyGL}from'./glsl.js';
export function makeSky(W){
  const mat=new T.ShaderMaterial({side:T.BackSide,depthWrite:false,depthTest:true,uniforms:{...W.U,disc:{value:1}},
    vertexShader:`varying vec3 vD;void main(){vD=position;vec4 p=projectionMatrix*mat4(mat3(viewMatrix))*vec4(position*100.,1.);gl_Position=p.xyww;gl_Position.z*=.99999;}`,
    fragmentShader:W.GL+skyGL(W.L)+`varying vec3 vD;uniform float disc;void main(){vec3 d=normalize(vD);if(d.y<0.)d.y*=.05;gl_FragColor=vec4(sky(normalize(d),disc),1.);}`});
  const m=new T.Mesh(new T.SphereGeometry(1,48,32),mat);m.frustumCulled=false;m.renderOrder=-10;return m;
}
export function skyEnv(renderer,W){
  const s=new T.Scene(),m=makeSky(W);m.material=m.material.clone();m.material.uniforms={...W.U,disc:{value:.02}};s.add(m);
  /* the water's color from below, so hulls and rock pick it up */
  const g=new T.Mesh(new T.CircleGeometry(60,32),new T.MeshBasicMaterial({color:new T.Color(...W.L.scat).multiplyScalar(1.6).add(new T.Color(...W.L.air).multiplyScalar(.22))}));g.rotation.x=-Math.PI/2;g.position.y=-3;s.add(g);
  const p=new T.PMREMGenerator(renderer),t=p.fromScene(s,.015,.1,200).texture;p.dispose();return t;
}
