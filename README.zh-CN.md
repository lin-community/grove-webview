# grove-webview

[English](README.md) | 简体中文

面向 [`grove.webview`](https://github.com/lin-community/grove) 的轻量级跨平台原生 WebView **FFI 插件**，基于 [`dynload`](https://github.com/lin-community/dynload)（`>= 0.1.5`）、`core.alloc` 与 `std.ffi` 实现，适用于 [Lin](https://github.com/linlang-dev/lin)（`>= 0.22.0`）。

> **说明：** 本包是 **FFI 插件**（非 `[pure]`）。桌面壳的纯 Lin 核心逻辑——命令路由、默认拒绝（fail-closed）能力白名单、256-bit 启动令牌校验、IPC 分发以及无头 Mock 测试——全部保留在 `grove.webview` 中。

## 特性

- **三平台原生 WebView 动态探测与加载（复用 `dynload@0.1.5`）**：
  - **Windows**：通过 `dynload.SafeRegistry` 动态加载 `WebView2Loader.dll`（`webview2`），内置最小 C-ABI COM 完成回调虚表（`IUnknown` + `ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler` + `ICoreWebView2CreateCoreWebView2ControllerCompletedHandler`）、UTF-16LE `LPCWSTR` 编码器、`SetWindowTextW` 中文标题修复、`AddScriptToExecuteOnDocumentCreated`（槽位 `27`）导航前主框架 Preload 注入、`ICoreWebView2Controller2::put_DefaultBackgroundColor`（槽位 `26`，`E_NOINTERFACE` 优雅降级）、`frameless`（`WS_POPUP`）、全部 7/7 窗口控制、`CreateMutexW` 单实例锁、Win32 STA 主事件循环（`GetMessageA`/`TranslateMessage`/`DispatchMessageA`）、`ExecuteScript` 与全失败路径逆序资源回收。
  - **macOS**：动态加载 `libobjc.A.dylib` 与 `AppKit.framework` / `WebKit.framework`（`wkwebview`，`NSApplication` + `NSWindow` + `WKWebView`），通过 `WKWebViewConfiguration` + `WKUserScript`（`AtDocumentStart`、`forMainFrameOnly: true`）在 `loadRequest:` 前完成真 Preload 注入，接通 `allowDevTools`（`developerExtrasEnabled`）、`frameless`（`NSWindowStyleMaskBorderless`）、`backgroundColorHex`（`setBackgroundColor:` + `drawsBackground = NO`）、`nextEventMatchingMask:` 主事件循环（含最小化/主动隐藏防误退保护）、Dock `setBadgeLabel:`、POSIX `open` + `flock` 单实例锁（`src/unix_lock.lin`）、全部 7/7 窗口控制、GCD 主队列派发与 `stopLoading` → `setContentView: nil` → `orderOut:` → `close` → `release` 确定性释放。
  - **Linux**：按顺序探测 `libwebkit2gtk-4.1.so.0` → `libwebkit2gtk-4.0.so.0` 与 `libgtk-3.so.0`（`webkit2gtk`），使用 `gtk_init_check`、`webkit_user_script_new`（`TOP_FRAME`、`AT_DOCUMENT_START`）在 `webkit_web_view_load_uri` 前完成真 Preload 注入、`gtk_window_set_decorated(0)` 实现 `frameless`、32B `GdkRgba` `webkit_web_view_set_background_color`、全部 7/7 窗口控制（活窗口 `gtk_window_resize`、`Hide`、`Minimize`、`Maximize`、`SetFullscreen`）、POSIX `open` + `flock` 单实例锁、`gtk_main()` 主事件循环与 `destroy` → 安全 `gtk_main_quit`、`g_idle_add` 派发及关闭时有限次排空待处理事件。
  - **候选路径顺序**：显式 `WebViewConfig.explicitLibraryPath` → 环境变量 `GROVE_WEBVIEW_LIB` → 去重后的平台默认库名。
  - **优雅降级**：缺失运行时返回 `RuntimeStatus{ available: false; backend: "unsupported"; ... }` 与 `GroveErrorKind.Unsupported`，绝不 panic。
- **安全不变式**：
  - 在任何原生 `Open` 调用前强制执行 `ValidateLaunchUrl`：默认（`allowHttpsRemote: false`）仅允许带显式端口（`1..65535`）的环回 HTTP URL（`http://127.0.0.1:<port>/...`、`http://localhost:<port>/...`、`http://[::1]:<port>/...`），严拒 `file://`、`javascript:`、`data:`、`vbscript:`、非环回 `http://`、userinfo（`@`）、`%`/`\` 权威混淆、CRLF/空白/NUL 及超长 URL（`MAX_URL_BYTES = 8192`）。
  - 拒绝 `title`、`url`、`userAgent`、`explicitLibraryPath` 与 JS 脚本中的嵌入 `\0` 字节（并在 `userAgent` 中拒绝控制字符/CRLF）。
  - `EscapeJsEvalPayload` 拒绝 NUL 与超长脚本，安全转义 `\`、`"`、`'`、`\r`、`\n`、`\t`、`</`、U+2028/U+2029 与其余 ASCII 控制字节；无需转义时走零分配快路径。
- **并发安全、主事件循环与生命周期（`0.4.0`）**：
  - `NativeWebViewDriver` 实现 `grove.webview.WebViewDriver`（`Open`、`EvalJs`、`Close`）以及全部 7/7 `grove.webview.WindowController` 操作（`Show`、`Hide`、`SetTitle`、`Resize`、`Minimize`、`Maximize`、`SetFullscreen`），并提供 `RunEventLoop`、`IsOpen`、`Backend`、`LibraryPath`、`AllowHttpsRemote`、`WindowId`、`SetWindowId`、`AcquireSingleInstance` 与 `SetTrayBadge`。
  - `WebViewConfig.runEventLoop` 默认为 `true`（在 `Open` 中阻塞进入原生 OS GUI 主循环，正常关窗退出置 `exitedNormally = true` 使 `RunWith` 兜底 `EvalJs` 兼容返回 `.Ok(.())`）；设为 `false` 可在进入 `driver.RunEventLoop()` 前先配置窗口。
  - `WebViewConfig.singleInstance` + `appId` 获取操作系统级单实例锁（Unix `open` + `flock` 位于 `src/unix_lock.lin`，Windows `CreateMutexW` + `ERROR_ALREADY_EXISTS`），冲突返 `GroveErrorKind.LimitExceeded`，`Close()` 时自动释放。
  - `backgroundColorHex`（经纯 Lin `ParseHexColorRgba` 解析 `#RRGGBB` / `#RRGGBBAA`）与 `frameless` 已在三端原生接线，根治暗色模式启动闪白。
  - 使用堆箱状态 + `Mutex` 驱动互斥锁，`Close()` 幂等且支持多协程并发调用。
- **与 `dialogs@0.1.1` 天然配对**：
  - 本仓**不重复实现**文件选择/保存对话框、文件夹选择、消息框、系统通知和托盘图标；应用层在 `grove.webview` 注册受 `Capability.Dialogs` 管控的命令回调时直接调用 `lin-community/dialogs`（`>= 0.1.1`）即可。

## 快速上手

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
		println("WebView 不可用: " + status.detail)
		return
	}
	let driver = match grove_webview.NativeDriverWith(grove_webview.WebViewConfig{
		allowHttpsRemote: false
		allowDevTools: false
		userAgent: "MyGroveApp/0.1"
	}) {
		.Ok(d) => d
		.Err(e) => {
			println("创建驱动失败: " + e.ToString())
			return
		}
	}
	let app = match webview.WebViewApp.New(webview.WindowOptions{ title: "My Grove App" }) {
		.Ok(a) => a
		.Err(e) => {
			println("初始化应用失败: " + e.ToString())
			return
		}
	}
	match app.RunWith(driver) {
		.Ok(_) => println("已在后端启动: " + status.backend)
		.Err(e) => println("运行失败: " + e.ToString())
	}
}
```

## 公开 API 概览

- 结构体：`WebViewConfig`、`RuntimeStatus`、`WindowInitArgs`、`NativeWebViewDriver`、`RgbaColor`、`GdkRgba`
- 常量：`VERSION`、`ENV_WEBVIEW_LIB`、`MAX_URL_BYTES`、`MAX_TITLE_BYTES`、`MAX_USER_AGENT_BYTES`、`DEFAULT_MAX_SCRIPT_BYTES`
- 函数：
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
- `NativeWebViewDriver` 方法（实现 `grove.webview.WebViewDriver` 与 `WindowController`）：`Open(self, url, opts)`、`RunEventLoop(self)`、`EvalJs(self, script)`、`Close(self)`、`Show(self)`、`Hide(self)`、`SetTitle(self, title)`、`Resize(self, width, height)`、`Minimize(self)`、`Maximize(self)`、`SetFullscreen(self, enabled)`、`AcquireSingleInstance(self, appId)`、`SetTrayBadge(self, count)`、`WindowId(self)`、`SetWindowId(self, id)`、`IsOpen(self)`、`Backend(self)`、`LibraryPath(self)`、`AllowHttpsRemote(self)`。

## 性能基线（Performance Baselines）

在 **Lin 0.22.0（`aarch64-macos`）** 下执行 `lin bench --opt speed --time 100ms --samples 3 .` 的实测结果：

| 基准项 | 中位数 (Median) | 波动 (+/-) | 均值 (Mean) | B/op | allocs/op |
| --- | ---: | ---: | ---: | ---: | ---: |
| `BenchValidateLaunchUrl` | 221.8 ns | 3.0% | 222.6 ns | 0 B | 0 |
| `BenchResolveWebViewCandidates` | 533.4 ns | 0.1% | 533.6 ns | 194 B | 4 |
| `BenchBuildWindowInitArgs` | 349.8 ns | 2.9% | 348.9 ns | 0 B | 0 |
| `BenchEscapeJsEvalPayload` | 740.0 ns | 0.8% | 737.3 ns | 118 B | 2 |
| `BenchValidateLaunchUrlWithScheme` | 170.1 ns | 4.1% | 173.4 ns | 0 B | 0 |

## 测试与无头 2-OS CI

默认测试套件绝不打开真实 OS 窗口，也不依赖 Xvfb 或 `DISPLAY`：

```bash
lin fetch .
lin fmt --check .
lin check --deny-warnings .
lin test --no-cache -v .
lin test --no-cache --race -v .   # Linux/macOS
```

## 已知限制（Known Limitations）

- **FFI 插件边界**：本包通过 `dynload` 与 `std.ffi` 动态加载系统 WebView 共享库，属于**非 `[pure]` 包**；`wasm32` / `js` / `bare` 等无动态库目标通过 `backend_stub.lin` 安全编译，并返回 `available: false` / `.Unsupported`。
- **Windows WebView2 COM 宿主与 STA 消息泵（`0.2.0`）**：`backend_windows_com.lin` + `backend_windows_win32.lin` + `backend_windows.lin` 已实现 C-ABI `IUnknown` 与 WebView2 完成回调虚表、UTF-16LE `LPCWSTR` 编码器、Win32 STA 消息泵、`ExecuteScript` 及失败路径逆序资源释放。自动化单测在无头环境下验证了 COM 虚表布局、`QueryInterface`/`AddRef`/`Release` 引用计数、`Invoke` 回调派发、错误清理顺序与 UTF-16LE 编码；交互式渲染建议在安装有 Evergreen WebView2 运行时的真实 Windows 桌面做手动冒烟验证。
- **macOS / Linux 生命周期与无头 CI**：`backend_macos.lin`（`NSApplication` + `NSWindow` + `WKWebView`，含 GCD 主队列派发与确定性 `Close()` 释放）与 `backend_linux.lin`（`WebKit2GTK` + `GTK3`，含 `gtk_init_check`、`destroy` → 安全 `gtk_main_quit` 及 `g_idle_add` JS/销毁派发）均可无弹窗编译与探测。2-OS 自动化 CI 全程 **100% 无头运行**（无 Xvfb、无 `DISPLAY`、不打开真实窗口）；建议在目标桌面环境执行一次手动 GUI 冒烟验证。
- **环回 HTTP 需显式端口**：`ValidateLaunchUrl` 要求环回 `http://` URL 必须包含显式端口（`1..65535`，与 `grove.webview` 默认绑定的 `127.0.0.1:0` 一致）。
- **不重复实现弹窗与托盘**：原生文件对话框、消息提示、通知与系统托盘请搭配 `lin-community/dialogs@0.1.1` 使用。

## 许可证

Apache-2.0 — 详见 [LICENSE](LICENSE)。
