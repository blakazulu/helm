/* ==================== app icon ==================== */
/* Nova's icon, the wisp: a violet bubble with a command line in it (mockups/round98/wisp.html, drawn on a 1024 grid) */
const WISP_BUBBLE=new Path2D("M64 578C64 261 344 183 685 44Q713 32 709 64L686 228C857 278 960 410 960 592C960 817 787 952 566 952H458C225 952 64 815 64 578Z");
function paintIcon(c){
  const g=c.getContext('2d');g.setTransform(c.width/1024,0,0,c.height/1024,0,0);g.clearRect(0,0,1024,1024);
  g.fillStyle='#be9aff';g.fill(WISP_BUBBLE);
  g.fillStyle='#241546';g.beginPath();g.roundRect(218,414,674,382,191);g.fill();
  g.strokeStyle='#f5efff';g.lineWidth=88;g.lineCap='round';g.lineJoin='round';g.beginPath();g.moveTo(395,528);g.lineTo(480,605);g.lineTo(395,682);g.stroke();
  g.fillStyle='#f5efff';g.beginPath();g.roundRect(624,480,112,250,56);g.fill();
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
  /* pid: the terminal's id in the Nova app (dev servers tie a listening port to its window by it) */
  return{get pid(){return p.pid;},onState:f=>{cb=f;},onData:f=>p.onData(d=>{kick();f(d);}),onExit:f=>p.onExit(x=>{clearTimeout(t);f(x);}),onError:f=>p.onError(f),onProblem:f=>p.onProblem?.(f),
    write:d=>p.write(d).catch(()=>{}),resize:(c,r)=>p.resize(clamp(2,c,500),clamp(1,r,300)).catch(()=>{}),kill:()=>p.kill().catch(()=>{}),ack:n=>p.ack?.(n)};}
/* ==================== Tauri host ====================
   In the Nova desktop app (Tauri), tauriDesktop() is the page's `desktop` object (fs, pty, childProcess,
   shell, os, nova), each call going to a Rust command. Everything above FS and the
   session objects runs unchanged. */
const IN_TAURI=!!window.__TAURI__;
if(IN_TAURI)document.documentElement.classList.add('tauri');
