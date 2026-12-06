import { afterEach, describe, expect, it, vi } from 'vitest';
import { spawnSync } from 'node:child_process';
import charge from '../../data/game/charge_attack.json';
import construction from '../../data/game/construction.json';
import healing from '../../data/game/garrison_healing.json';
import pageMetadata from '../../data/game/page-metadata.json';
import civEvaluation from '../../data/game/civ_evaluation.json';
import civEvaluationA4None from '../../data/game/civ_evaluation_a4_none.json';
import civEvaluationA3Full from '../../data/game/civ_evaluation_a3_full.json';
import civEvaluationA3None from '../../data/game/civ_evaluation_a3_none.json';
import civEvaluationA2Full from '../../data/game/civ_evaluation_a2_full.json';
import civEvaluationA2None from '../../data/game/civ_evaluation_a2_none.json';
import validateCivEvaluation from '../../src/content/schema/compiled/civ-evaluation.mjs';
import civEvaluationNavalA4 from '../../data/game/civ_evaluation_naval_a4.json';
import civEvaluationNavalA3 from '../../data/game/civ_evaluation_naval_a3.json';
import civEvaluationNavalA2 from '../../data/game/civ_evaluation_naval_a2.json';
import validateCivEvaluationNaval from '../../src/content/schema/compiled/civ-evaluation-naval.mjs';
import scriptedUnmodeled from '../../data/game/scripted_unmodeled_mechanisms.json';
import validateScriptedUnmodeled from '../../src/content/schema/compiled/scripted-unmodeled-mechanisms.mjs';
import mapModels from '../../data/game/mapModels.json';
import validateMapModels from '../../src/content/schema/compiled/map-models.mjs';

const modules = [
  '../../data/game/charge_attack.json',
  '../../data/game/construction.json',
  '../../data/game/garrison_healing.json',
  '../../data/game/page-metadata.json',
  '../../data/game/scripted_unmodeled_mechanisms.json',
  '../../data/game/mapModels.json',
];
afterEach(() => {
  modules.forEach((path) => vi.doUnmock(path));
  vi.resetModules();
});

describe('#285 JSON 必须先校验再成为可信数据', () => {
  it('攻击类蓄力坏结构必须抛错，不能伪成零或待确认', async () => {
    const bad = structuredClone(charge);
    (bad.examples[0]!.after as unknown as Record<string, unknown>).max_charge = '5';
    vi.doMock('../../data/game/charge_attack.json', () => ({ default: bad }));
    await expect(import('../../src/domain/chargeAttack')).rejects.toThrow(/数据.*校验/);
  });
  it('独立 Node ESM 与浏览器转换均可加载同一份 standalone 代码', () => {
    const source = `
      import { readFileSync } from 'node:fs';
      const inputs = [['charge-attack','data/game/charge_attack.json'],['construction','data/game/construction.json'],['garrison-healing','data/game/garrison_healing.json'],['page-metadata','data/game/page-metadata.json'],['civ-evaluation','data/game/civ_evaluation.json'],['civ-evaluation-naval','data/game/civ_evaluation_naval_a4.json'],['civ-evaluation-naval','data/game/civ_evaluation_naval_a3.json'],['civ-evaluation-naval','data/game/civ_evaluation_naval_a2.json'],['scripted-unmodeled-mechanisms','data/game/scripted_unmodeled_mechanisms.json'],['map-models','data/game/mapModels.json']];
      for (const [name, path] of inputs) {
        const { default: validate } = await import('./src/content/schema/compiled/' + name + '.mjs');
        if (!validate(JSON.parse(readFileSync(path, 'utf8')))) throw new Error(name + ' standalone failed');
      }
    `;
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', source], { encoding: 'utf8' });
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
  });

  it('施工的共享字典索引超出范围时在展开前拒绝', async () => {
    const bad = structuredClone(construction);
    bad.civs.Franks.units = 999;
    vi.doMock('../../data/game/construction.json', () => ({ default: bad }));
    await expect(import('../../src/data/construction')).rejects.toThrow(/数据.*校验/);
  });

  it('驻军回血不接受把建筑 ID 列表写成字符串', async () => {
    vi.doMock('../../data/game/garrison_healing.json', () => ({ default: { ...healing, hostIds: ['109'] } }));
    await expect(import('../../src/domain/garrisonHealing')).rejects.toThrow(/数据.*校验/);
  });

  it('分享元信息不能把标题当数字接收', async () => {
    vi.doMock('../../data/game/page-metadata.json', () => ({ default: { ...pageMetadata, '/': { title: 123, description: '说明' } } }));
    await expect(import('../../src/domain/sharePage')).rejects.toThrow(/数据.*校验/);
  });

  it('文明能力评估预编译校验器接受全部 6 份切片并接受合法正 delta、拒绝越界分值/delta 或 defense.freeGoldTechs', () => {
    for (const sliceData of [civEvaluation, civEvaluationA4None, civEvaluationA3Full, civEvaluationA3None, civEvaluationA2Full, civEvaluationA2None]) {
      expect(validateCivEvaluation(sliceData)).toBe(true);
    }
    const badScore = structuredClone(civEvaluation);
    badScore.civs.Franks!.scores[0] = 10.5;
    expect(validateCivEvaluation(badScore)).toBe(false);
    const okPosDelta = structuredClone(civEvaluationA4None);
    okPosDelta.civs.Turks!.deltas[0] = 0.2;
    expect(validateCivEvaluation(okPosDelta)).toBe(true);
    const badDeltaHigh = structuredClone(civEvaluationA4None);
    badDeltaHigh.civs.Turks!.deltas[0] = 10.5;
    expect(validateCivEvaluation(badDeltaHigh)).toBe(false);
    const badDeltaLow = structuredClone(civEvaluationA4None);
    badDeltaLow.civs.Turks!.deltas[0] = -10.5;
    expect(validateCivEvaluation(badDeltaLow)).toBe(false);
    const badDefense = structuredClone(civEvaluationA4None) as unknown as Record<string, unknown>;
    (badDefense.civs as Record<string, { axes: { defense: Record<string, unknown> } }>).Turks!.axes.defense.freeGoldTechs = [];
    expect(validateCivEvaluation(badDefense)).toBe(false);
    const extraField = { ...structuredClone(civEvaluation), leaked: true };
    expect(validateCivEvaluation(extraField)).toBe(false);
  });

  it('海战能力评估预编译校验器接受全部 3 份切片并严格拒绝普通船坞夹带火力、巨港缺字段、goldState=none 与 no-free-unit', () => {
    for (const sliceData of [civEvaluationNavalA4, civEvaluationNavalA3, civEvaluationNavalA2]) {
      expect(validateCivEvaluationNaval(sliceData)).toBe(true);
    }
    const dockWithAtk = structuredClone(civEvaluationNavalA4) as unknown as Record<string, unknown>;
    (dockWithAtk.civs as Record<string, { axes: { water_eco: { defenseCheck: Record<string, unknown> } } }>).Vikings!.axes.water_eco.defenseCheck.atk = 3;
    expect(validateCivEvaluationNaval(dockWithAtk)).toBe(false);

    const dockCanShoot = structuredClone(civEvaluationNavalA4) as unknown as Record<string, unknown>;
    (dockCanShoot.civs as Record<string, { axes: { water_eco: { defenseCheck: Record<string, unknown> } } }>).Vikings!.axes.water_eco.defenseCheck.canShoot =
      true;
    expect(validateCivEvaluationNaval(dockCanShoot)).toBe(false);

    const harborMissingMaxProj = structuredClone(civEvaluationNavalA4) as unknown as Record<string, unknown>;
    delete (harborMissingMaxProj.civs as Record<string, { axes: { water_eco: { defenseCheck: Record<string, unknown> } } }>).Malay!.axes.water_eco.defenseCheck
      .maxProj;
    expect(validateCivEvaluationNaval(harborMissingMaxProj)).toBe(false);

    const badGoldState = structuredClone(civEvaluationNavalA4) as unknown as { meta: { slice: { goldState: string } } };
    badGoldState.meta.slice.goldState = 'none';
    expect(validateCivEvaluationNaval(badGoldState)).toBe(false);

    const badStatus = structuredClone(civEvaluationNavalA4) as unknown as { civs: Record<string, { axes: { demo: { status: string } } }> };
    badStatus.civs.Vikings!.axes.demo.status = 'no-free-unit';
    expect(validateCivEvaluationNaval(badStatus)).toBe(false);
  });

  it('脚本驱动未建模机制预编译校验器接受当前载荷并拒绝非法类别、缺目标或未知字段', async () => {
    expect(validateScriptedUnmodeled(scriptedUnmodeled)).toBe(true);
    const badKind = structuredClone(scriptedUnmodeled);
    (badKind.units[0] as unknown as Record<string, unknown>).kind = 'unknown-kind';
    expect(validateScriptedUnmodeled(badKind)).toBe(false);
    const missingTargets = structuredClone(scriptedUnmodeled);
    delete (missingTargets.techs[0] as unknown as Record<string, unknown>).units;
    expect(validateScriptedUnmodeled(missingTargets)).toBe(false);
    const extraField = { ...structuredClone(scriptedUnmodeled), leaked: true };
    expect(validateScriptedUnmodeled(extraField)).toBe(false);
    vi.doMock('../../data/game/scripted_unmodeled_mechanisms.json', () => ({ default: badKind }));
    await expect(import('../../src/domain/scriptedUnmodeled')).rejects.toThrow(/数据.*校验/);
  });

  it('多规模地图物理模型预编译校验器接受当前载荷并拒绝非法溯源、坏日期、未知字段、4v4 特大尺寸与 3v3 缺内家角色', async () => {
    expect(validateMapModels(mapModels)).toBe(true);
    const badDate = structuredClone(mapModels);
    badDate.meta.checkedAt = '2099-01-01';
    expect(validateMapModels(badDate)).toBe(false);
    const badKind = structuredClone(mapModels) as unknown as { maps: { distances: { mainGoldToWallTiles: { provenance: { kind: string } } } }[] };
    badKind.maps[0]!.distances.mainGoldToWallTiles.provenance.kind = 'unknown';
    expect(validateMapModels(badKind)).toBe(false);
    const bad4v4Huge = structuredClone(mapModels) as unknown as {
      maps: { matchSize: string; sizePreset: string; topology: { widthTiles: number; heightTiles: number } }[];
    };
    const m4 = bad4v4Huge.maps.find((m) => m.matchSize === '4v4')!;
    m4.sizePreset = 'huge';
    m4.topology.widthTiles = 240;
    m4.topology.heightTiles = 240;
    expect(validateMapModels(bad4v4Huge)).toBe(false);
    const bad3v3Roles = structuredClone(mapModels) as unknown as { maps: { matchSize: string; teamLayout: { availableRoles: string[] } }[] };
    bad3v3Roles.maps.find((m) => m.matchSize === '3v3')!.teamLayout.availableRoles = ['flank'];
    expect(validateMapModels(bad3v3Roles)).toBe(false);
    const extraField = { ...structuredClone(mapModels), leaked: true };
    expect(validateMapModels(extraField)).toBe(false);
    vi.doMock('../../data/game/mapModels.json', () => ({ default: badDate }));
    await expect(import('../../src/data/mapModels')).rejects.toThrow(/数据.*校验/);
  });
});
