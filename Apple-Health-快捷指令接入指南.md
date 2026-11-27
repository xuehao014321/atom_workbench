# Apple Health 快捷指令（iOS Shortcuts）健康数据同步配置规范

本文档记录了将 iPhone / Apple Watch 的健康数据（活动千卡、步数等）同步至 Daily Atlas（Atom Workbench）后端的完整标准快捷指令流程与避坑指南。

---

## 1. 核心接口规范

* **URL**: `https://your-atom-server.example.com/api/shortcut/health?token=<YOUR_FINANCE_INGEST_TOKEN>`
* **Method**: `POST`
* **Headers**:
  * `Authorization`: `Bearer <YOUR_FINANCE_INGEST_TOKEN>`
  * `Content-Type`: `application/json`
* **Body 格式**:
  ```json
  {
    "active_calories": 500,
    "steps": 8000,
    "duration": 45,
    "weight": 70.5
  }
  ```

---

## 2. 快捷指令（Shortcuts）标准动作链（英文 iOS UI）

### 第一部分：获取活动能量（Active Energy / Calories）
1. **Find Health Samples where**
   * **Type**: `Active Energy` (或 `Active Calories`)
   * **Start Date**: `is in the last 1 day`（或 `is today`）
   * **Unit**: `kcal`（或系统默认）
2. **Calculate Statistics**
   * **Calculate**: `Sum` of `Health Samples`
3. **Set Variable**
   * Variable Name: `ActiveCal`
   * Value: `Sum`

---

### 第二部分：获取步数（Steps）
4. **Find Health Samples where**
   * **Type**: `Steps`
   * **Start Date**: `is in the last 1 day`（或 `is today`）
5. **Calculate Statistics**
   * **Calculate**: `Sum` of `Health Samples`
6. **Set Variable**
   * Variable Name: `Steps`
   * Value: `Sum`

---

### 第三部分：组装字典与发送请求
7. **Dictionary**
   * Key: `active_calories` ➔ Variable: `ActiveCal`
   * Key: `steps` ➔ Variable: `Steps`
8. **Get Contents of URL**
   * **URL**: `https://your-atom-server.example.com/api/shortcut/health`
   * 点击右侧蓝色展开箭头 `>`：
   * **Method**: `POST`
   * **Headers**:
     * `Authorization`: `Bearer <YOUR_FINANCE_INGEST_TOKEN>`
     * `Content-Type`: `application/json`
   * **Request Body**: 选择 **`File`**
   * **File 变量**: 点击选中上方第 7 步创建的 **`Dictionary`**
     *(注：Shortcuts 将 File 绑定 Dictionary 时，会自动将其作为标准 application/json 序列化发送)*

---

## 3. 常见问题与避坑要点

1. **健康权限（Health Access）**：
   * 必须在 iPhone **设置 -> 健康 -> 数据访问与设备 -> 快捷指令 (Shortcuts)** 中将 `Active Energy` 和 `Steps` 设为 **Full Access（全部允许读取）**。
2. **数值为 0 或 null**：
   * 检查 `Find Health Samples` 的时间过滤器：推荐 `Start Date is in the last 1 day` 或 `is today`。
   * 检查变量传递：必须确保 `Dictionary` 中绑定的是蓝/橙色的统计变量（`ActiveCal`, `Steps`），不能是静态文本。
3. **Request Body 推荐 File 模式**：
   * 在 iOS 快捷指令中，直接用 `Request Body: File` 并指向 `Dictionary` 是最稳定传 JSON 结构的方法。

---

## 4. 真实排查案例与错误根因复盘（重点记住错在哪里）

本次排查过程中踩到的所有典型错误与根因记录，未来调试必须逐条对照：

### ❌ 错误 1：取出的步数或热量为 0（虽然健康 App 里有数值）
* **根因 1（时间过滤太死）**：
  * 使用 `Start Date is today` 时，iOS 内部可能因为部分样本记录（例如前一天晚上跨午夜的样本，或者某些设备同步延迟）被过滤掉。
  * **解法**：改为 `Start Date is in the last 1 day`（过去 1 天内）能够覆盖完整 24 小时活跃数据。
* **根因 2（权限只开了一半或未生效）**：
  * 用户可能以为开启了权限，但 iOS 设置中 Shortcuts 必须显式显示为 `Full Access`。首次使用快捷指令访问健康数据时，系统若未弹出授权弹窗，需手动到系统设置中检查。
* **根因 3（变量传成了字符串常量）**：
  * 在 Shortcuts 的 `Set Variable` 或 `Dictionary` 中，如果键盘直接打字输入 `Steps`，输入的是灰色死字符串 `"Steps"`，不是真正的变量。
  * **解法**：必须点击输入框，选择键盘上方快捷栏的 **蓝色/橙色魔术变量**。

### ❌ 错误 2：`Get contents of URL` 发送后返回 `Cannot GET /api/shortcut/health`
* **根因**：
  * `Get contents of URL` 默认请求方法是 `GET`，而后端接口主要是 `POST`。
  * **解法**：必须展开详情面板将 `Method` 改为 `POST`。（同时后端也增加了 GET 路由兼容探测）。

### ❌ 错误 3：返回 `{"error":"设备凭证无效"}`
* **根因**：
  * 快捷指令中 Headers 漏填了 `Authorization: Bearer <YOUR_FINANCE_INGEST_TOKEN>`，或者大小写/空格填错。
  * **解法**：后端做了三重容错，允许从 Headers `Authorization`、URL 查询参数 `?token=...`、或 Body `token` 中任意一处获取并校验通过。最稳妥的方式是直接在 URL 加上 `?token=<YOUR_FINANCE_INGEST_TOKEN>`。

### ❌ 错误 4：后端收到数据但返回 `steps: null`、`active_calories: 0`
* **根因**：
  * `Get contents of URL` 里的 `Request Body` 如果选 `JSON`，直接添加字段容易格式错位或者与上方的 `Dictionary` 脱节。
  * **解法**：在 `Request Body` 里选择 **`File`**，然后直接把 **`Dictionary`** 变量填入 `File` 框中。Shortcuts 此时会自动把字典序列化成标准 JSON 请求体发送，根字段完美匹配后端的 `body.active_calories` 与 `body.steps`。

### ❌ 错误 5：凌晨 0 点 ~ 8 点同步的数据被归档到昨天
* **根因**：
  * 服务器默认的 `new Date().toISOString()` 返回的是 UTC 时间（零时区）。在东八区（UTC+8）的凌晨 0:00~8:00，UTC 仍然是昨天的日期，导致写入数据库的 `date` 字段变成了昨天。
  * **解法**：后端日期计算显式加入 8 小时偏移：`new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10)`。

### ❌ 错误 6：pm2 进程名称与端口混淆
* **根因**：
  * 服务器上同时运行了 `fitnote`（端口 3000）和 `atom_workbench`（端口 3002）。在执行 restart 时，如果直接 restart 默认进程或者不带环境变量，会导致端口冲突或找不到进程。
  * **解法**：明确 `atom_workbench` 跑在 3002 端口，更新代码后必须针对该进程重启（或以 `sudo` 启动），绝不可干扰端口 3000 的 `fitnote`。

