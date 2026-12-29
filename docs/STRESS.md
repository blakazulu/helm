# Stress and soak report

Date: 2026-11-27. Harness: `e2e/stress` (`npm run stress`, see [CONTRIBUTING.md](../CONTRIBUTING.md#testing-a-change)). Builds: the release test build (`cargo tauri build --no-bundle --config e2e/tauri.e2e.json`) of `1d8ce58` (before) and of master with the fixes below (after), both in sandbox mode.

Machine: AMD Ryzen 9 9900X3D (12 cores, 24 threads), 48 GB RAM, NVIDIA GeForce RTX 5070 Ti, Windows 11 Pro 10.0.26200, WebView2 158.0.4370.45. Windows on the test screen (a second monitor).

## What ran

| Scenario | What it does | Duration |
| --- | --- | --- |
| Soak | 12 PowerShell terminals (1 quiet for typing probes, 7 slow logs with a 2,000-line burst every 40th line, 4 with 24-bit color and Unicode bursts every 45 s), 6 fake Claude Code windows looping through work, permission menus answered after a few seconds, questions and idle, the cockpit panel open, 3 watches every minute, the Spotlight index on a 103,000-file sandbox (a 100,000-file git project, a 5,000-commit project), a name search and typing probe every 5 minutes | 60 min, three times (see below) |
| Flood | 4 terminals at full speed: 3,000,000 short lines, 1,000,000 lines of 24-bit color, 1,000,000 lines of Hebrew, CJK, combining marks and box drawing, and a loop of 4 MB lines with no line break plus invalid UTF-8; typing latency measured in a fifth terminal every 5 s | 8 min (before), 3 to 10 min (after) |
| Churn | 528 windows in 12 rounds: 3 terminals, a Claude window, 16 file windows (PDF, Word, Excel, HTML, CSV, a 200,000-column CSV, PNG, SVG, GIF, ICO, WebP, WAV, WebM, MP4, Markdown, a 2,000-line TS file), peeks of each, fold and fill of every window, the 5 layouts, Settings, the Control center (each section, and each as a dock window), Spotlight names and content, the cockpit panel, the machine dropdown, then everything closed | 4.6 min |
| Disk storm | With the index, the watcher and git badges on: 30,000 files written into `node_modules`, 20,000 more in another project, a checkout changing 3,000 files and back, a 10,000-file zip extracted, renamed, 5,000 files modified, everything deleted and restored; a name query every second | 9.4 min |
| Search | 60 content searches over the 103,000-file sandbox (10 to the end, 50 cancelled after 50 to 500 ms) while 2 terminals flood | 5.2 min |
| Failure | A shell killed from outside, a shell that exits at once, invalid UTF-8, a missing folder, a terminal's folder deleted, a project folder deleted with windows open, a save while another program holds the file, a read-only file, a paste while another program holds the clipboard (the user's clipboard kept and put back), the WebView2 page process killed; no adb and no GPU | 6 min |
| Uptime | Log rotation (64 MB of log lines from the page), pruning of 21 old log days at start, machine sample history at the fastest rate for 3 minutes, notification lists | 3.5 min |

## Problems found and fixed

1. **A dead page process left an empty window that could not be used or closed from its buttons** (`fix: reload the page when its WebView2 process dies`). Killing the WebView2 renderer left the page crashed for good (the test waited 61 s); wry does not watch WebView2's `ProcessFailed`. Nova now reloads the page (at most 3 times a minute; a dead browser process restarts the app) and the page shows a toast. After: the page answered again 2 s after the kill. Rust unit tests for the decision, an e2e test (`e2e/tests/recovery.spec.ts`) and the failure scenario.
2. **A deleted project kept failing git checks forever** (`fix: stop checking git in a project folder that was deleted`). With a file window open in a project whose folder was deleted outside Nova, every safety-net check ran `git status` there and logged an error (one a minute, for as long as the window stayed open). A failed check now drops the project when its folder is gone. After: one error, then none in the next 60 s. E2e test in `recovery.spec.ts`.
3. **No flow control for terminal output** (`fix: flow control for terminal output`). The pump sent every batch without waiting for the page, so a flood piled up in the page: xterm's write buffer passed its 50 MB mark and dropped output ("write data discarded", 3,174 times in the first 10 s of the flood), the renderer reached 1.6 GB, one flood never finished in 8 minutes, and typing into another terminal stalled up to 467 ms. The page now acknowledges what xterm has parsed (`pty_ack`) and the pump waits above 512K unacknowledged code units, so the shell is slowed like in any terminal. After: nothing dropped, all floods finish, typing max 50 to 64 ms. Rust unit tests (`flow_*`, `pump_holds_output_until_the_page_catches_up`).
4. **Output batches too small for the IPC cost** (`fix: send terminal output in 256 KiB batches`). Each output event costs the page an IPC round trip whose garbage grows with the number of events. Measured in the 3-minute flood: 16 KiB batches: renderer peak 1,777 MB, 1,089 MB after a GC, typing p95 55 ms; 64 KiB: 933 and 623 MB, p95 27 ms, renderer CPU 47% of a core; 256 KiB: 728 and 468 MB, p95 28 ms, renderer CPU 26%, Nova CPU 23% (was 43%).
5. **One IPC call per output chunk for the acknowledgements** (`fix: coalesce terminal output acknowledgements over 250 ms`). Flow control first acknowledged every parsed chunk within 10 ms; in the detached hour that put nova.exe at 5.5% of a core against 1.7% before. Small amounts are now acknowledged within 250 ms (128K or more at once): 3.4% in the 25-minute side-by-side run.

Harness problems found on the way (fixed in the harness, not Nova): a Playwright run empties its project's output folder, which once deleted results of other runs (the e2e tests now write to `test-results/e2e`); a page sampler that waited forever on a crashed page; Ctrl+C at an idle PowerShell prompt garbles the line typed right after it (with any build).

## Numbers

### Soak (60 minutes, 12 terminals and 6 Claude windows)

The page's numbers come from DevTools, but an attached DevTools client keeps data of its own inside the page (most likely its network and debugger agents, which see every IPC message), which made the renderer grow while attached: 114 MB an hour before the fixes, and much faster after them (bigger messages). So the soak was run three ways: attached before the fixes (page numbers), and detached (nothing attached during the hour, process numbers only, DevTools reconnected at the end for the dumps and typing) for both builds side by side. The detached runs are what real use looks like.

| Detached, 60 min, after a 10-minute warm-up | Before (`1d8ce58`) | After (acknowledgements still every 10 ms, see 5) |
| --- | --- | --- |
| nova.exe private bytes, start / end (slope) | 37.5 / 38.5 MB (+3.5 MB/h) | 33.4 / 48.4 MB (+6.1 MB/h; 49 MB max) |
| nova.exe handles / threads | 575 / 115 to 574 / 112 | 576 / 115 to 576 / 112 |
| nova.exe GDI / USER objects | 18 / 43 | 18 / 44 |
| Renderer (the page) private bytes, start / end / range | 339 / 240 / 221 to 386 MB | 364 / 352 / 293 to 530 MB |
| Renderer after a forced GC at the end | 240 MB, JS heap 16 MB | 352 MB, JS heap 28 MB |
| GPU and browser processes, start / end | 489 / 493 MB (flat) | 568 / 1,073 MB (a step at minute 12, flat after) |
| Shells (49 processes: pwsh, conhost, node) | 912 / 942 MB | 906 / 937 MB |
| Handles, all processes | 20,926 to 19,341 | 20,912 to 19,313 |
| CPU, % of one core: total / renderer / GPU and browser / nova.exe | 171 / 41 / 128 / 1.7 | 198 / 52 / 141 / 5.5 |
| Typing latency into a quiet terminal at the end, p50 / p95 / max | 16 / 29 / 29 ms | 18 / 33 / 33 ms |
| Terminals alive at the end | 18 of 18 | 18 of 18 |

Attached, before the fixes (page numbers over the hour): JS heap 26 to 57 MB with no trend (-2.8 MB/h), DOM nodes 1,665 to 11,288 with no trend, event listeners 1,128 flat, intervals 5, pending timeouts 9 to 24, observers 34, WebGL contexts 12 of 12 (the other 6 terminals on the DOM renderer, as designed), 3 long tasks in the hour (longest 333 ms, at startup), no errors in the log, typing p50 15 / p95 22 / max 24 ms.

The jump of the GPU process in the detached "after" hour (568 to about 1,000 MB at minute 12, flat after that) did not come back in a 25-minute side-by-side run of three builds (12 terminals, 6 Claude windows each, all detached), so it was a one-off rather than the fixes: GPU and browser processes 493 to 550 MB before the fixes, 487 to 562 MB with flow control and 64 KiB batches, 531 to 581 MB with flow control and 256 KiB batches (the shipped one; about 30 to 50 MB more, in exchange for half the CPU and a lower renderer peak in floods). Renderer 327 to 370, 273 to 330 and 303 to 389 MB. nova.exe 2.1, 3.9 and 3.4% of a core.

### Flood (4 terminals at full speed)

| | Before | After |
| --- | --- | --- |
| Floods finished | 2 of 3 in 8 min | 3 of 3, in about a minute |
| Output dropped by xterm | 3,174 "write data discarded" errors | none |
| Typing latency into a fifth terminal, p50 / p95 / max | 15.2 / 26.9 / 467.5 ms | 16.0 / 27.4 / 50.4 ms |
| Typing latency idle, p50 / p95 / max | 15.3 / 16.4 / 16.6 ms | 15.1 / 16.4 / 17.3 ms |
| Longest page task | 296 ms (1 over 200 ms) | 150 ms (none over 200 ms) |
| Renderer private bytes, peak | 1,630 MB in 8 min | 1,497 MB in 10 min (3.6 GB of output parsed) |
| Renderer after the flood: 2 idle minutes / after a GC | not measured | 984 / 663 MB |
| CPU, % of one core: renderer / nova.exe / GPU and browser | 42 / 41 / 72 | 33 / 32 / 59 |
| JS heap after a forced GC, during / after | not measured | 27.9 / 27.5 MB |
| Scrollback cap (2,000 lines) | kept | kept |
| WebGL | 5 of 5 terminals | 5 of 5 |

The JS heap climbs during a flood (to 200 to 500 MB) because V8 collects lazily while allocation is high; a forced GC brings it back to 28 MB, so it is garbage, not kept data.

**Raw output (2026-12-10).** Output used to reach the page as a JSON string per batch; it now goes as raw bytes (an ArrayBuffer) that xterm decodes itself. The same 10-minute flood on a release build, text then raw bytes:

| Renderer private bytes | Text | Raw bytes |
| --- | --- | --- |
| Peak during the flood | 1,958 MB | 1,156 MB |
| When the flood stopped (JS heap) | 1,328 MB (299 MB) | 1,028 MB (56 MB) |
| 2 idle minutes later (JS heap) | 1,717 MB (117 MB) | 1,106 MB (40 MB) |
| After a forced GC | 660 MB | 778 MB (earlier text runs: 660 to 748 MB) |
| Typing into a fifth terminal, p50 / p95 | 15.3 / 27.6 ms | 15.5 / 27.5 ms |
| Longest page task | 176 ms | 134 ms |

The string garbage is gone (and memory no longer climbs while idle after a flood); the floor after a GC is Blink's and xterm's own, mostly `partition_alloc` (about 240 MB) and `blink_gc` (about 250 MB) in the mid-flood memory dump. Tried and dropped: WebView2's `MemoryUsageTargetLevel` Low right after the flood (1,964 MB two idle minutes later, 748 MB after a GC; no help).

**First use (2026-12-10, `e2e/perf/first-use.spec.ts`, release build).** Opening and closing Spotlight, the Control center and a preview keeps nothing: 321 document elements and 932 live DOM nodes at the start, 392 and 612 after the three and a forced GC (JS heap 8.7 then 6 MB; WebView2 496 then 475 MB private).

### Churn (528 windows)

Every page counter came back to its baseline after closing (measured after a GC): DOM nodes in the document 1,219 and 1,219, listeners 800 and 800, observers 6, intervals 3, pending timeouts 1, WebGL contexts in the document 1, file views 0, scrollbar overlays 0, link paths 0. JS heap after GC 11.4 MB then 13.1, 13.6, 13.8 and 13.9 MB every 4 rounds (bounded caches: libraries, recent files). Shell processes 2 and 2; nova.exe threads 50 then 48, handles 369 then 395 (max 451). No long task over 200 ms (longest 151 ms). Per file type (a separate check, after a GC): opening and closing a pinned window or a peek of each type leaves 0 to 5 nodes.

### Disk storm

Nova's CPU peaked at 60% of one core while 70,000 files were written, and was back to 0 within 15 s of the last change; nothing ran away (no rescans or index rebuilds were logged). Name queries during the storm: p50 2.9 ms, p95 3.7 ms, max 5 ms. Badges were right afterwards (alpha 2 changes, the restored projects 0). nova.exe private bytes 12 to 29 MB (the index of 103,000 files).

### Search under load

All 10 full searches finished (20,000-match cap on "export"; 1,062 files for the rare word); the first one on a cold disk cache took 43 s while two terminals flooded and Windows Defender scanned the new sandbox, the next ones 0.2 to 1.9 s. 50 searches were cancelled; nova.exe threads went from 59 to 81 and back to 59. Typing during searches and floods: p50 25 ms, p95 30 ms, max 30 ms.

### Failure cases (after the fixes)

| Case | Result |
| --- | --- |
| Shell killed from outside | Window shows the shell ended within 1 s |
| Shell that exits at once | Marked ended |
| Invalid UTF-8 | Shown as replacement characters (3,016), nothing breaks |
| Terminal in a missing folder | "Could not start a shell here" |
| Terminal's folder deleted | Windows refuses (folder in use, EPERM); the shell keeps working |
| Project folder deleted with windows open | One git error, then the project is dropped (was: one error a minute) |
| Save while another program holds the file | "Could not save: EIO ... used by another process", the file stays unsaved, saves fine after |
| Read-only file | "Could not save: EACCES: permission denied" |
| Paste while the clipboard is held | Keys typed after the paste arrive (281 ms) |
| WebView2 page process killed | Reloaded in 2 s with a toast (was: crashed for good) |
| No adb, no NVML | No errors, no warnings, the page responsive |

Disk-full was simulated with write errors (a locked file and a read-only file); a real full volume needs an administrator to make a small VHD, which the tests do not do.

### Long uptime

Log rotation: 64 MB of log lines went into `nova-<day>.log`, `.1`, `.2`, `.3` (20, 20, 20, 4.6 MB; each part stops at the 20 MB cap). Pruning at start: of 21 old log days, the newest 13 were kept (14 days with today). Machine history: every series held at 96 samples after 3 minutes at the fastest rate. Cockpit notification list at 50 after 200 notifications, the page's log ring at 500. The Rust unit tests cover the 10-part cap per day and pruning across days.

## Not fixed, and why

- The soak with a DevTools client attached (as Playwright is) shows the renderer growing (114 MB an hour before the fixes); DevTools' own agents most likely keep data for every IPC message while attached (detached, the same load stays flat). The detached soaks above are the numbers that matter for real use; attached, the after-fixes renderer reached 1.16 GB in 22 minutes, so the harness has a `--detached` mode and the soak checks memory after a forced GC and with memory-infra dumps.
- After a flood the renderer keeps about 700 MB even after a GC (Blink's and xterm's allocators keep freed memory for reuse rather than returning it to Windows). Raw output (above) removed the string garbage on top of it; back-to-back floods were not measured.
- About 49,000 DOM nodes stayed alive in the stress runs (the same before and after 500 more windows, so not a leak). First use alone does not reproduce it (612 live nodes after Spotlight, the Control center, a preview and a GC), so it comes from the stress load itself, not from those features.
- The first content search on a freshly written 100,000-file tree took 43 s under a flood; that is the disk and Windows Defender scanning new files, not Nova (later searches: 0.2 to 1.9 s).
