---
title: Docs content IA
description: Current information architecture for the Ciro Code documentation site.
---

# Docs content IA

Current sidebar and page map for `ciro-code/docs` (Starlight). Historical drafts live in Git; this file is the present snapshot.

## Principles

1. Job first, not feature inventory.
2. First win before deep theory.
3. Modes / permissions / local data are first-class.
4. Customize via the smallest mechanism (see `customize/chooser`).
5. Guides narrate; reference is lookup.
6. Humans use the sidebar; agents use `public/llms.txt`.
7. Open Core pages list **what is open** only—no contrast tables of closed surfaces.
8. No Pack authoring / empty SDK chapters; Packs docs = **install + trust + enable** (user job). Authoring stays out of the public sidebar.

## Sidebar groups

| Group | Slugs |
|-------|-------|
| Get started | `getting-started/overview`, `install`, `quickstart`, `first-provider` |
| Concepts | `concepts/how-it-works`, `guides/modes`, `guides/permissions`, `concepts/data-and-privacy`, `guides/workspace-session` |
| Surfaces | `surfaces/web-workbench`, `surfaces/terminal-tui` |
| Workflows | `workflows/explore-codebase`, `plan-a-change`, `implement-and-verify`, `debug-a-failure` |
| Customize | `customize/chooser`, `guides/rules-skills`, `guides/mcp`, `guides/packs`, `customize/providers-models` |
| Reference | `reference/cli`, `config`, `shortcuts`, `changelog`（侧栏「最新动态 / What's new」；Kimi 体例：版本+日期 → 功能块 → → 深链 → 此外） |
| Trust & open source | `trust/security`, `open-core/what-is-open`, `project/contributing` (Open Kernel) |
| Troubleshooting | `guides/troubleshooting` |

## Shipped slices

- P0–P2: narrative IA through customize + security
- P3: Packs = user install/enable; Open Core = positive open inventory only
- Post-P3 polish: short how-it-works / overview; real Kernel tool names (`read`/`grep`/`bash`/…); Settings → Models; sessions under `~/.ciro/sessions/`; Packs restore official `--from`
- Pack community UX (docs): install ≠ enable ≠ trust; community `--from` / git marketplace; success = tools/hooks and/or panels—**still no public authoring chapter**
- Post-0.2.1 docs: changelog 0.2.x; `ciro update`; WebSearch + WebFetch boundary; `/provider` `/effort` `/lang` `/check-update` `/packs` `/skills`; provider presets + effort
- Post-0.2.3 docs: changelog 0.2.2（长时 bash + 钩子闸门）/ 0.2.3（Interpreters + 钩子回合与子代理）；packs 官方 Interpreters；config `interpreters`；surfaces 命令过程可见；landing TUI versionLine 0.2.3
- What's new：产品叙事时间线；左右栏（左：版本+日期+主题；右：单卡，每项标题行+描述行）；CLI 标题内 `code` 去 chip 样式；钩子能力按两版拆叙事，避免单页流水账
