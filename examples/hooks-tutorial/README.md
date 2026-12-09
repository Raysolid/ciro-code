# Hooks tutorial（教学示例，非官方产品 Pack）

演示 Pack Hooks 的 stdin JSON / `commandWindows` 契约。  
**不要**当作 `@ciro-code/*` 官方 Pack 安装分发；把片段拷进你自己的 Pack `hooks/`。

正式解释器工具见 [`packages/ext-interpreters`](../../packages/ext-interpreters)。作者指南：[pack-authoring.md](../../docs/pack-authoring.md)。

## 文件

| 文件 | 说明 |
|------|------|
| `hooks/hooks.json` | SessionStart 注册 node + python 示例命令 |
| `hooks/session_start.mjs` | 读 stdin JSON，写 `additionalContext` |
| `hooks/session_start.py` | 同上（Windows 用 `commandWindows: py -3 …`） |

## 最小用法

1. 在自有 Pack 设 `contributions.hooks: true`
2. 复制本目录 `hooks/` 到 Pack 根
3. `ciro pack validate` → trust → enable
