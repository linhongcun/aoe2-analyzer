import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import pins from '../../data/sources/data_sources.json';
const historicalPins = {
  patch: { name: 'DE Update 185872', date: '2026-09-23' },
  sources: {
    dat: {
      repo: 'SiegeEngineers/auto-mods',
      commit: '0c38027504532826c9922e4db77e2c1d33554291',
      path: 'dat/empires2_x2_p1.dat',
      sha256: '4aa2f0a719e88e5f1502517eddb27c669aeb40c2fe9d8c4f3eec7751c01e7baa',
    },
    aoe2techtree: { commit: '3bb43b1439eef88dfe7fe892d7f7dc41ac9dd76f' },
  },
} as const;
import construction from '../../data/game/construction.json';
import garrison from '../../data/game/garrison_general.json';
import garrisonTechs from '../../data/game/garrison_techs.json';
import units from '../../data/game/units.json';
import buildings from '../../data/game/buildings.json';

function canonical(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object')
    return (
      '{' +
      Object.entries(value)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([key, entry]) => JSON.stringify(key) + ':' + canonical(entry))
        .join(',') +
      '}'
    );
  return JSON.stringify(value);
}
const digest = (value: unknown) => createHash('sha256').update(canonical(value)).digest('hex');
const patchLabel = (patch: { name: string; date: string }) => `${patch.name} (${patch.date})`;
const datSource = (dat: { repo: string; commit: string; path: string }) => `${dat.repo}@${dat.commit}/${dat.path}`;

describe('#282 compact calculation inputs', () => {
  it('deduplicates construction inputs instead of repeating all objects per civilization', () => {
    expect(readFileSync('data/game/construction.json').length).toBeLessThan(60_000);
  });
  it('keeps every expanded construction payload from main cca7e56 unchanged under historical provenance', async () => {
    const { CONSTRUCTION_DATA } = await import('../../src/domain/construction');
    expect(Object.keys(CONSTRUCTION_DATA.civs)).toHaveLength(56);
    // Normalize only approved provenance fields; every runtime value retains the original digest.
    const projected = {
      ...CONSTRUCTION_DATA,
      meta: {
        ...CONSTRUCTION_DATA.meta,
        patch: patchLabel(historicalPins.patch),
        sha256: historicalPins.sources.dat.sha256,
        source: datSource(historicalPins.sources.dat),
      },
    };
    expect(digest(projected)).toBe('4a5811a1a28c59e921ff14fc93ac703d2d815dd9499499dac4734d60bdf2b579');
  });
  it('ships only consumed garrison unit/catalog fields', () => {
    for (const unit of Object.values(garrison.units)) {
      for (const key of ['name', 'languageId', 'minRange', 'resourceCapacity']) expect(unit).not.toHaveProperty(key);
      if ('catalog' in unit) {
        expect(unit.catalog).not.toHaveProperty('en');
        expect(unit.catalog).not.toHaveProperty('zh');
      }
    }
  });
  it('preserves every runtime garrison payload from main cca7e56 under historical provenance', () => {
    const projected = JSON.parse(JSON.stringify(garrison));
    const catalog = new Map([...units, ...buildings].map(({ id, age, pic, civs }) => [id, { age, pic, civs }]));
    for (const [id, unit] of Object.entries(projected.units) as [string, Record<string, unknown>][]) {
      unit.catalog ??= catalog.get(Number(id)) ?? { age: 1, pic: null, civs: [] };
      for (const key of ['name', 'languageId', 'minRange', 'resourceCapacity']) delete unit[key];
      for (const key of ['en', 'zh']) delete (unit.catalog as Record<string, unknown>)[key];
    }
    projected.unitUpgradeTechs = garrisonTechs.unitUpgradeTechs;
    for (const building of Object.values(projected.buildings) as Record<string, unknown>[]) delete building.civs;
    delete projected.unitUnlockTechs;
    projected.meta = {
      ...projected.meta,
      commit: historicalPins.sources.dat.commit,
      sha256: historicalPins.sources.dat.sha256,
      labelsCommit: historicalPins.sources.aoe2techtree.commit,
      patch: patchLabel(historicalPins.patch),
    };
    expect(digest(projected)).toBe('5b81b36dc23492956a73dc2de980b94a11aded1c3095504c1bb997cd5fe67412');
  });
  it('records the exact current provenance separately from historical numerical projections', () => {
    expect(construction.meta).toEqual({
      generatedBy: 'scripts/construction_build.py',
      patch: patchLabel(pins.patch),
      sha256: pins.sources.dat.sha256,
      source: datSource(pins.sources.dat),
      engineVerifiedInPinnedBuild: false,
    });
    expect(garrison.meta).toEqual({
      generatedBy: 'scripts/garrison_general_build.py',
      commit: pins.sources.dat.commit,
      repo: pins.sources.dat.repo,
      sha256: pins.sources.dat.sha256,
      labelsCommit: pins.sources.aoe2techtree.commit,
      patch: patchLabel(pins.patch),
      engineVerifiedInPinnedBuild: false,
    });
  });
  it('records shared construction dictionaries', () => {
    expect(construction).toHaveProperty('unitSets');
    expect(construction).toHaveProperty('automaticSets');
  });
  it('loads gather labels without the build-sim coverage graph', () => {
    const src = readFileSync('src/domain/realCost.ts', 'utf8');
    expect(src).toContain("from './unhandledRes'");
    expect(src).not.toContain('buildSimCoverage');
    expect(src).toContain("from './gatherRate'");
    expect(src).not.toMatch(/from ['"]\.\/buildSim(?:Types)?['"]/);
  });
});
