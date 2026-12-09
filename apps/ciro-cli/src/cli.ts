#!/usr/bin/env node
import './suppress-sqlite-warning.js';
import { Command } from 'commander';
import { execSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import {
  AuditLog,
  daemonBaseUrl,
  findHealthyDaemon,
  hasApiKey,
  initExampleWorkspace,
  INIT_EXAMPLE_IDS,
  loadEffectiveConfig,
  migrateProductDirs,
  PackStore,
  PackMarketplaceStore,
  parsePackSpec,
  runDoctor,
  runUpgrade,
  validateConfig,
  validatePackDirectory,
  SkillRegistry,
} from '@ciro-code/harness-core';
import { createInterface } from 'node:readline/promises';
import type { HarnessMode } from '@ciro-code/harness-shared';
import { HARNESS_VERSION } from '@ciro-code/harness-shared';
import { readPackageVersion } from '@ciro-code/harness-shared/package-version';
import { startTui } from '@ciro-code/harness-tui';
import { startHarnessServer } from '@ciro-code/harness-web';
import { openBrowser, printCiroBanner, printWebReady } from './banner.js';
import { loadModeProfiles } from './load-mode-profiles.js';

/** 已安装 CLI 包版本；失败回退 shared 常量 */
const CLI_VERSION = readPackageVersion(import.meta.url, ['../package.json'], HARNESS_VERSION);

function parseMode(mode?: string): HarnessMode | undefined {
  if (mode === 'ask' || mode === 'agent' || mode === 'plan' || mode === 'debug') return mode;
  return undefined;
}

interface TuiCliOpts {
  workspace?: string;
  mode?: string;
  mock?: boolean;
  continue?: boolean;
  resume?: string;
  allowConcurrent?: boolean;
  local?: boolean;
  profile?: string;
  minimal?: boolean;
}

async function runTuiAction(opts: TuiCliOpts): Promise<void> {
  const mode = parseMode(opts.mode);
  const workspace = resolve(opts.workspace ?? process.cwd());
  const useMock = Boolean(opts.mock) || process.env.CIRO_AGENT_BACKEND === 'mock';

  if (!useMock && !hasApiKey()) {
    // 非 TTY 提示到 stderr；进入全屏前打出
    console.warn(
      'Warning: No API key found. Set DEEPSEEK_API_KEY / OPENAI_API_KEY, or use --mock / CIRO_AGENT_BACKEND=mock.',
    );
  }

  try {
    await startTui({
      workspace,
      mode,
      mock: useMock,
      continue: Boolean(opts.continue),
      resume: opts.resume,
      allowConcurrent: Boolean(opts.allowConcurrent),
      local: Boolean(opts.local),
      profile: opts.profile,
      modeProfiles: await loadModeProfiles(),
      version: CLI_VERSION,
      minimal: Boolean(opts.minimal),
    });
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  }
}

const tuiFlags = (cmd: Command) =>
  cmd
    .option('-w, --workspace <path>', 'Workspace root (default: cwd)')
    .option('--mode <mode>', 'Initial mode: ask | plan | agent | debug')
    .option('--mock', 'Use mock agent runtime (no API key needed)')
    .option('--continue', 'Resume the most recent session')
    .option('--resume <id>', 'Resume a specific session id')
    .option('--allow-concurrent', 'Allow alongside Web/TUI (session ids prefixed .tui-; --local only)')
    .option('--local', 'In-process runtime (no shared daemon / no TUI↔Web mutual visibility)')
    .option('--profile <id>', 'Profile overlay (e.g. developer)')
    .option('--minimal', 'Inline mode (no alternate screen; same as CIRO_TUI_MINIMAL=1)');

const program = new Command();

program
  .name('ciro')
  .description('Ciro Code Harness CLI — default: fullscreen TUI (also: ciro tui)')
  .version(CLI_VERSION)
  .addHelpText(
    'after',
    `
Examples:
  ciro                         Start TUI in the current workspace
  ciro --mode=agent --mock     TUI with mock backend
  ciro tui -w ./my-app         Explicit TUI alias
  ciro web --mock              Start Web workbench daemon
`,
  );

// 裸 ciro → TUI（D8）：isDefault，避免根级 --mode 抢走 config/web 子命令选项
tuiFlags(
  program
    .command('tui', { isDefault: true, hidden: false })
    .description('Start fullscreen TUI REPL (default when no subcommand)'),
).action(async (opts: TuiCliOpts) => {
  await runTuiAction(opts);
});

program
  .command('web')
  .description('Start local Harness web server')
  .option('-w, --workspace <path>', 'Workspace root (omit to restore last Recent)')
  .option('-p, --port <number>', 'Port', '5280')
  .option('--mode <mode>', 'Initial mode override: ask | agent | plan | debug')
  .option('--profile <id>', 'Profile overlay (e.g. developer)')
  .option('--no-open', 'Do not open browser (default: open workbench)')
  .option('--mock', 'Use mock agent runtime (no API key needed)')
  .action(
    async (opts: {
      workspace?: string;
      port: string;
      mode?: string;
      profile?: string;
      open: boolean;
      mock?: boolean;
    }) => {
      printCiroBanner(CLI_VERSION);

      if (!opts.mock && process.env.CIRO_AGENT_BACKEND !== 'mock' && !hasApiKey()) {
        console.warn(
          'Warning: No API key found. Set DEEPSEEK_API_KEY / OPENAI_API_KEY, configure 模型设置, or use --mock / CIRO_AGENT_BACKEND=mock.',
        );
      }

      const mode = parseMode(opts.mode);
      const workspacePinned = Boolean(opts.workspace);
      const workspace = resolve(opts.workspace ?? process.cwd());
      const port = parseInt(opts.port, 10);
      const useMock = Boolean(opts.mock) || process.env.CIRO_AGENT_BACKEND === 'mock';

      try {
        // 1A：同 workspace 已有健康 daemon → 附着（勿再抢锁起第二份）
        // 仅当端口一致时附着；否则明确报错，避免 `ciro web -p 5280` 假附着导致 Vite 连空端口
        const existing = await findHealthyDaemon(workspace);
        if (existing) {
          if (existing.port !== port) {
            throw new Error(
              `Harness daemon already running for this workspace on port ${existing.port} (pid ${existing.pid}).\n` +
                `  Attach:  ciro web -p ${existing.port}\n` +
                `  Or stop that process and retry on -p ${port}.\n` +
                `  Dev UI:  set CIRO_PORT=${existing.port} (or restart so daemon prefers 5280).`,
            );
          }
          const url = daemonBaseUrl(existing);
          console.log(
            `  Attaching to existing daemon (pid ${existing.pid}) — shared with TUI.\n`,
          );
          printWebReady({
            url,
            workspace,
            agentBackend: useMock ? 'mock' : 'pi',
            mode: mode ?? 'agent',
            profile: opts.profile,
            willOpen: opts.open,
          });
          if (opts.open) openBrowser(url);
          // 保持进程，便于与「ciro web」心智一致；Ctrl+C 不杀已有 daemon
          await new Promise<void>((resolve) => {
            const stop = () => {
              process.off('SIGINT', stop);
              process.off('SIGTERM', stop);
              resolve();
            };
            process.on('SIGINT', stop);
            process.on('SIGTERM', stop);
          });
          return;
        }

        const { config } = await startHarnessServer({
          workspace,
          port,
          mode,
          profile: opts.profile,
          agentBackend: useMock ? 'mock' : 'pi',
          workspacePinned,
          modeProfiles: await loadModeProfiles(),
        });

        const url = `http://${config.bind.host}:${config.bind.port}`;

        printWebReady({
          url,
          workspace: config.workspace,
          agentBackend: useMock ? 'mock' : 'pi',
          mode: config.mode,
          profile: opts.profile,
          willOpen: opts.open,
        });

        if (opts.open) openBrowser(url);
      } catch (err) {
        console.error(err instanceof Error ? err.message : String(err));
        process.exitCode = 1;
      }
    },
  );

program
  .command('init')
  .description('Copy a starter example workspace into the target directory')
  .requiredOption(
    '--example <id>',
    `Example id: ${INIT_EXAMPLE_IDS.join(' | ')}`,
  )
  .option('-d, --dir <path>', 'Destination directory', process.cwd())
  .option('--force', 'Overwrite existing files', false)
  .action((opts: { example: string; dir: string; force?: boolean }) => {
    try {
      const result = initExampleWorkspace({
        exampleId: opts.example,
        destDir: resolve(opts.dir),
        force: Boolean(opts.force),
      });
      console.log(
        JSON.stringify(
          { ok: true, exampleId: result.exampleId, destDir: result.destDir, files: result.files },
          null,
          2,
        ),
      );
      console.log(
        `[ciro init] copied ${result.files.length} file(s). Try: ciro --mock -w ${result.destDir}`,
      );
    } catch (err) {
      console.error(err instanceof Error ? err.message : String(err));
      process.exitCode = 1;
    }
  });

const configCmd = program.command('config').description('Configuration helpers');

configCmd
  .command('show')
  .description('Show effective config with source tree')
  .option('-w, --workspace <path>', 'Workspace root', process.cwd())
  .option('--mode <mode>', 'CLI mode override: ask | plan | agent | debug')
  .option('--profile <id>', 'Profile overlay')
  .action((opts: { workspace: string; mode?: string; profile?: string }) => {
    const mode = parseMode(opts.mode);
    try {
      const effective = loadEffectiveConfig({
        workspace: resolve(opts.workspace),
        mode,
        profile: opts.profile,
      });
      console.log(
        JSON.stringify(
          {
            config: effective.config,
            sources: effective.sources,
            paths: effective.paths,
            profileId: effective.profileId,
            warnings: effective.warnings,
          },
          null,
          2,
        ),
      );
    } catch (err) {
      console.error(err instanceof Error ? err.message : String(err));
      process.exitCode = 1;
    }
  });

configCmd
  .command('effective')
  .description('Print effective config as JSON')
  .option('-w, --workspace <path>', 'Workspace root', process.cwd())
  .option('--mode <mode>', 'CLI mode override: ask | plan | agent | debug')
  .option('--profile <id>', 'Profile overlay')
  .action((opts: { workspace: string; mode?: string; profile?: string }) => {
    const mode = parseMode(opts.mode);
    try {
      const effective = loadEffectiveConfig({
        workspace: resolve(opts.workspace),
        mode,
        profile: opts.profile,
      });
      console.log(JSON.stringify(effective.config, null, 2));
    } catch (err) {
      console.error(err instanceof Error ? err.message : String(err));
      process.exitCode = 1;
    }
  });

configCmd
  .command('validate')
  .description('Validate effective config')
  .option('-w, --workspace <path>', 'Workspace root', process.cwd())
  .action((opts: { workspace: string }) => {
    const effective = loadEffectiveConfig({ workspace: resolve(opts.workspace) });
    const result = validateConfig(effective);
    console.log(JSON.stringify(result, null, 2));
    if (!result.ok) process.exitCode = 1;
  });

configCmd
  .command('wizard')
  .description('Print recommended starter config (non-interactive)')
  .option('-w, --workspace <path>', 'Workspace root', process.cwd())
  .action((opts: { workspace: string }) => {
    const workspace = resolve(opts.workspace);
    console.log(`# Recommended ${workspace}/.ciro/config.yaml`);
    console.log(`mode: ask`);
    console.log(`tools: [read, list_files, grep]`);
    console.log(`permissions:`);
    console.log(`  preset: workspace-readonly`);
    console.log(`# Switch to agent when ready to edit:`);
    console.log(`# mode: agent`);
    console.log(`# tools: [read, list_files, grep, write, edit, bash]`);
    console.log(`# permissions:`);
    console.log(`#   preset: workspace-write`);
  });

program
  .command('doctor')
  .description('Check .ciro / legacy .pi product directories')
  .option('-w, --workspace <path>', 'Workspace root', process.cwd())
  .action((opts: { workspace: string }) => {
    const report = runDoctor({ workspace: resolve(opts.workspace) });
    console.log(JSON.stringify(report, null, 2));
    if (report.findings.some((f) => f.level === 'warn')) process.exitCode = 0;
  });

async function runUpdateAction(opts: { yes?: boolean }): Promise<void> {
  const effective = loadEffectiveConfig({ workspace: process.cwd() });
  const channel = effective.config.updates.channel;
  const rl =
    opts.yes || !process.stdin.isTTY
      ? null
      : createInterface({ input: process.stdin, output: process.stdout });
  try {
    const result = await runUpgrade({
      currentVersion: CLI_VERSION,
      channel,
      yes: Boolean(opts.yes),
      entryUrlOrPath: import.meta.url,
      confirm: rl
        ? async (message) => {
            const ans = await rl.question(`${message} [y/N] `);
            return /^\s*y(es)?\s*$/i.test(ans);
          }
        : undefined,
    });
    console.log(result.message);
    if (!result.upgraded && result.message !== 'Cancelled' && !result.skipped) {
      process.exitCode = 1;
    }
    if (result.message === 'Cancelled') process.exitCode = 0;
    if (result.check.error && !result.check.latestVersion) process.exitCode = 1;
  } finally {
    rl?.close();
  }
}

program
  .command('update')
  .alias('upgrade')
  .description('Check npm for a newer @ciro-code/cli and install (no background auto-install)')
  .option('-y, --yes', 'Install without confirmation')
  .action(async (opts: { yes?: boolean }) => {
    try {
      await runUpdateAction(opts);
    } catch (err) {
      console.error(err instanceof Error ? err.message : String(err));
      process.exitCode = 1;
    }
  });

program
  .command('migrate')
  .description('Copy legacy .pi / ~/.pi/agent data into .ciro / ~/.ciro (does not delete old files)')
  .option('-w, --workspace <path>', 'Workspace root (omit for home-only)')
  .action((opts: { workspace?: string }) => {
    const result = migrateProductDirs({
      workspace: opts.workspace ? resolve(opts.workspace) : undefined,
    });
    console.log(JSON.stringify(result, null, 2));
    if (result.errors.length > 0) process.exitCode = 1;
    else {
      console.log('[ciro migrate] done. Restart daemon/web if it was running.');
    }
  });

const packCmd = program
  .command('pack')
  .description('Feature Packs (extension tools + hooks; install ≠ enable ≠ trust)');

packCmd
  .command('list')
  .description('List installed packs and enable/trust state')
  .action(() => {
    const store = new PackStore();
    store.ensureLayout();
    console.log(JSON.stringify(store.list(), null, 2));
  });

packCmd
  .command('add')
  .description('Install a pack from npm, local dir, or git; does not enable')
  .argument('<id>', 'Pack id, e.g. @ciro-code/ext-git or @acme/ext-lint@0.1.0')
  .option('--from <pathOrGit>', 'Local dir or git URL (skips npm)')
  .option('--git-subdir <path>', 'Subdir inside git repo when --from is a git URL', '.')
  .action((rawId: string, opts: { from?: string; gitSubdir?: string }) => {
    try {
      const store = new PackStore();
      store.ensureLayout();
      const { id, version } = parsePackSpec(rawId);
      let item;
      if (opts.from) {
        const from = opts.from;
        if (/^https?:\/\//i.test(from) || /^git@/i.test(from)) {
          item = store.addFromGit(id, from, opts.gitSubdir ?? '.');
        } else {
          item = store.addFromDirectory(id, resolve(from));
        }
      } else {
        item = store.addFromNpm(id, version);
      }
      console.log(JSON.stringify(item, null, 2));
      if (!item.official && !item.trusted) {
        console.log(`[ciro pack] installed. Trust before enable: ciro pack trust ${id}`);
      } else {
        console.log('[ciro pack] installed (not enabled). Enable in Settings → Feature packs.');
      }
    } catch (err) {
      console.error(err instanceof Error ? err.message : String(err));
      process.exitCode = 1;
    }
  });

packCmd
  .command('remove')
  .description('Uninstall a pack')
  .argument('<id>', 'Pack id')
  .action((id: string) => {
    try {
      const store = new PackStore();
      store.remove(id);
      console.log(JSON.stringify({ ok: true, removed: id }, null, 2));
    } catch (err) {
      console.error(err instanceof Error ? err.message : String(err));
      process.exitCode = 1;
    }
  });

packCmd
  .command('trust')
  .description('Trust a community pack (required before enabling executable contributions)')
  .argument('<id>', 'Pack id')
  .action((id: string) => {
    try {
      const store = new PackStore();
      store.ensureLayout();
      console.log(JSON.stringify(store.trust(id), null, 2));
    } catch (err) {
      console.error(err instanceof Error ? err.message : String(err));
      process.exitCode = 1;
    }
  });

packCmd
  .command('untrust')
  .description('Revoke trust (also disables the pack)')
  .argument('<id>', 'Pack id')
  .action((id: string) => {
    try {
      const store = new PackStore();
      store.ensureLayout();
      console.log(JSON.stringify(store.untrust(id), null, 2));
    } catch (err) {
      console.error(err instanceof Error ? err.message : String(err));
      process.exitCode = 1;
    }
  });

packCmd
  .command('enable')
  .description('Enable an installed pack')
  .argument('<id>', 'Pack id')
  .action((id: string) => {
    try {
      const store = new PackStore();
      store.ensureLayout();
      console.log(JSON.stringify(store.setEnabled(id, true), null, 2));
    } catch (err) {
      console.error(err instanceof Error ? err.message : String(err));
      process.exitCode = 1;
    }
  });

packCmd
  .command('disable')
  .description('Disable an installed pack')
  .argument('<id>', 'Pack id')
  .action((id: string) => {
    try {
      const store = new PackStore();
      store.ensureLayout();
      console.log(JSON.stringify(store.setEnabled(id, false), null, 2));
    } catch (err) {
      console.error(err instanceof Error ? err.message : String(err));
      process.exitCode = 1;
    }
  });

packCmd
  .command('validate')
  .description('Validate a pack directory (ciro.pack.json + extension/hooks layout)')
  .argument('<dir>', 'Pack root directory')
  .action((dir: string) => {
    const result = validatePackDirectory(resolve(dir));
    console.log(JSON.stringify(result, null, 2));
    if (!result.ok) process.exitCode = 1;
  });

const packMkt = packCmd.command('marketplace').description('Git pack marketplaces');

packMkt
  .command('add')
  .description('Register a git marketplace (repo root must have ciro-pack-marketplace.json)')
  .argument('<gitUrl>', 'Git URL')
  .action((gitUrl: string) => {
    try {
      const mkt = new PackMarketplaceStore();
      console.log(JSON.stringify(mkt.add(gitUrl), null, 2));
    } catch (err) {
      console.error(err instanceof Error ? err.message : String(err));
      process.exitCode = 1;
    }
  });

packMkt
  .command('list')
  .description('List registered marketplaces')
  .action(() => {
    const mkt = new PackMarketplaceStore();
    console.log(JSON.stringify({ marketplaces: mkt.list() }, null, 2));
  });

packMkt
  .command('catalog')
  .description('List packs in a registered marketplace')
  .argument('<name>', 'Marketplace name')
  .action((name: string) => {
    try {
      const mkt = new PackMarketplaceStore();
      console.log(JSON.stringify(mkt.catalog(name), null, 2));
    } catch (err) {
      console.error(err instanceof Error ? err.message : String(err));
      process.exitCode = 1;
    }
  });

packMkt
  .command('install')
  .description('Install a pack from a registered marketplace')
  .argument('<marketplace>', 'Marketplace name')
  .argument('<packId>', 'Pack id as listed in marketplace')
  .action((marketplace: string, packId: string) => {
    try {
      const store = new PackStore();
      store.ensureLayout();
      const mkt = new PackMarketplaceStore();
      const item = mkt.install(store, marketplace, packId);
      console.log(JSON.stringify(item, null, 2));
      if (!item.official && !item.trusted) {
        console.log(`[ciro pack] installed. Trust before enable: ciro pack trust ${packId}`);
      }
    } catch (err) {
      console.error(err instanceof Error ? err.message : String(err));
      process.exitCode = 1;
    }
  });

program
  .command('debug')
  .description('Environment, config, LLM/Pi smoke, recent audit')
  .option('-w, --workspace <path>', 'Workspace root', process.cwd())
  .action((opts: { workspace: string }) => {
    const workspace = resolve(opts.workspace);
    const effective = loadEffectiveConfig({ workspace });
    const validation = validateConfig(effective);
    let piVersion = 'unknown';
    try {
      const pkg = execSync(
        'node -e "console.log(require(\'@earendil-works/pi-coding-agent/package.json\').version)"',
        { cwd: workspace, encoding: 'utf-8' },
      ).trim();
      piVersion = pkg || 'unknown';
    } catch {
      piVersion = 'not resolvable (use monorepo install)';
    }

    let audit: unknown[] = [];
    try {
      audit = new AuditLog().list({ limit: 5 });
    } catch {
      audit = [];
    }

    const skills = new SkillRegistry({ workspace }).list();

    const report = {
      versions: {
        node: process.version,
        ciro: CLI_VERSION,
        pi: piVersion,
        lockedPi: '=0.84.4',
      },
      apiKeyPresent: hasApiKey(),
      effective: {
        config: effective.config,
        sources: effective.sources,
        paths: effective.paths,
      },
      validation,
      skills: skills.map((s) => ({ name: s.name, source: s.source, triggers: s.triggers })),
      recentAudit: audit,
    };
    console.log(JSON.stringify(report, null, 2));
  });

program.parse();
