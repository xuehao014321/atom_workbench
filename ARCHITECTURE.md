# 日常集 (Atom Workbench) - 项目架构地图 (ARCHITECTURE.md)

本文档为开发与 AI 辅助分析提供快速索引地图，帮助在检索和修改代码时迅速定位模块，避免全局扫描。

---

## 1. 架构总览与分层目录

```text
atom_workbench/
├── server.js                   # 🚀 应用入口：Express 服务启动、路由挂载 (PORT: 3000/3002)
├── database.sqlite             # 💾 SQLite 数据持久化文件
├── package.json                # 📦 依赖管理与测试脚本 (npm test)
│
├── src/                        # 🧠 后端核心业务层
│   ├── config/                 # ⚙️ 配置与数据库定义
│   │   └── db.js               # SQLite 连接与全表结构初始化 (initDb)
│   │
│   ├── routes/                 # 🌐 HTTP 接口与控制器层 (/api/*)
│   │   ├── shortcut.js         # 📱 手机端/快捷指令接收接口 (/api/shortcut/bill, Bearer Token 鉴权)
│   │   ├── finance.js          # 💰 记账与流水接口 (/api/finance/*, /api/money_records)
│   │   ├── voice.js            # 🎙️ 语音输入与 DeepSeek 结构化解析 (/api/voice_parse, /api/voice_commit)
│   │   ├── calendar.js         # 📅 苹果/系统日历 ics 订阅源接口 (/api/calendar.ics)
│   │   ├── crud.js             # 🗄️ 通用表增删改查 REST API (/api/:table)
│   │   ├── planner.js          # 📝 日程规划与任务调度接口
│   │   └── notify.js           # 🔔 Webhook / Bark 消息推送接口
│   │
│   └── services/               # 💼 核心业务逻辑与数据处理服务
│       ├── lunar.js            # 🌙 农历天文算法核心：1900-2100 阴阳历互转、倒数天数、虚岁/周年
│       ├── finance.js          # 账目核心引擎：多账户、多币种折算、退款校验、去重、状态机
│       ├── finance-parser.js   # 账单与文字解析：DeepSeek AI 智能识币种/金额 + 离线正则兜底 + CSV 解析
│       ├── finance-store.js    # 单例财务服务初始化与就绪等待 (ready promise)
│       ├── notifier.js         # 外部通知推送服务 (Bark iOS / Server酱 / Webhook)
│       ├── scheduler.js        # 后台定时调度器 (早晨/晚间日程与公历农历纪念日提醒)
│       ├── voice-details.js    # 语音输入中的复杂字段提取
│       └── planner.js          # 任务重复周期与日程生成服务
│
├── public/                     # 🎨 前端 SPA 单页应用 (Vanilla JS + PWA)
│   ├── index.html              # 页面骨架：仪表盘、记账面板、习惯、日程、各种弹窗
│   ├── lunar.js                # 🌙 纯前端轻量农历历法引擎 (Vanilla JS 原生无依赖)
│   ├── app.js                  # 核心应用逻辑：页面切换、本地缓存 (state)、事件总线
│   ├── finance.js              # 记账模块逻辑：多币种全局折算视角 (CNY/SGD/MYR)、账户卡片、筛选
│   ├── finance.css             # 记账专属样式：币种胶囊按钮、流水卡片、收支配色
│   ├── style.css               # 全局样式系统：设计变量、暗黑/明亮主题、基础排版
│   ├── sw.js / manifest.json   # PWA 离线支持与手机全屏配置
│   └── ios_widget_large.js     # iOS 桌面小组件扩展
│
└── test/                       # 🧪 自动化测试套件 (node --test)
    ├── finance.test.cjs        # 财务核心服务、多币种、账户平衡与退款测试
    ├── finance-http.test.cjs   # 记账 HTTP 接口与手机 Token 鉴权测试
    ├── finance-capture.test.cjs# 截图文字、通知提取与异常过滤测试
    ├── planner.test.cjs        # 周期任务与日程生成算法测试
    └── planner-http.test.cjs   # 任务 HTTP API 测试
```

---

## 2. 核心模块与定位速查

| 开发任务 / 需求 | 优先查看的文件 | 核心函数 / 关键点 |
| :--- | :--- | :--- |
| **手机快捷指令 OCR 记账** | `src/routes/shortcut.js`<br>`src/services/finance-parser.js` | `router.post('/bill')`<br>`parseBillTextSmart` (DeepSeek 识币种与金额) |
| **多币种、汇率与账户管理** | `src/services/finance.js`<br>`src/services/finance-parser.js` | `convertAmount`<br>`bootstrap`、`saveAccount`、`savePreferences` |
| **前端看板首页与流水联动** | `public/app.js`<br>`public/finance.js` | `renderDashboard` (汇率联动)<br>`window.FinanceWorkbench.dashboard` |
| **数据库建表与表结构变更** | `src/config/db.js` | `initDb`、`money_records` 表列定义 |
| **语音输入与 AI 提取** | `src/routes/voice.js` | `callDeepSeek`、`router.post('/voice_parse')` |
| **定时提醒与外部推送** | `src/services/scheduler.js`<br>`src/services/notifier.js` | `initScheduler`、`pushNotification` (Bark / Webhook) |
| **运行与测试** | 根目录 `package.json` | `npm test`（运行全部 46 个自动化单元测试） |

---

## 3. 高效搜索与定位技巧

在进行排查与修改时，推荐遵循以下规则以节省上下文和响应时间：
1. **用 ripgrep 精准定位行号**：
   ```powershell
   rg -n "parseBillTextSmart" src/
   rg -n "dashboardCurrencyPills" public/
   ```
2. **只读目标行附近片段**，避免一次性加载成千上万行长文件。
3. **测试验证**：每次改动核心逻辑后运行 `npm test`，确保 46 个用例全绿通过。
