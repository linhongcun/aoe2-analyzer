import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { validateDocument } from '../../scripts/content-schema.mjs';
import { ARMY_RESEARCH, hydrateArmyResearchData, type RawArmyResearchData } from '../../src/data/armyResearch';
import { GENERAL_GARRISON_DATA, hydrateGeneralGarrisonData, type RawGeneralGarrisonData } from '../../src/domain/garrison/types';

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    return `{${Object.keys(obj)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

function canonicalSha256(value: unknown): string {
  return createHash('sha256').update(canonicalJson(value)).digest('hex');
}

const PRE_SLIM_GARRISON_GENERAL_SHA256 = '26563514672a3e9ec536c1f30d2fc1019aee15c7db91a665a30dd9b334e4d9f9';
const PRE_SLIM_ARMY_RESEARCH_SHA256 = 'eead0d83976b01272b737e806f9203ede0a3f5e9de738caf9ce30f9b1956109c';

const REMOVED_MAP_MODEL_FIELDS = new Set([
  'measurementNoteZh',
  'revealMapModes',
  'analyzedAt',
  'relicProvenance',
  'woodTotal',
  'wallForestClosureRatio',
  'gatePlacement',
  'backForestCuttableProvenance',
  'waterProvenance',
  'wallThicknessProvenance',
  'dimensionsProvenance',
  'publicNotes',
  'axisDefinitionZh',
  'rangeMeasuredFrom',
  'dataManifestId',
  'mapManifestId',
  'equivalentUnitIds',
  'hasNeutralExpansionMines',
  'isWalkableDistance',
  'steamBuildId',
  'dataDepotId',
  'mapDepotId',
  'steamAppId',
]);

describe('运行时数据瘦身与透明水合深度等价校验', () => {
  it('garrison_general.json 省略默认零值/空数组/冗余 id 且水合后与改造前全量快照 100% 逐字段相等', () => {
    const raw = JSON.parse(readFileSync('data/game/garrison_general.json', 'utf8')) as RawGeneralGarrisonData;
    expect(validateDocument('data/game/garrison_general.json', raw)).toMatchObject({ valid: true, problems: [] });

    // 验证磁盘 JSON 确实省略稀疏默认值与冗余键 id
    expect('id' in raw.units['4']!).toBe(false);
    expect('specialAbility' in raw.units['4']!).toBe(false);
    expect('specialTasks' in raw.units['4']!).toBe(false);
    expect('baseOverrides' in raw.civs['Britons']!).toBe(false);
    expect('baseOverrides' in raw.civs['Khmer']!).toBe(true);
    expect('id' in raw.techs['16']!).toBe(false);
    expect('effects' in raw.techs['16']!).toBe(false);

    // 验证运行时加载器透明水合与改造前全量快照 100% 深度逐字段一致
    expect(Object.keys(GENERAL_GARRISON_DATA.units)).toHaveLength(411);
    expect(Object.keys(GENERAL_GARRISON_DATA.civs)).toHaveLength(56);
    expect(canonicalSha256(GENERAL_GARRISON_DATA)).toBe(PRE_SLIM_GARRISON_GENERAL_SHA256);
    expect(hydrateGeneralGarrisonData(raw)).toEqual(GENERAL_GARRISON_DATA);

    // 验证合成稀疏输入与全量输入水合后逐字段等价
    const syntheticRaw: RawGeneralGarrisonData = {
      meta: { patch: 'test', sha256: '0'.repeat(64), engineVerifiedInPinnedBuild: false },
      units: { '70': { class: 3, type: 80, en: 'House', zh: '房屋' } },
      rosterIds: [],
      herdableIds: [],
      buildings: { '70': { eraForms: [70, 70, 70, 70], aliases: [70], predecessors: [70] } },
      techs: { '16': {} },
      ageRules: { '101': { count: 1 } },
      conditional: [{ id: 999 }],
      civs: {
        TestCiv: {
          automatic: [{ id: -1 }, { id: 657 }],
          disabled: [],
          startingScoutId: 448,
        },
      },
    };
    const hydrated = hydrateGeneralGarrisonData(syntheticRaw);
    expect(hydrated.units['70']).toEqual({
      id: 70,
      class: 3,
      type: 80,
      en: 'House',
      zh: '房屋',
      attack: 0,
      meleeAttack: 0,
      reload: 0,
      capacity: 0,
      firepower: 0,
      total: 0,
      max: 0,
      projectile: -1,
      secondaryProjectile: -1,
      secondaryAttack: 0,
      garrisonType: 0,
      sizeClass: 0,
      trait: 0,
      combatAbility: 0,
      chargeType: 0,
      chargeEvent: 0,
      chargeProjectile: -1,
      maxCharge: 0,
      rechargeRate: 0,
      specialAbility: 0,
      food: 0,
      garrisonTasks: [],
      specialTasks: [],
      trainLocations: [],
    });
    expect(hydrated.buildings['70']!.produces).toEqual([]);
    expect(hydrated.techs['16']).toEqual({ id: 16, requires: [], count: 0, effects: [], trainingLocations: [] });
    expect(hydrated.ageRules['101']).toEqual({ id: 101, requires: [], count: 1, effects: [], trainingLocations: [] });
    expect(hydrated.conditional[0]).toEqual({ id: 999, requires: [], count: 0, effects: [], trainingLocations: [] });
    expect(hydrated.civs['TestCiv']!.automatic[0]).toEqual({ id: -1, requires: [], count: 0, effects: [] });
    expect(hydrated.civs['TestCiv']!.automatic[1]).toEqual({ id: 657, requires: [], count: 0, effects: [], trainingLocations: [] });
    expect(hydrated.civs['TestCiv']!.free).toEqual([]);
    expect(hydrated.civs['TestCiv']!.baseOverrides).toEqual({});

    // Schema 仍严格拒收类型错误、缺失数组规则 id 与未知属性
    const badExtra = structuredClone(raw) as unknown as Record<string, Record<string, Record<string, unknown>>>;
    badExtra.units!['4']!.unknownProp = 1;
    expect(validateDocument('data/game/garrison_general.json', badExtra).valid).toBe(false);
    const badArrayRule = structuredClone(raw) as unknown as { conditional: Record<string, unknown>[] };
    delete badArrayRule.conditional[0]!.id;
    expect(validateDocument('data/game/garrison_general.json', badArrayRule).valid).toBe(false);
  });

  it('army_research.json 省略 1510 节点稀疏默认值、保留空键位且水合后与改造前快照 100% 逐字段相等', () => {
    const raw = JSON.parse(readFileSync('data/game/army_research.json', 'utf8')) as RawArmyResearchData;
    expect(validateDocument('data/game/army_research.json', raw)).toMatchObject({ valid: true, problems: [] });

    const nodeKeys = Object.keys(raw.nodes);
    expect(nodeKeys).toHaveLength(1510);
    const emptyNodeCount = Object.values(raw.nodes).filter((n) => Object.keys(n).length === 0).length;
    expect(emptyNodeCount).toBeGreaterThan(0);

    // 验证运行时加载器透明水合与改造前全量快照 100% 深度逐字段一致
    expect(Object.keys(ARMY_RESEARCH.nodes)).toHaveLength(1510);
    expect(canonicalSha256(ARMY_RESEARCH)).toBe(PRE_SLIM_ARMY_RESEARCH_SHA256);
    expect(hydrateArmyResearchData(raw)).toEqual(ARMY_RESEARCH);

    // 验证空节点水合为完整默认 ResearchNode
    const synthetic = hydrateArmyResearchData({
      meta: raw.meta,
      nodes: { '0': {} },
      civs: raw.civs,
      buildingTechs: [],
      buildingTriggers: {},
    });
    expect(synthetic.nodes['0']).toEqual({
      name: null,
      civ: -1,
      requires: [],
      count: 0,
      location: -1,
      time: 0,
      cost: [],
      upgrades: [],
      enables: [],
      mods: [],
      combatUnits: [],
    });

    // Schema 仍严格拒收未知属性与类型错误
    const badExtra = structuredClone(raw) as unknown as { nodes: Record<string, Record<string, unknown>> };
    badExtra.nodes['0']!.unknownField = true;
    expect(validateDocument('data/game/army_research.json', badExtra).valid).toBe(false);
    const badType = structuredClone(raw) as unknown as { nodes: Record<string, Record<string, unknown>> };
    badType.nodes['0']!.time = '40';
    expect(validateDocument('data/game/army_research.json', badType).valid).toBe(false);
  });

  it('mapModels.json 已彻底清除 23 个未读死字段并保留 UI 消费的 provenance', () => {
    const raw = JSON.parse(readFileSync('data/game/mapModels.json', 'utf8')) as unknown;
    expect(validateDocument('data/game/mapModels.json', raw)).toMatchObject({ valid: true, problems: [] });
    const foundRemoved = new Set<string>();
    let provenanceCount = 0;
    const walk = (node: unknown) => {
      if (Array.isArray(node)) {
        for (const item of node) walk(item);
        return;
      }
      if (node !== null && typeof node === 'object') {
        for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
          if (REMOVED_MAP_MODEL_FIELDS.has(k)) foundRemoved.add(k);
          if (k === 'provenance') provenanceCount++;
          walk(v);
        }
      }
    };
    walk(raw);
    expect([...foundRemoved]).toEqual([]);
    expect(provenanceCount).toBeGreaterThan(100);
  });
});
