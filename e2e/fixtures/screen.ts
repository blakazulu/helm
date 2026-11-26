import { execFileSync } from 'node:child_process';

/**
 * The screen the tests' visible windows open on. Same rule as the app's
 * `pick_screen` in src-tauri/src/e2e.rs:
 *
 * 1. `HELM_E2E_SCREEN`, a display device name (`\\.\DISPLAY1`) or a 0-based
 *    index counted from the left, if that screen is big enough;
 * 2. otherwise the largest non-primary screen whose work area is at least
 *    1280 x 800 (a small status display is never used);
 * 3. otherwise the primary screen.
 *
 * All sizes are physical pixels.
 */

export type Rect = { x: number; y: number; width: number; height: number };
export type Screen = { name: string; primary: boolean; bounds: Rect; work: Rect };

export const MIN_SCREEN = { width: 1280, height: 800 };

export const bigEnough = (s: Screen) => s.work.width >= MIN_SCREEN.width && s.work.height >= MIN_SCREEN.height;

export function pickScreen(screens: Screen[], choice = process.env.HELM_E2E_SCREEN): Screen | undefined {
  const order = [...screens].sort((a, b) => a.bounds.x - b.bounds.x || a.bounds.y - b.bounds.y);
  const c = choice?.trim();
  if (c) {
    const named =
      screens.find((s) => s.name.toLowerCase() === c.toLowerCase()) ?? (/^\d+$/.test(c) ? order[Number(c)] : undefined);
    if (named && bigEnough(named)) return named;
  }
  const area = (s: Screen) => s.work.width * s.work.height;
  const largest = order
    .filter((s) => !s.primary && bigEnough(s))
    .reduce<Screen | undefined>((best, s) => (best && area(best) >= area(s) ? best : s), undefined);
  return largest ?? screens.find((s) => s.primary) ?? order[0];
}

/**
 * The screens as Windows reports them, in physical pixels (the query runs
 * per-monitor DPI aware), through Windows PowerShell's Windows Forms.
 */
export function windowsScreens(): Screen[] {
  const script =
    `$ErrorActionPreference='Stop';` +
    `Add-Type -Namespace HelmE2e -Name Dpi -MemberDefinition '[DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(System.IntPtr v);';` +
    `[void][HelmE2e.Dpi]::SetProcessDpiAwarenessContext([IntPtr](-4));` +
    `Add-Type -AssemblyName System.Windows.Forms;` +
    `function Get-HelmRect($r){@{x=$r.X;y=$r.Y;width=$r.Width;height=$r.Height}};` +
    `$s=@([System.Windows.Forms.Screen]::AllScreens|ForEach-Object{@{name=$_.DeviceName;primary=$_.Primary;bounds=(Get-HelmRect $_.Bounds);work=(Get-HelmRect $_.WorkingArea)}});` +
    `ConvertTo-Json -Compress -Depth 4 -InputObject $s`;
  const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    encoding: 'utf8',
    windowsHide: true,
  });
  return [].concat(JSON.parse(out));
}

/**
 * Where a headed browser window goes: centered on the test screen's work area
 * for a window about `width` x `height`. Cached in an environment variable, so
 * Playwright's workers do not each ask Windows again.
 */
export function windowPosition(width = 1280, height = 800): [number, number] | undefined {
  const KEY = 'HELM_E2E_WINDOW_POSITION';
  if (!process.env[KEY]) {
    let pos = '';
    try {
      const s = pickScreen(windowsScreens());
      if (s)
        pos = [
          s.work.x + Math.max(0, Math.floor((s.work.width - width) / 2)),
          s.work.y + Math.max(0, Math.floor((s.work.height - height) / 2)),
        ].join(',');
    } catch (e) {
      console.warn(`[screen] could not list the screens, so the browser opens where Windows puts it: ${e}`);
    }
    process.env[KEY] = pos || 'none';
  }
  const v = process.env[KEY]!;
  return v === 'none' ? undefined : (v.split(',').map(Number) as [number, number]);
}
