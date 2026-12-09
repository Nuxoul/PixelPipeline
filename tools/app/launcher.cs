// 像素工作台.exe: starts the workbench without a black window, shows it in a window of its own, and sits in the tray. Contract: docs/MCP-接口约定.md, section 3.
// Compiled by build.cmd with the compiler that comes with Windows (.NET Framework 4, so C# 5: no "?.", no $"…"). Installs nothing, writes nothing into the
// registry, needs no administrator. It only starts node start.mjs (PP_APP=1) and talks to it through its input and output; start.mjs says how.
//
// The window is Chrome (else Edge) with --app= and a profile folder of its own in the data folder: an icon of its own in the task bar, independent of his other
// browser windows, and 退出 can close it. 用浏览器打开 uses his normal browser instead; the last choice is remembered (data\app.json).
//
// Started again while it runs: the second one hands its command to the first through a named pipe and ends.
//   像素工作台.exe [--show | --vfx | --browser | --own | --restart | --log | --state | --quit]     (--state writes data\app-state.json, for the test)
// Environment, for the test: PP_DATA_DIR, PP_PIXEL_PORT, PP_VFX_PORT; PP_APP_QUIET=1: no message boxes and never his normal browser, windows count although nobody sees them (over ssh there is no desktop), both only go into the log (PP_APP_CHROME: more arguments for the window).
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Pipes;
using System.Net;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Win32;

[assembly: AssemblyTitle("像素工作台")]
[assembly: AssemblyProduct("像素工作台")]
[assembly: AssemblyVersion("1.0.0.0")]

static class Win
{
    public delegate bool EachWindow(IntPtr h, IntPtr p);
    [DllImport("user32.dll")] public static extern bool EnumWindows(EachWindow f, IntPtr p);
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr h, StringBuilder s, int n);
    [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int how);
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint msg, IntPtr w, IntPtr l);
    [DllImport("user32.dll")] public static extern bool AllowSetForegroundWindow(int pid);
}

static class Program
{
    public const string Name = "像素工作台";

    [STAThread]
    static void Main(string[] args)
    {
        string root = FindRoot();
        if (root == null) { MessageBox.Show("这个程序要放在工作台的文件夹里，和 start.mjs 在一起。", Name, MessageBoxButtons.OK, MessageBoxIcon.Warning); return; }
        string id = IdOf(root), cmd = args.Length > 0 ? args[0].TrimStart('-').ToLowerInvariant() : "show";
        bool first;
        using (Mutex one = new Mutex(true, "Local\\PixelPipeline-" + id, out first))
        {
            if (!first) { Win.AllowSetForegroundWindow(-1); Hand(id, cmd); return; }
            if (cmd == "quit" || cmd == "state" || cmd == "restart") return;   // nothing is running
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new Tray(root, id, cmd));
            GC.KeepAlive(one);
        }
    }

    /** the folder with start.mjs: where this program is, or above it */
    static string FindRoot()
    {
        DirectoryInfo d = new FileInfo(Application.ExecutablePath).Directory;
        for (int i = 0; i < 4 && d != null; i++, d = d.Parent) if (File.Exists(Path.Combine(d.FullName, "start.mjs")) && Directory.Exists(Path.Combine(d.FullName, "pixel"))) return d.FullName;
        return null;
    }

    /** another folder is another workbench */
    static string IdOf(string root)
    {
        using (SHA1 h = SHA1.Create()) return BitConverter.ToString(h.ComputeHash(Encoding.UTF8.GetBytes(root.ToLowerInvariant()))).Replace("-", "").Substring(0, 16);
    }

    static void Hand(string id, string cmd)
    {
        try
        {
            using (NamedPipeClientStream p = new NamedPipeClientStream(".", "PixelPipeline-" + id, PipeDirection.Out))
            {
                p.Connect(8000);
                byte[] b = Encoding.UTF8.GetBytes(cmd + "\n");
                p.Write(b, 0, b.Length);
                p.Flush();
                p.WaitForPipeDrain();
            }
        }
        catch (Exception e) { if (Environment.GetEnvironmentVariable("PP_APP_QUIET") != "1") MessageBox.Show("工作台已经开着，但没有回应：" + e.Message + "\n在右下角的图标上点右键，选「退出」，再打开一次。", Program.Name, MessageBoxButtons.OK, MessageBoxIcon.Warning); }
    }
}

class Tray : ApplicationContext
{
    readonly string root, id, data;
    readonly bool quiet = Environment.GetEnvironmentVariable("PP_APP_QUIET") == "1";
    readonly Control ui = new Control();          // to come back to the thread of the menu
    readonly NotifyIcon icon = new NotifyIcon();
    readonly JavaScriptSerializer json = new JavaScriptSerializer();
    readonly object logLock = new object();
    ToolStripMenuItem ownItem, browserItem;
    Process node;
    readonly List<Process> chromes = new List<Process>();   // the window's browser; a moment after the last window was closed the old one may still be ending while the new one begins
    string pixelUrl, vfxUrl, want, chromeExe;
    bool ownWindow = true, ready, leaving, quitting, over, attached;
    DateTime startedAt;
    int falls;
    System.Windows.Forms.Timer again;             // a restart that waits for what is being worked on

    public Tray(string root, string id, string cmd)
    {
        this.root = root; this.id = id; want = cmd;
        string d = Environment.GetEnvironmentVariable("PP_DATA_DIR");
        data = String.IsNullOrEmpty(d) ? Path.Combine(root, "pixel", "data") : d;
        IntPtr handle = ui.Handle;                // (made here, so that it belongs to this thread)
        Win.ShowWindow(handle, 0);                // started "hidden" (the MCP server does): that counts for the first window only, and must not be a message for him
        Directory.CreateDirectory(Path.Combine(data, "logs"));
        try { FileInfo f = new FileInfo(LogFile); if (f.Exists && f.Length > 2000000) { File.Delete(LogFile + ".old"); File.Move(LogFile, LogFile + ".old"); } } catch { }
        Log("—— 打开 " + DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + " ——");
        chromeExe = FindChrome();
        try { object w; Dictionary<string, object> s = Parse(File.ReadAllText(Path.Combine(data, "app.json"))); if (s.TryGetValue("window", out w)) ownWindow = (w as string) != "browser"; } catch { }
        Menu();
        Listen();
        Later(1, Start);                          // (when the program really runs: ending before that does nothing)
    }

    string LogFile { get { return Path.Combine(data, "logs", "workbench.log"); } }
    void Log(string line) { lock (logLock) { try { File.AppendAllText(LogFile, line + "\r\n", new UTF8Encoding(false)); } catch { } } }
    Dictionary<string, object> Parse(string s) { return json.Deserialize<Dictionary<string, object>>(s); }
    void Ui(Action a) { try { ui.BeginInvoke(a); } catch { } }

    // ─── the tray ────────────────────────────────────────────────────────────────

    void Menu()
    {
        ContextMenuStrip m = new ContextMenuStrip();
        ToolStripMenuItem open = new ToolStripMenuItem("打开像素工作台", null, delegate { Do("show"); });
        open.Font = new Font(open.Font, FontStyle.Bold);
        m.Items.Add(open);
        m.Items.Add("打开特效工作台", null, delegate { Do("vfx"); });
        m.Items.Add(new ToolStripSeparator());
        ownItem = new ToolStripMenuItem("用独立窗口打开", null, delegate { Do("own"); });
        browserItem = new ToolStripMenuItem("用浏览器打开", null, delegate { Do("browser"); });
        if (chromeExe != null) m.Items.Add(ownItem);
        m.Items.Add(browserItem);
        m.Items.Add(new ToolStripSeparator());
        m.Items.Add("重启", null, delegate { Do("restart"); });
        m.Items.Add("看日志", null, delegate { Do("log"); });
        m.Items.Add(new ToolStripSeparator());
        m.Items.Add("退出", null, delegate { Do("quit"); });
        Checks();
        icon.ContextMenuStrip = m;
        icon.Text = Program.Name + "（正在打开…）";
        using (Stream s = Assembly.GetExecutingAssembly().GetManifestResourceStream("app.ico")) icon.Icon = s == null ? SystemIcons.Application : new Icon(s, SystemInformation.SmallIconSize);
        icon.DoubleClick += delegate { Do("show"); };
        icon.Visible = true;
    }
    void Checks() { ownItem.Checked = ownWindow && chromeExe != null; browserItem.Checked = !ownItem.Checked; }
    void Note(string text) { Log("[提示] " + text); if (!quiet) icon.ShowBalloonTip(4000, Program.Name, text, ToolTipIcon.Info); }
    void Say(string text) { Log("[消息] " + text); if (!quiet) MessageBox.Show(text, Program.Name, MessageBoxButtons.OK, MessageBoxIcon.Warning); }
    bool Ask(string text) { Log("[问] " + text); return !quiet && MessageBox.Show(text, Program.Name, MessageBoxButtons.YesNo, MessageBoxIcon.Question, MessageBoxDefaultButton.Button2) == DialogResult.Yes; }

    /** commands of a second start */
    void Listen()
    {
        Thread t = new Thread(delegate()
        {
            for (; ; )
            {
                try
                {
                    using (NamedPipeServerStream p = new NamedPipeServerStream("PixelPipeline-" + id, PipeDirection.In, 1))
                    {
                        p.WaitForConnection();
                        string cmd = new StreamReader(p, Encoding.UTF8).ReadLine();
                        if (cmd != null) Ui(delegate { Do(cmd.Trim()); });
                    }
                }
                catch (Exception e) { Log("pipe: " + e.Message); Thread.Sleep(500); }
            }
        });
        t.IsBackground = true;
        t.Start();
    }

    void Do(string cmd)
    {
        if (over) return;
        switch (cmd)
        {
            case "vfx": Open(true); break;
            case "own": case "browser":
                ownWindow = cmd == "own";
                Checks();
                try { File.WriteAllText(Path.Combine(data, "app.json"), json.Serialize(new Dictionary<string, object> { { "window", cmd } })); } catch (Exception e) { Log(e.Message); }
                Open(false);
                break;
            case "restart": if (ready) { icon.Text = Program.Name + "（正在重启…）"; Tell("restart"); } break;
            case "log": try { Process.Start("notepad.exe", "\"" + LogFile + "\""); } catch (Exception e) { Say(e.Message); } break;
            case "state": State(); break;
            case "quit": Quit(); break;
            default: Open(false); break;
        }
    }

    // ─── start.mjs ───────────────────────────────────────────────────────────────

    /** the one that comes with the package (tools/pack), else the one of this computer */
    static string FindNode(string root)
    {
        string own = Path.Combine(root, "runtime", "node.exe");
        if (File.Exists(own)) return own;
        List<string> dirs = new List<string>((Environment.GetEnvironmentVariable("PATH") ?? "").Split(';'));
        try { using (RegistryKey k = Registry.LocalMachine.OpenSubKey("SOFTWARE\\Node.js")) if (k != null) dirs.Add(k.GetValue("InstallPath") as string); } catch { }
        dirs.Add(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "nodejs"));
        foreach (string d in dirs) try { string f = String.IsNullOrEmpty(d) ? null : Path.Combine(d.Trim().Trim('"'), "node.exe"); if (f != null && File.Exists(f)) return f; } catch { }
        return null;
    }

    void Start()
    {
        string exe = Environment.GetEnvironmentVariable("PP_APP_NODE") ?? FindNode(root);   // (PP_APP_NODE: for the test)
        if (exe == null || !File.Exists(exe))
        {
            Log("[没有 Node.js]");
            if (Ask("这台电脑上没有 Node.js，工作台要靠它运行。\n\n要现在打开下载页吗？装好（一路点下一步）以后再双击这个图标。")) Browse("https://nodejs.org/zh-cn/download");
            End();
            return;
        }
        ProcessStartInfo i = new ProcessStartInfo(exe, "start.mjs --no-open");
        i.WorkingDirectory = root;
        i.UseShellExecute = false;
        i.CreateNoWindow = true;
        i.RedirectStandardInput = i.RedirectStandardOutput = i.RedirectStandardError = true;
        i.StandardOutputEncoding = i.StandardErrorEncoding = Encoding.UTF8;
        i.EnvironmentVariables["PP_APP"] = "1";
        startedAt = DateTime.Now;
        Process p = node = new Process();
        p.StartInfo = i;
        p.EnableRaisingEvents = true;
        p.OutputDataReceived += delegate(object s, DataReceivedEventArgs e) { Line(e.Data); };
        p.ErrorDataReceived += delegate(object s, DataReceivedEventArgs e) { Line(e.Data); };
        p.Exited += delegate { Ui(delegate { Gone(p); }); };
        try { p.Start(); p.BeginOutputReadLine(); p.BeginErrorReadLine(); }
        catch (Exception e) { Say("工作台打不开：" + e.Message); End(); }
    }

    void Line(string s)
    {
        if (s == null) return;
        if (!s.StartsWith("@@ ")) { Log(s); return; }
        Log("[app] " + s.Substring(3));
        try { Dictionary<string, object> d = Parse(s.Substring(3)); Ui(delegate { Heard(d); }); } catch (Exception e) { Log(e.Message); }
    }
    static string Str(Dictionary<string, object> d, string k) { object v; return d.TryGetValue(k, out v) ? v as string : null; }

    void Heard(Dictionary<string, object> d)
    {
        if (d.ContainsKey("already")) { attached = true; pixelUrl = Str(d, "already"); AskVfx(); Open(false); return; }
        if (d.ContainsKey("taken")) { over = true; Say("像素工作台要用的 " + d["taken"] + " 端口被" + Who(Convert.ToInt32(d["taken"])) + "占着，打不开。\n\n关掉它，再双击这个图标。"); End(); return; }
        if (d.ContainsKey("failed"))
        {
            icon.Text = Program.Name;
            Say(Str(d, "failed") + (ready ? "" : "\n\n日志在：" + LogFile));
            if (!ready) { leaving = true; Tell("quit now"); }
            return;
        }
        if (d.ContainsKey("busy"))
        {
            List<string> l = new List<string>();
            foreach (object o in (System.Collections.IEnumerable)d["busy"]) l.Add(Convert.ToString(o));
            string what = "「" + String.Join("、", l.ToArray()) + "」";
            if (d.ContainsKey("quit"))
            {
                if (leaving) { Later(600, delegate { Tell(DateTime.Now - leftAt > TimeSpan.FromSeconds(15) ? "quit now" : "quit"); }); return; }   // the last saves
                if (!quitting) return;
                if (Ask(what + "还在进行，现在退出就白做了。\n\n要现在就退出吗？")) CloseWindows(); else quitting = false;
                return;
            }
            if (again == null) Note("等" + what + "做完就重启");
            else again.Dispose();
            again = Later(3000, delegate { Tell("restart"); });
            return;
        }
        if (d.ContainsKey("free")) { if (quitting) CloseWindows(); return; }
        if (d.ContainsKey("pixel"))
        {
            pixelUrl = Str(d, "pixel"); vfxUrl = Str(d, "vfx");
            icon.Text = Program.Name;
            again = null;
            if (d.ContainsKey("again")) Note("重启好了");
            if (ready) return;
            ready = true;
            falls = 0;
            First();
        }
    }

    System.Windows.Forms.Timer Later(int ms, Action a)
    {
        System.Windows.Forms.Timer t = new System.Windows.Forms.Timer();
        t.Interval = ms;
        t.Tick += delegate { t.Stop(); t.Dispose(); if (!over) a(); };
        t.Start();
        return t;
    }

    void Tell(string cmd)
    {
        try { byte[] b = Encoding.ASCII.GetBytes(cmd + "\n"); node.StandardInput.BaseStream.Write(b, 0, b.Length); node.StandardInput.BaseStream.Flush(); }
        catch (Exception e) { Log("start.mjs: " + e.Message); }
    }

    /** start.mjs has ended */
    void Gone(Process p)
    {
        if (p != node || over) return;
        int code = -1;
        try { code = p.ExitCode; } catch { }
        Log("[app] start.mjs 结束了（" + code + "）");
        if (attached) { Later(1500, End); return; }       // somebody else runs the servers: only the window was wanted
        if (leaving) { End(); return; }
        ready = false;
        if (DateTime.Now - startedAt > TimeSpan.FromSeconds(30)) falls = 0;
        if (++falls > 2) { Say("工作台起不来。\n\n日志在：" + LogFile); End(); return; }
        Later(800, Start);
    }

    /** who listens on a port, in words */
    static string Who(int port)
    {
        try
        {
            ProcessStartInfo i = new ProcessStartInfo("netstat.exe", "-ano -p TCP");
            i.UseShellExecute = false; i.CreateNoWindow = true; i.RedirectStandardOutput = true;
            using (Process p = Process.Start(i))
            {
                string all = p.StandardOutput.ReadToEnd();
                foreach (string l in all.Split('\n'))
                {
                    string[] w = l.Trim().Split(new char[] { ' ' }, StringSplitOptions.RemoveEmptyEntries);
                    if (w.Length >= 5 && w[1].EndsWith(":" + port) && w[2].EndsWith(":0")) return "「" + Process.GetProcessById(int.Parse(w[4])).ProcessName + "」";
                }
            }
        }
        catch { }
        return "别的程序";
    }

    // ─── the window ──────────────────────────────────────────────────────────────

    /** Chrome, else Edge. (Other browsers made from Chromium call their program chrome.exe too and register it under that name: only the real folders count) */
    static string FindChrome()
    {
        foreach (string[] b in new string[][] { new string[] { "chrome.exe", "Google\\Chrome\\Application" }, new string[] { "msedge.exe", "Microsoft\\Edge\\Application" } })
        {
            foreach (string v in new string[] { "ProgramW6432", "ProgramFiles", "ProgramFiles(x86)", "LocalAppData" })
            {
                string d = Environment.GetEnvironmentVariable(v), f = String.IsNullOrEmpty(d) ? null : Path.Combine(d, b[1], b[0]);
                if (f != null && File.Exists(f)) return f;
            }
            foreach (RegistryKey r in new RegistryKey[] { Registry.LocalMachine, Registry.CurrentUser })
                try { using (RegistryKey k = r.OpenSubKey("SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\" + b[0])) { string f = k == null ? null : (k.GetValue("") as string ?? "").Trim('"'); if (!String.IsNullOrEmpty(f) && f.IndexOf(b[1], StringComparison.OrdinalIgnoreCase) >= 0 && File.Exists(f)) return f; } } catch { }
        }
        return null;
    }
    string Profile { get { return Path.Combine(data, "app-window"); } }

    /** The first time: the small settings of the pages (last form, view switches) are in the browser he used until now. A page there sends them, then the window opens. */
    void First()
    {
        string there = Path.Combine(root, "vfx", "vfx-studio", "projects", ".page-settings.json");
        if (!ownWindow || chromeExe == null || vfxUrl == null || quiet || File.Exists(Path.Combine(data, "page-settings.json")) || !Directory.Exists(Path.Combine(data, "library"))) { Open(want == "vfx"); return; }
        string vfx = new Uri(vfxUrl).GetLeftPart(UriPartial.Authority);
        Browse(pixelUrl + "shared/take.html?next=" + Uri.EscapeDataString(vfx + "/pp-shared/take.html"));
        DateTime t = DateTime.Now;
        Action look = null;
        look = delegate { if (File.Exists(there) || DateTime.Now - t > TimeSpan.FromSeconds(12)) Open(want == "vfx"); else Later(300, look); };
        look();
    }

    void Open(bool vfx) { Open(vfx, true); }
    void Open(bool vfx, bool retry)
    {
        string url = vfx ? vfxUrl : pixelUrl;
        if (url == null) { want = vfx ? "vfx" : "show"; return; }       // still starting: it opens by itself
        if (!ownWindow || chromeExe == null) { Browse(url); return; }
        string loading = new Uri(url).Authority;          // the title until the page is there
        foreach (IntPtr h in Windows()) if (Title(h).StartsWith(vfx ? "VFX Studio" : Program.Name) || Title(h).StartsWith(loading)) { if (Win.IsIconic(h)) Win.ShowWindow(h, 9); Win.SetForegroundWindow(h); Log("[窗口] 叫到前面"); return; }
        bool fresh = !Directory.Exists(Profile);
        try
        {
            ProcessStartInfo i = new ProcessStartInfo(chromeExe, "--app=" + url + " --user-data-dir=\"" + Profile + "\" --no-first-run --no-default-browser-check --disable-sync --disable-background-mode --hide-crash-restore-bubble" + (fresh ? " --window-size=1500,940" : "") + (quiet ? " " + Environment.GetEnvironmentVariable("PP_APP_CHROME") : ""));
            i.UseShellExecute = false;
            Process p = Process.Start(i);
            chromes.Add(p);                                     // (one runs already: this one only hands over and ends)
            Log("[窗口] " + url);
            // it handed over to one that was just ending: nothing came
            if (retry) Later(4000, delegate { if (!quitting && !leaving && Windows().Count == 0 && Alive().Count == 0 && p.ExitCode == 0 && p.ExitTime - p.StartTime < TimeSpan.FromSeconds(2.5)) Open(vfx, false); });
        }
        catch (Exception e) { Log(e.Message); Browse(url); }
    }

    void Browse(string url)
    {
        Log("[浏览器] " + url);
        if (quiet) return;
        try { Process.Start(url); } catch (Exception e) { Say("浏览器打不开，自己在浏览器里输入：" + url + "\n（" + e.Message + "）"); }
    }

    List<uint> Alive()
    {
        chromes.RemoveAll(delegate(Process p) { return p.HasExited; });
        List<uint> l = new List<uint>();
        foreach (Process p in chromes) l.Add((uint)p.Id);
        return l;
    }

    /** the windows of the browser with our own profile folder (never his other ones) */
    List<IntPtr> Windows()
    {
        List<IntPtr> l = new List<IntPtr>();
        List<uint> mine = Alive();
        if (mine.Count == 0) return l;
        Win.EnumWindows(delegate(IntPtr h, IntPtr p)
        {
            uint pid;
            Win.GetWindowThreadProcessId(h, out pid);
            StringBuilder c = new StringBuilder(64);
            if (mine.Contains(pid) && (quiet || Win.IsWindowVisible(h)) && Win.GetClassName(h, c, 64) > 0 && c.ToString().StartsWith("Chrome_WidgetWin") && Title(h) != "") l.Add(h);
            return true;
        }, IntPtr.Zero);
        return l;
    }
    static string Title(IntPtr h) { StringBuilder s = new StringBuilder(300); Win.GetWindowText(h, s, 300); return s.ToString(); }

    /** the workbench was started with start.cmd: its VFX address */
    void AskVfx()
    {
        try { using (WebClient w = new WebClient()) { w.Encoding = Encoding.UTF8; vfxUrl = Str(Parse(w.DownloadString(pixelUrl + "api/info")), "vfxUrl"); } } catch (Exception e) { Log(e.Message); }
    }

    // ─── 退出 ────────────────────────────────────────────────────────────────────
    // Is something being worked on? → the windows close (the page can still save, and asks when something isn't saved) → the servers end → this ends.

    DateTime leftAt;
    void Quit()
    {
        if (attached || node == null || node.HasExited || !ready) { leaving = true; leftAt = DateTime.Now; if (node != null && !node.HasExited) Tell("quit now"); else End(); Later(8000, Force); return; }
        if (quitting || leaving) return;
        quitting = true;
        Tell("ask");
        Later(9000, delegate { if (quitting && !leaving && !closing) { quitting = false; Note("工作台没有回应，再点一次「退出」"); } });
    }
    bool closing;
    void CloseWindows()
    {
        closing = true;
        foreach (IntPtr h in Windows()) Win.PostMessage(h, 0x0010, IntPtr.Zero, IntPtr.Zero);   // WM_CLOSE, like the ×
        DateTime t = DateTime.Now;
        Action look = null;
        look = delegate
        {
            List<IntPtr> l = Windows();
            if (l.Count == 0) { closing = false; leaving = true; leftAt = DateTime.Now; Later(500, delegate { Tell("quit"); }); Later(25000, Force); return; }
            if (DateTime.Now - t < TimeSpan.FromSeconds(4)) { Later(200, look); return; }
            // it asks whether to leave: he has something that isn't saved
            closing = quitting = false;
            Win.SetForegroundWindow(l[0]);
            Note("窗口里还有没保存的东西，先不退出。保存以后再点「退出」");
        };
        look();
    }

    /** it doesn't end by itself: it and what it started, nothing else. (taskkill first and waited for: once the parent is gone its children are not found any more) */
    void Force()
    {
        if (over) return;
        try
        {
            if (node != null && !node.HasExited)
            {
                Log("[app] 不肯结束，强制关掉");
                ProcessStartInfo i = new ProcessStartInfo("taskkill.exe", "/PID " + node.Id + " /T /F");
                i.UseShellExecute = false; i.CreateNoWindow = true;
                using (Process p = Process.Start(i)) p.WaitForExit(10000);
            }
        }
        catch (Exception e) { Log(e.Message); }
        End();
    }

    void End()
    {
        if (over && !icon.Visible) return;
        over = true;
        icon.Visible = false;
        icon.Dispose();
        Log("—— 退出 " + DateTime.Now.ToString("HH:mm:ss") + " ——");
        ExitThread();
    }

    void State()
    {
        List<string> w = new List<string>();
        uint owner = 0;
        foreach (IntPtr h in Windows()) { w.Add(Title(h)); Win.GetWindowThreadProcessId(h, out owner); }
        Dictionary<string, object> s = new Dictionary<string, object> {
            { "ready", ready }, { "pixel", pixelUrl }, { "vfx", vfxUrl }, { "window", ownWindow ? "own" : "browser" }, { "browserExe", chromeExe }, { "windows", w }, { "pid", Process.GetCurrentProcess().Id },
            { "node", node == null || node.HasExited ? 0 : node.Id }, { "chrome", (int)owner }, { "at", DateTime.Now.Ticks.ToString() }
        };
        try { File.WriteAllText(Path.Combine(data, "app-state.json"), json.Serialize(s)); } catch (Exception e) { Log(e.Message); }
    }
}
