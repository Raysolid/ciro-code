import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { PackMarketplaceFile } from '@ciro-code/harness-shared';
import { packsMarketplacesPath } from '../paths/product-paths.js';
import type { PackListItem } from '@ciro-code/harness-shared';
import type { PackStore } from './pack-store.js';

type MarketplacesFile = {
  marketplaces: Array<{ name: string; gitUrl: string }>;
};

function readMarketplaces(path: string): MarketplacesFile {
  if (!existsSync(path)) return { marketplaces: [] };
  try {
    const raw = JSON.parse(readFileSync(path, 'utf-8')) as MarketplacesFile;
    return {
      marketplaces: Array.isArray(raw.marketplaces) ? raw.marketplaces : [],
    };
  } catch {
    return { marketplaces: [] };
  }
}

function writeMarketplaces(path: string, data: MarketplacesFile): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(data, null, 2), 'utf-8');
}

function cloneMarketplace(gitUrl: string): { dir: string; cleanup: () => void } {
  const work = mkdtempSync(join(tmpdir(), 'ciro-mkt-'));
  execFileSync('git', ['clone', '--depth', '1', gitUrl, work], {
    stdio: ['ignore', 'pipe', 'pipe'],
    shell: false,
    windowsHide: true,
  });
  return {
    dir: work,
    cleanup: () => rmSync(work, { recursive: true, force: true }),
  };
}

export function readMarketplaceFile(dir: string): PackMarketplaceFile | null {
  const path = join(dir, 'ciro-pack-marketplace.json');
  if (!existsSync(path)) return null;
  try {
    const raw = JSON.parse(readFileSync(path, 'utf-8')) as PackMarketplaceFile;
    if (!raw?.name || !Array.isArray(raw.packs)) return null;
    return raw;
  } catch {
    return null;
  }
}

export type PackMarketplaceStoreOptions = {
  path?: string;
};

export class PackMarketplaceStore {
  readonly path: string;

  constructor(opts: PackMarketplaceStoreOptions = {}) {
    this.path = opts.path ?? packsMarketplacesPath();
  }

  list(): MarketplacesFile['marketplaces'] {
    return readMarketplaces(this.path).marketplaces;
  }

  add(gitUrl: string): { name: string; gitUrl: string; packs: PackMarketplaceFile['packs'] } {
    if (!/^https?:\/\//i.test(gitUrl) && !/^git@/i.test(gitUrl)) {
      throw new Error(`Invalid git URL: ${gitUrl}`);
    }
    const { dir, cleanup } = cloneMarketplace(gitUrl);
    try {
      const file = readMarketplaceFile(dir);
      if (!file) {
        throw new Error('ciro-pack-marketplace.json missing or invalid at repo root');
      }
      const data = readMarketplaces(this.path);
      const idx = data.marketplaces.findIndex((m) => m.name === file.name);
      const entry = { name: file.name, gitUrl };
      if (idx >= 0) data.marketplaces[idx] = entry;
      else data.marketplaces.push(entry);
      writeMarketplaces(this.path, data);
      return { name: file.name, gitUrl, packs: file.packs };
    } finally {
      cleanup();
    }
  }

  /** 列出某 marketplace 当前 packs（再浅克隆一次） */
  catalog(name: string): PackMarketplaceFile {
    const entry = this.list().find((m) => m.name === name);
    if (!entry) throw new Error(`Marketplace not found: ${name}`);
    const { dir, cleanup } = cloneMarketplace(entry.gitUrl);
    try {
      const file = readMarketplaceFile(dir);
      if (!file) throw new Error('ciro-pack-marketplace.json missing');
      return file;
    } finally {
      cleanup();
    }
  }

  /**
   * 从已注册 marketplace 安装 pack（source 为仓内相对路径）。
   */
  install(
    store: PackStore,
    marketplaceName: string,
    packName: string,
  ): PackListItem {
    const entry = this.list().find((m) => m.name === marketplaceName);
    if (!entry) throw new Error(`Marketplace not found: ${marketplaceName}`);
    const { dir, cleanup } = cloneMarketplace(entry.gitUrl);
    try {
      const file = readMarketplaceFile(dir);
      if (!file) throw new Error('ciro-pack-marketplace.json missing');
      const pack = file.packs.find((p) => p.name === packName);
      if (!pack) throw new Error(`Pack not in marketplace: ${packName}`);
      const src = join(dir, pack.source);
      return store.addFromDirectory(packName, src);
    } finally {
      cleanup();
    }
  }
}
