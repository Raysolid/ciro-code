---
title: CLI
description: ciro 命令参考。
---

```bash
ciro --help
ciro -V
```

无子命令时默认启动 **TUI**（与 `ciro tui` 相同）。Web 工作台用 `ciro web`。

## `ciro` / `ciro tui`

全屏终端会话。

| 选项 | 说明 |
|------|------|
| `-w, --workspace <path>` | 工作区根（默认当前目录） |
| `--mode <mode>` | `ask` \| `plan` \| `agent` \| `debug` |
| `--mock` | Mock Agent |
| `--continue` | 续最近会话 |
| `--resume <id>` | 续指定会话 |
| `--profile <id>` | Profile 叠加 |
| `--minimal` | 无 alternate screen |

```bash
ciro
ciro --mode ask --mock
ciro tui -w ./my-app
```

## `ciro web`

启动本地工作台服务。

| 选项 | 说明 |
|------|------|
| `-w, --workspace <path>` | 工作区根（省略则恢复最近一次） |
| `-p, --port <number>` | 端口（默认 `5280`） |
| `--mode <mode>` | 初始模式：`ask` \| `plan` \| `agent` \| `debug` |
| `--profile <id>` | Profile 叠加（如 `developer`） |
| `--no-open` | 不打开浏览器 |
| `--mock` | Mock Agent（无需 API Key） |

```bash
ciro web
ciro web --mock --no-open
ciro web -w . -p 5280 --mode ask
```

## `ciro pack`

安装与管理 Feature Pack。见 [Feature Packs](/guides/packs/)。

| 子命令 | 说明 |
|--------|------|
| `add <id>` | 从 npm 安装；`--from <path\|git-url>` 用本地目录或 git |
| `list` | 已装列表、信任与启用状态 |
| `remove <id>` | 卸载 |
| `trust` / `untrust <id>` | 非官方包启用前需要信任 |
| `enable` / `disable <id>` | 打开或关闭 |
| `validate <dir>` | `add --from` 前检查目录 |
| `marketplace …` | `add` / `list` / `catalog` / `install`（git 目录） |

```bash
ciro pack add @acme/ext-repo-guard --from ./packs/ext-repo-guard
ciro pack trust @acme/ext-repo-guard
ciro pack enable @acme/ext-repo-guard
ciro pack list
```

安装不会自动启用。官方 `@ciro-code/ext-*` 可直接启用；其他包需先信任（命令行或设置页）。

## `ciro update`

检查 npm 上是否有更新的 `@ciro-code/cli` 并安装。别名：`ciro upgrade`。**不会**在后台自动安装。

| 选项 | 说明 |
|------|------|
| `-y, --yes` | 跳过确认直接安装 |

```bash
ciro update
ciro upgrade -y
```

启动时可能做非阻塞更新预检（配置项 `updates.check`）。关闭方式：

```bash
CIRO_NO_AUTO_UPDATE=1 ciro web
```

TUI 中 `/check-update` 只检查、不安装。

## `ciro init`

复制示例工作区。

```bash
ciro init --example react-ts
ciro init --example node-api -d ./my-app --force
```

## `ciro config`

| 子命令 | 说明 |
|--------|------|
| `show` | 生效配置与来源（`-w`、`--mode`、`--profile`） |
| `effective` | 生效配置 JSON |
| `validate` | 校验生效配置 |
| `wizard` | 打印推荐的起始 `config.yaml` |

```bash
ciro config show -w .
ciro config validate -w .
```

## `ciro doctor`

检查 `.ciro` / 旧 `.pi` 产品目录。

```bash
ciro doctor -w .
```

## `ciro migrate`

将旧 `.pi` / `~/.pi/agent` 数据复制到 `.ciro` / `~/.ciro`（不删除旧文件）。

```bash
ciro migrate
ciro migrate -w .
```

## `ciro debug`

输出环境、配置、冒烟相关字段与近期审计。

```bash
ciro debug -w .
```
