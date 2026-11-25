import { describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  PackStore,
  assertOfficialPackId,
  assertPackVersion,
  assertValidPackId,
  isOfficialPackId,
  isValidPackId,
  parsePackSpec,
} from './pack-store.js';

function writeSmokePack(dir: string, id = '@ciro-code/ext-smoke', extra: object = {}) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, 'package.json'),
    JSON.stringify({ name: id, version: '0.1.0', private: true }, null, 2),
  );
  writeFileSync(
    join(dir, 'ciro.pack.json'),
    JSON.stringify(
      {
        id,
        displayName: 'Smoke',
        version: '0.1.0',
        contributions: { sidePanels: [{ id: 'smoke', label: 'Smoke' }], ...extra },
      },
      null,
      2,
    ),
  );
}

describe('PackStore', () => {
  it('validates official and community pack ids', () => {
    expect(isOfficialPackId('@ciro-code/ext-smoke')).toBe(true);
    expect(isValidPackId('@acme/ext-lint')).toBe(true);
    expect(isValidPackId('lodash')).toBe(false);
    expect(() => assertOfficialPackId('../evil')).toThrow(/official/);
    expect(() => assertValidPackId('lodash')).toThrow(/Invalid pack id/);
  });

  it('install ≠ enable; enable registers side panel; disable clears', () => {
    const root = mkdtempSync(join(tmpdir(), 'packs-'));
    const src = join(root, 'src-smoke');
    writeSmokePack(src);
    const store = new PackStore({ packsRoot: join(root, 'packs') });
    store.ensureLayout();

    const installed = store.addFromDirectory('@ciro-code/ext-smoke', src);
    expect(installed.enabled).toBe(false);
    expect(installed.trusted).toBe(true);
    expect(store.list().contributions.sidePanels).toHaveLength(0);

    const enabled = store.setEnabled('@ciro-code/ext-smoke', true);
    expect(enabled.enabled).toBe(true);
    expect(store.list().contributions.sidePanels).toEqual([
      { packId: '@ciro-code/ext-smoke', id: 'smoke', label: 'Smoke' },
    ]);

    store.setEnabled('@ciro-code/ext-smoke', false);
    expect(store.list().contributions.sidePanels).toHaveLength(0);

    store.remove('@ciro-code/ext-smoke');
    expect(store.list().packs).toHaveLength(0);
  });

  it('community pack requires trust before enabling executable contributions', () => {
    const root = mkdtempSync(join(tmpdir(), 'packs-comm-'));
    const src = join(root, 'src');
    writeSmokePack(src, '@acme/ext-lint', { extension: true });
    mkdirSync(join(src, 'extension'), { recursive: true });
    writeFileSync(
      join(src, 'extension', 'extension.json'),
      JSON.stringify({ id: 'lint', name: 'Lint', version: '0.1.0', main: 'main.mjs' }),
    );
    writeFileSync(
      join(src, 'extension', 'main.mjs'),
      'export function activate(ctx) { ctx.registerTool({ name: "x", description: "x", readOnlyHint: true, execute: async () => "ok" }); }\n',
    );

    const store = new PackStore({ packsRoot: join(root, 'packs') });
    store.ensureLayout();
    const installed = store.addFromDirectory('@acme/ext-lint', src);
    expect(installed.official).toBe(false);
    expect(installed.trusted).toBe(false);
    expect(() => store.setEnabled('@acme/ext-lint', true)).toThrow(/not trusted/);

    store.trust('@acme/ext-lint');
    const enabled = store.setEnabled('@acme/ext-lint', true);
    expect(enabled.enabled).toBe(true);
    expect(enabled.trusted).toBe(true);
  });

  it('rejects addFromDirectory for mismatched id', () => {
    const root = mkdtempSync(join(tmpdir(), 'packs-bad-'));
    const src = join(root, 'src');
    writeSmokePack(src, '@ciro-code/ext-smoke');
    const store = new PackStore({ packsRoot: join(root, 'packs') });
    expect(() => store.addFromDirectory('@ciro-code/ext-other', src)).toThrow(/does not match/);
  });

  it('parsePackSpec splits id@version', () => {
    expect(parsePackSpec('@ciro-code/ext-git')).toEqual({
      id: '@ciro-code/ext-git',
      version: 'latest',
    });
    expect(parsePackSpec('@ciro-code/ext-git@0.1.1')).toEqual({
      id: '@ciro-code/ext-git',
      version: '0.1.1',
    });
  });

  it('addFromNpm rejects invalid id before network', () => {
    const store = new PackStore({ packsRoot: mkdtempSync(join(tmpdir(), 'packs-npm-')) });
    expect(() => store.addFromNpm('lodash')).toThrow(/Invalid pack id/);
  });

  it('assertPackVersion rejects shell metacharacters', () => {
    expect(() => assertPackVersion('latest')).not.toThrow();
    expect(() => assertPackVersion('0.1.1')).not.toThrow();
    expect(() => assertPackVersion('1.0.0-beta.1')).not.toThrow();
    expect(() => assertPackVersion('1.0.0&calc')).toThrow(/Invalid pack version/);
    expect(() => assertPackVersion('1.0.0;id')).toThrow(/Invalid pack version/);
    expect(() => assertPackVersion('')).toThrow(/Invalid pack version/);
  });

  it('addFromNpm rejects bad version before network', () => {
    const store = new PackStore({ packsRoot: mkdtempSync(join(tmpdir(), 'packs-npm-ver-')) });
    expect(() => store.addFromNpm('@ciro-code/ext-git', '1.0.0&calc')).toThrow(
      /Invalid pack version/,
    );
  });
});
