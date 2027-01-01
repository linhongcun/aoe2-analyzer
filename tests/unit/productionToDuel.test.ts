import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
// @ts-expect-error check-layers is a native Node ESM script without a d.ts declaration.
import { parseImports } from '../../scripts/check-layers.mjs';
import { civs } from '../../src/data';
import { CORE } from '../../src/data/core';
import { evaluateArmyCost } from '../../src/domain/armyCost';
import { militaryTechAge } from '../../src/domain/availabilityAge';
import {
  collectFieldMixedTechOptions,
  computeEraMixedCombatTechIds,
  type MixedTechOption,
} from '../../src/domain/mixedCombatTechs';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { MIXED_RULE } from '../../src/domain/mixedFight';
import { productionTechs, productionUnits } from '../../src/domain/productionCatalog';
import {
  buildArmyCostDuelHandoff,
  buildTrainTotalDuelHandoff,
  classifyProductionDuelUnitExclusion,
  mixedDataVersion,
} from '../../src/domain/productionToDuel';
import { AGE_ZH } from '../../src/domain/ratings';
import { TRAINING_UNLOCK_TECH_IDS } from '../../src/domain/trainingUnlocks';
import { evaluateTrainTotal } from '../../src/domain/trainTotal';
import { resolveMixedSide } from '../../src/features/duel/logic/mixedDuel';
import { DATA_SOURCES } from '../../src/shared/utils/dataInfo';
import { SIM_CTX as ctx } from './helpers/coreContext';

const DATA_VER = mixedDataVersion(DATA_SOURCES);
const prodCtx = { core: CORE, trees: ctx.trees };

function resolveLocalImport(fromFile: string, spec: string): string | null {
  if (!spec.startsWith('.')) return null;
  const base = resolve(dirname(fromFile), spec);
  for (const cand of [base, `${base}.ts`, `${base}.tsx`, `${base}.js`, `${base}/index.ts`, `${base}/index.tsx`]) {
    if (existsSync(cand) && statSync(cand).isFile()) return cand;
  }
  return null;
}

function collectRuntimeClosure(entry: string): string[] {
  const seen = new Set<string>();
  const queue = [resolve(entry)];
  while (queue.length > 0) {
    const file = queue.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    const src = readFileSync(file, 'utf8');
    const imports: { spec: string; dynamic?: boolean; typeOnly?: boolean }[] = parseImports(file, src);
    for (const imp of imports) {
      if (imp.dynamic || imp.typeOnly) continue;
      const target = resolveLocalImport(file, imp.spec);
      if (target && !seen.has(target)) queue.push(target);
    }
  }
  return [...seen].map((p) => p.replaceAll('\\', '/'));
}

describe('productionToDuel 纯域映射、双用途科技与零 sim2d/armyResearch 闭包（issue 2619）', () => {
  it('静态传递闭包不包含 sim2d、armyResearch、army_research 或 core.ts', () => {
    const closure = collectRuntimeClosure('src/domain/productionToDuel.ts');
    expect(closure.length).toBeGreaterThan(5);
    const forbidden = closure.filter(
      (f) => /\/sim2d\//.test(f) || /armyResearch|army_research/.test(f) || /\/src\/data\/core\.ts$/.test(f),
    );
    expect(forbidden).toEqual([]);
  });

  it('全 248 单位精确分区：1 免费召唤 + 7 无攻 + 5 自爆 + 1 村民 + 234 可参战', () => {
    let free = 0;
    let excludedVillager = 0;
    let noAtk = 0;
    let suicide = 0;
    let valid = 0;
    for (const u of CORE.units) {
      const reason = classifyProductionDuelUnitExclusion(u);
      if (!reason) valid++;
      else if (reason.includes('免费召唤')) free++;
      else if (reason.includes('生产带兵范围')) excludedVillager++;
      else if (reason.includes('没有普通攻击')) noAtk++;
      else suicide++;
    }
    expect([free, excludedVillager, noAtk, suicide, valid]).toEqual([1, 1, 7, 5, 234]);
  });

  it('train-total：2579 成对奇数交付、重复行合并、三项超限同时阻断、121..200 快速解析提示', () => {
    const tupiPair = evaluateTrainTotal(prodCtx, { civ: 'Tupi', age: 4, ageRaw: null, techs: [], rows: [{ unit: 2579, qty: '3' }, { unit: 2579, qty: '2' }] });
    const hPair = buildTrainTotalDuelHandoff({
      ctx, units: CORE.units, unitById: CORE.unitById, techById: CORE.techById,
      civ: 'Tupi', age: 4, selectedTechIds: [], lines: tupiPair.lines, dataVersion: DATA_VER,
    });
    expect(hPair.enabled).toBe(true);
    expect(hPair.rows).toEqual([expect.objectContaining({ unitId: 2579, qty: 6, mergedLines: 2, pairAdjusted: true })]);
    const decoded = decodeMixedDuel(new URLSearchParams(hPair.href!.split('?')[1]!));
    expect([decoded.bPending, decoded.input.rule, decoded.input.data, decoded.input.a.rows]).toEqual([true, MIXED_RULE, DATA_VER, [{ uid: '2579', qty: '6' }]]);

    // 4 种 + 单行 202 + 合计 205 同时报 3 条
    const overLines = [
      { unit: CORE.unitById[569]!, status: 'ok' as const, qtyValue: 202, deliveredQty: 202, trainCount: 1 },
      { unit: CORE.unitById[359]!, status: 'ok' as const, qtyValue: 1, deliveredQty: 1, trainCount: 1 },
      { unit: CORE.unitById[38]!, status: 'ok' as const, qtyValue: 1, deliveredQty: 1, trainCount: 1 },
      { unit: CORE.unitById[4]!, status: 'ok' as const, qtyValue: 1, deliveredQty: 1, trainCount: 1 },
    ];
    const hOver = buildTrainTotalDuelHandoff({
      ctx, units: CORE.units, unitById: CORE.unitById, techById: CORE.techById,
      civ: 'Franks', age: 4, selectedTechIds: [], lines: overLines, dataVersion: DATA_VER,
    });
    expect(hOver.enabled).toBe(false);
    expect(hOver.href).toBeNull();
    expect(hOver.errors).toHaveLength(3);

    const hFast = buildTrainTotalDuelHandoff({
      ctx, units: CORE.units, unitById: CORE.unitById, techById: CORE.techById,
      civ: 'Franks', age: 4, selectedTechIds: [],
      lines: [{ unit: CORE.unitById[569]!, status: 'ok', qtyValue: 150, deliveredQty: 150, trainCount: 1 }],
      dataVersion: DATA_VER,
    });
    expect(hFast.enabled).toBe(true);
    expect(hFast.fastAnalyticHint).toBe(true);
  });

  it('army-cost P1-1：保留双用途战斗研究（47/52/464/924/75），剥离纯形态与纯解锁并区分空科技态', () => {
    const runArmy = (civ: string, unitIds: number[], done: string[], targets: string[]) => {
      const evaluated = evaluateArmyCost(prodCtx, {
        civ, age: '4', done, targets,
        rows: unitIds.map((unit) => ({ unit, qty: '10' })),
      });
      return buildArmyCostDuelHandoff({
        ctx, unitById: CORE.unitById, techById: CORE.techById,
        civ, age: 4, lines: evaluated.training.lines, ledger: evaluated.ledger, dataVersion: DATA_VER,
      });
    };

    // 正例（planned & done）：1800+47、492+47、1948+52、1103+464、1803+924、569+75
    expect(runArmy('Armenians', [1800], [], ['t:47']).techIds).toContain(47);
    expect(runArmy('Armenians', [1800], ['t:47'], []).techIds).toContain(47);
    expect(runArmy('Britons', [492], [], ['t:47']).techIds).toContain(47);
    expect(runArmy('Chinese', [1948], [], ['t:52']).techIds).toContain(52);
    expect(runArmy('Byzantines', [1103], [], ['t:464']).techIds).toContain(464);
    expect(runArmy('Georgians', [1803], [], ['t:924']).techIds).toContain(924);
    expect(runArmy('Franks', [569], [], ['t:75']).techIds).toEqual(expect.arrayContaining([67, 68, 75]));

    // 负例：纯形态（569 265/209）与纯解锁（5+47、759+16、886+483）
    const frBare = runArmy('Franks', [569], ['t:265', 't:209'], []);
    expect([frBare.techIds, frBare.emptyTechState]).toEqual([[], 'unselected']);
    expect(runArmy('Turks', [5], ['t:47'], []).techIds).toEqual([]);
    expect(runArmy('Goths', [759], ['t:16'], []).techIds).toEqual([]);
    expect(runArmy('Huns', [886], ['t:483'], []).techIds).toEqual([]);

    // 共编：5+4 同编保留 47（对弓兵有效）
    expect(runArmy('Britons', [5, 4], [], ['t:47']).techIds).toContain(47);

    // 所选战斗科技均不适用 → filtered-empty
    const frMismatch = runArmy('Franks', [569], ['t:199'], []);
    expect([frMismatch.techIds, frMismatch.emptyTechState]).toEqual([[], 'filtered-empty']);

    // 空数量行点名具体兵种；禁用条（201 / 仅僧侣）均包含研究与升级费边界说明（issue 2619 P2-4）
    const hPending = buildTrainTotalDuelHandoff({
      ctx, units: CORE.units, unitById: CORE.unitById, techById: CORE.techById,
      civ: 'Franks', age: 4, selectedTechIds: [],
      lines: [
        { unit: CORE.unitById[569]!, status: 'ok', qtyValue: 13, deliveredQty: 13, trainCount: 1 },
        { unit: CORE.unitById[359]!, status: 'pending', qtyValue: null, deliveredQty: null, trainCount: 1 },
      ],
      dataVersion: DATA_VER,
    });
    expect(hPending.warnings.some((w) => w.includes('长戟兵'))).toBe(true);

    const hOver201 = buildArmyCostDuelHandoff({
      ctx, unitById: CORE.unitById, techById: CORE.techById,
      civ: 'Franks', age: 4,
      lines: [{ unit: CORE.unitById[569]!, status: 'ok', qtyValue: 201, deliveredQty: 201, trainCount: 1 }],
      ledger: [], dataVersion: DATA_VER,
    });
    expect(hOver201.enabled).toBe(false);
    expect(hOver201.notes).toContain('一次性研究与升级费不折算为兵力。');

    const hMonkOnly = buildArmyCostDuelHandoff({
      ctx, unitById: CORE.unitById, techById: CORE.techById,
      civ: 'Franks', age: 4,
      lines: [{ unit: CORE.unitById[125]!, status: 'ok', qtyValue: 5, deliveredQty: 5, trainCount: 1 }],
      ledger: [], dataVersion: DATA_VER,
    });
    expect(hMonkOnly.enabled).toBe(false);
    expect(hMonkOnly.notes).toContain('一次性研究与升级费不折算为兵力。');
  });
});

const COST_LEAK_IDS = new Set([373, 835, 625, 488, 1380, 514, 782, 1496]);

function noteFor(age: number, suffix = ''): string {
  return `训练总价不含战斗科技，已按${AGE_ZH[age] ?? `${age} 时代`}满战斗科技预填${suffix}，未带入经济采集条件，进入 PK 后可调整。`;
}

function handoffOne(civ: string, age: number, unitId: number, selectedTechIds: number[] = [], invalidTechIds: number[] = []) {
  const unit = CORE.unitById[unitId] ?? null;
  const line = unit
    ? { unit, status: 'ok' as const, qtyValue: 10, deliveredQty: 10, trainCount: 1 }
    : {
        unit: { id: unitId, zh: String(unitId), en: String(unitId) } as (typeof CORE.units)[number],
        status: 'ok' as const,
        qtyValue: 10,
        deliveredQty: 10,
        trainCount: 1,
      };
  return buildTrainTotalDuelHandoff({
    ctx,
    units: CORE.units,
    unitById: CORE.unitById,
    techById: CORE.techById,
    civ,
    age,
    selectedTechIds,
    invalidTechIds,
    lines: [line],
    dataVersion: DATA_VER,
  });
}

describe('productionToDuel 训练总价费用与造船匠偷注清零及四态文案（issue 2774）', () => {
  it('全 56 国 4 时代 OFF 清零 314（无解锁）/ 338（含解锁）组费用与造船匠偷注且不误伤 689/1404', () => {
    const expectedLeaks = [
      { unlock: false, offCount: 4014, leaks: 314, shipwright: 254, bt689: 11, bt1404: 17 },
      { unlock: true, offCount: 4121, leaks: 338, shipwright: 277, bt689: 11, bt1404: 19 },
    ] as const;

    for (const exp of expectedLeaks) {
      let offCount = 0;
      let oldLeaks = 0;
      let oldShipwright = 0;
      let newLeaks = 0;
      let bt689 = 0;
      let bt1404 = 0;
      for (const c of civs) {
        for (const age of [1, 2, 3, 4] as const) {
          const pTechs = productionTechs(prodCtx, { civ: c.en, age });
          const unlockTechs = exp.unlock ? [...TRAINING_UNLOCK_TECH_IDS].filter((id) => pTechs.some((t) => t.id === id)) : [];
          const units = productionUnits(prodCtx, { civ: c.en, age, techs: unlockTechs, walk: 0, farm: 0, rows: [] });
          for (const u of units) {
            const h = buildTrainTotalDuelHandoff({
              ctx,
              units: CORE.units,
              unitById: CORE.unitById,
              techById: CORE.techById,
              civ: c.en,
              age,
              selectedTechIds: [],
              lines: [{ unit: u, status: 'ok', qtyValue: u.trainLimit && u.trainLimit > 0 ? u.trainLimit : 10, deliveredQty: u.trainLimit && u.trainLimit > 0 ? u.trainLimit : 10, trainCount: 1 }],
              dataVersion: DATA_VER,
            });
            if (!h.enabled) continue;
            offCount += 1;
            const oldIds = computeEraMixedCombatTechIds({
              ctx,
              units: CORE.units,
              unitById: CORE.unitById,
              civ: c.en,
              age,
              unitIds: [u.id],
            });
            for (const id of oldIds) {
              if (COST_LEAK_IDS.has(id)) oldLeaks += 1;
              if (id === 373) oldShipwright += 1;
            }
            for (const id of h.techIds) {
              if (COST_LEAK_IDS.has(id) || id === 924) newLeaks += 1;
              if (id === 689) bt689 += 1;
              if (id === 1404) bt1404 += 1;
            }
            const expectedIds = oldIds.filter((id) => !COST_LEAK_IDS.has(id));
            expect(h.techIds, `${exp.unlock}-${c.en}-A${age}-${u.id}`).toEqual(expectedIds);
            expect(h.notes[0]).toBe(noteFor(age));
          }
        }
      }
      expect([offCount, oldLeaks, oldShipwright, newLeaks, bt689, bt1404]).toEqual([
        exp.offCount,
        exp.leaks,
        exp.shipwright,
        0,
        exp.bt689,
        exp.bt1404,
      ]);
    }
  }, 15_000);

  it('7 项纯费用独科、造船匠 373 与人口独科 924 满足 OFF/ON 对照，马来 473 实价切换 500/200 与 700/0', () => {
    const cases: readonly { civ: string; uid: number; tid: number; suffix: string }[] = [
      { civ: 'Aztecs', uid: 539, tid: 373, suffix: '（含本页已选费用科技）' },
      { civ: 'Spanish', uid: 442, tid: 373, suffix: '（含本页已选费用科技）' },
      { civ: 'Gurjaras', uid: 1741, tid: 835, suffix: '（含本页已选费用科技）' },
      { civ: 'Malay', uid: 473, tid: 625, suffix: '（含本页已选费用科技）' },
      { civ: 'Persians', uid: 4, tid: 488, suffix: '（含本页已选费用科技）' },
      { civ: 'Mapuche', uid: 2566, tid: 1380, suffix: '（含本页已选费用科技）' },
      { civ: 'Magyars', uid: 869, tid: 514, suffix: '（含本页已选费用科技）' },
      { civ: 'Poles', uid: 38, tid: 782, suffix: '（含本页已选费用科技）' },
      { civ: 'Franks', uid: 2700, tid: 1496, suffix: '（含本页已选费用科技）' },
      { civ: 'Georgians', uid: 1803, tid: 924, suffix: '（含本页已选人口科技）' },
    ];
    for (const c of cases) {
      const hOff = handoffOne(c.civ, 4, c.uid, []);
      expect(hOff.techIds, `${c.civ}-${c.uid}-${c.tid}-off`).not.toContain(c.tid);
      expect(hOff.notes[0]).toBe(noteFor(4));

      const hOn = handoffOne(c.civ, 4, c.uid, [c.tid]);
      expect(hOn.techIds, `${c.civ}-${c.uid}-${c.tid}-on`).toContain(c.tid);
      expect(hOn.warnings).toEqual([]);
      expect(hOn.notes[0]).toBe(noteFor(4, c.suffix));
    }

    const ttOff = evaluateTrainTotal(prodCtx, { civ: 'Malay', age: 4, ageRaw: null, techs: [], rows: [{ unit: 473, qty: '10' }] });
    const ttOn = evaluateTrainTotal(prodCtx, { civ: 'Malay', age: 4, ageRaw: null, techs: [625], rows: [{ unit: 473, qty: '10' }] });
    expect(ttOff.total).toEqual({ Food: 500, Gold: 200 });
    expect(ttOn.total).toEqual({ Food: 700 });

    const hOff = buildTrainTotalDuelHandoff({
      ctx, units: CORE.units, unitById: CORE.unitById, techById: CORE.techById,
      civ: 'Malay', age: 4, selectedTechIds: [], lines: ttOff.lines, dataVersion: DATA_VER,
    });
    const hOn = buildTrainTotalDuelHandoff({
      ctx, units: CORE.units, unitById: CORE.unitById, techById: CORE.techById,
      civ: 'Malay', age: 4, selectedTechIds: [625], lines: ttOn.lines, dataVersion: DATA_VER,
    });
    const sideOff = resolveMixedSide(ctx, CORE, decodeMixedDuel(new URLSearchParams(hOff.href!.split('?')[1]!)).input.a, 'a');
    const sideOn = resolveMixedSide(ctx, CORE, decodeMixedDuel(new URLSearchParams(hOn.href!.split('?')[1]!)).input.a, 'a');
    expect(sideOff.rows[0]!.resolved!.F.cost).toEqual({ Food: 50, Gold: 20 });
    expect(sideOn.rows[0]!.resolved!.F.cost).toEqual({ Food: 70, Gold: 0 });
  });

  it('4 组空壳独科 ON 正例无误告警、无虚假后缀且马来步弓手追加 473 维持 70 食 0 金', () => {
    const shells = [
      { civ: 'Bengalis', uid: 492, tid: 834 },
      { civ: 'Malay', uid: 4, tid: 625 },
      { civ: 'Georgians', uid: 359, tid: 924 },
      { civ: 'Goths', uid: 759, tid: 16 },
    ] as const;
    for (const s of shells) {
      const h = handoffOne(s.civ, 4, s.uid, [s.tid, s.tid]);
      expect(h.techIds.filter((id) => id === s.tid), `${s.civ}-${s.uid}-${s.tid}`).toEqual([s.tid]);
      expect(h.warnings).toEqual([]);
      expect(h.notes[0]).toBe(noteFor(4));
      const dec = decodeMixedDuel(new URLSearchParams(h.href!.split('?')[1]!));
      expect(dec.input.a.techs).toContain(String(s.tid));
      const side = resolveMixedSide(ctx, CORE, dec.input.a, 'a');
      expect(side.errors).toEqual([]);
    }

    const malayHandoff = handoffOne('Malay', 4, 4, [625]);
    const dec = decodeMixedDuel(new URLSearchParams(malayHandoff.href!.split('?')[1]!));
    const appended = resolveMixedSide(
      ctx,
      CORE,
      { ...dec.input.a, rows: [...dec.input.a.rows, { uid: '473', qty: '10' }] },
      'a',
    );
    expect(appended.errors).toEqual([]);
    expect(appended.rows[1]!.resolved!.F.cost).toEqual({ Food: 70, Gold: 0 });
  });

  it('拦截缺候选、超时代与 invalidTechIds，并对 1738 次形态统一 resolveUnitOrForm', () => {
    const missingCases = [
      { civ: 'Malay', age: 4, uid: 473, tid: 373 },
      { civ: 'Turks', age: 4, uid: 5, tid: 47 },
      { civ: 'Malay', age: 3, uid: 77, tid: 625 },
    ] as const;
    for (const mc of missingCases) {
      const h = handoffOne(mc.civ, mc.age, mc.uid, [mc.tid]);
      expect(h.techIds).not.toContain(mc.tid);
      expect(h.warnings).toEqual([`未带入${CORE.techById[mc.tid]?.zh ?? mc.tid}，所选兵种在单位 PK 中不可用该科技。`]);
      expect(h.notes[0]).toBe(noteFor(mc.age));
      const dec = decodeMixedDuel(new URLSearchParams(h.href!.split('?')[1]!));
      expect(dec.input.a.techs).not.toContain(String(mc.tid));
    }

    const hInvalid = handoffOne('Malay', 4, 473, [625], [625]);
    expect(hInvalid.techIds).not.toContain(625);
    expect(hInvalid.warnings).toEqual([]);
    expect(hInvalid.notes[0]).toBe(noteFor(4));

    // 次形态 1738（战车近战）经 resolveUnitOrForm 解析后候选集合完整且零缺候选误告警
    const cand1738 = collectFieldMixedTechOptions({
      ctx,
      civ: 'Bengalis',
      age: 4,
      rows: [{ unit: CORE.unitById[1759], owner: CORE.unitById[1759] }],
    });
    expect(cand1738.size).toBeGreaterThan(0);
    const hSub = buildTrainTotalDuelHandoff({
      ctx,
      units: CORE.units,
      unitById: CORE.unitById,
      techById: CORE.techById,
      civ: 'Bengalis',
      age: 4,
      selectedTechIds: [834],
      lines: [{ unit: { ...CORE.unitById[1759]!, id: 1738, zh: '战车（近战）' }, status: 'ok', qtyValue: 5, deliveredQty: 5, trainCount: 1 }],
      dataVersion: DATA_VER,
    });
    expect(hSub.enabled).toBe(true);
    expect(hSub.techIds).toContain(834);
    expect(hSub.warnings).toEqual([]);
    expect(militaryTechAge('Bengalis', 834, CORE.techById[834]!.age)).toBeLessThanOrEqual(4);
  });

  it('合成双效 cost+atk 未勾选时保留，合成同时选费用与人口科技输出第 4 态文案', async () => {
    vi.resetModules();
    const realMixed = await import('../../src/domain/mixedCombatTechs');
    const realSim = await import('../../src/domain/simulator');
    const synthTech = { ...CORE.techById[625]!, id: 999901, zh: '合成双效科技' };
    const synthPop = { ...CORE.techById[924]!, id: 999902, zh: '合成人口科技' };

    vi.doMock('../../src/domain/mixedCombatTechs', () => ({
      ...realMixed,
      collectFieldMixedTechOptions: (args: Parameters<typeof realMixed.collectFieldMixedTechOptions>[0]) => {
        const map = realMixed.collectFieldMixedTechOptions(args);
        const dual: MixedTechOption = { t: synthTech, numeric: true, cost: true, rows: [0] };
        const pop: MixedTechOption = { t: synthPop, numeric: false, cost: false, popSpace: true, rows: [0] };
        map.set(synthTech.id, dual);
        map.set(synthPop.id, pop);
        return map;
      },
    }));
    vi.doMock('../../src/domain/simulator', () => ({
      ...realSim,
      simTechs: (c: Parameters<typeof realSim.simTechs>[0], u: Parameters<typeof realSim.simTechs>[1], civ: string) => [
        ...realSim.simTechs(c, u, civ),
        { t: synthTech, ef: [{ s: 'atk', op: 'add', v: 2 }] },
      ],
    }));

    try {
      const mod = await import('../../src/domain/productionToDuel');
      const unit = CORE.unitById[473]!;
      const hOff = mod.buildTrainTotalDuelHandoff({
        ctx, units: CORE.units, unitById: CORE.unitById, techById: { ...CORE.techById, [synthTech.id]: synthTech, [synthPop.id]: synthPop },
        civ: 'Malay', age: 4, selectedTechIds: [],
        lines: [{ unit, status: 'ok', qtyValue: 10, deliveredQty: 10, trainCount: 1 }],
        dataVersion: DATA_VER,
      });
      expect(hOff.techIds).toContain(synthTech.id);
      expect(hOff.techIds).not.toContain(synthPop.id);
      expect(hOff.notes[0]).toBe(noteFor(4));

      const hBoth = mod.buildTrainTotalDuelHandoff({
        ctx, units: CORE.units, unitById: CORE.unitById, techById: { ...CORE.techById, [synthTech.id]: synthTech, [synthPop.id]: synthPop },
        civ: 'Malay', age: 4, selectedTechIds: [synthTech.id, synthPop.id],
        lines: [{ unit, status: 'ok', qtyValue: 10, deliveredQty: 10, trainCount: 1 }],
        dataVersion: DATA_VER,
      });
      expect(hBoth.techIds).toEqual(expect.arrayContaining([synthTech.id, synthPop.id]));
      expect(hBoth.notes[0]).toBe(noteFor(4, '（含本页已选费用与人口科技）'));
    } finally {
      vi.doUnmock('../../src/domain/mixedCombatTechs');
      vi.doUnmock('../../src/domain/simulator');
      vi.resetModules();
    }
  });
});
