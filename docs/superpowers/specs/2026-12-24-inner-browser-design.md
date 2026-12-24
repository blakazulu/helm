# The inner browser (round 91 D)

**Why.** Look at a site or a dev server beside the terminals, tell an agent what to change by pointing at it, and let agents try what they built.

**Approaches.** (A) a browser window on the board: moves with the layouts, but takes a window's place in each project. (B) a side panel: always in the same place, one for all projects. (C) the agent's window and the page as one. Picked: B, that turns into C while an agent uses it.

**Websites.** A Tauri webview would share Helm's process and could get its commands; a frame cannot show most sites. So each tab is a separate WebView2 view with its own process and profile. Only http and https. Popups become tabs.

**Agents.** Tools: open, read, look, click, type, press, scroll, back. Reading gives the page's text and a numbered list of what can be used; steps go by number. Opening and reading give the whole page; every other step gives only what shows on the screen, with the same numbers. Each step is a line in the list at the top of the agent's window (`t.brList`, `brStep`): in memory only, never logged, and a password field shows by its name only. The user allows each site (scheme, host and port). A step that leads to another site returns nothing of it until the user allows that one. A refusal holds for two minutes. Page text reaches the agent marked as the website's words, not the user's.

**Not in it.** Nova does not read or use pages. Tabs do not come back after a restart; sign-ins and Recent do.
