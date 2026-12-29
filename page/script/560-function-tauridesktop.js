function tauriDesktop(){
  const {invoke,Channel}=window.__TAURI__.core;
  /* Rust errors arrive as strings; Nova reads e.message, as with the Claude API */
  const call=(cmd,args)=>invoke(cmd,args).catch(e=>{throw e instanceof Error?e:new Error(String(e));});
  const ok=()=>Promise.resolve();
  /* cached once it has answered; a failed call is tried again next time */
  let osInfo=null;const osp=()=>osInfo??=call('nova_os').catch(e=>{osInfo=null;throw e;});
  /* terminals still running; a reload or close of the page ends them (nothing could reach them again) */
  const live=new Set();
  addEventListener('pagehide',()=>{for(const p of live)p.kill();});
  /* One terminal. Keys typed before pty_spawn answers are kept and sent once it does (a new ConPTY
     shell prints nothing until xterm answers its first cursor query, so no input may be lost), and
     events that come before Nova attaches its handlers wait for them, in order. After the shell
     ends, write, resize and kill do nothing (Rust has already forgotten the terminal). */
  function spawn(file,args,{cwd,cols=80,rows=24,env=null}={}){
    let id=null,dead=false,want=null,killWanted=false,ackN=0,ackT=0;const pend=[],queue=[],on={};
    /* flow control: Rust holds a terminal's output while over 512K of it is not yet acknowledged, so a flood waits
       for xterm instead of piling up in the page. What xterm has parsed is acknowledged: at once from 128K, else
       within 250 ms (one call a few times a second, not one per chunk of a quiet log) */
    const ackFlush=()=>{clearTimeout(ackT);ackT=0;if(dead||id==null||!ackN)return;const units=ackN;ackN=0;call('pty_ack',{id,units}).catch(()=>{});};
    const flush=()=>{while(queue.length&&on[queue[0][0]]){const [k,v]=queue.shift();on[k](v);}};
    const emit=(k,v)=>{queue.push([k,v]);flush();};
    const attach=k=>f=>{on[k]=f;flush();};
    const ch=new Channel();
    ch.onmessage=m=>{
      /* Rust sends a batch of output as raw bytes (an ArrayBuffer), xterm decodes the UTF-8;
         exit and error stay JSON. The flow-control unit is a byte (createTerm acks byteLength). */
      if(m instanceof ArrayBuffer)emit('data',new Uint8Array(m));
      else if(m.event==='exit'){dead=true;live.delete(p);emit('exit',{exitCode:m.data.exitCode});}
      /* a problem while the shell runs (Rust could not read, write or resize): logged and shown as the window's
         Problem badge (termProblem); it does not end the window. Only a shell that could not start reaches onError.
         Never written into the terminal: ConPTY owns that screen and its next repaint would erase or garble it. */
      else if(m.event==='error'){log.error('pty','terminal error',{id,reason:m.data.message});emit('problem',m.data.message);}};
    const t0=performance.now();
    call('pty_spawn',{file:file??null,args:args||[],cwd:cwd||'',cols,rows,env,onEvent:ch}).then(n=>{
      id=n;log.debug('pty','spawned',{id,ms:Math.round(performance.now()-t0)});
      if(dead)return;
      if(ackN)ackFlush();
      if(killWanted)return p.kill();
      if(pend.length){const data=pend.join('');pend.length=0;call('pty_write',{id,data}).catch(failed('write'));}
      if(want&&(want[0]!==cols||want[1]!==rows))call('pty_resize',{id,cols:want[0],rows:want[1]}).catch(failed('resize'));
    },e=>{dead=true;live.delete(p);pend.length=0;emit('error',e);});
    /* a call that fails while the shell is alive is an error; once it has ended (Rust says so, or the exit
       event is still on its way) it is expected */
    const failed=what=>e=>{const reason=e?.message??String(e);
      if(dead||/no terminal|has closed/.test(reason))log.debug('pty',what+' after the terminal ended',{id});
      else log.error('pty',what+' failed',{id,reason});};
    const p={
      get pid(){return id;},
      onData:attach('data'),onExit:attach('exit'),onError:attach('error'),onProblem:attach('problem'),
      write(data){if(dead)return ok();if(id==null){pend.push(data);return ok();}return call('pty_write',{id,data}).catch(failed('write'));},
      resize(c,r){if(dead)return ok();if(id==null){want=[c,r];return ok();}return call('pty_resize',{id,cols:c,rows:r}).catch(failed('resize'));},
      kill(){if(dead)return ok();if(id==null){killWanted=true;return ok();}dead=true;live.delete(p);return call('pty_kill',{id}).catch(()=>{});},
      ack(n){if(dead)return;ackN+=n;if(ackN>=131072)ackFlush();else if(!ackT)ackT=setTimeout(ackFlush,250);}};
    live.add(p);return p;
  }
  return{
    fs:{readdir:path=>call('nova_readdir',{path}),stat:path=>call('nova_stat',{path}),kind:path=>call('nova_path_kind',{path}),tail:(dir,tails)=>call('nova_path_tail',{dir,tails}),exists:path=>call('nova_exists',{path}),state:path=>call('nova_path_state',{path}),
      readFile:(path,encoding='utf8')=>call('nova_read_file',{path,encoding}),writeFile:(path,data)=>call('nova_write_file',{path,data})},
    /* cmd.exe itself not starting comes back as code and signal both null (reason in stderr):
       that rejects, like a failed exec in the Claude API; a non-zero code or a timeout resolves */
    childProcess:{exec:async(command,{cwd,timeout}={})=>{
      const r=await call('nova_exec',{command,cwd:cwd??null,timeoutMs:timeout??null});
      if(r.code==null&&r.signal==null)throw new Error(r.stderr||'the command could not start');return r;}},
    pty:{spawn},
    /* Nova's own Rust actions, with no Claude API counterpart: project status and discovery in one call
       each, and the file watcher (each watch_set gets a new channel; Rust drops the old one) */
    nova:{gitStatus:top=>call('git_status',{top}),findRepos:dirs=>call('find_repos',{dirs}),
      /* a clean project's last commit ({hash,subject,when} or null); recent Claude Code sessions and folders */
      lastCommit:top=>call('git_last_commit',{top}),claudeRecent:limit=>call('claude_recent',{limit}),claudeLastTurn:sid=>call('claude_last_turn',{sid}),
      /* a text file and whether it was valid UTF-8 ({text,lossy}) */
      readText:path=>call('nova_read_text',{path}),
      /* the first `max` bytes of a file as an ArrayBuffer (raw, no base64), for the previews */
      readBytes:(path,max)=>call('nova_read_bytes',{path,max}),
      /* an HTML preview page kept for the frame (novapreview://<id>, served with its own CSP), and forgetting it */
      previewPut:(html,scripts,dir,name)=>call('preview_put',{html,scripts,dir:dir??null,name:name??null}),previewDrop:id=>call('preview_drop',{id}),
      /* a token for streaming one video or audio file (http://novamedia.localhost/<id>, ranges), and dropping it */
      mediaOpen:path=>call('media_open',{path}),mediaClose:id=>call('media_close',{id}),
      /* Windows' "Always show scrollbars" accessibility setting (true when it is on) */
      scrollbarsAlways:()=>call('os_scrollbars_always'),
      watchSet:(tops,onChange)=>{const ch=new Channel();ch.onmessage=onChange;return call('watch_set',{tops,onChange:ch});},
      /* Start as administrator: the state at launch, the setting (applies on the next launch), restart, the taskbar title */
      adminState:()=>call('admin_state'),setStartAdmin:on=>call('set_start_admin',{on}),restartApp:()=>call('restart_app'),
      updateCheck:manual=>call('update_check',{manual}),updateDownload:onProgress=>{const ch=new Channel();ch.onmessage=onProgress;return call('update_download',{onProgress:ch});},updateCancel:()=>call('update_cancel'),updateInstall:now=>call('update_install',{now}),updateUnschedule:()=>call('update_unschedule'),changelog:()=>call('changelog'),updateSettings:on=>call('update_settings',{on:on??null}),
      setTitle:title=>window.__TAURI__.window.getCurrentWindow().setTitle(title),
      /* the Windows file clipboard (Explorer's copy and cut) and pasting files into a folder, with progress */
      clipRead:()=>call('clip_read'),clipImage:()=>call('clip_image_save'),remoteStatus:(tops,force)=>call('remote_status',{tops,force}),openWeb:url=>call('open_web',{url}),openLink:(url,quiet)=>call('open_link',{url,quiet:!!quiet}),clipText:()=>call('clip_text'),clipWrite:(paths,cut)=>call('clip_write',{paths,cut}),
      /* sidebar file actions: Recycle Bin, permanent delete, rename (returns the new path), New folder (returns
         its path), and the programs holding files open ([{name,pid}]) */
      recycle:path=>call('fs_recycle',{path}),deletePermanent:path=>call('fs_delete',{path}),
      rename:(path,name)=>call('fs_rename',{path,name}),newFolder:(dir,name)=>call('fs_new_folder',{dir,name:name??null}),newFile:(dir,name,text)=>call('fs_new_file',{dir,name:name??null,text:text??null}),
      lockers:paths=>call('fs_lockers',{paths}),
      transferPlan:(dest,paths)=>call('transfer_plan',{dest,paths}),
      transferRun:(dest,items,cut,onProgress)=>{const ch=new Channel();ch.onmessage=onProgress;return call('transfer_run',{dest,items,cut,onProgress:ch});},
      /* the agent cockpit: Ship's git (no shell, never a force-push), the hook state files and their watcher,
         installing Claude Code hooks (only from Settings, on a click), desktop notifications */
      gitRun:(top,args,timeoutMs)=>call('git_run',{top,args,timeoutMs:timeoutMs??null}),
      agentsInfo:()=>call('agents_info'),agentsStates:()=>call('agents_states'),agentsStatus:()=>call('agents_status'),codexLimits:()=>call('codex_limits'),codexSession:(cwd,since,taken)=>call('codex_session',{cwd,since,taken}),aiAgents:check=>call('ai_agents',{check}),agentsWork:()=>call('agents_work'),agentsClick:(id,session,list)=>call('agents_click',{id,session,list}),autoModels:()=>call('auto_models'),setAutoModels:(models,efforts)=>call('set_auto_models',{models,efforts}),agentsForget:id=>call('agents_forget',{id}),
      agentsWatch:onChange=>{const ch=new Channel();ch.onmessage=onChange;return call('agents_watch',{onChange:ch});},
      hooksPlan:()=>call('hooks_plan'),hooksInstall:()=>call('hooks_install'),hooksAuto:()=>call('hooks_auto'),hooksUninstall:()=>call('hooks_uninstall'),
      /* Nova's two Claude Code mods, auto-model and watch: [{name, state: on|own|off}] */
      /* Codex's own hooks (live status of its windows), and that the first run's setup was opened */
      teamConfig:()=>call('team_config'),teamTake:ids=>call('team_take',{ids}),teamReply:(id,n,text,error,image)=>call('team_reply',{id,n,text,error,image:image??null}),
      /* teamOwn: what the agents' own settings say, read only: claude, its permission mode or '', and codex, whether its sandbox for Windows is on, off or unknown. teamMem gives {free, used}, in bytes: used is what each of these programs takes with all it started, 0 when it ended */
      teamOwn:top=>call('team_own',{top}),teamMem:pids=>call('team_mem',{pids}),
      /* the Status panel of a team (team_status.rs). who: [{id, kind: claude|codex|open, sid}]. teamStatus gives {id, read, at, call, cmd} for each (TMR.status says what they are); teamSummary, where names[i] is the name of who[i], gives {done, now, left, finish}, and its error is one word of TMR.STATUS.why. Nothing in Rust keeps two summaries from running at once: only part 3247 asks for one */
      teamStatus:who=>call('team_status',{who}),teamSummary:(who,names,plan)=>call('team_summary',{who,names,plan}),
      /* a team's worktrees (team_git.rs): teamCan gives {inner}, how many git projects inside this one are left out, and its error says why several builders cannot work here; teamRemove gives {gone,kept,before}: gone is false when work is not merged ('m': not all in the project); kept and before (as in teamResult) are for 'm', and nothing else tells them once it is gone */
      teamCan:top=>call('team_can',{top}),teamSnapshot:top=>call('team_snapshot',{top}),teamAdd:(top,team,name,commit)=>call('team_add',{top,team,name,commit}),teamReady:(top,dir)=>call('team_ready',{top,dir}),teamChanged:(dir,base)=>call('team_changed',{dir,base}),teamRemove:(top,team,name,force=false)=>call('team_remove',{top,team,name,force}),
      /* after a restart: teamLeft gives every worktree that is there, {team,name,dir,top,busy} (top is '' when it leads to no project any more; busy: another Nova works on that team); teamAt says where a team's 'm' is, {head,start,clean,has,put,begun}: clean when nothing there is half done, has when the commit (or '') is in it, put when the project has all of it, begun when it may have a part. teamHold says that the team is at work in this Nova until teamRelease, or false when it is in another one */
      teamLeft:()=>call('team_left'),teamAt:(top,team,commit)=>call('team_at',{top,team,commit}),teamHold:team=>call('team_hold',{team}),teamRelease:team=>call('team_release',{team}),
      /* every mockup (HTML file) in a builder's worktree; and the copies of those in pages in the project's mockups/<folder>: {file, at} for each, at being its path in the project, or '' when it could not be copied. One that is there already with all it can load is not copied again */
      teamMockups:dir=>call('team_mockups',{dir}),teamMockupsCopy:(dir,pages,top,folder)=>call('team_mockups_copy',{dir,pages,top,folder}),
      /* merging in the team's worktree 'm': teamMerge (a builder) and teamAbsorb (what the user changed) give {t:'done',head,files} or {t:'clash',files}; teamSettle gives {head,leftMarkers,missing}, and with leftMarkers nothing was committed; teamUndo gives the head before the last merge or try, and refuses what teamResult already put into the project; teamNext gives the commit the builder starts from now, or null when its work is not merged; teamResult writes into the project: {t:'put',files,failed:[{file,why}],modes,before,kept} or {t:'clash',files,kept,before}, where before is null unless an earlier call wrote only a part; modes are files whose executable bit Windows cannot keep, kept ({file,at}) versions of the user's files that could not get their place back (another program saved at that moment, or something new is there after a result that was cut off) and are in the project under another name. A second call for a team waits for the first, and is an error when another Nova works on the team */
      teamMerge:(top,team,name)=>call('team_merge',{top,team,name}),teamAbsorb:(top,team)=>call('team_absorb',{top,team}),teamSettle:(top,team)=>call('team_settle',{top,team}),teamUndo:(top,team)=>call('team_undo',{top,team}),teamNext:(top,team,name)=>call('team_next',{top,team,name}),teamResult:(top,team)=>call('team_result',{top,team}),
      /* the inner browser (browser.rs): each website in a view of its own, outside Nova's page */
      browserStart:(onEvent,keys)=>{const ch=new Channel();ch.onmessage=onEvent;return call('browser_start',{onEvent:ch,keys});},browserKeys:keys=>call('browser_keys',{keys}),
      browserOpen:url=>call('browser_open',{url:url??null}),browserGo:(id,what,url)=>call('browser_go',{id,what,url:url??null}),browserClose:id=>call('browser_close',{id}),browserPlace:at=>call('browser_place',{at}),
      browserBlur:()=>call('browser_blur'),browserShot:id=>call('browser_shot',{id}),browserPoint:(id,on)=>call('browser_point',{id,on}),browserNode:(id,node)=>call('browser_node',{id,node}),browserAct:(id,ok,act)=>call('browser_act',{id,ok,act}),browserClear:()=>call('browser_clear'),
      codexHooksLook:()=>call('codex_hooks_look'),codexHooksSet:on=>call('codex_hooks_set',{on}),codexModels:()=>call('codex_models'),setCodexModel:(model,effort)=>call('set_codex_model',{model,effort}),
      /* auto-model for Codex (codexauto.rs) */
      codexAutoSet:cfg=>call('codex_auto_set',{cfg}),codexAutoPort:()=>call('codex_auto_port'),codexAutoWindow:(key,window)=>call('codex_auto_window',{key,window}),codexAutoGone:key=>call('codex_auto_gone',{key}),
      setupSeen:()=>call('setup_seen'),
      /* the backup of the Claude Code and Codex setup (agent_backup/, Settings > Backup). part: null is the whole backup; repo:
         null is a new private one; save's anyway is for a click on Save anyway only; plan gives what a restore would change, and restore takes its id (ECHANGED: it is another by
         now); place gives where a file that was left out is, for a name the status has; deleteCopy works only while the backup is off */
      backup:{look:()=>call('agent_backup_look'),set:(part,on)=>call('agent_backup_set',{part,on}),save:anyway=>call('agent_backup_save',{anyway}),
        repos:()=>call('agent_backup_repos'),connect:repo=>call('agent_backup_connect',{repo}),useThisPc:()=>call('agent_backup_use_this_pc'),
        plan:()=>call('agent_backup_restore_plan'),restore:id=>call('agent_backup_restore',{id}),place:rel=>call('agent_backup_place',{rel}),
        deleteCopy:()=>call('agent_backup_delete_copy')},
      modsLook:()=>call('mods_look'),modsInstall:()=>call('mods_install'),modsRemove:()=>call('mods_remove'),
      /* Nova AI's Google AI keys (Settings > Nova AI keys and usage's Google AI keys): the list ([{id,label,last4,missing}]), adding one (the key goes to
         Credential Manager, only its KeyInfo comes back), removing one, a test ({reason,status}) and one place up in the order */
      novaKeys:()=>call('nova_keys'),novaKeyAdd:(label,key)=>call('nova_key_add',{label,key}),novaKeyRemove:id=>call('nova_key_remove',{id}),novaKeyTest:id=>call('nova_key_test',{id}),novaKeySearch:id=>call('nova_key_search',{id}),novaKeyPaste:label=>call('nova_key_paste',{label}),
      novaKeyUp:id=>call('nova_key_up',{id}),
      /* Nova AI's Tavily key for web search (nova.rs): the page gets {has,last4,missing,unreadable,state} only (state: ok|refused|limit|unknown, what the last search said); Paste reads the
         clipboard in Rust; Test answers {reason,status,used,limit} (EBUSY within 10 s of the last). */
      novaSearchKey:()=>call('nova_search_key'),novaSearchKeySave:key=>call('nova_search_key_save',{key}),novaSearchKeyPaste:()=>call('nova_search_key_paste'),
      novaSearchKeyRemove:()=>call('nova_search_key_remove'),novaSearchKeyTest:()=>call('nova_search_key_test'),
      /* Nova AI's web search through Tavily (nova_web.rs): {hits:[{title,uri,snippet,date}],credits} or a fixed code
         (EGROUNDED, ENOKEY, EQUERY, ECAP:minute|day, EUNREAD, EREFUSED, ELIMIT, ERATE, ENET, EFAILED); topic 'news' or general,
         time day|week|month|year */
      novaWebSearch:(query,topic,time)=>call('nova_web_search',{query,topic:topic||null,time:time||null}),
      /* Nova AI's voices ([{id,name,gender,pitch,description}], Google's or the built-in 30) and its voice and personality
         ({voice,persona,humor,custom}, in Nova's settings file; Settings > Nova AI) */
      novaVoices:()=>call('nova_voices'),novaPrefsGet:()=>call('nova_prefs_get'),novaPrefsSet:prefs=>call('nova_prefs_set',{prefs}),
      /* Nova AI's voice (phase 2): a session whose events come over a Channel ({t:'mic'|'state'|'level'|'heard'|'said'|
         'notice'|'ended', ...}; mic on is first, ended always last; errors EBUSY, ENOKEY, ENOMIC), ending it (true when
         something ran), the audio devices ({inputs, outputs} by name) and a sample (kind 'voice' or 'hear', lang 'en'
         or 'he', Settings' draft prefs; {t:'playing', ms, dur_ms} on the channel when it sounds) that answers 'hit' or 'miss'
         once it has played, its stop (never a talk) and a warm-up of the draft's sample (a word: warmed, kept, busy...) */
      novaStart:(onEvent,tools,wake)=>{const ch=new Channel();ch.onmessage=onEvent;return call('nova_start',{onEvent:ch,tools:tools||null,wake:wake===true});},
      novaToolResult:(id,result)=>call('nova_tool_result',{id,result}),novaRestyle:seq=>call('nova_restyle',{seq}),
      novaStop:()=>call('nova_stop'),novaHush:()=>call('nova_hush'),novaTextTurn:text=>call('nova_text_turn',{text}),novaCue:(kind,names,n)=>call('nova_cue',{kind,names,n}),novaPlan:(ask,catalog)=>call('nova_plan',{ask,catalog}),novaSay:(kind,names,n,lang)=>call('nova_say',{kind,names,n,lang}),novaUsage:()=>call('nova_usage'),novaDevices:()=>call('nova_devices'),novaCheck:()=>call('nova_check'),novaMicPrivacy:()=>call('nova_mic_privacy'),novaSample:(kind,voice,lang,prefs,on)=>{const ch=new Channel();ch.onmessage=m=>on?.(m);return call('nova_sample',{kind,voice,lang,prefs:prefs||null,on:ch});},
      novaSampleStop:()=>call('nova_sample_stop'),novaSampleWarm:(prefs,lang)=>call('nova_sample_warm',{prefs,lang}),
      /* "Hey Nova" (nova_wake.rs): the page's channel for wakes ({t:'wake'}; the call also starts the listener when its
         switch is on, and the model files' download a moment later when one is missing; the download's progress and end
         come on it too) and the state ({on, installed, missing, state, wakes, fetch}), the switch (turned on without the
         model files it downloads them), Try again (nova_wake_fetch), the page's hold (dictation, Nova AI off, the tour) and
         opening the folder of the model files */
      novaWakeWatch:onEvent=>{const ch=new Channel();ch.onmessage=onEvent;return call('nova_wake_watch',{onEvent:ch});},
      novaWakeGet:()=>call('nova_wake_get'),novaWakeSet:on=>call('nova_wake_set',{on}),novaWakeFetch:()=>call('nova_wake_fetch'),novaWakeHold:on=>call('nova_wake_hold',{on}),novaWakeFolder:()=>call('nova_wake_folder'),
      /* Nova AI's memory (nova_memory.rs; Rust owns the vault folder, the page never gets a path to write): the profile's
         text, its whole Save, one section (Name, Location, Work, Projects, Preferences, Interests; empty text removes it), recall
         ([Note], best first, at most 8), remember / edit (a Note {id,title,text,tags,created,edited,source}), forget (to
         the Recycle Bin), every note newest first, {dir,on,asked} and its change (dirSet({dir,on,asked}): a field left
         out stays; a blank dir is the default folder), opening the folder. Every call but dirGet/dirSet/openDir fails
         with 'memory: off' while memory is off. The demo's twin is demoMemory (part 040). */
      memory:{profile:()=>call('memory_profile'),profileSet:text=>call('memory_profile_set',{text}),
        section:(section,text)=>call('memory_profile_section',{section,text}),recall:query=>call('memory_recall',{query}),
        remember:(title,text,tags,source)=>call('memory_remember',{title,text,tags:tags||[],source}),
        edit:(id,text,tags)=>call('memory_edit',{id,text,tags:tags||[]}),forget:id=>call('memory_forget',{id}),
        list:()=>call('memory_list'),dirGet:()=>call('memory_dir_get'),
        dirSet:({dir,on,asked}={})=>call('memory_dir_set',{dir:dir??null,on:on??null,asked:asked??null}),
        openDir:()=>call('memory_open_dir')},
      notify:(kind,title,body,onClick)=>{const ch=new Channel();ch.onmessage=()=>onClick?.();return call('agent_notify',{kind,title,body,onClick:ch});},
      /* search (Spotlight): the file name index of the root (built off the main thread, kept current by its
         watcher; events "ready" and "changed"), its queries, and search in files streamed over a Channel */
      indexStart:(root,onEvent)=>{const ch=new Channel();ch.onmessage=onEvent;return call('index_start',{root,onEvent:ch});},
      indexQuery:(q,limit,recent)=>call('index_query',{q,limit,recent}),indexInfo:()=>call('index_info'),
      grepStart:(opts,onEvent)=>{const ch=new Channel();ch.onmessage=onEvent;return call('grep_start',{opts,onEvent:ch});},
      grepCancel:id=>call('grep_cancel',{id}),
      /* replace in files (replace.rs): the review's plan of the search's files, the apply of the ticked lines, Undo */
      replacePlan:(opts,replace,files)=>call('replace_plan',{opts,replace,files}),replaceApply:(id,picks)=>call('replace_apply',{id,picks}),
      replaceUndo:skip=>call('replace_undo',{skip:skip||[]}),
      /* clone from GitHub: reading what was typed, a clone (into dest\name; name null: the repo's) streamed over a
         Channel, cancelling it; the wizard's destination checks, the user's repos (gh repo list), one repo (gh repo
         view) and Windows' folder picker (null: closed without a pick) */
      cloneParse:text=>call('clone_parse',{text}),
      cloneStart:(id,text,dest,name,onEvent)=>{const ch=new Channel();ch.onmessage=onEvent;return call('clone_start',{id,text,dest,name,onEvent:ch});},
      cloneCancel:id=>call('clone_cancel',{id}),
      cloneCheck:(text,dest,name)=>call('clone_check',{text,dest,name}),cloneRepos:()=>call('clone_repos'),
      cloneLookup:text=>call('clone_lookup',{text}),clonePick:(start,projects)=>call('clone_pick_folder',{start,projects:!!projects}),
      /* the machine strip, the Control center and dock windows: CPU, memory, GPU (NVML), processes, ending one,
         the GPU power limit; adb; Windows scheduled tasks and Claude cron tasks */
      machineInfo:()=>call('machine_info'),machineSample:()=>call('machine_sample'),machineProcs:top=>call('machine_procs',{top}),
      machineKill:(pid,name,started)=>call('machine_kill',{pid,name,started}),machinePower:watts=>call('machine_power',{watts}),
      adbState:()=>call('adb_state'),adbBattery:serial=>call('adb_battery',{serial}),adbPair:(host,code)=>call('adb_pair',{host,code}),
      adbConnect:host=>call('adb_connect',{host}),adbDisconnect:host=>call('adb_disconnect',{host}),
      adbInstall:(serial,apk,appId)=>call('adb_install',{serial,apk,appId}),adbFiles:serial=>call('adb_files',{serial}),
      adbPull:(serial,remote,dest)=>call('adb_pull',{serial,remote,dest}),androidProjects:tops=>call('android_projects',{tops}),
      jobsList:tops=>call('jobs_list',{tops}),jobsRun:id=>call('jobs_run',{id}),jobsEnable:(id,on)=>call('jobs_enable',{id,on}),jobsLog:id=>call('jobs_log',{id}),
      /* dev servers (round 11): the listening ports worth showing (with process, command line, folder, Nova terminal and
         project), ending what holds one (after asking), the LAN address, opening an address in the browser */
      portsList:(root,tops)=>call('ports_list',{root,tops}),portKill:(pid,name,started)=>call('port_kill',{pid,name,started}),
      lanIp:()=>call('lan_ip'),openUrl:url=>call('open_url',{url})},
    shell:{openPath:path=>call('nova_open_path',{path})},
    os:{platform:()=>osp().then(o=>o.platform),homedir:()=>osp().then(o=>o.homedir)}};
}
