import{clamp,lerp}from'./util.js';
/* All sound is made here, no files: engine, water, wind, boost, splashes, beeps. */
export class Sound{
  constructor(on=true){const A=window.AudioContext;this.on=on;this.quiet=true;this.low=false;if(!A)return;let c;try{c=this.c=new A();}catch{return;}
    const g=this.m=c.createGain(),cp=c.createDynamicsCompressor(),out=this.out=c.createGain();g.gain.value=0;g.connect(cp);cp.connect(out);out.connect(c.destination);
    const nb=c.createBuffer(1,c.sampleRate*2,c.sampleRate),d=nb.getChannelData(0);for(let i=0;i<d.length;i++)d[i]=Math.random()*2-1;this.nb=nb;
    const noise=(type,f,q)=>{const s=c.createBufferSource();s.buffer=nb;s.loop=true;const b=c.createBiquadFilter();b.type=type;b.frequency.value=f;b.Q.value=q;const v=c.createGain();v.gain.value=0;s.connect(b);b.connect(v);v.connect(g);s.start();return{b,v};};
    this.water=noise('bandpass',900,.5);this.wind=noise('highpass',2600,.3);this.jet=noise('bandpass',1500,.8);
    const eng=()=>{const o=[];const f=c.createBiquadFilter();f.type='lowpass';f.frequency.value=700;f.Q.value=2.2;const ws=c.createWaveShaper(),k=new Float32Array(257);for(let i=0;i<257;i++){const x=i/128-1;k[i]=Math.tanh(x*2.6);}ws.curve=k;const v=c.createGain();v.gain.value=0;for(const[t,m,a]of[['sawtooth',1,.42],['sawtooth',1.503,.22],['square',.5,.36]]){const q=c.createOscillator();q.type=t;q.frequency.value=60*m;const z=c.createGain();z.gain.value=a;q.connect(z);z.connect(ws);q.start();o.push([q,m]);}ws.connect(f);f.connect(v);v.connect(g);return{o,f,v};};
    this.e=eng();this.r=eng();}
  set(p,v,t=.06){p.setTargetAtTime(v,this.c.currentTime,t);}
  /* heard only while the race runs and the sound is on. Off, the whole thing stands still after it faded */
  live(run){if(!this.c)return;const q=this.quiet=!(run&&this.on);clearTimeout(this.t);if(!q)this.c.resume().catch(()=>{});this.set(this.m.gain,q?0:.34,.08);if(q)this.t=setTimeout(()=>this.c.suspend().catch(()=>{}),400);}
  /* a quarter of the volume, for as long as somebody talks */
  duck(low){if(!this.c||low===this.low)return;this.low=low;const g=this.out.gain,t=this.c.currentTime;g.cancelScheduledValues(t);g.setValueAtTime(g.value,t);g.linearRampToValueAtTime(low?.25:1,t+.2);}
  engine(rpm,load,sp,wet,boost){if(!this.c)return;const f=48+rpm*128;for(const[q,m]of this.e.o)this.set(q.frequency,f*m,.04);this.set(this.e.f.frequency,380+load*1500+rpm*900,.05);this.set(this.e.v.gain,.10+load*.10,.05);
    this.set(this.water.v.gain,wet?clamp(sp/55)*.32:.02,.05);this.set(this.water.b.frequency,500+sp*22,.1);this.set(this.wind.v.gain,clamp((sp-18)/60)*.09,.1);this.set(this.jet.v.gain,boost?.34:0,.07);this.set(this.jet.b.frequency,boost?1900:900,.2);}
  rival(d,rel,sp){if(!this.c)return;const f=(46+clamp(sp/60)*120)*(1-clamp(rel/340,-.25,.25));for(const[q,m]of this.r.o)this.set(q.frequency,f*m*.94,.05);this.set(this.r.f.frequency,1400/(1+d*.04),.1);this.set(this.r.v.gain,.13/(1+d*d*.006),.08);}
  hit(v,f=500,dur=.5,type='lowpass'){if(!this.c||!this.on||this.quiet)return;const c=this.c,s=c.createBufferSource();s.buffer=this.nb;s.playbackRate.value=.7+Math.random()*.5;const b=c.createBiquadFilter();b.type=type;b.frequency.setValueAtTime(f*2.4,c.currentTime);b.frequency.exponentialRampToValueAtTime(f*.5,c.currentTime+dur);const g=c.createGain();g.gain.setValueAtTime(clamp(v),c.currentTime);g.gain.exponentialRampToValueAtTime(.001,c.currentTime+dur);s.connect(b);b.connect(g);g.connect(this.m);s.start(0,Math.random());s.stop(c.currentTime+dur);}
  tone(f,dur=.16,v=.25,type='triangle',at=0){if(!this.c||!this.on||this.quiet)return;const c=this.c,t=c.currentTime+at,o=c.createOscillator(),g=c.createGain();o.type=type;o.frequency.value=f;g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(v,t+.008);g.gain.exponentialRampToValueAtTime(.001,t+dur);o.connect(g);g.connect(this.m);o.start(t);o.stop(t+dur+.02);}
  /* one voice that slides, for quacks, moos, whistles and squeaks */
  slide(type,a,b,dur,v,at=0,wob=0,lp=0){if(!this.c||!this.on||this.quiet||v<.004)return;const c=this.c,t=c.currentTime+at,o=c.createOscillator(),g=c.createGain();o.type=type;o.frequency.setValueAtTime(a,t);o.frequency.exponentialRampToValueAtTime(Math.max(20,b),t+dur);g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(v,t+Math.min(.03,dur*.2));g.gain.setValueAtTime(v,t+dur*.6);g.gain.exponentialRampToValueAtTime(.001,t+dur);
    if(wob){const l=c.createOscillator(),q=c.createGain();l.frequency.value=wob;q.gain.value=a*.07;l.connect(q);q.connect(o.frequency);l.start(t);l.stop(t+dur);}let n=o;if(lp){const f=c.createBiquadFilter();f.type='bandpass';f.frequency.value=lp;f.Q.value=1.6;o.connect(f);n=f;}n.connect(g);g.connect(this.m);o.start(t);o.stop(t+dur+.02);}
  say(k,v=1){const s=(...a)=>this.slide(...a),r=.92+Math.random()*.16;
    if(k==='squeak'){s('sine',900*r,1900*r,.07,.30*v);s('sine',1900*r,820*r,.13,.26*v,.07);}
    else if(k==='quack'){for(let i=0;i<2;i++){s('sawtooth',430*r,250*r,.15,.55*v,i*.19,0,1150);s('sawtooth',432*r,252*r,.15,.35*v,i*.19,0,2100);}}
    else if(k==='horn'){s('sawtooth',350,340,.34,.30*v,0,0,900);s('sawtooth',441,430,.34,.30*v,0,0,1200);}
    else if(k==='moo'){s('sawtooth',128*r,176*r,.30,.6*v,0,0,420);s('sawtooth',176*r,104*r,.85,.6*v,.29,5,380);}
    else if(k==='moose'){s('sawtooth',210*r,120*r,.75,.7*v,0,13,520);}
    else if(k==='fall')s('sine',2100,420,1.15,.16*v);
    else if(k==='piano'){for(const[i,f]of[65,98,117,139,185,233,277,392,466,554,740,932].entries()){this.tone(f*r,1.5+Math.random(),.17*v,'triangle',i*.006);this.tone(f*2.01*r,.5,.06*v,'square',i*.006);}this.hit(.8*v,260,.7);}
    else if(k==='tub'){this.tone(196,1.3,.35*v,'triangle');this.tone(521,.9,.22*v,'sine');this.tone(867,.6,.14*v,'sine');this.hit(.7*v,300,.6);}
    else if(k==='boing'){s('triangle',150*r,430*r,.16,.45*v);s('triangle',430*r,165*r,.50,.38*v,.15,15);}
    else if(k==='pop'){s('sine',380*r,1500*r,.06,.42*v);this.hit(.25*v,2400,.05,'highpass');}
    else if(k==='chomp'){this.hit(.9*v,700,.08);this.hit(.8*v,420,.12);s('square',160,70,.12,.28*v,.09);}
    else if(k==='gull'){for(let i=0;i<4;i++)s('sawtooth',(1250-i*50)*r,(820-i*40)*r,.17,.20*v,i*.20,0,1700);}
    else if(k==='splat'){this.hit(.6*v,900,.10);this.hit(.5*v,300,.20);}
    else if(k==='shrink'){for(let i=0;i<6;i++)s('square',1200/(1+i*.42),900/(1+i*.42),.07,.13*v,i*.075);}
    else if(k==='grow'){for(let i=0;i<5;i++)s('square',340*(1+i*.36),440*(1+i*.36),.07,.12*v,i*.07);}
    else if(k==='reel'){for(let i=0;i<14;i++)this.tone(1500+(i%2)*240,.03,.12*v,'square',i*.05);}
    else if(k==='pfft'){s('sawtooth',900,160,.9,.34*v,0,26,1100);this.hit(.4*v,1800,.8,'bandpass');}
    else if(k==='flop'){s('sine',70,38,.6,.7*v);this.hit(1*v,260,1.5);this.hit(.7*v,1500,.5);}
    else if(k==='bonk'){s('sine',520*r,190*r,.16,.6*v);s('triangle',1040*r,300*r,.10,.3*v);}
    else if(k==='lock'){for(let i=0;i<5;i++)this.tone(900+i*170,.07,.16*v,'square',i*.19);}
    else if(k==='laser'){s('sawtooth',92,60,3,.42*v,0,31);s('square',1480,980,3,.05*v,0,11);this.hit(.8*v,3000,2.6,'bandpass');this.hit(.9*v,150,1.6);}
    else if(k==='zap'){for(let i=0;i<7;i++)this.hit(.55*v,4200,.03+Math.random()*.06,'highpass');s('sawtooth',1900*r,120,.28,.30*v,0,47);}
    else if(k==='thunder'){this.hit(1*v,2600,.12,'highpass');this.hit(1*v,420,.5);this.hit(1*v,95,2.6);s('sawtooth',2600,90,.20,.30*v);}
    else if(k==='roar'){s('sawtooth',74*r,128*r,.5,.75*v,0,23,310);s('sawtooth',128*r,46*r,1.6,.8*v,.48,19,260);s('sawtooth',190*r,70*r,1.5,.4*v,.5,27,700);this.hit(.55*v,700,1.9,'bandpass');}
    else if(k==='hole'){s('sine',150,26,2.9,.8*v,0,3);s('triangle',60,34,2.9,.5*v,0,7);this.hit(.5*v,240,2.7,'bandpass');}
    else if(k==='missile'){this.hit(.45*v,1800,.5,'bandpass');s('sine',420*r,1500*r,.42,.07*v);}
    else if(k==='freeze'){for(let i=0;i<9;i++)this.tone((1700+Math.random()*2600)*r,.25,.07*v,'sine',i*.035);this.hit(.6*v,3600,.35,'highpass');s('triangle',300,1300,.22,.14*v);}
    else if(k==='mirror'){this.tone(1318*r,1.1,.22*v,'sine');this.tone(1976*r,.9,.16*v,'sine',.02);this.tone(2637*r,.7,.10*v,'triangle',.04);}
    else if(k==='stop'){s('sine',900,55,.75,.5*v);s('triangle',1800,110,.75,.2*v);this.hit(.5*v,300,.9);}
    else if(k==='unstop'){s('sine',60,980,.34,.4*v);this.hit(.7*v,1800,.5);}
    else if(k==='jets'){this.hit(.9*v,1500,1.3,'bandpass');this.hit(.8*v,240,1.6);s('sawtooth',90,420,.8,.16*v);}
    else if(k==='firework'){for(let i=0;i<9;i++)this.hit(.22*v*Math.random()+.05*v,3800,.04+Math.random()*.05,'highpass');s('sine',500,1500,.18,.12*v);}}
  close(){clearTimeout(this.t);this.c?.close().catch(()=>{});this.c=null;}
}
