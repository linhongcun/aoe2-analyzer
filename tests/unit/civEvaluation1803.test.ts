import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { evaluateEconomyAxis, GENERIC_GATHER_NO_GOLD_7, MINING_GATHER_TECH_IDS } from '../../src/domain/civEvaluationEco';
import {
  ALL_LAND_SLICES,
  landSliceKey,
  type CivEvalContext,
  type CivEvaluationData,
  type EconomyAxisEvidence,
  type LandEvalSliceKey,
} from '../../src/domain/civEvaluationTypes';
import { civEvaluationDestForSlice, loadCivEvalContext } from '../../scripts/civ_evaluation_lib';

const ctx = loadCivEvalContext();
const pinned = Object.fromEntries(
  ALL_LAND_SLICES.map((s) => [landSliceKey(s.age, s.goldState), JSON.parse(readFileSync(civEvaluationDestForSlice(s), 'utf8')) as CivEvaluationData]),
) as Record<LandEvalSliceKey, CivEvaluationData>;

const factorText = (eco: EconomyAxisEvidence) => eco.factors.join(' ');
const ecoProjection = (eco: EconomyAxisEvidence) => ({
  score: eco.score,
  gatherTotal: eco.gatherTotal,
  factors: eco.factors,
  gaps: eco.gaps,
});

function max2PtDensity(values: readonly number[]): number {
  let maxCount = 0;
  for (let lo = 0; lo <= 80; lo++) {
    const a = lo / 10;
    const b = (lo + 20) / 10;
    const count = values.filter((v) => v >= a - 1e-9 && v <= b + 1e-9).length;
    if (count > maxCount) maxCount = count;
  }
  return maxCount / values.length;
}

function cloneCtx(): CivEvalContext {
  return structuredClone(ctx) as CivEvalContext;
}

describe('Issue 1803 economy calibration: F2 same-age full-tech baseline', () => {
  it('帝王满金/缺金证据卡仅列活跃资源的同代满科技净正速率差，缺科文明零反向误标', () => {
    const armeniansFull = factorText(pinned.a4_full.civs.Armennians?.axes.economy ?? pinned.a4_full.civs.Armenians!.axes.economy);
    expect(armeniansFull).toContain('同代满科技净采集速率：伐木 +2.8%、采金 +9.1%');
    expect(armeniansFull).not.toMatch(/\+14%|\+11%|\+5%|采石 \+/);

    const armeniansNone = factorText(pinned.a4_none.civs.Armenians!.axes.economy);
    expect(armeniansNone).toContain('同代满科技净采集速率：伐木 +2.8%');
    expect(armeniansNone).not.toContain('采金');
    expect(armeniansNone).not.toContain('采石');

    expect(factorText(pinned.a4_full.civs.Celts!.axes.economy)).toContain('同代满科技净采集速率：伐木 +3.8%');
    expect(factorText(pinned.a4_full.civs.Celts!.axes.economy)).not.toContain('+15%');
    expect(factorText(pinned.a4_none.civs.Celts!.axes.economy)).toContain('同代满科技净采集速率：伐木 +3.8%');

    expect(factorText(pinned.a4_full.civs.Romans!.axes.economy)).toContain('同代满科技净采集速率：农田 +5.0%、采金 +4.3%');
    expect(factorText(pinned.a4_none.civs.Romans!.axes.economy)).toContain('同代满科技净采集速率：农田 +5.0%');
    expect(factorText(pinned.a4_none.civs.Romans!.axes.economy)).not.toContain('采金');

    expect(factorText(pinned.a4_full.civs.Berbers!.axes.economy)).toContain('同代满科技净采集速率：采金 +1.3%、采石 +1.2%');
    expect(factorText(pinned.a4_none.civs.Berbers!.axes.economy)).not.toContain('同代满科技净采集速率');

    for (const key of Object.keys(pinned) as LandEvalSliceKey[]) {
      expect(factorText(pinned[key].civs.Georgians!.axes.economy), key).not.toContain('同代满科技净采集速率');
    }
  });

  it('契丹牧场适配的通用采集科技分母在满金与缺金分别精确收口', () => {
    expect(pinned.a2_full.civs.Khitans!.axes.economy.gatherTotal).toBe(4);
    expect(pinned.a3_full.civs.Khitans!.axes.economy.gatherTotal).toBe(8);
    expect(pinned.a4_full.civs.Khitans!.axes.economy.gatherTotal).toBe(9);
    expect(pinned.a2_none.civs.Khitans!.axes.economy.gatherTotal).toBe(2);
    expect(pinned.a3_none.civs.Khitans!.axes.economy.gatherTotal).toBe(4);
    expect(pinned.a4_none.civs.Khitans!.axes.economy.gatherTotal).toBe(5);
    expect(GENERIC_GATHER_NO_GOLD_7).toEqual([13, 14, 202, 203, 213, 221, 249]);
    expect([...MINING_GATHER_TECH_IDS].sort((a, b) => a - b)).toEqual([55, 182, 278, 279]);
  });
});

describe('Issue 1803 economy calibration: no-gold counterfactual mining invariance', () => {
  it('删除四项金石采集科技目录后满金响应变化而缺金 56 国 score/gatherTotal/factors/gaps 严格零漂移', () => {
    const beforeFull = evaluateEconomyAxis(ctx, 4, 'full');
    const beforeNone = evaluateEconomyAxis(ctx, 4, 'none');
    const mut = cloneCtx();
    for (const id of MINING_GATHER_TECH_IDS) delete mut.core.techById[id];
    const afterFull = evaluateEconomyAxis(mut, 4, 'full');
    const afterNone = evaluateEconomyAxis(mut, 4, 'none');

    const fullChanged = ctx.civs.filter((c) => ecoProjection(afterFull[c.en]!).score !== ecoProjection(beforeFull[c.en]!).score).length;
    expect(fullChanged).toBeGreaterThan(0);
    expect(afterFull.Bohemians!.score).not.toBe(beforeFull.Bohemians!.score);
    for (const c of ctx.civs) {
      expect(ecoProjection(afterNone[c.en]!), c.en).toEqual(ecoProjection(beforeNone[c.en]!));
    }
  });

  it('剥离大干道采金、马里存金与西班牙一次性返金后满金响应变化而缺金 56 国严格零漂移', () => {
    const beforeFull = evaluateEconomyAxis(ctx, 4, 'full');
    const beforeNone = evaluateEconomyAxis(ctx, 4, 'none');
    const mut = cloneCtx();
    const eco = mut.eco as unknown as {
      civEcoTechs?: Record<string, { effects?: { target?: string }[] }>;
      civEco: Record<string, { effects: readonly { kind: string; res?: number | string }[] }[]>;
    };
    const grandTrunk = eco.civEcoTechs?.['506'];
    if (grandTrunk?.effects) grandTrunk.effects = grandTrunk.effects.filter((e) => e.target !== 'task:gold');
    eco.civEco.Malians = (eco.civEco.Malians ?? []).filter((r) => !r.effects.some((e) => e.kind === 'res' && e.res === 276));
    eco.civEco.Spanish = (eco.civEco.Spanish ?? []).filter((r) => !r.effects.some((e) => e.kind === 'res' && e.res === 269));
    const afterFull = evaluateEconomyAxis(mut, 4, 'full');
    const afterNone = evaluateEconomyAxis(mut, 4, 'none');

    expect(afterFull.Hindustanis!.score).not.toBe(beforeFull.Hindustanis!.score);
    expect(afterFull.Malians!.score).not.toBe(beforeFull.Malians!.score);
    expect(afterFull.Spanish!.score).not.toBe(beforeFull.Spanish!.score);
    for (const c of ctx.civs) {
      expect(ecoProjection(afterNone[c.en]!), c.en).toEqual(ecoProjection(beforeNone[c.en]!));
    }
  });
});

describe('Issue 1803 economy calibration: no-gold stripping and finite gold streams', () => {
  it('波希米亚免费金石科技、印度斯坦采金/商队旅馆、纯金折扣与西班牙返金在缺金精确剥离', () => {
    const bohemians = pinned.a4_none.civs.Bohemians!.axes.economy;
    expect(pinned.a4_none.civs.Bohemians!.deltas![6]).toBe(-4.8);
    expect(factorText(bohemians)).not.toContain('金矿开采');
    expect(factorText(bohemians)).not.toContain('钻井采金法');
    expect(factorText(bohemians)).not.toContain('石矿开采');
    expect(factorText(bohemians)).not.toContain('钻井采石法');
    expect(factorText(bohemians)).toContain('村民移速 +15%');
    expect(factorText(bohemians)).toContain('建筑木材固定折价');

    const hindustanis = pinned.a4_none.civs.Hindustanis!.axes.economy;
    expect(factorText(hindustanis)).not.toContain('大干道');
    expect(factorText(hindustanis)).not.toContain('商队旅馆');
    expect(hindustanis.nonTradeGold?.marketFee).toContain('10%');
    expect(hindustanis.nonTradeGold?.relicIncome).toContain('×1.10');

    expect(factorText(pinned.a4_none.civs.Portuguese!.axes.economy)).not.toContain('所有单位的黄金费用 -20%');
    expect(factorText(pinned.a4_none.civs.Romans!.axes.economy)).not.toContain('蝎式弩黄金费用 -50%');

    const poles = pinned.a4_none.civs.Poles!.axes.economy;
    expect(factorText(poles)).not.toContain('采石额外返还黄金');
    expect(poles.nonTradeGold?.passiveGold).toContain('有限金流（依赖地图残存石矿，石矿耗尽后归零）');
    expect(poles.nonTradeGold?.passiveGold).toContain('低于无限金流');

    const spanish = pinned.a4_none.civs.Spanish!.axes.economy;
    expect(factorText(spanish)).not.toContain('研究科技返还一次性黄金');
    expect(spanish.nonTradeGold?.passiveGold).toContain('一次性上限');
    expect(spanish.nonTradeGold?.passiveGold).toContain('不按无限持续金流计入缺金经济分');
  });
});

describe('Issue 1803 economy calibration: mule cart and free relic single ownership', () => {
  it('骡车不由 F5 造价折扣重复计分且亚美尼亚/格鲁吉亚各自文案隔离', () => {
    for (const key of Object.keys(pinned) as LandEvalSliceKey[]) {
      const armeniansText = factorText(pinned[key].civs.Armenians!.axes.economy);
      expect(armeniansText, key).not.toContain('造价折扣：骡车费用');
      expect(
        pinned[key].civs.Armenians!.axes.economy.factors.filter((x) => x.includes('骡车')),
        key,
      ).toHaveLength(1);
      expect(armeniansText, key).toContain('特色经济建筑「骡车」（移动资源点，造价 −25%）');

      const georgiansText = factorText(pinned[key].civs.Georgians!.axes.economy);
      expect(georgiansText, key).toContain('特色经济建筑「骡车」（移动资源点，开局获赠骡车）');
      if (key.startsWith('a3') || key.startsWith('a4')) expect(georgiansText, key).toContain('强化教堂周围村民采集效率光环');
      expect(georgiansText, key).not.toContain('造价 −25%');
    }
  });

  it('亚美尼亚免费圣物满金仅入 F6 因子、缺金仅在非贸易金流单列', () => {
    expect(factorText(pinned.a4_full.civs.Armenians!.axes.economy)).toContain('首座强化教堂免费赠送圣物');
    const none = pinned.a4_none.civs.Armenians!.axes.economy;
    expect(factorText(none)).not.toContain('免费赠送圣物');
    expect(none.nonTradeGold?.relicIncome).toContain('首座强化教堂免费获赠 1 枚圣物');
  });
});

describe('Issue 1803 economy calibration: Mahayana transparency and Aznauri isolation', () => {
  it('大乘佛教仅帝王时代数据驱动入模，封建/城堡精确零泄漏且禁用后得分回落', () => {
    const source = readFileSync('src/domain/civEvaluationEco.ts', 'utf8');
    expect(source).not.toContain("c.en === 'Bengalis'");

    for (const key of ['a2_full', 'a2_none', 'a3_full', 'a3_none'] as const) {
      const eco = pinned[key].civs.Bengalis!.axes.economy;
      expect(factorText(eco), key).not.toContain('大乘佛教');
      expect(eco.unmodeled.join(' '), key).not.toContain('大乘佛教');
    }

    for (const key of ['a4_full', 'a4_none'] as const) {
      const eco = pinned[key].civs.Bengalis!.axes.economy;
      expect(eco.factors.length, key).toBeLessThanOrEqual(6);
      expect(factorText(eco), key).toContain('大乘佛教：村民与僧侣人口占用 −10%（帝王已研前提 800木650金，200 人口约释放 11–13 人口空间）');
      expect(eco.unmodeled.length, key).toBeLessThanOrEqual(3);
      expect(eco.unmodeled[0], key).toContain('未实测客户端小数人口取整与实战兵农配比');
    }

    const mut = cloneCtx();
    const mahayana = mut.core.techs.find((t) => t.id === 834);
    if (mahayana) mahayana.age = 99;
    if (mut.core.techById[834]) mut.core.techById[834]!.age = 99;
    const fullBefore = evaluateEconomyAxis(ctx, 4, 'full').Bengalis!.score;
    const noneBefore = evaluateEconomyAxis(ctx, 4, 'none').Bengalis!.score;
    const fullAfter = evaluateEconomyAxis(mut, 4, 'full').Bengalis!.score;
    const noneAfter = evaluateEconomyAxis(mut, 4, 'none').Bengalis!.score;
    expect(fullBefore).toBe(8.6);
    expect(noneBefore).toBe(9.1);
    expect(fullAfter).toBe(7.0);
    expect(noneAfter).toBe(6.7);
    expect(noneBefore - noneAfter).toBeGreaterThan(fullBefore - fullAfter);
  });

  it('阿兹瑙里骑兵人口减免严格隔离在经济轴之外', () => {
    for (const key of Object.keys(pinned) as LandEvalSliceKey[]) {
      const eco = pinned[key].civs.Georgians!.axes.economy;
      expect(factorText(eco), key).not.toContain('阿兹瑙里');
      expect(factorText(eco), key).not.toContain('924');
      expect(eco.unmodeled.join(' '), key).not.toContain('阿兹瑙里');
      expect(eco.unmodeled.join(' '), key).not.toContain('924');
    }
  });
});

describe('Issue 1803 economy calibration: benchmark scores and six-slice distribution health', () => {
  it('11 国帝王满金/缺金核心标杆精确锁定', () => {
    const expected: Record<string, [number, number]> = {
      Armenians: [4.1, 1.5],
      Bengalis: [8.6, 9.1],
      Khmer: [7.2, 7.2],
      Burgundians: [9.5, 9.6],
      Hindustanis: [9.0, 7.1],
      Chinese: [9.5, 8.5],
      Bohemians: [9.1, 4.3],
      Poles: [6.2, 5.5],
      Vietnamese: [4.8, 7.5],
      Portuguese: [7.5, 8.4],
      Georgians: [3.5, 3.1],
    };
    for (const [civ, [full, none]] of Object.entries(expected)) {
      expect(pinned.a4_full.civs[civ]!.axes.economy.score, `${civ} full`).toBe(full);
      expect(pinned.a4_none.civs[civ]!.axes.economy.score, `${civ} none`).toBe(none);
    }
    expect(pinned.a4_none.civs.Bengalis!.axes.economy.score).toBeGreaterThan(pinned.a4_none.civs.Armenians!.axes.economy.score);
    expect(pinned.a4_none.civs.Khmer!.axes.economy.score).toBeGreaterThan(pinned.a4_none.civs.Armenians!.axes.economy.score);
    const magyarsDelta = pinned.a4_none.civs.Magyars!.deltas![6]!;
    expect(magyarsDelta).toBeLessThanOrEqual(0);
    for (const civ of ['Portuguese', 'Vietnamese', 'Saracens', 'Burgundians']) {
      expect(pinned.a4_none.civs[civ]!.deltas![6]!, civ).toBeGreaterThan(magyarsDelta + 0.4);
    }
  });

  it('6 切片均 56 国、0 NaN、冠亚差不超过 0.8、2 分密度低于 80% 且 1176 组 deltas 精确', () => {
    let deltaSlotCount = 0;
    for (const key of Object.keys(pinned) as LandEvalSliceKey[]) {
      const slice = pinned[key];
      expect(Object.keys(slice.civs), key).toHaveLength(56);
      const values = Object.values(slice.civs).map((entry) => entry.axes.economy.score);
      expect(values.every(Number.isFinite), key).toBe(true);
      const sorted = [...values].sort((a, b) => b - a);
      expect(sorted[0]! - sorted[1]!, key).toBeLessThanOrEqual(0.8);
      expect(max2PtDensity(values), key).toBeLessThan(0.8);
      for (const entry of Object.values(slice.civs)) {
        for (const score of entry.scores) expect(Number.isFinite(score), key).toBe(true);
      }
    }
    for (const age of [2, 3, 4] as const) {
      const full = pinned[landSliceKey(age, 'full')];
      const none = pinned[landSliceKey(age, 'none')];
      for (const [civ, entry] of Object.entries(none.civs)) {
        for (let i = 0; i < 7; i++) {
          const delta = entry.deltas![i];
          deltaSlotCount++;
          if (delta === null) continue;
          const expected = Math.round((entry.scores[i]! - full.civs[civ]!.scores[i]!) * 10) / 10;
          expect(delta, `${age} ${civ} ${i}`).toBe(Object.is(expected, -0) ? 0 : expected);
        }
      }
    }
    expect(deltaSlotCount).toBe(1176);
  });
});
