// Explorer's own Copy, Cut and Paste for the end-to-end tests, run in a
// Windows PowerShell process (see explorer.ts). It asks the shell for the
// items' context menu and invokes its "copy", "cut" or "paste" verb, the code
// Explorer runs for its menu: copy and cut put the shell's data object on the
// clipboard (OleSetClipboard, delay-rendered: this process stays its owner,
// like Explorer, until its input ends); paste drops the clipboard onto a folder.
// Prints "done" once the verb returned, or "error: ..." and exits 1.
using System;
using System.Runtime.InteropServices;
using System.Threading;

public static class HelmExplorer
{
    [ComImport, Guid("000214E6-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IShellFolder
    {
        void ParseDisplayName(IntPtr hwnd, IntPtr pbc, [MarshalAs(UnmanagedType.LPWStr)] string name, IntPtr eaten, out IntPtr pidl, IntPtr attrs);
        void EnumObjects(IntPtr hwnd, int flags, out IntPtr ppenum);
        void BindToObject(IntPtr pidl, IntPtr pbc, [In] ref Guid riid, out IntPtr ppv);
        void BindToStorage(IntPtr pidl, IntPtr pbc, [In] ref Guid riid, out IntPtr ppv);
        [PreserveSig] int CompareIDs(IntPtr lParam, IntPtr pidl1, IntPtr pidl2);
        void CreateViewObject(IntPtr hwnd, [In] ref Guid riid, out IntPtr ppv);
        void GetAttributesOf(uint cidl, [MarshalAs(UnmanagedType.LPArray)] IntPtr[] apidl, ref uint rgfInOut);
        void GetUIObjectOf(IntPtr hwnd, uint cidl, [MarshalAs(UnmanagedType.LPArray)] IntPtr[] apidl, [In] ref Guid riid, IntPtr rgfReserved, out IntPtr ppv);
    }

    [ComImport, Guid("000214E4-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IContextMenu
    {
        [PreserveSig] int QueryContextMenu(IntPtr hmenu, uint index, uint idFirst, uint idLast, uint flags);
        [PreserveSig] int InvokeCommand(ref CMINVOKECOMMANDINFO info);
    }

    [StructLayout(LayoutKind.Sequential)]
    struct CMINVOKECOMMANDINFO
    {
        public int cbSize;
        public int fMask;
        public IntPtr hwnd;
        public IntPtr lpVerb;
        public IntPtr lpParameters;
        public IntPtr lpDirectory;
        public int nShow;
        public int dwHotKey;
        public IntPtr hIcon;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct MSG { public IntPtr hwnd; public uint message; public IntPtr wParam; public IntPtr lParam; public uint time; public int x; public int y; }

    [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
    static extern int SHParseDisplayName(string name, IntPtr pbc, out IntPtr pidl, uint sfgaoIn, out uint sfgaoOut);
    [DllImport("shell32.dll")]
    static extern int SHBindToParent(IntPtr pidl, [In] ref Guid riid, out IntPtr ppv, out IntPtr ppidlLast);
    [DllImport("user32.dll")] static extern IntPtr CreatePopupMenu();
    [DllImport("user32.dll")] static extern bool DestroyMenu(IntPtr h);
    [DllImport("user32.dll")] static extern bool PeekMessage(out MSG m, IntPtr h, uint a, uint b, uint remove);
    [DllImport("user32.dll")] static extern bool TranslateMessage(ref MSG m);
    [DllImport("user32.dll")] static extern IntPtr DispatchMessage(ref MSG m);
    [DllImport("ole32.dll")] static extern int OleInitialize(IntPtr r);

    static volatile bool inputEnded;

    static void Pump()
    {
        MSG m;
        while (PeekMessage(out m, IntPtr.Zero, 0, 0, 1)) { TranslateMessage(ref m); DispatchMessage(ref m); }
    }

    /// verb: "copy", "cut" (paths: files in one folder) or "paste" (paths: the one folder to paste into).
    public static int Run(string verb, string[] paths)
    {
        try
        {
            OleInitialize(IntPtr.Zero);
            Guid iidFolder = typeof(IShellFolder).GUID, iidMenu = typeof(IContextMenu).GUID;
            IShellFolder parent = null;
            var items = new IntPtr[paths.Length];
            for (int i = 0; i < paths.Length; i++)
            {
                IntPtr pidl; uint got;
                int hr = SHParseDisplayName(paths[i], IntPtr.Zero, out pidl, 0, out got);
                if (hr != 0) throw new Exception("SHParseDisplayName 0x" + hr.ToString("X8") + " for " + paths[i]);
                IntPtr ppv, last;
                hr = SHBindToParent(pidl, ref iidFolder, out ppv, out last);
                if (hr != 0) throw new Exception("SHBindToParent 0x" + hr.ToString("X8"));
                if (parent == null) parent = (IShellFolder)Marshal.GetObjectForIUnknown(ppv);
                items[i] = last;
            }
            IntPtr pm;
            parent.GetUIObjectOf(IntPtr.Zero, (uint)items.Length, items, ref iidMenu, IntPtr.Zero, out pm);
            var menu = (IContextMenu)Marshal.GetObjectForIUnknown(pm);
            IntPtr hmenu = CreatePopupMenu();
            menu.QueryContextMenu(hmenu, 0, 1, 0x7FFF, 0);
            var info = new CMINVOKECOMMANDINFO();
            info.cbSize = Marshal.SizeOf(typeof(CMINVOKECOMMANDINFO));
            info.lpVerb = Marshal.StringToHGlobalAnsi(verb);
            info.nShow = 1;
            int r = menu.InvokeCommand(ref info);
            DestroyMenu(hmenu);
            if (r != 0) throw new Exception("InvokeCommand(" + verb + ") 0x" + r.ToString("X8"));
            Console.Out.WriteLine("done");
            Console.Out.Flush();
            // Stay alive (and pump messages, as the clipboard owner must) until the input ends.
            new Thread(() => { try { Console.In.ReadToEnd(); } catch { } inputEnded = true; }) { IsBackground = true }.Start();
            while (!inputEnded) { Pump(); Thread.Sleep(10); }
            Pump();
            return 0;
        }
        catch (Exception e)
        {
            Console.Out.WriteLine("error: " + e.Message);
            Console.Out.Flush();
            return 1;
        }
    }
}
