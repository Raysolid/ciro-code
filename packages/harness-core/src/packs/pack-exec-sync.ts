import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ExtensionHost, PackExtensionEntry } from '../extensions/extension-host.js';
import type { HookRegistry } from '../hooks/hook-registry.js';
import type { PackStore } from './pack-store.js';

type ExtManifest = {
  id?: string;
  name?: string;
  version?: string;
};

/**
 * 将已启用+Trust 的 Pack 可执行贡献同步到 ExtensionHost / HookRegistry。
 */
export async function syncPackExecutables(
  packStore: PackStore,
  extensionHost: ExtensionHost,
  hookRegistry?: HookRegistry,
): Promise<void> {
  const packExts: PackExtensionEntry[] = [];
  for (const root of packStore.listEnabledExtensionRoots()) {
    const manifestPath = join(root.extensionPath, 'extension.json');
    if (!existsSync(manifestPath)) continue;
    try {
      const raw = JSON.parse(readFileSync(manifestPath, 'utf-8')) as ExtManifest;
      if (typeof raw.id !== 'string' || !raw.id) continue;
      packExts.push({
        packId: root.packId,
        extensionId: raw.id,
        name: typeof raw.name === 'string' ? raw.name : raw.id,
        version: typeof raw.version === 'string' ? raw.version : '0.0.0',
        path: root.extensionPath,
        trusted: true,
      });
    } catch {
      // skip broken
    }
  }
  await extensionHost.syncPackExtensions(packExts);

  if (hookRegistry) {
    hookRegistry.reloadFromPacks(packStore.listEnabledHookRoots());
  }
}
