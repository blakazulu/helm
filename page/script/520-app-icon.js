/* ==================== app icon ==================== */
/* Helm's icon, "Fleet": six terminal windows circling one hub you steer from */
function paintIcon(c){
  const g=c.getContext('2d');g.setTransform(c.width/256,0,0,c.height/256,0,0);
  g.beginPath();g.roundRect(8,8,240,240,56);g.save();g.clip();
  const bg=g.createLinearGradient(0,8,0,248);bg.addColorStop(0,'#2a2a36');bg.addColorStop(1,'#14141c');g.fillStyle=bg;g.fillRect(0,0,256,256);
  g.restore();g.strokeStyle='rgba(255,255,255,.12)';g.lineWidth=1;g.beginPath();g.roundRect(8.5,8.5,239,239,55.5);g.stroke();
  const cols=['#0A84FF','#30D158','#FFD60A','#FF9F0A','#FF375F','#BF5AF2'];
  for(let i=0;i<6;i++){const a=-Math.PI/2+i*Math.PI/3;
    g.save();g.translate(128+Math.cos(a)*76,128+Math.sin(a)*76);g.rotate(i*Math.PI/3);
    g.beginPath();g.roundRect(-26,-19,52,38,10);g.fillStyle=cols[i];g.fill();
    g.save();g.clip();g.fillStyle='rgba(0,0,0,.22)';g.fillRect(-26,-19,52,11);g.restore();
    g.fillStyle='rgba(255,255,255,.9)';g.beginPath();g.arc(-16,-13.5,2.4,0,7);g.fill();g.restore();}
  g.fillStyle='#fff';g.beginPath();g.arc(128,128,26,0,7);g.fill();
  g.strokeStyle='#14141c';g.lineWidth=5.5;g.lineCap='round';g.lineJoin='round';g.beginPath();g.moveTo(119,120);g.lineTo(128,128);g.lineTo(119,136);g.stroke();
}
function drawIcon(){const c=document.createElement('canvas');c.width=c.height=256;paintIcon(c);return c.toDataURL('image/png');}
/* the top bar's icon: 16px at the text size, painted for the screen's pixel density (again when either changes) */
function tbIcon(){const c=document.getElementById('tb-icon');if(!c)return;const px=Math.max(1,Math.round(16*SET.size/13*devicePixelRatio));
  if(c.width!==px){c.width=c.height=px;paintIcon(c);}}
function watchDpr(){matchMedia(`(resolution: ${devicePixelRatio}dppx)`).addEventListener('change',()=>{tbIcon();watchDpr();},{once:true});}

/* ==================== start ==================== */
function startDemo(){
  setRoot(DEMO_TOP);
  requestAnimationFrame(()=>requestAnimationFrame(()=>{
    const W=board.clientWidth||900,H=board.clientHeight||700;
    const w=Math.round(clamp(300,W*.46,480)),h=Math.round(clamp(170,(H-150)*.42,270));
    const a=createTerm({cwd:DEMO_ROOT,x:Math.round(W*.03),y:58,w,h,type:'git status'});
    if(W>=640)openAgent(DEMO_ROOT+'/src',{x:W-w-Math.round(W*.03),y:58+Math.round(H*.05),w:Math.min(560,W-40),h:340});
    if(W>=640&&H>=560)createTerm({cwd:DEMO_ROOT+'/styles',x:Math.round(W*.05),y:H-h-70,w,h,link:a,type:'cat theme.css'});
  }));
  mxStart();
}
/* activity-based state for real processes: busy while output flows, idle after a quiet moment */
function withActivity(p){let cb=()=>{},t=0,busy=false;const kick=()=>{if(!busy){busy=true;cb('busy');}clearTimeout(t);t=setTimeout(()=>{busy=false;cb('idle');},1200);};
  /* pid: the terminal's id in the Helm app (dev servers tie a listening port to its window by it) */
  return{get pid(){return p.pid;},onState:f=>{cb=f;},onData:f=>p.onData(d=>{kick();f(d);}),onExit:f=>p.onExit(x=>{clearTimeout(t);f(x);}),onError:f=>p.onError(f),onProblem:f=>p.onProblem?.(f),
    write:d=>p.write(d).catch(()=>{}),resize:(c,r)=>p.resize(clamp(2,c,500),clamp(1,r,300)).catch(()=>{}),kill:()=>p.kill().catch(()=>{}),ack:n=>p.ack?.(n)};}
/* ==================== Tauri host ====================
   In the Helm desktop app (Tauri), tauriDesktop() is the page's `desktop` object (fs, pty, childProcess,
   shell, os, helm), each call going to a Rust command. Everything above FS and the
   session objects runs unchanged. */
const IN_TAURI=!!window.__TAURI__;
if(IN_TAURI)document.documentElement.classList.add('tauri');
