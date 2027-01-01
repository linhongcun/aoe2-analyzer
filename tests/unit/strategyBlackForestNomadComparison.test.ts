/**
 * 黑森林 2 专题 + 游牧 2 专题 56 国定量比较表与渔船时序曲线纯单测（issue 2683）。
 * 校验 DE 188329 全部异构边界：禁石墙 na、双体系分基准、玛雅 −0.00651 分、瓦兰吉附产金、
 * 4 船同距离白板独立性、重合 x 合并、全量 56×12×3 距离交点误差、无效 size/age 屏蔽与 NBSP 绑定。
 */
import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { civs } from '../../src/data';
import { evaluateFarmFoodForKnown } from '../../src/domain/foodAmountFacts';
import {
  computeDarkAgeDeepFishRates,
  resolveDockWorkRateMulDark,
  solveDockWoodPaybackMinutes,
} from '../../src/domain/strategyNomadDock';
import { DAT } from '../../src/domain/datEffects';
import { unitCost, isUnitCostAttribute } from '../../src/domain/unitCost';
import { buildBlackForestChokeComparisonModel } from '../../src/features/strategy/components/blackForestChokeComparison';
import { buildBlackForestTreeCutComparisonModel } from '../../src/features/strategy/components/blackForestTreeCutComparison';
import { buildNomadDockComparisonModel } from '../../src/features/strategy/components/nomadDockComparison';
import { buildNomadDockTimelineData } from '../../src/features/strategy/components/nomadDockTimeline';
import {
  buildNomadCloseComparisonModel,
  buildNomadCloseComparisonStage1,
} from '../../src/features/strategy/components/nomadCloseNeighborComparison';
import { formatComparisonDelta } from '../../src/features/strategy/strategyComparisonFormat';
import { trees } from './helpers';

const NBSP = '\u00A0';

describe('Black Forest & Nomad 56-civ comparison builders and dock timeline (issue 2683)', () => {
  it('black-forest:chokepoint separates 54 stone civs, Cumans/Goths na, 15/4/35/2 push tiers, 13 no-fortified & 3 traction trebs with NBSP', () => {
    const model = buildBlackForestChokeComparisonModel(CORE, trees);
    expect(model.rows).toHaveLength(56);
    expect(model.baselines[0]?.valuesByMetric.secPerTile).toBeCloseTo(6.0, 6);
    expect(model.baselines[0]?.valuesByMetric.stoneCost).toBe(5);
    expect(model.baselines[0]?.conditionSummary).toContain(`5${NBSP}石`);

    const byEn = (en: string) => model.rows.find((r) => r.civEn === en)!;
    const sic = byEn('Sicilians').cells.stoneWall;
    const spa = byEn('Spanish').cells.stoneWall;
    const rom = byEn('Romans').cells.stoneWall;
    const may = byEn('Mayans').cells.stoneWall;
    const inc = byEn('Incas').cells.stoneWall;

    expect(sic?.kind === 'numeric' && sic.primary.rawValue).toBeCloseTo(4.0, 4);
    expect(spa?.kind === 'numeric' && spa.primary.rawValue).toBeCloseTo(4.6154, 3);
    expect(rom?.kind === 'numeric' && rom.primary.rawValue).toBeCloseTo(5.7143, 3);
    expect(may?.kind === 'numeric' && may.secondary?.[0]?.rawValue).toBe(2.5);
    expect(inc?.kind === 'numeric' && inc.secondary?.[0]?.rawValue).toBe(4);
    expect(may?.kind === 'numeric' && formatComparisonDelta(may.secondary![0]!).text).toContain('2.5');
    expect(byEn('Armenians').mechanism).toContain(`5${NBSP}石`);

    const noStone = model.rows.filter((r) => r.cells.stoneWall?.kind === 'na');
    expect(noStone.map((r) => r.civEn)).toEqual(['Cumans', 'Goths']);
    for (const r of noStone) {
      const cell = r.cells.stoneWall!;
      expect(cell.kind).toBe('na');
      if (cell.kind === 'na') {
        expect(cell.notApplicableReason).toBe('无石墙，改木栅栏');
        expect(cell.subNote).toContain(`3${NBSP}木`);
      }
    }

    const tierCount = (label: string) =>
      model.rows.filter((r) => r.cells.imperialPush?.kind === 'category' && r.cells.imperialPush.categoryLabel === label).length;
    expect(tierCount('重投')).toBe(15);
    expect(tierCount('重火箭')).toBe(4);
    expect(tierCount('中投')).toBe(35);
    expect(tierCount('仅轻投')).toBe(2);
    expect(model.rows.filter((r) => r.groupKeys.includes('mangonel-only')).map((r) => r.civEn)).toEqual(['Huns', 'Turks']);
    expect(model.rows.filter((r) => r.groupKeys.includes('no-fortified'))).toHaveLength(13);
    expect(model.rows.filter((r) => r.groupKeys.includes('traction-treb')).map((r) => r.civEn)).toEqual(['Shu', 'Wei', 'Wu']);

    // issue 2781: Tier A 16 civs exact Imperial short phrases & Khitans/Jurchens/Shu/Danes/Tatars/Wu evidence
    const expectedPhrases: readonly (readonly [string, string])[] = [
      ['Danes', `重投射程 10${NBSP}格`],
      ['Koreans', `重火箭 10${NBSP}格，齐射 16${NBSP}发`],
      ['Turks', `手推炮射程 14${NBSP}格`],
      ['Khmer', `重弩炮 9${NBSP}格，双发穿透`],
      ['Shu', `战车集火 7${NBSP}发，掩护 12${NBSP}发`],
      ['Wu', `牵引抛石机 14${NBSP}格，齐射 3${NBSP}发`],
      ['Khitans', `骆驼投石机 11${NBSP}格，不可破林`],
      ['Jurchens', `掷弹兵 7${NBSP}格，己方友伤 25%`],
      ['Bohemians', `精锐胡斯派战车 7${NBSP}格，齐射 6${NBSP}发`],
      ['Ethiopians', `扭绞机使半径 +0.45${NBSP}格`],
      ['Britons', `巨投半径 0.50${NBSP}格，命中 100%`],
      ['Tatars', `巨投射程 19${NBSP}格`],
      ['Hindustanis', `火枪手射程 9${NBSP}格`],
      ['Portuguese', `精锐风琴炮 8${NBSP}格，齐射 6${NBSP}发`],
      ['Italians', '火枪手穿透 15%，命中 90%'],
      ['Gurjaras', '飞轮刃直线穿透 100%'],
    ];
    for (const [civEn, phrase] of expectedPhrases) {
      const cell = byEn(civEn).cells.imperialPush;
      expect(cell?.kind === 'category' && cell.subNote, civEn).toContain(phrase);
    }
    expect(byEn('Danes').evidenceItems.some((e) => e.dataBasis.includes(`单研任一项为 9${NBSP}格，两项均研究后为 10${NBSP}格`) && e.dataBasis.includes('×1.40'))).toBe(true);
    expect(byEn('Koreans').evidenceItems.some((e) => e.dataBasis.includes(`单研任一项为 9${NBSP}格，两项均研究后为 10${NBSP}格`) && e.dataBasis.includes(`16${NBSP}发`))).toBe(true);
    expect(byEn('Tatars').evidenceItems.some((e) => e.dataBasis.includes(`仅研攻城技师为 17${NBSP}格`) && e.dataBasis.includes(`仅研帖木儿攻城术为 18${NBSP}格`) && e.dataBasis.includes(`两项均研究后为 19${NBSP}格`))).toBe(true);
    expect(byEn('Tatars').evidenceItems.every((e) => !e.dataBasis.includes('单研任一项为 17'))).toBe(true);
    expect(byEn('Khitans').evidenceItems.some((e) => e.dataBasis.includes('不能破林') && e.dataBasis.includes(`10${NBSP}发`) && e.dataBasis.includes('上述炮火指标已计入（不影响封墙工期和花费）。另注：灼烧持续伤害未计入。'))).toBe(true);
    expect(byEn('Jurchens').evidenceItems.some((e) => e.dataBasis.includes('25%') && e.dataBasis.includes('上述炮火指标已计入（不影响封墙工期和花费）。另注：霹雳炸弹的陆军爆炸效果未计入。'))).toBe(true);
    expect(byEn('Wu').evidenceItems.some((e) => e.dataBasis.includes(`3${NBSP}发`) && e.dataBasis.includes('上述炮火指标已计入（不影响封墙工期和花费）。另注：副弹单发伤害未核实。'))).toBe(true);
    expect(byEn('Shu').evidenceItems.some((e) => e.dataBasis.includes(`掩护从 9${NBSP}发增至 12${NBSP}发`) && e.dataBasis.includes('15'))).toBe(true);
    for (const civEn of ['Danes', 'Koreans', 'Khitans', 'Jurchens', 'Wu', 'Shu', 'Tatars']) {
      for (const e of byEn(civEn).evidenceItems) {
        expect(e.dataBasis, `${civEn} contradictory wording`).not.toMatch(/未(?:计入|核实)。已计入/u);
        expect(e.dataBasis, `${civEn} unbound 发`).not.toMatch(/\d+ 发/u);
      }
    }
  });

  it('black-forest:tree-cut uses fixed Age 4 dual baselines (50 onager / 4 rocket / 2 single-point na) with NBSP', () => {
    const model = buildBlackForestTreeCutComparisonModel(CORE, trees);
    expect(model.rows).toHaveLength(56);
    expect(model.baselines).toHaveLength(2);
    expect(model.baselines.find((b) => b.id === 'onager-550')?.valuesByMetric).toEqual({
      upgTotal: 1300,
      upgTimeSec: 75,
      singleTotal: 295,
    });
    expect(model.baselines.find((b) => b.id === 'onager-550')?.conditionSummary).toContain(`295${NBSP}资`);
    expect(model.baselines.find((b) => b.id === 'heavy-rocket-1907')?.valuesByMetric).toEqual({
      upgTotal: 1400,
      upgTimeSec: 75,
      singleTotal: 290,
    });
    expect(model.baselines.find((b) => b.id === 'heavy-rocket-1907')?.conditionSummary).toContain(`290${NBSP}资`);

    const onagerRows = model.rows.filter((r) => r.groupKeys.includes('onager'));
    const hrcRows = model.rows.filter((r) => r.groupKeys.includes('heavy-rocket'));
    const trebRows = model.rows.filter((r) => r.groupKeys.includes('treb-only'));
    expect(onagerRows).toHaveLength(50);
    expect(hrcRows.map((r) => r.civEn)).toEqual(['Chinese', 'Jurchens', 'Khitans', 'Koreans']);
    expect(trebRows.map((r) => r.civEn)).toEqual(['Huns', 'Turks']);

    const byEn = (en: string) => model.rows.find((r) => r.civEn === en)!;
    const catLabel = (en: string, col: string) => {
      const c = byEn(en).cells[col];
      return c?.kind === 'category' ? c.categoryLabel : undefined;
    };
    const numCell = (en: string, col: string) => {
      const c = byEn(en).cells[col];
      if (!c || c.kind !== 'numeric') throw new Error(`${en}.${col} is not numeric`);
      return c;
    };
    expect(catLabel('Khmer', 'earliestRoute')).toContain('城堡');
    expect(numCell('Bulgarians', 'aoeUpgrade').primary.rawValue).toBe(900);
    expect(numCell('Danes', 'aoeUpgrade').primary.rawValue).toBe(970);
    expect(numCell('Portuguese', 'aoeUpgrade').secondary?.[0]?.rawValue).toBeCloseTo(60.0, 1);
    expect(numCell('Celts', 'aoeUpgrade').secondary?.[0]?.rawValue).toBeCloseTo(62.5, 1);
    expect(numCell('Dravidians', 'aoeUpgrade').secondary?.[1]?.rawValue).toBeCloseTo(241.5, 1);
    expect(numCell('Chinese', 'aoeUpgrade').primary.rawValue).toBe(1190);
    expect(numCell('Jurchens', 'aoeUpgrade').primary.rawValue).toBe(800);
    expect(numCell('Jurchens', 'aoeUpgrade').secondary?.[0]?.rawValue).toBeCloseTo(37.5, 1);

    for (const r of trebRows) {
      expect(r.cells.earliestRoute?.kind).toBe('category');
      if (r.cells.earliestRoute?.kind === 'category') {
        expect(r.cells.earliestRoute.categoryLabel).toBe('帝王 · 仅巨投单点');
      }
      expect(r.cells.aoeUpgrade).toEqual({
        kind: 'na',
        notApplicableReason: '无面切',
        subNote: '仅巨投单点切树（无面切）',
      });
    }
    expect(model.rows.filter((r) => r.groupKeys.includes('traction-treb')).map((r) => r.civEn)).toEqual(['Shu', 'Wei', 'Wu']);
  });

  it('nomad:dock-boom covers 9 faster civs (with Vikings team dock -15%), Varangians, invalid size/dist masking (single-alert status=ready), and dist=0', () => {
    const model = buildNomadDockComparisonModel({
      core: CORE,
      trees,
      effectiveFishDist: 3.71,
      distInvalid: false,
      onFocusFishDist: () => {},
    });
    expect(model.rows).toHaveLength(56);
    const basePb = model.baselines[0]?.valuesByMetric.payback4;
    if (basePb === null || basePb === undefined) throw new Error('missing baseline payback4');
    expect(basePb).toBeCloseTo(16.83449, 4);

    const faster = model.rows.filter((r) => {
      const c = r.cells.payback4;
      return c?.kind === 'numeric' && c.primary.deltaRaw !== null && c.primary.deltaRaw < -1e-9;
    });
    expect(faster.map((r) => r.civEn)).toEqual(
      expect.arrayContaining(['Italians', 'Dravidians', 'Vikings', 'Malians', 'Danes', 'Japanese', 'Berbers', 'Persians', 'Mayans']),
    );
    expect(faster).toHaveLength(9);

    const vikings = model.rows.find((r) => r.civEn === 'Vikings')!;
    expect(vikings.featured).toBe(true);
    expect(vikings.groupKeys).toContain('fish-bonus');
    expect(vikings.relevanceScore).toBe(216);
    expect(vikings.sideBadges?.some((b) => b.label === '团队船坞省木 15%' && b.detail === `黑暗时代起生效，渔船仍为 75${NBSP}木`)).toBe(true);
    expect(vikings.sideBadges?.some((b) => b.label === '黑暗无木折')).toBe(false);
    expect(vikings.mechanism).toContain(`船坞 127.5${NBSP}木 · 渔船 75${NBSP}木 · 团队折扣自黑暗时代起生效`);
    expect(vikings.mechanism).toContain('独舰：维京长船（城堡）');
    expect(vikings.mechanism).toContain('大型战舰有');
    expect(vikings.evidenceItems.some((e) => e.dataBasis.includes(`船坞：维京实付 127.5${NBSP}木（原价 150${NBSP}木）`))).toBe(true);

    const top7For = (selfCiv: string) => {
      const self = model.rows.find((r) => r.civEn === selfCiv)!;
      const rest = model.rows.filter((r) => r.civEn !== selfCiv).sort((a, b) => (b.relevanceScore - a.relevanceScore) || a.civZh.localeCompare(b.civZh, 'zh-CN'));
      return [self, ...rest].slice(0, 7).map((r) => r.civEn);
    };
    expect(top7For('Spanish')).toEqual(['Spanish', 'Italians', 'Vikings', 'Malians', 'Dravidians', 'Danes', 'Japanese']);
    expect(top7For('Vikings')).toEqual(['Vikings', 'Italians', 'Malians', 'Dravidians', 'Danes', 'Japanese', 'Persians']);

    const mayans = model.rows.find((r) => r.civEn === 'Mayans')!;
    expect(mayans.cells.payback4?.kind).toBe('numeric');
    if (mayans.cells.payback4?.kind === 'numeric') {
      expect(mayans.cells.payback4.subNote).toBe(`快不到 0.01${NBSP}分`);
      expect(mayans.cells.payback4.primary.deltaRaw).toBeCloseTo(-0.006507, 5);
      expect(formatComparisonDelta(mayans.cells.payback4.primary).tone).toBe('better');
    }
    expect(mayans.evidenceItems.some((e) => e.dataBasis.includes(`16.8280 对 16.8345${NBSP}分`))).toBe(true);

    const varangians = model.rows.find((r) => r.civEn === 'Varangians')!;
    expect(varangians.cells.payback4?.kind === 'numeric' && varangians.cells.payback4.primary.deltaRaw).toBeCloseTo(0, 12);
    expect(varangians.sideBadges?.some((b) => b.kind === 'side-yield' && b.label.includes('2.17'))).toBe(true);
    expect(model.rows.filter((r) => r.featured)).toHaveLength(10);
    expect(model.rows.filter((r) => r.groupKeys.includes('fish-bonus'))).toHaveLength(10);
    expect(model.rows.filter((r) => r.groupKeys.includes('no-demo')).map((r) => r.civEn)).toEqual([
      'Danes', 'Koreans', 'Portuguese', 'Saxons', 'Varangians', 'Vikings',
    ]);

    // Water distance 0: Dravidians & Berbers zero-walk drop out dynamically (7 faster + Varangians = 8)
    const zeroDist = buildNomadDockComparisonModel({
      core: CORE, trees, effectiveFishDist: 0, distInvalid: false, onFocusFishDist: () => {},
    });
    expect(zeroDist.rows.filter((r) => r.groupKeys.includes('fish-bonus'))).toHaveLength(8);

    // Null distance never falls back to 3.71 and omits distance-dependent filters
    const nullDist = buildNomadDockComparisonModel({
      core: CORE, trees, effectiveFishDist: null, distInvalid: false, onFocusFishDist: () => {},
    });
    expect(nullDist.scopeBanner?.status).toBe('loading');
    expect(nullDist.rows.every((r) => r.cells.payback4?.kind === 'na')).toBe(true);
    expect(nullDist.groupFilters.map((f) => f.key)).toEqual(['no-demo']);

    // Invalid distance uses status='ready' (avoids duplicate role="alert") and pauses payback/food/filters
    const badDist = buildNomadDockComparisonModel({
      core: CORE, trees, effectiveFishDist: 3.71, distInvalid: true, onFocusFishDist: () => {},
    });
    expect(badDist.scopeBanner?.status).toBe('ready');
    expect(badDist.rows.every((r) => r.cells.payback4?.kind === 'na')).toBe(true);
    expect(badDist.baselines[0]?.valuesByMetric.payback4).toBeNull();
    expect(badDist.baselines[0]?.valuesByMetric.foodPerShip).toBeNull();
    expect(badDist.groupFilters.map((f) => f.key)).toEqual(['no-demo']);
    expect(badDist.rows.every((r) => r.evidenceItems.every((e) => !/食\/分|回本/u.test(e.dataBasis)))).toBe(true);

    // Invalid size with sample-backed distance pauses payback/food/filters while keeping 450 wood & 40.00s
    const badSize = buildNomadDockComparisonModel({
      core: CORE, trees, effectiveFishDist: null, distInvalid: false, sizeInvalid: true, onFocusFishDist: () => {},
    });
    expect(badSize.scopeBanner?.status).toBe('ready');
    expect(badSize.activeConditionLine).toContain('规模待修正');
    expect(badSize.baselines[0]?.valuesByMetric.totalWood4).toBe(450);
    expect(badSize.baselines[0]?.valuesByMetric.payback4).toBeNull();
    expect(badSize.baselines[0]?.valuesByMetric.foodPerShip).toBeNull();
    expect(badSize.groupFilters.map((f) => f.key)).toEqual(['no-demo']);
    for (const r of badSize.rows) {
      expect(r.cells.payback4).toEqual({ kind: 'na', notApplicableReason: '规模参数待修正' });
      expect(r.evidenceItems.every((e) => !/食\/分|回本/u.test(e.dataBasis))).toBe(true);
    }
    const spaBadSize = badSize.rows.find((r) => r.civEn === 'Spanish')!;
    expect(spaBadSize.cells.costAndRate?.kind === 'numeric' && spaBadSize.cells.costAndRate.primary.rawValue).toBe(450);
    expect(spaBadSize.conditionNote).toContain(`40.00${NBSP}秒`);

    // issue 2796: short conditionNote + Carrack 48/8 + Chinese Dragon Ship + Lou Chuan disambiguation
    const cn = model.rows.find((r) => r.civEn === 'Chinese')!;
    expect(cn.conditionNote).toBe(`训练 40.00${NBSP}秒 · 大型战舰有 · 大帆船有 · 龙舟 · 造船匠有 · 外板平接船体无`);
    const sax = model.rows.find((r) => r.civEn === 'Saxons')!;
    expect(sax.conditionNote).toBe(`训练 40.00${NBSP}秒 · 大型战舰有 · 大帆船有 · 造船匠有 · 外板平接船体无 · 无鱼鳞式建造法`);
    expect(model.rows.filter((r) => r.conditionNote?.includes('外板平接船体有'))).toHaveLength(43);
    expect(model.rows.filter((r) => r.conditionNote?.includes('外板平接船体无'))).toHaveLength(13);
    expect(model.rows.filter((r) => r.conditionNote?.includes('无鱼鳞式建造法')).map((r) => r.civEn)).toEqual(['Saxons']);
    const cnEv = cn.evidenceItems.map((e) => e.dataBasis).join(' ');
    expect(cnEv).toContain('龙舟（替代快速喷火船）');
    expect(cnEv).toContain('楼船（东亚攻城舰，帝王）');
    expect(cnEv).not.toContain('快速喷火船无');
    const noCarrack = ['Britons', 'Danes', 'Georgians', 'Huns', 'Lithuanians', 'Mongols', 'Romans', 'Tupi'];
    expect(model.rows.filter((r) => r.conditionNote?.includes('大帆船无')).map((r) => r.civEn)).toEqual(noCarrack);
    expect(model.rows.filter((r) => r.conditionNote?.includes('大帆船有'))).toHaveLength(48);
    expect(model.rows.find((r) => r.civEn === 'Dravidians')!.evidenceItems.some((e) => e.dataBasis.includes('楼船（达罗毗荼，帝王）'))).toBe(true);
    for (const r of model.rows) {
      expect(r.evidenceItems.every((e) => !e.dataBasis.includes('楼船（帝王）')), r.civEn).toBe(true);
      expect(r.sideBadges?.find((b) => b.label === '无爆破筏')?.detail ?? '', r.civEn).not.toContain('大型投石战舰');
    }
  });

  it('nomad:dock-boom timeline merges coincident x, handles empty inputs, and verifies full 56x12x3 distances payback identity', () => {
    const empty = buildNomadDockTimelineData({
      boats: 4, trainTimeSec: 40, selfShipFoodPerMin: -1, farmWood: 60, farmFood: 175, totalWoodInvest: 450, paybackMinutes: null, selectedMinutes: 10,
    });
    expect(empty.points).toEqual([]);

    const tl = buildNomadDockTimelineData({
      boats: 4, trainTimeSec: 40, selfShipFoodPerMin: 21.632965, farmWood: 60, farmFood: 175, totalWoodInvest: 450, paybackMinutes: 16.83449074, selectedMinutes: 10,
    });
    const tenMinMatches = tl.points.filter((p) => Math.abs(p.x - 600) < 1e-6);
    expect(tenMinMatches).toHaveLength(1);
    expect(tenMinMatches[0]!.id).toBe('selected');
    expect(tenMinMatches[0]!.selectable).toBe(true);
    expect(tenMinMatches[0]!.commitValue).toBe(10);
    expect(tenMinMatches[0]!.commitText).toBe('10');

    const pbPt = tl.points.find((p) => p.id === 'payback')!;
    expect(pbPt.selectable).toBe(false);
    expect(Math.abs(pbPt.y - 450)).toBeLessThan(1e-4);

    // Selected minute coincides with launch time (3 boats * 40s = 120s = 2 min)
    const clash = buildNomadDockTimelineData({
      boats: 4, trainTimeSec: 40, selfShipFoodPerMin: 21.632965, farmWood: 60, farmFood: 175, totalWoodInvest: 450, paybackMinutes: 16.83449074, selectedMinutes: 2,
    });
    const twoMinMatches = clash.points.filter((p) => Math.abs(p.x - 120) < 1e-6);
    expect(twoMinMatches).toHaveLength(1);
    expect(twoMinMatches[0]!.eventLabel).toContain('第 3 艘下水');
    expect(twoMinMatches[0]!.eventLabel).toContain('当前观察（2 分）');
    expect(twoMinMatches[0]!.selectable).toBe(true);

    // Full 56 civs x 12 boat counts x 3 distances = 2,016 payback & timeline checks (with team.eco dock discounts)
    const farmFoodRes = evaluateFarmFoodForKnown({ core: CORE, trees }, '', new Set());
    const farmFood = farmFoodRes.value !== null && farmFoodRes.value > 0 ? farmFoodRes.value : 175;
    const farmWood = CORE.buildingById[50]?.cost.Wood ?? 60;
    const baseTt = CORE.unitById[13]?.tt ?? 40;
    const dockBuilding = CORE.buildingById[45]!;
    const boatUnit = CORE.unitById[13]!;
    let checkedPairs = 0;
    let maxErr = 0;
    for (const dist of [0, 3.71, 100] as const) {
      for (const c of civs) {
        const teamEco = (DAT.civs[c.en]?.team?.eco ?? []).filter((e) => isUnitCostAttribute(e.a));
        const teamTechs = teamEco.length ? [{ id: 0, en: `${c.en}-team`, zh: '团队加成', effects: teamEco }] : [];
        const dockWood = unitCost(dockBuilding, c.en, 1, teamTechs).cost.Wood ?? 150;
        const boatWood = unitCost(boatUnit, c.en, 1, []).cost.Wood ?? 75;
        const trainTimeSec = baseTt / resolveDockWorkRateMulDark(c.en);
        const { foodPerShipPerMin } = computeDarkAgeDeepFishRates(c.en, dist);
        for (let boats = 1; boats <= 12; boats += 1) {
          const totalWood = dockWood + boats * boatWood;
          const pbMin = solveDockWoodPaybackMinutes(boats, trainTimeSec, foodPerShipPerMin, farmWood, farmFood, totalWood);
          expect(pbMin, `${c.en}/${boats}/${dist}`).not.toBeNull();
          const tSec = pbMin! * 60;
          let indepShipSec = 0;
          for (let k = 1; k <= boats; k += 1) indepShipSec += Math.max(0, tSec - k * trainTimeSec);
          const indepWood = indepShipSec * (foodPerShipPerMin / 60) * (farmWood / farmFood);
          const err = Math.abs(indepWood - totalWood);
          if (err > maxErr) maxErr = err;
          expect(err, `${c.en}/${boats}/${dist}`).toBeLessThan(1e-9);
          const data = buildNomadDockTimelineData({
            boats, trainTimeSec, selfShipFoodPerMin: foodPerShipPerMin,
            farmWood, farmFood, totalWoodInvest: totalWood, paybackMinutes: pbMin, selectedMinutes: 10,
          });
          const cross = data.points.find((p) => p.id === 'payback');
          expect(cross, `${c.en}/${boats}/${dist} cross`).toBeDefined();
          expect(Math.abs(cross!.y - totalWood)).toBeLessThan(1e-9);
          checkedPairs += 1;
        }
      }
    }
    expect(checkedPairs).toBe(56 * 12 * 3);
    expect(maxErr).toBeLessThan(1e-9);
  });

  it('nomad:close-neighbor splits castle 52/4, isolates feudal Cumans 75.0s vs 55 na, fully masks invalid age, and binds NBSP', () => {
    const stage1 = buildNomadCloseComparisonStage1(CORE, trees);
    const castle = buildNomadCloseComparisonModel(stage1, 3);
    const feudal = buildNomadCloseComparisonModel(stage1, 2);

    expect(castle.rows).toHaveLength(56);
    expect(castle.baselines.find((b) => b.id === 'first-tc-3v')?.valuesByMetric.firstTcSec).toBeCloseTo(90.0, 4);
    expect(castle.baselines.find((b) => b.id === 'castle-8v')?.valuesByMetric).toEqual({ castleSec: 60, castleStone: 650 });
    expect(castle.baselines.find((b) => b.id === 'siege-ram-1258')?.valuesByMetric.siegeSec).toBeCloseTo(75.0, 1);
    expect(castle.baselines.find((b) => b.id === 'siege-ele-1744')?.valuesByMetric.siegeSec).toBeCloseTo(78.0, 1);

    // P2-3 NBSP binding checks called out in R1 review
    expect(feudal.rows.find((r) => r.civEn === 'Romans')!.mechanism).toContain(`22.86${NBSP}秒`);
    expect(feudal.rows.find((r) => r.civEn === 'Sicilians')!.mechanism).toContain(`50${NBSP}木`);

    // First TC: ONLY Romans faster
    const fasterFirstTc = castle.rows.filter((r) => {
      const c = r.cells.castleAndTc;
      const ftc = c?.kind === 'numeric' ? c.secondary?.find((s) => s.key === 'firstTcSec') : undefined;
      return ftc?.deltaRaw !== null && ftc?.deltaRaw !== undefined && ftc.deltaRaw < -1e-6;
    });
    expect(fasterFirstTc.map((r) => r.civEn)).toEqual(['Romans']);

    const sic = castle.rows.find((r) => r.civEn === 'Sicilians')!;
    expect(sic.sideBadges?.some((b) => b.label === '城楼 · 单列')).toBe(true);
    expect(sic.groupKeys).toContain('donjon');

    expect(castle.rows.filter((r) => r.groupKeys.includes('armored-ele')).map((r) => r.civEn)).toEqual([
      'Bengalis', 'Dravidians', 'Gurjaras', 'Hindustanis',
    ]);

    // Feudal: Cumans standalone 75.0s, other 55 explicitly na, NO castle siege seconds leaked
    const cumFeud = feudal.rows.find((r) => r.civEn === 'Cumans')!;
    expect(cumFeud.cells.siegeTc?.kind).toBe('numeric');
    if (cumFeud.cells.siegeTc?.kind === 'numeric') {
      expect(cumFeud.cells.siegeTc.primary.rawValue).toBeCloseTo(75.0, 1);
      expect(cumFeud.cells.siegeTc.primary.standaloneReason).toBe('封建期仅库曼可用攻城锤');
      expect(cumFeud.cells.siegeTc.primary.deltaRaw).toBeNull();
    }
    const otherFeud = feudal.rows.filter((r) => r.civEn !== 'Cumans');
    expect(otherFeud).toHaveLength(55);
    for (const r of otherFeud) {
      expect(r.cells.siegeTc).toEqual({ kind: 'na', notApplicableReason: '封建无攻城器' });
      expect(r.evidenceItems.every((e) => !/拆通用城堡城镇中心|装甲战象.*57\.0/u.test(e.dataBasis))).toBe(true);
    }

    // P1-2: Invalid age masks siege column, condition line, siege baselines, siege badges, siege filters & ALL siege evidence
    const badAge = buildNomadCloseComparisonModel(stage1, 3, true);
    expect(badAge.scopeBanner?.status).toBe('ready');
    expect(badAge.activeConditionLine).not.toContain('（城堡）');
    expect(badAge.activeConditionLine).toContain('时代待修正');
    expect(badAge.baselines.map((b) => b.id)).toEqual(['castle-8v', 'first-tc-3v']);
    expect(badAge.groupFilters.map((f) => f.key)).toEqual(['build-bonus', 'donjon']);
    for (const r of badAge.rows) {
      expect(r.cells.siegeTc).toEqual({ kind: 'na', notApplicableReason: '时代参数待修正' });
      expect(r.sideBadges?.some((b) => b.label === '装甲战象' || b.label === '封建可拆')).toBeFalsy();
      expect(r.evidenceItems.every((e) => !/57\.0|75\.0|78\.0|60\.0\s*秒|拆通用城堡|攻城锤/u.test(e.dataBasis))).toBe(true);
      expect(r.evidenceItems.some((e) => e.dataBasis.includes('时代参数待修正，未计入'))).toBe(true);
    }
  });
});
