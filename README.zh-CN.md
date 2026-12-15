# 日常集 (Atom Workbench)

[English](README.md) | 简体中文

[![CI](https://github.com/xuehao014321/atom_workbench/actions/workflows/ci.yml/badge.svg)](https://github.com/xuehao014321/atom_workbench/actions/workflows/ci.yml)
[![CodeQL](https://github.com/xuehao014321/atom_workbench/actions/workflows/codeql.yml/badge.svg)](https://github.com/xuehao014321/atom_workbench/actions/workflows/codeql.yml)
[![Docker](https://github.com/xuehao014321/atom_workbench/actions/workflows/docker.yml/badge.svg)](https://github.com/xuehao014321/atom_workbench/actions/workflows/docker.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Node.js >=20](https://img.shields.io/badge/Node.js-%3E%3D20.0.0-339933.svg)](package.json)
[![Tests](https://img.shields.io/badge/tests-148%20passing-brightgreen.svg)](test/)

**日常集 (Atom Workbench)** 是一个支持多租户隔离、零外部数据库依赖的自托管个人生活操作系统（Personal Life OS），基于 Node.js + Express 5 + SQLite + 原生 PWA 构建，并配套 SwiftUI + WidgetKit 原生 iOS 客户端与桌面小组件。

---

## 界面预览

<table>
  <tr>
    <td align="center">
      <img src="artifacts/finance-mobile-2026-10-16.jpg" alt="多币种财务移动界面" width="260" /><br />
      <sub><b>多币种财务与账单自动采集</b></sub>
    </td>
    <td align="center">
      <img src="artifacts/voice-recurrence-2026-10-16.jpg" alt="语音解析与重复日程弹窗" width="260" /><br />
      <sub><b>语音结构化解析与重复日程</b></sub>
    </td>
  </tr>
</table>

---

## 核心功能

- **多币种财务与智能记账**：基于整数分（`amount_minor`）的多币种账本（CNY / SGD / MYR / USD / HKD / JPY），支持支付宝 `.csv` / 微信 `.xlsx` / 银行账单导入与跨源查重、IMAP 邮箱账单自动同步与加密压缩包密码提取队列、手机通知优先解析 + AI 兜底、AA 拆账与退改收入细分统计。
- **日程、习惯与 1900–2100 农历系统**：支持重复日程预览与事务级批量写入、四态任务生命周期（待办/完成/客观受阻/主观拖延）、公农历生日/纪念日精准换算（含闰月）、RFC 5545 苹果日历订阅源（`/api/calendar.ics`）、周复盘与本机 AI 协作日报同步。
- **减脂与 AI 拍照识热量**：支持锻炼完成与健身时长/习惯打卡三页联动；集成兼容 OpenAI 规范的 Vision 多模态热量识别，并在未配置 API Key 时自动回退到内置零成本离线营养库。
- **多租户隔离与冷备**：通过 `AsyncLocalStorage` (`dbContext`) 为每个注册账号分配独立 SQLite 子库，`scrypt` 加盐密码哈希、90 天会话、邀请码门禁、本地访客沙盒与定时 SQLite 冷备。
- **PWA 与原生 iOS 生态**：移动端自适应 iOS 玻璃拟态主题、离线 Service Worker、Scriptable 交互式桌面小组件与 `ios_app/` 原生 SwiftUI 工程（支持 GitHub Actions 自动打包 IPA）。

---

## 快速启动

### 方式一：本地 Node.js 运行（Node >= 20）

```bash
git clone https://github.com/xuehao014321/atom_workbench.git
cd atom_workbench
npm ci
cp .env.example .env
npm start
```

### 方式二：Docker Compose 一键部署

```bash
cp .env.example .env
docker compose up -d --build
```

数据库、多租户子库与冷备文件均持久化在宿主机的 `./data` 目录。

---

## 验证与测试

全项目测试使用内存数据库 (`ATOM_DB_PATH=:memory:`)，不读取本地生产库，共 148 项测试：

```bash
npm run check      # 全量 JS 语法检查 + 开源隐私/密钥泄露扫描
npm test           # 运行 148 项单元与集成测试
npm run test:ci    # 依次执行 check 与 test
```

---

## 开源路线图

欢迎社区认领与贡献：

- [#9](https://github.com/xuehao014321/atom_workbench/issues/9) — 补全 OpenAPI 3.0 接口规范与 API 参考文档（`good first issue`）
- [#10](https://github.com/xuehao014321/atom_workbench/issues/10) — 扩展财务与设置页完整英文国际化字典（`good first issue`）
- [#11](https://github.com/xuehao014321/atom_workbench/issues/11) — 在保留默认 SQLite 的前提下支持可选 PostgreSQL / libSQL 存储适配层（`help wanted`）

---

## 专项文档导航

- **架构索引**：[`ARCHITECTURE.md`](ARCHITECTURE.md)
- **AI / Codex 协作指南**：[`AGENTS.md`](AGENTS.md)
- **安全与配置指南**：[`SECURITY.md`](SECURITY.md) · [`SECURITY_CONFIG_NOTE.md`](SECURITY_CONFIG_NOTE.md)
- **苹果生态接入**：[`Apple-Health-快捷指令接入指南.md`](Apple-Health-快捷指令接入指南.md) · [`ios_app/README_MAC_BUILD.md`](ios_app/README_MAC_BUILD.md)
- **财务接入说明**：[`付款模块接入说明-2026-10-16.md`](付款模块接入说明-2026-10-16.md) · [`通知优先记账接入-2026-10-16.md`](通知优先记账接入-2026-10-16.md) · [`微信支付宝TNG通知格式与筛选-2026-10-16.md`](微信支付宝TNG通知格式与筛选-2026-10-16.md)
- **贡献与版本记录**：[`CONTRIBUTING.md`](CONTRIBUTING.md) · [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md) · [`CHANGELOG.md`](CHANGELOG.md) · [MIT 协议](LICENSE)
