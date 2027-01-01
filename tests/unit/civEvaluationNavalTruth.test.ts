import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { civEvaluationNavalDestForAge, loadCivEvalContext } from '../../scripts/civ_evaluation_lib';
import { computeNavalUnitPower } from '../../src/domain/civEvaluationNavalCombat';
import { NAVAL_ECO_TECH_IDS } from '../../src/domain/civEvaluationNavalEco';
import { buildNavalCombatBonusesAndUnmodeled, type NavalBranchEval } from '../../src/domain/civEvaluationNavalEvidence';
import { matchesNavalAxisBonus } from '../../src/domain/civEvaluationNavalPool';
import {
  ALL_NAVAL_SLICES,
  navalSliceKey,
  type EvalAge,
  type NavalCombatAxisKey,
  type NavalEvalSliceKey,
  type NavalEvaluationData,
} from '../../src/domain/civEvaluationTypes';
import { civStatus, makeSimContext } from '../../src/domain/simulator';
import { buildUnitCivRank } from '../../src/domain/unitCivRank';

const ctx = loadCivEvalContext();
const simCtx = makeSimContext(ctx.core.techs, ctx.trees);
const slices = Object.fromEntries(
  ALL_NAVAL_SLICES.map((s) => [navalSliceKey(s.age), JSON.parse(readFileSync(civEvaluationNavalDestForAge(s.age), 'utf8')) as NavalEvaluationData]),
) as Record<NavalEvalSliceKey, NavalEvaluationData>;

const COMBAT_AXES: readonly NavalCombatAxisKey[] = ['galley', 'fire', 'hulk', 'demo', 'siege_ship'];

function overallMean(entry: NavalEvaluationData['civs'][string]): number {
  return Math.round((entry.scores.reduce((s, v) => s + v, 0) / entry.scores.length) * 100) / 100;
}

describe('海战 6 维评估真值回归套件', () => {
  it('造船折价按可训时代门控、保留广义档位并精准校验科技拥有态', () => {
    const { naval_a2: a2, naval_a3: a3, naval_a4: a4 } = slices;
    expect(a2.civs.Wei!.axes.water_eco.score).toBe(3.6);
    expect(a2.civs.Wei!.axes.water_eco.factors.join(' ')).not.toContain('楼船');
    expect(a3.civs.Wei!.axes.water_eco.score).toBe(4.7);
    expect(a3.civs.Wei!.axes.water_eco.factors.join(' ')).not.toContain('楼船');
    expect(a4.civs.Wei!.axes.water_eco.score).toBe(4.7);
    expect(a4.civs.Wei!.axes.water_eco.factors.join(' ')).toContain('楼船');

    expect([a2.civs.Koreans!.axes.water_eco.score, a3.civs.Koreans!.axes.water_eco.score, a4.civs.Koreans!.axes.water_eco.score]).toEqual([7.5, 6.9, 7.5]);
    expect([a2.civs.Portuguese!.axes.water_eco.score, a3.civs.Portuguese!.axes.water_eco.score, a4.civs.Portuguese!.axes.water_eco.score]).toEqual([7.0, 7.7, 7.3]);
    expect([a2.civs.Vikings!.axes.water_eco.score, a3.civs.Vikings!.axes.water_eco.score, a4.civs.Vikings!.axes.water_eco.score]).toEqual([7.6, 7.5, 7.4]);

    expect(a4.civs.Italians!.axes.water_eco.score).toBe(9.0);
    expect(a4.civs.Italians!.axes.water_eco.factors.join(' ')).toContain('11 项');
    expect(a4.civs.Italians!.axes.water_eco.factors.join(' ')).not.toContain('12 项');
    expect(a4.civs.Turks!.axes.water_eco.score).toBe(7.0);
    expect(a4.civs.Turks!.axes.water_eco.factors.join(' ')).toContain('1 项');

    const a3Top5 = Object.entries(a3.civs)
      .map(([civ, e]) => ({ civ, mean: overallMean(e) }))
      .sort((x, y) => y.mean - x.mean || x.civ.localeCompare(y.civ))
      .slice(0, 5);
    expect(a3Top5).toEqual([
      { civ: 'Malay', mean: 5.6 },
      { civ: 'Portuguese', mean: 5.47 },
      { civ: 'Italians', mean: 5.3 },
      { civ: 'Vikings', mean: 5.3 },
      { civ: 'Berbers', mean: 5.28 },
    ]);
  });

  it('勃艮第封建刺网提前解锁与食物折价且保持对称分母', () => {
    const { naval_a2: a2, naval_a3: a3, naval_a4: a4 } = slices;
    expect(NAVAL_ECO_TECH_IDS[3]).toHaveLength(9);
    expect(a2.civs.Burgundians!.axes.water_eco.score).toBe(6.4);
    expect(a2.civs.Burgundians!.axes.water_eco.factors.join(' ')).toContain('渔业科技费用折价（钓线、刺网）');
    expect([a3.civs.Burgundians!.axes.water_eco.score, a4.civs.Burgundians!.axes.water_eco.score]).toEqual([3.9, 3.9]);
    for (const civ of ['Italians', 'Vietnamese'] as const) {
      const a2Factors = a2.civs[civ]!.axes.water_eco.factors.join(' ');
      expect(a2Factors, civ).toContain('钓线');
      expect(a2Factors, civ).not.toContain('刺网');
    }
  });

  it('独立副弹丸战力折算、摘要文案与真实未建模边界', () => {
    const { naval_a2: a2, naval_a3: a3, naval_a4: a4 } = slices;
    const cases: readonly { data: NavalEvaluationData; civ: string; axis: NavalCombatAxisKey; unitId: number; score: number; snippet: string }[] = [
      { data: a2, civ: 'Armenians', axis: 'galley', unitId: 539, score: 7.2, snippet: '主弹 +1 副弹' },
      { data: a3, civ: 'Armenians', axis: 'galley', unitId: 21, score: 7.7, snippet: '主弹 +1 副弹' },
      { data: a4, civ: 'Armenians', axis: 'galley', unitId: 442, score: 7.4, snippet: '主弹 +1 副弹' },
      { data: a4, civ: 'Dravidians', axis: 'hulk', unitId: 1750, score: 9.2, snippet: '主弹 +4 副弹' },
    ];
    for (const c of cases) {
      const ax = c.data.civs[c.civ]!.axes[c.axis];
      const line = ax.lines.find((l) => l.id === c.unitId)!;
      expect(ax.score, `${c.civ}.${c.axis}`).toBe(c.score);
      expect(line.summary, `${c.civ}.${c.axis}.${c.unitId}`).toContain(c.snippet);
      expect(line.summary, `${c.civ}.${c.axis}.${c.unitId}`).not.toContain('每轮 ×');
      expect(ax.unmodeled.join(' '), `${c.civ}.${c.axis}`).not.toContain('多弹丸 / 副弹丸');
    }
    expect(a4.civs.Dravidians!.axes.hulk.lines.find((l) => l.id === 2628)?.summary).toContain('每轮 ×3');

    const u539 = ctx.core.unitById[539]!;
    const r539 = buildUnitCivRank(simCtx, u539, 2).rows.find((r) => r.civ === 'Armenians')!;
    const volley = { count: 1, attack: { 船只: 1 }, acc: 1, exemptFromElevation: true as const, isBurstSequential: false, burstStepSeconds: 0, effectiveCycleRof: 3 };
    expect(computeNavalUnitPower('galley', u539, r539, {}, volley)).toBeGreaterThan(computeNavalUnitPower('galley', u539, r539, {}));
    expect(computeNavalUnitPower('hulk', u539, r539, {}, volley)).toBeGreaterThan(computeNavalUnitPower('hulk', u539, r539, {}));
    for (const ax of ['fire', 'demo', 'siege_ship'] as const) {
      expect(computeNavalUnitPower(ax, u539, r539, {}, volley)).toBe(computeNavalUnitPower(ax, u539, r539, {}));
    }

    const dromonCivs = Object.entries(a4.civs).filter(([, e]) => e.axes.siege_ship.lines[0]!.id === 1795);
    expect(dromonCivs).toHaveLength(5);
    for (const [civ, e] of dromonCivs) {
      const txt = e.axes.siege_ship.unmodeled.join(' ');
      expect(txt, civ).toContain('多弹丸 / 副弹丸');
      expect(txt, civ).toContain('固有溅射伤害');
    }
    expect(a4.civs.Byzantines!.axes.siege_ship.unmodeled.join(' ')).toContain('希腊之火');
    expect(a4.civs.Koreans!.axes.hulk.unmodeled.join(' ')).toContain('多弹丸 / 副弹丸');
    expect(a4.civs.Portuguese!.axes.galley.unmodeled.join(' ')).toContain('直线穿透');
    expect(a4.civs.Wei!.axes.siege_ship.unmodeled.join(' ')).toContain('充能多箭齐射');
    expect(a4.civs.Spanish!.axes.siege_ship.unmodeled.join(' ')).toContain('准确度');
    expect(a4.civs.Wu!.axes.demo.unmodeled.join(' ')).toContain('赤壁战术');
    expect(a4.civs.Bengalis!.axes.galley.unmodeled.join(' ')).toContain('生命回复');
  });

  it('表驱动规则清除 10 类假阳性并补齐 15 类漏匹且零截断', () => {
    const { naval_a2: a2, naval_a3: a3, naval_a4: a4 } = slices;
    const byAge: Record<EvalAge, NavalEvaluationData> = { 2: a2, 3: a3, 4: a4 };

    for (const age of [2, 3, 4] as const) {
      const d = byAge[age];
      expect(d.civs.Byzantines!.axes.galley.bonuses.join(' ')).not.toContain('德罗蒙');
      expect(d.civs.Byzantines!.axes.fire.bonuses.join(' ')).toContain('德罗蒙');
      for (const ax of ['galley', 'fire', 'hulk', 'demo'] as const) {
        expect(d.civs.Shu!.axes[ax].bonuses.join(' '), `Shu A${age} ${ax}`).not.toContain('攻城战船');
      }
      expect(d.civs.Wei!.axes.hulk.bonuses.join(' ')).not.toContain('楼船');
      for (const ax of ['galley', 'fire', 'hulk', 'demo'] as const) {
        expect(d.civs.Berbers!.axes[ax].bonuses).toContain('船舰移动速度 +10%');
        expect(d.civs.Bengalis!.axes[ax].bonuses).toContain('船舰每分钟恢复 15 生命值');
        expect(d.civs.Aztecs!.axes[ax].bonuses).toContain('军事单位训练速度 +15%');
      }
      for (const ax of ['galley', 'fire', 'hulk'] as const) {
        expect(d.civs.Portuguese!.axes[ax].bonuses).toContain('所有单位的黄金费用 -20%');
      }
      expect(d.civs.Portuguese!.axes.demo.bonuses).toEqual([]);
      expect(d.civs.Khitans!.axes.hulk.bonuses).toContain('近战攻击升级效果翻倍');
    }

    expect(a4.civs.Byzantines!.axes.siege_ship.bonuses.join(' ')).toContain('德罗蒙');
    expect(a4.civs.Shu!.axes.siege_ship.bonuses.join(' ')).toContain('攻城战船');
    expect(a4.civs.Wei!.axes.siege_ship.bonuses.join(' ')).toContain('楼船');
    expect(a4.civs.Berbers!.axes.siege_ship.bonuses).toContain('船舰移动速度 +10%');
    expect(a4.civs.Bengalis!.axes.siege_ship.bonuses).toContain('船舰每分钟恢复 15 生命值');
    expect(a4.civs.Aztecs!.axes.siege_ship.bonuses).toContain('军事单位训练速度 +15%');
    expect(a4.civs.Portuguese!.axes.siege_ship.bonuses).toContain('所有单位的黄金费用 -20%');
    expect(a4.civs.Portuguese!.axes.siege_ship.bonuses).toHaveLength(5);

    expect(a2.civs.Chinese!.axes.fire.bonuses.join(' ')).not.toContain('喷火船');
    expect(a3.civs.Chinese!.axes.fire.bonuses.join(' ')).toContain('喷火船');
    expect(a4.civs.Chinese!.axes.fire.bonuses.join(' ')).toContain('喷火船');
    for (const civ of ['Danes', 'Saxons', 'Varangians'] as const) {
      expect(a2.civs[civ]!.axes.galley.bonuses.join(' '), `${civ} A2`).not.toContain('维京长船');
      expect(a3.civs[civ]!.axes.galley.bonuses.join(' '), `${civ} A3`).toContain('维京长船');
      expect(a4.civs[civ]!.axes.galley.bonuses.join(' '), `${civ} A4`).toContain('维京长船');
    }
    expect(a3.civs.Bohemians!.axes.galley.bonuses).toContain('在城堡时代可使用化学和火枪手');
    expect(a4.civs.Bohemians!.axes.galley.bonuses.join(' ')).not.toContain('在城堡时代可使用化学');
    expect(a3.civs.Jurchens!.axes.demo.bonuses).toContain('攻城工程技师在城堡时代可用');
    expect(a4.civs.Jurchens!.axes.demo.bonuses.join(' ')).not.toContain('攻城工程技师在城堡时代可用');

    expect(matchesNavalAxisBonus('galley', '在城堡时代可使用化学和火枪手', { age: 3, presentUnitIds: new Set([21]) })).toBe(true);
    expect(matchesNavalAxisBonus('galley', '在城堡时代可使用化学和火枪手', { age: 4, presentUnitIds: new Set([442]) })).toBe(false);

    for (const age of [2, 3, 4] as const) {
      for (const entry of Object.values(byAge[age].civs)) {
        for (const ax of COMBAT_AXES) {
          const item = entry.axes[ax];
          if (item.status !== 'ok') expect(item.bonuses).toEqual([]);
          else expect(item.bonuses.length).toBeLessThanOrEqual(5);
        }
      }
    }
  });

  it('西班牙炮舰准确度与弹丸追踪防重守卫不重复写入未建模行', () => {
    const spanish = ctx.civs.find((c) => c.en === 'Spanish')!;
    const st = civStatus(ctx.trees, 'Spanish');
    for (const uid of [420, 691] as const) {
      const unit = ctx.core.unitById[uid]!;
      const row = buildUnitCivRank(simCtx, unit, 4).rows.find((r) => r.civ === 'Spanish')!;
      for (const pills of [['固有溅射伤害'], ['固有溅射伤害', '准确度'], ['固有溅射伤害', '弹丸追踪']]) {
        const fakeBranch: NavalBranchEval = {
          branchId: 'nv_siege',
          branchZh: '攻城舰船',
          core: true,
          branchScore: 8,
          upgradeCompleteness: 1,
          bestUnit: { unit, row, rankResult: { rows: [row] } as never, missingTechs: [], effectiveMissingCount: 0, unmodeledPills: pills, power: 10 },
        };
        const { unmodeled } = buildNavalCombatBonusesAndUnmodeled(ctx, 'siege_ship', spanish, 4, st, [fakeBranch], () => 1);
        const hits = unmodeled.filter((u) => u.includes('准确度') || u.includes('弹丸追踪'));
        expect(hits, `${uid} ${pills.join(',')}`).toHaveLength(1);
        expect(unmodeled.join(' '), `${uid} ${pills.join(',')}`).toContain('固有溅射伤害');
      }
    }
  });
});
