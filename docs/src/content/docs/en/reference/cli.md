---
title: CLI
description: ciro command reference.
---

```bash
ciro --help
ciro -V
```

With no subcommand, **TUI** starts (same as `ciro tui`). Use `ciro web` for the workbench.

## `ciro` / `ciro tui`

Fullscreen terminal session.

| Option | Description |
|--------|-------------|
| `-w, --workspace <path>` | Workspace root (default: cwd) |
| `--mode <mode>` | `ask` \| `plan` \| `agent` \| `debug` |
| `--mock` | Mock agent |
| `--continue` | Resume the most recent session |
| `--resume <id>` | Resume a specific session |
| `--profile <id>` | Profile overlay |
| `--minimal` | No alternate screen |

```bash
ciro
ciro --mode ask --mock
ciro tui -w ./my-app
```

## `ciro web`

Start the local workbench server.

| Option | Description |
|--------|-------------|
| `-w, --workspace <path>` | Workspace root (omit to restore last recent) |
| `-p, --port <number>` | Port (default `5280`) |
| `--mode <mode>` | Initial mode: `ask` \| `plan` \| `agent` \| `debug` |
| `--profile <id>` | Profile overlay (for example `developer`) |
| `--no-open` | Do not open a browser |
| `--mock` | Mock agent (no API key) |

```bash
ciro web
ciro web --mock --no-open
ciro web -w . -p 5280 --mode ask
```

## `ciro pack`

Install and manage Feature Packs. See [Feature packs](/guides/packs/).

| Subcommand | Description |
|------------|-------------|
| `add <id>` | Install from npm; `--from <path\|git-url>` uses a local tree or git |
| `list` | Installed packs, trust, and enabled state |
| `remove <id>` | Uninstall |
| `trust` / `untrust <id>` | Required before enabling non-official packs |
| `enable` / `disable <id>` | Turn the pack on or off |
| `validate <dir>` | Check a pack folder before `add --from` |
| `marketplace …` | `add` / `list` / `catalog` / `install` from a git catalog |

```bash
ciro pack add @acme/ext-repo-guard --from ./packs/ext-repo-guard
ciro pack trust @acme/ext-repo-guard
ciro pack enable @acme/ext-repo-guard
ciro pack list
```

Install does not turn a pack on. Official `@ciro-code/ext-*` can be enabled directly; other packs need Trust first (CLI or Settings).

## `ciro update`

Check npm for a newer `@ciro-code/cli` and install it. Alias: `ciro upgrade`. Does **not** auto-install in the background.

| Option | Description |
|--------|-------------|
| `-y, --yes` | Install without confirmation |

```bash
ciro update
ciro upgrade -y
```

Startup may run a non-blocking update check (`updates.check` in config). Disable with:

```bash
CIRO_NO_AUTO_UPDATE=1 ciro web
```

In TUI, `/check-update` runs the same check without installing.

## `ciro init`

Copy a starter example workspace.

```bash
ciro init --example react-ts
ciro init --example node-api -d ./my-app --force
```

## `ciro config`

| Subcommand | Description |
|------------|-------------|
| `show` | Effective config with sources (`-w`, `--mode`, `--profile`) |
| `effective` | Effective config JSON |
| `validate` | Validate effective config |
| `wizard` | Print a recommended starter `config.yaml` |

```bash
ciro config show -w .
ciro config validate -w .
```

## `ciro doctor`

Check `.ciro` / legacy `.pi` product directories.

```bash
ciro doctor -w .
```

## `ciro migrate`

Copy legacy `.pi` / `~/.pi/agent` data into `.ciro` / `~/.ciro` (does not delete old files).

```bash
ciro migrate
ciro migrate -w .
```

## `ciro debug`

Print environment, config, smoke-related fields, and recent audit entries.

```bash
ciro debug -w .
```
