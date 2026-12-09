---
title: Feature Packs
description: 安装、信任并启用 Feature Pack（Agent 工具与钩子）。
---

Feature Pack 装在 `~/.ciro/packs/`，可为 Agent 增加**工具**（`ext:*`）和**钩子**（在会话开合、工具调用前后、提示提交、回合收尾、子代理起止等时刻插手）。

**例如：** 团队维护 `@acme/ext-repo-guard`——(1) 用钩子拒绝匹配 `git push --force` 的 `bash`；(2) 注册 `ext:repo-guard:verify`，让 Agent 在提 PR 前一键跑你们惯用的 `lint` + `typecheck`。

**官方 Interpreters：** 启用 `@ciro-code/ext-interpreters` 后，Agent 可在工作区里直接跑一小段 JavaScript / Python，或执行仓库里的脚本文件——适合快速核对，不必先手写一整条 shell。Ask / Plan 不会暴露这些写入向工具。

若在比较 Pack 与其他扩展方式，先看 [如何选择扩展方式](/customize/chooser/)。

## 开始前

- 本机已能运行 `ciro`（见 [安装](/getting-started/install/)）  
- 只安装你愿意在本机执行其代码的 Pack

## 原则

| 原则 | 含义 |
|------|------|
| 装在用户目录 | 落在 `~/.ciro/packs/`，不改动项目的 `package.json` |
| 三步分开 | **安装**只拷贝；**信任**才允许加载代码；**启用**才真正打开 |
| 官方与社区 | `@ciro-code/ext-*` 一点启用即视为已信任；其他 id 需先手动信任 |
| 仍受沙箱约束 | 工具调用仍走 [权限](/guides/permissions/) |

## 安装

```bash
ciro pack add @acme/ext-repo-guard --from ./packs/ext-repo-guard
ciro pack list
ciro pack remove @acme/ext-repo-guard
```

`ciro.pack.json` 里的 id 必须与 `add` 的参数一致。  
`--from` 也可以是 git 地址。官方包可不带 `--from` 直接从 npm 装（例如 `ciro pack add @ciro-code/ext-smoke`）。

安装前可先检查目录：

```bash
ciro pack validate ./packs/ext-repo-guard
```

如需从 git 目录索引安装：

```bash
ciro pack marketplace add https://example.com/org/ciro-packs.git
ciro pack marketplace list
ciro pack marketplace install <名称> @acme/ext-repo-guard
```

`ciro pack list` 会列出版本、是否已信任、是否已启用。

## 信任与启用

**官方** Pack（`@ciro-code/ext-*`）：

1. `ciro pack add …` 安装  
2. 打开 `ciro web` → **设置 → 功能扩展** → 打开开关  
   （也可用 `ciro pack enable <id>`）

**其他** Pack（团队自建的常见情况）：

```bash
ciro pack trust @acme/ext-repo-guard
ciro pack enable @acme/ext-repo-guard
```

设置 → **功能扩展** 可按「官方 / 社区」过滤；社区包提供信任按钮与启用开关。  
`ciro pack untrust <id>` 会取消信任并关闭该包。

## 成功时你应看到

- `ciro pack list` 显示已信任且已启用  
- Agent 模式里能调用该包注册的 `ext:…` 工具（例如 `ext:repo-guard:verify`，或 Interpreters 的脚本工具）  
- 被钩子拦住的危险命令不会执行，Agent 会收到明确的拒绝原因  
- 官方 `@ciro-code/ext-git`：启用后工作台出现 Git 面板  
- 官方 `@ciro-code/ext-interpreters`：Agent 模式下可跑工作区内的 JS / Python（可在配置里关掉其中一种语言）  
- `ciro pack disable …` 之后，这些工具、钩子与面板不再出现在后续会话里  

## 失败时

- 找不到 `ciro` → [安装](/getting-started/install/)  
- 启用提示尚未信任 → 先执行 `ciro pack trust <id>`  
- 已启用但 Agent 看不到工具 → 启用后再开一轮对话；用 `ciro pack list` 确认仍为启用  
- `--from` 报 id / 布局错误 → 先 `ciro pack validate <dir>` 再重新安装  

## 接下来

[Web 工作台](/surfaces/web-workbench/) · [安全](/trust/security/) · [命令行](/reference/cli/)
