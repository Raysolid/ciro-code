# @ciro-code/cli

## 0.2.3

### Patch Changes

- Pack Hooks / Interpreters、只读终端与 bash soft-block；解释器与 Hook 子进程受限 env、abortSubagent 会话校验。
- Updated dependencies
  - @ciro-code/harness-shared@0.2.3
  - @ciro-code/harness-core@0.2.3
  - @ciro-code/harness-web@0.2.3
  - @ciro-code/harness-tui@0.2.3

## 0.2.1

### Patch Changes

- WebSearch tool and CLI update checks, plus publish-security hardening (update shell injection, path sandbox, pack audit).
- Updated dependencies
  - @ciro-code/harness-shared@0.2.1
  - @ciro-code/harness-core@0.2.1
  - @ciro-code/harness-web@0.2.1
  - @ciro-code/harness-tui@0.2.1

## 0.2.0

### Minor Changes

- Security hardening for npm publish: pack install without shell, local API origin/host guard, IPv4-mapped SSRF block, SSRF-safe provider fetch, credential file mode, pack audit source gates.

### Patch Changes

- Updated dependencies
  - @ciro-code/harness-shared@0.2.0
  - @ciro-code/harness-core@0.2.0
  - @ciro-code/harness-web@0.2.0
  - @ciro-code/harness-tui@0.2.0

## 0.1.6

### Patch Changes

- Rich composer mention selection/copy/paste, context-panel session MCP toggles, and clearer workspace image `read` guidance.
- Updated dependencies
  - @ciro-code/harness-shared@0.1.6
  - @ciro-code/harness-core@0.1.6
  - @ciro-code/harness-web@0.1.6
  - @ciro-code/harness-tui@0.1.1

## 0.1.5

### Patch Changes

- Polish `ciro web` startup: richer terminal banner; silence node:sqlite ExperimentalWarning.
- Updated dependencies
  - @ciro-code/harness-shared@0.1.5
  - @ciro-code/harness-core@0.1.5
  - @ciro-code/harness-web@0.1.5

## 0.1.2

### Patch Changes

- Support `ciro pack add @ciro-code/ext-*` from npm (optional `@version` / `--from` local).
- Updated dependencies
  - @ciro-code/harness-shared@0.1.2
  - @ciro-code/harness-core@0.1.2
  - @ciro-code/harness-web@0.1.2

## 0.1.1

### Patch Changes

- Stop shipping TypeScript source maps and harness-web e2e test artifacts in npm packs; add pack:audit gate.
- Updated dependencies
  - @ciro-code/harness-shared@0.1.1
  - @ciro-code/harness-core@0.1.1
  - @ciro-code/harness-web@0.1.1
