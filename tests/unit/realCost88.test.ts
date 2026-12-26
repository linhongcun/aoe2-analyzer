import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import eco from '../../data/game/eco.json';
import { civs } from '../../src/data';
import { CORE } from '../../src/data/core';
import { discountedCost, priceAge } from '../../src/domain/costDiscount';
import {
  countForTime,
  DEFAULT_MIN,
  DEFAULT_VILS,
  defaultGatherEcoTechIds,
  fmtClock,
  gatherBonusIdx,
  gatherModel,
  gatherUnsupportedSources,
  realCost,
} from '../../src/domain/realCost';
import { RealCostBlock, uncountedText } from '../../src/shared/ui/RealCost';

type Eff = { kind: string; attr?: string; target?: string; op?: string; v?: number };
const E = eco as unknown as {
  villager: { speed: number; tasks: Record<string, { workRate: number; carry: number }> };
  ecoTechs: Record<string, { effects: Eff[] }>;
  ecoTechDisabledCivs: Record<string, string[]>;
  civEco: Record<string, { tech?: number; effects: Eff[] }[]>;
};
const val = (tech: number, target: string, attr: string, civ?: string) => {
  const effs = civ ? E.civEco[civ]!.find((r) => r.tech === tech)!.effects : E.ecoTechs[String(tech)]!.effects;
  return effs.find((e) => e.target === target && e.attr === attr)!.v!;
};
const T = E.villager.tasks;
const carry3 = T.gold!.carry * val(213, 'class:4', 'carry') * val(249, 'class:4', 'carry');
const speed3 = E.villager.speed * val(213, 'class:4', 'speed') * val(249, 'class:4', 'speed');
const eff = (wr: number, carry: number, speed: number) => carry / (carry / wr + 6 / speed);
const gold3 = eff(T.gold!.workRate * val(55, 'task:gold', 'workRate') * val(182, 'task:gold', 'workRate'), carry3, speed3);
const wood3wr = T.wood!.workRate * val(202, 'task:wood', 'workRate') * val(203, 'task:wood', 'workRate');
const wood3 = eff(wood3wr, carry3, speed3);
const wood4 = eff(wood3wr * val(221, 'task:wood', 'workRate'), carry3, speed3);
const farm = T.farm!.workRate;

const LABEL_REASON: Record<string, string> = { 波兰庄园农田加成: '大庄园替代磨坊，未建模' };
const UNCOUNTED_CASES = [
  ['Khitans', '牧场取代农田', '按农田算，未建模'],
  ['Poles', '石矿工不仅能产生石料，还能产生黄金', '石矿工兼产黄金，未建模'],
  ['Shu', '伐木工不仅能产生木材，还能产生食物', '伐木兼产食物，未建模'],
  ['Khmer', '农民不需要磨坊或城镇中心就可以存放食物', '农田步距为 0 格，未套用免回仓'],
] as const;
const UNCOUNTED_CIVS = UNCOUNTED_CASES.map(([civ]) => civ);

const timeOf = (uid: number, cost: Record<string, number>, civ: string, age = 3) => {
  const d = discountedCost({ id: uid, cost }, civ, priceAge(3, age));
  return { d, rc: realCost(d.cost, gatherModel(age, civ)) };
};
const renderBlock = (civ: string, age: number, unitId = 38) =>
  renderToStaticMarkup(
    createElement(RealCostBlock, {
      k: 'a', civ, civZh: civs.find((c) => c.en === civ)?.zh ?? civ, age,
      d: discountedCost(CORE.unitById[unitId]!, civ, age), vils: DEFAULT_VILS, min: DEFAULT_MIN,
    }),
  );

describe('真实费用 / 等采集时间：采集速率、Kent 手算表与文明加成来源', () => {
  it('通用/柏柏尔/土耳其/马里/罗马/斯拉夫速率、单价用时、fmtClock 与 Kent 6 行手算表', () => {
    const [g3, g4] = [gatherModel(3), gatherModel(4)];
    expect([g3.rate.gold, g3.rate.wood, g4.rate.wood, g3.rate.farm, g4.rate.gold]).toEqual([
      expect.closeTo(gold3, 6), expect.closeTo(wood3, 6), expect.closeTo(wood4, 6), farm, expect.closeTo(gold3, 6),
    ]);
    const ber = gatherModel(3, 'Berbers');
    const tur = gatherModel(3, 'Turks');
    const mal = gatherModel(3, 'Malians');
    expect([ber.applied.map((x) => x.label), tur.applied.map((x) => x.label), mal.applied.map((x) => x.label), mal.unsupported]).toEqual([
      ['村民移速 +10%'], ['采金 +25%'], ['采金交存 +10%'], [],
    ]);
    expect(mal.rate.gold).toBeCloseTo(g3.rate.gold * 1.1, 6);
    expect([g3.rate.gold, g3.rate.wood, g4.rate.wood, ber.rate.gold, tur.rate.gold]).toEqual([
      expect.closeTo(0.4319, 4), expect.closeTo(0.47481, 4), expect.closeTo(0.51434, 4), expect.closeTo(0.43749, 4), expect.closeTo(0.52154, 4),
    ]);
    expect([gatherModel(3, 'Romans').applied.map((x) => x.label), gatherModel(3, 'Slavs').applied.map((x) => x.label)]).toEqual([
      ['村民采集速度 +5%'], ['农田采集 +15%'],
    ]);

    const kentRows: readonly [number, Record<string, number>, string, number, number, number, Record<string, number>?][] = [
      [38, { Food: 60, Gold: 75 }, 'Franks', 3, 286.86, 20],
      [329, { Food: 55, Gold: 60 }, 'Berbers', 3, 205.25, 29, { Food: 47, Gold: 51 }],
      [125, { Gold: 100 }, '', 3, 231.54, 25],
      [38, { Food: 60, Gold: 75 }, 'Turks', 3, 257.01, 23],
      [38, { Food: 60, Gold: 75 }, 'Malians', 3, 271.09, 22],
      [492, { Wood: 25, Gold: 45 }, '', 4, 152.8, 39],
    ];
    for (const [uid, cost, civ, age, sec, cnt, disc] of kentRows) {
      const { d, rc } = timeOf(uid, cost, civ, age);
      if (disc) expect(d.cost).toEqual(disc);
      expect(Math.abs(rc.total - sec)).toBeLessThanOrEqual(0.5);
      expect(countForTime(rc.total, 10, 10)).toBe(cnt);
    }
    const { rc: knightRc } = timeOf(38, { Food: 60, Gold: 75 }, 'Franks');
    expect([countForTime(knightRc.total, 5, 10), countForTime(knightRc.total, 10, 5)]).toEqual([Math.floor(3000 / knightRc.total), Math.floor(3000 / knightRc.total)]);
    expect([59.4, 59.5, 173.65, 3599.5, 3600, 3725].map(fmtClock)).toEqual(['0:59', '0:59', '2:53', '59:59', '1:00:00', '1:02:05']);
  });

  it('文明加成来源展示、未计入原因归纳与紧凑悬停文本', () => {
    for (const [civ, re] of [
      ['Romans', /^Villagers gather/], ['Slavs', /^Farmers work/], ['Celts', /^Lumberjacks work/],
      ['Koreans', /^Stone miners work/], ['Turks', /^Gold miners work/], ['Berbers', /^Villagers move/],
    ] as const) {
      const data = civs.find((c) => c.en === civ)!;
      const src = data.bon[data.bonEn.findIndex((t) => re.test(t))];
      for (const age of [1, 2, 3, 4]) {
        const g = gatherModel(age, civ);
        expect([g.applied.length, g.applied[0]!.source]).toEqual([1, src]);
        expect(renderBlock(civ, age)).toContain(`已计入：${data.zh} ${g.applied[0]!.label}（来源：aoe2techtree 文明描述：${src}）`);
      }
    }
    expect(renderBlock('', 3)).not.toContain('data-t="rc-applied"');

    for (const [civ, source, reason] of UNCOUNTED_CASES) {
      const data = civs.find((c) => c.en === civ)!;
      expect(data.bon).toContain(source);
      for (const age of [1, 2, 3, 4]) {
        const g = gatherModel(age, civ);
        expect([g.applied, g.rate]).toEqual([[], gatherModel(age, '', { techIds: defaultGatherEcoTechIds(age, civ) }).rate]);
        for (const a of g.unsupported) expect(uncountedText(civ, data.zh, a.label)).toBe(`未计入：${data.zh} ${a.label}（${LABEL_REASON[a.label] ?? reason}）`);
      }
    }
    expect(gatherUnsupportedSources(4, 'Poles').map((s) => s.key)).toEqual(['res:237', 'res:238', 'res:239', 'res:241']);
    expect(uncountedText('Unknown', '未知文明', '采集加成')).toBe('未计入：未知文明 采集加成（数据读不准，按通用速度算）');
    for (const civ of UNCOUNTED_CIVS) {
      const data = civs.find((c) => c.en === civ)!;
      const unit = CORE.units.find((u) => u.civs.includes(civ))!;
      const html = renderBlock(civ, 4, unit.id);
      const rows = [...html.matchAll(/data-t="rc-unsupported">.*?<span title="([^"]*)">([^<]*)<\/span>/g)];
      const exp = gatherModel(4, civ).unsupported.map((a) => uncountedText(civ, data.zh, a.label));
      expect([rows.map((r) => r[1]), rows.map((r) => r[2]), html.includes('来源：aoe2techtree 文明描述')]).toEqual([exp, exp, false]);
    }
  });

  it('亚美尼亚正式建模、波希米亚/丹麦/契丹门控与全站 56 文明零漂移', () => {
    expect([gatherBonusIdx('Armenians'), gatherModel(1, 'Armenians').applied, gatherModel(1, 'Armenians').unsupported]).toEqual([[1], [], []]);
    expect(gatherModel(2, 'Armenians').applied.map((a) => a.label)).toEqual(['伐木 +7%', '采金 +5%', '采石 +5%']);
    for (const age of [3, 4]) {
      const g = gatherModel(age, 'Armenians');
      expect([g.unsupported, g.applied.map((a) => a.label)]).toEqual([[], ['伐木 +14%', '采金 +11%', '采石 +5%']]);
    }
    expect(renderBlock('Armenians', 4, 4)).toContain('已计入：亚美尼亚 伐木 +14%（来源：aoe2techtree 文明描述：骡车科技效率 +40%）');
    expect([
      gatherModel(4, 'Armenians', { techIds: new Set([221, 279]) }).applied,
      gatherModel(2, 'Armenians', { techIds: new Set([202]) }).applied.map((a) => a.label),
      gatherModel(3, 'Armenians', { techIds: new Set([202, 203]) }).applied.map((a) => a.label),
    ]).toEqual([[], ['伐木 +7%'], ['伐木 +14%']]);

    expect([
      gatherModel(3, 'Bohemians', { techIds: new Set([202]) }).unsupported,
      gatherModel(3, 'Bohemians', { techIds: new Set([252]) }).applied.map((x) => x.label),
      gatherModel(3, 'Bohemians', { techIds: new Set([252]) }).unsupported,
      gatherModel(2, 'Bohemians').unsupported,
      gatherModel(4, 'Bohemians').unsupported,
    ]).toEqual([[], ['村民移速 +15%'], [], [], []]);

    // 高棉 farm=1 免回仓 30.21/min vs farm=0 守通用 31.80/min；丹麦/阿兹特克/玛雅/西西里/葡萄牙对齐
    expect(gatherModel(4, 'Khmer', { farmTiles: 1, techIds: new Set() }).rate.farm * 60).toBeCloseTo(30.21, 2);
    expect(gatherModel(4, 'Khmer', { farmTiles: 0, techIds: new Set() }).rate.farm * 60).toBeCloseTo(31.8, 2);
    expect(gatherModel(4, 'Khmer', { farmTiles: 1 }).unsupported).toEqual([]);
    expect(gatherModel(4, 'Khmer', { farmTiles: 0 }).unsupported.map((x) => x.label)).toEqual(['农田采集 −5%']);
    expect(gatherModel(4, 'Aztecs', { techIds: new Set(), walkTiles: 3, farmTiles: 1 }).applied.map((x) => x.label)).toEqual(['村民携带量 +3']);
    expect(gatherModel(4, 'Danes', { techIds: new Set(), walkTiles: 3, farmTiles: 1 }).rate.farm * 60).toBeCloseTo(29.49, 2);
    expect(gatherModel(4, 'Mayans', { techIds: new Set(), walkTiles: 3, farmTiles: 1 }).applied).toHaveLength(1);
    expect(gatherModel(4, 'Mayans', { techIds: new Set(), walkTiles: 3, farmTiles: 1 }).rate.farm * 60).toBeCloseTo(26.37, 2);
    expect(gatherUnsupportedSources(4, 'Sicilians')).toEqual([]);
    expect(gatherUnsupportedSources(4, 'Portuguese')).toEqual([]);

    for (const age of [1, 2, 3, 4]) {
      expect(gatherUnsupportedSources(age, 'Danes')).toEqual([]);
      expect(gatherUnsupportedSources(age, 'Khitans')).toEqual([{ key: 'civ:pasture', label: '牧场取代农田', techs: [], fromTree: false, bonusIdx: 0 }]);
      expect(civs.filter((c) => gatherUnsupportedSources(age, c.en).some((s) => s.key === 'civ:pasture')).map((c) => c.en)).toEqual(['Khitans']);
      for (const civ of ['Mapuche', 'Varangians'] as const) expect(gatherUnsupportedSources(age, civ)).toEqual([]);
    }
    expect([E.ecoTechDisabledCivs['13'], E.ecoTechDisabledCivs['14']]).toEqual([['Khitans'], ['Khitans']]);

    const dedup = (rows: readonly { label: string; techs: number[] }[]) => {
      const out: { label: string; techs: number[] }[] = [];
      const seen = new Map<string, { label: string; techs: number[] }>();
      for (const item of rows) {
        const prev = seen.get(item.label);
        if (prev) {
          for (const tid of item.techs) if (!prev.techs.includes(tid)) prev.techs.push(tid);
        } else {
          const l = { label: item.label, techs: [...item.techs] };
          seen.set(item.label, l);
          out.push(l);
        }
      }
      return out;
    };
    for (const c of civs) {
      for (const age of [1, 2, 3, 4]) {
        const def = gatherModel(age, c.en);
        const exp = gatherModel(age, c.en, { techIds: new Set() });
        expect(dedup(gatherUnsupportedSources(age, c.en))).toEqual(def.unsupported);
        expect(dedup(gatherUnsupportedSources(age, c.en, { techIds: new Set() }))).toEqual(exp.unsupported);
        if (c.en !== 'Armenians' && c.en !== 'Bohemians') {
          expect([exp.applied, exp.unsupported], `${c.en}@${age}`).toEqual([def.applied, def.unsupported]);
        }
      }
    }
  });
});
