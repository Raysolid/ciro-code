---
title: Providers & Models Guide
description: Connecting DeepSeek, OpenAI, Claude, local Ollama, and OpenAI-compatible gateways.
---

Ciro Code is **BYOK (Bring Your Own Key)**: inference goes from your machine straight to the endpoint you configure—no Ciro cloud proxy.

**Mode** controls tool permissions; **model** controls reasoning. Switch them independently.

---

## Connection options

| Method | Best for | Where |
|--------|----------|-------|
| **Mock mode** | Explore the UI without a key | `ciro web --mock` |
| **Workbench settings** | Multi-provider, custom Base URL, connectivity checks | **Settings → Models** |
| **Environment variables** | Fixed local setup, scripts, CI | `DEEPSEEK_API_KEY`, `OPENAI_API_KEY`, etc. |

Keys saved in the workbench are encrypted under `~/.ciro/credentials/`. Non-sensitive provider defs live in `~/.ciro/providers.json`.

---

## Provider presets

**Settings → Models → Add Provider** offers presets that fill Base URL (and often seed models): DeepSeek, OpenAI, Anthropic, Google Gemini, Moonshot / Kimi, Alibaba / Qwen, OpenRouter, Ollama, LM Studio, and other OpenAI-compatible endpoints.

You can also open the provider panel from Composer / TUI with `/provider` (refresh with `/provider refresh`).

---

## Provider setup examples

### 1. DeepSeek (strong coding, good cost balance)

1. Create an API key at [DeepSeek Open Platform](https://platform.deepseek.com/).
2. **Option A — Workbench**
   ```text
   ciro web → Settings → Models → Add Provider → DeepSeek preset
   → paste API key → fetch & enable models (e.g. deepseek-chat / deepseek-reasoner)
   ```
3. **Option B — Environment variables**
   ```bash
   # bash / zsh
   export DEEPSEEK_API_KEY="sk-..."
   ciro web

   # Windows pwsh
   $env:DEEPSEEK_API_KEY = "sk-..."
   ciro web
   ```

### 2. OpenAI / Azure OpenAI

- Env: `OPENAI_API_KEY="sk-..."`
- Default Base URL: `https://api.openai.com/v1`
- Common models: `gpt-4o`, `o3-mini`

### 3. Anthropic Claude

- Env: `ANTHROPIC_API_KEY="sk-ant-..."`
- Common models: `claude-3-7-sonnet-20250219`, `claude-3-5-haiku`

### 4. Local inference (Ollama / vLLM / LM Studio)

Any OpenAI-compatible local or self-hosted gateway:

1. Start Ollama (default OpenAI-compatible URL: `http://localhost:11434/v1`)
2. **Settings → Models → Add Provider** → Ollama (or custom OpenAI-compatible):
   - **Base URL**: `http://localhost:11434/v1`
   - **API Key**: any placeholder (e.g. `ollama`)
3. Add or fetch local models (e.g. `qwen2.5-coder:32b`) and enable them.

---

## Thinking effort

Some models expose a **thinking / effort** control (levels depend on the model, e.g. `low` / `medium` / `high`).

- Composer / TUI: `/effort`, `/effort status`, `/effort reset`
- Only models that advertise support show selectable levels; others ignore the command

Effort is orthogonal to [mode](/guides/modes/): mode gates tools; effort steers how hard the model thinks.

---

## Web search

Kernel **WebSearch** is registered only when a Search API binding is available. Until then the model must not pretend it can search the web.

1. **Settings → Agent → Web search** (or edit `~/.ciro/config.yaml`)
2. Choose provider: `brave`, `tavily`, or `custom`
3. Save the API key (stored under `~/.ciro/credentials/`, e.g. `websearch-keys.json`)
4. Start a **new session**—`WebSearch` should appear in the tool list

Read pages with **WebFetch** (URL → Markdown, SSRF-safe). Prefer it over shell `curl` / `wget`, which policy blocks by default. Details: [Security](/trust/security/) · [Config](/reference/config/).

---

## Connectivity troubleshooting

| Symptom | Likely cause | Fix |
|---------|--------------|-----|
| **401 Unauthorized** | Bad or expired key | Re-copy the key; check account quota |
| **404 / Cannot POST** | Wrong Base URL path | Ensure `/v1` (e.g. `https://api.deepseek.com/v1`) |
| **Timeout (ETIMEDOUT)** | Proxy / firewall | Check `HTTP_PROXY` / `HTTPS_PROXY` |
| **Env var ignored** | Different shell session | Start `ciro web` in the same terminal where you exported the var |
| **Garbled or cut-off replies** | Context overflow | `/compact`, or switch to a larger-context model |
| **No WebSearch tool** | Search API not configured or no new session | Complete Web search settings; open a new turn / session |

---

## Next steps

- [Quickstart](/getting-started/quickstart/)
- [Modes & sandbox](/guides/modes/)
- [Rules & Skills](/guides/rules-skills/)
- [Security & credentials](/trust/security/)
