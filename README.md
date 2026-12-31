# AI头脑风暴 · aibs-extension

本地优先的多智能体圆桌会议。完整浏览器插件负责自动操作 AI 原网页；纯网页提供首次安装引导，也保留无需密钥的手动会议作为备用。项目、话题、独立分析、自由辩论、投票、裁决、纪要、批注和导出均在本地完成。

## 推荐：完整浏览器插件

插件使用标准多语言清单：中文名称为“AI头脑风暴”，英文名称为“AI Brain Storm”，内部包名仍为 `aibs-extension`。Chrome 与 Edge 审核通过后，首次打开纯网页会显示对应市场的直接安装入口，不需要填写 API Key。市场地址集中维护在 `shared/src/lib/extensionDistribution.ts`，两个前端不会各存一份。

尚未上架时，安装按钮会如实显示“尚未上架”，本地开发者安装步骤默认折叠。本地测试方式：

```bash
npm install
npm --prefix app install
npm --prefix extension-app install
npm run build:extension
```

1. 打开 `edge://extensions` 或 `chrome://extensions`，开启“开发人员模式”。
2. 点击“加载已解压的扩展”，选择项目中的 `dist-extension/`。
3. 刷新已经打开的 AI 原网页，点击浏览器工具栏中的“AI头脑风暴”图标（英文界面为“AI Brain Storm”）。
4. 需要登录时再登录或注册；Google AI 等能匿名提问的页面不强制登录。

插件支持九席自动提问、连续对话复用、回答抓回、后台记录人、单席补充和网页补答。浏览器会要求用户确认安装，网页不能静默安装扩展；未上架商店前不提供虚假的“一键安装”。

### 市场发布

```bash
npm run package:extension
```

该命令生成 `release/aibs-extension-<版本>.zip`，可直接上传到 Chrome Web Store 开发者后台和 Microsoft Partner Center。ZIP 根目录包含 `manifest.json`，Chrome 与 Edge 使用同一个 Manifest V3 包。首次提交需要开发者账号、商品说明、截图、隐私声明及平台审核；审核通过并取得真实商品页地址后，填入上述共享配置即可启用网页直接安装按钮。

## 纯网页备用模式

- 首次引导中点击“仍使用纯网页”即可进入，不需要 API Key。
- 首次使用未确认席位时会打开对应官网。可用性判断依据是可见、可编辑且有发送控件的对话框，而不是登录标识。
- 未安装检测助手时，需要点击“我已看到可提问对话框”；退出登录等后续变化无法自动同步。
- 发送问题后，在对应卡片点击“录入回答”，把 AI 原网页中的真实回答粘贴回来。手动内容同样进入后续讨论上下文和本地会议记录。
- 纯网页不再展示 API 配置入口。完整自动问答请使用浏览器插件，避免在多个版本中重复配置。

席位文字只表示“已入会／未入会”。头像右下角的连接灯独立表示状态：绿灯为已检测到可提问对话框，红灯为连接有问题，具体原因显示在 tooltip 中；灰色表示尚未检测。默认参会身份本身不代表已连线。

### 可选对话框检测助手

助手只用于纯网页备用模式，自动、持续检测对话框出现和消失，不读取回答正文，也不自动发送问题。完整插件用户不需要另装助手。

```bash
npm run build:helper
```

1. 打开 `edge://extensions` 或 `chrome://extensions`，开启“开发人员模式”。
2. 点击“加载已解压的扩展”，选择项目中的 `dist-helper/`。
3. 刷新本地工作台和已经打开的 AI 原网页。

当前助手桥接仅允许 `http://127.0.0.1` 和 `http://localhost` 上的本地工作台。

## 主要功能

- 研究项目与多层级话题树，支持置顶、归档、重命名、删除和分支话题。
- DeepSeek、Kimi、豆包、通义千问、腾讯元宝、ChatGPT、Claude、Google AI、Gemini 九种席位。
- 固定 A/B/C 席位、昵称、角色、红蓝阵营和记录人设置。
- 各抒己见（独立上下文）、自由辩论（共享上下文）、逐问题投票和用户裁决。
- 记录人纪要、求同存异、待裁决问题、引用批注、单席追问／解释／求证。
- 图片与文本附件、截图粘贴、语音输入、`@` 指定席位和快捷键发送。
- IndexedDB 本地持久化、JSON 备份、Markdown 成果导出、明亮／暗黑主题。

## 本地运行纯网页

要求：Node.js 20.19+ 或 22.12+，以及 npm。

```bash
npm install
npm --prefix app install
npm --prefix extension-app install
npm run dev
```

需要指定地址或端口时：

```bash
npm run dev -- --host 0.0.0.0 --port 7100
```

## 构建

```bash
# 纯静态网页，产物在 dist/
npm run build

# 完整浏览器插件，产物在 dist-extension/
npm run build:extension

# Chrome／Edge 双市场上传包，产物在 release/
npm run package:extension

# 可选检测助手，产物在 dist-helper/
npm run build:helper
```

纯静态产物可部署到普通静态网站托管，不包含扩展后台 Service Worker 或内容脚本。完整插件必须经过 `build:extension` 生成。

## 共享源码结构

- `shared/src/`：网页与插件共同使用的 React 界面、席位状态、讨论、纪要、项目和模板逻辑。
- `shared/src/lib/extension.ts`：插件运行环境检测与消息接口。
- `shared/src/lib/seatAvailability.ts`：纯网页人工确认、助手通信和席位可用性判断。
- `shared/src/components/PluginInstallGuide.tsx`：首次完整插件安装引导。
- `app/`：纯网页构建入口，只负责平台打包。
- `extension-app/`：插件工作台构建入口，只负责平台打包。
- `background.js`、`content.js`、`config/selectors.js`、`lib/adapter.js`：插件自动问答与网页适配层。

两套构建共用 `shared/src`，不再分别修改 `app/src/App.tsx` 和 `extension-app/src/App.tsx`。旧本地副本暂时保留作迁移对照，不参与当前构建。

## 验证

```bash
npm run check
npm test
npm run test:helper
npm run test:extension
```

浏览器测试覆盖首次插件引导、已入会／未入会、未确认不发送、人工确认、防重复打开、手动回答、本地持久化和移动端布局。助手测试验证登录页拒绝、对话框出现、退出登录失效、不可用发送拦截和 Google AI 匿名可用。插件测试验证自动问答、富文本抓回、连续对话复用和正常入会。

## 数据与边界

- 项目、话题、讨论和纪要保存在当前浏览器的 IndexedDB（数据库名 `aibs-workspace`）。
- 纯网页备用模式支持图片与常见文本附件；PDF、Word 等二进制文档请先在 AI 原网页上传，再手动录入回答。
- 纯网页不会读取其他标签页的登录会话或回答正文；可选助手只同步对话框与发送控件状态。
- 完整插件只通过用户安装的浏览器扩展操作对应 AI 原网页，不经过中转服务器。
