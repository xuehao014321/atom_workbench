# Atom Workbench（your-atom-server.example.com）P0 安全修复后的配置与上线指南

本次 P0 安全加固已移除源码里的真实 DeepSeek Key 与永久兜底弱口令，收紧了热量识别与健身接口的登录鉴权，并为通用 CRUD 接口补齐了字段白名单。

按下面 **4 个步骤** 完成配置与重启即可安全上线。

---

## 第一步：作废旧 DeepSeek Key 并换新

> 原因：旧 Key 曾写入源码和 `.env.example`，视为已泄露，**必须立刻在控制台作废**。

1. 打开 [DeepSeek 开放平台 API Keys 页面](https://platform.deepseek.com/api_keys)。
2. 找到之前写进源码的那把旧 Key，点击 **删除 / 禁用**。
3. 点击 **创建新 API Key**，复制保存（只显示一次）。
4. 稍后填入 **本机** 和 **公网服务器** 各自的 `atom_workbench/.env` 的 `DEEPSEEK_API_KEY` 字段。

---

## 第二步：生成强随机 `FINANCE_INGEST_TOKEN`

> 原因：后端已彻底删除 `my_secret_token_888` 兜底逻辑。
> - 未配置 `FINANCE_INGEST_TOKEN` 时：`/api/shortcut/bill`、`/health`、`/ai-sync` 会统一返回 `503`。
> - 配置后若仍传旧密码：一律返回 `401`。

在服务器或本机任意终端执行下面任一命令，生成一把 48 位随机 Token：

```bash
# Linux / macOS / Git Bash
openssl rand -hex 24
```

```powershell
# Windows PowerShell
node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"
```

记下生成的新字符串（下文用 `<NEW_INGEST_TOKEN>` 代指）。

---

## 第三步：更新 `.env` 与所有客户端凭证

### 1. 服务器与本机的 `atom_workbench/.env`

编辑 `atom_workbench/.env`（该文件已在 `.gitignore` 中，不会被提交）：

```env
# 运行端口（服务器固定 3002，切勿改成 3000 以免与 fitnote 冲突；本机可按需用 3000 或 3002）
PORT=3002

# 新创建的 DeepSeek API Key（必填：语音解析、智能记账、拍照识热量都会读取）
DEEPSEEK_API_KEY=sk-替换为你新生成的DeepSeek密钥
DEEPSEEK_BASE_URL=https://api.deepseek.com
DEEPSEEK_MODEL=deepseek-chat

# 新生成的强随机快捷指令 Token（必填：供 /bill、/health、/ai-sync 校验）
FINANCE_INGEST_TOKEN=<NEW_INGEST_TOKEN>

# 可选：若使用外部视觉模型做拍照识热量，按需填写；留空则走 DeepSeek / 内置营养库
# VISION_API_KEY=
# VISION_API_URL=https://api.openai.com/v1/chat/completions
# VISION_MODEL=gpt-4o-mini
```

> 提醒：`.env` 权限在 Linux 服务器上建议设为仅当前用户可读：
> ```bash
> chmod 600 /你的路径/atom_workbench/.env
> ```

### 2. 更新手机端快捷指令（iOS Shortcuts）

所有调用 `/api/shortcut/*` 的快捷指令都需要把旧的 `my_secret_token_888` 换成 `<NEW_INGEST_TOKEN>`：

1. **自动记账快捷指令**（`POST https://your-atom-server.example.com/api/shortcut/bill`）
   - Header：`Authorization: Bearer <NEW_INGEST_TOKEN>`
2. **Apple Health 健康同步快捷指令**（`POST https://your-atom-server.example.com/api/shortcut/health`）
   - Header：`Authorization: Bearer <NEW_INGEST_TOKEN>`
   - （如果之前在 URL 里写了 `?token=...`，记得同步改掉，或删掉改用 Header 更安全）

### 3. 本机 AI 协作日报同步脚本（`scripts/sync-antigravity-daily.js`）

- 脚本现在默认自动读取本机 `atom_workbench/.env` 里的 `FINANCE_INGEST_TOKEN`（不再回退到弱口令）。
- 确保 **本机 `atom_workbench/.env` 中的 `FINANCE_INGEST_TOKEN` 与服务器完全一致**；如果你是用 `scripts/install-ai-sync-task.ps1` 安装的定时任务且传入过 `--token`，重新运行安装脚本更新参数即可。

### 4. 网页端（拍照识热量 & 健身记录）

- 无需额外配置。已登录状态下浏览器会自动携带 `atom_session` Cookie 与 Bearer Token，正常使用即可；**未登录状态**下调 `/api/fitness/ai-calorie-scan` 和 `/api/fitness_logs` 都会被拦截并返回 `401`。

---

## 第四步：部署更新、重启服务与上线自检

### 1. 服务器拉取/同步代码并重启 `atom_workbench`

```bash
# 查看 pm2 进程列表，确认 atom_workbench 的进程名（端口 3002，不要误重启端口 3000 的 fitnote）
pm2 list

# 重启 atom_workbench 并重新加载环境变量
pm2 restart atom_workbench --update-env
pm2 logs atom_workbench --lines 30
```

### 2. 上线后必跑 4 条自检命令

把 `<NEW_INGEST_TOKEN>` 替换成你的新 Token 执行验证：

```bash
# ① 拍照识热量未登录必须返回 401（防止白嫖额度）
curl -i -X POST https://your-atom-server.example.com/api/fitness/ai-calorie-scan \
  -H "Content-Type: application/json" \
  -d '{"hint":"鸡胸肉"}'

# ② 健身记录未登录必须返回 401（此前 /fitness 前缀豁免导致越权，现已修复）
curl -i https://your-atom-server.example.com/api/fitness_logs

# ③ 旧弱口令必须返回 401
curl -i -X POST https://your-atom-server.example.com/api/shortcut/health \
  -H "Authorization: Bearer my_secret_token_888" \
  -H "Content-Type: application/json" \
  -d '{"steps":100}'

# ④ 新强 Token 正常返回 200
curl -i -X POST https://your-atom-server.example.com/api/shortcut/health \
  -H "Authorization: Bearer <NEW_INGEST_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{"steps":100}'
```

预期结果：前三条均为 `HTTP/1.1 401 Unauthorized`，第四条为 `HTTP/1.1 200 OK`。

---

## 附：本次改动清单速查

| 风险项 | 修改文件 | 修复效果 |
| --- | --- | --- |
| 源码硬编码 DeepSeek Key | `src/services/finance-parser.js`、`src/routes/voice.js`、`.env.example` | 彻底移除源码与模板中的真实 Key，统一只从 `.env` / 环境变量动态读取 |
| 永久兜底弱口令 `my_secret_token_888` | `src/routes/shortcut.js`、`scripts/sync-antigravity-daily.js`、`Apple-Health-快捷指令接入指南.md` | 仅使用 `timingSafeEqual` 严格校验 `FINANCE_INGEST_TOKEN`；未配置时返回 `503` 拒绝放行 |
| 拍照识热量未鉴权 + 重复挂载 4 次 | `server.js`、`src/routes/auth.js` | 合并为 `authMiddleware` 后的单次挂载 `app.use('/api', calorieRouter)`，并移除 `authMiddleware` 里误放行的 `/fitness` 豁免（一并堵住 `/api/fitness_logs` 未鉴权漏洞） |
| 通用 CRUD 列名拼接 SQL 注入 | `src/routes/crud.js` | 为 8 张表补齐显式字段白名单 `TABLE_COLUMNS`，非白名单字段直接返回 `400` 拒绝 |
| 安全回归测试 | `test/p0-security.test.cjs` | 覆盖全部 3 项 P0 风险点，运行 `npm test` 即可自动验证 |

---

## 附二：P1 / P2 升级后的配置与使用说明

本次同步完成了全部 P1 修复与 P2 实用升级，上线后只需注意以下 3 点：

1. **个人身体档案（减脂目标）**
   - 已彻底移除源码中的硬编码个人身高/体重/生日，改为按账号存在各自数据库的 `settings.fitness_profile` 里。
   - **首次上线后动作**：登录你的主账号，进入「减脂健身」点右上角「目标设置」，确认并点击一次「保存目标」（身高、初始体重、目标体重、年龄、性别、活动系数），即可持久化写入数据库并在所有设备与拍照识热量接口中生效；新注册子账号也会各自拥有独立身体档案，互不干扰。
2. **新增自定义习惯 & 英文版微信支付通知**
   - 现在新增的自定义习惯重启服务后**不再被自动软删除**；重启时也不会误删 `60kg / 61.2kg` 等真实体重记录。
   - 英文版 iPhone 微信（标题为 `WeChat Pay`、`Weixin Pay` 等）推送的扣款、收款、退款通知现已直接走规则解析，无需额外配置；私聊通知仍会被安全跳过。
3. **东八区定时任务、每日 14 天冷备与周度复盘卡片**
   - 所有定时任务统一显式运行在 `ATOM_TIMEZONE`（默认 `Asia/Shanghai` 东八区，不受云服务器 UTC 时区影响），并自动遍历主账号与全部子账号，各自推送到自己设置的 Webhook：
     - 每分钟：日程到期 & 提前 15 分钟提醒
     - 每天 `03:30`：SQLite `VACUUM INTO` 在线安全冷备（主库 + 所有子账号库备份到 `atom_workbench/backups/YYYY-MM-DD/`，自动保留最近 `ATOM_BACKUP_RETENTION_DAYS=14` 份；主人账号也可调用 `GET /api/backups` 查看或 `POST /api/backups/run` 手动触发）
     - 每天 `09:00`：今日日程简报 + 公历/农历纪念日提醒
     - 每天 `20:00`：未完成习惯打卡提醒
     - 每周日 `21:00`：自动生成并存档「周度复盘卡片」（本周开销、热量达标天数、习惯完成率、AI 协作交付事项）并推送通知；首页仪表盘也可随时切换「本周 / 上周」或点击「生成并存档」。
4. **历史临时脚本归档**
   - 根目录原有的 27 个历史脚本和旧备份（`rebuild_v8~v18.js`、`fix_*.js`、`seed*.js`、`database.sqlite.bak_*`、`atom_workbench_update_safe.zip` 等）已统一移入 `atom_workbench/archive/legacy-scripts/`，随时可找回，不影响运行。

