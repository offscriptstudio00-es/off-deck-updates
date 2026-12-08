# Off Deck — ayudante de Windows
# Lo arranca el agente (server.js). Lee órdenes en JSON por la entrada estándar
# y escribe datos en JSON (una línea por mensaje) por la salida estándar.
#   Salida:  {"t":"net",...} {"t":"gpu",...} {"t":"media",...} {"t":"vol",...} {"t":"ok"/"err","id":..}
#   Entrada: {"id":1,"cmd":"media","op":"next|prev|toggle"}
#            {"id":2,"cmd":"vol","level":0.42}   {"id":3,"cmd":"mute"}
#            {"id":4,"cmd":"keys","vk":[17,16,27]}

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
$out = [Console]::Out

function Send($obj) {
  $out.WriteLine(($obj | ConvertTo-Json -Compress -Depth 6))
  $out.Flush()
}

# ---------- volumen y teclas (Core Audio + user32) ----------
Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
namespace OffDeck {
  [Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioEndpointVolume {
    int f(); int g(); int h(); int i();
    int SetMasterVolumeLevelScalar(float fLevel, Guid pguidEventContext);
    int j();
    int GetMasterVolumeLevelScalar(out float pfLevel);
    int k(); int l(); int m(); int n();
    int SetMute([MarshalAs(UnmanagedType.Bool)] bool bMute, Guid pguidEventContext);
    int GetMute(out bool pbMute);
  }
  [Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDevice { int Activate(ref Guid id, int clsCtx, int activationParams, out IAudioEndpointVolume aev); }
  [Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDeviceEnumerator { int f(); int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice endpoint); }
  [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumeratorComObject { }

  public static class Audio {
    // flow 0 = altavoces (eRender), 1 = micrófono (eCapture)
    static IAudioEndpointVolume Vol(int flow) {
      var enumerator = new MMDeviceEnumeratorComObject() as IMMDeviceEnumerator;
      IMMDevice dev = null;
      Marshal.ThrowExceptionForHR(enumerator.GetDefaultAudioEndpoint(flow, flow == 0 ? 1 : 0, out dev));
      IAudioEndpointVolume epv = null;
      var epvid = typeof(IAudioEndpointVolume).GUID;
      Marshal.ThrowExceptionForHR(dev.Activate(ref epvid, 23, 0, out epv));
      return epv;
    }
    public static float GetVolume(int flow) { float v; Marshal.ThrowExceptionForHR(Vol(flow).GetMasterVolumeLevelScalar(out v)); return v; }
    public static void SetVolume(int flow, float v) { Marshal.ThrowExceptionForHR(Vol(flow).SetMasterVolumeLevelScalar(v, Guid.Empty)); }
    public static bool GetMute(int flow) { bool m; Marshal.ThrowExceptionForHR(Vol(flow).GetMute(out m)); return m; }
    public static void SetMute(int flow, bool m) { Marshal.ThrowExceptionForHR(Vol(flow).SetMute(m, Guid.Empty)); }
  }

  // Ventanas: traer al frente una app ya abierta, o minimizarla si ya está delante
  public static class Win {
    delegate bool EnumProc(IntPtr h, IntPtr l);
    [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc cb, IntPtr l);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, uint cmd);
    [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int idx);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, System.Text.StringBuilder sb, int max);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] static extern bool BringWindowToTop(IntPtr h);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int cmd);
    [DllImport("user32.dll")] static extern bool AttachThreadInput(uint a, uint b, bool attach);
    [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int attr, out int val, int size);

    static string Norm(string s) {
      var sb = new System.Text.StringBuilder();
      foreach (char c in (s ?? "").ToLowerInvariant()) if (char.IsLetterOrDigit(c)) sb.Append(c);
      return sb.ToString();
    }

    // Nombre del proceso de la ventana activa (para cambiar de página automáticamente)
    // y última ventana "del usuario" (no de Off Deck) para el gestor de ventanas.
    static IntPtr lastUser = IntPtr.Zero;
    public static string ForegroundProcess() {
      IntPtr h = GetForegroundWindow();
      if (h == IntPtr.Zero) return "";
      uint pid; GetWindowThreadProcessId(h, out pid);
      string n;
      try { n = System.Diagnostics.Process.GetProcessById((int)pid).ProcessName; } catch { return ""; }
      string k = Norm(n);
      if (k != "offdeck" && k != "electron" && k != "powershell" && k != "explorer" && k != "shellexperiencehost" && k != "searchhost" && k != "startmenuexperiencehost") lastUser = h;
      return n;
    }

    // ---------- gestor de ventanas ----------
    [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
    [StructLayout(LayoutKind.Sequential)] struct MONITORINFO { public int cbSize; public RECT rcMonitor; public RECT rcWork; public uint dwFlags; }
    delegate bool MonitorEnumProc(IntPtr hMon, IntPtr hdc, ref RECT r, IntPtr data);
    [DllImport("user32.dll")] static extern bool EnumDisplayMonitors(IntPtr hdc, IntPtr clip, MonitorEnumProc cb, IntPtr data);
    [DllImport("user32.dll")] static extern bool GetMonitorInfo(IntPtr hMon, ref MONITORINFO mi);
    [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr h, uint flags);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int hgt, uint flags);
    [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr h);
    [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, uint msg, IntPtr w, IntPtr l);

    static RECT WorkOf(IntPtr hMon) { var mi = new MONITORINFO(); mi.cbSize = Marshal.SizeOf(typeof(MONITORINFO)); GetMonitorInfo(hMon, ref mi); return mi.rcWork; }
    static void Place(IntPtr h, int x, int y, int w, int hh) { if (IsZoomed(h) || IsIconic(h)) ShowWindow(h, 9); SetWindowPos(h, IntPtr.Zero, x, y, w, hh, 0x0004 | 0x0040); }

    public static string WinOp(string op) {
      IntPtr h = (lastUser != IntPtr.Zero && IsWindow(lastUser)) ? lastUser : GetForegroundWindow();
      if (h == IntPtr.Zero) return "";
      var title = new System.Text.StringBuilder(256); GetWindowText(h, title, 256);
      IntPtr mon = MonitorFromWindow(h, 2);
      RECT wa = WorkOf(mon); int W = wa.R - wa.L, H = wa.B - wa.T;
      RECT r; GetWindowRect(h, out r);
      switch (op) {
        case "next": {
          var mons = new System.Collections.Generic.List<IntPtr>();
          EnumDisplayMonitors(IntPtr.Zero, IntPtr.Zero, delegate (IntPtr m, IntPtr dc, ref RECT rr, IntPtr d) { mons.Add(m); return true; }, IntPtr.Zero);
          if (mons.Count < 2) return title.ToString();
          int i = mons.IndexOf(mon); IntPtr dst = mons[(i + 1) % mons.Count];
          RECT d2 = WorkOf(dst); bool max = IsZoomed(h);
          int w = Math.Min(r.R - r.L, d2.R - d2.L), hh = Math.Min(r.B - r.T, d2.B - d2.T);
          double fx = W > 0 ? (double)(r.L - wa.L) / W : 0, fy = H > 0 ? (double)(r.T - wa.T) / H : 0;
          Place(h, d2.L + (int)(fx * (d2.R - d2.L)), d2.T + (int)(fy * (d2.B - d2.T)), w, hh);
          if (max) ShowWindow(h, 3);
          break; }
        case "left": Place(h, wa.L, wa.T, W / 2, H); break;
        case "right": Place(h, wa.L + W / 2, wa.T, W - W / 2, H); break;
        case "max": ShowWindow(h, IsZoomed(h) ? 9 : 3); break;
        case "min": ShowWindow(h, 6); break;
        case "center": { int w = Math.Min(r.R - r.L, W), hh = Math.Min(r.B - r.T, H); Place(h, wa.L + (W - w) / 2, wa.T + (H - hh) / 2, w, hh); break; }
        case "close": PostMessage(h, 0x0010, IntPtr.Zero, IntPtr.Zero); break;
        default: return "";
      }
      return title.ToString();
    }

    public static string Toggle(string[] names) {
      var keys = new System.Collections.Generic.List<string>();
      foreach (var n in names) { var k = Norm(n); if (k.Length >= 3) keys.Add(k); }
      if (keys.Count == 0) return "none";
      IntPtr found = IntPtr.Zero;
      EnumWindows(delegate (IntPtr h, IntPtr l) {
        if (!IsWindowVisible(h)) return true;
        if (GetWindow(h, 4) != IntPtr.Zero) return true;                       // ventanas hijas/diálogos
        if ((GetWindowLong(h, -20) & 0x80) != 0) return true;                 // ventanas de herramientas
        int cloaked;
        if (DwmGetWindowAttribute(h, 14, out cloaked, 4) == 0 && cloaked != 0) return true;
        var title = new System.Text.StringBuilder(256);
        GetWindowText(h, title, 256);
        if (title.Length == 0) return true;
        uint pid; GetWindowThreadProcessId(h, out pid);
        string pname;
        try { pname = System.Diagnostics.Process.GetProcessById((int)pid).ProcessName; } catch { return true; }
        string pn = Norm(pname), tn = Norm(title.ToString());
        foreach (var k in keys) {
          bool match = pn.Contains(k) || (pn.Length >= 4 && k.Contains(pn)) || (pn == "applicationframehost" && tn.Contains(k));
          if (match) { found = h; return false; }
        }
        return true;
      }, IntPtr.Zero);
      if (found == IntPtr.Zero) return "none";
      if (GetForegroundWindow() == found && !IsIconic(found)) { ShowWindow(found, 6); return "minimized"; }
      if (IsIconic(found)) ShowWindow(found, 9); else ShowWindow(found, 5);
      IntPtr fg = GetForegroundWindow();
      uint fgPid; uint fgThread = GetWindowThreadProcessId(fg, out fgPid), me = GetCurrentThreadId();
      if (fgThread != 0 && fgThread != me) AttachThreadInput(me, fgThread, true);
      BringWindowToTop(found); SetForegroundWindow(found);
      if (fgThread != 0 && fgThread != me) AttachThreadInput(me, fgThread, false);
      return "focused";
    }
  }

  // ---------- Mezclador por app y dispositivos de salida (Core Audio) ----------
  [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDeviceEnumeratorFull {
    [PreserveSig] int EnumAudioEndpoints(int dataFlow, int stateMask, out IMMDeviceCollection devices);
    [PreserveSig] int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDeviceFull endpoint);
  }
  [ComImport, Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDeviceCollection {
    [PreserveSig] int GetCount(out int count);
    [PreserveSig] int Item(int index, out IMMDeviceFull device);
  }
  [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDeviceFull {
    [PreserveSig] int Activate(ref Guid iid, int clsCtx, IntPtr p, [MarshalAs(UnmanagedType.IUnknown)] out object o);
    [PreserveSig] int OpenPropertyStore(int access, out IPropertyStore store);
    [PreserveSig] int GetId([MarshalAs(UnmanagedType.LPWStr)] out string id);
  }
  [ComImport, Guid("886d8eeb-8cf2-4446-8d02-cdba1dbdcf99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IPropertyStore {
    [PreserveSig] int GetCount(out int c);
    [PreserveSig] int GetAt(int i, out PROPERTYKEY k);
    [PreserveSig] int GetValue(ref PROPERTYKEY key, out PROPVARIANT v);
  }
  [StructLayout(LayoutKind.Sequential)] struct PROPERTYKEY { public Guid fmtid; public int pid; }
  [StructLayout(LayoutKind.Sequential)] struct PROPVARIANT { public ushort vt; public ushort r1, r2, r3; public IntPtr p; public IntPtr p2; }

  [ComImport, Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioSessionManager2 {
    [PreserveSig] int GetAudioSessionControl();
    [PreserveSig] int GetSimpleAudioVolume();
    [PreserveSig] int GetSessionEnumerator(out IAudioSessionEnumerator e);
  }
  [ComImport, Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioSessionEnumerator {
    [PreserveSig] int GetCount(out int c);
    [PreserveSig] int GetSession(int i, out IAudioSessionControl2 s);
  }
  [ComImport, Guid("bfb7ff88-7239-4fc9-8fa2-07c950be9c6d"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioSessionControl2 {
    [PreserveSig] int GetState(out int state);
    [PreserveSig] int GetDisplayName([MarshalAs(UnmanagedType.LPWStr)] out string name);
    [PreserveSig] int SetDisplayName();
    [PreserveSig] int GetIconPath();
    [PreserveSig] int SetIconPath();
    [PreserveSig] int GetGroupingParam();
    [PreserveSig] int SetGroupingParam();
    [PreserveSig] int RegisterAudioSessionNotification();
    [PreserveSig] int UnregisterAudioSessionNotification();
    [PreserveSig] int GetSessionIdentifier();
    [PreserveSig] int GetSessionInstanceIdentifier();
    [PreserveSig] int GetProcessId(out uint pid);
    [PreserveSig] int IsSystemSoundsSession();
  }
  [ComImport, Guid("87CE5498-68D6-44E5-9215-6DA47EF883D8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface ISimpleAudioVolume {
    [PreserveSig] int SetMasterVolume(float level, ref Guid ctx);
    [PreserveSig] int GetMasterVolume(out float level);
    [PreserveSig] int SetMute([MarshalAs(UnmanagedType.Bool)] bool mute, ref Guid ctx);
    [PreserveSig] int GetMute([MarshalAs(UnmanagedType.Bool)] out bool mute);
  }
  [ComImport, Guid("f8679f50-850a-41cf-9c72-430f290290c8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IPolicyConfig {
    [PreserveSig] int GetMixFormat(); [PreserveSig] int GetDeviceFormat(); [PreserveSig] int ResetDeviceFormat(); [PreserveSig] int SetDeviceFormat();
    [PreserveSig] int GetProcessingPeriod(); [PreserveSig] int SetProcessingPeriod(); [PreserveSig] int GetShareMode(); [PreserveSig] int SetShareMode();
    [PreserveSig] int GetPropertyValue(); [PreserveSig] int SetPropertyValue();
    [PreserveSig] int SetDefaultEndpoint([MarshalAs(UnmanagedType.LPWStr)] string id, int role);
  }
  [ComImport, Guid("870af99c-171d-4f9e-af0d-e63df40c2bc9")] class CPolicyConfigClient { }

  public class AppSession { public string name { get; set; } public float level { get; set; } public bool muted { get; set; } public bool active { get; set; } }
  public class AudioDev { public string id { get; set; } public string name { get; set; } public bool isDefault { get; set; } }

  public static class Mixer {
    static IMMDeviceEnumeratorFull Enum() { return (IMMDeviceEnumeratorFull)(new MMDeviceEnumeratorComObject()); }

    static string SessionName(IAudioSessionControl2 c) {
      if (c.IsSystemSoundsSession() == 0) return "Sonidos del sistema";
      uint pid; c.GetProcessId(out pid);
      try {
        var p = System.Diagnostics.Process.GetProcessById((int)pid);
        try { var d = p.MainModule.FileVersionInfo.FileDescription; if (!string.IsNullOrWhiteSpace(d)) return d.Trim(); } catch { }
        return p.ProcessName;
      } catch { return null; }
    }

    static System.Collections.Generic.List<IAudioSessionControl2> Sessions() {
      var list = new System.Collections.Generic.List<IAudioSessionControl2>();
      IMMDeviceFull dev;
      Marshal.ThrowExceptionForHR(Enum().GetDefaultAudioEndpoint(0, 1, out dev));
      var iid = typeof(IAudioSessionManager2).GUID; object o;
      Marshal.ThrowExceptionForHR(dev.Activate(ref iid, 23, IntPtr.Zero, out o));
      IAudioSessionEnumerator e;
      Marshal.ThrowExceptionForHR(((IAudioSessionManager2)o).GetSessionEnumerator(out e));
      int n; e.GetCount(out n);
      for (int i = 0; i < n; i++) { IAudioSessionControl2 c; if (e.GetSession(i, out c) == 0 && c != null) list.Add(c); }
      return list;
    }

    // Lista agrupada por nombre (Chrome tiene varias sesiones: se ven como una)
    public static AppSession[] List() {
      var map = new System.Collections.Generic.Dictionary<string, AppSession>();
      foreach (var c in Sessions()) {
        int st; c.GetState(out st);
        if (st == 2) continue;                          // caducada
        string name = SessionName(c); if (name == null) continue;
        var v = (ISimpleAudioVolume)c;
        float lvl; bool m; v.GetMasterVolume(out lvl); v.GetMute(out m);
        AppSession a;
        if (!map.TryGetValue(name, out a)) { a = new AppSession(); a.name = name; a.level = lvl; a.muted = m; map[name] = a; }
        if (st == 1) a.active = true;
      }
      var arr = new AppSession[map.Count]; map.Values.CopyTo(arr, 0);
      return arr;
    }
    public static void SetLevel(string name, float level) {
      Guid g = Guid.Empty;
      foreach (var c in Sessions()) if (SessionName(c) == name) ((ISimpleAudioVolume)c).SetMasterVolume(Math.Max(0f, Math.Min(1f, level)), ref g);
    }
    public static void ToggleMute(string name) {
      Guid g = Guid.Empty; int target = -1;
      foreach (var c in Sessions()) if (SessionName(c) == name) {
        var v = (ISimpleAudioVolume)c;
        if (target < 0) { bool m; v.GetMute(out m); target = m ? 0 : 1; }
        v.SetMute(target == 1, ref g);
      }
    }

    public static AudioDev[] Outputs() {
      var en = Enum();
      string defId = null;
      IMMDeviceFull def;
      if (en.GetDefaultAudioEndpoint(0, 1, out def) == 0) def.GetId(out defId);
      IMMDeviceCollection col;
      Marshal.ThrowExceptionForHR(en.EnumAudioEndpoints(0, 1, out col));
      int n; col.GetCount(out n);
      var list = new System.Collections.Generic.List<AudioDev>();
      var key = new PROPERTYKEY(); key.fmtid = new Guid("a45c254e-df1c-4efd-8020-67d146a850e0"); key.pid = 14;
      for (int i = 0; i < n; i++) {
        IMMDeviceFull d; if (col.Item(i, out d) != 0) continue;
        string id; d.GetId(out id);
        string name = id;
        IPropertyStore ps;
        if (d.OpenPropertyStore(0, out ps) == 0) {
          PROPVARIANT pv;
          if (ps.GetValue(ref key, out pv) == 0 && pv.vt == 31 && pv.p != IntPtr.Zero) name = Marshal.PtrToStringUni(pv.p);
        }
        var a = new AudioDev(); a.id = id; a.name = name; a.isDefault = id == defId;
        list.Add(a);
      }
      return list.ToArray();
    }
    public static void SetDefaultOutput(string id) {
      var pc = (IPolicyConfig)(new CPolicyConfigClient());
      for (int role = 0; role < 3; role++) Marshal.ThrowExceptionForHR(pc.SetDefaultEndpoint(id, role));
    }
  }

  // ---------- Brillo por DDC/CI (monitores externos) ----------
  public static class Brightness {
    delegate bool MonitorEnumProc(IntPtr hMon, IntPtr hdc, IntPtr rect, IntPtr data);
    [DllImport("user32.dll")] static extern bool EnumDisplayMonitors(IntPtr hdc, IntPtr clip, MonitorEnumProc cb, IntPtr data);
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct PHYSICAL_MONITOR { public IntPtr h; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string desc; }
    [DllImport("dxva2.dll")] static extern bool GetNumberOfPhysicalMonitorsFromHMONITOR(IntPtr h, out uint n);
    [DllImport("dxva2.dll")] static extern bool GetPhysicalMonitorsFromHMONITOR(IntPtr h, uint n, [Out] PHYSICAL_MONITOR[] arr);
    [DllImport("dxva2.dll")] static extern bool GetMonitorBrightness(IntPtr h, out uint min, out uint cur, out uint max);
    [DllImport("dxva2.dll")] static extern bool SetMonitorBrightness(IntPtr h, uint v);
    [DllImport("dxva2.dll")] static extern bool DestroyPhysicalMonitors(uint n, PHYSICAL_MONITOR[] arr);

    static void Each(Func<IntPtr, bool> fn) {
      EnumDisplayMonitors(IntPtr.Zero, IntPtr.Zero, delegate (IntPtr hMon, IntPtr hdc, IntPtr r, IntPtr d) {
        uint n;
        if (!GetNumberOfPhysicalMonitorsFromHMONITOR(hMon, out n) || n == 0) return true;
        var arr = new PHYSICAL_MONITOR[n];
        if (!GetPhysicalMonitorsFromHMONITOR(hMon, n, arr)) return true;
        try { foreach (var m in arr) fn(m.h); } finally { DestroyPhysicalMonitors(n, arr); }
        return true;
      }, IntPtr.Zero);
    }
    // -1 si ningún monitor permite cambiar el brillo por DDC/CI
    public static int Get() {
      int result = -1;
      Each(h => { uint mn, cur, mx; if (result < 0 && GetMonitorBrightness(h, out mn, out cur, out mx) && mx > mn) result = (int)Math.Round(100.0 * (cur - mn) / (mx - mn)); return true; });
      return result;
    }
    public static bool Set(int pct) {
      bool ok = false;
      Each(h => { uint mn, cur, mx; if (GetMonitorBrightness(h, out mn, out cur, out mx) && mx > mn) { ok |= SetMonitorBrightness(h, (uint)(mn + (mx - mn) * Math.Max(0, Math.Min(100, pct)) / 100)); } return true; });
      return ok;
    }
  }

  // ---------- Captura de pantalla ----------
  public static class Shot {
    [DllImport("user32.dll")] static extern int GetSystemMetrics(int i);
    [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
    public static string Capture(string folder) {
      int x = GetSystemMetrics(76), y = GetSystemMetrics(77), w = GetSystemMetrics(78), h = GetSystemMetrics(79);
      using (var bmp = new System.Drawing.Bitmap(w, h))
      using (var g = System.Drawing.Graphics.FromImage(bmp)) {
        g.CopyFromScreen(x, y, 0, 0, new System.Drawing.Size(w, h));
        System.IO.Directory.CreateDirectory(folder);
        string file = System.IO.Path.Combine(folder, "Captura " + DateTime.Now.ToString("yyyy-MM-dd HHmmss") + ".png");
        bmp.Save(file, System.Drawing.Imaging.ImageFormat.Png);
        int tw = Math.Min(1280, w), th = (int)((long)h * tw / w);
        using (var thumb = new System.Drawing.Bitmap(tw, th))
        using (var tg = System.Drawing.Graphics.FromImage(thumb))
        using (var ms = new System.IO.MemoryStream()) {
          tg.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.HighQualityBicubic;
          tg.DrawImage(bmp, 0, 0, tw, th);
          thumb.Save(ms, System.Drawing.Imaging.ImageFormat.Jpeg);
          return file + "|" + Convert.ToBase64String(ms.ToArray());
        }
      }
    }
  }

  // Icono de una app o archivo (PNG en base64, con transparencia)
  [ComImport, Guid("bcc18b79-ba16-442f-80c4-8a59c30c463b"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IShellItemImageFactory { [PreserveSig] int GetImage(SIZE size, int flags, out IntPtr phbm); }
  [StructLayout(LayoutKind.Sequential)] struct SIZE { public int cx; public int cy; }

  public static class Icons {
    [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = false)]
    static extern void SHCreateItemFromParsingName(string path, IntPtr pbc, [MarshalAs(UnmanagedType.LPStruct)] Guid riid,
      [MarshalAs(UnmanagedType.Interface)] out IShellItemImageFactory ppv);
    [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr h);

    public static string Png(string parsingName, int size) {
      IShellItemImageFactory f;
      SHCreateItemFromParsingName(parsingName, IntPtr.Zero, typeof(IShellItemImageFactory).GUID, out f);
      IntPtr hbm;
      SIZE sz; sz.cx = size; sz.cy = size;
      int hr = f.GetImage(sz, 0x4 /* SIIGBF_ICONONLY */, out hbm);
      if (hr != 0) Marshal.ThrowExceptionForHR(hr);
      try {
        using (var src = System.Drawing.Image.FromHbitmap(hbm)) {
          var rect = new System.Drawing.Rectangle(0, 0, src.Width, src.Height);
          var data = src.LockBits(rect, System.Drawing.Imaging.ImageLockMode.ReadOnly, src.PixelFormat);
          try {
            using (var argb = new System.Drawing.Bitmap(src.Width, src.Height, data.Stride, System.Drawing.Imaging.PixelFormat.Format32bppPArgb, data.Scan0))
            using (var ms = new System.IO.MemoryStream()) {
              argb.Save(ms, System.Drawing.Imaging.ImageFormat.Png);
              return Convert.ToBase64String(ms.ToArray());
            }
          } finally { src.UnlockBits(data); }
        }
      } finally { DeleteObject(hbm); }
    }
  }

  public static class Keys {
    // SendInput con código de escaneo y pulsación sostenida: Discord, OBS y los juegos leen el teclado
    // a bajo nivel y no ven las pulsaciones instantáneas de keybd_event.
    [StructLayout(LayoutKind.Sequential)] struct KEYBDINPUT { public ushort wVk; public ushort wScan; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
    [StructLayout(LayoutKind.Sequential)] struct MOUSEINPUT { public int dx; public int dy; public uint mouseData; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
    [StructLayout(LayoutKind.Explicit)] struct InputUnion { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }
    [StructLayout(LayoutKind.Sequential)] struct INPUT { public uint type; public InputUnion u; }
    [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint n, INPUT[] inputs, int size);
    [DllImport("user32.dll")] static extern uint MapVirtualKey(uint code, uint mapType);
    const uint KEYEVENTF_EXTENDEDKEY = 1, KEYEVENTF_KEYUP = 2, KEYEVENTF_SCANCODE = 8;
    static bool IsExtended(byte k) { return (k >= 0x21 && k <= 0x2E) || k == 0x5B || k == 0x5C || k == 0x6F || k == 0xA3 || k == 0xA5 || (k >= 0xA6 && k <= 0xB7); }
    static INPUT Make(byte vk, bool up) {
      var i = new INPUT { type = 1 };
      uint scan = MapVirtualKey(vk, 0);   // MAPVK_VK_TO_VSC
      uint flags = (IsExtended(vk) ? KEYEVENTF_EXTENDEDKEY : 0) | (up ? KEYEVENTF_KEYUP : 0);
      // Las teclas multimedia no tienen código de escaneo fiable: se envían por código virtual
      if (scan != 0 && !(vk >= 0xA6 && vk <= 0xB7)) flags |= KEYEVENTF_SCANCODE;
      i.u.ki = new KEYBDINPUT { wVk = vk, wScan = (ushort)scan, dwFlags = flags };
      return i;
    }
    static void Send(byte vk, bool up) { SendInput(1, new[] { Make(vk, up) }, Marshal.SizeOf(typeof(INPUT))); }
    public static void Combo(byte[] vks) { Combo(vks, 60); }
    public static void Combo(byte[] vks, int holdMs) {
      try {
        foreach (var k in vks) { Send(k, false); System.Threading.Thread.Sleep(15); }
        System.Threading.Thread.Sleep(holdMs);
      } finally {
        for (int i = vks.Length - 1; i >= 0; i--) { Send(vks[i], true); System.Threading.Thread.Sleep(10); }
      }
    }
  }
}
'@

[void][OffDeck.Shot]::SetProcessDPIAware()

# ---------- música (controles multimedia de Windows) ----------
$mediaOk = $false
try {
  Add-Type -AssemblyName System.Runtime.WindowsRuntime
  $asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
      $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and
      $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
  function Await($op, [Type]$type) {
    $task = $asTask.MakeGenericMethod($type).Invoke($null, @($op))
    [void]$task.Wait(4000)
    return $task.Result
  }
  [void][Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
  [void][Windows.Storage.Streams.IRandomAccessStreamWithContentType, Windows.Storage.Streams, ContentType = WindowsRuntime]
  $mgrType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]
  $propsType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties]
  $streamType = [Windows.Storage.Streams.IRandomAccessStreamWithContentType]
  $mgr = Await ($mgrType::RequestAsync()) $mgrType
  $mediaOk = $true
} catch {
  Send @{ t = 'log'; msg = "Controles de música no disponibles: $($_.Exception.Message)" }
}

$lastMediaKey = ''
$lastCover = $null

function Read-Cover($props) {
  try {
    if ($null -eq $props.Thumbnail) { return $null }
    $ras = Await ($props.Thumbnail.OpenReadAsync()) $streamType
    $stream = [System.IO.WindowsRuntimeStreamExtensions]::AsStreamForRead($ras)
    $ms = New-Object System.IO.MemoryStream
    $stream.CopyTo($ms)
    $stream.Dispose()
    if ($ms.Length -gt 600000) { return $null }
    $type = if ($ras.ContentType) { $ras.ContentType } else { 'image/jpeg' }
    return "data:$type;base64," + [Convert]::ToBase64String($ms.ToArray())
  } catch { return $null }
}

function Poll-Media {
  if (-not $mediaOk) { return }
  $s = $mgr.GetCurrentSession()
  if ($null -eq $s) {
    if ($script:lastMediaKey -ne 'none') { $script:lastMediaKey = 'none'; Send @{ t = 'media'; active = $false } }
    return
  }
  $props = Await ($s.TryGetMediaPropertiesAsync()) $propsType
  $status = [string]$s.GetPlaybackInfo().PlaybackStatus
  $app = [string]$s.SourceAppUserModelId
  $key = "$($props.Title)|$($props.Artist)|$status|$app"
  if ($key -eq $script:lastMediaKey) { return }
  $trackChanged = -not $script:lastMediaKey.StartsWith("$($props.Title)|$($props.Artist)|")
  $script:lastMediaKey = $key
  if ($trackChanged) { $script:lastCover = Read-Cover $props }
  Send @{ t = 'media'; active = $true; title = [string]$props.Title; artist = [string]$props.Artist
          album = [string]$props.AlbumTitle; status = $status; app = $app; cover = $script:lastCover }
}

function Media-Op($op) {
  if (-not $mediaOk) { throw 'Controles de música no disponibles' }
  $s = $mgr.GetCurrentSession()
  if ($null -eq $s) { throw 'No hay nada sonando' }
  switch ($op) {
    'next'   { [void](Await ($s.TrySkipNextAsync()) ([bool])) }
    'prev'   { [void](Await ($s.TrySkipPreviousAsync()) ([bool])) }
    'toggle' { [void](Await ($s.TryTogglePlayPauseAsync()) ([bool])) }
    default  { throw "Orden desconocida: $op" }
  }
}

# ---------- volumen ----------
$lastVolKey = ''
function Poll-Volume {
  $v = [math]::Round([OffDeck.Audio]::GetVolume(0), 3)
  $m = [OffDeck.Audio]::GetMute(0)
  $key = "$v|$m"
  if ($key -ne $script:lastVolKey) { $script:lastVolKey = $key; Send @{ t = 'vol'; level = $v; muted = $m } }
}

# ---------- micrófono ----------
$lastMicKey = ''
function Poll-Mic {
  try {
    $m = [OffDeck.Audio]::GetMute(1)
    $v = [math]::Round([OffDeck.Audio]::GetVolume(1), 2)
    $key = "$m|$v"
  } catch { $key = 'none'; $m = $null; $v = $null }
  if ($key -ne $script:lastMicKey) {
    $script:lastMicKey = $key
    Send @{ t = 'mic'; available = ($key -ne 'none'); muted = $m; level = $v }
  }
}

# ---------- red y GPU (contadores, sin depender del idioma de Windows) ----------
function Poll-Net {
  $rx = 0; $tx = 0
  foreach ($n in (Get-CimInstance Win32_PerfFormattedData_Tcpip_NetworkInterface)) {
    $rx += [double]$n.BytesReceivedPersec; $tx += [double]$n.BytesSentPersec
  }
  Send @{ t = 'net'; rx = $rx; tx = $tx }
}
$gpuOk = $true
function Poll-Gpu {
  if (-not $gpuOk) { return }
  try {
    $sum = 0
    foreach ($e in (Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUEngine)) {
      if ($e.Name -like '*engtype_3D*') { $sum += [double]$e.UtilizationPercentage }
    }
    Send @{ t = 'gpu'; usage = [math]::Min(100.0, [math]::Round($sum)) }
  } catch { $script:gpuOk = $false; Send @{ t = 'gpu'; usage = $null } }
}

# ---------- procesos ----------
function Get-Procs {
  $cores = [Environment]::ProcessorCount
  $groups = @{}
  foreach ($r in (Get-CimInstance Win32_PerfFormattedData_PerfProc_Process)) {
    if ($r.Name -eq '_Total' -or $r.Name -eq 'Idle') { continue }
    $n = $r.Name -replace '#\d+$', ''
    if (-not $groups.ContainsKey($n)) { $groups[$n] = @{ cpu = 0.0; mem = 0.0; count = 0 } }
    $groups[$n].cpu += [double]$r.PercentProcessorTime
    $groups[$n].mem += [double]$r.WorkingSetPrivate
    $groups[$n].count++
  }
  $list = foreach ($k in $groups.Keys) {
    [pscustomobject]@{ name = $k; cpu = [math]::Round($groups[$k].cpu / $cores, 1); mem = $groups[$k].mem; count = $groups[$k].count }
  }
  $top = @($list | Sort-Object cpu -Descending | Select-Object -First 15) + @($list | Sort-Object mem -Descending | Select-Object -First 15)
  return @($top | Sort-Object name -Unique)
}
$protected = @('system','smss','csrss','wininit','winlogon','services','lsass','svchost','dwm','explorer','node','powershell','fontdrvhost','registry','memory compression','audiodg','sihost','ctfmon','conhost','runtimebroker')
function Stop-Proc($name) {
  if ($protected -contains $name.ToLower()) { throw "$name es parte de Windows u Off Deck: no se puede cerrar desde aquí" }
  $p = Get-Process -Name $name -ErrorAction SilentlyContinue
  if (-not $p) { throw "$name ya no está abierto" }
  $p | Stop-Process -Force
}

# ---------- brillo ----------
function Get-Bright {
  $v = [OffDeck.Brightness]::Get()
  if ($v -ge 0) { return @{ level = $v; kind = 'ddc' } }
  try { $w = Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightness -ErrorAction Stop | Select-Object -First 1; return @{ level = [int]$w.CurrentBrightness; kind = 'wmi' } }
  catch { return @{ level = $null; kind = 'none' } }
}
function Set-Bright($pct) {
  if ([OffDeck.Brightness]::Set([int]$pct)) { return }
  $m = Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightnessMethods -ErrorAction Stop | Select-Object -First 1
  Invoke-CimMethod -InputObject $m -MethodName WmiSetBrightness -Arguments @{ Timeout = [uint32]0; Brightness = [byte]$pct } | Out-Null
}

# ---------- ventana activa ----------
$lastFg = ''
function Poll-Foreground {
  $n = [OffDeck.Win]::ForegroundProcess()
  if ($n -and $n -ne $script:lastFg) { $script:lastFg = $n; Send @{ t = 'fg'; name = $n } }
}

# ---------- órdenes ----------
function Run-Command($line) {
  $c = $line | ConvertFrom-Json
  try {
    $data = $null
    switch ($c.cmd) {
      'media'   { Media-Op $c.op; $script:lastMediaKey = '' }
      'vol'     { [OffDeck.Audio]::SetVolume(0, [float][math]::Max(0.0, [math]::Min(1.0, [double]$c.level))); if ([OffDeck.Audio]::GetMute(0)) { [OffDeck.Audio]::SetMute(0, $false) } }
      'mute'    { [OffDeck.Audio]::SetMute(0, -not [OffDeck.Audio]::GetMute(0)) }
      'micmute' { [OffDeck.Audio]::SetMute(1, -not [OffDeck.Audio]::GetMute(1)); $script:lastMicKey = '' }
      'keys'    { [OffDeck.Keys]::Combo([byte[]]@($c.vk)) }
      'icon'    { $data = [OffDeck.Icons]::Png([string]$c.path, [int]$c.size) }
      'window'  { $data = [OffDeck.Win]::Toggle([string[]]@($c.names)) }
      'winop'   { $data = [OffDeck.Win]::WinOp([string]$c.op) }
      'apps'    { $data = @([OffDeck.Mixer]::List()) }
      'appvol'  { [OffDeck.Mixer]::SetLevel([string]$c.name, [float][double]$c.level) }
      'appmute' { [OffDeck.Mixer]::ToggleMute([string]$c.name) }
      'outputs' { $data = @([OffDeck.Mixer]::Outputs()) }
      'output'  { [OffDeck.Mixer]::SetDefaultOutput([string]$c.devid) }
      'bright'  { $data = Get-Bright }
      'setbright' { Set-Bright ([int]$c.level) }
      'procs'   { $data = Get-Procs }
      'kill'    { Stop-Proc ([string]$c.name) }
      'shot'    { $data = [OffDeck.Shot]::Capture([string]$c.folder) }
      'clipset' { Set-Clipboard -Value ([string]$c.text) }
      'clipget' { $data = [string](Get-Clipboard -Raw) }
      default   { throw "Orden desconocida: $($c.cmd)" }
    }
    Send @{ t = 'ok'; id = $c.id; data = $data }
  } catch {
    Send @{ t = 'err'; id = $c.id; msg = $_.Exception.Message }
  }
}

# ---------- bucle principal ----------
$reader = New-Object System.IO.StreamReader([Console]::OpenStandardInput())
$readTask = $reader.ReadLineAsync()
$tick = 0
Send @{ t = 'ready'; media = $mediaOk }

while ($true) {
  if ($readTask.Wait(500)) {
    $line = $readTask.Result
    if ($null -eq $line) { break }          # el agente se ha cerrado
    if ($line.Trim()) { Run-Command $line }
    $readTask = $reader.ReadLineAsync()
    continue
  }
  $tick++
  try { Poll-Media } catch { }
  try { Poll-Volume } catch { }
  try { Poll-Foreground } catch { }
  if ($tick % 2 -eq 0) { Poll-Mic }
  if ($tick % 4 -eq 0) { try { Poll-Net } catch { } }
  if ($tick % 10 -eq 0) { Poll-Gpu }
}
