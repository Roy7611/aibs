# AI头脑风暴 · aibs-extension

本地优先的多智能体圆桌会议。当前只维护浏览器插件和 Windows 桌面启动入口，不再提供独立纯网页应用。项目、话题、独立分析、自由辩论、投票、裁决、纪要、批注和导出均在本地完成。

## 浏览器插件

插件使用标准多语言清单：中文名称为“AI头脑风暴”，英文名称为“AI Brain Storm”，内部包名为 `aibs-extension`。插件直接操作用户已经打开的 AI 原网页，不需要填写 API Key，也不经过中转服务器。

本地构建与安装：

```bash
npm install
npm --prefix extension-app install
npm run build:extension
```

1. 打开 `edge://extensions` 或 `chrome://extensions`，开启“开发人员模式”。
2. 点击“加载已解压的扩展”，选择项目中的 `dist-extension/`。
3. 刷新已经打开的 AI 原网页，点击浏览器工具栏中的“AI头脑风暴”图标（英文界面为“AI Brain Storm”）。
4. 需要登录时再登录或注册；支持匿名提问的页面不强制登录。

插件支持九席自动提问、连续对话复用、回答抓回、后台记录人、单席补充和网页补答。席位文字只表示“已入会／未入会”；头像右下角的连接灯独立表示可用性，具体原因显示在 tooltip 中。

### 市场发布

```bash
npm run package:extension
```

该命令生成 `release/aibs-extension-<版本>.zip`，可上传到 Chrome Web Store 开发者后台和 Microsoft Partner Center。ZIP 根目录包含 `manifest.json`，Chrome 与 Edge 使用同一个 Manifest V3 包。首次提交需要开发者账号、商品说明、截图、隐私声明及平台审核。

取得真实商品页地址后，将其填入 `extension-app/src/lib/extensionDistribution.ts`，不要使用搜索页或虚构地址。

## Windows 桌面启动入口

先执行 `npm run build:extension`，再运行根目录的 `启动AI脑暴.cmd`。启动器会使用独立的 Edge 用户目录加载 `dist-extension/`，并直接打开插件工作台。

该入口复用浏览器插件和 Microsoft Edge，不是另行开发的原生桌面客户端；运行前需要安装 Edge。

## 主要功能

- 研究项目与多层级话题树，支持置顶、归档、重命名、删除和分支话题。
- DeepSeek、Kimi、豆包、通义千问、腾讯元宝、ChatGPT、Claude、Google AI、Gemini 九种席位。
- 固定 A/B/C 席位、昵称、角色、红蓝阵营和记录人设置。
- 各抒己见（独立上下文）、自由辩论（共享上下文）、逐问题投票和用户裁决。
- 记录人纪要、求同存异、待裁决问题、引用批注、单席追问／解释／求证。
- 图片与文本附件、截图粘贴、语音输入、`@` 指定席位和快捷键发送。
- IndexedDB 本地持久化、JSON 备份、Markdown 成果导出、明亮／暗黑主题。

## 开发

要求：Node.js 20.19+ 或 22.12+，以及 npm。

```bash
npm install
npm --prefix extension-app install
npm run dev
```

需要指定开发服务器地址或端口时：

```bash
npm run dev -- --host 0.0.0.0 --port 7100
```

开发服务器只用于插件界面开发与调试，不是独立交付的纯网页产品。

## 构建

```bash
# 浏览器插件，产物在 dist-extension/
npm run build

# 与 npm run build 等价的显式命令
npm run build:extension

# Chrome／Edge 双市场上传包，产物在 release/
npm run package:extension
```

## 源码结构

- `extension-app/`：插件工作台界面、项目、讨论、纪要、批注和模板逻辑。
- `extension-app/vitePlugin.ts`：工作台开发与构建的本地依赖解析。
- `background.js`、`content.js`、`config/selectors.js`、`lib/adapter.js`：插件自动问答与网页适配层。
- `manifest.json`、`sidepanel.*`：插件清单与侧边栏入口。
- `启动AI脑暴.cmd`：Windows 桌面启动入口。
- `store/`：Chrome／Edge 商店资料与发布检查清单。

## 验证

```bash
npm run check
npm test
npm run test:extension

npm run build:extension
node tests/async.test.mjs
node tests/manual-capture.test.mjs
node tests/recovery.test.mjs
node tests/workspace.test.mjs
```

插件测试覆盖自动问答、富文本抓回、连续对话复用、正常入会、手动补答和扩展重载后的回答恢复。

## 数据与边界

- 项目、话题、讨论和纪要保存在当前浏览器的 IndexedDB（数据库名 `aibs-workspace`）。
- 插件只通过用户安装的浏览器扩展操作对应 AI 原网页，不经过中转服务器。
- 网页可用性受登录状态、真人验证、网络与目标网站升级影响；自动提问失败时可打开原网页处理，再抓回或手动补录回答。
