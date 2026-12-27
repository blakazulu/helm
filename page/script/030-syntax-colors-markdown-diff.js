/* ==================== syntax colors, diff ==================== */
const RE_HASH=/(#.*)|("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*')|(\b\d+(?:\.\d+)?\b)|\b(import|from|def|return|if|elif|else|for|while|in|not|and|or|True|False|None|with|as|class|try|except|function|param|local|fi|then|do|done|echo)\b|(\$[\w:]+|__\w+__)/g;
const RE_C=/(\/\/.*|\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->)|("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`[^`]*`)|(#[0-9a-fA-F]{3,8}\b|\b\d+(?:\.\d+)?(?:px|ms|rem|em|vh|vw|%)?)|\b(import|from|export|default|const|let|var|function|return|async|await|if|else|for|while|switch|case|break|new|class|extends|type|interface|enum|public|private|static|void|using|namespace|package|func|fn|pub|mut|struct|impl|true|false|null|undefined|this)\b|(--[\w-]+|@[\w-]+)/g;
const RE_MD=/(^#.*$)|(`[^`\n]*`)|(\*\*[^*\n]+\*\*)/gm;
const HASH_LANGS=/^(py|sh|bash|zsh|ps1|psm1|yml|yaml|toml|rb|r|pl|conf|ini|env|gitignore|dockerfile|makefile)$/;
function hl(src,ext){
  if(src.length>300000)return esc(src);
  const re=ext==='md'?RE_MD:HASH_LANGS.test(ext)?RE_HASH:RE_C,cls=ext==='md'?'m':'t';re.lastIndex=0;
  let out='',last=0,m;
  while((m=re.exec(src))){if(!m[0]){re.lastIndex++;continue;}
    const k=m.slice(1).findIndex(x=>x!==undefined);out+=esc(src.slice(last,m.index))+`<span class="${cls}${k}">${esc(m[0])}</span>`;last=m.index+m[0].length;}
  return out+esc(src.slice(last));
}
function diffLines(a,b){
  /* trim the common head and tail, then LCS on the middle (bounded) */
  let s=0;while(s<a.length&&s<b.length&&a[s]===b[s])s++;
  let ea=a.length,eb=b.length;while(ea>s&&eb>s&&a[ea-1]===b[eb-1]){ea--;eb--;}
  const A=a.slice(s,ea),B=b.slice(s,eb),out=[];
  for(let i=0;i<s;i++)out.push([' ',a[i],i+1,i+1]);
  if(A.length*B.length>4e6){A.forEach((l,i)=>out.push(['-',l,s+i+1,'']));B.forEach((l,j)=>out.push(['+',l,'',s+j+1]));}
  else{const n=A.length,m=B.length,dp=Array.from({length:n+1},()=>new Int32Array(m+1));
    for(let i=n-1;i>=0;i--)for(let j=m-1;j>=0;j--)dp[i][j]=A[i]===B[j]?dp[i+1][j+1]+1:Math.max(dp[i+1][j],dp[i][j+1]);
    let i=0,j=0;while(i<n&&j<m){if(A[i]===B[j]){out.push([' ',A[i],s+ ++i,s+ ++j]);}else if(dp[i+1][j]>=dp[i][j+1])out.push(['-',A[i],s+ ++i,'']);else out.push(['+',B[j],'',s+ ++j]);}
    while(i<n)out.push(['-',A[i],s+ ++i,'']);while(j<m)out.push(['+',B[j],'',s+ ++j]);}
  for(let k=0;k<a.length-ea;k++)out.push([' ',a[ea+k],ea+k+1,eb+k+1]);
  /* fold long unchanged runs */
  const keep=out.map((r,i)=>r[0]!==' '||out.slice(Math.max(0,i-3),i+4).some(x=>x[0]!==' '));
  const res=[];let skipped=0;
  out.forEach((r,i)=>{if(keep[i]){if(skipped){res.push(['gap',skipped]);skipped=0;}res.push(r);}else skipped++;});
  if(skipped)res.push(['gap',skipped]);return res;
}

function sideRows(rows){
  const out=[];let i=0;
  while(i<rows.length){const r=rows[i];
    if(r[0]==='gap'){out.push(['gap',r[1]]);i++;continue;}
    if(r[0]===' '){out.push([[r[2],r[1],''],[r[3],r[1],'']]);i++;continue;}
    const dels=[],adds=[];
    while(i<rows.length&&(rows[i][0]==='-'||rows[i][0]==='+')){(rows[i][0]==='-'?dels:adds).push(rows[i]);i++;}
    for(let k=0;k<Math.max(dels.length,adds.length);k++){const d=dels[k],ad=adds[k];out.push([d?[d[2],d[1],'del']:null,ad?[ad[3],ad[1],'add']:null]);}
  }
  return out;
}
/* the inside of a side by side diff (.sbs) of two lists of lines, removed and added runs paired line by line: the file view's
   Diff tab and the restore list of Settings > Backup. mark works on a line's HTML; most: only so many rows, and a button
   for all (0: all) */
function sbsHTML(a,b,ext,left,right,mark=h=>h,most=0){
  const cell=c=>c?`<span class="ln ${c[2]}">${c[0]}</span><span class="tx ${c[2]}">${mark(hl(c[1],ext))||' '}</span>`:`<span class="ln nil"></span><span class="tx nil"></span>`;
  const all=sideRows(diffLines(a,b)),rows=most&&all.length>most?all.slice(0,most):all;
  let html=`<div class="sbs-h"><span>${left}</span><span>${right}</span></div>`;
  for(const r of rows)html+=r[0]==='gap'?`<div class="sr gap">${r[1]} unchanged lines</div>`:`<div class="sr">${cell(r[0])}${cell(r[1])}</div>`;
  if(rows!==all)html+=`<div class="sr gap">${(all.length-rows.length).toLocaleString('en-US')} more rows are not shown<button class="mini" data-ab="lines" data-k="">Show all</button></div>`;
  return html;
}

