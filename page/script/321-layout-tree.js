
/* ==================== a layout's tree (round 114) ====================
   What a layout is made of once the user drags a line: splits side by side (d 'h') or stacked ('v') with each part's share,
   and in the leaves window ids (null: an empty place, kept so that nothing jumps). Pure, between the marks, and tested in
   e2e/layout-tree.test.mjs. */
/* @layt-start */
const LT=(()=>{
  const MINW=300,MINH=170;
  /* a team's group ('team', TMG in part 324) needs more than a window */
  const TEAMW=640,TEAMH=320,low=(id,dim)=>id==='team'?(dim==='w'?TEAMW:TEAMH):dim==='w'?MINW:MINH;
  const leaf=id=>({id}),split=(d,k,s)=>({d,k,s:s||k.map(()=>1/k.length)});
  /* the even places of a layout, the ones arrange() always drew */
  function build(mode,ids,area,g){
    const n=ids.length;if(n<2)return n?leaf(ids[0]):null;
    if(mode==='cols')return split('h',ids.map(leaf));
    if(mode==='rows')return split('v',ids.map(leaf));
    if(mode==='focus'){const a=area.w*.62/(area.w-g);return split('h',[leaf(ids[0]),n===2?leaf(ids[1]):split('v',ids.slice(1).map(leaf))],[a,1-a]);}
    /* grid: columns of rows, filled row by row */
    const cols=Math.min(Math.max(1,Math.round(Math.sqrt(n*area.w/area.h/1.3))),n),rows=Math.ceil(n/cols);
    const col=c=>{const k=[];for(let r=0;r<rows;r++)k.push(leaf(r*cols+c<n?ids[r*cols+c]:null));return rows===1?k[0]:split('v',k);};
    return cols===1?col(0):split('h',Array.from({length:cols},(_,c)=>col(c)));
  }
  const has=(node,present)=>node.k?node.k.some(c=>has(c,present)):node.id!=null&&present(node.id);
  /* the parts of a split that take room, with their shares: one that does not show (minimized) lends its share to the one
     before it, else to the one after, and has it back when it shows again */
  function shown(node,present){
    const out=[];let owed=0;
    node.k.forEach((c,i)=>{if(has(c,present)||!c.k&&c.id==null){out.push({i,c,s:node.s[i]+owed});owed=0;}else if(out.length)out[out.length-1].s+=node.s[i];else owed+=node.s[i];});
    return out;
  }
  /* the smallest a node can be, wide ('w') or high ('h') */
  function least(node,dim,present,g){
    if(!node.k)return low(node.id,dim);
    const all=shown(node,present).map(e=>least(e.c,dim,present,g));
    return(node.d==='h')===(dim==='w')?all.reduce((a,b)=>a+b,0)+g*(all.length-1):Math.max(0,...all);
  }
  /* where every window goes, and the lines between them that can be dragged */
  function rects(tree,area,present,g){
    const slots={},lines=[];
    const walk=(node,r)=>{
      if(!node.k){if(node.id!=null&&present(node.id))slots[node.id]=r;return;}
      const list=shown(node,present),m=list.length;if(!m)return;
      const h=node.d==='h',all=h?r.w:r.h,total=all-g*(m-1),mins=list.map(e=>least(e.c,h?'w':'h',present,g));
      const sum=list.reduce((a,e)=>a+e.s,0)||1;let lens=list.map(e=>total*e.s/sum);
      /* too many to fit at their smallest: they overlap evenly */
      const over=mins.reduce((a,b)=>a+b,0)>total+.5;
      if(over)lens=lens.map((l,j)=>Math.max(l,mins[j]));
      else{let need=0,spare=0;lens.forEach((l,j)=>{if(l<mins[j])need+=mins[j]-l;else spare+=l-mins[j];});
        if(need)lens=lens.map((l,j)=>l<mins[j]?mins[j]:l-need*(l-mins[j])/spare);}
      let at=h?r.x:r.y;const from=at,step=over&&m>1?Math.max(0,all-lens[m-1])/(m-1):0;
      list.forEach((e,j)=>{if(over)at=from+j*step;
        walk(e.c,h?{x:at,y:r.y,w:lens[j],h:r.h}:{x:r.x,y:at,w:r.w,h:lens[j]});
        at+=lens[j];
        if(j<m-1&&!over){const n=list[j+1];
          /* an empty place is no side of a line */
          if(ids(e.c).length&&ids(n.c).length)
          lines.push({node,j,sum,parts:list.map((p,q)=>({i:p.i,len:lens[q],owed:p.s-node.s[p.i]})),d:h?'v':'h',total,r:h?{x:at,y:r.y,w:g,h:r.h}:{x:r.x,y:at,w:r.w,h:g},
            lenA:lens[j],lenB:lens[j+1],lo:Math.min(0,mins[j]-lens[j]),hi:Math.max(0,lens[j+1]-mins[j+1]),
            before:ids(e.c),after:ids(n.c)});
          at+=g;}});
    };
    if(tree)walk(tree,area);
    return{slots,lines};
  }
  const ids=node=>!node?[]:node.k?node.k.flatMap(ids):node.id!=null?[node.id]:[];
  const copy=node=>!node?null:node.k?{d:node.d,s:[...node.s],k:node.k.map(copy)}:leaf(node.id);
  /* without the windows keep() says no to: each one's room goes to its neighbour */
  function prune(node,keep){
    if(!node)return null;
    if(!node.k)return node.id===null||node.id!==undefined&&keep(node.id)?node:null;
    const k=[],s=[];let owed=0;
    node.k.forEach((c,i)=>{const r=prune(c,keep);
      if(r){k.push(r);s.push(node.s[i]+owed);owed=0;}else if(k.length)s[s.length-1]+=node.s[i];else owed+=node.s[i];});
    if(!ids({k}).length)return null;
    if(k.length===1)return k[0];
    /* nothing left out: the same node, so that a line being dragged still moves it */
    return k.length===node.k.length&&k.every((c,i)=>c===node.k[i])?node:{d:node.d,k,s};
  }
  const find=(node,pick)=>!node?null:pick(node)?node:node.k?node.k.reduce((hit,c)=>hit||find(c,pick),null):null;
  /* a new window: an empty place first; else it shares with the small ones beside the smallest window, so that the large
     ones keep their size; else it takes half of the smallest window */
  function add(tree,id,slots,g){
    if(!tree)return leaf(id);
    const hole=find(tree,n=>!n.k&&n.id==null);if(hole){hole.id=id;return tree;}
    const all=ids(tree).filter(x=>slots[x]);if(!all.length)return split('h',[tree,leaf(id)]);
    const area=x=>slots[x].w*slots[x].h,small=all.reduce((a,x)=>area(x)<=area(a)+1?x:a);
    const up=find(tree,n=>n.k&&n.k.some(c=>!c.k&&c.id===small));
    if(up){
      const at=up.k.findIndex(c=>!c.k&&c.id===small),mean=up.s.reduce((a,b)=>a+b,0)/up.s.length;
      const few=up.s.map((v,i)=>v<=mean+1e-6?i:-1).filter(i=>i>=0),room=few.reduce((a,i)=>a+up.s[i],0),f=few.length/(few.length+1);
      /* would they all still be wide (or high) enough? */
      const h=up.d==='h',ext=ids(up).filter(x=>slots[x]).map(x=>h?[slots[x].x,slots[x].x+slots[x].w]:[slots[x].y,slots[x].y+slots[x].h]);
      const total=Math.max(...ext.map(e=>e[1]))-Math.min(...ext.map(e=>e[0]))-g*up.k.length,min=h?MINW:MINH;
      if(total*room/(few.length+1)>=min&&few.every(i=>total*up.s[i]*f>=min)){
        for(const i of few)up.s[i]*=f;
        up.k.splice(at+1,0,leaf(id));up.s.splice(at+1,0,room/(few.length+1));return tree;
      }
    }
    const r=slots[small],d=r.w/MINW>r.h/MINH?'h':'v',at=find(tree,n=>!n.k&&n.id===small),two=split(d,[leaf(small),leaf(id)]);
    delete at.id;Object.assign(at,two);return tree;
  }
  /* a line moved by px from where rects() found it: the two sides trade room, the others keep theirs */
  function move(line,px){
    px=Math.max(line.lo,Math.min(line.hi,px));
    line.parts.forEach((p,q)=>{const len=p.len+(q===line.j?px:q===line.j+1?-px:0);line.node.s[p.i]=Math.max(.001,len*line.sum/line.total-p.owed);});
  }
  /* two windows trade places (also: one id becomes another) */
  function swap(node,a,b){if(!node)return node;if(node.k)node.k.forEach(c=>swap(c,a,b));else if(node.id===a)node.id=b;else if(node.id===b)node.id=a;return node;}
  /* the same, and when they are in one row or column each takes its size along: a narrow window's place is too small for a team */
  function trade(node,a,b){
    const at=(n,x)=>n.k.findIndex(c=>!c.k&&c.id===x),up=find(node,n=>n.k&&at(n,a)>=0&&at(n,b)>=0);
    if(up){const i=at(up,a),j=at(up,b);[up.s[i],up.s[j]]=[up.s[j],up.s[i]];}
    return swap(node,a,b);}
  /* a copy with every id turned into f(id), for storing; an id f knows nothing of is left out */
  function map(tree,f){
    const to=n=>!n?null:n.k?{d:n.d,s:[...n.s],k:n.k.map(to)}:n.id==null?leaf(null):f(n.id)==null?leaf(undefined):leaf(f(n.id));
    return prune(to(tree),x=>x!==undefined);
  }
  /* is this a tree (read from storage)? */
  const ok=n=>!!n&&typeof n==='object'&&(n.k?(n.d==='h'||n.d==='v')&&Array.isArray(n.k)&&Array.isArray(n.s)&&n.k.length>1&&n.s.length===n.k.length&&n.s.every(v=>v>0&&v<=1.001)&&n.k.every(ok):'id' in n);
  return{MINW,MINH,TEAMW,TEAMH,build,rects,ids,copy,prune,add,move,swap,trade,map,ok};
})();
/* @layt-end */
