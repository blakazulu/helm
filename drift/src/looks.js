/* Three coasts. Colors are linear light. elev is the sun's height (sine), az its angle from the first straight. */
import{MAPS}from'./maps.js';
export const ORDER=['fjord','lagoon','storm'];
export const LOOKS={
  fjord:{id:'fjord',line:'Ride the log flume up and jump through the waterfall',map:MAPS.fjord,title:'Golden fjord',seed:11,style:0,elev:.285,az:.5,sunC:[1,.68,.40],sunI:11,
    zen:[.10,.26,.58],skyF:3.6,air:[.42,.52,.70],airS:[2.7,1.42,.62],airD:.00115,airH:.011,halo:[2.6,1.3,.5],
    cov:.50,cloudL:[2.6,1.5,.86],cloudD:[.44,.46,.60],stars:0,amb:[.56,.66,.86],
    scat:[.010,.052,.060],absorb:[.52,.17,.14],bed:[.17,.15,.10],refl:1,crest:[1.5,2.2],waveA:.30,windA:.6,
    vol:{d:.0030,h:34,g:.70,noise:.75},cloudSh:.4,exposure:1.02,bloom:.055,sat:1.08,tint:[1.02,1,.98],
    rockA:[.085,.080,.080],rockB:[.24,.215,.19],grassA:[.045,.085,.020],grassB:[.17,.165,.040],sand:[.20,.175,.13],sandH:.9,snowH:88,
    hill:150,tree:'pine',trees:9000,treeH:[8,19],treeC:[.042,.088,.034],cabins:16,cabinC:[.34,.045,.03],windows:1.6,rocks:900,stacks:6,rain:0,night:0,buoy:[1,.22,.03]},
  lagoon:{id:'lagoon',line:'Ride the shipwreck, then bounce across the lily pads',map:MAPS.lagoon,title:'Palm lagoon',seed:23,style:1,elev:.62,az:.9,sunC:[1,.93,.80],sunI:6.6,
    zen:[.045,.20,.62],skyF:3.0,air:[.42,.66,.92],airS:[1.0,1.02,.98],airD:.00042,airH:.006,halo:[1.2,1.1,.9],
    cov:.46,cloudL:[1.65,1.62,1.55],cloudD:[.62,.70,.82],stars:0,amb:[.50,.64,.82],
    scat:[.006,.20,.25],absorb:[.46,.075,.055],bed:[.74,.66,.46],refl:.8,crest:[1.7,2.4],waveA:.22,windA:1.1,
    vol:{d:.00042,h:60,g:.6,noise:.6},cloudSh:.45,exposure:.80,bloom:.04,sat:1.2,tint:[1,1,1],
    rockA:[.16,.155,.14],rockB:[.50,.47,.41],grassA:[.030,.085,.014],grassB:[.10,.20,.030],sand:[.80,.70,.50],sandH:2.3,snowH:9999,
    hill:78,tree:'palm',trees:5200,treeH:[8,15],treeC:[.075,.17,.028],cabins:14,cabinC:[.30,.19,.10],windows:.2,rocks:420,stacks:7,rain:0,night:0,buoy:[1,.10,.12]},
  storm:{id:'storm',line:'Climb the big wave and fly through the broken lighthouse',map:MAPS.storm,title:'Night storm',seed:37,style:2,elev:.46,az:-.55,sunC:[.52,.68,1],sunI:1.15,
    zen:[.006,.011,.024],skyF:3.2,air:[.016,.026,.043],airS:[.075,.11,.17],airD:.00175,airH:.010,halo:[.25,.33,.5],
    cov:.62,cloudL:[.13,.18,.27],cloudD:[.010,.015,.025],stars:1,amb:[.055,.078,.12],
    scat:[.0015,.007,.010],absorb:[.5,.2,.16],bed:[.12,.11,.09],refl:1,crest:[.95,1.8],waveA:.47,windA:.3,
    vol:{d:.0060,h:42,g:.55,noise:.8},cloudSh:.6,exposure:1.75,bloom:.085,sat:1.05,tint:[.97,1,1.06],
    rockA:[.05,.052,.06],rockB:[.15,.15,.16],grassA:[.020,.032,.016],grassB:[.05,.06,.028],sand:[.10,.095,.08],sandH:.7,snowH:9999,
    hill:112,tree:'pine',trees:4200,treeH:[7,14],treeC:[.024,.040,.022],cabins:18,cabinC:[.13,.13,.14],windows:5,rocks:1100,stacks:6,rain:1,night:1,buoy:[1,.16,.02]},
};
/* the swell: length, height share, sharpness, direction off the wind */
export function makeWaves(L){
  return[[57,1,1.6,0],[35,.52,1.8,.55],[22,.30,2,-.5],[13,.15,2.1,1.0],[7.6,.07,2.1,-1.1]].map(([l,a,k,d])=>{
    const w=Math.PI*2/l,A=L.windA+d;return{w,a:a*L.waveA,k,dx:Math.sin(A),dz:Math.cos(A),ph:Math.sqrt(9.81*w)};});
}
