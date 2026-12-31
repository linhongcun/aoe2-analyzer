import { cpSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { validateDocument } from '../../scripts/content-schema.mjs';
import { checkSchemaTypes, normalizeDraft2020Schema, PILOT_SCHEMAS } from '../../scripts/gen-schema-types.mjs';
import type {
  AoE2RankedMultiSizeMapPhysicalModels,
  DistanceMetric as SchemaDistanceMetric,
  GoldPositionReferenceGroup as SchemaGoldPosGroup,
  MapPhysicalModel as SchemaMapPhysicalModel,
  SpatialRoute as SchemaSpatialRoute,
  TeamLayout as SchemaTeamLayout,
} from '../../src/data/generated/mapModels.schema';
import type { AoE2RelicIncomeData, Carrier as SchemaCarrier, Task as SchemaTask } from '../../src/data/generated/relicIncome.schema';
import type {
  DistanceMetric,
  MapGoldPositionReferenceGroup,
  MapModelsData,
  MapPhysicalModel,
  MapSpatialRoute,
  MapTeamLayout,
} from '../../src/domain/mapModelTypes';
import type { RelicCarrierSpec, RelicIncomeData } from '../../src/domain/relicIncome';

const readJson = (rel: string): unknown => JSON.parse(readFileSync(rel, 'utf8'));

function copyPilotFixtureRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'aoe2-schema-types-'));
  cpSync('.prettierrc.json', join(root, '.prettierrc.json'));
  cpSync('data/schemas/common.defs.json', join(root, 'data/schemas/common.defs.json'));
  for (const entry of PILOT_SCHEMAS) {
    cpSync(entry.schema, join(root, entry.schema));
    cpSync(entry.out, join(root, entry.out));
  }
  return root;
}

describe('json-schema-to-typescript 试点生成与契约一致性（Issue 2719）', () => {
  it('仓库试点 .d.ts 与源 Schema 完全一致，且 --check 能拦截产物篡改、Schema 漂移与文件缺失', async () => {
    expect(await checkSchemaTypes()).toEqual({ ok: true, drifted: [] });

    const tmp = copyPilotFixtureRoot();
    try {
      expect(await checkSchemaTypes({ root: tmp })).toEqual({ ok: true, drifted: [] });

      // 负例 1：篡改生成产物
      const relicOut = join(tmp, PILOT_SCHEMAS[0].out);
      writeFileSync(relicOut, readFileSync(relicOut, 'utf8') + '// drift\n', 'utf8');
      const driftRes = await checkSchemaTypes({ root: tmp });
      expect(driftRes.ok).toBe(false);
      expect(driftRes.drifted.some((msg) => msg.includes(PILOT_SCHEMAS[0].out))).toBe(true);

      // 恢复后负例 2：源 Schema 变更但未重新生成
      cpSync(PILOT_SCHEMAS[0].out, relicOut);
      const relicSchemaPath = join(tmp, PILOT_SCHEMAS[0].schema);
      const schemaJson = JSON.parse(readFileSync(relicSchemaPath, 'utf8')) as { properties: Record<string, unknown> };
      schemaJson.properties.driftProbeField = { type: 'string' };
      writeFileSync(relicSchemaPath, JSON.stringify(schemaJson, null, 2), 'utf8');
      const schemaDriftRes = await checkSchemaTypes({ root: tmp });
      expect(schemaDriftRes.ok).toBe(false);
      expect(schemaDriftRes.drifted.some((msg) => msg.includes(PILOT_SCHEMAS[0].out))).toBe(true);

      // 恢复后负例 3：产物缺失
      cpSync(PILOT_SCHEMAS[0].schema, relicSchemaPath);
      unlinkSync(relicOut);
      const missingRes = await checkSchemaTypes({ root: tmp });
      expect(missingRes.ok).toBe(false);
      expect(missingRes.drifted.some((msg) => msg.includes('文件缺失'))).toBe(true);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('Draft 2020-12 归一化保留元组并剔除 allOf 纯条件校验子句', () => {
    const normalized = normalizeDraft2020Schema({
      type: 'object',
      properties: {
        tupleField: {
          type: 'array',
          prefixItems: [{ type: 'integer' }, { type: 'string' }],
          items: false,
          minItems: 2,
          maxItems: 2,
        },
      },
      allOf: [{ if: { properties: { kind: { const: 'a' } } }, then: { required: ['x'] } }, { anyOf: [{ required: ['y'] }, { required: ['z'] }] }],
    });
    expect(normalized).toEqual({
      type: 'object',
      properties: {
        tupleField: {
          type: 'array',
          items: [{ type: 'integer' }, { type: 'string' }],
          additionalItems: false,
          minItems: 2,
          maxItems: 2,
        },
      },
      allOf: [{ anyOf: [{ required: ['y'] }, { required: ['z'] }] }],
    });

    const relicDts = readFileSync(PILOT_SCHEMAS[0].out, 'utf8');
    expect(relicDts).toContain('resourceTaskReferences: [number, number, number, Task][];');
    expect(relicDts).toContain('headerResourceTaskReferences: [number, number, Task][];');
    expect(relicDts).not.toContain('never[]');

    const mapModelsDts = readFileSync(PILOT_SCHEMAS[1].out, 'utf8');
    expect(mapModelsDts).not.toContain('} & {\n  mapId:');
    expect(mapModelsDts).not.toContain('never[]');
  });

  it('真实数据通过既有 ajv 校验且 tuple 形态与生成类型一致', () => {
    const relicRaw = readJson('data/game/relic_income.json') as AoE2RelicIncomeData;
    const mapModelsRaw = readJson('data/game/mapModels.json') as AoE2RankedMultiSizeMapPhysicalModels;
    expect(validateDocument('data/game/relic_income.json', relicRaw)).toMatchObject({ valid: true, problems: [] });
    expect(validateDocument('data/game/mapModels.json', mapModelsRaw)).toMatchObject({ valid: true, problems: [] });
    expect(relicRaw.meta.engineVerifiedInPinnedBuild).toBe(false);
    expect(relicRaw.audit.resourceTaskReferences.every((row) => Array.isArray(row) && row.length === 4)).toBe(true);
    expect(relicRaw.audit.headerResourceTaskReferences.every((row) => Array.isArray(row) && row.length === 3)).toBe(true);
    expect(mapModelsRaw.meta.schemaVersion).toBe(2);
    expect(mapModelsRaw.maps.length).toBeGreaterThanOrEqual(1);
  });

  it('编译期类型一致性：生成类型可安全赋给既有手写域类型，Carrier 双向等价', () => {
    // 圣物收益：生成类型严格收窄并可赋给 RelicIncomeData；Carrier 完全双向等价
    expectTypeOf<AoE2RelicIncomeData>().toMatchTypeOf<RelicIncomeData>();
    expectTypeOf<SchemaCarrier>().toEqualTypeOf<RelicCarrierSpec>();
    expectTypeOf<AoE2RelicIncomeData['audit']['resourceTaskReferences']>().toEqualTypeOf<[number, number, number, SchemaTask][]>();
    expectTypeOf<AoE2RelicIncomeData['audit']['headerResourceTaskReferences']>().toEqualTypeOf<[number, number, SchemaTask][]>();

    // 记录已知单向差异：手写 RelicIncomeData 保留可选 carriers?/carryingSpeedEffectAudit? 与宽松 unknown[]/boolean，故反向不成立
    // @ts-expect-error RelicIncomeData 含可选历史字段与宽松 audit/meta 类型，不能直接赋给更严格的 Schema 生成类型
    const _relicReverseCheck: AoE2RelicIncomeData = {} as RelicIncomeData;
    void _relicReverseCheck;

    // 地图物理模型：生成类型可赋给全部核心手写接口
    expectTypeOf<AoE2RankedMultiSizeMapPhysicalModels>().toMatchTypeOf<MapModelsData>();
    expectTypeOf<SchemaMapPhysicalModel>().toMatchTypeOf<MapPhysicalModel>();
    expectTypeOf<SchemaDistanceMetric>().toMatchTypeOf<DistanceMetric>();
    expectTypeOf<SchemaTeamLayout>().toMatchTypeOf<MapTeamLayout>();
    expectTypeOf<SchemaSpatialRoute>().toMatchTypeOf<MapSpatialRoute>();
    expectTypeOf<SchemaGoldPosGroup>().toMatchTypeOf<MapGoldPositionReferenceGroup>();

    // 记录已知单向差异：手写接口使用 readonly 数组且未用 [T, ...T[]] 编码 minItems: 1，故反向不成立
    // @ts-expect-error MapModelsData 使用 readonly 非元组数组，不能直接赋给带 [T, ...T[]] 的生成类型
    const _mapReverseCheck: AoE2RankedMultiSizeMapPhysicalModels = {} as MapModelsData;
    void _mapReverseCheck;
  });
});
