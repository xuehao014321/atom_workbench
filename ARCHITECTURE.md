# 日常集 (Atom Workbench) - 项目架构地图 (ARCHITECTURE.md)

本文档为开发、维护与多 Agent 协作提供精确的代码索引地图，帮助在检索和修改时迅速定位模块，避免全局扫描。

---

## 1. 架构总览与分层目录

```text
atom_workbench/
├── server.js                          # 🚀 应用入口：Express 5 启动、.env 加载、路由挂载与鉴权门禁 (默认 PORT=3000 / .env 常用 3002)
├── package.json                       # 📦 依赖管理与测试脚本 (`npm test` -> `node --test test`)
├── database.sqlite                    # 💾 默认 SQLite 数据文件（Owner 主库；隔离测试使用 ATOM_DB_PATH=:memory:）
├── .env.example                       # 🔐 环境变量模板（PORT、VISION_API_*、DEEPSEEK_API_KEY）
├── .gitignore                         # 🙈 忽略 node_modules/、data/、*.sqlite*、.env*、.scratch/、*.zip 等
├── TEAMWORK_GUIDE.md                  # 🤝 中文快速指南：/teamwork 多 Agent 并行协作触发、模板与记忆更新流程
├── Apple-Health-快捷指令接入指南.md    # 🍎 iOS Shortcuts 接入 /api/shortcut/health 的配置与排障规范
│
├── .agents/                           # 🤖 多 Agent 记忆库与协作规范
│   ├── memory/                        # 跨会话项目记忆 (Memory Bank)
│   │   ├── projectbrief.md            # 项目定位、技术栈、核心模块与用户级红线
│   │   ├── systemPatterns.md          # 多租户隔离、路由挂载顺序、AI 兜底、PWA 缓存与软删除模式
│   │   ├── activeContext.md           # 当前 Git HEAD 快照、测试基线、嵌套仓库与未跟踪目录说明
│   │   └── progress.md                # 已完成里程碑及后续迭代记忆更新协议
│   └── skills/
│       └── atom-workbench-teamwork/
│           └── SKILL.md               # `/teamwork` Swarm 协作总纲（互斥文件矩阵、交接协议、5 项红线与 Brief 模板）
│
├── src/                               # 🧠 后端核心层
│   ├── config/
│   │   └── db.js                      # ⚙️ SQLite 连接、`AsyncLocalStorage` (`dbContext`) 多租户 `db` Proxy 与全表初始化/迁移 (`initDb`)
│   │
│   ├── routes/                        # 🌐 HTTP 接口层 (9 个路由模块)
│   │   ├── auth.js                    # 🔐 身份认证与多租户鉴权中间件 (`/api/auth/*`、`authMiddleware`)
│   │   ├── shortcut.js                # 📱 iOS 快捷指令入口 (`/api/shortcut/bill`、`/api/shortcut/health`，`FINANCE_INGEST_TOKEN` 校验)
│   │   ├── calorie.js                 # 🥗 AI 拍照识热量与营养素重算 (`/api/fitness/*` 及 `/api`、`/fitness`、`/` 兼容挂载)
│   │   ├── finance.js                 # 💰 财务全量接口 (`/api/finance/*`、`/api/money_records*`)
│   │   ├── planner.js                 # 📝 重复日程预览与原子级批量创建 (`/api/planner/preview`、`/api/planner/series`)
│   │   ├── crud.js                    # 🗄️ 通用 8 表 CRUD、软删除/恢复与回收站清空 (`/api/:table`、`/api/trash/empty`、`/api/settings`)
│   │   ├── calendar.js                # 📅 iOS/Mac 日历订阅源 (`/api/calendar.ics`，支持公/农历纪念日与 `calendarToken`)
│   │   ├── voice.js                   # 🎙️ 语音输入 DeepSeek 结构化解析与入库 (`/api/voice_parse`、`/api/voice_commit`)
│   │   └── notify.js                  # 🔔 推送连通性测试 (`/api/test_push`)
│   │
│   └── services/                      # 💼 核心业务逻辑与基础设施层 (15 个服务模块)
│       ├── auth.js                    # 多租户账号、scrypt 密码、90 天会话、`userContextCache` 子库管理
│       ├── finance.js                 # `createFinanceService`：整数分 (`amount_minor`)、多账户/转账/退款、去重与商户规则
│       ├── finance-store.js           # 财务服务 `dbContext` 租户 Proxy（包裹 `defaultFinance`）
│       ├── finance-parser.js          # 多币种汇率折算、DeepSeek 账单识图/文本解析、CSV/XLSX 解析与订单拆解 (`deconstructTransaction`)
│       ├── finance-capture.js         # 通知优先记账管线 (`prepareNotification`)：过滤噪声、规则匹配、AI 兜底
│       ├── finance-notification-rules.js # 微信支付 / 支付宝 / TNG 确定性通知规则 (`matchNotificationFormat`)
│       ├── finance-notification-ai.js # DeepSeek 通知解析与原文逐字核对 (`interpretNotification`、`verifyInterpretation`)
│       ├── finance-email.js           # IMAP 邮箱账单自动同步 (`imapflow`/`mailparser`)、ZIP 密码提取与待解锁队列
│       ├── food-calorie.js            # 多模态食物热量识别（DeepSeek-Flash / Vision API / 离线 `NUTRITION_DB` 启发式兜底）
│       ├── lunar.js                   # 🌙 1900–2100 农历/公历互转、闰月与周年倒数 (`LunarCalendar`)
│       ├── planner.js                 # `createPlannerService`：重复日程展开与事务性批量写入
│       ├── planner-store.js           # 日程服务 `dbContext` 租户 Proxy（包裹 `defaultPlanner`）
│       ├── voice-details.js           # 语音解析附属表落库 (`fitness_logs`、`habit_logs`、`shopping_items`、`media_records`、`anniversaries`)
│       ├── notifier.js                # 外部推送执行器（PushPlus、Server酱、Bark iOS、自定义 Webhook）
│       └── scheduler.js               # `node-cron` 后台任务（1 分钟日程提醒、09:00 早报/纪念日、20:00 习惯打卡、2h 邮箱账单同步）
│
├── public/                            # 🎨 前端 SPA 与 PWA 静态资源 (Vanilla HTML/CSS/JS)
│   ├── index.html                     # 单页主骨架（8 个视图 + `#trashModal` 回收站等弹窗；资源带 `?v=` 缓存参数）
│   ├── app.js                         # 核心应用逻辑、档案与数据回收站控制、运动-健身-习惯三端联动、本地缓存同步
│   ├── style.css                      # 全局样式系统与主题变量
│   ├── auth.js / auth.css             # 登录/注册/邀请码门禁、`window.fetch` 拦截（访客沙盒 vs 鉴权会话）与账号管理弹窗
│   ├── finance.js / finance.css       # `FinanceWorkbench`：多币种全局视角、账单导入预览、邮箱同步/ZIP 解锁与智能整理
│   ├── calorie-scanner.js / .css      # 拍照/拖拽/剪贴板识热量、画布像素压缩分析、份量滑块重算与离线兜底
│   ├── lunar.js                       # 纯前端 `window.LunarCalendar` 历法引擎
│   ├── planner-recurrence.js          # UMD 重复日程展开器（前后端共用）
│   ├── sw.js                          # PWA Service Worker（`CACHE_NAME = 'atom-v72'`，HTML/核心脚本网络优先+离线回退）
│   ├── manifest.json                  # PWA 安装清单
│   ├── ios_widget_large.js            # iOS Scriptable 桌面毛玻璃大组件脚本
│   ├── widget_preview.html            # iOS 组件与毛玻璃看板预览页
│   ├── favicon.svg / favicon.png      # 应用图标
│   ├── initial_state.json / build_ui.js # 示例初始状态数据与早期 UI 构建脚本
│   └── assets/hero.png                # 首页视觉素材
│
└── test/                              # 🧪 自动化测试套件 (`npm test` -> `node --test test`，共 17 文件 / 124 条用例)
    ├── auth-multiuser.test.cjs               # 多租户鉴权门禁、数据物理隔离、calendarToken 与权限边界
    ├── calorie-scanner.test.cjs              # 食物营养计算、启发式组餐与预设套餐
    ├── finance.test.cjs                      # 整数分、多币种、账户余额、退款校验与去重规则
    ├── finance-capture.test.cjs              # 通知采集过滤、时区时间戳、币种推断与防重入账
    ├── finance-deconstruct.test.cjs          # 美团/大众点评/商超/地铁账单拆解与历史重清洗
    ├── finance-email.test.cjs                # 邮箱配置、正文密码提取、加密 ZIP 解压与分通道解锁队列
    ├── finance-http.test.cjs                 # 财务 HTTP 接口、手机 Token 鉴权与 AI 降级草稿
    ├── finance-notification-ai.test.cjs      # DeepSeek 通知解析与原文核对防幻觉
    ├── finance-notification-formats.test.cjs # 微信/支付宝/TNG 通知格式规则与转账拦截
    ├── fitness-health-integration.test.cjs   # `fitness_logs` 扩展列、Apple Health 同步与软删除兼容
    ├── lunar-calendar.test.cjs               # 阴阳历互转、农历生日倒数与日历格子匹配
    ├── planner.test.cjs                      # 周期边界（闰日/月末/跨年）、幂等创建与事务回滚
    ├── planner-http.test.cjs                 # 语音日程归一化、时间时长一致性与 `.ics` 暴露
    ├── statement-deduplication.test.cjs      # 支付宝 CSV(GBK)/微信 XLSX 解析与硬/软跨端去重
    ├── sync-and-fitness.test.cjs             # 待买/书影音/习惯/体重实时增删改、增肌预测与 4 状态日程
    ├── trash-recycle-bin.test.cjs            # 软删除隐藏/恢复、`/api/trash/empty`、前端回收站契约与健康同步
    └── workout-tri-linkage.test.cjs          # 6 种 90 分钟运动预设与日程-健身-习惯三页联动
```

---

## 2. 路由挂载与多租户隔离架构

### 2.1 `server.js` 路由挂载顺序与鉴权门禁
`server.js` 严格按以下顺序挂载中间件与路由：
1. **健康检查**：`GET /api`、`/api/` 返回服务状态（`version: '2.0.0'`）。
2. **公开 / 独立凭证路由（位于 `authMiddleware` 之前）**：
   - `/api/auth` -> `authRouter`（登录、注册、会话校验与管理）
   - `/api/shortcut` -> `shortcutRouter`（内部校验 `FINANCE_INGEST_TOKEN`，支持 Bearer / `?token=` / `body.token` / `x-token`）
   - `/api/fitness`、`/api`、`/fitness`、`/` -> `calorieRouter`（食物热量识别与营养预设接口，无状态计算/AI 识别）
3. **全局租户隔离门禁**：`app.use('/api', authMiddleware)`
   - 验证 Session Token（`Authorization: Bearer`、`x-atom-token` 或 `atom_session` Cookie）或 `/calendar.ics?token=` 专用 `calendarToken`。
   - 解析对应租户上下文后调用 `dbContext.run(context, () => next())`。
4. **受保护业务路由（位于 `authMiddleware` 之后）**：
   - `/api` -> `financeRouter`、`plannerRouter`、`crudRouter`、`calendarRouter`、`voiceRouter`、`notifyRouter`。

### 2.2 多租户数据库与 Proxy 机制 (`src/config/db.js`, `src/services/auth.js`)
- **全局 `db` Proxy**：`src/config/db.js` 导出包裹 `rawDb` 的 `Proxy`。每次请求执行时若处于 `dbContext` 中，自动将查询转发给当前租户的 SQLite 实例；`finance-store.js` 与 `planner-store.js` 同理自动切换对应租户的 service 实例。
- **Owner vs. Sub-user 隔离**：
  - 首位注册用户自动成为 `is_owner = 1`，无需邀请码，直接复用主库 `rawDb`（`database.sqlite`），继承全部历史数据。
  - 后续用户需校验 `auth_meta.invite_code`（默认 `process.env.ATOM_INVITE_CODE || 'ATOM-8888'`），并懒加载/缓存独立的 `data/users/user_<safeId>.sqlite`（测试环境 `ATOM_DB_PATH=:memory:` 下使用内存隔离库）。
  - 认证元数据（`auth_users`、`auth_sessions`、`auth_meta`）统一保存在 `rawDb` 上。

### 2.3 通用 CRUD 与软删除回收站 (`src/routes/crud.js`)
- 覆盖 8 张核心表：`money_records`、`habits`、`habit_logs`、`fitness_logs`、`planner_tasks`、`shopping_items`、`media_records`、`anniversaries`。
- **软删除生命周期**：
  - `GET /api/<table>` 默认过滤 `deleted_at` 非空记录；传入 `?include_deleted=1|true` 可查询回收站数据。
  - `DELETE /api/<table>/:id` 默认写入 `deleted_at = CURRENT_TIMESTAMP`（软删除）；传 `?hard=1|true` 执行物理删除。
  - `POST /api/<table>/:id/restore` 恢复软删除记录；`POST /api/trash/empty` 物理清空指定表或全表已软删除记录。
  - `DELETE /api/planner_tasks_recurring`（及 `/planner_tasks/recurring`）按 `recurring_id` 批量删除全部或未来周期任务。

---

## 3. 核心模块与定位速查

| 开发任务 / 需求 | 优先查看的文件 | 核心函数 / 关键点 |
| :--- | :--- | :--- |
| **多租户鉴权与访客沙盒** | `src/routes/auth.js`<br>`src/services/auth.js`<br>`public/auth.js` | `authMiddleware`、`getUserContext`、`dbContext`、`window.ATOM_AUTH` |
| **手机快捷指令记账与通知采集** | `src/routes/shortcut.js`<br>`src/services/finance-capture.js`<br>`src/services/finance-notification-rules.js`<br>`src/services/finance-notification-ai.js` | `POST /api/shortcut/bill`、`prepareNotification`、`matchNotificationFormat`、`interpretNotification` |
| **Apple Health / 手表健康同步** | `src/routes/shortcut.js`<br>`Apple-Health-快捷指令接入指南.md` | `GET|POST /api/shortcut/health`（UTC+8 日期偏移、`meals`/运动备注合并保留） |
| **多币种、账户、对账与邮箱同步** | `src/routes/finance.js`<br>`src/services/finance.js`<br>`src/services/finance-parser.js`<br>`src/services/finance-email.js`<br>`public/finance.js` | `convertAmount`、`deconstructTransaction`、`createFinanceEmailService`、`unlockPendingZip` |
| **AI 拍照识热量与营养库** | `src/routes/calorie.js`<br>`src/services/food-calorie.js`<br>`public/calorie-scanner.js` | `analyzeFoodImage`、`heuristicAnalyze`、`NUTRITION_DB`、`PRESET_MEALS` |
| **公历 / 农历计算与日历订阅** | `src/services/lunar.js`<br>`public/lunar.js`<br>`src/routes/calendar.js` | `LunarCalendar.getNextOccurrence`、`GET /api/calendar.ics` |
| **回收站与软删除生命周期** | `src/config/db.js`<br>`src/routes/crud.js`<br>`public/app.js` | `deleted_at`、`POST /api/trash/empty`、`openTrashModal`、`emptyTrash` |
| **重复日程、语音录入与推送调度** | `public/planner-recurrence.js`<br>`src/services/planner.js`<br>`src/routes/voice.js`<br>`src/services/voice-details.js`<br>`src/services/scheduler.js`<br>`src/services/notifier.js` | `createPlannerService`、`voice_parse` / `voice_commit`、`saveVoiceDetails`、`initScheduler`、`executePush` |
| **PWA 离线缓存更新** | `public/sw.js`<br>`public/index.html` | `CACHE_NAME`（当前 `atom-v72`）、`ASSETS_TO_CACHE` 与静态资源 `?v=` |
| **全量自动化测试** | `package.json`<br>`test/*.test.cjs` | `npm test`（当前 **17 个 `.test.cjs` 文件 / 124 条用例全绿通过**） |

---

## 4. `.agents/` 多 Agent 协作框架 (Teamwork Swarm)

本项目已在 `atom_workbench/` 内建立标准化的多 Agent 协作与跨会话记忆体系，用于在后续功能迭代中避免上下文丢失与并行文件冲突：

1. **跨会话记忆库 (`.agents/memory/`)**：
   - `projectbrief.md`：记录产品定位、技术栈、核心模块清单及不可违背的用户级红线。
   - `systemPatterns.md`：沉淀多租户 `AsyncLocalStorage` 隔离、`/api/*` 挂载规范、AI 兜底校验、`sw.js` 缓存刷新与软删除生命周期等核心模式。
   - `activeContext.md`：记录当前 `git HEAD`、测试基线、PWA 版本号及需避开的未跟踪目录（如 `outputs/`）。
   - `progress.md`：追踪已完成的功能里程碑及每次迭代结束后的记忆更新流程。
2. **Swarm 协作 Skill (`.agents/skills/atom-workbench-teamwork/SKILL.md`)**：
   - **严格互斥文件所有权矩阵**：将工作拆分为 `backend-api`（`server.js`、`src/config/db.js`、`src/routes/*.js`）、`core-services`（`src/services/*.js`）、`frontend-ui`（`public/*` 与 `sw.js`）、`qa-verifier`（只读审查或仅编辑 `test/*.test.cjs`）和 `coordinator`（文档、记忆与收尾），从机制上消除多 Agent 写冲突。
   - **嵌套 Git 仓库安全规范**：`atom_workbench/` 是非 Git 父目录（`UCCD2063 ARTIFICIAL INTELLIGENCE TECHNIQUES/`）下的独立嵌套 Git 仓库，默认推荐 `workspace:"inherit"` 配合严格不重叠的文件分配；严禁提交 `outputs/`、`data/`、`*.sqlite*`、`.env*`、`node_modules/` 与临时脚本。
   - **跨层交接与 5 项验收红线**：`backend-api` 冻结 Schema 与接口契约 -> `core-services` 与 `frontend-ui` 并行实现 -> `qa-verifier` 核查前后端契约一致、多租户隔离（`auth-multiuser.test.cjs`）、`public/sw.js` 缓存递增、全离线 `:memory:` 测试（零付费 API 调用）及仓库卫生。
3. **开发者操作指南 (`TEAMWORK_GUIDE.md`)**：
   - 提供中文 `/teamwork` 与 `/plan` + `/teamwork` 触发指令、常见需求 Prompt 模板、记忆同步清单及 Swarm 额度优化技巧（如仅在需要唤醒时 `@mention`、使用 `#seq` 引用契约）。

---

## 5. 高效搜索与验证规范

1. **用 ripgrep 精准定位行号**：
   ```powershell
   rg -n "parseBillTextSmart|deconstructTransaction" atom_workbench/src/
   rg -n "openTrashModal|openCalorieScanner" atom_workbench/public/
   ```
2. **分段读取长文件**：`public/app.js`、`public/index.html`、`src/services/finance-parser.js` 等文件较长，先检索目标行号再局部读取，避免整文件扫描。
3. **测试与 Git 校验**：
   ```powershell
   npm --prefix atom_workbench test
   git -C atom_workbench status -s
   ```
   确保 **17 个测试文件 / 124 条用例** 全部通过且无 `.sqlite` / `.env` / `outputs/` 误入暂存区。
