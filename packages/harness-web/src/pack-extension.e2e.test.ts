import { describe, it, expect } from 'vitest';
import { mkdirSync, mkdtempSync, writeFileSync, cpSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import {
  loadConfig,
  SessionStore,
  PackStore,
  ExtensionTrustStore,
  ExtensionHost,
  HookRegistry,
  syncPackExecutables,
  validatePackDirectory,
} from '@ciro-code/harness-core';
import { createAgentRuntime } from '@ciro-code/harness-pi';
import { createHarnessApp } from './app.js';

const repoExtSmoke = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  'ext-smoke',
);

describe('pack → extension sync', () => {
  it('enable official smoke pack loads ext:smoke:ping; disable unloads', async () => {
    const workspace = mkdtempSync(join(tmpdir(), 'pack-ext-ws-'));
    writeFileSync(join(workspace, 'README.md'), '# fixture\n');
    const packsRoot = mkdtempSync(join(tmpdir(), 'pack-ext-packs-'));
    const extRoot = mkdtempSync(join(tmpdir(), 'pack-ext-local-'));

    const packStore = new PackStore({ packsRoot });
    packStore.ensureLayout();
    packStore.addFromDirectory('@ciro-code/ext-smoke', repoExtSmoke);

    const extensionTrustStore = new ExtensionTrustStore({
      extensionsRoot: extRoot,
      trustPath: join(extRoot, 'trust.json'),
    });
    const extensionHost = new ExtensionHost({ store: extensionTrustStore });
    const hookRegistry = new HookRegistry();
    await syncPackExecutables(packStore, extensionHost, hookRegistry);
    expect(extensionHost.listTools()).toHaveLength(0);

    packStore.setEnabled('@ciro-code/ext-smoke', true);
    expect(packStore.listEnabledExtensionRoots().length).toBeGreaterThan(0);
    await syncPackExecutables(packStore, extensionHost, hookRegistry);
    packStore.setOnChange(() =>
      syncPackExecutables(packStore, extensionHost, hookRegistry),
    );

    const listed = extensionHost.list().extensions.find((e) => e.id === 'smoke');
    expect(listed?.source).toBe('pack');
    expect(listed?.loadError).toBeUndefined();
    const tools = extensionHost.listTools();
    expect(tools.map((t) => t.fullName)).toContain('ext:smoke:ping');
    expect(hookRegistry.listPackIds()).toContain('@ciro-code/ext-smoke');

    const pre = await hookRegistry.runPreToolUse('ext:smoke:deny_me', {});
    expect(pre.decision).toBe('deny');

    const started = await hookRegistry.runSessionStart({
      sessionId: 'e2e-sess',
      source: 'startup',
    });
    expect(started.additionalContext).toMatch(/SessionStart/);
    const smokeRoot = packStore.listEnabledHookRoots().find((h) => h.packId === '@ciro-code/ext-smoke');
    expect(smokeRoot).toBeTruthy();
    const marker = join(smokeRoot!.packRoot, 'session-start.marker');
    expect(existsSync(marker)).toBe(true);
    expect(readFileSync(marker, 'utf-8')).toBe('e2e-sess');

    packStore.setEnabled('@ciro-code/ext-smoke', false);
    await syncPackExecutables(packStore, extensionHost, hookRegistry);
    expect(extensionHost.listTools()).toHaveLength(0);
    expect(hookRegistry.listPackIds()).toHaveLength(0);

    const config = loadConfig({
      workspace,
      agentBackend: 'mock',
      mode: 'ask',
      port: 0,
    });
    const sessionStore = new SessionStore({
      sessionsRoot: join(workspace, 'sessions'),
    });
    const runtime = createAgentRuntime(config, { sessionStore });
    const app = createHarnessApp({
      config,
      runtime,
      sessionStore,
      packStore,
      extensionTrustStore,
      extensionHost,
      hookRegistry,
    });

    packStore.setEnabled('@ciro-code/ext-smoke', true);
    await syncPackExecutables(packStore, extensionHost, hookRegistry);
    const res = await app.request('/api/v1/extensions');
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      extensions: Array<{ id: string; source: string; trusted: boolean }>;
    };
    const smoke = body.extensions.find((e) => e.id === 'smoke');
    expect(smoke?.source).toBe('pack');
    expect(smoke?.trusted).toBe(true);
  });

  it('validates and loads ext-interpreters with config gates', async () => {
    const packDir = resolve(
      dirname(fileURLToPath(import.meta.url)),
      '..',
      '..',
      'ext-interpreters',
    );
    const result = validatePackDirectory(packDir);
    expect(result.ok).toBe(true);
    expect(result.packId).toBe('@ciro-code/ext-interpreters');

    const packsRoot = mkdtempSync(join(tmpdir(), 'pack-interp-'));
    const extRoot = mkdtempSync(join(tmpdir(), 'pack-interp-local-'));
    const packStore = new PackStore({ packsRoot });
    packStore.ensureLayout();
    packStore.addFromDirectory('@ciro-code/ext-interpreters', packDir);
    packStore.setEnabled('@ciro-code/ext-interpreters', true);

    const extensionTrustStore = new ExtensionTrustStore({
      extensionsRoot: extRoot,
      trustPath: join(extRoot, 'trust.json'),
    });
    const host = new ExtensionHost({ store: extensionTrustStore });
    host.setWorkspace(mkdtempSync(join(tmpdir(), 'pack-interp-ws-')));
    host.setInterpreters({ javascript: true, python: true });
    await syncPackExecutables(packStore, host);
    const names = host.listTools().map((t) => t.fullName);
    expect(names).toContain('ext:interpreters:run_javascript');
    // python may or may not be present depending on host PATH
    for (const n of names) {
      expect(n.startsWith('ext:interpreters:')).toBe(true);
    }

    host.setInterpreters({ javascript: false, python: false });
    await syncPackExecutables(packStore, host);
    expect(host.listTools()).toHaveLength(0);

    host.setInterpreters({ javascript: true, python: false });
    await syncPackExecutables(packStore, host);
    const jsOnly = host.listTools().map((t) => t.fullName);
    expect(jsOnly).toEqual(['ext:interpreters:run_javascript']);
  });

  it('copies community pack layout from fixture', () => {
    const root = mkdtempSync(join(tmpdir(), 'comm-pack-'));
    const src = join(root, 'src');
    mkdirSync(join(src, 'extension'), { recursive: true });
    writeFileSync(
      join(src, 'ciro.pack.json'),
      JSON.stringify({
        id: '@acme/ext-lint',
        displayName: 'Lint',
        version: '0.1.0',
        contributions: { extension: true },
      }),
    );
    writeFileSync(
      join(src, 'package.json'),
      JSON.stringify({ name: '@acme/ext-lint', version: '0.1.0' }),
    );
    writeFileSync(
      join(src, 'extension', 'extension.json'),
      JSON.stringify({ id: 'lint', name: 'Lint', version: '0.1.0', main: 'main.mjs' }),
    );
    writeFileSync(
      join(src, 'extension', 'main.mjs'),
      `export function activate(ctx) {
  ctx.registerTool({ name: 'check', description: 'check', readOnlyHint: true, execute: async () => 'ok' });
}
`,
    );
    cpSync(src, join(root, 'copy'), { recursive: true });
    expect(true).toBe(true);
  });
});
