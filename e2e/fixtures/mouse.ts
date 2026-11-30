import { execFileSync } from 'node:child_process';
import type { Page } from '@playwright/test';

/**
 * Real mouse input through Windows (SendInput), for what the DevTools protocol
 * cannot test: Playwright's drags are synthesized inside Chromium and never go
 * through OLE drag and drop, so they pass even when the app's window has lost
 * its HTML5 drop target. This moves the user's real mouse pointer for about a
 * second, then puts it back where it was.
 *
 * Coordinates are physical screen pixels (the helper runs per-monitor DPI
 * aware). Before anything is pressed, both points must be over a window of the
 * process `pid`; otherwise nothing is sent and the helper says what is in the way.
 */

export type Point = { x: number; y: number };

const SOURCE = `
using System;
using System.Runtime.InteropServices;
using System.Threading;
public static class HelmMouse {
  [StructLayout(LayoutKind.Sequential)] struct MOUSEINPUT { public int dx; public int dy; public uint mouseData; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Sequential)] struct INPUT { public uint type; public MOUSEINPUT mi; }
  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X; public int Y; }
  [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint n, INPUT[] inputs, int size);
  [DllImport("user32.dll")] static extern int GetSystemMetrics(int i);
  [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr v);
  [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(POINT p);
  [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h, uint flags);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern bool GetCursorPos(out POINT p);
  const uint MOVE = 0x0001, DOWN = 0x0002, UP = 0x0004, VIRTUALDESK = 0x4000, ABSOLUTE = 0x8000;
  static void Send(uint flags, int x, int y) {
    int vx = GetSystemMetrics(76), vy = GetSystemMetrics(77), vw = GetSystemMetrics(78), vh = GetSystemMetrics(79);
    var input = new INPUT[1];
    input[0].type = 0;
    input[0].mi.dx = (int)Math.Round((x - vx) * 65535.0 / Math.Max(1, vw - 1));
    input[0].mi.dy = (int)Math.Round((y - vy) * 65535.0 / Math.Max(1, vh - 1));
    input[0].mi.dwFlags = flags | MOVE | ABSOLUTE | VIRTUALDESK;
    if (SendInput(1, input, Marshal.SizeOf(typeof(INPUT))) != 1) throw new Exception("SendInput failed: " + Marshal.GetLastWin32Error());
  }
  static uint OwnerAt(int x, int y) {
    var p = new POINT(); p.X = x; p.Y = y;
    IntPtr root = GetAncestor(WindowFromPoint(p), 2);
    uint pid; GetWindowThreadProcessId(root, out pid); return pid;
  }
  public static string Drag(int x1, int y1, int x2, int y2, uint pid, int steps, int stepMs) {
    SetProcessDpiAwarenessContext(new IntPtr(-4));
    uint a = OwnerAt(x1, y1), b = OwnerAt(x2, y2);
    if (a != pid || b != pid) return "covered: the start belongs to process " + a + ", the end to " + b + ", not " + pid;
    POINT was; GetCursorPos(out was);
    try {
      Send(0, x1, y1); Thread.Sleep(120);
      POINT at; GetCursorPos(out at);
      if (Math.Abs(at.X - x1) > 2 || Math.Abs(at.Y - y1) > 2)
        return "blocked: Windows did not move the pointer (it stayed at " + at.X + "," + at.Y + "); this session cannot send mouse input";
      Send(DOWN, x1, y1); Thread.Sleep(150);
      for (int i = 1; i <= steps; i++) {
        Send(0, x1 + (x2 - x1) * i / steps, y1 + (y2 - y1) * i / steps);
        Thread.Sleep(stepMs);
      }
      Thread.Sleep(250);
      Send(UP, x2, y2); Thread.Sleep(150);
    } finally {
      Send(0, was.X, was.Y);
    }
    return "ok";
  }
}`;

/**
 * Presses the left button at `from`, moves to `to` in steps and releases it there, as a person would.
 * Returns "ok", "covered: ..." (another window is over a point; nothing was pressed) or
 * "blocked: ..." (Windows refuses synthetic input in this session; nothing was pressed).
 */
export function osDrag(pid: number, from: Point, to: Point, steps = 24, stepMs = 25): string {
  const script =
    `$ErrorActionPreference='Stop';Add-Type -TypeDefinition $env:HELM_MOUSE_SRC;` +
    `[HelmMouse]::Drag([int]$env:HELM_X1,[int]$env:HELM_Y1,[int]$env:HELM_X2,[int]$env:HELM_Y2,[uint32]$env:HELM_PID,${steps},${stepMs})`;
  return execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    encoding: 'utf8',
    windowsHide: true,
    env: {
      ...process.env,
      HELM_MOUSE_SRC: SOURCE,
      HELM_X1: String(Math.round(from.x)),
      HELM_Y1: String(Math.round(from.y)),
      HELM_X2: String(Math.round(to.x)),
      HELM_Y2: String(Math.round(to.y)),
      HELM_PID: String(pid),
    },
  }).trim();
}

/**
 * The screen point (physical pixels) of a spot in the app's page: `x`, `y` in CSS pixels
 * of the page. Uses the window's client area position and scale factor as Tauri reports them.
 */
export async function screenPoint(page: Page, x: number, y: number): Promise<Point> {
  return page.evaluate(
    async ([x, y]) => {
      const win = (window as any).__TAURI__.window.getCurrentWindow();
      const pos = await win.innerPosition();
      const sf = await win.scaleFactor();
      return { x: pos.x + x * sf, y: pos.y + y * sf };
    },
    [x, y],
  );
}

/** The screen point of the center of the first element `selector` matches (optionally shifted, in CSS pixels). */
export async function screenPointOf(page: Page, selector: string, dx = 0, dy = 0): Promise<Point> {
  const box = await page.locator(selector).first().boundingBox();
  if (!box) throw new Error(`${selector} is not on screen`);
  return screenPoint(page, box.x + box.width / 2 + dx, box.y + box.height / 2 + dy);
}

/**
 * Keeps the app's window above the others while `fn` runs, so a real drag lands on it. Never asks for the focus:
 * test windows do not take it, and Tauri's setFocus presses a real Alt key when Windows refuses.
 */
export async function onTop<T>(page: Page, fn: () => Promise<T>): Promise<T> {
  const set = (on: boolean) =>
    page.evaluate((on) => (window as any).__TAURI__.window.getCurrentWindow().setAlwaysOnTop(on), on);
  await set(true);
  try {
    return await fn();
  } finally {
    await set(false).catch(() => {});
  }
}
