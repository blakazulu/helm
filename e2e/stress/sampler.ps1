<#
  Process sampler for the stress and soak runs (e2e/stress). Every -Seconds it
  walks the process tree under -RootPid (helm.exe: its WebView2, shells and what
  they run) and appends one CSV row per group to -Out:

    helm      helm.exe itself (Rust: threads, handles, memory)
    renderer  the WebView2 renderer processes (the page)
    webview2  the other WebView2 processes (browser, GPU, utility)
    shells    everything else (ConPTY hosts, shells, node, git)
    total     all of them

  Columns: time, elapsed seconds, group, process count, private MB, working set MB,
  handles, threads, GDI objects, USER objects, CPU (percent of one core since the
  last row; a process that appeared in between counts with all of its time).
  It stops when the root process is gone or the -Stop file exists. Read-only: it
  never touches a process, and only looks at the tree it was given.
#>
param(
  [Parameter(Mandatory)][int]$RootPid,
  [Parameter(Mandatory)][string]$Out,
  [int]$Seconds = 15,
  [string]$Stop = ''
)
$ErrorActionPreference = 'Stop'
Add-Type -Namespace HelmStress -Name Gui -MemberDefinition @'
[DllImport("user32.dll")] public static extern uint GetGuiResources(System.IntPtr hProcess, uint uiFlags);
[DllImport("kernel32.dll")] public static extern System.IntPtr OpenProcess(uint access, bool inherit, uint pid);
[DllImport("kernel32.dll")] public static extern bool CloseHandle(System.IntPtr h);
'@

if (-not (Test-Path $Out)) {
  'time,elapsed_s,group,count,private_mb,ws_mb,handles,threads,gdi,user,cpu_pct' | Set-Content -Encoding utf8 $Out
}
$t0 = Get-Date
$prevCpu = @{}   # "pid|start" -> seconds of CPU at the last row
$prevAt = $null

function Gui([int]$id, [uint32]$flag) {
  $h = [HelmStress.Gui]::OpenProcess(0x1000, $false, $id) # PROCESS_QUERY_LIMITED_INFORMATION
  if ($h -eq [IntPtr]::Zero) { return 0 }
  try { return [HelmStress.Gui]::GetGuiResources($h, $flag) } finally { [void][HelmStress.Gui]::CloseHandle($h) }
}

while ($true) {
  if ($Stop -and (Test-Path $Stop)) { break }
  $root = Get-Process -Id $RootPid -ErrorAction SilentlyContinue
  if (-not $root) { break }
  $all = @(Get-CimInstance Win32_Process -Property ProcessId, ParentProcessId, Name, CommandLine, CreationDate)
  $byParent = @{}
  foreach ($p in $all) {
    $k = [int]$p.ParentProcessId
    if (-not $byParent.ContainsKey($k)) { $byParent[$k] = New-Object System.Collections.ArrayList }
    [void]$byParent[$k].Add($p)
  }
  $rootInfo = $all | Where-Object { $_.ProcessId -eq $RootPid } | Select-Object -First 1
  $tree = New-Object System.Collections.ArrayList
  if ($rootInfo) {
    [void]$tree.Add($rootInfo)
    for ($i = 0; $i -lt $tree.Count; $i++) {
      $kids = $byParent[[int]$tree[$i].ProcessId]
      # only children started after their parent (a reused parent id is not a child)
      if ($kids) { foreach ($c in $kids) { if ($c.CreationDate -ge $tree[$i].CreationDate) { [void]$tree.Add($c) } } }
    }
  }
  $now = Get-Date
  $secs = if ($prevAt) { ($now - $prevAt).TotalSeconds } else { 0 }
  $groups = [ordered]@{}
  foreach ($g in 'helm', 'renderer', 'webview2', 'shells', 'total') {
    $groups[$g] = [pscustomobject]@{ count = 0; priv = 0.0; ws = 0.0; handles = 0; threads = 0; gdi = 0; user = 0; cpu = 0.0 }
  }
  $nextCpu = @{}
  foreach ($p in $tree) {
    $id = [int]$p.ProcessId
    $q = Get-Process -Id $id -ErrorAction SilentlyContinue
    if (-not $q) { continue }
    $name = $p.Name.ToLower()
    $g = if ($id -eq $RootPid) { 'helm' }
         elseif ($name -eq 'msedgewebview2.exe' -and $p.CommandLine -match '--type=renderer') { 'renderer' }
         elseif ($name -eq 'msedgewebview2.exe') { 'webview2' }
         else { 'shells' }
    $key = "$id|$($p.CreationDate.Ticks)"
    $cpu = 0.0
    try { $cpu = $q.TotalProcessorTime.TotalSeconds } catch {}
    $nextCpu[$key] = $cpu
    $used = if ($prevCpu.ContainsKey($key)) { $cpu - $prevCpu[$key] } else { $cpu }
    $gdi = 0; $usr = 0
    if ($g -ne 'shells') { $gdi = Gui $id 0; $usr = Gui $id 1 }
    foreach ($k in $g, 'total') {
      $o = $groups[$k]
      $o.count++
      $o.priv += $q.PrivateMemorySize64 / 1MB
      $o.ws += $q.WorkingSet64 / 1MB
      $o.handles += $q.HandleCount
      $o.threads += $q.Threads.Count
      $o.gdi += $gdi
      $o.user += $usr
      $o.cpu += [math]::Max(0, $used)
    }
  }
  $prevCpu = $nextCpu
  $lines = foreach ($k in $groups.Keys) {
    $o = $groups[$k]
    $pct = if ($secs -gt 0) { [math]::Round($o.cpu / $secs * 100, 2) } else { '' }
    '{0},{1},{2},{3},{4:F1},{5:F1},{6},{7},{8},{9},{10}' -f $now.ToString('o'), [math]::Round(($now - $t0).TotalSeconds, 1), $k, $o.count, $o.priv, $o.ws, $o.handles, $o.threads, $o.gdi, $o.user, $pct
  }
  Add-Content -Encoding utf8 -Path $Out -Value $lines
  $prevAt = $now
  $wait = $Seconds - ((Get-Date) - $now).TotalSeconds
  if ($wait -gt 0) { Start-Sleep -Milliseconds ([int]($wait * 1000)) }
}
