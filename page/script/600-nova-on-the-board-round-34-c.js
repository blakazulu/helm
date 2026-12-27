/* ==================== Nova AI on the board (round 34 C) ====================
   The voice assistant on the board. Its look is round 82 B, the star (mockups/round82/b-star-better.html, our own code):
   a swarm of dots whose shape and color show her state, flowing into the next shape when it changes (novaTarget,
   novaRender below; round 42 A's random shapes went on 2026-12-20); the
   layer, place, size and behavior are round 34 C's. Two Canvas 2D canvases in #nova (a half-resolution bloom under
   the crisp dots), a layer in #surface over the board:
   above the windows, below the bar, menus, popovers, Settings, dialogs and the tour. Its place is in the board's
   visible area (not scrolled with the board): NOVA.x / NOVA.y are its center, NOVA.size its size (NOVA.want is the
   size the user picked, NOVA.size that size fitted to the board), kept in canvas-terminal-nova 300 ms after the last
   change; SET.novaShow (Settings > Nova AI, Ctrl+Shift+Y) shows it and SET.nova turns Nova AI off. Drag it (a press moves
   4 px before it drags), wheel over it to resize (420 to 1280, never so big that the ball would not fit the board: novaSizes; the place keeps the
   ball inside the board and may put the box over its edge: novaKeep), a click without a drag
   calls novaOnTalk. Only the round middle (.nova-hit) takes the mouse, so the windows around the sphere stay usable.
   Cost: no frame at all while it is hidden, while Nova is not visible, or while it rests and Nova is unfocused
   (mxAway) or reduced motion is on; 30 fps at rest, at most 60 otherwise; the dots' constants are built once, at mount
   (novaGeo). Reduced motion: no morph travel (the new shape at once), no flare rays, the radar held still, a slow spin, no pulse, no jitter; the colors and the glow still change (a fade). Under automation (the e2e sandbox, a
   browser under webdriver) it starts hidden until something shows it, as the tour does, unless a place was kept.
   The tour's Nova AI step shows it while the tour runs (NOVA.held, novaHold) and keeps nothing of that.
   Phase 2 (round 37 A): a click talks to Nova AI (novaOnTalk, a Rust voice session; novaEvent follows its events,
   captions in two lines (SET.novaCaps off hides them) and a notice line). Round 43 A: the NOVA AI button in the
   middle of the top bar talks too and is red while the microphone is open to Google (novaBtn*); hiding and showing
   fly the dots into the button and out of it (novaFly*); a hidden Nova AI keeps talking, its captions under the button.
   Turning Nova AI off or the tour's hold end the session; a Claude window's dictation and Nova AI never use the microphone
   at once. Logs: shown, hidden, the build time, counts, event and notice kinds and end reasons, never what was said. */
const NOVA_MIN=420,NOVA_MAX=1280,NOVA_KEY='canvas-terminal-nova',NOVA_SIZE=480,NOVA_CAP_MS=6000;
const NOVA_STATES=['resting','listening','thinking','working','speaking','error'];
/* the states' colors (round 42 A, morph.js's PAL and HOT): the heart and the tint of the back dots; resting and
   speaking gold, listening cyan, thinking amber, working violet. HOT is the heart's bright middle */
const NOVA_COL={resting:[255,190,26],listening:[0,229,255],thinking:[255,145,0],working:[124,77,255],speaking:[255,190,26],error:[255,69,58]};
const NOVA_HOT={resting:[255,234,128],listening:[128,255,255],thinking:[255,192,128],working:[212,160,255],speaking:[255,234,128],error:[255,150,140]};
/* the demo's scripted conversation (the mockup's, with Nova AI's name): state, seconds, caption (plain text) and who
   says it ('You' or 'Nova AI', the caption line; none: the notice line; an empty caption leaves the lines as they are);
   tool: a call What Nova AI did shows for that step (ndDemo), with its answer r (done when none) */
const NOVA_DEMO=[
 {s:'listening',d:2.3,w:'You',c:'Hey Nova, good morning.'},
 {s:'thinking',d:1.2,c:''},
 {s:'speaking',d:5.0,w:'Nova AI',c:'Good morning. Two Claude sessions finished overnight, and nova has three uncommitted files.'},
 {s:'listening',d:3.0,w:'You',c:'תפתח את הסשן של nova ותגיד לו להריץ את הטסטים.'},
 {s:'thinking',d:.9,c:''},
 {s:'working',d:3.6,c:'נשלח ל-Claude ב-nova: "להריץ את הטסטים"',tool:{name:'send_to_claude',args:{target:'nova'}}},
 {s:'speaking',d:3.0,w:'Nova AI',c:'בוצע. Claude מריץ עכשיו את הטסטים ב-nova.'},
 {s:'listening',d:2.2,w:'You',c:'Switch back to English.'},
 {s:'speaking',d:2.4,w:'Nova AI',c:'Sure, English from here on.'},
 /* round 65 B: Nova AI's surface; run:true makes the step call the tool for real (the to-do's due date is the coming Friday) */
 {s:'listening',d:2.4,w:'You',c:'Add renew the TLS certificate to my list, due Friday.'},
 {s:'working',d:1.2,c:'',tool:{name:'show',args:()=>({kind:'pad',args:JSON.stringify({add:['Renew the TLS certificate'],due:novaDemoFriday()})}),run:true}},
 {s:'speaking',d:2.2,w:'Nova AI',c:'Added, due Friday.'},
 {s:'listening',d:2.0,w:'You',c:'Timer, ten minutes for tea.'},
 {s:'working',d:1.2,c:'',tool:{name:'show',args:{kind:'time',args:'{"minutes":10,"label":"Tea"}'},run:true}},
 {s:'speaking',d:2.2,w:'Nova AI',c:'Ten minutes, starting now.'},
 /* round 67 B and C: a web answer with its sources, then the news (the sample data is DEMO_ANSWER and DEMO_NEWS, in the demo world) */
 {s:'listening',d:2.4,w:'You',c:'What is the current Node LTS?'},
 {s:'working',d:1.2,c:'',tool:{name:'show',args:{kind:'answer',open:true,args:'{"q":"what is the current Node LTS?","a":"Node.js 26 is the Active LTS.","more":"It became the LTS line in October 2026 [1][2]. Node 24 is in maintenance and still gets security fixes until April 2028 [3].","next":["when does Node 26 stop getting fixes?","which version should I use?"]}'},run:true}},
 {s:'speaking',d:2.6,w:'Nova AI',c:'Node 26 is the active LTS. The sources are on the card.'},
 {s:'listening',d:2.0,w:'You',c:'And the tech news?'},
 {s:'working',d:1.2,c:'',tool:{name:'show',args:()=>({kind:'news',args:JSON.stringify({topic:'Tech',stories:DEMO_NEWS})}),run:true}},
 {s:'speaking',d:3.0,w:'Nova AI',c:'Six stories. The top one: chip makers agree on one standard.'},
 /* round 67 F: the digest of last night (the demo's invented events, dgDemoSeed in 7693; none under automation) */
 {s:'listening',d:2.2,w:'You',c:'What happened while I was away?'},
 {s:'working',d:1.2,c:'',tool:{name:'show',args:{kind:'digest',open:true},run:true}},
 {s:'speaking',d:2.6,w:'Nova AI',c:'Two sessions finished and one failed. It is all on the card.'},
 /* round 68 B and C: the error card and What Claude did, each a read then a fill (the invented data is DEMO_ERROR and
    DEMO_CLAUDE, in the demo world); the picture card waits on the capture spike */
 {s:'listening',d:2.4,w:'You',c:"What's this error in orbit-api?"},
 {s:'working',d:1.2,c:'',tool:{name:'show',args:{kind:'error',open:true},run:true}},
 {s:'working',d:1.4,c:'',tool:{name:'show',args:{kind:'error',open:true,args:JSON.stringify({explain:'The linter wants the error that http.ListenAndServe returns to be checked. If port 8080 is taken, the server quits without a word.',cause:1,fix_minus:'http.ListenAndServe(":8080", nil)',fix_plus:'log.Fatal(http.ListenAndServe(":8080", nil))',file:'main.go',line:9})},run:true}},
 {s:'speaking',d:3.0,w:'Nova AI',c:'An unchecked error on line 9 of main.go. Wrap it in log.Fatal; the fix is on the card.'},
 {s:'listening',d:2.4,w:'You',c:'What did Claude do in nebula-app?'},
 {s:'working',d:1.2,c:'',tool:{name:'show',args:{kind:'claude',open:true},run:true}},
 {s:'working',d:1.4,c:'',tool:{name:'show',args:{kind:'claude',open:true,args:JSON.stringify({summary:'Claude added a rate limit to the login route: five tries a minute, then a 429. It put the limiter in its own file and wrote tests; 12 pass and one fails.'})},run:true}},
 {s:'speaking',d:3.0,w:'Nova AI',c:'Three files changed and one test fails. The diffs are on the card.'},
 /* round 68 D and E: the plan checklist (the invented planner answer is DEMO_PLAN, in the demo world; left in review
    for the visitor's click) and the command block (a real call: the card waits for the visitor's approval) */
 {s:'listening',d:2.4,w:'You',c:'Get nebula-app ready for review.'},
 {s:'working',d:1.4,c:'',tool:{name:'show',args:{kind:'plan',args:'{"ask":"Get nebula-app ready for review."}'},run:true}},
 {s:'speaking',d:3.0,w:'Nova AI',c:'Three steps; stopping the terminal asks you first. Approve the plan on the card.'},
 {s:'listening',d:2.2,w:'You',c:'Run git status in orbit-api.'},
 {s:'working',d:1.2,c:'',tool:{name:'show',args:{kind:'command',args:'{"command":"git status","project":"orbit-api"}'},run:true}},
 {s:'speaking',d:2.6,w:'Nova AI',c:'The command is on the card. It runs when you approve it.'},
 /* round 68 F: a hand-off Nova AI tracks (a real open_claude call on the demo's Claude in nebula-app; its task card follows it) */
 {s:'listening',d:2.6,w:'You',c:'Open Claude in nebula-app, ask it to tidy the rate limiter, and tell me when it is done.'},
 {s:'working',d:1.4,c:'',tool:{name:'open_claude',args:{project:'nebula-app',instructions:'Tidy the rate limiter'},run:true}},
 {s:'speaking',d:2.6,w:'Nova AI',c:'Sent to Claude in nebula-app. I will tell you when it is done.'},
 /* Claude's limits by voice (a real nova_tool call: claude_usage reads the demo's status row) */
 {s:'listening',d:2.4,w:'You',c:'How much of my 5-hour limit is left?'},
 {s:'working',d:1.2,c:'',tool:{name:'nova_tool',args:{tool:'claude_usage'},run:true}},
 {s:'speaking',d:2.6,w:'Nova AI',c:'You have used 2% of it. It starts over in about two and a half hours.'}];
/* the coming Friday as YYYY-MM-DD in local time (a Friday today gives the next one) */
function novaDemoFriday(){const d=new Date();d.setDate(d.getDate()+((5-d.getDay()+7)%7||7));
  return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');}
Object.assign(NOVA,{el:null,cv:null,tv:null,hit:null,cap:null,ctx:null,tctx:null,geo:null,cols:NOVA_COL,
  x:null,y:null,size:NOVA_SIZE,want:NOVA_SIZE,ease:NOVA_SIZE,cur:0,dpr:0,tf:'',org:null,state:'resting',morph:novaMorphHook,
  w:{resting:1,listening:0,thinking:0,working:0,speaking:0,error:0},col:NOVA_COL.resting.slice(),hot:NOVA_HOT.resting.slice(),level:0,lvIn:0,mic:null,tts:null,
  /* round 50 A: the inner glow now (glow) and the level it eases to (glowT), the dots' jitter this frame in px (jit) */
  glow:0,glowT:0,jit:0,
  /* round 82 B: the wake's flare (1 to 0), when the error state began (s), whether the talk ended on a failure, the
     camera's pitch and the flare's rays this frame (tests) */
  wake:0,wakeIn:0,errAt:0,endErr:false,pitch:.42,rays:0,
  frames:0,raf:0,tm:0,last:0,lastTs:0,ready:false,auto:false,held:false,byHold:false,sig:'',drag:null,demo:null,placeT:0,capT:0,capAt:0,introT:0,
  /* the voice session (phase 2): live from the start until its ended event, sess the running session's number */
  live:false,starting:false,stopWanted:false,sess:0,micOn:false,btn:null,btnRO:null,btnOn:false,saidDone:true,talks:{heard:0,said:0,notices:0},
  /* the speak-up queue (7693): when the user's words last came (nsClock), and a wake's first turn still waiting for them */
  heardAt:0,wakeWait:false,
  /* round 43 A: the hide and show flight (novaFly), the captions' place while hidden, whether a change of shown may fly */
  fly:null,capDock:null,inited:false,
  /* round 51 A: the black hole delete (novaHole): its amount on the swarm (bh), the run now (fx) and the ones waiting
     (fxQ), how many ran and the last one (tests); hole is a demo/sandbox-only test hook. Rounds 52 A and 53 C: the
     pointing threads and sends waiting (fxW), how many working shimmers played (fxShim); point and send are
     demo/sandbox-only test hooks */
  bh:0,fx:null,fxQ:null,fxN:0,fxLast:null,hole:(...a)=>novaHoleHook(...a),
  fxW:null,fxShim:0,point:(...a)=>novaPointHook(...a),send:(...a)=>novaSendHook(...a),
  /* round 54 A: the close into Nova AI: how much she brightens as the dots arrive (bright, 0 to 1), the windows closed in
     this task and not yet started (clP), whether their start is queued (clT), reduced-motion fades in this task (clRm).
     Round 55 B: the move and copy (novaMove, kinds 'move' and 'copy') use fx, fxW and bright too; files move and
     copy run in both worlds, so they need no hook. Round 56 B: the search ripple (kind 'search') uses fx, fxW and
     bright too; srWant notes that Nova AI's search opened the bar (its first rows start the run); search_files (names
     and text) runs in both worlds, so they need no hook */
  bright:0,clP:null,clT:false,clRm:0,srWant:null,
  /* round 57 B: the failure scatter (novaFail), outside the queue: its run (ff), how many ran and the last one (ffN,
     ffLast; tests), and what it does to the swarm this frame: the warm tint (tint), the drift outward (spread) and
     the glow's dip (dip), each 0 to 1 */
  ff:null,ffN:0,ffLast:null,tint:0,spread:0,dip:0});
const novaRgba=(c,a)=>`rgba(${c[0]|0},${c[1]|0},${c[2]|0},${Math.max(0,Math.min(1,a)).toFixed(3)})`;
/* on a light page: painted over instead of added, and deeper */
const novaBlend=()=>lookLit()?'source-over':'lighter';
const novaGold=()=>lookLit()?'178,118,0':'255,200,60';
const novaMix=(a,b,k)=>[a[0]+(b[0]-a[0])*k,a[1]+(b[1]-a[1])*k,a[2]+(b[2]-a[2])*k];
/* a made-up voice level (syllables and pauses) for the demo's listening and speaking */
function novaFakeVoice(){
  let next=0,end=0,target=0,amp=0,last=0;
  return function(now){
    const dt=Math.min(.05,now-last);last=now;
    if(now>=next){
      if(Math.random()<.14){target=0;end=now;next=now+.16+Math.random()*.26;}
      else{const dur=.08+Math.random()*.16;target=.45+Math.random()*.55;end=now+dur;next=end+.03+Math.random()*.07;}}
    const want=now<end?target:0;
    amp+=(want-amp)*(1-Math.exp(-dt/(want>amp?.025:.07)));
    return amp;
  };
}
/* ---- the star (round 82 B; ported from our mockup, mockups/round82/b-star-better.html) ----
   One shape per state, computed every frame from each dot's own constants (novaTarget): resting six stacked rings
   that breathe, listening a two-strand wave through the heart that follows the voice level (a dim globe behind it),
   thinking a four-arm spiral flowing into the heart, working a globe of seven meridians (with the radar sweep,
   novaRender), speaking six face-on rings pushed outward by her voice, error three dim rings settled at the bottom
   with the dust sinking. A wake (novaWake) is a short flare over a bright globe, not a state. A fifth of the dots are
   dust round the shape in every state. A change of shape flows from where the dots are (novaMorph): each dot after
   its own delay, cubic in-out. The random shapes of round 42 A and their timed morph went on 2026-12-20 (the user) */
const NOVA_N=16000,NOVA_TAU=Math.PI*2,NOVA_DELAY=.35,NOVA_TRAVEL=1.4,NOVA_MORPH=NOVA_DELAY+NOVA_TRAVEL;
const NOVA_STAR=['resting','listening','thinking','working','speaking','error'];
/* the face-on shapes (no spin round the vertical axis), each shape's camera pitch (blended by NOVA.w) */
const NOVA_FLAT={listening:1,thinking:1,speaking:1};
const NOVA_PITCH={resting:.42,listening:.25,thinking:.15,working:.3,speaking:0,error:.5,wake:.1};
/* the wake's length (its rays in the first 1.6 s), how long the error state holds with no talk, the flare's gold */
const NOVA_WAKE_S=2.6,NOVA_ERR_HOLD=8,NOVA_FLARE=[255,214,90];
/* each state's spin (radians a second, morph.js's) and size, blended by NOVA.w. NOVA_K x the size is the shape's
   radius in boxes: the largest (speaking, full voice) ends about 0.31 of the box from the middle, so it stays above
   the captions (84% down) with a gap at every size */
const NOVA_SPIN={resting:.12,listening:.25,thinking:.6,working:.9,speaking:.5,error:.05};
const NOVA_SCALE={resting:.86,listening:.9,thinking:.89,working:.91,speaking:.92,error:.86};
const NOVA_K=.31;
/* The ball's reach (the user, 2026-12-07: "why cant i move it to the top right? and if i make it bigger - its basically
   stuck in the middle"): the place is kept by the ball, not by its box. A shape's farthest point is 1 (novaTarget), 1.04
   at a full voice level (NOVA_PULSE), seen through the camera (NOVA_CAM) at most 1.04 x cam / sqrt(cam^2 - 1.04^2) =
   1.073 of that, times NOVA_K and the largest state scale: 0.306 of the box from the middle; while she speaks a dot may
   jitter up to NOVA_JIT x the box on each axis, never over NOVA_JIT_PX (round 50 A; the user, 2026-12-08: 2 px at every
   size), so up to 2.83 px more (novaJit). The front dot's radius
   (r0 x 1.36 x that perspective) and the bloom's blur (2.5 px) come on top (novaBall). The box, its glow and its
   corners may hang over the board's edge: #surface clips them (overflow:clip), so nothing paints over the sidebar or
   the top bar, and the bar of windows sits above Nova AI. novaKeep keeps the ball NOVA_EDGE px (at the default text size)
   inside the board; novaSizes keeps a size whose ball fits it */
const NOVA_CAM=4.2,NOVA_PULSE=.04,NOVA_EDGE=8,NOVA_JIT=.005,NOVA_JIT_PX=2;
const NOVA_PERSP=(1+NOVA_PULSE)*NOVA_CAM/Math.sqrt(NOVA_CAM**2-(1+NOVA_PULSE)**2);
const NOVA_REACH=NOVA_K*Math.max(...Object.values(NOVA_SCALE))*NOVA_PERSP;
/* the jitter's largest move on each axis in a box of S px: NOVA_JIT x S, at most NOVA_JIT_PX (2 px from 400 px up) */
const novaJit=S=>Math.min(S*NOVA_JIT,NOVA_JIT_PX);
/* the ball's visible radius in a box of S px */
const novaBall=S=>S*NOVA_REACH+Math.max(.75,S/1000)*1.36*NOVA_PERSP+novaJit(S)*Math.SQRT2+2.5;
const novaEdge=()=>NOVA_EDGE*(SET.size||13)/13;
/* the sizes Nova AI may take on a board of W x H: up to the largest whose ball (and its margin) fits the board's smaller
   side, never over NOVA_MAX; never under NOVA_MIN unless even that ball would not fit */
function novaSizes(W,H){
  /* the jitter's reach is its 2 px cap (every size from 400 px up; under that it only keeps a little more room) */
  const L=Math.min(W,H)/2-novaEdge()-2.5-NOVA_JIT_PX*Math.SQRT2,fit=Math.max(1,Math.floor(Math.min(L/(NOVA_REACH+.00136*NOVA_PERSP),(L-.75*1.36*NOVA_PERSP)/NOVA_REACH)));
  const lo=Math.min(NOVA_MIN,fit);return{lo,hi:Math.max(lo,Math.min(NOVA_MAX,fit))};
}
/* a center (x, y) moved so the ball of a box of S px stays inside a board of W x H, NOVA_EDGE px in; a board too small
   for it gets it in its middle. Used by novaClampAll (showing, the board's resize, a saved place on load, the wheel,
   nova_settings' size, the tour's hold) and the drag */
function novaKeep(x,y,S,W,H){
  const m=novaBall(S)+novaEdge();
  return{x:W<2*m?W/2:clamp(m,x,W-m),y:H<2*m?H/2:clamp(m,y,H-m)};
}
/* each dot's constants, built once at mount (seeded, so every start looks the same): its morph delay (D), its rank
   (R: a smaller box draws the dots whose rank is under its share, so a bigger box only adds dots), its place along its
   ring (U), which ring (S1), dust or not and the dust's radius (S2), a phase (S3) and a height (Y) */
function novaDots(n,seed){
  let sd=seed;const rnd=()=>(sd=sd*16807%2147483647)/2147483647;
  const L={D:new Float32Array(n),R:new Float32Array(n),U:new Float32Array(n),S1:new Float32Array(n),S2:new Float32Array(n),S3:new Float32Array(n),Y:new Float32Array(n),spin:0,disp:0};
  for(let i=0;i<n;i++){L.D[i]=rnd()*NOVA_DELAY;let r=0,f=.5;for(let b=i;b;b>>=1,f/=2)if(b&1)r+=f;L.R[i]=r;
    L.U[i]=rnd();L.S1[i]=rnd();L.S2[i]=rnd();L.S3[i]=rnd();L.Y[i]=rnd()-.5;}
  return L;
}
function novaGeo(){
  const t0=performance.now(),n=NOVA_N,G=novaDots(n,7);
  Object.assign(G,{from:new Float32Array(n*3),fromB:new Float32Array(n),base:new Float32Array(n*3),B:new Float32Array(n),
    tmp:new Float32Array(n*3),tmpB:new Float32Array(n),JT:new Float32Array(NOVA_JT),fr:0,
    name:'resting',want:'resting',mt:NOVA_MORPH,t:0,ts:0,share:0,sFrom:0,sf:1});
  /* the jitter's random numbers (round 50 A), made once: a frame only moves its start in the table (G.fr) */
  let sd=3;for(let i=0;i<NOVA_JT;i++)G.JT[i]=(sd=sd*16807%2147483647)/2147483647*2-1;
  log.info('nova','swarm built',{ms:Math.round(performance.now()-t0),dots:n});
  return G;
}
/* every dot of shape name at time t whose rank is under share: its place into out (x, y up, z toward the viewer; the
   farthest point at most 0.97 from the middle, so the 3% morph bulge and the 4% pulse together stay inside novaBall) and its brightness (0 to 1) into bo. L.spin turns the
   shapes that are not face-on, L.disp is the eased voice level */
function novaTarget(L,name,t,out,bo,share){
  const R=L.R,U=L.U,S1=L.S1,S2=L.S2,S3=L.S3,Y=L.Y,n=R.length,T=NOVA_TAU,v=L.disp,flat=!!NOVA_FLAT[name];
  const cs=Math.cos(L.spin),sn=Math.sin(L.spin),breath=Math.sin(t*1.3);
  for(let i=0,j=0;i<n;i++,j+=3){
    if(R[i]>=share)continue;
    let x,y,z,b;const u=U[i],s=S3[i];
    if(S2[i]<.2){
      /* the dust */
      const a=s*T+t*.06*(S1[i]>.5?1:-1);let rad=.33+S2[i]*2.5,yy=Y[i]*rad;
      if(name==='thinking')rad*=1-((t*.12+s)%1)*.5;
      else if(name==='error'){yy=-(.3+Math.abs(Y[i])*.5+((t*.05+s)%1)*.15);rad*=.6;}
      else if(name==='wake'){rad*=1.03;yy*=1.03;}
      x=Math.cos(a)*rad;y=yy;z=Math.sin(a)*rad;b=name==='error'?.12:.3;
    }else if(name==='resting'){
      const ri=(S1[i]*6)|0,yy=(ri-2.5)*.15+Math.sin(t*1.2+ri)*.012,rad=Math.sqrt(1-yy*yy)*.9,a=u*T+t*.12*(ri&1?1:-1);
      x=Math.cos(a)*rad;y=yy;z=Math.sin(a)*rad;b=.55+.25*breath;
    }else if(name==='wake'||name==='working'){
      const ri=(S1[i]*7)|0,wk=name==='wake',ph=ri/7*Math.PI+t*(wk?.6:.2),a=u*T,rad=wk?.92:.86;
      x=Math.cos(a)*Math.cos(ph)*rad;y=Math.sin(a)*rad;z=Math.cos(a)*Math.sin(ph)*rad;b=wk?(ri===0?1:.75):.45;
    }else if(name==='listening'){
      const ri=(S1[i]*3)|0;
      if(ri===0){const ph=((s*7)|0)/7*Math.PI+t*.15,a=u*T;x=Math.cos(a)*Math.cos(ph)*.86;y=Math.sin(a)*.86;z=Math.cos(a)*Math.sin(ph)*.86;b=.22;}
      else{const xx=(u-.5)*2,env=Math.exp(-xx*xx*2.25)*.85+.04,st=(ri===1?1:-1)*(.35+s*.65);
        x=xx*.95;y=Math.sin(xx*11-t*7)*env*(.2+.6*v)*st;z=0;b=.95;}
    }else if(name==='thinking'){
      const arm=(S1[i]*4)|0,rho=1-((s+t*.14)%1),a=arm*T/4+rho*4.6+t*.5+Y[i]*.12;
      x=Math.cos(a)*rho*.92;y=Math.sin(a)*rho*.92;z=Y[i]*.05;b=.4+.6*(1-rho);
    }else if(name==='speaking'){
      const ri=(S1[i]*6)|0,p=.6+.4*Math.sin(t*9-ri*1.2),rad=(.24+ri*.13)*(1+.08*v*p),a=u*T+t*.1*(ri&1?1:-1);
      x=Math.cos(a)*rad;y=Math.sin(a)*rad;z=0;b=.45+.55*v*p*(1-ri/8);
    }else{
      /* error */
      const ri=(S1[i]*3)|0,a=u*T+t*.05,rr=.73-ri*.08;
      x=Math.cos(a)*rr;y=-(.6+ri*.03);z=Math.sin(a)*rr;b=s<.2?.7:.18;
    }
    if(!flat){const X=x*cs-z*sn;z=x*sn+z*cs;x=X;}
    out[j]=x;out[j+1]=y;out[j+2]=z;bo[i]=b;
  }
}
/* the setup wizard's orb (595): n dots of shape state at time t, from its own seeded constants (kept per n) */
function novaStarPoints(state,n,t){
  let L=novaStarPoints.c;
  if(!L||L.R.length!==n){L=novaStarPoints.c=novaDots(n,11);L.out=new Float32Array(n*3);L.b=new Float32Array(n);}
  L.spin=t*.12;novaTarget(L,state,t,L.out,L.b,2);return L;
}
/* the share of the dots a box of S px draws: 6,000 at 420 px, all 16,000 at 1280 */
const novaShare=S=>Math.max(6000,Math.min(NOVA_N,6000+(NOVA_N-6000)*(S-420)/860))/NOVA_N;
/* the depth look of a dot at u (0 back, 1 front; morph.js's four buckets made continuous): its alpha, and how far its
   color goes from the state's tint (0) through gold (1) to the bright front gold (2) */
const novaDepthA=u=>u<.125?.22:u<.375?.22+(u-.125)*.8:u<.625?.42+(u-.375)*1.12:u<.875?.7+(u-.625)*1.2:1;
const novaDepthC=u=>u<.375?0:u<.625?(u-.375)*4:u<.875?1+(u-.625)*4:2;
const NOVA_DEPTH=16;
/* Round 50 A (the user, 2026-12-08): the inner glow follows the microphone. Mic off none; the microphone on (listening,
   thinking, working in a talk; the demo's scripted talk) a small soft glow; speaking brighter, lifted by her voice
   (voice x the slow level). It eases to its level over about 200 ms. The heart is smaller and softer than round 42 A's
   (its white core at most 0.6 alpha, was 0.95). While she speaks every dot jitters by up to NOVA_JIT x the size, at
   most 2 px at any size (novaJit; novaBall counts it) with her live voice level: still between words, strongest on loud syllables. Reduced motion: no jitter,
   no voice lift; the glow still fades between its levels. NOVA_JT random numbers serve the jitter */
const NOVA_GLOW={listen:.28,speak:.5,voice:.3},NOVA_JT=4096;
/* every dot's place before the voice pulse, for the dots whose rank is under share, into out and its brightness into
   bo: the live shape, or while a morph runs the way from where the dots were (G.from) to it. out may be G.from (the
   shape is made first, then each dot reads its own place before writing it) */
function novaBases(G,out,bo,share){
  if(G.mt>=NOVA_MORPH){novaTarget(G,G.name,G.ts,out,bo,share);return;}
  const T=G.tmp,TB=G.tmpB,F=G.from,FB=G.fromB,D=G.D,R=G.R,mt=G.mt;
  novaTarget(G,G.name,G.ts,T,TB,share);
  for(let i=0,j=0;i<NOVA_N;i++,j+=3){
    if(R[i]>=share)continue;
    /* cubic in-out, after the dot's own delay; a little outward on the way (3%: the shapes end at 0.97, novaTarget) */
    const q=(mt-D[i])/NOVA_TRAVEL,e=q<=0?0:q>=1?1:q<.5?4*q*q*q:1-(2-2*q)**3/2,k=1+Math.sin(e*Math.PI)*.03;
    out[j]=(F[j]+(T[j]-F[j])*e)*k;out[j+1]=(F[j+1]+(T[j+1]-F[j+1])*e)*k;out[j+2]=(F[j+2]+(T[j+2]-F[j+2])*e)*k;
    bo[i]=FB[i]+(TB[i]-FB[i])*e;
  }
}
/* the swarm flows into shape name (a state of NOVA_STAR, or wake) from where its dots are now (also mid-morph: no
   jump). Reduced motion: no travel, the new shape at once */
function novaMorph(name){
  const G=NOVA.geo;if(!G||!(NOVA_STAR.includes(name)||name==='wake')||name===G.name)return false;
  novaBases(G,G.from,G.fromB,2);G.name=name;G.mt=RM.matches?NOVA_MORPH:0;
  return true;
}
/* a test hook (the demo and sandbox mode only): flows into shape name now; the next change of state or wake flows on */
function novaMorphHook(name){
  if(IN_TAURI&&!E2E_ROOT)return false;
  const ok=novaMorph(name);novaSync();return ok;
}
/* Nova heard "Hey Nova" or a talk starts: the flare (NOVA.wake 1 to 0 over NOVA_WAKE_S); an error state gives way */
function novaWake(){
  if(NOVA.state==='error'){NOVA.state='resting';ntkState('resting');}
  if(!(NOVA.wake>0))NOVA.wakeIn=0;NOVA.wake=1;NOVA.endErr=false;novaSync();
}
/* the error state (a talk that could not start, or ended on a failure): red, for NOVA_ERR_HOLD s or until a new talk */
function novaSetError(){NOVA.state='error';NOVA.errAt=performance.now()/1000;ntkState('resting');novaSync();}
/* one frame of the swarm (morph.js's frame): time is the swarm's own clock (real elapsed time, clamped by novaTick),
   so nothing jumps after a pause. The voice level is eased once more (attack 140 ms, release 380 ms) and becomes one
   slow breathing wave across the whole shape (4%). While she speaks (only then) each dot also jitters with her live
   level (round 50 A, NOVA_JIT). A dot's size grows smoothly from back to front;
   its brightness and color come from sixteen depth buckets (one Path2D each), the back ones tinted by the state. The heart glows in the state's colors,
   as bright as NOVA.glow (round 50 A: none with the microphone off). The bloom: the drawn frame, copied once at half resolution through one blur, onto the canvas under the dots.
   F (round 43 A, a hide or show in flight, novaFly): the same swarm drawn on the flight's canvas in page coordinates,
   each dot on its way between its place and the NOVA AI button, no bloom */
function novaRender(dt,reduce,F){
  const G=NOVA.geo,ctx=F?F.ctx:NOVA.ctx,S=NOVA.cur,w=NOVA.w,col=NOVA.col,hot=NOVA.hot;
  /* the shapes' own clock (G.ts) stands still with reduced motion, and a morph running then ends at once */
  G.t+=dt;if(!reduce)G.ts+=dt;else if(G.mt<NOVA_MORPH)G.mt=NOVA_MORPH;
  if(G.mt<NOVA_MORPH)G.mt=Math.min(NOVA_MORPH,G.mt+dt);
  const lv=reduce?0:NOVA.level;
  G.disp+=(lv-G.disp)*(1-Math.exp(-dt/(lv>G.disp?.14:.38)));
  let spin=0,scale=0,pitch=0;
  let wsum=0;
  for(const s of NOVA_STATES){spin+=w[s]*NOVA_SPIN[s];scale+=w[s]*NOVA_SCALE[s];pitch+=w[s]*NOVA_PITCH[s];wsum+=w[s];}
  /* the camera's pitch follows the states' blend, and the wake's while it flares */
  pitch/=wsum||1;const wk=NOVA.wake||0;pitch+=(NOVA_PITCH.wake-pitch)*Math.min(1,wk*3)*NOVA.wakeIn;NOVA.pitch=pitch;
  G.spin+=dt*(reduce?.04:spin);
  /* the inner glow (round 50 A): speaking's share of the blend wants speak plus her voice, the rest listen while the
     microphone is on (the demo's scripted talk counts as on, as NOVA AI's red does), else nothing */
  const ws=w.speaking/(wsum||1),mic=!!NOVA.micOn||!!NOVA.demo;
  NOVA.glowT=ws*(NOVA_GLOW.speak+NOVA_GLOW.voice*G.disp)+(1-ws)*(mic?NOVA_GLOW.listen:0);
  NOVA.glow+=(NOVA.glowT-NOVA.glow)*(1-Math.exp(-dt/.2));
  /* the jitter (round 50 A): only while she speaks, never with reduced motion, with the live level; a new start in the
     random table each drawn frame */
  const jA=reduce?0:ws*NOVA.level*novaJit(S),JT=G.JT;NOVA.jit=jA;
  if(dt>0)G.fr=(G.fr+7)&(NOVA_JT-1);
  const fr=G.fr;
  /* the box's share of the dots changes only once its size has settled (never during a wheel resize), and the dots
     it adds or drops fade over 0.4 s, so none pops */
  /* resting in the hub (605): a fixed NOVA_HUB_N */
  const want=NOVA.inHub?NOVA_HUB_N/NOVA_N:novaShare(S);
  if(!G.share){G.share=G.sFrom=want;G.sf=1;}
  else if(G.sf>=1&&want!==G.share&&NOVA.ease===NOVA.size){G.sFrom=G.share;G.share=want;G.sf=0;}
  if(G.sf<1){G.sf=Math.min(1,G.sf+dt/.4);if(G.sf>=1)G.sFrom=G.share;}
  const lo=Math.min(G.share,G.sFrom),hi=Math.max(G.share,G.sFrom),fu=G.sf*G.sf*(3-2*G.sf),fk=G.share>G.sFrom?fu:1-fu;
  novaBases(G,G.base,G.B,hi);const P=G.base,BR=G.B;
  /* the farthest point is 1 (novaTarget), 1.04 with the pulse: drawn at most 1.073 k from the middle (the camera's
     perspective), with k at most NOVA_K x 0.92: 0.306 of the box, above the captions */
  const c=S/2,k=S*NOVA_K*scale,cam=NOVA_CAM,cs=1,sn=0,ct=Math.cos(pitch),st=Math.sin(pitch);
  const r0=Math.max(.75,S/1000),pa=G.disp*NOVA_PULSE,ph=G.t*2.4,R=G.R,ND=NOVA_DEPTH;
  /* round 51 A: the black hole (0 to 1, never in flight): the dots leave the shape for a tilted disk round a dark core */
  const bh=F?0:NOVA.bh,bk=NOVA_JT-1;
  /* round 57 B: a failure: the dots drift outward a little, each by its own amount (sp), and turn warm (tn) */
  const sp=F||reduce?0:NOVA.spread,tn=F?0:NOVA.tint;
  /* sixteen depth buckets (one Path2D each, the fading dots in their own); the size grows smoothly with depth. In
     flight each depth has NOVA_FLY_A alpha steps instead (a dot dims as it nears the button), the fading dots with the rest */
  const B=[],FB=[],NA=F?NOVA_FLY_A:1;for(let b=0;b<ND*NA;b++){B.push(new Path2D());FB.push(!F&&hi>lo?new Path2D():null);}
  /* the flight (the mockup's gather): v 1 shown, 0 in the button; each dot's own progress after its delay (up to
     NOVA_FLY_LAG), eased in-out, along a quadratic curve through a jittered point above the middle of its way */
  const fv=F?F.v:1,fly=F&&fv<1&&!reduce,ox=F?F.ox:0,oy=F?F.oy:0,bx=F?F.bx:0,by=F?F.by:0,J=G.J,DL=NOVA_FLY_LAG/NOVA_DELAY,DK=1/(1-NOVA_FLY_LAG);
  for(let i=0,j=0;i<NOVA_N;i++,j+=3){
    const rk=R[i];if(rk>=hi)continue;
    let x=P[j],y=P[j+1],z=P[j+2];
    if(pa){const p=1+pa*(.65+.35*Math.sin(y*2.2+ph));x*=p;y*=p;z*=p;}
    const X=x*cs-z*sn;let Z=x*sn+z*cs;const Y=y*ct-Z*st;Z=y*st+Z*ct;
    const u=Z<=-1?0:Z>=1?1:(Z+1)/2,f=cam/(cam-Z);
    /* the depth bucket (its alpha and color) also follows the dot's brightness in its shape */
    const ub=Math.min(1,u*(.45+.8*BR[i]));let b=ub>=1?ND-1:(ub*ND)|0;
    let px=c+X*f*k,py=c-Y*f*k,r=r0*(.7+.66*u)*f;
    if(bh){/* each dot leaves its place (staggered by its morph delay) for an orbit in a flat disk round the core, inner
         orbits faster; its depth follows the orbit, so the disk's back half is drawn behind the core (round 51's) */
      let e=bh*1.3-G.D[i]*.857;e=e<=0?0:e>=1?1:e*e*(3-2*e);
      if(e>0){const f2=(i*.6180339)%1,ro=.4+.62*f2*f2,th=i*2.39996+G.t*1.9/(ro*Math.sqrt(ro)),s2=Math.sin(th),c2=Math.cos(th);
        const dx=c+c2*ro*k*1.05,dy=c+s2*ro*k*.34-c2*ro*k*.06+JT[i&bk]*k*.035*ro;
        px+=(dx-px)*e;py+=(dy-py)*e;r+=(r0*(1.6+.35*(s2+1))-r)*e;
        const du=(s2+1)/2;b=Math.round(b+((du>=1?ND-1:(du*ND)|0)-b)*e);}}
    if(jA){px+=JT[(i*3+fr)&(NOVA_JT-1)]*jA;py+=JT[(i*5+fr*3+1)&(NOVA_JT-1)]*jA;}
    if(sp){const q=1+sp*(.04+.16*Math.abs(JT[(i*7+13)&bk]));px=c+(px-c)*q+JT[(i*5+3)&bk]*sp*S*.012;py=c+(py-c)*q+JT[(i*11+7)&bk]*sp*S*.012;}
    if(F){
      px+=ox;py+=oy;let q=NA-1;
      if(fly){
        const kk=(fv-G.D[i]*DL)*DK,e=kk<=0?0:kk>=1?1:kk<.5?4*kk*kk*kk:1-(2-2*kk)**3/2,v=1-e,w2=e*e,m2=2*e*v,u2=v*v,i2=i*2;
        const mx=(px+bx)/2+J[i2]*60,my=(py+by)/2-80+J[i2+1]*40;
        px=w2*px+m2*mx+u2*bx;py=w2*py+m2*my+u2*by;r*=.35+.65*e;
        const fa=.25+e*1.2;if(fa<1)q=Math.min(NA-1,((fa-.25)/.75*NA)|0);}
      const T=B[b*NA+q];T.moveTo(px+r,py);T.arc(px,py,r,0,NOVA_TAU);continue;}
    const T=rk<lo?B[b]:FB[b];T.moveTo(px+r,py);T.arc(px,py,r,0,NOVA_TAU);
  }
  if(F){ctx.clearRect(F.L,F.T,F.W,F.H);if(reduce)ctx.globalAlpha=fv;}
  else ctx.clearRect(0,0,S,S);
  const LT=lookLit();ctx.globalCompositeOperation=novaBlend();
  /* round 82 B: the whole star in the state's color (was gold with the back tinted): deeper at the back, paler at the front */
  const mid=LT?novaMix(col,[20,16,40],.24):novaMix(col,[255,255,255],.08),back=LT?novaMix(col,[20,16,40],.1):novaMix(col,[0,0,0],.12),front=LT?novaMix(col,[20,16,40],.42):novaMix(col,[255,250,235],.35);
  /* round 54 A: a little brighter and paler while the dots of a closed window arrive (the mockup's NV.bright); round
     57 B: a failure dips it a little (the mockup's negative NV.bright) */
  const br=F?0:(NOVA.bright-NOVA.dip)*.5;
  for(let b=0;b<ND;b++){
    const u=(b+.5)/ND,m=novaDepthC(u);let a=novaDepthA(u),cl=m<=1?novaMix(back,mid,m):novaMix(mid,front,m-1);
    if(F){for(let q=0;q<NA;q++){ctx.fillStyle=novaRgba(cl,a*(.25+.75*(q+1)/NA));ctx.fill(B[b*NA+q]);}continue;}
    if(br){a=Math.min(1,a*(1+.9*br));if(!LT)cl=novaMix(cl,[255,248,225],.3*br);}
    if(bh)cl=novaMix(cl,LT?[178,118,0]:[255,214,110],.5*bh);
    if(tn)cl=novaMix(cl,NOVA_WARM,.8*tn);
    ctx.fillStyle=novaRgba(cl,a);ctx.fill(B[b]);
    if(FB[b]&&fk>0){ctx.fillStyle=novaRgba(cl,a*fk);ctx.fill(FB[b]);}
    /* the black hole's core between the disk's back half and its front half */
    if(bh>.01&&b===ND/2-1)novaCore(ctx,c,k,bh,hot);
  }
  /* the heart (round 50 A: small and soft, as bright as NOVA.glow, none at 0); in flight it travels to the button
     with the dots, half its size there, fading (the mockup's) */
  const gl=(NOVA.glow+(F?0:NOVA.bright-NOVA.dip)*.45)*(1-bh);
  if(gl>.005){
    let hx=c,hy=c,hs=1;
    if(F){hx+=ox;hy+=oy;if(!reduce){const t=1-(fv<.5?4*fv*fv*fv:1-(2-2*fv)**3/2);hx+=(bx-hx)*t;hy+=(by-hy)*t;hs=.5+.5*fv;}ctx.globalAlpha=fv;}
    const hr=S*.085*hs*(1+G.disp*.3+(reduce?0:.04*Math.sin(G.t*1.6))),hR=hr*2.4;
    const g=ctx.createRadialGradient(hx,hy,0,hx,hy,hR);
    g.addColorStop(0,LT?novaRgba(col,.6*gl):`rgba(255,255,255,${(.6*gl).toFixed(3)})`);g.addColorStop(.18,novaRgba(hot,.55*gl));g.addColorStop(.5,novaRgba(col,.16*gl));g.addColorStop(1,novaRgba(col,0));
    ctx.fillStyle=g;ctx.fillRect(hx-hR,hy-hR,hR*2,hR*2);
  }
  if(!F)novaExtras(ctx,c,k,S,wk,w.working/(wsum||1),reduce);
  ctx.globalCompositeOperation='source-over';
  if(F){ctx.globalAlpha=1;return;}
  /* the bloom (5 CSS px of blur) */
  const tv=NOVA.tv,tc=NOVA.tctx;
  tc.clearRect(0,0,tv.width,tv.height);
  if(NOVA.blur){tc.filter=`blur(${(2.5*NOVA.dpr).toFixed(2)}px)`;tc.globalAlpha=.9;tc.drawImage(NOVA.cv,0,0,tv.width,tv.height);tc.filter='none';tc.globalAlpha=1;}
}
/* round 82 B: the wake's flare (eight rays, long and short, and a glow, over its first 1.6 s; reduced motion: the glow
   only) and working's radar (a line from the heart with a fading trail and a bright tip, as strong as working's share
   of the blend; reduced motion: held still). NOVA.rays is the rays drawn this frame (tests) */
function novaExtras(ctx,c,k,S,wk,ww,reduce){
  NOVA.rays=0;
  const f=wk>0?Math.max(0,1-(1-wk)*NOVA_WAKE_S/1.6):0;
  if(f>0){
    if(!reduce){ctx.strokeStyle=`rgba(${lookLit()?'178,118,0':'255,250,230'},${(f*.75).toFixed(3)})`;ctx.lineWidth=Math.max(1,S/500);ctx.beginPath();
      for(let i=0;i<8;i++){const a=i*Math.PI/4+.2,L=k*(i&1?.4:.85)*f,dx=Math.cos(a)*L,dy=Math.sin(a)*L;ctx.moveTo(c-dx,c-dy);ctx.lineTo(c+dx,c+dy);}
      ctx.stroke();NOVA.rays=8;}
    novaGlowAt(ctx,c,c,k*(.3+.6*f),NOVA_FLARE,.6*f);
  }
  if(ww>.02){
    const G=NOVA.geo,a=reduce?-.6:G.t*1.5,R=k*.86,col=NOVA.col;
    ctx.lineWidth=Math.max(1,S/150);
    for(let i=1;i<26;i++){ctx.strokeStyle=novaRgba(col,.07*(1-i/26)*ww);ctx.beginPath();ctx.moveTo(c,c);ctx.lineTo(c+Math.cos(a-i*.035)*R,c+Math.sin(a-i*.035)*R);ctx.stroke();}
    ctx.lineWidth=Math.max(1,S/320);ctx.strokeStyle=novaRgba(col,.85*ww);ctx.beginPath();ctx.moveTo(c,c);ctx.lineTo(c+Math.cos(a)*R,c+Math.sin(a)*R);ctx.stroke();
    novaGlowAt(ctx,c+Math.cos(a)*R,c+Math.sin(a)*R,S*.03,col,.95*ww);
  }
}
/* a soft round glow: white in the middle, then color c, fading out at radius r */
function novaGlowAt(ctx,x,y,r,c,a){
  if(r<=0||a<=0)return;
  const g=ctx.createRadialGradient(x,y,0,x,y,r);
  g.addColorStop(0,lookLit()?novaRgba(c,a):`rgba(255,255,255,${a.toFixed(3)})`);g.addColorStop(.15,novaRgba(c,a*.85));g.addColorStop(.5,novaRgba(c,a*.18));g.addColorStop(1,novaRgba(c,0));
  ctx.fillStyle=g;ctx.fillRect(x-r,y-r,2*r,2*r);
}
/* the black hole's core (round 51 A): an opaque dark middle with a soft edge and a thin bright photon ring round it */
function novaCore(ctx,c,k,bh,hot){
  const R=k*(.16+.2*bh),g=ctx.createRadialGradient(c,c,0,c,c,R*1.5),a=bh.toFixed(3);
  ctx.globalCompositeOperation='source-over';
  g.addColorStop(0,`rgba(0,0,0,${a})`);g.addColorStop(.62,`rgba(0,0,0,${a})`);g.addColorStop(1,'rgba(0,0,0,0)');
  ctx.fillStyle=g;ctx.fillRect(c-R*1.5,c-R*1.5,R*3,R*3);
  ctx.globalCompositeOperation=novaBlend();
  ctx.strokeStyle=novaRgba(hot,.55*bh);ctx.lineWidth=Math.max(1,k*.018);ctx.beginPath();ctx.arc(c,c,R*.96,0,NOVA_TAU);ctx.stroke();
}
/* the canvases follow the drawn size at the device pixel ratio: the dots' canvas at full resolution (drawn in CSS
   px), the bloom's at half. Both are shown at the dots' canvas's exact device size (a fractional ratio such as 1.25
   gives a CSS size like 336.8 px), so the browser never resamples the dots */
function novaFit(){
  const px=Math.round(NOVA.ease),dpr=Math.max(1,devicePixelRatio||1);
  if(px===NOVA.cur&&dpr===NOVA.dpr)return false;
  const newDpr=dpr!==NOVA.dpr;NOVA.cur=px;NOVA.dpr=dpr;if(newDpr||!NOVA.org)novaOrigin();NOVA.el.style.width=NOVA.el.style.height=px+'px';
  const dev=Math.max(1,Math.round(px*dpr)),css=dev/dpr+'px';
  NOVA.cv.width=NOVA.cv.height=dev;NOVA.tv.width=NOVA.tv.height=Math.max(1,Math.round(dev/2));
  for(const c of [NOVA.cv,NOVA.tv])c.style.width=c.style.height=css;
  NOVA.ctx.setTransform(dev/px,0,0,dev/px,0,0);
  return true;
}
/* the place, on the device pixel grid (so the dots' canvas lands on whole device pixels): NOVA.org is where #nova's
   containing block starts on the page, read only when the board's size or the pixel ratio changes (novaOrigin) */
function novaOrigin(){
  const p=NOVA.el?.offsetParent;if(!p)return;
  const r=p.getBoundingClientRect();NOVA.org={x:r.left+p.clientLeft,y:r.top+p.clientTop};
}
function novaPlace(){
  if(!NOVA.cur)return;
  const d=NOVA.dpr||1,o=NOVA.org||{x:0,y:0},g=(v,b)=>(Math.round((v+b)*d)/d-b).toFixed(3);
  const tf=`translate(${g(NOVA.x-NOVA.cur/2,o.x)}px,${g(NOVA.y-NOVA.cur/2,o.y)}px)`;
  if(tf!==NOVA.tf){NOVA.tf=tf;NOVA.el.style.transform=tf;novaCapFit();}
}
/* one drawn frame: the demo's script, the states' blend, the level, the size, then the swarm; dt 0 draws in place */
function novaTick(now,dt){
  if(dt==null)dt=Math.max(0,Math.min(.05,NOVA.last?now-NOVA.last:.016));
  NOVA.last=now;NOVA.frames++;
  const D=NOVA.demo;
  if(D&&now>=D.end){
    if(++D.i>=NOVA_DEMO.length){NOVA.demo=null;NOVA.state='resting';ntkState('resting');novaCapFade();novaBtnPaint();ndEnd('demo');}
    else{const s=NOVA_DEMO[D.i];D.end=now+s.d;NOVA.state=s.s;
      /* your new words start a turn: Nova AI's answer and a notice from the last one go */
      if(s.w==='You')novaTurn();
      if(s.c)novaCaption(s.c,s.w);
      /* the step's tool args may be made when the step runs (a date); run:true calls the tool for real, in the demo too */
      const st=s.tool&&typeof s.tool.args==='function'?{...s,tool:{...s.tool,args:s.tool.args()}}:s;
      /* What Nova AI did fills from the script too, and the thinking pill (652) its step and state */
      ndDemo(st);if(st.tool)ntkStep(st.tool.name,st.tool.args);ntkState(s.s);
      /* demo:true: the kinds take away what an earlier play of the script added, so a replay never piles up */
      if(st.tool?.run)novaRunTool(st.tool.name,st.tool.args,{cancelled:false,demo:true}).catch(()=>{});
      /* round 53 C: the script's send to Claude plays the send when that Claude window is open */
      if(s.tool?.name==='send_to_claude')novaDemoSend(s.tool.args);}}
  const w=NOVA.w,k=1-Math.exp(-dt/.18),col=NOVA.col,hot=NOVA.hot;let sum=0;
  for(const s of NOVA_STATES){w[s]+=((s===NOVA.state?1:0)-w[s])*k;sum+=w[s];}
  col[0]=col[1]=col[2]=hot[0]=hot[1]=hot[2]=0;
  for(const s of NOVA_STATES){const c=NOVA.cols[s],h=NOVA_HOT[s];for(let i=0;i<3;i++){col[i]+=c[i]*w[s]/sum;hot[i]+=h[i]*w[s]/sum;}}
  /* round 82 B: the wake flares (its gold over the state's colors while it lasts); the error state gives way to resting
     after NOVA_ERR_HOLD s with no talk; the shape follows the wake, else the state */
  NOVA.wakeIn+=((NOVA.wake>0?1:0)-NOVA.wakeIn)*(1-Math.exp(-dt/.08));
  if(NOVA.wake>0){NOVA.wake=Math.max(0,NOVA.wake-dt/NOVA_WAKE_S);const m=Math.min(1,NOVA.wake*2.5)*NOVA.wakeIn;for(let i=0;i<3;i++){col[i]+=(NOVA_FLARE[i]-col[i])*m;hot[i]+=(255-hot[i])*m*.5;}}
  if(NOVA.state==='error'&&!NOVA.live&&!NOVA.starting&&performance.now()/1000-NOVA.errAt>NOVA_ERR_HOLD){NOVA.state='resting';ntkState('resting');}
  const want=NOVA.wake>0?'wake':NOVA.state;
  if(NOVA.geo&&want!==NOVA.geo.want){NOVA.geo.want=want;novaMorph(want);}
  /* the voice level: the demo's made-up one, else what novaLevel was given, while listening or speaking */
  const m=NOVA.mic(now),v=NOVA.tts(now),st=NOVA.state;
  const src=NOVA.demo?(st==='listening'?m:st==='speaking'?v:0):(st==='listening'||st==='speaking'?NOVA.lvIn:0);
  NOVA.level+=(src-NOVA.level)*(1-Math.exp(-dt/.04));
  NOVA.ease+=(NOVA.size-NOVA.ease)*(1-Math.exp(-dt/.07));if(Math.abs(NOVA.size-NOVA.ease)<.5)NOVA.ease=NOVA.size;
  /* hidden and not in flight (the demo's talk stepping): nothing to draw of Nova AI (a black hole delete or a thread
     plays at NOVA AI) */
  if(!NOVA.fly&&!novaVisible()&&!NOVA.inHub){if(NOVA.fx)novaFxStep(dt);return;}
  /* in the hub (605) her canvases sit in the hub button: no place of her own to write */
  novaFit();if(!NOVA.inHub)novaPlace();
  /* a hide or show in flight: v moves toward its goal over NOVA_FLY_S; the frame that lands draws in Nova AI's own box */
  const F=NOVA.fly;
  if(F){
    F.v=F.goal>F.v?Math.min(F.goal,F.v+dt/NOVA_FLY_S):Math.max(F.goal,F.v-dt/NOVA_FLY_S);
    /* the button's short gold ring as the last dots land (the mockup: at 85% of the way) */
    if(!F.goal&&!F.landed&&F.v<=.15){F.landed=true;novaBtnLand();}
    if(F.v!==F.goal){novaRender(dt,RM.matches,F);return;}
    novaFlyEnd();if(!novaVisible())return;
  }
  /* the black hole delete (round 51 A) or a thread (rounds 52 A, 53 C): its step before the swarm is drawn, Nova AI
     drawn at the black hole's place after */
  if(NOVA.fx)novaFxStep(dt);
  /* round 57 B: a failure's scatter and tint, beside whatever effect runs */
  if(NOVA.ff)novaFailStep(dt);
  novaRender(dt,RM.matches);
  if(NOVA.fx)novaHoleDraw();
}
/* at rest: resting, blended in, its glow settled (round 50 A), at its size, not dragged, no demo playing, no morph or dot fade running (those draw
   at the live 60 fps, the controller's ruling: every effect smooth; at rest unfocused no frame runs, so no morph starts) */
const novaResting=()=>NOVA.state==='resting'&&!(NOVA.wake>0)&&NOVA.w.resting>.98&&Math.abs(NOVA.glow-NOVA.glowT)<.005&&NOVA.ease===NOVA.size&&!NOVA.drag&&!NOVA.demo&&!NOVA.fly&&!NOVA.ff&&!(NOVA.fx&&NOVA.fx.kind!=='fade')&&!(NOVA.geo&&(NOVA.geo.mt<NOVA_MORPH||NOVA.geo.sf<1));
const novaVisible=()=>!!NOVA.el&&!NOVA.el.hidden;
function novaRun(){
  /* a flight draws at 60 until it lands, also while Nova AI is hidden (it is on its way into the button) */
  if(NOVA.fly)return !document.hidden;
  /* a black hole delete or a thread plays to its end, also while Nova AI is hidden (at NOVA AI) */
  if(NOVA.fx&&NOVA.fx.kind!=='fade')return !document.hidden;
  /* the demo's scripted talk goes on while Nova AI is hidden (its captions under the button): it steps, nothing is drawn */
  if(NOVA.demo&&NOVA.el?.hidden)return !document.hidden;
  if(!(novaVisible()||NOVA.inHub)||document.hidden)return false;
  return !(novaResting()&&(mxAway()||RM.matches));
}
function novaFrame(ts){
  NOVA.raf=0;if(!novaRun())return;
  /* at most 60 frames a second, 30 at rest (a faster screen skips some) */
  if(NOVA.lastTs&&ts-NOVA.lastTs<1000/(novaResting()?30:60)-2){NOVA.raf=requestAnimationFrame(novaFrame);return;}
  NOVA.lastTs=ts;
  novaTick(ts/1000);
  /* at rest 30 frames a second: wait most of the gap, then the next frame */
  if(novaResting())NOVA.tm=setTimeout(()=>{NOVA.tm=0;if(novaRun()&&!NOVA.raf)NOVA.raf=requestAnimationFrame(novaFrame);},Math.max(0,1000/30-(performance.now()-ts)-9));
  else NOVA.raf=requestAnimationFrame(novaFrame);
}
function novaSync(){
  /* Nova went out of sight mid-flight: it lands at once */
  if(NOVA.fly&&document.hidden)novaFlyEnd();
  if(NOVA.fx&&document.hidden)novaFxEnd(true);
  if(NOVA.ff&&document.hidden)novaFailEnd(true);
  if(novaRun()){if(!NOVA.raf&&!NOVA.tm){NOVA.last=0;NOVA.lastTs=0;NOVA.raf=requestAnimationFrame(novaFrame);}}
  else{cancelAnimationFrame(NOVA.raf);clearTimeout(NOVA.tm);NOVA.raf=NOVA.tm=0;}
}
/* the size the board allows (novaSizes: the ball fits the board) and the ball kept inside the board (novaKeep; the
   box may hang over the edge); from clampAll (the board's resize, the sidebar at rest), the wheel, showing it and
   nova_settings' size. moved: the board may have moved on the page (clampAll, showing), so the pixel-grid origin is
   read again; never per wheel tick */
function novaClampAll(moved){
  if(!NOVA.el)return;
  const W=board.clientWidth,H=board.clientHeight;if(!W||!H)return;
  /* resting in the hub (605): the hub's box; her place and the size she wants on the board stay as they are */
  if(NOVA.inHub){NOVA.size=novaHubBox();if(!NOVA.raf&&!NOVA.tm&&!document.hidden){NOVA.ease=NOVA.size;novaTick(performance.now()/1000,0);}return;}
  /* risen out of the hub for a talk (605): the risen box, centered over the hub */
  const rb=NOVA.risen&&!NOVA.settling?novaRisenBox():null;
  if(rb){NOVA.size=rb.S;NOVA.x=rb.x;NOVA.y=rb.y;}
  else{
    const {lo,hi}=novaSizes(W,H);
    NOVA.size=Math.round(clamp(lo,NOVA.want,hi));
    /* no place yet: the bottom right corner */
    const p=novaKeep(NOVA.x??W,NOVA.y??H,NOVA.size,W,H);NOVA.x=p.x;NOVA.y=p.y;
  }
  if(NOVA.el.hidden)return;
  if(moved||!NOVA.org)novaOrigin();
  novaPlace();novaCapFit(true);
  /* not drawing (resting while Nova is unfocused): one frame at the new size and place */
  if(!NOVA.raf&&!NOVA.tm&&!document.hidden){NOVA.ease=NOVA.size;novaTick(performance.now()/1000,0);}
}
/* the place, size and shown, 300 ms after the last change (and at once when the page goes) */
function novaPlaceSave(){clearTimeout(NOVA.placeT);NOVA.placeT=setTimeout(novaWrite,300);}
function novaWrite(){
  clearTimeout(NOVA.placeT);NOVA.placeT=0;
  const r=v=>v==null?null:Math.round(v);
  /* risen (605): the place she keeps on the board, never the risen one */
  const k=NOVA.risen&&NOVA.riseKeep||NOVA;
  store.set(NOVA_KEY,{x:r(k.x),y:r(k.y),size:Math.round(NOVA.want),shown:SET.novaShow!==false});
}
/* the captions under Nova AI (round 37 A): who 'You' is your last words (blue label), 'Nova AI' (or any other label) Nova AI's
   answer (teal label), none a notice (the orange line). Text and label go in as text, never as HTML; each line is
   dir=auto (the label has its own dir, so a Hebrew line reads right to left). An empty text hides that line; an
   empty text with no who hides them all at once. While a session (or the demo) is live the lines stay; otherwise they
   fade NOVA_CAP_MS after the last update */
function novaCaption(text,who){
  const c=NOVA.cap;if(!c)return;
  if(!text&&!who){novaCapHide();return;}
  const el=who==='You'?NOVA.capYou:who?NOVA.capSay:NOVA.capNtc;
  if(!text){el.classList.add('off');return;}
  const kids=[];
  if(who){const b=document.createElement('b');b.dir='ltr';b.textContent=who;kids.push(b);}
  kids.push(String(text));el.replaceChildren(...kids);el.classList.remove('off');c.classList.add('on');
  NOVA.capAt=performance.now();clearTimeout(NOVA.capT);NOVA.capT=0;
  novaCapFit(true);
  if(!NOVA.live&&!NOVA.demo)novaCapFade();
}
/* The captions under Nova AI stay inside the board (2026-12-07; the ball may now sit at the board's edge with its box
   over it): under the ball as before (84% down the box) when they fit, else above it, else as low as fits; sideways
   shifted in. Placed at once, no motion of their own (their fade stays). measure: the text changed, so their size is
   read again (once per caption update, at most 10 a second); a move or resize uses the size kept (NOVA.capWH) */
function novaCapFit(measure){
  const c=NOVA.cap;if(!c||!NOVA.el||c.parentNode!==NOVA.el)return;
  if(measure||!NOVA.capWH)NOVA.capWH={w:c.offsetWidth,h:c.offsetHeight};
  /* risen (605): the hub's top (novaHubTop) is the floor */
  const S=NOVA.cur||NOVA.size,W=board.clientWidth,H=NOVA.risen?novaHubTop():board.clientHeight,e=novaEdge(),{w,h}=NOVA.capWH;
  if(!S||!W||!H)return;
  const below=NOVA.y+S*.34,above=NOVA.y-S*.34-h;
  /* risen (605): always under her, lifted over her ball's foot when a long answer needs the room, never under the dock */
  const top=NOVA.risen?Math.max(e,Math.min(below,H-e-h)):below+h<=H-e?below:above>=e?above:Math.max(e,H-e-h);
  const cx=W<w+2*e?W/2:clamp(e+w/2,NOVA.x,W-e-w/2);
  const pos=(cx-NOVA.x+S/2).toFixed(1)+'px|'+(top-NOVA.y+S/2).toFixed(1)+'px';
  /* the thinking pill above the ball (and above the captions when they sit over her) moves with them (652) */
  if(pos===NOVA.capPos){ntkFit();return;}NOVA.capPos=pos;
  const [l,t]=pos.split('|');c.style.left=l;c.style.top=t;
  ntkFit();
}
/* a new turn (your words after Nova AI's answer): the answer and any notice go */
/* a new user turn; Nova AI's memory (part 7695, memTurn) spends the last turn's remember word and lapses an old question */
function novaTurn(){memTurn();if(!NOVA.cap)return;NOVA.capSay.classList.add('off');NOVA.capNtc.classList.add('off');}
function novaCapHide(){
  clearTimeout(NOVA.capT);NOVA.capT=0;const c=NOVA.cap;if(!c)return;
  c.classList.remove('on');for(const l of c.children)l.classList.add('off');
}
/* the lines fade NOVA_CAP_MS after their last update */
function novaCapFade(){
  clearTimeout(NOVA.capT);
  NOVA.capT=setTimeout(novaCapHide,Math.max(0,NOVA.capAt+NOVA_CAP_MS-performance.now()));
}
/* ---- the NOVA AI button (round 43 A, mockups/round43/a-gather.html; it replaces round 37's "Mic on" chip) ----
   In the middle of the app's top bar (built there by buildTopbar; the demo gets it at the top middle of the page),
   hidden while Nova AI is off. A click is a talk: it starts one when none runs and ends the one that runs (novaBtnClick,
   as Ctrl+Shift+Q; Nova AI may stay hidden). Red (.on, aria-pressed) while the microphone is open to Google (Rust's mic
   events; the demo: while its scripted talk plays), grey otherwise. Only the button turns red: the swarm keeps its
   state colors. The bar and its parts are watched (window width, text size, the pills): without room in the middle
   it moves into the free gap, and with too little room there its label goes (novaBtnFit) */
function novaBtnMount(){
  if(NOVA.btn)return NOVA.btn;
  let b=document.getElementById('nova-ai');
  if(!b){b=document.createElement('button');b.id='nova-ai';b.setAttribute('aria-pressed','false');b.setAttribute('aria-label','NOVA AI: talk to Nova AI');
    b.dataset.key='nova.talk';b.dataset.tl='Talk to Nova AI';b.innerHTML='<i aria-hidden="true"></i><span>NOVA AI</span>';
    /* a click leaves the keyboard focus where it was (the terminal), as the top bar's buttons do */
    b.addEventListener('mousedown',e=>e.preventDefault());document.body.appendChild(b);hkHint(b);}
  NOVA.btn=b;b.onclick=novaBtnClick;b.oncontextmenu=e=>novaMenuAt(e,b,'btn');
  const bar=document.getElementById('topbar');
  /* the bar and its other parts: a window or text size change, the pills' counts, ADMIN shown or hidden */
  if(bar&&b.parentNode===bar){NOVA.btnRO=new ResizeObserver(()=>novaBtnFit());NOVA.btnRO.observe(bar);for(const c of bar.children)if(c!==b)NOVA.btnRO.observe(c);}
  novaBtnPaint();
  return b;
}
/* red while the microphone is open (the demo: its scripted talk); one write, only on a change */
function novaBtnPaint(){
  /* a talk started or ended: Nova AI rises out of the hub or settles back (605) */
  novaTalkEdge();
  const b=NOVA.btn;if(!b)return;
  const off=SET.nova===false;if(b.hidden!==off){b.hidden=off;if(!off)novaBtnFit();}
  const on=!!NOVA.micOn||!!NOVA.demo;
  /* the hub (315, 605): the red ring and NOVA, never the swarm in red */
  const h=HUB&&HUB.core;if(h&&h.classList.contains('out')!==on)h.classList.toggle('out',on);
  if(on===NOVA.btnOn)return;NOVA.btnOn=on;
  b.classList.toggle('on',on);b.setAttribute('aria-pressed',String(on));
}
/* the short gold ring as the last dots of a hide land in the button (restarted when one is still showing) */
function novaBtnLand(){
  /* docked, the hub takes the ring (605) */
  const b=novaRingEl();if(!b||RM.matches)return;
  b.classList.remove('land');void b.offsetWidth;b.classList.add('land');
  b.addEventListener('animationend',()=>b.classList.remove('land'),{once:true});
}
/* via: 'key' from nova.talk, else the button's click (the click handler passes its event) */
function novaBtnClick(via){
  if(SET.nova===false){toast('Nova AI is off. Turn it on in Settings > Nova AI');return;}
  if(ONB)return;
  novaMount();novaOnTalk(false,typeof via==='string'?via:'button');
}
/* the microphone open to Google (Rust's mic events; ended turns it off too): the button shows it */
function novaMic(on){
  on=!!on;if(NOVA.micOn!==on){NOVA.micOn=on;novaBtnPaint();}
  /* in full screen the strip, with this button, stays for the talk (also when only NOVA.live changed) */
  fullTalk();
}
/* the button keeps 8 px from the bar's own buttons on both sides (those before it in the bar are on its left, those
   after it on its right). It stays in the middle of the window while it fits there; else it moves to the middle of
   the free gap between them, and with too little room even there its label goes and the dot stays. Runs on a change
   of the bar's size or of any of its parts (the pills' counts, ADMIN), never per frame */
/* the pause note beside NOVA AI: away (until back) or "Listening" for NOVA_MIC_BACK_MS; null clears it (a talk's end) */
const NOVA_MIC_BACK_MS=2500,NOVA_LINK_NOTE_MS=4000;
/* away: true paused, false listening again, null gone; text: another short note in the same place (a reconnect) */
function novaMicNote(away,text){
  const b=document.getElementById('nova-ai');clearTimeout(NOVA.micNoteT);if(!b)return;
  let n=b.querySelector('.nmic');
  if(away==null){if(n)n.classList.remove('on');return;}
  if(!n){n=document.createElement('span');n.className='nmic';n.setAttribute('aria-live','polite');b.appendChild(n);}
  n.textContent=text||(away?'Mic paused until you come back':'Listening');n.classList.toggle('away',away);n.classList.add('on');
  if(!away)NOVA.micNoteT=setTimeout(()=>n.classList.remove('on'),text?NOVA_LINK_NOTE_MS:NOVA_MIC_BACK_MS);
}
function novaBtnFit(){
  const m=NOVA.btn,bar=document.getElementById('topbar');if(!m)return;
  m.classList.remove('short');m.style.left='';
  if(!bar||m.parentNode!==bar||m.hidden)return;
  const br=bar.getBoundingClientRect(),cx=br.left+br.width/2,full=m.getBoundingClientRect().width;
  let lo=br.left,hi=br.right,before=true;
  for(const c of bar.children){
    if(c===m){before=false;continue;}const r=c.getBoundingClientRect();if(!r.width)continue;
    if(before)lo=Math.max(lo,r.right);else hi=Math.min(hi,r.left);}
  lo+=8;hi-=8;
  if(cx-full/2>=lo&&cx+full/2<=hi)return;
  const short=hi-lo<full;
  if(short)m.classList.add('short');
  const w=short?m.getBoundingClientRect().width:full;
  m.style.left=Math.round(Math.max(w/2,(lo+hi)/2-br.left))+'px';
}
/* where the dots fly to: the button's middle on the page (read once a flight; null when it is not shown) */
function novaBtnPt(){
  /* docked, the hub is the button (605) */
  if(hubOn())return hubPt();
  const b=NOVA.btn;if(!b||b.hidden)return null;
  const r=b.getBoundingClientRect();return r.width?{x:r.left+r.width/2,y:r.top+r.height/2}:null;
}
/* ---- hide and show (round 43 A "gather", mockups/round43/r43.js): Nova AI's dots stream up into the NOVA AI button
   along soft curves, shrinking, staggered, and the button takes a short gold ring as the last ones land; showing is
   the reverse, out of the button into the shape. The swarm is drawn as it is (its shape, state, spin and morph go
   on) on a canvas over the flight's area (.nova-fly: the box, the button and the curves' room, at most the window),
   made for the flight and removed when it lands; Nova AI's own canvases wait hidden meanwhile. NOVA.fly: v (1 shown,
   0 in the button), goal, the canvas, its rect (L, T, W, H, page px), the box's corner (ox, oy) and the button (bx,
   by). A new hide or show mid-flight turns it round from where it is. It runs in the swarm's own loop at 60 fps and
   nothing runs once it lands. Reduced motion: a fade in place. Nova out of sight, Nova AI turned off or the tour's hold:
   it lands at once. */
const NOVA_FLY_S=1.25,NOVA_FLY_LAG=.32,NOVA_FLY_A=6,NOVA_FLY_PAD=140;
function novaFlyStart(show){
  const G=NOVA.geo,F0=NOVA.fly;
  /* a black hole delete or a thread playing ends at once (its rows just go); a failure's scatter too */
  if(NOVA.fx)novaFxEnd(true);
  if(NOVA.ff)novaFailEnd(true);
  if(F0){F0.goal=show?1:0;F0.landed=false;novaSync();return true;}
  if(!NOVA.el||!G||document.hidden)return false;
  const b=novaBtnPt();if(!b)return false;
  NOVA.ease=NOVA.size;novaFit();
  if(!NOVA.org)novaOrigin();
  const S=NOVA.cur,o=NOVA.org||{x:0,y:0};if(!S)return false;
  /* each dot's jitter for its curve, made once (the morph's delays are the stagger) */
  if(!G.J){let sd=11;const rnd=()=>(sd=sd*16807%2147483647)/2147483647;G.J=new Float32Array(NOVA_N*2);for(let i=0;i<G.J.length;i++)G.J[i]=rnd()*2-1;}
  const ox=o.x+NOVA.x-S/2,oy=o.y+NOVA.y-S/2,P=NOVA_FLY_PAD;
  const L=Math.max(0,Math.floor(Math.min(ox,b.x)-P)),T=Math.max(0,Math.floor(Math.min(oy,b.y)-P));
  const W=Math.min(innerWidth,Math.ceil(Math.max(ox+S,b.x)+P))-L,H=Math.min(innerHeight,Math.ceil(Math.max(oy+S,b.y)+P))-T;
  if(W<=0||H<=0)return false;
  const d=Math.max(1,devicePixelRatio||1),cv=document.createElement('canvas');cv.className='nova-fly';cv.setAttribute('aria-hidden','true');
  cv.width=Math.round(W*d);cv.height=Math.round(H*d);Object.assign(cv.style,{left:L+'px',top:T+'px',width:W+'px',height:H+'px'});
  const ctx=cv.getContext('2d');ctx.setTransform(d,0,0,d,-L*d,-T*d);
  document.body.appendChild(cv);
  NOVA.fly={v:show?0:1,goal:show?1:0,cv,ctx,L,T,W,H,ox,oy,bx:b.x,by:b.y,landed:false};
  NOVA.el.classList.add('fly');
  log.info('nova','flight',{to:show?'shown':'hidden',dots:Math.round(novaShare(S)*NOVA_N)});
  novaSync();
  return true;
}
/* the flight is over (landed, or cut short): its canvas goes and Nova AI's own canvases show again. The loop stops by
   itself when nothing is left to draw (novaFrame checks novaRun), so this never starts or stops a frame */
function novaFlyEnd(){
  const F=NOVA.fly;if(!F)return;
  NOVA.fly=null;F.cv.remove();NOVA.el?.classList.remove('fly');
  /* landed in the hub: she rests there (605) */
  novaHubSync();
}
