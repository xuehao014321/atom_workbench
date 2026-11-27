# 日常集 (AtomicLife) · 原生 iOS App + 原地交互 WidgetKit 小组件

这套原生工程专为 **免费个人 Apple ID** 设计（零付费权限依赖），打包一次即可实现：
- **桌面原地打勾不跳转**：日程完成、喝水 `+1`、全部 **5 个习惯**（喝水 + 运动/英语/金融小故事/睡觉）直接在桌面点选，绝不闪跳快捷指令或 Safari。
- **独立无地址栏 App**：轻点小组件顶部 **`日常集 ↗`** 或底部状态条，直接打开本地独立「日常集」App；划回桌面瞬间自动刷新小组件。
- **以后没有 Mac 也能永久用**：趁现在用 Mac 编译出 1 个 `AtomicLife.ipa`，以后用 **SideStore（纯手机端）** 或 **AltStore（你的 Windows 电脑）** 每 7 天一键续签，网页更新自动同步，永远不需要再重编。

---

## Mac 上 5 步打包安装教程（约 10 分钟）

### 第 1 步：把代码拉到 Mac 上
在 Mac 打开「终端（Terminal）」：
```bash
git clone https://github.com/xuehao014321/atom_workbench.git
cd atom_workbench/ios_app
chmod +x setup_on_mac.sh
./setup_on_mac.sh
```
> 它会自动生成并打开 `AtomicLife.xcodeproj`（如未装 Xcode，先去 Mac App Store 免费下载 Xcode）。

### 第 2 步：填入你的 Token（只改 1 行）
在 Xcode 左侧打开 **`Shared/WidgetConfig.swift`**：
- 把 `ingestToken = "请填入你的FINANCE_INGEST_TOKEN"` 改成你自己的 Token；
- 如果你喜欢配白色壁纸的陶瓷白外观，可以把 `themePreference` 改成 `"light"`（默认 `"auto"` 跟随系统深浅色）。

### 第 3 步：绑定你的免费 Apple ID
1. 在 Xcode 顶部菜单点 **Xcode → Settings → Accounts → `+` → Apple ID** 登录你自己的 Apple 账号。
2. 点击左侧蓝色的 **`AtomicLife`** 工程图标，分别选中 **`AtomicLife`** 和 **`AtomicLifeWidget`** 两个 Target：
   - 切到 **Signing & Capabilities** 标签页；
   - **Team** 选你的 Personal Team（你的名字）；
   - 如果提示 Bundle Identifier 已被占用，把两个 Target 的 `Bundle Identifier` 中间的 `xuehao` 改成任意你专属的英文（例如 `com.你的昵称.atomiclife.app` 和 `com.你的昵称.atomiclife.app.widget`，注意 widget 必须以主 App 的 ID 开头）。

### 第 4 步：直接装到你的 iPhone 测试！
1. 用数据线连上 iPhone（首次连接需在手机上点“信任此电脑”，并在手机「设置 → 隐私与安全性 → 开发者模式」打开开发者模式）。
2. 在 Xcode 顶部设备栏选你的 iPhone，点左上角 **▶（Run）**。
3. 手机上出现「日常集」App 后，在「设置 → 通用 → VPN 与设备管理」点信任你的 Apple ID。
4. 回到桌面长按空白处 → `+` → 搜 **「日常集」** → 添加大号（4×4）小组件，点日程/喝水/习惯试试——**原地打勾，零跳转！**

### 第 5 步：趁还有 Mac，顺手导出 `.ipa`（以后没 Mac 也能用！）
1. 在 Xcode 顶部设备栏选 **`Any iOS Device (arm64)`**。
2. 菜单栏点 **Product → Build**（编译完后在左侧 `Products` 或 `~/Library/Developer/Xcode/DerivedData/AtomicLife-.../Build/Products/Debug-iphoneos/` 里找到 `AtomicLife.app`）。
3. 在 Mac 终端把 `AtomicLife.app` 打包成 `AtomicLife.ipa`：
   ```bash
   mkdir -p ~/Desktop/Payload
   cp -r ~/Library/Developer/Xcode/DerivedData/AtomicLife-*/Build/Products/Debug-iphoneos/AtomicLife.app ~/Desktop/Payload/
   cd ~/Desktop && zip -r AtomicLife.ipa Payload
   ```
4. 把桌面上生成的 **`AtomicLife.ipa`** 存到你的 Windows 电脑或 iCloud 云盘里。
5. 以后没了 Mac 时，用手机上的 **SideStore** 或 Windows 上的 **AltStore** 导入这个 `AtomicLife.ipa`（提示时选择 **Keep App Extensions / 保留小组件扩展**），以后每 7 天点一下续签即可永久使用！
