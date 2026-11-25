/** npm 版本/tag 安全字符：禁止 shell 元字符（与 pack-store PACK_VERSION_RE 对齐） */
const NPM_VERSION_RE = /^[a-zA-Z0-9][a-zA-Z0-9._+-]*$/;

/** 整串 semver（可选 v 前缀、prerelease、build）；拒绝尾随垃圾如 `1.0.0&calc` */
const SEMVER_RE =
  /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/i;

/** 可供拼进 npm/pnpm argv 的版本字符串 */
export function isSafeNpmVersion(raw: string): boolean {
  const s = raw.trim();
  return Boolean(s) && NPM_VERSION_RE.test(s);
}

/** 简易 semver 比较（忽略 build metadata；预发布低于同号正式版） */
export function parseSemver(
  raw: string,
): { major: number; minor: number; patch: number; prerelease: string } | null {
  const s = raw.trim();
  const m = SEMVER_RE.exec(s);
  if (!m) return null;
  return {
    major: Number(m[1]),
    minor: Number(m[2]),
    patch: Number(m[3]),
    prerelease: m[4] ?? '',
  };
}

/** 校验并规范化 registry/缓存中的版本；不安全或不像 semver 则 null */
export function sanitizeNpmVersion(raw: string | null | undefined): string | null {
  if (raw == null) return null;
  const s = raw.trim();
  if (!isSafeNpmVersion(s) || !parseSemver(s)) return null;
  return s;
}

/** a > b → 1；a < b → -1；相等 → 0；无法解析 → null */
export function compareSemver(a: string, b: string): number | null {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) return null;
  if (pa.major !== pb.major) return pa.major > pb.major ? 1 : -1;
  if (pa.minor !== pb.minor) return pa.minor > pb.minor ? 1 : -1;
  if (pa.patch !== pb.patch) return pa.patch > pb.patch ? 1 : -1;
  if (!pa.prerelease && !pb.prerelease) return 0;
  if (!pa.prerelease) return 1;
  if (!pb.prerelease) return -1;
  return pa.prerelease.localeCompare(pb.prerelease);
}

export function isNewerVersion(latest: string, current: string): boolean {
  const c = compareSemver(latest, current);
  return c !== null && c > 0;
}
