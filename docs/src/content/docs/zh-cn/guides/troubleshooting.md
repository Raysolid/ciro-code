---
title: 排障
description: 优先覆盖 Windows 的安装、PATH 与端口问题。
---

## 找不到 `ciro`（Windows）

1. 优先使用 **pwsh**（PowerShell 7）。
2. 重新安装：`npm install -g @ciro-code/code`
3. 确认 `npm prefix -g` 在 `PATH` 中
4. 新开一个终端

## 装错包

若安装了无作用域的 `ciro`，请卸载后改用：

```bash
npm install -g @ciro-code/code
```

## 端口被占用

默认端口 **5280**。

```powershell
netstat -ano | findstr 5280
```

换端口：`ciro web -p 5281`，或结束占用 5280 的进程。

## 健康检查失败

```bash
ciro web --mock --no-open
```

然后：

```bash
curl http://127.0.0.1:5280/health
```

应看到含 `"status":"ok"` 的 JSON。若进程立刻退出，查看终端报错（Node 版本、权限等）。

## 无 API Key / 模型不可用

真实模型需要 Key 或设置页 Provider。可用 `--mock`，或设置 `DEEPSEEK_API_KEY` / `OPENAI_API_KEY` — 见 [连接模型](/getting-started/first-provider/)。

## 权限拒绝写文件或 Shell

确认当前是 Ask/Plan（只读）还是 Agent；检查工作区 `permissions` 与审批弹窗 — 见 [权限与安全](/guides/permissions/)。

## Pack 无法启用

- 提示尚未信任 → 先 `ciro pack trust <id>` 再启用 — 见 [Feature Packs](/guides/packs/)。
- 已启用但 Agent 看不到新工具 → 再开一轮对话；用 `ciro pack list` 确认仍为启用。
- `--from` 被拒绝 → 用 `ciro pack validate <dir>` 核对 id 与目录结构。

## 没有 WebSearch

- 在 **设置 → Agent → 联网搜索**（或 `~/.ciro/config.yaml` 的 `websearch`）配置并保存 Search API Key。
- **新开会话**——没有绑定前不会注册该工具。
- 读页优先用 **WebFetch**；shell `curl` 会被策略拦截 — 见 [模型与 Provider](/customize/providers-models/)。

## 更新预检打扰

- 需要时安装：`ciro update` 或 `ciro upgrade -y` — 见 [命令行](/reference/cli/)。
- 关闭启动预检：`CIRO_NO_AUTO_UPDATE=1`。
- 仅检查不安装：TUI `/check-update`。

## ExecutionPolicy 报错

```powershell
Get-ExecutionPolicy -List
```

CLI 请用 npm 全局安装。仅在环境允许时调整 ExecutionPolicy，勿随意关闭安全默认。

## 仍无法解决

执行：

```bash
ciro doctor -w .
ciro debug -w .
```

向 Issue 反馈时请打码密钥后再粘贴输出。
