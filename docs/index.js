(() => {
  const root = document.documentElement;
  const isZh = root.dataset.defaultLang === "zh" || root.lang.toLowerCase().startsWith("zh");

  const themeBtn = document.getElementById("themeBtn");
  if (themeBtn) {
    themeBtn.addEventListener("click", () => {
      const next = root.dataset.theme === "dark" ? "light" : "dark";
      root.dataset.theme = next;
      try { localStorage.setItem("lin-doc-theme", next); } catch {}
    });
  }

  const menuBtn = document.getElementById("menuBtn");
  const mainNav = document.getElementById("mainNav");
  if (menuBtn && mainNav) {
    menuBtn.addEventListener("click", () => {
      const open = mainNav.classList.toggle("open");
      menuBtn.setAttribute("aria-expanded", String(open));
    });
  }

  document.querySelectorAll("[data-copy-target]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const el = document.getElementById(btn.dataset.copyTarget);
      if (!el) return;
      try {
        await navigator.clipboard.writeText(el.textContent || "");
        const orig = btn.textContent;
        btn.textContent = isZh ? "已复制" : "Copied";
        setTimeout(() => { btn.textContent = orig; }, 1400);
      } catch {}
    });
  });

  const inspector = document.getElementById("wvInspector");
  if (!inspector) return;

  const state = { os: "macos", url: "loopback", opts: "hardened" };

  const OS_MAP = {
    macos: {
      backend: "wkwebview",
      libs: "libobjc.A.dylib + AppKit + WebKit",
      preload: "WKUserScript (AtDocumentStart, mainFrameOnly)",
      lock: "POSIX open + flock (unix_lock.lin)",
      loop: "nextEventMatchingMask: + GCD main queue",
      note: isZh
        ? "macOS 通过 ObjC 运行时动态加载 WKWebView，支持 drawsBackground=NO 去闪白、Dock 徽标与确定性释放链。"
        : "macOS dynamically loads WKWebView via libobjc.A.dylib with drawsBackground=NO flash prevention, Dock badge, and deterministic teardown."
    },
    windows: {
      backend: "webview2",
      libs: "WebView2Loader.dll (dynload.SafeRegistry)",
      preload: "AddScriptToExecuteOnDocumentCreated (slot 27)",
      lock: "CreateMutexW + ERROR_ALREADY_EXISTS",
      loop: "Win32 STA (GetMessageA/Translate/Dispatch)",
      note: isZh
        ? "Windows 内置最小 C-ABI COM 回调虚表（IUnknown + Environment/Controller Handler）、UTF-16LE 标题与 WS_POPUP 无边框。"
        : "Windows ships a minimal C-ABI COM completion-handler vtable, UTF-16LE LPCWSTR titles, WS_POPUP frameless mode, and reverse-order cleanup."
    },
    linux: {
      backend: "webkit2gtk",
      libs: "libwebkit2gtk-4.1.so.0 -> 4.0 + libgtk-3.so.0",
      preload: "webkit_user_script_new (TOP_FRAME, AT_DOCUMENT_START)",
      lock: "POSIX open + flock (unix_lock.lin)",
      loop: "gtk_main() + g_idle_add dispatch",
      note: isZh
        ? "Linux 优先探测 WebKit2GTK 4.1 并自动回退 4.0，使用 32B GdkRgba 背景色、gtk_window_set_decorated(0) 与有限排空关闭。"
        : "Linux probes WebKit2GTK 4.1 then 4.0 with 32-byte GdkRgba background color, gtk_window_set_decorated(0), and bounded shutdown drain."
    },
    stub: {
      backend: "unsupported (wasm32 / js / bare)",
      libs: "backend_stub.lin (0 dynamic libs)",
      preload: "N/A — graceful degradation",
      lock: "N/A — returns GroveErrorKind.Unsupported",
      loop: "Compiles cleanly without OS GUI headers",
      note: isZh
        ? "无动态库目标通过 backend_stub.lin 干净编译，ProbeRuntime 返回 available: false 且绝不 panic。"
        : "Non-desktop targets compile cleanly via backend_stub.lin, returning available: false / GroveErrorKind.Unsupported with zero panics."
    }
  };

  const URL_MAP = {
    loopback: {
      sample: "http://127.0.0.1:8787/?token=256bit",
      verdict: isZh ? "ALLOW (.Ok) — 环回显式端口 (221.8 ns, 0 B)" : "ALLOW (.Ok) — Loopback explicit port (221.8 ns, 0 B)",
      allowRemote: "false"
    },
    file: {
      sample: "file:///etc/passwd",
      verdict: isZh ? "REJECT (InvalidInput) — 严禁 file:// 协议" : "REJECT (InvalidInput) — file:// scheme blocked",
      allowRemote: "false"
    },
    js: {
      sample: "javascript:alert(1)",
      verdict: isZh ? "REJECT (InvalidInput) — 严禁 javascript:/data:" : "REJECT (InvalidInput) — javascript:/data: blocked",
      allowRemote: "false"
    },
    https: {
      sample: "https://app.example.com/",
      verdict: isZh ? "需显式 allowHttpsRemote: true 方可放行" : "Allowed ONLY when allowHttpsRemote: true",
      allowRemote: "true"
    }
  };

  const OPT_MAP = {
    hardened: { frameless: "false", single: "true", bg: "#061015", dev: "false" },
    frameless: { frameless: "true", single: "true", bg: "#061015", dev: "true" }
  };

  const render = () => {
    const o = OS_MAP[state.os];
    const u = URL_MAP[state.url];
    const c = OPT_MAP[state.opts];
    document.getElementById("wireBackend").textContent = o.backend;
    document.getElementById("wireLibs").textContent = o.libs;
    document.getElementById("wirePreload").textContent = o.preload;
    document.getElementById("statLock").textContent = o.lock;
    document.getElementById("statLoop").textContent = o.loop;
    document.getElementById("statVerdict").textContent = u.verdict;
    document.getElementById("statUrl").textContent = u.sample;
    document.getElementById("inspectorNote").textContent = o.note;

    const code = `import grove.webview\nimport grove_webview\n\n// Backend: ${o.backend} | URL check: ${u.sample}\nlet cfg = grove_webview.WebViewConfig{\n\tallowHttpsRemote: ${u.allowRemote}\n\tallowDevTools: ${c.dev}\n\tframeless: ${c.frameless}\n\tsingleInstance: ${c.single}\n\tappId: "dev.lin.grove.demo"\n\tbackgroundColorHex: "${c.bg}"\n\tuserAgent: "MyGroveApp/0.5"\n}\nlet status = grove_webview.ProbeRuntimeWith(cfg)\nlet driver = try grove_webview.NativeDriverWith(cfg)\nlet app = try webview.WebViewApp.New(webview.WindowOptions{ title: "My Grove App" })\ntry app.RunWith(driver)`;
    document.getElementById("inspectorCode").textContent = code;
  };

  inspector.querySelectorAll("[data-group]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const grp = btn.dataset.group;
      state[grp] = btn.dataset.val;
      inspector.querySelectorAll(`[data-group="${grp}"]`).forEach((b) => {
        b.classList.toggle("active", b === btn);
      });
      render();
    });
  });

  render();
})();
