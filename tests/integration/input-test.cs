using System;
using System.Runtime.InteropServices;
using System.Threading;

// QA-only helper compiled at test time. Not shipped with the application.
class InputTest {
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr context);
    [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] static extern void mouse_event(uint flags, uint dx, uint dy, uint data, UIntPtr extra);
    [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
    static void Key(byte key) { keybd_event(key,0,0,UIntPtr.Zero); Thread.Sleep(40); keybd_event(key,0,2,UIntPtr.Zero); Thread.Sleep(60); }
    static void Main(string[] args) {
        try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch (EntryPointNotFoundException) {}
        int x=int.Parse(args[0]), y=int.Parse(args[1]); string text=args[2];
        SetCursorPos(x,y); Thread.Sleep(250);
        mouse_event(0x0002,0,0,0,UIntPtr.Zero); mouse_event(0x0004,0,0,0,UIntPtr.Zero);
        Thread.Sleep(500);
        foreach (char c in text.ToUpperInvariant()) {
            if (c>='A'&&c<='Z') Key((byte)(c-'A'+0x41));
            else if (c>='0'&&c<='9') Key((byte)c);
            else throw new ArgumentException("Only A-Z and 0-9 are supported.");
        }
        Console.WriteLine("INPUT_SENT");
    }
}
