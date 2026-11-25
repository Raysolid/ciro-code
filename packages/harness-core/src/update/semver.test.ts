import { describe, expect, it } from 'vitest';
import {
  compareSemver,
  isNewerVersion,
  isSafeNpmVersion,
  parseSemver,
  sanitizeNpmVersion,
} from './semver.js';

describe('semver', () => {
  it('parses versions', () => {
    expect(parseSemver('v1.2.3')).toEqual({
      major: 1,
      minor: 2,
      patch: 3,
      prerelease: '',
    });
    expect(parseSemver('0.2.0-beta.1')?.prerelease).toBe('beta.1');
  });

  it('rejects trailing garbage (shell injection)', () => {
    expect(parseSemver('1.0.0&calc')).toBeNull();
    expect(parseSemver('1.0.0;rm -rf /')).toBeNull();
    expect(sanitizeNpmVersion('1.0.0&calc')).toBeNull();
    expect(isSafeNpmVersion('1.0.0&calc')).toBe(false);
    expect(sanitizeNpmVersion('0.2.1')).toBe('0.2.1');
  });

  it('compares', () => {
    expect(compareSemver('0.2.1', '0.2.0')).toBe(1);
    expect(compareSemver('0.2.0', '0.2.1')).toBe(-1);
    expect(compareSemver('1.0.0', '1.0.0')).toBe(0);
    expect(isNewerVersion('0.3.0', '0.2.9')).toBe(true);
    expect(isNewerVersion('0.2.0', '0.2.0')).toBe(false);
  });
});
