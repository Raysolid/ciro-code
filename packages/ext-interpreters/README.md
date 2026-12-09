# @ciro-code/ext-interpreters

Official Feature Pack: host **JavaScript** / **Python** runners as `ext:*` tools.  
**Not** kernel `run_javascript` / `run_python`.

## Tools

| Tool ID | UI 展示名 | When registered |
|---------|-----------|-----------------|
| `ext:interpreters:run_javascript` | Run JavaScript | `interpreters.javascript !== false`（用 `process.execPath`） |
| `ext:interpreters:run_python` | Run Python | `interpreters.python !== false` **且** 本机探测到 Python |

Ask / Plan 不暴露（`readOnlyHint: false`）。

参数（二选一）：

- `code` — inline 源码（≤32k）
- `path` — 相对当前 workspace 的文件路径（禁止绝对路径与 `..` 逃逸）

`cwd` = workspace；超时 30s；输出截断约 64k。  
子进程环境与 bash 工具一致（`buildRestrictedEnv`）：不继承 LLM/云厂商密钥与代理变量。解释器**不是**更强沙箱——`code` 仍可访问工作区外的文件系统与网络。

## 用户开关

`~/.ciro/config.yaml` 或 `<workspace>/.ciro/config.yaml`：

```yaml
interpreters:
  javascript: true   # false → 不注册 JS 工具（省 schema token）
  python: true       # false → 不注册 Python 工具
```

合并：项目 > 全局 > 默认（均为 true）。  
改配置或后装 Python 后需 **pack reload / 重启** 才会重跑 `activate`。

## Install

```bash
ciro pack add @ciro-code/ext-interpreters --from ./packages/ext-interpreters
ciro pack enable @ciro-code/ext-interpreters
```
