import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import a4FullJson from '../../data/game/civ_evaluation.json';
import a2FullJson from '../../data/game/civ_evaluation_a2_full.json';
import a2NoneJson from '../../data/game/civ_evaluation_a2_none.json';
import a3FullJson from '../../data/game/civ_evaluation_a3_full.json';
import a3NoneJson from '../../data/game/civ_evaluation_a3_none.json';
import a4NoneJson from '../../data/game/civ_evaluation_a4_none.json';
import navalA4Json from '../../data/game/civ_evaluation_naval_a4.json';
import { civs } from '../../src/data';
import { DAT } from '../../src/domain/datEffects';
import { buildLandRadarModel, buildRadarSeriesGeometry, radarAxisAngle } from '../../src/domain/compareRadar';
import { CompareEvaluationBoard } from '../../src/features/compare/components/CompareEvaluation';
import { CompareRubric } from '../../src/features/compare/components/CompareRubric';
import { buildLandRubric } from '../../src/domain/civEvaluationMeta';
import { computeNoneUnitPower, isNonFieldCombatTech, scoreMilitaryNoneBranch, tierFactor } from '../../src/domain/civEvaluationMilitaryMath';
import type { CivEvaluationData } from '../../src/domain/civEvaluationTypes';

const a2Full = a2FullJson as unknown as CivEvaluationData;
const a3Full = a3FullJson as unknown as CivEvaluationData;
const a4Full = a4FullJson as unknown as CivEvaluationData;
const a2None = a2NoneJson as unknown as CivEvaluationData;
const a3None = a3NoneJson as unknown as CivEvaluationData;
const a4None = a4NoneJson as unknown as CivEvaluationData;
const civ = (en: string) => {
  const found = civs.find((c) => c.en === en);
  if (!found) throw new Error(`missing civ ${en}`);
  return found;
};

describe('Issue 1804 tierFactor and Arson exclusion', () => {
  it('keeps Imperial none top trash tiers at full tier only in no-gold mode', () => {
    for (const id of [546, 6, 185, 24]) {
      expect(tierFactor('infantry', 4, { id, age: 3 }, 'none'), String(id)).toBe(1);
      expect(tierFactor('infantry', 4, { id, age: 3 }, 'full'), String(id)).toBe(0.55);
    }
    for (const id of [358, 448, 7, 93]) {
      expect(tierFactor('infantry', 4, { id, age: 2 }, 'none'), String(id)).toBe(0.25);
    }
    expect(tierFactor('siege', 4, { id: 6, age: 3 }, 'none')).toBe(0.2);
  });

  it('scans the full DE catalog and uniquely identifies Arson as generic non-field combat tech', () => {
    const hits = Object.values(DAT.techs)
      .filter((tech) => isNonFieldCombatTech(tech.id, 'infantry'))
      .map((tech) => tech.id);
    expect(hits).toEqual([602]);
    expect(isNonFieldCombatTech(602, 'siege')).toBe(false);
    for (const id of [377, 1452, 437, 215, 875, 199, 200, 201, 47, 435, 75, 1483]) {
      expect(isNonFieldCombatTech(id, 'infantry'), String(id)).toBe(false);
    }
    for (const civEn of ['Goths', 'Romans', 'Muisca']) {
      expect(a4None.civs[civEn]!.axes.infantry.gaps.join(' '), civEn).not.toContain('缺纵火');
    }
  });
});

describe('Issue 1804 no-gold power, score scale, and generated hard oracles', () => {
  it('uses infantry-only trash-war scaling and leaves other axes unchanged', () => {
    const row = { hp: 60, ma: 0, pa: 1, atk: 7, rof: 2, rng: 0, spd: 1, dps: 3.5, totalCost: 60 } as never;
    const inf = computeNoneUnitPower('infantry', 10, row, { 步兵: 4, 建筑: 8 });
    expect(computeNoneUnitPower('cavalry', 10, row, { 步兵: 4 })).toBe(10);
    expect(computeNoneUnitPower('ranged', 10, row, { 步兵: 4 })).toBe(10);
    expect(inf).toBeGreaterThan(10);
  });

  it('locks the widened no-gold branch formula and one-shot comp multiplier', () => {
    const params = {
      power: 10,
      origPower: 20,
      comp: 1,
      p95Full: 40,
      p05None: 2,
      p50None: 7,
      p95None: 15,
      noneTopPowers: [4, 7, 10, 15],
      fullTopPowers: [20, 40],
    };
    const score = scoreMilitaryNoneBranch(params)!;
    expect(score).toBeGreaterThan(1);
    expect(score).toBeLessThanOrEqual(9.6);
    const comp = scoreMilitaryNoneBranch({ ...params, comp: 0.55 });
    expect(comp!).toBeCloseTo((score * (0.62 + 0.38 * 0.55)) / (0.62 + 0.38), 6);
  });

  it('matches the twelve headline Imperial no-gold civilization benchmarks', () => {
    const expected: Record<string, [number, number, number]> = {
      Spanish: [6.6, 4.6, 5.8],
      Byzantines: [3.6, 6.2, 8.7],
      Goths: [3.9, 4.2, 8.2],
      Lithuanians: [8.1, 5.1, 5.6],
      Magyars: [9.6, 4.6, 2.6],
      Malay: [2, 4.6, 9.4],
      Persians: [6.6, 8.5, 2.5],
      Vietnamese: [3.7, 7.3, 4],
      Incas: [0, 9.2, 8.5],
      Bohemians: [2.7, 3.2, 6.3],
      Armenians: [3.7, 3.9, 5.8],
      Bengalis: [5.6, 4.2, 4],
    };
    for (const [en, scores] of Object.entries(expected)) expect(a4None.civs[en]!.scores.slice(0, 3), en).toEqual(scores);
    expect(a4None.civs.Dravidians!.scores[2]).toBe(8.3);
    expect(a4None.civs.Dravidians!.deltas![2]).toBe(0.3);
  });

  it('keeps exact ladder positions and scale density targets', () => {
    const score = (en: string, axis: 0 | 1 | 2) => a4None.civs[en]!.scores[axis]!;
    expect(score('Magyars', 0)).toBe(9.6);
    expect(score('Bulgarians', 0)).toBe(9.2);
    expect(score('Poles', 0)).toBe(8.7);
    expect(score('Lithuanians', 0)).toBe(8.1);
    expect(score('Bengalis', 0)).toBe(5.6);
    expect(score('Bohemians', 0)).toBe(2.7);
    expect(score('Malay', 0)).toBe(2);
    expect(score('Teutons', 0)).toBe(1.7);
    expect(score('Incas', 1)).toBe(9.2);
    expect(score('Tupi', 1)).toBe(9);
    expect(score('Persians', 1)).toBe(8.5);
    expect(score('Turks', 1)).toBe(1.5);
    expect(score('Malay', 2)).toBe(9.4);
    expect(score('Japanese', 2)).toBe(9);
    expect(score('Byzantines', 2)).toBe(8.7);
    expect(score('Goths', 2)).toBe(8.2);
    expect(score('Bengalis', 2)).toBe(4);
    for (const axis of [0, 1, 2] as const) {
      const vals = Object.values(a4None.civs)
        .map((entry) => entry.scores[axis]!)
        .filter((v) => v > 0);
      expect(vals.every(Number.isFinite)).toBe(true);
      let maxCount = 0;
      for (let start = 0; start <= 80; start++) {
        maxCount = Math.max(maxCount, vals.filter((v) => v >= start / 10 - 1e-9 && v <= (start + 20) / 10 + 1e-9).length);
      }
      expect(maxCount / vals.length, `axis ${axis}`).toBeLessThan(0.8);
    }
  });

  it('locks exact edge-positive sets across all 504 land military no-gold cells', () => {
    const positive = new Set([
      'a2:Byzantines:ranged',
      'a2:Byzantines:infantry',
      'a2:Dravidians:ranged',
      'a2:Incas:ranged',
      'a2:Incas:infantry',
      'a2:Koreans:infantry',
      'a2:Lithuanians:ranged',
      'a2:Mapuche:ranged',
      'a2:Mapuche:infantry',
      'a3:Aztecs:ranged',
      'a3:Berbers:cavalry',
      'a3:Bohemians:infantry',
      'a3:Bulgarians:cavalry',
      'a3:Byzantines:ranged',
      'a3:Byzantines:infantry',
      'a3:Goths:infantry',
      'a3:Gurjaras:cavalry',
      'a3:Incas:ranged',
      'a3:Incas:infantry',
      'a3:Koreans:infantry',
      'a3:Lithuanians:infantry',
      'a3:Malians:infantry',
      'a3:Mapuche:ranged',
      'a3:Mapuche:infantry',
      'a3:Mongols:cavalry',
      'a3:Muisca:ranged',
      'a3:Persians:ranged',
      'a3:Romans:infantry',
      'a3:Sicilians:cavalry',
      'a3:Tupi:ranged',
      'a3:Turks:cavalry',
      'a3:Varangians:cavalry',
      'a4:Aztecs:ranged',
      'a4:Berbers:cavalry',
      'a4:Bohemians:infantry',
      'a4:Bulgarians:cavalry',
      'a4:Byzantines:ranged',
      'a4:Byzantines:infantry',
      'a4:Dravidians:infantry',
      'a4:Goths:infantry',
      'a4:Gurjaras:cavalry',
      'a4:Incas:ranged',
      'a4:Incas:infantry',
      'a4:Italians:cavalry',
      'a4:Koreans:infantry',
      'a4:Lithuanians:infantry',
      'a4:Malay:infantry',
      'a4:Mapuche:ranged',
      'a4:Mapuche:infantry',
      'a4:Mongols:cavalry',
      'a4:Muisca:ranged',
      'a4:Persians:ranged',
      'a4:Poles:cavalry',
      'a4:Sicilians:ranged',
      'a4:Tupi:ranged',
      'a4:Turks:cavalry',
      'a4:Varangians:cavalry',
      'a4:Wu:cavalry',
    ]);
    let cells = 0;
    let positives = 0;
    for (const [slice, tag] of [
      [a2None, 'a2'],
      [a3None, 'a3'],
      [a4None, 'a4'],
    ] as const) {
      for (const [en, entry] of Object.entries(slice.civs)) {
        for (const [axis, index] of [
          ['cavalry', 0],
          ['ranged', 1],
          ['infantry', 2],
        ] as const) {
          cells++;
          if ((entry.deltas![index] ?? 0) > 0) {
            positives++;
            expect(positive.has(`${tag}:${en}:${axis}`), `${tag}:${en}:${axis}`).toBe(true);
          }
        }
      }
    }
    expect(cells).toBe(504);
    expect(positives).toBe(58);
  });

  it('keeps bottom-tier trash regression lanes pinned', () => {
    const rows: [string, 0 | 1, number, number][] = [
      ['Dravidians', 0, 2.2, 0],
      ['Koreans', 0, 2.1, 0],
      ['Shu', 0, 1.9, 0],
      ['Vikings', 0, 2, 0],
      ['Celts', 1, 1.8, 0],
      ['Franks', 1, 1.9, -0.6],
      ['Romans', 1, 2, 0],
      ['Slavs', 1, 2, 0],
      ['Teutons', 1, 2, -0.3],
    ];
    for (const [en, axis, score, delta] of rows) {
      expect(a4None.civs[en]!.scores[axis], en).toBe(score);
      expect(a4None.civs[en]!.deltas![axis], en).toBe(delta);
    }
    expect(a4None.civs.Tatars!.axes.infantry.score).toBe(2.1);
    expect(a4None.civs.Persians!.axes.infantry.score).toBe(2.5);
  });

  it('keeps fixed tuples, in-range values, and naval schema shape', () => {
    for (const data of [a4Full, a2None, a3None, a4None, navalA4Json as unknown as CivEvaluationData]) {
      expect(data.schemaVersion).toBe(1);
      for (const entry of Object.values(data.civs)) {
        expect(entry.scores).toHaveLength(data.axes.length);
        for (const score of entry.scores) {
          expect(Number.isFinite(score)).toBe(true);
          expect(score).toBeGreaterThanOrEqual(0);
          expect(score).toBeLessThanOrEqual(10);
        }
      }
    }
  });
});

describe('Issue 1804 obsolete early-unlock filtering', () => {
  it('matches the six-civilization matrix while preserving permanent bonuses', () => {
    const matrix: [string, keyof Pick<CivEvaluationData['civs'][string]['axes'], 'cavalry' | 'ranged' | 'infantry' | 'siege'>, string[]][] = [
      ['Armenians', 'infantry', ['可提前一个时代获得长矛兵系和民兵系升级 (武士除外)', '可提前一个时代获得长矛兵系和民兵系升级 (武士除外)', '']],
      ['Bohemians', 'ranged', ['', '在城堡时代可使用化学和火枪手', '']],
      ['Burgundians', 'cavalry', ['', '在城堡时代可升级为重装骑士', '']],
      ['Cumans', 'siege', ['在封建时代可使用攻城武器厂和攻城锤；在城堡时代可使用中型冲车', '在封建时代可使用攻城武器厂和攻城锤；在城堡时代可使用中型冲车', '']],
      ['Jurchens', 'siege', ['', '攻城工程技师在城堡时代可用', '']],
      ['Khitans', 'ranged', ['', '重装骑射手可在城堡时代升级，成本 -50%', '']],
    ];
    for (const [en, axis, needles] of matrix) {
      for (const [data, needle] of [
        [a2Full, needles[0]!],
        [a3Full, needles[1]!],
        [a4Full, needles[2]!],
      ] as const) {
        const text = data.civs[en]!.axes[axis].bonuses.join(' ');
        if (needle) expect(text, `${en} age${data.meta.slice.age}`).toContain(needle);
        else expect(text, `${en} age${data.meta.slice.age}`).not.toMatch(/提前一个时代|在(?:封建|城堡)时代(?:可用|可使用|可升级)|可在(?:封建|城堡)时代升级/);
      }
    }
    expect(a4Full.civs.Armenians!.axes.infantry.bonuses.join(' ')).toContain('独特科技「费雷特斯」');
    expect(a4Full.civs.Burgundians!.axes.cavalry.bonuses.join(' ')).toContain('马厩科技费用');
  });
});

describe('Issue 1804 dynamic radar model, geometry, and SSR copy', () => {
  it('projects measured 6/5/4-axis pairs and exact hidden or single-empty state', () => {
    const m6 = buildLandRadarModel({ a: civ('Bohemians'), b: civ('Spanish'), data: a4None });
    expect(m6.axisCount).toBe(6);
    expect(m6.axes).toEqual(['骑兵', '远程', '步兵', '僧侣', '防御', '经济']);
    expect(m6.hiddenAxes.map((x) => x.zh)).toEqual(['攻城']);
    expect(m6.emptySideBadges[3]).toEqual({ side: 1, text: 'B 无免金' });
    expect(m6.singleEmptyB).toEqual(['僧侣']);
    const m5 = buildLandRadarModel({ a: civ('Bengalis'), b: civ('Armenians'), data: a4None });
    expect(m5.axisCount).toBe(5);
    expect(m5.hiddenAxes.map((x) => x.zh)).toEqual(['攻城', '僧侣']);
    expect(m5.emptySideBadges.every((x) => x === null)).toBe(true);
    const m4 = buildLandRadarModel({ a: civ('Aztecs'), b: civ('Mayans'), data: a4None });
    expect(m4.axisCount).toBe(4);
    expect(m4.axes).toEqual(['远程', '步兵', '防御', '经济']);
  });

  it('is fully symmetric under A/B swap', () => {
    const forward = buildLandRadarModel({ a: civ('Bohemians'), b: civ('Spanish'), data: a4None });
    const reverse = buildLandRadarModel({ a: civ('Spanish'), b: civ('Bohemians'), data: a4None });
    expect(reverse.axes).toEqual(forward.axes);
    expect(reverse.series[0].values).toEqual(forward.series[1].values);
    expect(reverse.series[1].values).toEqual(forward.series[0].values);
    expect(reverse.emptySideBadges.map((x) => x?.side ?? null)).toEqual(
      forward.emptySideBadges.map((x) => (x ? (x.side === 0 ? 1 : x.side === 1 ? 0 : -1) : null)),
    );
  });

  it('keeps full-gold fixed seven-axis pass-through', () => {
    const m = buildLandRadarModel({ a: civ('Bohemians'), b: civ('Spanish'), data: a4Full });
    expect(m.isDynamic).toBe(false);
    expect(m.axisCount).toBe(7);
    expect(m.series[0].values).toEqual(a4Full.civs.Bohemians!.scores);
    expect(m.series[0].values.every((x) => typeof x === 'number')).toBe(true);
    expect(m.showVertexDots).toBe(false);
    expect(m.ariaLabel).toBe('帝王时代 · 黄金充足 陆战 7 轴客观能力模型指数雷达，不是胜率或精确战力');
  });

  it('computes simple non-self-intersecting geometry with dashed only across empty axes', () => {
    expect(radarAxisAngle(0, 6)).toBeCloseTo(-Math.PI / 2);
    const g = buildRadarSeriesGeometry([1, null, 4, 5, null, 6], 6, 220, 220, 146);
    expect(g.dots.map((p) => p.axisIndex)).toEqual([0, 2, 3, 5]);
    expect(g.solidEdges.map(([a, b]) => [a.axisIndex, b.axisIndex])).toEqual([
      [2, 3],
      [5, 0],
    ]);
    expect(g.dashedBridges.map(([a, b]) => [a.axisIndex, b.axisIndex])).toEqual([
      [0, 2],
      [3, 5],
    ]);
    expect(buildRadarSeriesGeometry([null, null, null, null], 4, 220, 220, 146).fillPoints).toEqual([]);
    expect(buildRadarSeriesGeometry([3, null, null, null], 4, 220, 220, 146).dots).toHaveLength(1);
    const two = buildRadarSeriesGeometry([3, null, 4, null], 4, 220, 220, 146);
    expect(two.dashedBridges).toHaveLength(1);
    expect(two.fillPoints).toEqual([]);
  });

  it('synthesizes the fixed seven-axis fallback below three active axes', () => {
    const clone = JSON.parse(JSON.stringify(a4None)) as CivEvaluationData;
    for (const en of ['Bohemians', 'Spanish']) {
      const entry = clone.civs[en]!;
      for (const key of ['cavalry', 'ranged', 'infantry', 'siege', 'monk'] as const) entry.axes[key].status = 'none';
    }
    const m = buildLandRadarModel({ a: civ('Bohemians'), b: civ('Spanish'), data: clone });
    expect(m.isFallback7).toBe(true);
    expect(m.axisCount).toBe(7);
    expect(m.hiddenAxes).toEqual([]);
    expect(m.emptySideBadges.filter((x) => x?.side === -1)).toHaveLength(5);
    expect(m.ariaLabel).toContain('有效轴不足 3 维回退固定 7 轴');
    expect(m.ariaLabel).toContain('不是胜率或精确战力');
  });

  it('SSR exposes dynamic title, conditional legend, hidden note, and exact single-empty wording', () => {
    const html = renderToStaticMarkup(
      React.createElement(MemoryRouter, null, React.createElement(CompareEvaluationBoard, { a: civ('Bohemians'), b: civ('Spanish'), data: a4None })),
    );
    expect(html).toContain('陆战 <span class="num nw">6</span> 轴有效雷达');
    expect(html).toContain('空心环 / 跨轴虚线 = 无免金单位（非 <span class="num nw">0.0</span> 分）');
    expect(html).toContain('data-testid="compare-radar-hidden-note"');
    expect(html).toContain('已暂隐双方均无免金单位的 <span class="num nw">1 轴</span>：攻城');
    expect(html).toContain('单边空态：西班牙「僧侣」无免金单位（跨轴虚线跳过，非 <span class="num nw">0.0</span> 分）。');
    const five = renderToStaticMarkup(
      React.createElement(MemoryRouter, null, React.createElement(CompareEvaluationBoard, { a: civ('Spanish'), b: civ('Byzantines'), data: a4None })),
    );
    expect(five).not.toContain('空心环 / 跨轴虚线');
    expect(five).not.toContain('单边空态：');
  });

  it('keeps Rubric zero-diff contract and updated card four copy', () => {
    const rubric = buildLandRubric('DE 188329', '2026-01-25');
    const html = renderToStaticMarkup(React.createElement(CompareRubric, { rubric, civCount: 56 })).replace(/<[^>]+>/g, '');
    expect(html).toContain('表格与证据卡以 + / − / 0.0 标出较同年代黄金充足态的相对变化');
    expect(html).toContain('常规无加成的单线垃圾兵受满金上限守卫不产生虚假正抬升');
    expect(html).toContain('陆战能力对照表固定保留全部 7 维');
    expect(html).toContain('西班牙研究科技产金为一次性上限');
  });
});
