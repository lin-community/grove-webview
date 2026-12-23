# grove-webview

Thin cross-platform native WebView **FFI plugin** for [`grove.desktop`](https://github.com/lin-community/grove) built on [`dynload`](https://github.com/lin-community/dynload) and `std.ffi` for [Lin](https://github.com/linlang-dev/lin) (`>= 0.20.0`).

> **Note:** This package is an **FFI plugin** (not `[pure]`). All pure-Lin desktop shell logic — routing, fail-closed capability allowlists, 256-bit launch-token security, IPC dispatch, and headless mock testing — stays inside `grove.desktop`.

## Features

- **Native OS WebView Probing & Loading (`dynload@0.1.2`)**:
  - **Windows**: `WebView2Loader.dll` (`webview2`) via `dynload.SafeRegistry`, paired with a minimal C-ABI COM completion-handler vtable (`IUnknown` + `ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler` + `ICoreWebView2CreateCoreWebView2ControllerCompletedHandler`), UTF-16LE `LPCWSTR` encoder, Win32 STA message pump (`PeekMessageA` / `GetMessageA` / `TranslateMessage` / `DispatchMessageA`), `ExecuteScript`, and reverse-order cleanup on every failure path.
  - **macOS**: `libobjc.A.dylib` + `AppKit.framework` / `WebKit.framework` (`wkwebview`, `NSApplication` + `NSWindow` + `WKWebView`), with `setReleasedWhenClosed: false`, `setContentMinSize:`, GCD main-thread dispatch for off-main-thread `evaluateJavaScript:completionHandler:` / close, and deterministic `stopLoading` → `setContentView: nil` → `orderOut:` → `close` → `release`.
  - **Linux**: `libwebkit2gtk-4.1.so.0` → `libwebkit2gtk-4.0.so.0` + `libgtk-3.so.0` (`webkit2gtk`), using `gtk_init_check`, `destroy` → safe `gtk_main_quit`, `g_idle_add` dispatch for `webkit_web_view_run_javascript` and clean exit while a GTK main loop is active, and bounded event draining on shutdown.
  - **Candidate Order**: explicit `WebViewConfig.explicitLibraryPath` → `GROVE_WEBVIEW_LIB` env var → deduplicated OS defaults.
  - **Graceful Degradation**: missing runtimes return `RuntimeStatus{ available: false; backend: "unsupported"; ... }` and `GroveErrorKind.Unsupported` (zero panic).
- **Security Invariants**:
  - `ValidateLaunchUrl` runs before any native open call: default (`allowHttpsRemote: false`) permits only loopback HTTP with explicit port (`http://127.0.0.1:<port>/...`, `http://localhost:<port>/...`, `http://[::1]:<port>/...`). Rejects `file://`, `javascript:`, `data:`, `vbscript:`, non-loopback `http://`, userinfo (`@`), `%` / `\` authority confusion, CRLF/whitespace/NUL, and URLs exceeding `MAX_URL_BYTES` (`8192`).
  - Rejects embedded NUL bytes in `title`, `url`, `userAgent`, `explicitLibraryPath`, and JS scripts (and rejects control bytes/CRLF in `userAgent`).
  - `EscapeJsEvalPayload` rejects NUL / oversized scripts and escapes `\`, `"`, `'`, `\r`, `\n`, `\t`, `</`, U+2028/U+2029, and remaining ASCII control bytes (zero-allocation fast path when clean).
- **Concurrency & Lifecycle**:
  - `NativeWebViewDriver` implements `grove.desktop.WebViewDriver` (`Open`, `EvalJs`, `Close`) plus `IsOpen`, `Backend`, `LibraryPath`, `AllowHttpsRemote`.
  - Heap-boxed state paired with a `Channel[Bool](1)` lock; `Close()` is idempotent and coroutine-safe.
- **Paired with `dialogs@0.1.1`**:
  - File open/save pickers, folder pickers, message boxes, desktop notifications, and system tray icons are intentionally **not** duplicated here. Register command handlers in `grove.desktop` that call `lin-community/dialogs` (`>= 0.1.1`) gated by `Capability.Dialogs`.

## Quick Start

```toml
[dependencies]
"lin-community/grove" = ">=0.3.3"
grove_webview = { pkg = "lin-community/grove-webview", version = ">=0.2.0" }
```

```lin
import grove.desktop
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
	let app = match desktop.DesktopApp.New(desktop.WindowOptions{ title: "My Grove App" }) {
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

- Types: `WebViewConfig`, `RuntimeStatus`, `WindowInitArgs`, `NativeWebViewDriver`
- Constants: `VERSION`, `ENV_WEBVIEW_LIB`, `MAX_URL_BYTES`, `MAX_TITLE_BYTES`, `MAX_USER_AGENT_BYTES`, `DEFAULT_MAX_SCRIPT_BYTES`
- Functions:
  - `ProbeRuntime() -> RuntimeStatus`
  - `ProbeRuntimeWith(cfg: WebViewConfig) -> RuntimeStatus`
  - `NativeDriver() -> NativeWebViewDriver ! err.GroveError`
  - `NativeDriverWith(cfg: WebViewConfig) -> NativeWebViewDriver ! err.GroveError`
  - `ValidateLaunchUrl(url: String, allowHttpsRemote: Bool) -> Unit ! err.GroveError`
  - `EscapeJsEvalPayload(script: String) -> String ! err.GroveError`
  - `BuildWindowInitArgs(url: String, opts: desktop.WindowOptions, cfg: WebViewConfig) -> WindowInitArgs ! err.GroveError`
  - `ResolveWebViewCandidates(cfg: WebViewConfig) -> List[String]`
  - `ResolveWebViewCandidatesForOs(explicitPath: String, osName: String) -> List[String]`
  - `BackendNameForOs(osName: String) -> String`
  - `DefaultLibraryCandidatesForOs(osName: String) -> List[String]`
  - `ContainsNulByte(s: String) -> Bool`
  - `ValidateCStringField(fieldName: String, value: String, maxBytes: I64, rejectControls: Bool) -> Unit ! err.GroveError`
  - `MapDynError(op: String, e: dynload.DynError) -> err.GroveError`
- `NativeWebViewDriver` methods (`impl grove.desktop.WebViewDriver`): `Open(self, url, opts)`, `EvalJs(self, script)`, `Close(self)`, `IsOpen(self)`, `Backend(self)`, `LibraryPath(self)`, `AllowHttpsRemote(self)`.

## Performance Baselines

Measured with `lin bench . --samples 5 --time 200ms` on **Lin 0.20.2 (`aarch64-macos`)**:

| Benchmark | Median | +/- | Mean | B/op | allocs/op |
| --- | ---: | ---: | ---: | ---: | ---: |
| `BenchValidateLaunchUrl` | 1.0 µs | 2.3% | 1.0 µs | 0 B | 0 |
| `BenchResolveWebViewCandidates` | 3.2 µs | 9.6% | 3.4 µs | 192 B | 4 |
| `BenchBuildWindowInitArgs` | 1.5 µs | 1.5% | 1.5 µs | 0 B | 0 |
| `BenchEscapeJsEvalPayload` | 2.9 µs | 2.2% | 2.9 µs | 120 B | 2 |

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
- **Explicit Port for Loopback HTTP**: `ValidateLaunchUrl` requires an explicit port (`1..65535`) on loopback `http://` URLs (matching `grove.desktop`'s `127.0.0.1:0` server).
- **No Dialog/Tray Duplication**: Pair with `lin-community/dialogs@0.1.1` for native file pickers, message dialogs, notifications, and system trays.

## License

Apache-2.0 — see [LICENSE](LICENSE).
