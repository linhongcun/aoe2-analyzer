import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MAP_TACTIC_AGES, MAP_TACTIC_CATEGORIES, MAP_TACTIC_SOURCE_KINDS, MAP_TACTIC_TIERS } from '../../src/domain/mapTactics';

type Schema = Record<string, unknown>;
const schema = (name: string): Schema => JSON.parse(readFileSync(`data/schemas/${name}.json`, 'utf8')) as Schema;
const at = (value: unknown, path: string): unknown => path.split('.').reduce<unknown>((node, key) => (node as Record<string, unknown>)[key], value);
const values = (value: unknown, path: string): unknown[] => at(value, path) as unknown[];
const sorted = (values: readonly unknown[]) => [...values].sort();

describe('content schema 与 domain 允许值一致（issue 838）', () => {
  it('mapTactics：层级、时代、分类与来源口径枚举完全一致', () => {
    const s = schema('content-map-tactics');
    expect(sorted(values(s, '$defs.tactic.properties.tier.enum'))).toEqual(sorted(MAP_TACTIC_TIERS));
    expect(sorted(values(s, '$defs.tactic.properties.ages.items.enum'))).toEqual(sorted(MAP_TACTIC_AGES));
    expect(sorted(values(s, '$defs.tactic.properties.category.enum'))).toEqual(sorted(MAP_TACTIC_CATEGORIES));
    expect(sorted(values(s, '$defs.source.properties.kind.enum'))).toEqual(sorted(MAP_TACTIC_SOURCE_KINDS));
  });
});
