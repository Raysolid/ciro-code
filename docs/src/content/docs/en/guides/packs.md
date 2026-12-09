---
title: Feature packs
description: Install, trust, and enable Feature Packs for agent tools and hooks.
---

A Feature Pack is an optional add-on under `~/.ciro/packs/` that can register **agent tools** (`ext:*`) and **hooks** (at session open/close, before/after tool calls, before you send a prompt, when a turn settles, and when a subagent starts or stops).

**For example:** a team `@acme/ext-repo-guard` pack that (1) refuses `bash` commands matching `git push --force`, and (2) registers `ext:repo-guard:verify` so the agent can run your usual `lint` + `typecheck` in one shot before a PR.

**Official Interpreters:** enable `@ciro-code/ext-interpreters` and the agent can run a short JavaScript / Python snippet—or a script file in the workspace—without drafting a full shell line first. Ask / Plan do not expose these write-leaning tools.

If you are choosing between packs and other customization paths, start at [Choose a mechanism](/customize/chooser/).

## Before you begin

- `ciro` works on your PATH ([Install](/getting-started/install/))  
- Only install packs you are willing to run as local code

## Principles

| Principle | Meaning |
|-----------|---------|
| User-level install | Lives in `~/.ciro/packs/`, not in the project `package.json` |
| Three steps | **Install** copies the pack; **Trust** allows its code to load; **Enable** turns it on |
| Official vs community | `@ciro-code/ext-*` is trusted when you enable it; other ids need an explicit Trust |
| Still sandboxed | Tool calls still follow [permissions](/guides/permissions/) |

## Install

```bash
ciro pack add @acme/ext-repo-guard --from ./packs/ext-repo-guard
ciro pack list
ciro pack remove @acme/ext-repo-guard
```

The id in `ciro.pack.json` must match the id you pass to `add`.  
`--from` also accepts a git URL. Official packages can use npm without `--from` (for example `ciro pack add @ciro-code/ext-smoke`).

Check a folder before installing:

```bash
ciro pack validate ./packs/ext-repo-guard
```

Optional git catalog:

```bash
ciro pack marketplace add https://example.com/org/ciro-packs.git
ciro pack marketplace list
ciro pack marketplace install <name> @acme/ext-repo-guard
```

`ciro pack list` shows version, trust, and whether the pack is enabled.

## Trust and enable

**Official** packs (`@ciro-code/ext-*`):

1. Install with `ciro pack add …`  
2. Open `ciro web` → **Settings → Feature packs** → filter Official / Community if needed, then turn the pack **on**  
   (or run `ciro pack enable <id>`)

**Other** packs (the usual team case):

```bash
ciro pack trust @acme/ext-repo-guard
ciro pack enable @acme/ext-repo-guard
```

In **Settings → Feature packs**, use Official / Community filters; community packs show a Trust control next to Enable.  
`ciro pack untrust <id>` removes trust and turns the pack off.

## Success looks like

- `ciro pack list` shows trusted + enabled  
- In Agent mode, the model can call `ext:…` tools the pack registered (for example `ext:repo-guard:verify`, or Interpreters script tools)  
- Risky shell a hook rejects never runs; the agent gets a clear deny reason  
- Official `@ciro-code/ext-git`: after enable, the workbench shows the Git panel  
- Official `@ciro-code/ext-interpreters`: Agent mode can run JS / Python in the workspace (you can turn either language off in config)  
- `ciro pack disable …` removes those tools, hooks, and panels for later sessions  

## If it fails

- `ciro` not found → [Install](/getting-started/install/)  
- Enable says the pack is not trusted → run `ciro pack trust <id>` first  
- Pack enabled but the agent never sees the tool → start a new turn / session after enable; confirm the pack is still enabled in `ciro pack list`  
- Layout / id errors on `--from` → `ciro pack validate <dir>` then reinstall  

## What's next

[Web workbench](/surfaces/web-workbench/) · [Security](/trust/security/) · [CLI](/reference/cli/)
