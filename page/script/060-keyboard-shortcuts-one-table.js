/* ==================== keyboard shortcuts: one table ====================
   Every shortcut Nova has. Settings > Shortcuts is drawn from this table, and each handler names
   the ids it serves in a "keys:" comment, so the list stays true: e2e/tests/settings-sheet.spec.ts checks
   that every id here has a handler comment and every comment names an id here.
   k: the keys ('|' between two ways reads "or", {m:...} is a mouse action). app: only in the Nova desktop app.
   def: the default combo of a shortcut that can be changed (see "changing shortcuts" below; its k follows the
   bound combo). x: more combos the handler takes, so no changed shortcut can take them either. */
const KM=m=>({m});
const KEYS=[
 {area:'App',c:'#0A84FF',items:[
  {id:'app.settings',k:['Ctrl',','],d:'Open Settings',s:'Anywhere, terminals included, except inside an HTML preview'},
  {id:'app.shortcuts',k:['Ctrl','/'],d:'Show keyboard shortcuts',s:'Not inside a terminal, where it is undo for the shell, or inside an HTML preview'},
  {id:'app.control',k:['Ctrl','Shift','M'],d:'Open or close the Control center',s:'Machine, Android, scheduled jobs and watches. Works from a terminal too'},
  {id:'app.sidebar',k:['Ctrl','B'],d:'Fold the sidebar to the rail and back',s:'Not while a terminal, the editor or a text field has the keys. A hidden sidebar comes back as it was'},
  {id:'app.side-hide',def:'Ctrl+Shift+KeyB',d:'Hide the sidebar completely and bring it back',s:'No rail either, so the board takes the whole width. The arrow at the middle of the left edge brings it back too. Works from a terminal too'},
  {id:'app.drift',def:'Ctrl+Shift+KeyG',d:'Start or stop Drift',s:'A 3D boat race with weapons and stunts on three maps. It pauses when Claude needs you. Works from a terminal too'},
  {id:'app.nova',def:'Ctrl+Shift+KeyY',d:'Minimize Nova AI or break her out',s:'Minimize rests her small in her circle at the bottom, Break NOVA out puts her on the board. Works from a terminal too'},
  {id:'nova.talk',def:'Ctrl+Shift+KeyQ',d:'Talk to Nova AI',s:'Like a click on NOVA AI or on Nova AI; a hidden Nova AI stays hidden and still talks. Works from a terminal too'},
  {id:'nova.dock',def:'Ctrl+Shift+Comma',d:"Show or hide Nova AI's dock (her chips)",s:'The chips and cards Nova AI shows, beside her circle. Works from a terminal too'},
  {id:'nova.chime',def:'Ctrl+Shift+Semicolon',d:"Nova AI's chime on or off",s:'For every event set to Chime or Speak in Settings > Nova AI. Works from a terminal too'},
  {id:'nova.custom',k:['Ctrl','Enter'],d:"Apply your changes to Nova AI",s:'In Settings > Nova AI, in the box for your own words (Enter is a new line there). The Apply button does the same',app:true},
  {id:'nova.keysave',k:['Enter'],d:'Save and test a Google AI key',s:'In Settings > Nova AI keys and usage, in a key field. Save and test does the same',app:true},
  {id:'nova.cardadd',k:['Enter'],d:"Add a line to Nova AI's pad or time card",s:"In a Nova AI card's field: a to-do, a timer or reminder, the pad's file name, or a note or profile sticker on the Memory card (Shift+Enter is a new line there)"},
  {id:'nova.ask',k:['Enter'],d:'Ask Nova AI a follow-up',s:"In the Web card's answer block, in its Ask a follow-up field. Typed words go into the talk"},
  {id:'nova.next',k:['J','|','↓'],d:'Next story',s:"In the Web card's stories, while it has the keys"},
  {id:'nova.prev',k:['K','|','↑'],d:'Previous story',s:"In the Web card's stories, while it has the keys"},
  {id:'nova.open',k:['Enter'],d:'Open the story in your browser',s:"In the Web card's stories, while it has the keys. Only http and https links"},
  {id:'nova.tiles',k:['←','|','→','|','↑','|','↓'],d:"Move between the digest's tiles",s:"In Nova AI's digest card, while a tile has the keys"},
  {id:'nova.approve',k:['Enter'],d:'Approve a plan or command on its card',s:"Only while the focus is inside Nova AI's plan or command card; in a step that asks first, runs that step. Only you approve, Nova AI never does"},
  {id:'nova.cancel',k:['Esc'],d:'Cancel a plan or command on its card',s:'Only while the focus is inside the card and it waits for your approval; then Esc folds the card as usual'},
  {id:'nova.hush',k:['Esc'],d:'Stop Nova AI talking',s:'While Nova AI speaks: her voice stops at once and the talk goes on (a click on NOVA AI ends the talk). Works from a terminal too; the next Esc does what Esc does there',app:true},
  {id:'app.bigger',k:['Ctrl','='],d:'Larger text',s:'In a terminal window the terminals\' text, anywhere else Nova\'s'},
  {id:'app.smaller',k:['Ctrl','-'],d:'Smaller text',s:'In a terminal window the terminals\' text, anywhere else Nova\'s'},
  {id:'app.size0',k:['Ctrl','0'],d:'Default text size (16px)',s:'For the terminals or for Nova, the same way'},
  {id:'app.wheelsize',k:['Ctrl',KM('Scroll')],d:'Larger or smaller text of what is under the pointer'},
  {id:'app.escape',k:['Esc'],d:'Close the open menu, popover, peek, Settings, the Control center, the Machine dropdown or the usage card',s:'Also the sidebar\'s folder filter, a problem card, the Captain\'s log, a Nova AI card, the opened agent of a team (Back to the plan), its Status while the keys are in it and the popup when a team\'s goal is met (Back to the orchestrator)'},
  {id:'app.menu-keys',k:['↑','|','↓'],d:'Move through an open menu'},
  {id:'app.sections',k:['↑','|','↓'],d:'Previous or next section',s:'In the list of sections of Settings or the Control center, while it has the keys'},
  {id:'app.dialog',k:['Enter'],d:'Answer a question with its highlighted button',s:'Esc cancels. A held key never answers the next question'},
  {id:'clone.next',k:['Enter'],d:'Next step in Clone a repository',s:'Next, then Clone, then Open Claude here. A button that has the keys answers instead'},
  {id:'clone.close',k:['Esc'],d:'Close Clone a repository',s:'While it clones: Do it in background, never Cancel'},
  {id:'app.submenu',k:['→'],d:'Open the sub-menu of the highlighted menu item',s:'In an open menu, on an item with a sub-menu (Switch branch, Merge into). Esc closes the sub-menu'},
  {id:'app.tour',k:['←','|','→'],d:'Previous or next step of the welcome tour',s:'While the tour is open. Esc ends it'},
  {id:'app.fullscreen',k:['F11'],d:'Full screen on or off',s:'Anywhere, terminals included (a program inside a terminal never gets F11). The top bar comes back while the pointer rests at the top edge. Esc does not leave full screen'},
  {id:'app.keytips',k:['Ctrl'],d:'Hold to show every button\'s key',s:'Hold Ctrl alone for half a second; let go and they hide. Settings > Shortcuts turns it off'},
  {id:'app.reload',k:['F5','|','Ctrl','R'],x:['Ctrl+Shift+KeyR','Ctrl+F5','Shift+F5'],d:'Reload is turned off',s:'So no shell or unsaved edit is lost. In a terminal, Ctrl+R still goes to the shell',app:true}]},
 {area:'Windows',c:'#BF5AF2',items:[
  {id:'win.new',def:'Ctrl+Shift+KeyT',d:'New terminal in the sidebar folder',s:'With the default shell. Works from inside a terminal too'},
  {id:'win.claude',def:'Ctrl+Shift+KeyA',d:'New agent window in the sidebar folder',s:'The agent that opens first in Settings > Agents. Works from inside a terminal too'},
  {id:'win.close',def:'Ctrl+Shift+KeyX',d:'Close the front window',s:'Asks first for a Claude window, a running command or unsaved changes'},
  {id:'win.fold',def:'Ctrl+Shift+KeyH',d:'Fold the front window, again to unfold it'},
  {id:'win.minimize',def:'Ctrl+Shift+KeyD',d:'Minimize the front window to the bar',s:'Like its orange light. Its button in the bar brings it back, and so do the window keys'},
  {id:'win.max',def:'Ctrl+Shift+Enter',d:'Fill the board with the front window, again to restore it'},
  {id:'win.next',def:'Ctrl+Tab',d:'Next window',s:'In the bar\'s order, open files last. Works from inside a terminal and the editor too'},
  {id:'win.prev',def:'Ctrl+Shift+Tab',d:'Previous window'},
  {id:'win.jump',def:'Ctrl+Shift+Digit',d:'Window 1 to 9',s:'In the bar\'s order, open files last'},
  {id:'win.grid',def:'Ctrl+Shift+F1',d:'Arrange: grid'},
  {id:'win.cols',def:'Ctrl+Shift+F2',d:'Arrange: side by side'},
  {id:'win.rows',def:'Ctrl+Shift+F3',d:'Arrange: stacked'},
  {id:'win.cascade',def:'Ctrl+Shift+F4',d:'Arrange: cascade'},
  {id:'win.focus',def:'Ctrl+Shift+F5',d:'Arrange: focus the front window',s:'Big on the left, the others in a column beside it'},
  {id:'win.free',def:'Ctrl+Shift+F8',d:'Arrange: free, windows stay where they are',s:'Turns the layout off'},
  {id:'win.foldall',def:'Ctrl+Shift+F6',d:'Fold all windows, again to unfold them',s:'Works from a terminal too'},
  {id:'win.git',def:'Ctrl+Shift+KeyK',d:'Open the front window\'s git menu',s:'Pull, push, fetch, switch branch and merge. Works from a terminal too'},
  {id:'win.mockups',def:'Ctrl+Shift+KeyO',d:'Open this project\'s mockups',s:'The front window\'s project, in a preview window. Works from a terminal too'},
  {id:'win.talk',def:'Ctrl+Shift+KeyU',d:'Talk to Claude in the front window',s:'Starts dictation, again to send it. Works from a terminal too',app:true},
  {id:'win.board-dbl',k:[KM('Double-click')],d:'On the board: a new agent window right there',s:'In the sidebar folder'},
  {id:'win.board-menu',k:[KM('Right-click')],d:'On the board: Claude, or pick a shell, right there'},
  {id:'win.fill',k:[KM('Double-click')],d:'On a title bar: fill the board, again to restore'},
  {id:'lay.line',k:['←','|','→','|','↑','|','↓'],d:'Move the focused line between two windows',s:'While a layout is on. Double-click a line to even the two sides'},
  {id:'lay.cancel',k:['Esc'],d:'Put a dragged window back',s:'While you drag it in a layout'},
  {id:'win.layouts',k:[KM('Right-click')],d:'On the bar: show, minimize, fold or close windows, and layouts',s:'Grid, side by side, stacked, cascade, focus'}]},
 {area:'Terminal',c:'#30D158',items:[
  {id:'term.copy',k:['Ctrl','Shift','C'],d:'Copy the selected text',s:'Ctrl+C copies too while text is selected'},
  {id:'term.paste',k:['Ctrl','V'],x:['Ctrl+Shift+KeyV'],d:'Paste',s:'PowerShell and cmd paste the clipboard (bash takes Ctrl+V as: type the next key as is). In the Nova app, files on the clipboard paste as their quoted paths'},
  {id:'term.ctrlc',k:['Ctrl','C'],d:'Goes to the shell',s:'Stops the running command'},
  {id:'term.undo',k:['Ctrl','/'],d:'Goes to the shell as Ctrl+_',s:'Undo in bash'},
  {id:'term.scroll',k:['Shift','PageUp','|','PageDown'],x:['Shift+PageDown'],d:'Scroll the terminal up or down a page',s:'Its scrollbar shows while it scrolls'},
  {id:'term.find',k:['Ctrl','F'],d:"Find in the terminal's output",s:'Opens the find strip at the bottom of the terminal; its search icon in the title bar does too. A full-screen program (vim, less) still gets Ctrl+F'},
  {id:'tf.next',k:['Enter'],d:'Next match in the find strip'},
  {id:'tf.prev',k:['Shift','Enter'],d:'Previous match in the find strip'},
  {id:'tf.case',k:['Alt','C'],d:'Match case on or off in the find strip'},
  {id:'tf.regex',k:['Alt','R'],d:'Regular expression on or off in the find strip'},
  {id:'tf.err-next',k:['F8'],d:'Next error line in the find strip',s:'Error lines show as red ticks by the scrollbar'},
  {id:'tf.err-prev',k:['Shift','F8'],d:'Previous error line in the find strip'},
  {id:'tf.close',k:['Esc'],d:'Close the find strip',s:'The terminal gets the keys back'},
  {id:'term.send',k:[KM('Click')],d:'Send output to Claude, in the find strip',s:'Pastes the output since your last Enter into the project\'s Claude window, without pressing Enter. Never while Claude asks you something'},
  {id:'term.copy-output',k:[KM('Click')],d:'Copy output, in the find strip',s:'The output since your last Enter, with the command and project, as Send gives it'},
  {id:'term.rclick',k:[KM('Right-click')],d:'In a terminal: copy the selected text, or paste when nothing is selected',s:'A program that reads the mouse (Claude Code\'s full-screen view) gets the click itself'}]},
 {area:'Files',c:'#FF9F0A',items:[
  {id:'file.save',k:['Ctrl','S'],d:'Save the file',s:'In the editor, in a peek or a file window'},
  {id:'file.tab',k:['Tab'],d:'Indent by two spaces in the editor'},
  {id:'file.inspector',k:['Ctrl','I'],d:'Show or hide the Inspector',s:'PDF, Word, HTML, CSV and Excel previews'},
  {id:'file.find',k:['Ctrl','F'],d:'Search a PDF'},
  {id:'file.next',k:['Enter','|','Shift','Enter'],d:'In a PDF search: next or previous match'},
  {id:'file.clear',k:['Esc'],d:'In a preview\'s search or filter field: clear it'},
  {id:'file.view',k:['Alt','1','|','2','|','3'],x:['Alt+Digit2','Alt+Digit3'],d:'Preview, Edit or Diff tab',s:'In a peek or a file window; a tab the file does not have does nothing. Not inside a terminal'},
  {id:'file.wrap',k:['Alt','Z'],d:'Word wrap on or off',s:'In the editor of a peek or a file window; one choice for all files. Not inside a terminal'},
  {id:'file.pin',k:['Ctrl','Enter'],d:'Pin the peek as a window',s:'In a peek, from the sidebar or from search (its Pin to board button). In the search results, see Search'},
  {id:'file.app',k:['Ctrl','O'],d:'Open the file in its app',s:'In a peek or a file window. Not inside a terminal',app:true},
  {id:'file.peek',k:[KM('Click')],d:'On a file: peek it'},
  {id:'file.window',k:[KM('Double-click')],d:'On a file: open it as a window'},
  {id:'file.fit',k:[KM('Double-click')],d:'On a table\'s column edge: fit the column'},
  {id:'file.page',k:['Enter'],d:'In a PDF\'s page number: go to that page',s:'Esc leaves the field'},
  {id:'file.zoom',k:['+','|','-'],d:'Zoom a picture in or out',s:'In a picture preview, while it has the keys. = zooms in too'},
  {id:'file.zoomfit',k:['F','|','0'],d:'Fit the picture to the window'},
  {id:'file.zoom1',k:['A','|','1'],d:'Show the picture at its actual size (100%)'},
  {id:'file.pan',k:['←','|','→','|','↑','|','↓'],d:'Move around a zoomed picture'},
  {id:'file.play',k:['Space','|','K'],d:'Play or pause',s:'While a video or audio preview is in front'},
  {id:'file.seek',k:['←','|','→'],d:'Back or forward 5 seconds',s:'In a video or audio preview. On the timeline or the waveform, a step of up to 5 seconds'},
  {id:'file.ends',k:['Home','|','End'],d:'To the start or the end',s:'On a video\'s timeline or an audio waveform'},
  {id:'file.frame',k:[',','|','.'],d:'One frame back or forward',s:'While a video or audio preview is in front. In audio a tenth of a second'},
  {id:'file.loop',k:['L'],d:'Loop on or off',s:'While a video or audio preview is in front'},
  {id:'file.mute',k:['M'],d:'Sound on or off',s:'While a video or audio preview is in front'}]},
 {area:'Search',c:'#66D4CF',items:[
  {id:'search.names',k:['Shift','Shift'],d:'Search file names',s:'Two quick taps, no other key between them. Not inside a terminal, the editor or a text field unless Settings > Terminals allows it'},
  {id:'search.content',k:['Ctrl','Shift','F'],d:'Search in files',s:'Works from a terminal too. Again or Esc closes it'},
  {id:'search.mode',k:['Tab','|','/'],d:'Switch between file names and search in files',s:'Or start with / or #'},
  {id:'search.move',k:['↑','|','↓'],d:'Move through the results'},
  {id:'search.peek',k:['Enter'],d:'Peek the file',s:'At the line, with the match marked, for a match in a file; in the Replace field, Review'},
  {id:'search.pin',k:['Ctrl','Enter'],d:'Pin the highlighted result as a window',s:'In the search box, on the results. In a peek, see Files'},
  {id:'search.at',k:['@'],d:'In a Claude window, at the start of a word: pick a file to add to the prompt',s:'Enter adds it, Ctrl+Enter adds it and stays open. Space or Esc types the @ as written, Backspace in an empty box cancels'},
  {id:'search.toggles',k:['Alt','C'],x:['Alt+KeyW','Alt+KeyR'],d:'Match case',s:'Alt+W whole word, Alt+R regular expression'},
  {id:'search.next',k:['Enter','|','Shift','Enter'],d:'In a peek opened from a match: next or previous matching line'},
  {id:'search.folder',k:[KM('Right-click')],d:'On a folder: Search in this folder'},
  {id:'search.close',k:['Esc'],d:'Close the search',s:'In a replace review, back to the matches first'}]},
 {area:'Sidebar',c:'#64D2FF',items:[
  {id:'side.move',k:['↑','|','↓'],d:'Move and select',s:'Home and End jump to the ends'},
  {id:'side.extend',k:['Shift','↑'],x:['Shift+ArrowDown'],d:'Extend the selection',s:'Shift+↓ too'},
  {id:'side.focus',k:['Ctrl','↑'],x:['Ctrl+ArrowDown'],d:'Move the focus only',s:'Ctrl+↓ too'},
  {id:'side.all',k:['Ctrl','A'],d:'Select everything in the folder'},
  {id:'side.toggle',k:['Ctrl',KM('Click')],d:'Add or remove one item'},
  {id:'side.range',k:['Shift',KM('Click')],d:'Select a range'},
  {id:'side.open',k:['Enter','|','Space'],d:'Open or close a folder, peek a file'},
  {id:'side.fold',k:['←','|','→'],d:'On a group of projects: fold or unfold it',s:'Enter, Space or a click toggle it too'},
  {id:'side.back',k:['Backspace','|','Alt','←','|',KM('Mouse back')],d:'Back to the projects',s:'With the keys or the pointer in the sidebar. The mouse\'s back button never leaves Nova\'s page'},
  {id:'side.forward',k:['Alt','→','|',KM('Mouse forward')],d:'Forward: into the project you left',s:'With the keys or the pointer in the sidebar'},
  {id:'side.rename',k:['F2'],d:'Rename',s:'Enter keeps the new name, Esc the old one',app:true},
  {id:'side.copy',k:['Ctrl','C'],d:'Copy the selection',s:'Paste it in Explorer too',app:true},
  {id:'side.cut',k:['Ctrl','X'],d:'Cut the selection',app:true},
  {id:'side.paste',k:['Ctrl','V'],d:'Paste into the highlighted folder',app:true},
  {id:'side.newdir',k:['Ctrl','Shift','N'],d:'New folder in the highlighted folder',app:true},
  {id:'side.clone',k:['Ctrl','Shift','I'],d:'Clone a repository into the highlighted folder',s:'Opens the clone dialog; a highlighted git project stands for the folder it sits in',app:true},
  {id:'side.delete',k:['Delete'],d:'Move to the Recycle Bin',s:'Asks first',app:true},
  {id:'side.purge',k:['Shift','Delete'],d:'Delete permanently',s:'Asks first',app:true},
  {id:'side.drag',k:[KM('Drag')],d:'Onto a folder: move it there',s:'Onto a terminal: type the path. Onto the board: open it'},
  {id:'side.dragcopy',k:['Ctrl',KM('Drag')],d:'Onto a folder: copy instead of move'},
  {id:'side.edge',k:[KM('Double-click')],d:'On the sidebar edge: reset its width'},
  {id:'side.root',k:['Enter'],d:'In the folder field at the top: show that folder in the sidebar'},
  {id:'side.focus-list',def:'Ctrl+Shift+KeyE',d:'Move the keys into the sidebar file list',s:'Unfolds the sidebar first. Works from a terminal too'}]},
 {area:'Claude list',c:'#D97757',items:[
  {id:'claude.move',k:['↑','|','↓'],d:'Move through sessions and folders'},
  {id:'claude.open',k:['Enter'],d:'Open the highlighted one',s:'A session resumes in a new Claude window'},
  {id:'claude.close',k:['Esc'],d:'Close the list'},
  {id:'claude.drop',k:[KM('Drag')],d:'A folder onto "Drop a folder for Claude": start Claude there'},
  {id:'claude.list',def:'Ctrl+Shift+KeyL',d:'Open the recent sessions and teams',s:'Again or Esc closes the list. Works from a terminal too'}]},
 {area:'Browser',c:'#5E9BFF',items:[
  {id:'br.toggle',def:'Ctrl+Shift+F7',d:'Show or hide the browser',s:'The panel at the right. The globe in the top bar does the same. Works from a terminal too'},
  {id:'br.address',k:['Ctrl','L'],d:'Go to the address field',s:'While the browser has the keys, as every key in this group'},
  {id:'br.new',k:['Ctrl','T'],d:'New tab'},
  {id:'br.close',k:['Ctrl','W'],d:'Close the tab'},
  {id:'br.reload',k:['F5'],d:'Reload the page'},
  {id:'br.nav',k:['Alt','←','|','→'],x:['Alt+ArrowRight'],d:'Back or forward'},
  {id:'br.go',k:['Enter'],d:'In the address field: go there, or search',s:'Esc puts back the address shown'},
  {id:'br.width',k:['←','|','→'],d:'On the browser\'s edge: wider or narrower',s:'Or drag it. A double-click makes it half'},
  {id:'br.note',k:['Enter'],d:'In Point\'s note: send it',s:'Shift+Enter is a new line. Esc puts Point away'}]},
 {area:'Agents',c:'#FFC53D',items:[
  {id:'agent.panel',k:['Ctrl','.'],d:'Show or hide the cockpit',s:'Needs you, Running and Ship. Works inside terminals too'},
  {id:'agent.next',k:['Ctrl','J'],d:'Next window that needs you',s:'Not inside a terminal, where Ctrl+J is a new line. The Needs you pill does the same'},
  {id:'agent.next-term',k:['Ctrl','Shift','J'],d:'Next window that needs you, from inside a terminal too',app:true},
  {id:'agent.inbox',def:'Ctrl+Shift+Period',d:'Go to the Needs you list',s:'Shows the cockpit at its Needs you tab. Works from inside a terminal too'},
  {id:'agent.servers',def:'Ctrl+Shift+KeyP',d:'Show the dev servers',s:'Shows the cockpit at its Servers tab. Works from a terminal too'},
  {id:'ship.open',def:'Ctrl+Shift+KeyS',d:'Open Ship',s:'Push each project by its convention. Works from a terminal too'},
  {id:'agent.tabs',k:['←','|','→'],d:'Previous or next cockpit tab',s:'While a tab of the cockpit has the keys'},
  {id:'prev.reload',k:['F5'],d:'Reload the page in the preview window',s:'Only the preview window has the keys, not inside the page itself; Nova itself never reloads'},
  {id:'prev.nav',k:['Alt','←','|','→'],x:['Alt+ArrowRight'],d:'Back or forward in the preview window',s:'Only while the preview window has the keys, not inside the page itself'},
  {id:'prev.address',k:['Enter'],d:'In the preview window\'s address: go there',s:'Esc puts back the address shown'},
  {id:'agent.answer',k:[KM('Click')],d:'An answer in a waiting window\'s tray or the cockpit: types it into that Claude',s:'Nova never answers on its own'},
  {id:'agent.send',k:['Enter'],d:'In a waiting window\'s tray, in the note or a typed answer: send it',s:'Like its Send button. Also in an answer to a question of a team, where Esc puts the field away. In the wish for a mockup it only goes to the Use button, and Shift+Enter asks for another round'}]}];
/* the shortcuts that work here (the app-only ones need the Nova desktop app) */
const keysHere=g=>g.items.filter(it=>!it.app||IN_TAURI);
const keyText=k=>k.filter(x=>x!=='|').map(x=>typeof x==='object'?x.m:x).join('+');
function capsHTML(k){return '<span class="keys">'+k.map((x,i)=>x==='|'?'<span class="or">or</span>':
  (i&&k[i-1]!=='|'?'<span class="plus">+</span>':'')+(typeof x==='object'?`<kbd class="mouse">${esc(x.m)}</kbd>`:`<kbd>${esc(x)}</kbd>`)).join('')+'</span>';}
function hlText(text,q){const t=esc(text);if(!q)return t;const i=text.toLowerCase().indexOf(q);if(i<0)return t;
  return esc(text.slice(0,i))+'<mark>'+esc(text.slice(i,i+q.length))+'</mark>'+esc(text.slice(i+q.length));}
/* ---- changing shortcuts ----
   A shortcut with a def can be changed in Settings > Shortcuts: a click on its keys records a new
   combo (Escape cancels, Backspace goes back to the default). A combo is text, the modifiers then the key's
   position (e.code), so it holds on every layout (the Hebrew one too): "Ctrl+Shift+KeyA"; "Ctrl+Shift+Digit"
   stands for the digits 1 to 9. Only changed ones are kept (canvas-terminal-keys), and every handler reads its
   combo from here (hkGet), so the table stays the one source. A combo another shortcut uses is refused; one a
   terminal needs (shells read Ctrl+letters, Alt+letters and more) is kept with a warning, and while a terminal
   has the focus that key stays the shell's. Never Ctrl+Alt (AltGr types letters) or the Windows key. */
const HK_KEY='canvas-terminal-keys';
const HK_SYM={Period:'.',Comma:',',Slash:'/',BracketLeft:'[',BracketRight:']',Minus:'-',Equal:'=',Semicolon:';',Quote:"'",Backslash:'\\',Backquote:'`',
  Escape:'Esc',ArrowUp:'↑',ArrowDown:'↓',ArrowLeft:'←',ArrowRight:'→',Digit:'1-9'};
const HK_SYM_R=Object.fromEntries(Object.entries(HK_SYM).map(([c,l])=>[l,c]));
const HK_FROMKEY={'.':'Period',',':'Comma','/':'Slash','[':'BracketLeft',']':'BracketRight','-':'Minus','=':'Equal',';':'Semicolon',"'":'Quote','\\':'Backslash','`':'Backquote',' ':'Space'};
const hkLabel=c=>/^Key[A-Z]$/.test(c)?c.slice(3):/^Digit\d$/.test(c)?c.slice(5):HK_SYM[c]||c;
const hkCodeOf=l=>/^[A-Z]$/.test(l)?'Key'+l:/^\d$/.test(l)?'Digit'+l:HK_SYM_R[l]||l;
const hkParse=c=>{const p=c.split('+');return{ctrl:p.includes('Ctrl'),alt:p.includes('Alt'),shift:p.includes('Shift'),meta:p.includes('Meta'),code:p[p.length-1]};};
const hkCombo=(m,code)=>[m.ctrl&&'Ctrl',m.alt&&'Alt',m.shift&&'Shift',m.meta&&'Meta',code].filter(Boolean).join('+');
const hkCaps=c=>{const m=hkParse(c);return [m.ctrl&&'Ctrl',m.alt&&'Alt',m.shift&&'Shift',m.meta&&'Win',hkLabel(m.code)].filter(Boolean);};
const hkName=c=>keyText(hkCaps(c));
/* the key's position; events without one (some synthetic ones) fall back to the character */
function hkCode(e){let c=e.code;
  if(!c||c==='Unidentified'){const k=e.key||'';c=/^[a-z]$/i.test(k)?'Key'+k.toUpperCase():/^\d$/.test(k)?'Digit'+k:HK_FROMKEY[k]||k;}
  return c==='NumpadEnter'?'Enter':c;}
const hkOfEvent=e=>hkCombo({ctrl:e.ctrlKey,alt:e.altKey,shift:e.shiftKey,meta:e.metaKey},hkCode(e));
const hkDigits=c=>c.endsWith('Digit')?[1,2,3,4,5,6,7,8,9].map(n=>c+n):[c];
const hkItem=id=>{for(const g of KEYS)for(const it of g.items)if(it.id===id)return it;return null;};
/* the changed ones as kept, without anything that is no longer a changeable shortcut */
let HKB={};
const hkGet=id=>HKB[id]||hkItem(id).def;
/* a stored combo must read back exactly: known modifiers once each, in order, then a known key (Window 1 to 9: "Digit") */
const HK_CODE=/^(Key[A-Z]|Digit[0-9]|F([1-9]|1[0-2])|Period|Comma|Slash|BracketLeft|BracketRight|Minus|Equal|Semicolon|Quote|Backslash|Backquote|Space|Enter|Tab|Backspace|Delete|Insert|Home|End|PageUp|PageDown|Arrow(Up|Down|Left|Right))$/;
function hkWellFormed(id,c){
  if(typeof c!=='string'||c.length>40)return false;
  const p=c.split('+'),code=p.pop();
  if(p.some(x=>!['Ctrl','Alt','Shift','Meta'].includes(x))||new Set(p).size!==p.length)return false;
  if(hkCombo({ctrl:p.includes('Ctrl'),alt:p.includes('Alt'),shift:p.includes('Shift'),meta:p.includes('Meta')},code)!==c)return false;
  return id==='win.jump'?code==='Digit':HK_CODE.test(code);
}
/* the kept combos, each well formed and then checked as if it were recorded now (hkCheck): one another shortcut
   takes, a duplicate (the first one goes), a reserved or a Ctrl+Alt one is dropped, and the store is cleaned up */
function hkLoad(){
  const v=store.get(HK_KEY);HKB={};let taken=0;
  if(v&&typeof v==='object'&&!Array.isArray(v))for(const [id,c] of Object.entries(v))if(hkItem(id)?.def&&c!==hkItem(id).def&&hkWellFormed(id,c))HKB[id]=c;
  for(let again=true,i=0;again&&i<20;i++){again=false;for(const id of Object.keys(HKB))if(hkCheck(id,HKB[id]).err){
    /* taken by one of Nova's own keys (a fixed one, or another shortcut's default: keys added in an update), not by another changed one */
    if(hkNovaTakes(id,HKB[id]))taken++;
    delete HKB[id];again=true;}}
  if(JSON.stringify(v??{})!==JSON.stringify(HKB)){if(v!=null)log.warn('keys','dropped stored shortcuts that cannot be used',{kept:Object.keys(HKB).length,taken});hkStore();}
  HK_RESET=taken>0;
}
/* set at start when a changed shortcut was reset because Nova's own keys now use its combo: one toast once Nova is up (hkResetNote) */
let HK_RESET=false;
function hkNovaTakes(id,c){const save=HKB;HKB={[id]:c};try{return /is taken/.test(hkCheck(id,c).err||'');}finally{HKB=save;}}
function hkResetNote(){if(!HK_RESET)return;HK_RESET=false;
  setTimeout(()=>toast('Some of your shortcuts now belong to new Nova keys and were reset. See Settings > Shortcuts.',7000),900);}
/* false when the browser would not keep it (storage blocked or full) */
function hkStore(){try{localStorage.setItem(HK_KEY,JSON.stringify(HKB));return true;}catch{return false;}}
/* the combos of a shortcut that cannot be changed, read from its keys */
function hkFixed(it){
  const out=[...(it.x||[])];let cur=[];
  for(const x of [...it.k,'|']){
    if(x!=='|'){cur.push(x);continue;}
    const key=cur[cur.length-1];
    if(cur.length&&!cur.some(y=>typeof y==='object')&&!['Ctrl','Shift','Alt'].includes(key))
      out.push(hkCombo({ctrl:cur.includes('Ctrl'),alt:cur.includes('Alt'),shift:cur.slice(0,-1).includes('Shift')},hkCodeOf(key)));
    cur=[];}
  return out;}
/* why a terminal needs this combo ('' when it does not). In xterm 6, Ctrl+Shift+letters, digits, brackets and
   period send nothing; Ctrl+Shift+2 sends Ctrl+@ (Ctrl+Space sends it too), Ctrl+Shift+Enter a plain Enter, and
   Ctrl+Shift+F keys their modifier sequences (ESC [1;6P and the like), which shells and Claude Code ignore */
function hkTermNeeds(c){
  const m=hkParse(c),k=m.code,fk=/^F\d+$/.test(k);
  /* Ctrl+Tab and Ctrl+Shift+Tab: xterm sends a plain Tab or Shift+Tab for them, which those keys still send */
  if(k==='Tab'&&m.ctrl&&!m.alt)return '';
  if(m.alt&&!m.ctrl)return 'readline and PowerShell use Alt keys (Alt+B, Alt+F, Alt+1 and more)';
  if(m.ctrl&&!m.shift&&!fk)return 'shells read Ctrl keys (Ctrl+A to Ctrl+Z, Ctrl+arrows and more)';
  if(fk&&!m.ctrl)return 'full-screen programs such as mc and htop use F keys';
  if(m.ctrl&&m.shift){
    if(k==='Minus')return 'it is Ctrl+_, undo in bash';
    if(/^Arrow|^(Home|End|PageUp|PageDown)$/.test(k))return 'PowerShell selects text with it';}
  return '';
}
/* the editor's and text fields' own keys: never a Nova shortcut */
const HK_EDIT={'Ctrl+KeyZ':'undo','Ctrl+KeyY':'redo','Ctrl+Shift+KeyZ':'redo','Ctrl+KeyX':'cut','Ctrl+KeyC':'copy','Ctrl+KeyV':'paste','Ctrl+KeyA':'select all'};
/* can shortcut id take combo c? {err} refuses it, {warn} keeps it with a note */
function hkCheck(id,c){
  const m=hkParse(c),fk=/^F([1-9]|1[0-2])$/.test(m.code);
  if(m.meta)return{err:'The Windows key belongs to Windows. Pick keys without it'};
  if(m.ctrl&&m.alt)return{err:'Ctrl+Alt is AltGr on many layouts, where it types letters, so Nova never uses it'};
  if(!m.ctrl&&!m.alt&&!fk)return{err:'Add Ctrl or Alt: without them '+hkName(c)+' types'};
  if(['Alt+F4','Alt+Space','Alt+Tab','Alt+Escape','Ctrl+Escape','Ctrl+Shift+Escape'].includes(c))return{err:hkName(c)+' belongs to Windows'};
  if(m.code==='Escape')return{err:'Esc closes things in Nova. Pick other keys'};
  const mine=hkDigits(c);
  for(const x of mine)if(HK_EDIT[x])return{err:hkName(x)+' is '+HK_EDIT[x]+' in the editor and text fields. Pick other keys'};
  for(const g of KEYS)for(const it of g.items){if(it.id===id)continue;
    for(const o of it.def?[hkGet(it.id)]:hkFixed(it))for(const x of hkDigits(o))
      if(mine.includes(x))return{err:hkName(x)+' is taken: '+it.d+'. Pick other keys'};}
  for(const x of mine){const w=hkTermNeeds(x);if(w)return{warn:hkName(x)+': '+w+', so inside a terminal it stays the shell\'s'};}
  return{};
}
/* the caps shown for every changeable shortcut follow its combo; so does the + button's tip. HK_BOUND: [id, combo]
   for every one, so a key press only looks at these */
let HK_BOUND=[];
function hkApply(){
  HK_BOUND=[];
  for(const g of KEYS)for(const it of g.items)if(it.def){const c=hkGet(it.id);it.k=hkCaps(c);HK_BOUND.push([it.id,c]);}
  hkHints();if(BR)brKeysNew();
}
/* ---- hints: every control that has a shortcut shows its current keys ----
   A control names its shortcut with data-key="<id>" (data-key-n: the digit of Window 1 to 9) and its own words
   with data-tl ("{k}" marks where the keys go in the sentence, else " (keys)" is added). hkHint writes data-tip
   (the sentence with its keys as text; the tooltip, part 075, draws data-tl with caps) and aria-keyshortcuts from the table, so a changed shortcut shows
   its new keys everywhere: hkApply runs hkHints after every change, and what is built later (windows, the bar,
   menus, the top bar) calls hkHint / hkAttrs / hkSub as it is made. The Settings list's rows (.hk) and the
   cockpit's questions (.ck-ask) also carry a data-key, but no data-tl or data-tip, so they are never touched. */
/* the keys now, as caps: a changeable shortcut's bound combo, else the first way a fixed one is written; none for a mouse action or an unknown id */
function hkKeysOf(id,n){
  const it=hkItem(id);if(!it)return [];
  let k;
  if(it.def)k=hkCaps(hkGet(id));
  else if(n){
    /* a fixed shortcut written "Alt+1 or 2 or 3" (or "Alt+Left or Right"): the n-th way, with the first one's modifiers */
    const gs=[[]];for(const x of it.k){if(x==='|')gs.push([]);else gs[gs.length-1].push(x);}
    const g=gs[n-1];if(!g||g.some(x=>typeof x==='object'))return [];
    return [...gs[0].slice(0,-1),g[g.length-1]];}
  else{k=[];for(const x of it.k){if(x==='|')break;if(typeof x==='object')return [];k.push(x);}}
  return n&&k.length?k.map(x=>x==='1-9'?String(n):x):k;
}
const hkSub=(id,n)=>hkKeysOf(id,n).join('+');
/* the label and its keys: "Close (Ctrl+Shift+X)"; with no label, the shortcut's own description */
function hkTip(id,label,n){
  label=label??hkItem(id)?.d??'';if(!label)return '';
  /* "{k:<id>}": another shortcut's keys in the same sentence (Nova AI's sphere names talk and show or hide) */
  label=label.replace(/\{k:([a-z]+\.[a-z0-9-]+)\}/g,(_,o)=>hkSub(o));
  const k=hkSub(id,n);if(!k)return label;
  return label.includes('{k}')?label.replace('{k}',k):label+' ('+k+')';
}
const HK_ARIA={Ctrl:'Control',Win:'Meta'};
/* aria-keyshortcuts for the keys now ('' for Window 1 to 9 without a digit) */
function hkAria(id,n){const k=hkKeysOf(id,n);return !k.length||k.includes('1-9')?'':k.map(x=>HK_ARIA[x]||HK_SYM_R[x]||x).join('+');}
function hkHint(el){
  const id=el.dataset.key;if(!hkItem(id))return;
  const n=el.dataset.keyN,tl=el.dataset.tl,k=hkSub(id,n);
  if(tl!=null){const t=hkTip(id,tl,n);if(!t)el.removeAttribute('data-tip');else if(el.dataset.tip!==t)el.dataset.tip=t;}
  else if(el.hasAttribute('data-tip')){if(k&&el.dataset.kbd!==k)el.dataset.kbd=k;}
  if(el.getAttribute('aria-hidden')==='true')return;
  const a=hkAria(id,n);
  if(a){if(el.getAttribute('aria-keyshortcuts')!==a)el.setAttribute('aria-keyshortcuts',a);}else if(el.hasAttribute('aria-keyshortcuts'))el.removeAttribute('aria-keyshortcuts');
}
const hkHints=root=>(root||document).querySelectorAll('[data-key][data-tl],[data-key][data-tip]').forEach(hkHint);
/* the same for markup built as text: data-key, data-tl, the tooltip and aria-keyshortcuts, to put inside a tag */
const hkAttrs=(id,label,n)=>{const a=hkAria(id,n);
  return ` data-key="${esc(id)}" data-tl="${esc(label)}"${n?` data-key-n="${n}"`:''} data-tip="${esc(hkTip(id,label,n))}"${a?` aria-keyshortcuts="${esc(a)}"`:''}`;};
function hkSet(id,c){if(!c||c===hkItem(id).def)delete HKB[id];else HKB[id]=c;hkSaved();hkApply();}
const hkSaved=()=>{if(!hkStore())toast('Could not keep the shortcuts: they last until Nova restarts');};
hkLoad();hkApply();
/* the rows grouped by area; the search matches words, keys ("ctrl+s") and the area. A changeable shortcut's
   keys are a button: a click records new ones (PF.rec), and PF.msg says what became of them */
/* whether a shortcut has every word of q, in any order (Settings' own search counts with it too) */
const keyFits=(it,g,q)=>{const t=(it.d+' '+(it.s||'')+' '+keyText(it.k)+' '+g.area).toLowerCase();return q.toLowerCase().split(/\s+/).every(w=>t.includes(w));};
function keysHTML(q){
  q=(q||'').trim().toLowerCase();let out='',n=0;
  const caps=it=>{if(!it.def)return capsHTML(it.k);const rec=PF.rec===it.id;
    return `<button class="hk-k${rec?' rec':''}${HKB[it.id]?' mod':''}" data-rb="${it.id}" aria-pressed="${rec}" aria-label="${esc((rec?'Recording keys for ':'Change the keys for ')+it.d+', now '+keyText(it.k))}">`+
      (rec?'<span class="keys"><kbd class="rec">Press keys</kbd></span>':capsHTML(it.k))+'</button>';};
  const note=it=>{const m=PF.msg?.id===it.id?PF.msg:null;
    return m?`<small class="hk-msg ${m.c}" role="status">${esc(m.t)}</small>`:PF.rec===it.id?'<small class="hk-msg">Press the new keys. Esc cancels, Backspace goes back to the default</small>':'';};
  for(const g of KEYS){
    const rows=keysHere(g).filter(it=>!q||keyFits(it,g,q));
    if(!rows.length)continue;n+=rows.length;
    out+=`<div class="hk-area" style="--c:${g.c}"><i></i>${esc(g.area)}</div>`+rows.map(it=>
      `<div class="hk" data-key="${it.id}"><div class="d">${hlText(it.d,q)}${it.s?`<small>${hlText(it.s,q)}</small>`:''}${note(it)}</div>${caps(it)}</div>`).join('');
  }
  return n?out:`<div class="pf-empty">No shortcut matches "${esc(q)}"</div>`;
}
/* the list again after a change, keeping the search; the button being changed keeps the focus */
function hkPaint(){
  if(!PF.el||PF.cur!=='keys')return;
  PF.el.querySelector('.pf-keys').innerHTML=keysHTML(PF.el.querySelector('[data-keyq]').value);
  const r=PF.el.querySelector('[data-act=keys-reset]');if(r)r.disabled=!Object.keys(HKB).length;
  const id=PF.rec||PF.msg?.id;if(id)PF.el.querySelector(`[data-rb="${id}"]`)?.focus({preventScroll:true});
}
/* a key while recording: modifiers alone wait, Escape cancels, Backspace resets, anything else is checked */
function hkRecKey(e){
  e.preventDefault();e.stopPropagation();
  if(e.repeat||['Control','Shift','Alt','Meta','AltGraph','OS','CapsLock','NumLock'].includes(e.key))return true;
  const id=PF.rec,plain=!e.ctrlKey&&!e.altKey&&!e.shiftKey&&!e.metaKey;
  if(plain&&e.key==='Escape'){PF.rec=null;PF.msg=null;hkPaint();return true;}
  if(plain&&e.key==='Backspace'){hkSet(id,null);PF.rec=null;PF.msg={id,c:'ok',t:'Back to the default, '+hkName(hkGet(id))};hkPaint();return true;}
  let c=hkOfEvent(e);
  if(id==='win.jump'){const d=/^(.*)Digit[1-9]$/.exec(c);if(!d){PF.msg={id,c:'err',t:'Hold the keys with a digit from 1 to 9'};hkPaint();return true;}c=d[1]+'Digit';}
  const r=hkCheck(id,c);
  if(r.err){PF.msg={id,c:'err',t:r.err};hkPaint();return true;}
  hkSet(id,c);PF.rec=null;PF.msg=r.warn?{id,c:'warn',t:'Saved. '+r.warn}:null;hkPaint();
  log.info('keys','shortcut changed',{id,keys:hkName(c)});
  return true;
}

