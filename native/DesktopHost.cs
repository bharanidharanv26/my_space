using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
using System.Web.Script.Serialization;
using System.Diagnostics;
using System.IO;
using System.Collections;
using System.Threading;

// A private, inherited stdio pipe is the only command transport. No network listener.
class DesktopHost {
    delegate bool EnumProc(IntPtr hwnd, IntPtr data);
    [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc callback, IntPtr data);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern IntPtr FindWindow(string cls, string title);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string cls, string title);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr hwnd, StringBuilder name, int size);
    [DllImport("user32.dll")] static extern IntPtr GetParent(IntPtr hwnd);
    [DllImport("user32.dll", SetLastError=true)] static extern IntPtr SetParent(IntPtr child, IntPtr parent);
    [DllImport("user32.dll", EntryPoint="GetWindowLongPtrW")] static extern IntPtr GetStyle(IntPtr hwnd, int index);
    [DllImport("user32.dll", EntryPoint="SetWindowLongPtrW")] static extern IntPtr SetStyle(IntPtr hwnd, int index, IntPtr value);
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr hwnd, IntPtr after, int x, int y, int w, int h, uint flags);
    [DllImport("user32.dll")] static extern bool IsWindow(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr hwnd, int cmd);
    [DllImport("user32.dll")] static extern uint MapWindowPoints(IntPtr from, IntPtr to, ref POINT point, uint count);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr hwnd, out RECT rect);
    [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(POINT point);
    [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr hwnd, uint flags);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr context);
    [DllImport("user32.dll")] static extern int SetWindowCompositionAttribute(IntPtr hwnd, ref CompositionData data);
    [DllImport("user32.dll")] static extern bool AttachThreadInput(uint attach, uint attachTo, bool value);
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr hwnd);
    [DllImport("user32.dll")] static extern IntPtr SetFocus(IntPtr hwnd);
    [DllImport("user32.dll")] static extern IntPtr GetFocus();
    [DllImport("user32.dll")] static extern bool BringWindowToTop(IntPtr hwnd);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
    [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr parent, EnumProc callback, IntPtr data);
    static IntPtr RenderChild() {
        IntPtr found=IntPtr.Zero;
        EnumChildWindows(widget,delegate(IntPtr child,IntPtr data) {
            var name=new StringBuilder(128); GetClassName(child,name,name.Capacity);
            if(name.ToString()=="Chrome_RenderWidgetHostHWND") { found=child; return false; }
            return true;
        },IntPtr.Zero);
        return found;
    }
    [StructLayout(LayoutKind.Sequential)] struct POINT { public int x,y; public POINT(int a,int b){x=a;y=b;} }
    [StructLayout(LayoutKind.Sequential)] struct RECT { public int left,top,right,bottom; }
    [StructLayout(LayoutKind.Sequential)] struct Accent { public int state,flags,color,animation; }
    [StructLayout(LayoutKind.Sequential)] struct CompositionData { public int attribute; public IntPtr data; public int size; }
    static JavaScriptSerializer json = new JavaScriptSerializer();
    static IntPtr widget, host;
    static long originalStyle;
    static Process application;
    static string restartFile;
    static string restartArguments;
    static uint shellPid;
    static bool stopping;
    static Timer watchdog;
    static string logFile;
    static int recovering;
    static void Log(string text) {try{if(logFile!=null)File.AppendAllText(logFile,DateTime.Now.ToString("s")+" "+text+Environment.NewLine);}catch{}}
    static void CheckApplication(object unused) {
        if(stopping||application==null||Interlocked.CompareExchange(ref recovering,1,0)!=0)return;
        try {
            if(!application.HasExited) {Interlocked.Exchange(ref recovering,0);return;}
            Log("Application exited: "+application.ExitCode);
            if(application.ExitCode!=0) {
                uint currentPid;GetWindowThreadProcessId(Desktop(),out currentPid);
                if(currentPid!=shellPid||!IsWindow(host)) {
                    Log("Waiting for Explorer desktop.");
                    for(int i=0;i<60&&Desktop()==IntPtr.Zero;i++)Thread.Sleep(500);
                    if(Desktop()!=IntPtr.Zero) {
                        var info=new ProcessStartInfo(restartFile,restartArguments);
                        info.UseShellExecute=false;info.CreateNoWindow=true;info.WorkingDirectory=Path.GetDirectoryName(restartFile);
                        info.RedirectStandardOutput=true;info.RedirectStandardError=true;
                        Log("Restoring desktop application.");
                        var child=Process.Start(info);
                        if(child!=null) {
                            child.OutputDataReceived+=delegate(object s,DataReceivedEventArgs e){if(!string.IsNullOrEmpty(e.Data))Log("[app] "+e.Data);};
                            child.ErrorDataReceived+=delegate(object s,DataReceivedEventArgs e){if(!string.IsNullOrEmpty(e.Data))Log("[app] "+e.Data);};
                            child.BeginOutputReadLine();child.BeginErrorReadLine();
                        }
                    }
                }
            }
        } catch(Exception e) {Log(e.ToString());}
        Environment.Exit(0);
    }
    static string Class(IntPtr h) { var b=new StringBuilder(256); GetClassName(h,b,b.Capacity); return b.ToString(); }
    static IntPtr Desktop() {
        IntPtr result=IntPtr.Zero;
        EnumWindows(delegate(IntPtr h,IntPtr d) {
            if (FindWindowEx(h,IntPtr.Zero,"SHELLDLL_DefView",null)!=IntPtr.Zero) { result=h; return false; }
            return true;
        },IntPtr.Zero);
        return result;
    }
    static int Number(Dictionary<string,object> c,string key) { return Convert.ToInt32(c[key]); }
    static void Position(Dictionary<string,object> c) {
        var p=new POINT(Number(c,"x"),Number(c,"y")); MapWindowPoints(IntPtr.Zero,host,ref p,1);
        if(!SetWindowPos(widget,IntPtr.Zero,p.x,p.y,Number(c,"width"),Number(c,"height"),0x0010|0x0020)) throw new Exception("Could not position sidebar.");
    }
    static object Probe() {
        RECT r; GetWindowRect(widget,out r);
        var icon=FindWindowEx(host,IntPtr.Zero,"SHELLDLL_DefView",null);
        var taskbar=FindWindow("Shell_TrayWnd",null);
        return new { attached=IsWindow(widget)&&GetParent(widget)==host&&IsWindow(host), hwnd=widget.ToInt64().ToString(), host=host.ToInt64().ToString(), hostClass=Class(host), parentClass=Class(GetParent(widget)), visible=IsWindowVisible(widget), iconsVisible=IsWindowVisible(icon), taskbarVisible=IsWindowVisible(taskbar), x=r.left,y=r.top,width=r.right-r.left,height=r.bottom-r.top, topmost=(GetStyle(widget,-20).ToInt64()&8)!=0 };
    }
    static object Command(Dictionary<string,object> c) {
        string action=(string)c["action"];
        if(action=="attach") {
            widget=new IntPtr(long.Parse((string)c["hwnd"])); uint pid; GetWindowThreadProcessId(widget,out pid);
            if(!IsWindow(widget)||pid!=Convert.ToUInt32(c["pid"])) throw new Exception("Invalid sidebar process/window.");
            host=Desktop(); if(host==IntPtr.Zero) throw new Exception("Windows desktop host is not ready.");
            GetWindowThreadProcessId(host,out shellPid);
            application=Process.GetProcessById((int)pid);
            var processHandle=application.Handle; // Keep a handle so ExitCode survives process removal.
            restartFile=application.MainModule.FileName;
            if(c.ContainsKey("logFile"))logFile=(string)c["logFile"];
            var arguments=new List<string>();
            if(c.ContainsKey("restartArgs")) foreach(object arg in (IEnumerable)c["restartArgs"]) arguments.Add("\""+Convert.ToString(arg).Replace("\"","\\\"")+"\"");
            arguments.Add("--recovered");restartArguments=String.Join(" ",arguments.ToArray());
            if(watchdog==null)watchdog=new Timer(CheckApplication,null,1000,1000);
            Log("Attached to desktop process "+shellPid+"; application "+pid);
            originalStyle=GetStyle(widget,-16).ToInt64();
            SetStyle(widget,-16,new IntPtr((originalStyle & ~0x80000000L)|0x40000000L));
            SetParent(widget,host);
            if(GetParent(widget)!=host) throw new Exception("Windows refused desktop parenting.");
            Position(c); return Probe();
        }
        if(action=="focus") {
            if(!IsWindow(widget)||!IsWindow(host)) throw new Exception("Sidebar is not attached.");
            IntPtr foreground=GetForegroundWindow();
            uint ignored;
            uint foregroundThread=GetWindowThreadProcessId(foreground,out ignored);
            uint widgetThread=GetWindowThreadProcessId(widget,out ignored);
            uint self=GetCurrentThreadId();
            bool a1=foregroundThread!=0&&AttachThreadInput(self,foregroundThread,true);
            bool a2=widgetThread!=0&&AttachThreadInput(self,widgetThread,true);
            try {
                IntPtr current=RenderChild();
                if(current==IntPtr.Zero) current=widget;
                if(foreground==host&&GetFocus()==current) return true;
                SetForegroundWindow(host);
                BringWindowToTop(widget);
                IntPtr target=RenderChild();
                if(target==IntPtr.Zero) target=widget;
                SetFocus(target);
            } finally {
                if(a2) AttachThreadInput(self,widgetThread,false);
                if(a1) AttachThreadInput(self,foregroundThread,false);
            }
            return true;
        }
        if(action=="probe") return Probe();
        if(action=="shutdown") { stopping=true;return true; }
        if(action=="position") { if(!IsWindow(host)) throw new Exception("Desktop host was lost."); Position(c); return Probe(); }
        if(action=="visible") { ShowWindow(widget,Convert.ToBoolean(c["value"])?4:0); return Probe(); }
        if(action=="blur") {
            var accent=new Accent {state=Number(c,"value")>0?3:0};
            IntPtr data=Marshal.AllocHGlobal(Marshal.SizeOf(accent));
            try { Marshal.StructureToPtr(accent,data,false); var info=new CompositionData {attribute=19,data=data,size=Marshal.SizeOf(accent)}; return SetWindowCompositionAttribute(widget,ref info)!=0; } finally { Marshal.FreeHGlobal(data); }
        }
        if(action=="hit") { var h=WindowFromPoint(new POINT(Number(c,"x"),Number(c,"y"))); uint pid; GetWindowThreadProcessId(h,out pid); return new { hwnd=h.ToInt64().ToString(),cls=Class(h),root=GetAncestor(h,2).ToInt64().ToString(),pid=pid }; }
        if(action=="detach") { if(IsWindow(widget)) { ShowWindow(widget,0); SetParent(widget,IntPtr.Zero); SetStyle(widget,-16,new IntPtr(originalStyle)); } return true; }
        throw new Exception("Unknown desktop command.");
    }
    static void Main() {
        try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch(EntryPointNotFoundException) {}
        string line;
        try {
            while((line=Console.ReadLine())!=null) {
                object id=null;
                try { if(line.Length>4096) throw new Exception("Command too large."); var c=json.Deserialize<Dictionary<string,object>>(line); id=c["id"]; var result=Command(c); Console.WriteLine(json.Serialize(new {id=id,ok=true,value=result})); }
                catch(Exception e) { Console.WriteLine(json.Serialize(new {id=id,ok=false,error=e.Message})); }
            }
        } catch(Exception e) {Log("Command pipe closed: "+e.Message);}
        Log("Command transport ended; clean="+stopping);
        // Explorer can destroy a cross-process Chromium child before JS receives
        // a window event. Recover in this independent process, never on a clean exit.
        if(!stopping&&application!=null) {application.WaitForExit(5000);CheckApplication(null);}
    }
}
