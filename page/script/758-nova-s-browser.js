/* ==================== Nova AI and the inner browser (part 326) ====================
   nova_tool browser: open a page or a search beside the windows, show or hide the panel. She never reads or uses the
   page. An address goes without what comes after ? or #: what she read elsewhere cannot leave in it. */
Object.assign(NOVA_MAP,{
  browser:{line:"open a website or a search page in Nova's own browser; show or hide it",nd:'Browser',main:'url',
    decl:{description:"Nova's own browser is a panel at the right. url opens a website or a local dev server there; search opens a web search page for the user to look at. action show or hide only shows or hides the panel. It does not read the page to you: to answer a question from the web use web search.",
      parameters:{type:'object',properties:{url:{type:'string',description:'An address, such as github.com or localhost:5173'},search:{type:'string',description:'The words to search for'},action:{type:'string',enum:['open','show','hide']}}}},
    run:async a=>{
      const u=novaClean(a.url||''),q=novaClean(a.search||'');
      if(a.action==='hide'){if(!BR.open)return{ok:true,said:'The browser is closed already.'};brOpen(false);return{ok:true,said:'Closed the browser.'};}
      if(!u&&!q){brOpen(true);return{ok:true,said:'The browser is open.'};}
      let to=brWants(u||q);if(u&&!/^https:\/\/www\.google\.com\/search\?/.test(to)){const x=new URL(to);if(x.username||x.password)return{error:'That is not an address Nova opens.'};to=x.origin+x.pathname;}
      if(!to)return{error:'That is not a web address.'};
      brTo(to);return{ok:true,said:'Opened '+(u?brHost(to):'the search')+' in the browser.'};}}});
