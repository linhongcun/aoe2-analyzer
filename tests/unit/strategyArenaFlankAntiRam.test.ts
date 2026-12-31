/**
 * 竞技场第 5 专题「边路远程输出与前中期防冲车」领域精度、5 处纠偏与 56 国比较表回归单测（issue 2725）。
 */
import { describe, expect, it } from 'vitest';
import rawMapModels from '../../data/game/mapModels.json';
import { civs } from '../../src/data';
import { CORE } from '../../src/data/core';
import type { MapMatchSize, MapPhysicalModel } from '../../src/domain/mapModelTypes';
import { decodeProduction } from '../../src/domain/production';
import { makeSimContext } from '../../src/domain/simulator';
import { buildStrategyProductionMultiLink } from '../../src/domain/strategyDeepLinks';
import {
  buildAntiRamWarnings,
  buildTargetFighter,
  classifyAntiRamColumn,
  computeMapDefenseMetrics,
  countLandSiegeArmorUnits,
  createDefaultFlankAntiRamState,
  encodeFlankAntiRamQuery,
  evaluateAntiRamCombat,
  evaluateVanillaBaseline,
  hasShaftMining279,
  hasStoneMining278,
  judgeDefenseWindow,
  parseFlankAntiRamQuery,
  patchFlankAntiRamAge,
  resolveCivAntiRamRole,
  resolveFullCombatTechIds,
  resolveTargetSpec,
} from '../../src/domain/strategyArenaFlankAntiRam';
import { buildFlankAntiRamComparisonModel } from '../../src/domain/strategyArenaFlankAntiRamComparison';
import {
  computeAntiRamProductionLedger,
  computeFirstCastleStoneLedger,
  computeImperialResearchLedger,
  resolveAntiRamProductionTechs,
} from '../../src/domain/strategyArenaFlankAntiRamEco';
import { resolveUnitOrFormFromMap } from '../../src/domain/unitForm';
import { trees } from './helpers';

const mapModelsList = (rawMapModels as unknown as { maps: MapPhysicalModel[] }).maps;
const arenaModel = (size: MapMatchSize) =>
  mapModelsList.find((m) => m.mapId === 'arena' && m.matchSize === size)!;

describe('strategyArenaFlankAntiRam domain calibrations & 56-civ contract (issue 2725)', () => {
  const ctx = makeSimContext(CORE.techs, trees);

  it('locks P1-1 stone mining 450 stone times and 56/56 vs 19-civ shaft mining split', () => {
    const missing278 = civs.filter((c) => !hasStoneMining278(trees, c.en)).map((c) => c.en);
    const missing279 = civs.filter((c) => !hasShaftMining279(trees, c.en)).map((c) => c.en);
    expect(missing278).toEqual([]);
    expect(missing279).toHaveLength(19);
    expect(missing279).toContain('Bengalis');

    // 无采石加成的标准文明：Chinese（含 279）vs Bengalis（缺 279）
    const cn = computeFirstCastleStoneLedger(CORE, trees, 'Chinese', 82);
    expect(cn.needStone).toBe(450);
    expect(cn.noneSec).toBeCloseTo(264.58, 2);
    expect(cn.stoneMiningSec).toBeCloseTo(237.41, 2);
    expect(cn.wheelbarrowStoneSec).toBeCloseTo(221.44, 2);
    expect(cn.fullCastleNoShaftSec).toBeCloseTo(205.57, 2);
    expect(cn.fullCastleWithShaftSec).toBeCloseTo(181.94, 2);

    const bn = computeFirstCastleStoneLedger(CORE, trees, 'Bengalis', 82);
    expect(bn.hasShaftMining279).toBe(false);
    expect(bn.fullCastleNoShaftSec).toBeCloseTo(205.57, 2);
    expect(bn.fullCastleWithShaftSec).toBeNull();
  });

  it('locks P1-2 unified static oneWay.time vanilla baselines (zero drift) and Bengalis 18.33s', () => {
    const fRam3 = buildTargetFighter(ctx, CORE, resolveTargetSpec('ram-castle', 3));
    const fEle3 = buildTargetFighter(ctx, CORE, resolveTargetSpec('elephant', 3));
    const fRam4 = buildTargetFighter(ctx, CORE, resolveTargetSpec('ram-imp', 4));
    const fEle4 = buildTargetFighter(ctx, CORE, resolveTargetSpec('elephant', 4));

    expect(evaluateVanillaBaseline(ctx, CORE, 3, fRam3).timeSec).toBeCloseTo(295.8, 1);
    expect(evaluateVanillaBaseline(ctx, CORE, 3, fEle3).timeSec).toBeCloseTo(304.3, 1);
    expect(evaluateVanillaBaseline(ctx, CORE, 4, fRam4).timeSec).toBeCloseTo(457.3, 1);
    expect(evaluateVanillaBaseline(ctx, CORE, 4, fEle4).timeSec).toBeCloseTo(372.3, 1);

    // 跨时代手选目标（城堡弩手对重冲 / 帝王劲弩对轻冲）同样实时派生，白板零漂移
    const cmpCastleImpRam = buildFlankAntiRamComparisonModel({
      state: { tgt: 'ram-imp', bld: 1, dtier: 'p50' },
      age: 3, core: CORE, trees, evidenceByCiv: new Map(),
    });
    const italiansRow = cmpCastleImpRam.rows.find((r) => r.civEn === 'Italians')!;
    expect(italiansRow.cells.ttk?.kind).toBe('numeric');
    if (italiansRow.cells.ttk?.kind === 'numeric') {
      expect(italiansRow.cells.ttk.primary.deltaRaw).toBeCloseTo(0, 6);
    }

    // 城堡孟加拉 1738 对 1258 静态首发零时刻为 18.33s（绝不补一轮成 19.05s）
    const beng = evaluateAntiRamCombat(ctx, CORE, 'Bengalis', 3, 1738, 1759, fRam3);
    expect(beng.perVolleyFull).toBe(15);
    expect(beng.oneWayRes.hits).toBe(12);
    expect(beng.oneWayRes.time).toBeCloseTo(18.33, 2);
  });

  it('locks P1-3 Armenian composite bow 1800/1802 resistance on all 4 siege targets', () => {
    const targets = [
      resolveTargetSpec('ram-castle', 3),
      resolveTargetSpec('ram-imp', 4),
      resolveTargetSpec('elephant', 3),
      resolveTargetSpec('elephant', 4),
    ];
    for (const spec of targets) {
      const tf = buildTargetFighter(ctx, CORE, spec);
      for (const [age, uid] of [[3, 1800], [4, 1802]] as const) {
        const ev = evaluateAntiRamCombat(ctx, CORE, 'Armenians', age, uid, uid, tf);
        expect(ev.ignoreArmorResisted, `${uid} vs ${spec.uid}`).toBe(true);
        expect(ev.perVolleyFull, `${uid} vs ${spec.uid}`).toBe(1);
      }
    }
  });

  it('locks R2 P1-1 full combat tech selection (Gurjaras 835, Shu 1069+93, Bengalis sub-forms)', () => {
    const gurj = resolveUnitOrFormFromMap(CORE.unitById, 1743)!;
    const gurjTechs = resolveFullCombatTechIds(ctx, 'Gurjaras', 4, gurj.unit, gurj.owner);
    expect(gurjTechs.has(835)).toBe(true);
    const gurjProd = computeAntiRamProductionLedger(CORE, trees, 'Gurjaras', 4, 1743, 82, 1);
    expect(gurjProd.foodCost).toBe(49); // 原值 65 * 0.75 = 48.75，经 unitCost 取整为 49 粮

    const shu = resolveUnitOrFormFromMap(CORE.unitById, 492)!;
    const shuTechs = resolveFullCombatTechIds(ctx, 'Shu', 4, shu.unit, shu.owner);
    expect(shuTechs.has(1069)).toBe(true);
    expect(shuTechs.has(93)).toBe(true);

    const beng3 = resolveUnitOrFormFromMap(CORE.unitById, 1738)!;
    const beng3Techs = resolveFullCombatTechIds(ctx, 'Bengalis', 3, beng3.unit, beng3.owner);
    expect([...beng3Techs]).toEqual(expect.arrayContaining([67, 68, 833]));
    const beng4 = resolveUnitOrFormFromMap(CORE.unitById, 1740)!;
    const beng4Techs = resolveFullCombatTechIds(ctx, 'Bengalis', 4, beng4.unit, beng4.owner);
    expect([...beng4Techs]).toEqual(expect.arrayContaining([67, 68, 75, 833]));
  });

  it('locks P1-4 & R2 P1-2 all 11 representative imperial research costs', () => {
    const boh = computeImperialResearchLedger(CORE, trees, 'Bohemians');
    expect(boh.total).toBe(2000);
    expect(boh.bohemiansWithSeTotal).toBe(3100);

    expect(computeImperialResearchLedger(CORE, trees, 'Chinese').total).toBeCloseTo(5078.75, 2);
    expect(computeImperialResearchLedger(CORE, trees, 'Mongols').total).toBe(5500);
    expect(computeImperialResearchLedger(CORE, trees, 'Cumans').total).toBe(5675);
    expect(computeImperialResearchLedger(CORE, trees, 'Malians').total).toBe(3040);
    expect(computeImperialResearchLedger(CORE, trees, 'Varangians').total).toBe(4040);
    expect(computeImperialResearchLedger(CORE, trees, 'Saracens').total).toBe(3590);
    expect(computeImperialResearchLedger(CORE, trees, 'Franks').total).toBe(3440);
    expect(computeImperialResearchLedger(CORE, trees, 'Gurjaras').total).toBe(4040);

    const beng = computeImperialResearchLedger(CORE, trees, 'Bengalis');
    expect(beng.bengalisRangedTotal).toBe(5475);
    expect(beng.bengalisMeleeAddon).toBe(990);
    expect(beng.bengalisDualTotal).toBe(6465);
    expect(beng.bengalisEliteCost).toBe(1600);

    const shu = computeImperialResearchLedger(CORE, trees, 'Shu');
    expect(shu.total).toBeCloseTo(4981.25, 2);
    expect(shu.shuWithoutLineUpgradesTotal).toBe(4175);
  });

  it('locks P1-5 data-driven warnings (6 HC combos, Bohemians +40/+65/+25/+35, Mongols 25)', () => {
    expect(countLandSiegeArmorUnits(CORE)).toBe(25);

    // 帝王 C 栏 3 火枪手国打 1258 轻冲与 1746 攻城象（6 组合）
    const hcCivs = [
      ['Burgundians', 2.5, 1.875],
      ['Spanish', 2, 1.5],
      ['Teutons', 2, 1.5],
    ] as const;
    for (const tgt of ['ram-castle', 'elephant'] as const) {
      const spec = resolveTargetSpec(tgt, 4);
      const tf = buildTargetFighter(ctx, CORE, spec);
      for (const [civ, expFull, expAvg] of hcCivs) {
        const role = resolveCivAntiRamRole(CORE, trees, civ, 4);
        expect(role.combatUnitId).toBe(5);
        const combat = evaluateAntiRamCombat(ctx, CORE, civ, 4, 5, 5, tf);
        expect(combat.perVolleyFull, `${civ}:${tgt}`).toBeCloseTo(expFull, 4);
        expect(combat.perVolleyExpected, `${civ}:${tgt}`).toBeCloseTo(expAvg, 4);
        const warns = buildAntiRamWarnings({ core: CORE, ctx, civ, age: 4, role, combat, targetSpec: spec, targetFighter: tf });
        expect(warns.some((w) => w.text.includes('单兵每击仅 1 伤')), `${civ}:${tgt} must not hardcode 1 dmg`).toBe(false);
        expect(warns[0]!.text).toContain(String(expFull));
      }
    }
    // 同三国对重冲 548 保底 1 伤、期望 0.75
    const spec548 = resolveTargetSpec('ram-imp', 4);
    const tf548 = buildTargetFighter(ctx, CORE, spec548);
    for (const [civ] of hcCivs) {
      const combat = evaluateAntiRamCombat(ctx, CORE, civ, 4, 5, 5, tf548);
      expect(combat.perVolleyFull).toBe(1);
      expect(combat.perVolleyExpected).toBeCloseTo(0.75, 4);
    }

    // 波希米亚按目标动态预警 +40 / +65 / +25 / +35
    const bohRole3 = resolveCivAntiRamRole(CORE, trees, 'Bohemians', 3);
    const bohRole4 = resolveCivAntiRamRole(CORE, trees, 'Bohemians', 4);
    const bohChecks: readonly [3 | 4, 'ram-castle' | 'ram-imp' | 'elephant', number][] = [
      [3, 'ram-castle', 40],
      [4, 'ram-imp', 65],
      [3, 'elephant', 25],
      [4, 'elephant', 35],
    ];
    for (const [age, tgt, bonus] of bohChecks) {
      const role = age === 4 ? bohRole4 : bohRole3;
      const spec = resolveTargetSpec(tgt, age);
      const tf = buildTargetFighter(ctx, CORE, spec);
      const combat = evaluateAntiRamCombat(ctx, CORE, 'Bohemians', age, role.combatUnitId, role.trainUnitId, tf);
      expect(combat.targetSiegeBonusAgainstSelf).toBe(bonus);
      const warns = buildAntiRamWarnings({ core: CORE, ctx, civ: 'Bohemians', age, role, combat, targetSpec: spec, targetFighter: tf });
      expect(warns[0]!.text).toContain(`+${bonus}`);
    }
  });

  it('locks map tcToOwnGateTiles guard, 4-size reinforce times, 3-ram breach & synthetic window boundary', () => {
    const m4 = computeMapDefenseMetrics(CORE, trees, arenaModel('4v4'), '4v4', 'p50', 3);
    expect(m4.enemyWallTiles).toBeCloseTo(24.35, 2);
    expect(m4.tcToOwnGateP50).toBeCloseTo(17.26, 2);
    expect(m4.reinforceFastSec).toBeCloseTo(25.91, 2);
    expect(m4.reinforceSlowSec).toBeCloseTo(28.50, 2);
    expect(m4.reinforceGateFastSec).toBeCloseTo(28.61, 2);
    expect(m4.reinforceGateSlowSec).toBeCloseTo(31.47, 2);
    expect(m4.breachEmptySec).toBeCloseTo(20.0, 1);
    expect(m4.breachFullSec).toBeCloseTo(15.0, 1);
    expect(m4.impStoneWallSec).toBeCloseTo(10.0, 1);
    expect(m4.impFortWallSec).toBeCloseTo(15.0, 1);
    expect(m4.impCastleSec).toBeCloseTo(25.0, 1);
    expect(m4.windowStatus).toBe('breach-faster');

    const m3 = computeMapDefenseMetrics(CORE, trees, arenaModel('3v3'), '3v3', 'p50', 3);
    expect(m3.enemyWallTiles).toBeCloseTo(33.08, 2);
    expect(m3.reinforceFastSec).toBeCloseTo(33.04, 2);
    expect(m3.reinforceSlowSec).toBeCloseTo(36.35, 2);

    const m2 = computeMapDefenseMetrics(CORE, trees, arenaModel('2v2'), '2v2', 'p50', 3);
    expect(m2.enemyWallTiles).toBeCloseTo(47.86, 2);
    expect(m2.tcToOwnGateP50).toBeCloseTo(17.12, 2);
    expect(m2.reinforceFastSec).toBeCloseTo(42.74, 2);
    expect(m2.reinforceSlowSec).toBeCloseTo(47.01, 2);

    const m1 = computeMapDefenseMetrics(CORE, trees, arenaModel('1v1'), '1v1', 'p50', 3);
    expect(m1.enemyWallTiles).toBeCloseTo(46.39, 2);
    expect(m1.soloEmptyRamSec).toBeCloseTo(77.32, 2);
    expect(m1.soloFullRamSec).toBeCloseTo(51.54, 2);
    expect(m1.soloXbowSec).toBeCloseTo(48.32, 2);
    expect(m1.windowStatus).toBe('solo');

    // status !== 'known' 时返回 null 绝不填 0
    const brokenModel = structuredClone(arenaModel('4v4'));
    (brokenModel.distances.tcToOwnGateTiles as { status: string }).status = 'unknown';
    const mBroken = computeMapDefenseMetrics(CORE, trees, brokenModel, '4v4', 'p50', 3);
    expect(mBroken.tcToOwnGateP50).toBeNull();
    expect(mBroken.reinforceFastSec).toBeNull();

    // 合成输入测试落入 [满驻 15, 空车 20] 区间
    const edge = judgeDefenseWindow(15, 20, 17.5, '4v4');
    expect(edge.status).toBe('empty-only');
    expect(edge.verdict).toContain('不能承诺守住');
  });

  it('locks 56-civ partition A 6 / B 5 / C 45, 4-tier fallback, neutral rate col & #2726 static multi-proj values', () => {
    expect(civs).toHaveLength(56);
    const cols = { A: 0, B: 0, C: 0 };
    for (const c of civs) cols[classifyAntiRamColumn(c.en)] += 1;
    expect(cols).toEqual({ A: 6, B: 5, C: 45 });

    // C 栏 4 级回落计数：城 43/1/1，帝 23/15/3/4
    const cCivs = civs.filter((c) => classifyAntiRamColumn(c.en) === 'C');
    const c3Counts = new Map<number, number>();
    const c4Counts = new Map<number, number>();
    for (const c of cCivs) {
      const r3 = resolveCivAntiRamRole(CORE, trees, c.en, 3).combatUnitId;
      const r4 = resolveCivAntiRamRole(CORE, trees, c.en, 4).combatUnitId;
      c3Counts.set(r3, (c3Counts.get(r3) ?? 0) + 1);
      c4Counts.set(r4, (c4Counts.get(r4) ?? 0) + 1);
    }
    expect(Object.fromEntries(c3Counts)).toEqual({ 24: 43, 39: 1, 4: 1 });
    expect(Object.fromEntries(c4Counts)).toEqual({ 492: 23, 474: 15, 5: 3, 2701: 2, 24: 2 });
    for (const civ of ['Danes', 'Celts'] as const) {
      const role = resolveCivAntiRamRole(CORE, trees, civ, 4);
      expect([role.combatUnitId, role.mechShort], civ).toEqual([2701, '常规骑弩对照']);
      const prod = computeAntiRamProductionLedger(CORE, trees, civ, 4, role.trainUnitId, role.buildingId, 1);
      expect(prod.available, civ).toBe(true);
      expect(prod.perMinSingle, civ).toBeCloseTo(2.66, 2);
      expect(prod.totalVillagers, civ).toBe(16);
    }
    for (const civ of ['Burgundians', 'Spanish', 'Teutons'] as const) {
      expect(resolveCivAntiRamRole(CORE, trees, civ, 4).combatUnitId, civ).toBe(5);
    }

    // 撒克逊 1 座初始 TC（-5%）基准、告警与依据披露及深链透传 &stc=1（issue 2738）
    const sax3 = computeAntiRamProductionLedger(CORE, trees, 'Saxons', 3, 24, 87, 1);
    const sax4 = computeAntiRamProductionLedger(CORE, trees, 'Saxons', 4, 492, 87, 1);
    expect([sax3.woodCost, sax3.goldCost, sax3.totalVillagers]).toEqual([24, 43, 9]);
    expect([sax4.woodCost, sax4.goldCost, sax4.totalVillagers]).toEqual([24, 43, 12]);
    const fRam4 = buildTargetFighter(ctx, CORE, resolveTargetSpec('ram-imp', 4));
    const saxRole4 = resolveCivAntiRamRole(CORE, trees, 'Saxons', 4);
    const saxCombat4 = evaluateAntiRamCombat(ctx, CORE, 'Saxons', 4, saxRole4.combatUnitId, saxRole4.trainUnitId, fRam4);
    const saxWarns = buildAntiRamWarnings({
      core: CORE, ctx, civ: 'Saxons', age: 4, role: saxRole4, combat: saxCombat4,
      targetSpec: resolveTargetSpec('ram-imp', 4), targetFighter: fRam4,
    });
    expect(saxWarns.map((w) => [w.id, w.tone])).toEqual([
      ['warn-c-generic', 'danger'],
      ['warn-saxons-stc', 'warn'],
    ]);
    const cmpImp = buildFlankAntiRamComparisonModel({
      state: { tgt: 'ram-imp', bld: 1, dtier: 'p50' },
      age: 4, core: CORE, trees, evidenceByCiv: new Map(),
    });
    expect(cmpImp.rows.find((r) => r.civEn === 'Saxons')?.evidenceItems[0]?.dataBasis).toContain('0–4 座');
    const saxLink = buildStrategyProductionMultiLink(CORE, trees, 'Saxons', 4, [{ unit: 492, building: 87, count: 1 }], [], { saxonTcCastles: 1 });
    expect(saxLink.href).toContain('&stc=1');
    const saxDecoded = decodeProduction(saxLink.href!.split('?')[1]!);
    expect(saxDecoded.errors).toEqual([]);
    expect(saxDecoded.config.saxonTcCastles).toBe(1);

    // 比较表列 2 强制中性且恒按 1 座建筑（不随 bld=3 放大）
    const cmp1 = buildFlankAntiRamComparisonModel({
      state: { tgt: 'ram-castle', bld: 1, dtier: 'p50' },
      age: 3, core: CORE, trees, evidenceByCiv: new Map(),
    });
    const cmp3 = buildFlankAntiRamComparisonModel({
      state: { tgt: 'ram-castle', bld: 3, dtier: 'p50' },
      age: 3, core: CORE, trees, evidenceByCiv: new Map(),
    });
    expect(cmp1.rows).toHaveLength(56);
    expect(cmp1.columns[1]!.neutral).toBe(true);
    expect(cmp1.columns[1]!.direction).toBe('neutral');
    const b1 = cmp1.rows.find((r) => r.civEn === 'Bengalis')!.cells.rate;
    const b3 = cmp3.rows.find((r) => r.civEn === 'Bengalis')!.cells.rate;
    expect(b1?.kind === 'numeric' && b3?.kind === 'numeric' && b1.primary.rawValue === b3.primary.rawValue).toBe(true);

    // 4 条多弹丸线在 issue 2726 校准后的单源静态锁值
    const fRam3 = buildTargetFighter(ctx, CORE, resolveTargetSpec('ram-castle', 3));
    const cn3 = evaluateAntiRamCombat(ctx, CORE, 'Chinese', 3, 73, 73, fRam3);
    const cn4 = evaluateAntiRamCombat(ctx, CORE, 'Chinese', 4, 559, 559, fRam4);
    const cu3 = evaluateAntiRamCombat(ctx, CORE, 'Cumans', 3, 1231, 1231, fRam3);
    const cu4 = evaluateAntiRamCombat(ctx, CORE, 'Cumans', 4, 1233, 1233, fRam4);
    const bo3 = evaluateAntiRamCombat(ctx, CORE, 'Bohemians', 3, 1704, 1704, fRam3);
    const sh4 = evaluateAntiRamCombat(ctx, CORE, 'Shu', 4, 492, 492, fRam4);
    expect(cn3.oneWayRes.time).toBeCloseTo(54.02, 2);
    expect(cn4.oneWayRes.time).toBeCloseTo(174.19, 2);
    expect(cu3.oneWayRes.time).toBeCloseTo(55.52, 2);
    expect(cu4.oneWayRes.time).toBeCloseTo(169.85, 2);
    expect(bo3.oneWayRes.time).toBeCloseTo(37.95, 2);
    expect(sh4.oneWayRes.time).toBeCloseTo(347.22, 2);
  });

  it('round-trips private URL codec and rejects invalid, duplicate, and unknown keys', () => {
    const def = createDefaultFlankAntiRamState(3);
    expect(encodeFlankAntiRamQuery(def, 3)).toEqual({ tgt: undefined, bld: undefined, dtier: undefined });

    const custom = { tgt: 'elephant' as const, bld: 3 as const, dtier: 'p10' as const };
    const enc = encodeFlankAntiRamQuery(custom, 3);
    expect(enc).toEqual({ tgt: 'elephant', bld: '3', dtier: 'p10' });
    const parsed = parseFlankAntiRamQuery(new URLSearchParams('tgt=elephant&bld=3&dtier=p10'), 3);
    expect(parsed.invalidFields).toEqual([]);
    expect(parsed.state).toEqual(custom);

    const bad = parseFlankAntiRamQuery(new URLSearchParams('bld=9&tgt=bad&dtier=p10&dtier=p90&foo=1'), 3);
    expect(bad.invalidFields.map((f) => f.param)).toEqual(['tgt', 'bld', 'dtier', 'foo']);
    expect(bad.invalidFields.find((f) => f.param === 'bld')?.label).toBe('出兵建筑座数');
    expect(bad.invalidFields.find((f) => f.param === 'foo')?.reason).toBe('此专题不支持这项条件。');

    // 切时代时：手选冲象保留，匹配新朝默认则省略 tgt
    expect(patchFlankAntiRamAge(new URLSearchParams('tgt=elephant'), 4).nextSp.get('tgt')).toBe('elephant');
    expect(patchFlankAntiRamAge(new URLSearchParams('tgt=ram-imp'), 4).nextSp.has('tgt')).toBe(false);
  });

  it('closes R1 P1-1: Imperial HC production includes Chemistry 47, never emits fake zeros on unavailable lines', () => {
    for (const civ of ['Burgundians', 'Spanish', 'Teutons'] as const) {
      const techs = resolveAntiRamProductionTechs(CORE, trees, civ, 4, 5, 87);
      expect(techs, `${civ} techs`).toEqual([47, 315]);
      const prod = computeAntiRamProductionLedger(CORE, trees, civ, 4, 5, 87, 1);
      expect(prod.available, `${civ} available`).toBe(true);
      expect(prod.perMinSingle, `${civ} perMin`).toBeCloseTo(2.35, 2);
      expect(prod.trainSecSingle, `${civ} sec`).toBeCloseTo(25.56, 2);
      expect(prod.foodCost, `${civ} food`).toBe(45);
      expect(prod.goldCost, `${civ} gold`).toBe(50);
      expect(prod.totalVillagers, `${civ} vils`).toBe(11);
      expect(prod.noFoodCost, `${civ} noFoodCost`).toBe(false);
    }

    // 全部 56 国 × 两时代比较表单座产速均有效且 > 0
    for (const age of [3, 4] as const) {
      const cmp = buildFlankAntiRamComparisonModel({
        state: { tgt: age === 4 ? 'ram-imp' : 'ram-castle', bld: 1, dtier: 'p50' },
        age, core: CORE, trees, evidenceByCiv: new Map(),
      });
      for (const row of cmp.rows) {
        expect(row.cells.rate?.kind, `${row.civEn} age=${age}`).toBe('numeric');
        if (row.cells.rate?.kind === 'numeric') {
          expect(row.cells.rate.primary.rawValue, `${row.civEn} age=${age}`).toBeGreaterThan(0);
        }
      }
      if (age === 4) {
        for (const civ of ['Burgundians', 'Spanish', 'Teutons'] as const) {
          const row = cmp.rows.find((r) => r.civEn === civ)!;
          expect(row.cells.rate?.kind).toBe('numeric');
          if (row.cells.rate?.kind === 'numeric') {
            expect(row.cells.rate.primary.rawValue).toBeCloseTo(2.35, 2);
          }
        }
      }
    }

    // 缺行/时代不满足时显式标不可用，绝不伪装成 0 产能或“不耗粮”
    const invalidProd = computeAntiRamProductionLedger(CORE, trees, 'Spanish', 3, 5, 87, 1);
    expect(invalidProd.available).toBe(false);
    expect(invalidProd.unavailableReason).toBeTruthy();
    expect(invalidProd.noFoodCost).toBe(false);
  });

  it('closes R1 P1-2: full-tech evidence range matches combat.fighter.rng across all 56 civs x both ages', () => {
    for (const age of [3, 4] as const) {
      const tgt = age === 4 ? 'ram-imp' : 'ram-castle';
      const targetFighter = buildTargetFighter(ctx, CORE, resolveTargetSpec(tgt, age));
      const cmp = buildFlankAntiRamComparisonModel({
        state: { tgt, bld: 1, dtier: 'p50' },
        age, core: CORE, trees, evidenceByCiv: new Map(),
      });
      for (const row of cmp.rows) {
        const role = resolveCivAntiRamRole(CORE, trees, row.civEn, age);
        const combat = evaluateAntiRamCombat(ctx, CORE, row.civEn, age, role.combatUnitId, role.trainUnitId, targetFighter);
        const basis = row.evidenceItems[0]?.dataBasis ?? '';
        expect(basis, `${row.civEn} age=${age}`).toContain(`射程 ${combat.fighter.rng}`);
      }
      if (age === 4) {
        expect(cmp.rows.find((r) => r.civEn === 'Cumans')?.evidenceItems[0]?.dataBasis).toContain('射程 6');
        expect(cmp.rows.find((r) => r.civEn === 'Chinese')?.evidenceItems[0]?.dataBasis).toContain('射程 7');
        expect(cmp.rows.find((r) => r.civEn === 'Britons')?.evidenceItems[0]?.dataBasis).toContain('射程 11');
      }
    }
  });

  it('closes R1 P2-1: first castle stone deficit adapts per civ (Franks 353, Incas, Sicilians, Tupi)', () => {
    const fr = computeFirstCastleStoneLedger(CORE, trees, 'Franks', 82);
    expect(fr.castleStoneCost).toBe(553);
    expect(fr.needStone).toBe(353);
    expect(fr.stoneMiningSec).toBeCloseTo(186.2, 1);
    expect(fr.noneSec).toBeCloseTo(207.6, 1);

    const incas = computeFirstCastleStoneLedger(CORE, trees, 'Incas', 82);
    expect(incas.needStone).not.toBe(450);
    const sicilians = computeFirstCastleStoneLedger(CORE, trees, 'Sicilians', 82);
    expect(sicilians.needStone).not.toBe(450);
  });
});
