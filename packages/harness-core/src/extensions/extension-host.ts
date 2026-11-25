import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { isAbsolute, join, relative } from 'node:path';
import type {
  ExtensionListItem,
  ExtensionsListResponse,
  ExtensionUiNotifyLevel,
  HarnessMode,
} from '@ciro-code/harness-shared';
import type { ExtensionTrustStore } from './extension-trust-store.js';

export type ExtensionToolExecute = (
  params: Record<string, unknown>,
) => Promise<unknown>;

export type ExtensionToolRecord = {
  extensionId: string;
  name: string;
  fullName: string;
  description: string;
  readOnlyHint: boolean;
  execute: ExtensionToolExecute;
};

export type ExtensionToolDef = {
  name: string;
  description: string;
  readOnlyHint: boolean;
  execute: ExtensionToolExecute;
};

export type ExtensionContext = {
  extensionId: string;
  registerTool: (def: ExtensionToolDef) => void;
  ui: {
    notify: (level: ExtensionUiNotifyLevel, message: string) => void;
  };
};

export type ExtensionUiSink = (
  level: ExtensionUiNotifyLevel,
  message: string,
) => void;

/** Pack 启用且 Trust 后同步进来的 Extension 目录 */
export type PackExtensionEntry = {
  packId: string;
  extensionId: string;
  name: string;
  version: string;
  path: string;
  trusted: boolean;
};

const EXT_PREFIX = 'ext:';

export function isExtToolName(name: string): boolean {
  return name.startsWith(EXT_PREFIX) && name.split(':').length >= 3;
}

function isInsideDir(root: string, target: string): boolean {
  const rel = relative(root, target);
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel);
}

function errText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export type ExtensionHostOptions = {
  store: ExtensionTrustStore;
};

/**
 * Agent Extension Host（§9.2）：Trust 之后才 import；工具名 `ext:{id}:{name}`。
 * 支持 local（~/.ciro/extensions）与 pack（已启用 Pack 的 extension/）双源。
 */
export class ExtensionHost {
  private readonly store: ExtensionTrustStore;
  private readonly tools = new Map<string, ExtensionToolRecord>();
  private readonly loaded = new Set<string>();
  private readonly errors = new Map<string, string>();
  /** pack 源条目（id → entry）；与 local 同 id 冲突时拒绝加载 */
  private readonly packEntries = new Map<string, PackExtensionEntry>();
  private uiSink: ExtensionUiSink | undefined;
  private loading: Promise<void> | null = null;
  private loadedOnce = false;
  /** 串行化 pack sync / reload，避免并行 activate 注册重复工具 */
  private reloadChain: Promise<void> = Promise.resolve();

  constructor(opts: ExtensionHostOptions) {
    this.store = opts.store;
  }

  setUiSink(sink: ExtensionUiSink | undefined): void {
    this.uiSink = sink;
  }

  list(): ExtensionsListResponse {
    const byId = new Map<string, ExtensionListItem>();
    for (const e of this.store.list().extensions) {
      byId.set(e.id, this.annotate(e));
    }
    for (const entry of this.packEntries.values()) {
      const local = byId.get(entry.extensionId);
      if (local && local.source === 'local') {
        byId.set(entry.extensionId, {
          ...local,
          loadError: `id conflicts with pack ${entry.packId}`,
        });
        continue;
      }
      byId.set(
        entry.extensionId,
        this.annotate({
          id: entry.extensionId,
          name: entry.name,
          version: entry.version,
          path: entry.path,
          trusted: entry.trusted,
          source: 'pack',
          packId: entry.packId,
        }),
      );
    }
    return {
      extensions: [...byId.values()].sort((a, b) => a.id.localeCompare(b.id)),
    };
  }

  private annotate(item: ExtensionListItem): ExtensionListItem {
    if (!item.trusted) return item;
    const loadError = this.errors.get(item.id);
    return loadError ? { ...item, loadError } : item;
  }

  listTools(): ExtensionToolRecord[] {
    return [...this.tools.values()];
  }

  getReadOnlyHint(fullName: string): boolean | undefined {
    return this.tools.get(fullName)?.readOnlyHint;
  }

  activeNames(mode: HarnessMode): string[] {
    const readonly = mode === 'ask' || mode === 'plan';
    return this.listTools()
      .filter((t) => !readonly || t.readOnlyHint)
      .map((t) => t.fullName);
  }

  ensureLoaded(): Promise<void> {
    if (this.loadedOnce && !this.loading) return Promise.resolve();
    this.loading ??= this.reloadTrusted().finally(() => {
      this.loading = null;
      this.loadedOnce = true;
    });
    return this.loading;
  }

  /**
   * 用当前已启用 Pack 的 extension 贡献替换 pack 源，并重载全部 Trusted 扩展。
   */
  async syncPackExtensions(entries: PackExtensionEntry[]): Promise<void> {
    const run = async () => {
      this.packEntries.clear();
      for (const e of entries) {
        this.packEntries.set(e.extensionId, e);
      }
      await this.reloadTrustedUnlocked();
    };
    this.reloadChain = this.reloadChain.then(run, run);
    return this.reloadChain;
  }

  async reloadTrusted(): Promise<void> {
    const run = () => this.reloadTrustedUnlocked();
    this.reloadChain = this.reloadChain.then(run, run);
    return this.reloadChain;
  }

  private async reloadTrustedUnlocked(): Promise<void> {
    for (const id of [...this.loaded]) this.deactivate(id);
    this.errors.clear();

    const localTrusted = this.store.list().extensions.filter((e) => e.trusted);
    const packTrusted = [...this.packEntries.values()].filter((e) => e.trusted);
    const localIds = new Set(localTrusted.map((e) => e.id));

    for (const item of localTrusted) {
      if (this.packEntries.has(item.id)) {
        this.errors.set(item.id, `id conflicts with pack ${this.packEntries.get(item.id)!.packId}`);
        continue;
      }
      await this.activateLocal(item.id);
    }
    for (const entry of packTrusted) {
      if (localIds.has(entry.extensionId)) {
        this.errors.set(
          entry.extensionId,
          `id conflicts with local extension ${entry.extensionId}`,
        );
        continue;
      }
      await this.activatePack(entry);
    }
  }

  async trust(id: string): Promise<ExtensionListItem> {
    const item = this.store.trust(id);
    await this.activateLocal(id);
    return this.annotate({ ...item, trusted: true });
  }

  untrust(id: string): ExtensionListItem {
    const item = this.store.untrust(id);
    this.deactivate(id);
    return item;
  }

  deactivate(id: string): void {
    this.purgeTools(id);
    this.loaded.delete(id);
    this.errors.delete(id);
  }

  /** @deprecated 使用 activateLocal；保留兼容手装路径 */
  async activate(id: string): Promise<void> {
    await this.activateLocal(id);
  }

  private async activateLocal(id: string): Promise<void> {
    if (this.loaded.has(id) && !this.errors.has(id)) return;
    this.purgeTools(id);
    this.errors.delete(id);
    try {
      if (this.packEntries.has(id)) {
        throw new Error(`id conflicts with pack ${this.packEntries.get(id)!.packId}`);
      }
      if (!this.store.isTrusted(id)) {
        throw new Error(`Extension not trusted: ${id}`);
      }
      const item = this.store.list().extensions.find((e) => e.id === id);
      if (!item) throw new Error(`Extension not found: ${id}`);
      await this.loadItem(item);
      this.loaded.add(id);
    } catch (err) {
      this.purgeTools(id);
      this.loaded.delete(id);
      this.errors.set(id, errText(err));
    }
  }

  private async activatePack(entry: PackExtensionEntry): Promise<void> {
    const id = entry.extensionId;
    if (this.loaded.has(id) && !this.errors.has(id)) return;
    this.purgeTools(id);
    this.errors.delete(id);
    try {
      if (!entry.trusted) {
        throw new Error(`Pack extension not trusted: ${id}`);
      }
      if (this.store.list().extensions.some((e) => e.id === id)) {
        throw new Error(`id conflicts with local extension ${id}`);
      }
      await this.loadItem({
        id: entry.extensionId,
        name: entry.name,
        version: entry.version,
        path: entry.path,
        trusted: true,
        source: 'pack',
        packId: entry.packId,
      });
      this.loaded.add(id);
    } catch (err) {
      this.purgeTools(id);
      this.loaded.delete(id);
      this.errors.set(id, errText(err));
    }
  }

  private purgeTools(extensionId: string): void {
    for (const [full, rec] of this.tools) {
      if (rec.extensionId === extensionId) this.tools.delete(full);
    }
  }

  private async loadItem(item: ExtensionListItem): Promise<void> {
    const raw = JSON.parse(readFileSync(join(item.path, 'extension.json'), 'utf-8')) as {
      main?: unknown;
    };
    if (typeof raw.main !== 'string' || !raw.main.trim()) {
      throw new Error('extension.json missing main');
    }
    const mainRel = raw.main.trim();
    const candidate = join(item.path, mainRel);
    if (!existsSync(candidate)) {
      throw new Error(`extension main not found: ${mainRel}`);
    }
    const rootReal = realpathSync(item.path);
    const mainReal = realpathSync(candidate);
    if (!isInsideDir(rootReal, mainReal)) {
      throw new Error('extension main escapes extension directory');
    }
    const href = `data:text/javascript;charset=utf-8,${encodeURIComponent(
      readFileSync(mainReal, 'utf8'),
    )}`;
    const mod = (await import(/* @vite-ignore */ href)) as {
      activate?: (ctx: ExtensionContext) => void | Promise<void>;
    };
    if (typeof mod.activate !== 'function') {
      throw new Error('extension main must export function activate');
    }
    const ctx: ExtensionContext = {
      extensionId: item.id,
      registerTool: (def) => this.registerTool(item.id, def),
      ui: {
        notify: (level, message) => {
          this.uiSink?.(level, message);
        },
      },
    };
    await mod.activate(ctx);
  }

  private registerTool(extensionId: string, def: ExtensionToolDef): void {
    if (typeof def.name !== 'string' || !def.name.trim()) {
      throw new Error('registerTool requires name');
    }
    if (typeof def.description !== 'string' || !def.description.trim()) {
      throw new Error('registerTool requires description');
    }
    if (typeof def.readOnlyHint !== 'boolean') {
      throw new Error('registerTool requires readOnlyHint boolean');
    }
    if (typeof def.execute !== 'function') {
      throw new Error('registerTool requires execute');
    }
    const fullName = `${EXT_PREFIX}${extensionId}:${def.name.trim()}`;
    if (this.tools.has(fullName)) {
      throw new Error(`duplicate tool: ${fullName}`);
    }
    this.tools.set(fullName, {
      extensionId,
      name: def.name.trim(),
      fullName,
      description: def.description.trim(),
      readOnlyHint: def.readOnlyHint,
      execute: def.execute,
    });
  }
}
