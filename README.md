# 日常集 (Atom Workbench) - 项目架构与模块化指南

欢迎使用日常集（Atom Workbench）！本项目已经完成模块化重构，前后端职责分明，各功能独立解耦。

---

## 📁 目录结构与功能分布

```text
atom_workbench/
├── server.js                  # 后端主入口（轻量入口，仅 30 余行，负责挂载路由与启动服务）
├── database.sqlite            # 本地 SQLite 生产数据库（存储所有日程、NTU事项、财务、健康等数据）
├── package.json               # 项目依赖与配置
│
├── src/                       # 后端核心业务模块
│   ├── config/
│   │   └── db.js              # 数据库连接与 9 张核心表结构初始化 (initDb)
│   │
│   ├── routes/                # HTTP 路由接口层（按业务拆分）
│   │   ├── crud.js            # 通用数据库增删改查接口 (/api/:table 与 /api/settings)
│   │   ├── calendar.js        # 苹果日历 / 跨平台订阅源生成 (/api/calendar.ics)
│   │   ├── voice.js           # 智能语音指令解析与自动入库 (/api/voice_parse, /api/voice_commit)
│   │   └── notify.js          # 通知测试与 Webhook 连通性测试 (/api/test_push)
│   │
│   └── services/              # 后台独立服务层
│       ├── notifier.js        # 外部推送分发引擎 (支持 Bark iOS、微信 PushPlus、Server酱、自定义 Webhook)
│       └── scheduler.js       # Node-cron 定时任务引擎 (每分钟截止日提前15分钟提醒、每天早9点日程早报、晚8点习惯打卡)
│
└── public/                    # 前端页面与 PWA 静态资源
    ├── index.html             # 单页主应用 HTML（含日历订阅弹窗、各模块视图）
    ├── app.js                 # 前端核心业务逻辑（数据双向同步、视图渲染、表单交互）
    ├── style.css              # 现代化响应式深浅色主题样式表
    ├── sw.js                  # PWA 离线缓存 Service Worker
    ├── manifest.json          # Web App 桌面/手机安装清单
    ├── favicon.svg / png      # 应用图标
    └── assets/                # 静态图片资源 (hero.png 等)
```

---

## 🧭 后续维护速查表（修改哪里看这里）

| 需求场景 | 对应修改的文件 |
| :--- | :--- |
| **新增或修改数据库表、字段** | `src/config/db.js` |
| **修改通用 API、数据保存逻辑** | `src/routes/crud.js` |
| **修改 iPhone 苹果日历订阅格式、提醒时间** | `src/routes/calendar.js` |
| **修改智能语音助手的 Prompt 或解析字段** | `src/routes/voice.js` |
| **调整 Bark / 微信推送的模板或通道** | `src/services/notifier.js` |
| **调整定时提醒频率（如早报时间、提醒提前量）** | `src/services/scheduler.js` |
| **修改前端页面排版、按钮、弹窗** | `public/index.html` |
| **修改前端数据渲染、计算逻辑、交互** | `public/app.js` |
| **修改前端颜色、间距、暗黑模式样式** | `public/style.css` |

---

## 🚀 启动与部署

### 付款模块（2026-10-16）

手机接入、账单模板、凭证配置与保留数据库的更新步骤见 [付款模块接入说明](付款模块接入说明-2026-10-16.md)。财务逻辑独立在 `src/services/finance.js`、`finance-parser.js`，接口在 `src/routes/finance.js` 与 `shortcut.js`，页面在 `public/finance.js` / `finance.css`。服务启动时自动迁移旧账；旧账按 CNY 保留，新账使用设置中的默认币种。

- `GET /api/finance/bootstrap`：账户、流水、偏好。
- `POST /api/finance/accounts`、`/preferences`、`/transactions`：账户、预算与流水保存。
- `POST /api/finance/import/preview`、`/commit`：预览和批量导入。
- `POST /api/shortcut/bill`：手机收集入口，需 `FINANCE_INGEST_TOKEN` Bearer 凭证。
- 通知为主、截图补录的配置与真机验证见[通知优先记账接入](通知优先记账接入-2026-10-16.md)。通知处理在 `src/services/finance-capture.js`；`source: notification` 接收 App、标题、正文与带时区的 `received_at`，每个事件须提供稳定的 `Idempotency-Key`。
- 通知先走规则，陌生格式由 `src/services/finance-notification-ai.js` 调用现有 DeepSeek 并核对原文证据，仍不能确定才待确认。流水保留 `parse_method`，重复请求跳过 AI；没有新增依赖。
- 微信、支付宝、TNG 的公开通知样例、证据边界及筛选顺序见[通知格式与筛选](微信支付宝TNG通知格式与筛选-2026-10-16.md)，固定格式模块为 `src/services/finance-notification-rules.js`。
- `npm test`：使用内存数据库验证，不读取生产账目。
- 本地隔离开发可设置 `ATOM_DB_PATH=:memory:`；正常启动默认仍使用项目的 `database.sqlite`。

### 1. 本地开发运行

语音与重复日程（2026-10-16）的规则、字段映射、测试和部署说明见[修复记录](语音与重复日程修复-2026-10-16.md)。日期计算共用`public/planner-recurrence.js`；日程整批保存位于`src/services/planner.js`，接口位于`src/routes/planner.js`，其他语音字段保存位于`src/services/voice-details.js`。全项目`npm test`共74项测试。

```bash
node server.js
# 或指定端口启动：
PORT=3000 node server.js
```

### 2. 服务器部署（PM2）
```bash
cd /var/www/atom_workbench
PORT=3002 pm2 restart atom_workbench --update-env
pm2 status
```
