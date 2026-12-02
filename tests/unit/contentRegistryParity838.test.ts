import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PLAN_AGES, PLAN_EXAMPLES, PLAN_OPENNESSES, POSITION_NAMES, SUPPLY_NAMES, TASK_KINDS } from '../../src/domain/teamPlan';
import { CONTENT_ACQUISITIONS, CONTENT_EVIDENCE_STATUSES, CONTENT_KINDS, CONTENT_MODES } from '../../src/domain/contentCatalog';
import { MAP_TACTIC_AGES, MAP_TACTIC_CATEGORIES, MAP_TACTIC_SOURCE_KINDS, MAP_TACTIC_TIERS } from '../../src/domain/mapTactics';

type Schema = Record<string, unknown>;
const schema = (name: string): Schema => JSON.parse(readFileSync(`data/schemas/${name}.json`, 'utf8')) as Schema;
const at = (value: unknown, path: string): unknown => path.split('.').reduce<unknown>((node, key) => (node as Record<string, unknown>)[key], value);
const values = (value: unknown, path: string): unknown[] => at(value, path) as unknown[];
const sorted = (values: readonly unknown[]) => [...values].sort();

describe('content schema 与 domain 允许值一致（issue 838）', () => {
  it('teamPlan：年龄/任务/位置/补给/开放度/示例都相等', () => {
    const s = schema('content-team-plan');
    expect(sorted(values(s, '$defs.phase.properties.age.enum'))).toEqual(sorted(PLAN_AGES));
    expect(sorted(values(s, '$defs.example.properties.activeAge.enum'))).toEqual(sorted(PLAN_AGES));
    expect(sorted(values(s, '$defs.task.properties.kind.enum'))).toEqual(sorted(TASK_KINDS));
    expect(sorted(values(s, '$defs.player.properties.position.enum'))).toEqual(sorted(Object.keys(POSITION_NAMES)));
    expect(sorted(values(s, '$defs.phasePlayer.properties.supply.enum'))).toEqual(sorted(Object.keys(SUPPLY_NAMES)));
    expect(sorted(values(s, '$defs.example.properties.map.properties.openness.enum'))).toEqual(sorted(PLAN_OPENNESSES));
    expect(sorted(values(s, '$defs.example.properties.example.enum'))).toEqual(sorted(PLAN_EXAMPLES));
  });

  it('contentCatalog：模式/种类去掉 all 后相等，获取方式与证据状态相等', () => {
    const s = schema('content-contentCatalog');
    const modes = Object.keys(CONTENT_MODES).filter((key) => key !== 'all');
    const kinds = Object.keys(CONTENT_KINDS).filter((key) => key !== 'all');
    expect(sorted(values(s, '$defs.block.properties.mode.enum'))).toEqual(sorted(modes));
    expect(sorted(values(s, '$defs.block.properties.kind.enum'))).toEqual(sorted(kinds));
    expect(sorted(values(s, '$defs.product.properties.acquisition.properties.kind.enum'))).toEqual(sorted(Object.keys(CONTENT_ACQUISITIONS)));
    expect(sorted(values(s, '$defs.source.properties.status.enum'))).toEqual(sorted(CONTENT_EVIDENCE_STATUSES));
    expect(sorted(values(s, '$defs.product.properties.prerequisites.properties.status.enum'))).toEqual(sorted(CONTENT_EVIDENCE_STATUSES));
  });


  it('mapTactics：层级、时代、分类与来源口径枚举完全一致', () => {
    const s = schema('content-map-tactics');
    expect(sorted(values(s, '$defs.tactic.properties.tier.enum'))).toEqual(sorted(MAP_TACTIC_TIERS));
    expect(sorted(values(s, '$defs.tactic.properties.ages.items.enum'))).toEqual(sorted(MAP_TACTIC_AGES));
    expect(sorted(values(s, '$defs.tactic.properties.category.enum'))).toEqual(sorted(MAP_TACTIC_CATEGORIES));
    expect(sorted(values(s, '$defs.source.properties.kind.enum'))).toEqual(sorted(MAP_TACTIC_SOURCE_KINDS));
  });
});
