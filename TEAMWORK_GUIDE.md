# 日常集（Atom Workbench）多 Agent 协作指南（Teamwork Guide）

本指南面向项目开发者，说明如何在 `atom_workbench/` 中安全、省额度地使用 `/teamwork`（Swarm 多 Agent 并行协作）开发新功能、升级解析器或修复 Bug。

底层完整协作协议与模板定义在：[SKILL.md](.agents/skills/atom-workbench-teamwork/SKILL.md)。

---

## 1. 触发方式：什么时候用 `/teamwork`？

### 场景一：需求明确、跨前后端的小到中型功能 -> 直接 `/teamwork`
在对话中直接输入：
```text
/teamwork 请按照 atom_workbench/.agents/skills/atom-workbench-teamwork/SKILL.md 的分工规范，
为日常集新增「<功能名称>」：<具体需求描述>。
要求严格遵守多租户隔离、sw.js 缓存版本号递增、离线确定性测试（:memory:），最后由 qa-verifier 全量运行 npm test 验收。
```

### 场景二：需求较复杂、涉及表结构或跨模块联动 -> `/plan` + `/teamwork`
1. **先规划（单 Agent 省额度）**：
   - 需求边界还不清晰时先用 `/grill-me` 对齐交互细节，再用 `/plan` 读取 `ARCHITECTURE.md` 与 `.agents/memory/` 生成实现方案与接口契约。
2. **确认方案后转并行开发**：
   ```text
   /teamwork 按以上确认的方案，严格遵循 atom_workbench/.agents/skills/atom-workbench-teamwork/SKILL.md 拆分任务执行。
   ```

> **什么时候不要开 `/teamwork`？**
> 仅改 1 个小文件、改几行 CSS 文案或简单排查问题时，直接单 Agent 处理更快更省额度；当工作能拆成 **2 个以上互不重叠的文件层**（如后端路由 + 前端页面 + 离线测试）时再开 `/teamwork`。

---

## 2. 角色分工与零冲突边界

为避免多 Agent 同时修改同一文件导致覆盖，协调者（Coordinator）必须按以下矩阵分配**互斥文件所有权**（默认使用 `workspace:"inherit"`）：

| 角色 | 独占文件范围（`atom_workbench/` 下） | 核心职责 |
| :--- | :--- | :--- |
| **`backend-api`** | `server.js`、`src/config/db.js`、`src/routes/*.js` | 建表/迁移、挂载受 `authMiddleware` 保护的路由、冻结接口契约 |
| **`core-services`** | `src/services/*.js` | 业务逻辑、记账解析、AI/启发式引擎、定时任务与 SQLite 存储 |
| **`frontend-ui`** | `public/*.html`、`public/*.js`、`public/*.css`、`public/sw.js`、`public/manifest.json` | 页面与交互、`fetch` 对接、升级 `public/sw.js` 的 `CACHE_NAME`（当前为 `atom-v72`）及 `index.html` 的 `?v=` 版本号 |
| **`qa-verifier`** | 仅 `test/*.test.cjs`（或纯只读审查） | 核对前后端字段契约、审查项目红线、补充 `:memory:` 离线测试并执行 `npm --prefix atom_workbench test` |
| **`coordinator`** | `ARCHITECTURE.md`、`.agents/memory/*.md`、`TEAMWORK_GUIDE.md`、`.agents/skills/**` | 统筹分工、在验收通过后更新架构文档与记忆库、检查 Git 状态并收尾 |

### 嵌套 Git 仓库特别提醒
`atom_workbench/` 是父目录（`UCCD2063 ARTIFICIAL INTELLIGENCE TECHNIQUES/`）下的**嵌套 Git 仓库**：
- 不要依赖父目录工作区隔离来替 `atom_workbench` 做分支隔离；**优先用 `inherit` + 严格不重叠文件清单**。
- 提交前务必检查 `git -C atom_workbench status -s`，**严禁提交** `outputs/`、`data/`、`*.sqlite`、`*.sqlite-*`、`.env`、`node_modules/`、`.scratch/`、`*.log`、`*.zip`。

---

## 3. 常用需求 Prompt 模板（可直接复制）

- **全栈新功能**：
  > `/teamwork` 按 `atom-workbench-teamwork` 规范开发「<功能>」：先由 `backend-api` 冻结 `db.js` 表结构与 `/api/<route>` 契约，再并行由 `core-services` 实现服务、`frontend-ui` 更新界面并递增 `sw.js` 缓存版本，最后 `qa-verifier` 补充 `:memory:` 离线测试并跑通 `npm --prefix atom_workbench test`。
- **记账解析 / AI 识别升级**：
  > `/teamwork` 按 `atom-workbench-teamwork` 规范升级 `src/services/<finance-* 或 food-calorie.js>`：保持整数分 `amount_minor` 精度与可注入的 `requestAI`/离线兜底逻辑，`qa-verifier` 在 `test/` 中用 mock 补齐测试，禁止联网调用付费 API。
- **前端界面 + PWA 缓存更新**：
  > `/teamwork` 由 `frontend-ui` 修改 `public/<目标文件>` 并同步升级 `public/sw.js` 的 `CACHE_NAME` 与 `public/index.html` 资源版本号；`qa-verifier` 只读核对前后端契约并执行 `npm --prefix atom_workbench test`。
- **Bug 修复 + 回归测试**：
  > `/teamwork` 由对应模块作者修复 `atom_workbench/<精确文件路径>` 的 `<问题描述>`，由 `qa-verifier` 在 `test/<对应>.test.cjs` 增加离线回归用例并全量运行 `npm --prefix atom_workbench test`。

---

## 4. 验收红线（`qa-verifier` 必查 5 项）

1. **多租户隔离不破防**：新用户路由必须挂在 `server.js` 的 `authMiddleware` 之后，数据读写走 `src/config/db.js` 的 `db` Proxy（`dbContext`），且 `test/auth-multiuser.test.cjs` 必须全过。
2. **PWA 缓存必须刷新**：只要改了 `public/` 下被缓存的静态资源，必须递增 `public/sw.js` 中的 `CACHE_NAME`。
3. **测试全离线、零付费调用**：所有 `test/*.test.cjs` 必须使用 `ATOM_DB_PATH=:memory:`（或内存 SQLite），对 DeepSeek / Vision / IMAP 使用依赖注入或 mock，不能触发真实外部付费请求。
4. **前后端零契约漂移**：JSON 字段名、软删除（`deleted_at` / `?include_deleted=1` / `/restore` / `?hard=1`）、货币最小单位 `amount_minor` 前后端完全一致。
5. **仓库干净**：`git -C atom_workbench status -s` 无临时脚本、数据库备份或 `outputs/` 混入暂存区。

---

## 5. 开发完成后的记忆库更新机制

每次功能落地并由 `qa-verifier` 输出 `VERIFIED PASS` 后，由 `coordinator`（或收尾整理任务）同步更新以下文件，确保下一次对话无需重新全量扫库：

1. **`.agents/memory/activeContext.md`**：更新最新 `git HEAD` 提交号、当前工作焦点、未跟踪目录状态。
2. **`.agents/memory/progress.md`**：记录已完成的新功能里程碑与最新 `.test.cjs` 测试数量（如当前 17 个测试套件 / 124 条用例）。
3. **`.agents/memory/systemPatterns.md`**：仅当新增了通用架构模式（如新的认证机制、存储约束、外部集成模式）时追加。
4. **`.agents/memory/projectbrief.md`**：仅当核心产品边界或技术栈发生变化时更新。
5. **`ARCHITECTURE.md`**：当新增或变更路由（`src/routes/`）、服务（`src/services/`）、前端模块（`public/`）或测试文件（`test/`）时同步更新结构图与说明。

---

## 6. 省额度（Quota）与效率技巧

- **控制并发人数**：常规任务 **2~3 人**（作者 + `qa-verifier`）即可；只有真正横跨 DB/服务/前端/测试四层的大需求才开满 4 人。
- **不把 `@coordinator` 当抄送（CC）**：Agent 之间交接（如 `backend-api` -> `frontend-ui` -> `qa-verifier`）只 `@` 下一步真正干活的同伴；每多 `@` 一个人都会唤醒它消耗一轮额度。
- **用 `#seq` 编号引用，不复制粘贴长文**：在消息板直接引用 `#4`、`#6` 里的接口契约，显著减少上下文膨胀。
- **及时收尾**：验收通过并汇总给用户后，立即由 Coordinator 清理（`kill`）临时 Worker 并结束流程；等待状态（`swarm_wait`）本身不消耗 Token，无需轮询。
- **额度告急时不重开 Worker**：若某位 Worker 报额度不足，使用 `swarm{action:"model"}` 直接切模型即可保留完整对话上下文，不要 `kill` 后重建。
