import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import buildings from '../../data/game/buildings.json';
import charge from '../../data/game/charge_attack.json';
import construction from '../../data/game/construction.json';
import eco from '../../data/game/eco.json';
import healing from '../../data/game/garrison_healing.json';
import pageMetadata from '../../data/game/page-metadata.json';
import civEvaluation from '../../data/game/civ_evaluation.json';
import civEvaluationA4None from '../../data/game/civ_evaluation_a4_none.json';
import civEvaluationA3Full from '../../data/game/civ_evaluation_a3_full.json';
import civEvaluationA3None from '../../data/game/civ_evaluation_a3_none.json';
import civEvaluationA2Full from '../../data/game/civ_evaluation_a2_full.json';
import civEvaluationA2None from '../../data/game/civ_evaluation_a2_none.json';
import civEvaluationNavalA4 from '../../data/game/civ_evaluation_naval_a4.json';
import civEvaluationNavalA3 from '../../data/game/civ_evaluation_naval_a3.json';
import civEvaluationNavalA2 from '../../data/game/civ_evaluation_naval_a2.json';
import scriptedUnmodeled from '../../data/game/scripted_unmodeled_mechanisms.json';
import mapModels from '../../data/game/mapModels.json';
import { schemaFileFor, validateDocument } from '../../scripts/content-schema.mjs';

afterEach(() => {
  vi.doUnmock('../../data/game/construction.json');
  vi.unstubAllGlobals();
  vi.resetModules();
});

const BUILD_TIME_GUARDED_FILES: readonly [string, string][] = [
  ['data/game/charge_attack.json', 'data-charge-attack.json'],
  ['data/game/eco.json', 'data-eco.json'],
  ['data/game/construction.json', 'data-construction.json'],
  ['data/game/buildings.json', 'data-buildings.json'],
  ['data/game/garrison_healing.json', 'data-garrison-healing.json'],
  ['data/game/page-metadata.json', 'data-page-metadata.json'],
  ['data/game/civ_evaluation.json', 'data-civ-evaluation.json'],
  ['data/game/civ_evaluation_a4_none.json', 'data-civ-evaluation.json'],
  ['data/game/civ_evaluation_a3_full.json', 'data-civ-evaluation.json'],
  ['data/game/civ_evaluation_a3_none.json', 'data-civ-evaluation.json'],
  ['data/game/civ_evaluation_a2_full.json', 'data-civ-evaluation.json'],
  ['data/game/civ_evaluation_a2_none.json', 'data-civ-evaluation.json'],
  ['data/game/civ_evaluation_naval_a4.json', 'data-civ-evaluation-naval.json'],
  ['data/game/civ_evaluation_naval_a3.json', 'data-civ-evaluation-naval.json'],
  ['data/game/civ_evaluation_naval_a2.json', 'data-civ-evaluation-naval.json'],
  ['data/game/scripted_unmodeled_mechanisms.json', 'data-scripted-unmodeled-mechanisms.json'],
  ['data/game/mapModels.json', 'data-map-models.json'],
];

describe('#285 / #1978 静态 JSON 统一由构建期 Schema 校验守卫，动态与紧凑入口保留轻量防线', () => {
  it('原 10 组预编译校验器对应的全部静态 JSON 均已 100% 纳入构建期 content:check 严格 Schema 覆盖', () => {
    for (const [file, expectedSchema] of BUILD_TIME_GUARDED_FILES) {
      expect(schemaFileFor(file), file).toBe(expectedSchema);
      const data: unknown = JSON.parse(readFileSync(file, 'utf8'));
      const result = validateDocument(file, data);
      expect(result.valid, `${file}: ${result.problems.map((p) => p.message).join('; ')}`).toBe(true);
    }
  });

  it('攻击类蓄力坏结构在构建期 Schema 校验 fail-closed 拒收', () => {
    const bad = structuredClone(charge);
    (bad.examples[0]!.after as unknown as Record<string, unknown>).max_charge = '5';
    expect(validateDocument('data/game/charge_attack.json', bad).valid).toBe(false);
    const missingTech = structuredClone(charge) as unknown as Record<string, unknown>;
    delete missingTech.tech;
    expect(validateDocument('data/game/charge_attack.json', missingTech).valid).toBe(false);
  });

  it('施工的共享字典索引超出范围时在构建期与运行时展开前均拒绝', async () => {
    const bad = structuredClone(construction);
    bad.civs.Franks.units = 999;
    expect(validateDocument('data/game/construction.json', bad).valid).toBe(false);
    vi.doMock('../../data/game/construction.json', () => ({ default: bad }));
    await expect(import('../../src/data/construction')).rejects.toThrow(/数据.*校验/);
  });

  it('建筑数据缺字段或非法护甲行在构建期 Schema 校验 fail-closed 拒收', () => {
    const missingName = structuredClone(buildings) as unknown as Record<string, unknown>[];
    delete missingName[0]!.en;
    expect(validateDocument('data/game/buildings.json', missingName).valid).toBe(false);
  });

  it('驻军回血不接受把建筑 ID 列表写成字符串或缺失 hostIds', () => {
    expect(validateDocument('data/game/garrison_healing.json', { ...healing, hostIds: ['109'] }).valid).toBe(false);
    const missingHosts = structuredClone(healing) as unknown as Record<string, unknown>;
    delete missingHosts.hostIds;
    expect(validateDocument('data/game/garrison_healing.json', missingHosts).valid).toBe(false);
  });

  it('分享元信息不能把标题当数字接收或夹带未知字段', () => {
    expect(validateDocument('data/game/page-metadata.json', { ...pageMetadata, '/': { title: 123, description: '说明' } }).valid).toBe(false);
    expect(validateDocument('data/game/page-metadata.json', { ...pageMetadata, '/': { title: '首页', description: '说明', leaked: true } }).valid).toBe(false);
  });

  it('经济数据中魏 spawn 与孟加拉 ageSpawn 子结构由构建期 data-eco.json -> wei-spawn.json 严格拒收', () => {
    const badWei = structuredClone(eco);
    delete (badWei.civEco.Wei[0]!.spawn as unknown as Record<string, unknown>).commands;
    expect(validateDocument('data/game/eco.json', badWei).valid).toBe(false);
    const badBengali = structuredClone(eco);
    const ageSpawnRow = badBengali.civEco.Bengalis.find((row) => 'ageSpawn' in row && row.ageSpawn);
    expect(ageSpawnRow).toBeDefined();
    (ageSpawnRow as unknown as { ageSpawn: Record<string, unknown> }).ageSpawn.extra = 1;
    expect(validateDocument('data/game/eco.json', badBengali).valid).toBe(false);
  });

  it('文明能力评估构建期 Schema 接受全部 6 份切片并接受合法正 delta、拒绝越界分值/delta 或 defense.freeGoldTechs', () => {
    const slices: readonly [string, unknown][] = [
      ['data/game/civ_evaluation.json', civEvaluation],
      ['data/game/civ_evaluation_a4_none.json', civEvaluationA4None],
      ['data/game/civ_evaluation_a3_full.json', civEvaluationA3Full],
      ['data/game/civ_evaluation_a3_none.json', civEvaluationA3None],
      ['data/game/civ_evaluation_a2_full.json', civEvaluationA2Full],
      ['data/game/civ_evaluation_a2_none.json', civEvaluationA2None],
    ];
    for (const [file, sliceData] of slices) {
      expect(validateDocument(file, sliceData).valid, file).toBe(true);
    }
    const badScore = structuredClone(civEvaluation);
    badScore.civs.Franks!.scores[0] = 10.5;
    expect(validateDocument('data/game/civ_evaluation.json', badScore).valid).toBe(false);
    const okPosDelta = structuredClone(civEvaluationA4None);
    okPosDelta.civs.Turks!.deltas[0] = 0.2;
    expect(validateDocument('data/game/civ_evaluation_a4_none.json', okPosDelta).valid).toBe(true);
    const badDeltaHigh = structuredClone(civEvaluationA4None);
    badDeltaHigh.civs.Turks!.deltas[0] = 10.5;
    expect(validateDocument('data/game/civ_evaluation_a4_none.json', badDeltaHigh).valid).toBe(false);
    const badDeltaLow = structuredClone(civEvaluationA4None);
    badDeltaLow.civs.Turks!.deltas[0] = -10.5;
    expect(validateDocument('data/game/civ_evaluation_a4_none.json', badDeltaLow).valid).toBe(false);
    const badDefense = structuredClone(civEvaluationA4None) as unknown as Record<string, unknown>;
    (badDefense.civs as Record<string, { axes: { defense: Record<string, unknown> } }>).Turks!.axes.defense.freeGoldTechs = [];
    expect(validateDocument('data/game/civ_evaluation_a4_none.json', badDefense).valid).toBe(false);
    const extraField = { ...structuredClone(civEvaluation), leaked: true };
    expect(validateDocument('data/game/civ_evaluation.json', extraField).valid).toBe(false);
  });

  it('海战能力评估构建期 Schema 接受全部 3 份切片并严格拒绝普通船坞夹带火力、巨港缺字段、goldState=none 与 no-free-unit；fetch 入口守卫拒绝畸形切片', async () => {
    const slices: readonly [string, unknown][] = [
      ['data/game/civ_evaluation_naval_a4.json', civEvaluationNavalA4],
      ['data/game/civ_evaluation_naval_a3.json', civEvaluationNavalA3],
      ['data/game/civ_evaluation_naval_a2.json', civEvaluationNavalA2],
    ];
    for (const [file, sliceData] of slices) {
      expect(validateDocument(file, sliceData).valid, file).toBe(true);
    }
    const dockWithAtk = structuredClone(civEvaluationNavalA4) as unknown as Record<string, unknown>;
    (dockWithAtk.civs as Record<string, { axes: { water_eco: { defenseCheck: Record<string, unknown> } } }>).Vikings!.axes.water_eco.defenseCheck.atk = 3;
    expect(validateDocument('data/game/civ_evaluation_naval_a4.json', dockWithAtk).valid).toBe(false);

    const dockCanShoot = structuredClone(civEvaluationNavalA4) as unknown as Record<string, unknown>;
    (dockCanShoot.civs as Record<string, { axes: { water_eco: { defenseCheck: Record<string, unknown> } } }>).Vikings!.axes.water_eco.defenseCheck.canShoot =
      true;
    expect(validateDocument('data/game/civ_evaluation_naval_a4.json', dockCanShoot).valid).toBe(false);

    const harborMissingMaxProj = structuredClone(civEvaluationNavalA4) as unknown as Record<string, unknown>;
    delete (harborMissingMaxProj.civs as Record<string, { axes: { water_eco: { defenseCheck: Record<string, unknown> } } }>).Malay!.axes.water_eco.defenseCheck
      .maxProj;
    expect(validateDocument('data/game/civ_evaluation_naval_a4.json', harborMissingMaxProj).valid).toBe(false);

    const badGoldState = structuredClone(civEvaluationNavalA4) as unknown as { meta: { slice: { goldState: string } } };
    badGoldState.meta.slice.goldState = 'none';
    expect(validateDocument('data/game/civ_evaluation_naval_a4.json', badGoldState).valid).toBe(false);

    const badStatus = structuredClone(civEvaluationNavalA4) as unknown as { civs: Record<string, { axes: { demo: { status: string } } }> };
    badStatus.civs.Vikings!.axes.demo.status = 'no-free-unit';
    expect(validateDocument('data/game/civ_evaluation_naval_a4.json', badStatus).valid).toBe(false);

    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(new Response(JSON.stringify(badGoldState))));
    const { loadNavalEvaluation } = await import('../../src/data/civEvaluationNaval');
    await expect(loadNavalEvaluation(4, true)).rejects.toThrow(/数据.*校验/);
  });

  it('脚本驱动未建模机制构建期 Schema 接受当前载荷并拒绝非法类别、缺目标或未知字段', () => {
    expect(validateDocument('data/game/scripted_unmodeled_mechanisms.json', scriptedUnmodeled).valid).toBe(true);
    const badKind = structuredClone(scriptedUnmodeled);
    (badKind.units[0] as unknown as Record<string, unknown>).kind = 'unknown-kind';
    expect(validateDocument('data/game/scripted_unmodeled_mechanisms.json', badKind).valid).toBe(false);
    const missingTargets = structuredClone(scriptedUnmodeled);
    delete (missingTargets.techs[0] as unknown as Record<string, unknown>).units;
    expect(validateDocument('data/game/scripted_unmodeled_mechanisms.json', missingTargets).valid).toBe(false);
    const extraField = { ...structuredClone(scriptedUnmodeled), leaked: true };
    expect(validateDocument('data/game/scripted_unmodeled_mechanisms.json', extraField).valid).toBe(false);
  });

  it('多规模地图物理模型构建期 Schema 接受当前载荷并拒绝非法溯源、坏日期、未知字段、4v4 特大尺寸与 3v3 缺内家角色', () => {
    expect(validateDocument('data/game/mapModels.json', mapModels).valid).toBe(true);
    const badDate = structuredClone(mapModels);
    badDate.meta.checkedAt = '2099-01-01';
    expect(validateDocument('data/game/mapModels.json', badDate).valid).toBe(false);
    const badKind = structuredClone(mapModels) as unknown as { maps: { distances: { mainGoldToWallTiles: { provenance: { kind: string } } } }[] };
    badKind.maps[0]!.distances.mainGoldToWallTiles.provenance.kind = 'unknown';
    expect(validateDocument('data/game/mapModels.json', badKind).valid).toBe(false);
    const bad4v4Huge = structuredClone(mapModels) as unknown as {
      maps: { matchSize: string; sizePreset: string; topology: { widthTiles: number; heightTiles: number } }[];
    };
    const m4 = bad4v4Huge.maps.find((m) => m.matchSize === '4v4')!;
    m4.sizePreset = 'huge';
    m4.topology.widthTiles = 240;
    m4.topology.heightTiles = 240;
    expect(validateDocument('data/game/mapModels.json', bad4v4Huge).valid).toBe(false);
    const bad3v3Roles = structuredClone(mapModels) as unknown as { maps: { matchSize: string; teamLayout: { availableRoles: string[] } }[] };
    bad3v3Roles.maps.find((m) => m.matchSize === '3v3')!.teamLayout.availableRoles = ['flank'];
    expect(validateDocument('data/game/mapModels.json', bad3v3Roles).valid).toBe(false);
    const extraField = { ...structuredClone(mapModels), leaked: true };
    expect(validateDocument('data/game/mapModels.json', extraField).valid).toBe(false);
  });
});
