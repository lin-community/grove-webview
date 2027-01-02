# grove-webview

English | [简体中文](README.zh-CN.md)

Thin cross-platform native WebView **FFI plugin** for [`grove.webview`](https://github.com/lin-community/grove) built on [`dynload`](https://github.com/lin-community/dynload) (`>= 0.1.5`), `core.alloc`, and `std.ffi` for [Lin](https://github.com/linlang-dev/lin) (`>= 0.22.0`).

> **Note:** This package is an **FFI plugin** (not `[pure]`). All pure-Lin desktop shell logic — routing, fail-closed capability allowlists, 256-bit launch-token security, IPC dispatch, and headless mock testing — stays inside `grove.webview`.

## Features

- **Native OS WebView Probing & Loading (`dynload@0.1.5`)**:
  - **Windows**: `WebView2Loader.dll` (`webview2`) via `dynload.SafeRegistry`, paired with a minimal C-ABI COM completion-handler vtable (`IUnknown` + `ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler` + `ICoreWebView2CreateCoreWebView2ControllerCompletedHandler`), UTF-16LE `LPCWSTR` encoder, `SetWindowTextW` Unicode title fix, `AddScriptToExecuteOnDocumentCreated` (slot 27) main-frame preload before `Navigate`, `ICoreWebView2Controller2::put_DefaultBackgroundColor` (slot 26, graceful degrade on `E_NOINTERFACE`), `frameless` (`WS_POPUP`), full 7/7 window controls, `CreateMutexW` single-instance lock, Win32 STA event loop (`GetMessageA`/`TranslateMessage`/`DispatchMessageA`), `ExecuteScript`, and reverse-order cleanup on every failure path.
  - **macOS**: `libobjc.A.dylib` + `AppKit.framework` / `WebKit.framework` (`wkwebview`, `NSApplication` + `NSWindow` + `WKWebView`), with `WKWebViewConfiguration` + `WKUserScript` (`AtDocumentStart`, `forMainFrameOnly: true`) preload before `loadRequest:`, `allowDevTools` (`developerExtrasEnabled`), `frameless` (`NSWindowStyleMaskBorderless`), `backgroundColorHex` (`setBackgroundColor:` + `drawsBackground = NO`), `nextEventMatchingMask:` event loop (with minimize/hide anti-exit guard), Dock `setBadgeLabel:`, POSIX `open` + `flock` single-instance lock (`src/unix_lock.lin`), full 7/7 window controls, GCD main-thread dispatch, and deterministic `stopLoading` → `setContentView: nil` → `orderOut:` → `close` → `release`.
  - **Linux**: `libwebkit2gtk-4.1.so.0` → `libwebkit2gtk-4.0.so.0` + `libgtk-3.so.0` (`webkit2gtk`), using `gtk_init_check`, `webkit_user_script_new` (`TOP_FRAME`, `AT_DOCUMENT_START`) preload before `webkit_web_view_load_uri`, `gtk_window_set_decorated(0)` for `frameless`, 32-byte `GdkRgba` `webkit_web_view_set_background_color`, full 7/7 window controls (live `gtk_window_resize`, `Hide`, `Minimize`, `Maximize`, `SetFullscreen`), POSIX `open` + `flock` single-instance lock, `gtk_main()` event loop with `destroy` → safe `gtk_main_quit`, `g_idle_add` dispatch, and bounded event draining on shutdown.
  - **Candidate Order**: explicit `WebViewConfig.explicitLibraryPath` → `GROVE_WEBVIEW_LIB` env var → deduplicated OS defaults.
  - **Graceful Degradation**: missing runtimes return `RuntimeStatus{ available: false; backend: "unsupported"; ... }` and `GroveErrorKind.Unsupported` (zero panic).
- **Security Invariants**:
  - `ValidateLaunchUrl` runs before any native open call: default (`allowHttpsRemote: false`) permits only loopback HTTP with explicit port (`http://127.0.0.1:<port>/...`, `http://localhost:<port>/...`, `http://[::1]:<port>/...`). Rejects `file://`, `javascript:`, `data:`, `vbscript:`, non-loopback `http://`, userinfo (`@`), `%` / `\` authority confusion, CRLF/whitespace/NUL, and URLs exceeding `MAX_URL_BYTES` (`8192`).
  - Rejects embedded NUL bytes in `title`, `url`, `userAgent`, `explicitLibraryPath`, and JS scripts (and rejects control bytes/CRLF in `userAgent`).
  - `EscapeJsEvalPayload` rejects NUL / oversized scripts and escapes `\`, `"`, `'`, `\r`, `\n`, `\t`, `</`, U+2028/U+2029, and remaining ASCII control bytes (zero-allocation fast path when clean).
- **Concurrency, Event Loop & Lifecycle (`0.4.0`)**:
  - `NativeWebViewDriver` implements `grove.webview.WebViewDriver` (`Open`, `EvalJs`, `Close`) and all 7/7 `grove.webview.WindowController` operations (`Show`, `Hide`, `SetTitle`, `Resize`, `Minimize`, `Maximize`, `SetFullscreen`), plus `RunEventLoop`, `IsOpen`, `Backend`, `LibraryPath`, `AllowHttpsRemote`, `WindowId`, `SetWindowId`, `AcquireSingleInstance`, and `SetTrayBadge`.
  - `WebViewConfig.runEventLoop` defaults to `true` (blocking in the native OS GUI event loop inside `Open`, and returning `.Ok(.())` for post-exit fallback `EvalJs` when `exitedNormally == true`). Set `runEventLoop: false` to configure the window before calling `driver.RunEventLoop()`.
  - `WebViewConfig.singleInstance` + `appId` acquire an OS-level lock (Unix `open` + `flock` in `src/unix_lock.lin`, Windows `CreateMutexW` + `ERROR_ALREADY_EXISTS`) returning `GroveErrorKind.LimitExceeded` on conflict and releasing automatically on `Close()`.
  - `backgroundColorHex` (`#RRGGBB` / `#RRGGBBAA` via pure-Lin `ParseHexColorRgba`) and `frameless` are wired natively across all three OSes to eliminate dark-mode startup white flash.
  - Heap-boxed state paired with a `Mutex`-backed `DriverLock`; `Close()` is idempotent and coroutine-safe.
- **Paired with `dialogs@0.1.1`**:
  - File open/save pickers, folder pickers, message boxes, desktop notifications, and system tray icons are intentionally **not** duplicated here. Register command handlers in `grove.webview` that call `lin-community/dialogs` (`>= 0.1.1`) gated by `Capability.Dialogs`.

## Quick Start

```toml
[dependencies]
"lin-community/grove" = { version = ">=0.9.0", features = ["webview"] }
grove_webview = { pkg = "lin-community/grove-webview", version = ">=0.5.4" }
```

```lin
import grove.webview
import grove_webview

fun Main() {
	let status = grove_webview.ProbeRuntime()
	if !status.available {
		println("WebView unavailable: " + status.detail)
		return
	}
	let driver = match grove_webview.NativeDriverWith(grove_webview.WebViewConfig{
		allowHttpsRemote: false
		allowDevTools: false
		userAgent: "MyGroveApp/0.1"
	}) {
		.Ok(d) => d
		.Err(e) => {
			println("driver error: " + e.ToString())
			return
		}
	}
	let app = match webview.WebViewApp.New(webview.WindowOptions{ title: "My Grove App" }) {
		.Ok(a) => a
		.Err(e) => {
			println("app error: " + e.ToString())
			return
		}
	}
	match app.RunWith(driver) {
		.Ok(_) => println("launched on backend: " + status.backend)
		.Err(e) => println("run error: " + e.ToString())
	}
}
```

## Public API Summary

- Types: `WebViewConfig`, `RuntimeStatus`, `WindowInitArgs`, `NativeWebViewDriver`, `RgbaColor`, `GdkRgba`
- Constants: `VERSION`, `ENV_WEBVIEW_LIB`, `MAX_URL_BYTES`, `MAX_TITLE_BYTES`, `MAX_USER_AGENT_BYTES`, `DEFAULT_MAX_SCRIPT_BYTES`
- Functions:
  - `ProbeRuntime() -> RuntimeStatus`
  - `ProbeRuntimeWith(cfg: WebViewConfig) -> RuntimeStatus`
  - `NativeDriver() -> NativeWebViewDriver ! err.GroveError`
  - `NativeDriverWith(cfg: WebViewConfig) -> NativeWebViewDriver ! err.GroveError`
  - `ValidateLaunchUrl(url: String, allowHttpsRemote: Bool) -> Unit ! err.GroveError`
  - `ValidateLaunchUrlWithScheme(url: String, allowHttpsRemote: Bool, allowNativeScheme: Bool) -> Unit ! err.GroveError`
  - `ParseHexColorRgba(hex: String) -> ?RgbaColor`
  - `ValidateBackgroundColorHex(hex: String) -> Unit ! err.GroveError`
  - `ValidateWindowId(id: String) -> Unit ! err.GroveError`
  - `EscapeJsEvalPayload(script: String) -> String ! err.GroveError`
  - `BuildWindowInitArgs(url: String, opts: webview.WindowOptions, cfg: WebViewConfig) -> WindowInitArgs ! err.GroveError`
  - `ResolveWebViewCandidates(cfg: WebViewConfig) -> List[String]`
  - `ResolveWebViewCandidatesForOs(explicitPath: String, osName: String) -> List[String]`
  - `BackendNameForOs(osName: String) -> String`
  - `DefaultLibraryCandidatesForOs(osName: String) -> List[String]`
  - `ContainsNulByte(s: String) -> Bool`
  - `ValidateCStringField(fieldName: String, value: String, maxBytes: I64, rejectControls: Bool) -> Unit ! err.GroveError`
  - `MapDynError(op: String, e: dynload.DynError) -> err.GroveError`
- `NativeWebViewDriver` methods (`impl grove.webview.WebViewDriver` & `WindowController`): `Open(self, url, opts)`, `RunEventLoop(self)`, `EvalJs(self, script)`, `Close(self)`, `Show(self)`, `Hide(self)`, `SetTitle(self, title)`, `Resize(self, width, height)`, `Minimize(self)`, `Maximize(self)`, `SetFullscreen(self, enabled)`, `AcquireSingleInstance(self, appId)`, `SetTrayBadge(self, count)`, `WindowId(self)`, `SetWindowId(self, id)`, `IsOpen(self)`, `Backend(self)`, `LibraryPath(self)`, `AllowHttpsRemote(self)`.

## Performance Baselines

Measured with `lin bench --opt speed --time 100ms --samples 3 .` on **Lin 0.22.0 (`aarch64-macos`)**:

| Benchmark | Median | +/- | Mean | B/op | allocs/op |
| --- | ---: | ---: | ---: | ---: | ---: |
| `BenchValidateLaunchUrl` | 221.8 ns | 3.0% | 222.6 ns | 0 B | 0 |
| `BenchResolveWebViewCandidates` | 533.4 ns | 0.1% | 533.6 ns | 194 B | 4 |
| `BenchBuildWindowInitArgs` | 349.8 ns | 2.9% | 348.9 ns | 0 B | 0 |
| `BenchEscapeJsEvalPayload` | 740.0 ns | 0.8% | 737.3 ns | 118 B | 2 |
| `BenchValidateLaunchUrlWithScheme` | 170.1 ns | 4.1% | 173.4 ns | 0 B | 0 |

## Testing (Headless 2-OS CI)

Default tests never open a real OS window and never require Xvfb or `DISPLAY`:

```bash
lin fetch .
lin fmt --check .
lin check --deny-warnings .
lin test --no-cache -v .
lin test --no-cache --race -v .   # Linux/macOS
```

## Known Limitations

- **FFI Plugin Boundary**: Because this package loads OS WebView shared libraries via `dynload` and `std.ffi`, it is **not** a `[pure]` package and does not run native WebViews on `wasm32` / `js` / `bare` targets (those targets compile cleanly via `backend_stub.lin` and report `available: false` / `.Unsupported`).
- **Windows WebView2 COM Host & STA Pump (`0.2.0`)**: `backend_windows_com.lin` + `backend_windows_win32.lin` + `backend_windows.lin` implement a C-ABI `IUnknown` + WebView2 completion-handler vtable, UTF-16LE `LPCWSTR` encoder, Win32 STA message pump, `ExecuteScript`, and reverse-order cleanup on every failure path. Automated tests verify COM vtable ABI layout, `QueryInterface`/`AddRef`/`Release` refcounting, `Invoke` dispatch, error-path cleanup order, and UTF-16LE encoding headlessly; interactive GUI smoke testing with the Evergreen WebView2 Runtime is recommended on a real Windows desktop.
- **macOS / Linux Lifecycle & Headless CI**: `backend_macos.lin` (`NSApplication` + `NSWindow` + `WKWebView` with GCD main-thread dispatch and deterministic `Close()` release) and `backend_linux.lin` (`WebKit2GTK` + `GTK3` with `gtk_init_check`, `destroy` → safe `gtk_main_quit`, and `g_idle_add` JS/close dispatch) compile and probe cleanly without opening OS windows. Automated 2-OS CI runs 100% headless (no Xvfb, no `DISPLAY`, zero windows opened); run a manual GUI smoke test on target desktops to verify interactive rendering and event loops.
- **Explicit Port for Loopback HTTP**: `ValidateLaunchUrl` requires an explicit port (`1..65535`) on loopback `http://` URLs (matching `grove.webview`'s `127.0.0.1:0` server).
- **No Dialog/Tray Duplication**: Pair with `lin-community/dialogs@0.1.1` for native file pickers, message dialogs, notifications, and system trays.

## License

Apache-2.0 — see [LICENSE](LICENSE).
