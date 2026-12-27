/* ---- the map's entry new_file (the user, 2026-12-09: "just create it") ----
   A new file with a name, and its first text when given, at once and with no approval; never over a taken name. The
   work is novaNewItem's (Nova AI acts: search and files), which the files tool's new_folder shares. Logs: nova_tool's line and
   novaNewItem's (kind, size, ok, ms); never the name, the folder or the text. */
Object.assign(NOVA_MAP,{
  new_file:{line:'create a new file with a name and, if given, its first text',nd:'New file',main:'name',
    decl:{description:"Creates a new file at once: name is one file name with its extension; folder is a folder's path from the sidebar folder or its name (left out: the front window's project, else the sidebar folder); text is what it starts with (left out: empty). Never replaces anything: a taken name is refused. Shows the file in the sidebar; does not open it.",
      parameters:{type:'object',properties:{name:{type:'string'},folder:{type:'string'},text:{type:'string'}},required:['name']}},
    run:(a,ctx)=>novaNewItem('file',a.name,a.folder,a.text||'',ctx)}});

