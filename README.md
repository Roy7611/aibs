# AI头脑风暴

本地优先的多智能体圆桌会议。项目、话题、独立分析、自由辩论、投票、裁决、纪要、批注和导出均在本地完成。浏览器插件与桌面端复用同一份工作台和网页适配运行时代码，不维护第二份 TypeScript 副本。

## 源码结构

```text
aibs/
├─ shared/
│  ├─ workbench/          # React + TypeScript 工作台
│  └─ runtime/            # 后台调度、网页内容脚本、选择器与适配器
├─ browser-extension/     # Manifest V3 插件、侧边栏、构建脚本、测试与商店资料
├─ desktop-electron/      # Electron 多标签页桌面端
└─ desktop-tauri/         # Tauri 实验端及浏览器原生消息宿主
```

## 环境准备

要求 Node.js 20.19+ 或 22.12+，以及 npm。首次开发安装根目录和工作台依赖：

```bash
npm install
npm --prefix shared/workbench install
```

Electron 和 Tauri 的 Node 依赖分别在各自目录安装：

```bash
npm --prefix desktop-electron install
npm --prefix desktop-tauri install
```

Tauri 还需要 Rust、Cargo 和对应平台的 Tauri 系统依赖。

## 浏览器插件

插件直接操作用户已经打开的 AI 原网页，不需要填写 API Key，也不经过中转服务器。

```bash
npm run build:extension
```

1. 打开 `edge://extensions` 或 `chrome://extensions`，开启“开发人员模式”。
2. 点击“加载已解压的扩展”，选择 `browser-extension/dist-extension/`。
3. 刷新已经打开的 AI 原网页，点击浏览器工具栏中的“AI头脑风暴”图标。
4. 需要登录或处理真人验证时，直接在原网页操作。

Windows 也可以先构建插件，再运行 `browser-extension/启动AI脑暴.cmd`，由独立 Edge 用户目录加载插件并打开工作台。

市场上传包：

```bash
npm run package:extension
```

产物位于 `browser-extension/release/aibs-extension-<版本>.zip`。

## Electron 桌面端

Electron 使用 `BaseWindow + WebContentsView` 承载工作台和多个 AI 标签页，在主进程复用 `shared/runtime`。第三方网页在隔离环境中运行，不开放 Node.js 或桌面 IPC 权限；登录会话保存在桌面端独立用户目录中。

```bash
# 构建工作台后启动
npm run build:electron
npm run start:electron

# 或启动 Vite 与 Electron 开发环境
npm run dev:electron
```

顶部标签栏可切换工作台和 AI 网页。遇到登录或真人验证时，可直接在内嵌网页中处理；目标网站限制内嵌环境时，使用系统浏览器打开原网页作为兜底。

## Tauri 实验端

`desktop-tauri/` 保留了早期 Tauri 伴侣浏览器方案和 `native-host/`。它仍通过独立 Edge 加载浏览器插件，并非 Electron 的内嵌多标签页实现。

当前只保证源码归档、路径修正和 Rust 单元测试；最新共享工作台与 Tauri 原生消息桥的完整兼容性仍需单独验证，不能把 Electron 的验证结果视为 Tauri 已通过。

```bash
npm run test:tauri
# 完整开发或打包仍需安装 Tauri 环境：
npm run dev:tauri
npm run build:tauri
```

## 验证

```bash
# 共享工作台与浏览器插件
npm run check
npm test

# 其他浏览器回归可按需运行
node browser-extension/tests/async.test.mjs
node browser-extension/tests/manual-capture.test.mjs
node browser-extension/tests/recovery.test.mjs
node browser-extension/tests/workspace.test.mjs

# Electron 单元测试与真实窗口冒烟测试
npm run test:electron
npm run test:electron:integration

# Tauri 与原生消息宿主单元测试
npm run test:tauri
```

## 数据与边界

- 项目、话题、讨论和纪要保存在当前运行环境的 IndexedDB（数据库名 `aibs-workspace`）。
- 网页可用性受登录状态、真人验证、网络与目标网站升级影响；自动提问失败时可打开原网页处理，再抓回或手动补录回答。
- DeepSeek 已实测会限制当前 Electron 内嵌环境，不能宣称该席位已在内嵌页可用；不绕过网站检测，保留系统浏览器兜底。
- Kimi 可以打开内嵌登录页，但真实登录后的提问、流式回答和单席重试仍需单独验证。
