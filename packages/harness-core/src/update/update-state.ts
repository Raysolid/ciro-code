import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { updateStatePath } from '../paths/product-paths.js';
import type { InstallMethod } from './detect-install.js';

export interface UpdateState {
  lastCheckedAt: number;
  latestVersion: string | null;
  channel: string;
  installMethod: InstallMethod | null;
  notifiedVersion: string | null;
}

const DEFAULT_STATE: UpdateState = {
  lastCheckedAt: 0,
  latestVersion: null,
  channel: 'latest',
  installMethod: null,
  notifiedVersion: null,
};

export function readUpdateState(path = updateStatePath()): UpdateState {
  if (!existsSync(path)) return { ...DEFAULT_STATE };
  try {
    const raw = JSON.parse(readFileSync(path, 'utf-8')) as Partial<UpdateState>;
    return {
      lastCheckedAt: typeof raw.lastCheckedAt === 'number' ? raw.lastCheckedAt : 0,
      latestVersion: typeof raw.latestVersion === 'string' ? raw.latestVersion : null,
      channel: typeof raw.channel === 'string' ? raw.channel : 'latest',
      installMethod:
        raw.installMethod === 'npm' ||
        raw.installMethod === 'pnpm' ||
        raw.installMethod === 'yarn' ||
        raw.installMethod === 'bun' ||
        raw.installMethod === 'unknown'
          ? raw.installMethod
          : null,
      notifiedVersion: typeof raw.notifiedVersion === 'string' ? raw.notifiedVersion : null,
    };
  } catch {
    return { ...DEFAULT_STATE };
  }
}

export function writeUpdateState(
  patch: Partial<UpdateState>,
  path = updateStatePath(),
): UpdateState {
  const next = { ...readUpdateState(path), ...patch };
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(next, null, 2)}\n`, 'utf-8');
  return next;
}

export const UPDATE_CHECK_TTL_MS = 24 * 60 * 60 * 1000;

export function isUpdateCacheFresh(
  state: UpdateState,
  now = Date.now(),
  ttlMs = UPDATE_CHECK_TTL_MS,
): boolean {
  return state.lastCheckedAt > 0 && now - state.lastCheckedAt < ttlMs;
}
