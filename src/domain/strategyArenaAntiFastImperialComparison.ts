/** 竞技场反直帝三路线独立 56 国定量比较表构建器（issue 2681，共用投影与共享 SimContext）。 */
import { civs, type Core } from '../data';
import { calculateConstruction } from './construction';
import { gatherModel } from './realCost';
import { makeSimContext, simulate } from './simulator';
import {
  BREACH_TOOL_LABEL,
  CASTLE_TC_10VIL_ARROWS,
  computePetardDamage,
  computeTcArrowTiers,
  computeVariantSiege,
  GATE_64_ARMS,
  getCivStartStone,
  projectAntiFiBreachTarget,
  projectAntiFiRaidUnitForCiv,
  resolveTrushStoneTechIds,
  type AntiFiState,
} from './strategyArenaAntiFastImperial';
import { techUsableInAge } from './strategyMatrixHelpers';
import type { StrategyInvalidField } from './strategyRoute';
import type { Trees } from './types';
import { unitCost } from './unitCost';
import type {
  StrategyCivComparisonBadge,
  StrategyCivComparisonModel,
  StrategyCivComparisonRow,
  StrategyEvidenceDisclosureItem,
} from './strategyComparisonTypes';

const fmt1 = (n: number) => n.toLocaleString('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const fmt2 = (n: number) => n.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const WALL_117_CASTLE_ARMS: Readonly<Record<number, number>> = { 3: 10, 4: 8, 11: 16, 13: 0, 21: 0, 22: 0 };

function raidTechIdsForBs(core: Core, trees: Trees, civ: string, bs: 0 | 1 | 2): number[] {
  const out = new Set<number>();
  if (bs >= 1) {
    for (const id of [67, 81, 211, 74, 199]) if (techUsableInAge(core, trees, civ, id, 3)) out.add(id);
  }
  if (bs >= 2) {
    for (const id of [68, 76, 82, 212, 200]) if (techUsableInAge(core, trees, civ, id, 3)) out.add(id);
  }
  for (const id of [435, 39, 215]) if (techUsableInAge(core, trees, civ, id, 3)) out.add(id);
  return [...out].sort((a, b) => a - b);
}

export interface AntiFiInvalidFlags {
  readonly planBad: boolean; readonly civBad: boolean; readonly refBad: boolean;
  readonly ftBad: boolean; readonly tbBad: boolean; readonly svBad: boolean; readonly smBad: boolean; readonly flBad: boolean;
  readonly ctBad: boolean; readonly rnBad: boolean; readonly ruBad: boolean; readonly bsBad: boolean; readonly tcaBad: boolean;
  readonly btBad: boolean; readonly bnBad: boolean; readonly bgBad: boolean; readonly btoolBad: boolean; readonly bageBad: boolean;
  readonly trushBuildBad: boolean; readonly trushStoneBad: boolean; readonly trushCovBad: boolean;
  readonly raidUnitBad: boolean; readonly raidWallBad: boolean; readonly raidSurviveBad: boolean;
  readonly breachSpecBad: boolean; readonly breachBlocked: boolean;
}

/** 比较表与结果区共用的反直帝参数有效性判定真源（issue 2681 R2 P1-3）。 */
export function getAntiFiInvalidFlags(invalidParams: ReadonlySet<string>, breachTool?: AntiFiState['btool']): AntiFiInvalidFlags {
  const planBad = invalidParams.has('plan'), civBad = invalidParams.has('civ'), refBad = invalidParams.has('ref');
  const ftBad = invalidParams.has('ft'), tbBad = invalidParams.has('tb'), svBad = invalidParams.has('sv'), smBad = invalidParams.has('sm'), flBad = invalidParams.has('fl');
  const ctBad = invalidParams.has('ct'), rnBad = invalidParams.has('rn'), ruBad = invalidParams.has('ru'), bsBad = invalidParams.has('bs'), tcaBad = invalidParams.has('tca');
  const btBad = invalidParams.has('bt'), bnBad = invalidParams.has('bn'), bgBad = invalidParams.has('bg'), btoolBad = invalidParams.has('btool'), bageBad = invalidParams.has('bage');
  const raidUnitBad = planBad || civBad || ruBad || bsBad;
  const breachSpecBad = planBad || civBad || btoolBad || bageBad;
  return {
    planBad, civBad, refBad, ftBad, tbBad, svBad, smBad, flBad, ctBad, rnBad, ruBad, bsBad, tcaBad, btBad, bnBad, bgBad, btoolBad, bageBad,
    trushBuildBad: planBad || civBad || tbBad,
    trushStoneBad: planBad || civBad || svBad || smBad,
    trushCovBad: planBad || civBad || flBad,
    raidUnitBad,
    raidWallBad: raidUnitBad || rnBad,
    raidSurviveBad: raidUnitBad || tcaBad,
    breachSpecBad,
    breachBlocked: breachSpecBad || bnBad || (breachTool === 'ram' && bgBad),
  };
}

export function buildAntiFiComparisonModel(opts: {
  readonly state: AntiFiState;
  readonly currentCiv: string;
  readonly core: Core;
  readonly trees: Trees;
  readonly ruExplicit: boolean;
  readonly bnExplicit: boolean;
  readonly invalidFields?: readonly StrategyInvalidField[];
  readonly evidenceByCiv: ReadonlyMap<string, readonly StrategyEvidenceDisclosureItem[]>;
}): StrategyCivComparisonModel {
  const { state, currentCiv, core, trees, ruExplicit, bnExplicit, invalidFields = [], evidenceByCiv } = opts;
  const flags = getAntiFiInvalidFlags(new Set(invalidFields.map((f) => f.param)), state.btool);
  const simCtx = makeSimContext(core.techs, trees);

  if (state.plan === 'trush') {
    const buildBad = flags.trushBuildBad;
    const stoneBad = flags.trushStoneBad;
    const vanillaBuild = calculateConstruction({ core, trees }, {
      buildingId: 79, civ: 'Chinese', age: 2, techs: [], builders: String(state.tb),
      baseline: '1', hasTownCenter: true, task: '', walk: '3', farm: '0',
    }).target?.seconds ?? 40;
    const vanillaStoneRate = gatherModel(2, 'Chinese', { walkTiles: 3, techIds: new Set(state.sm >= 1 ? [278] : []) }).rate.stone * 60 * state.sv;

    const rows: StrategyCivComparisonRow[] = civs.map((c) => {
      const isDonjon = c.en === 'Sicilians';
      const bid = isDonjon ? 1665 : 79;
      const b = core.buildingById[bid]!;
      const cost = unitCost(b, c.en, 2, []).cost;
      const buildSec = calculateConstruction({ core, trees }, {
        buildingId: bid, civ: c.en, age: 2, techs: [], builders: String(state.tb),
        baseline: '1', hasTownCenter: true, task: '', walk: '3', farm: '0',
      }).target?.seconds ?? 40;
      const stoneTechs = resolveTrushStoneTechIds(c.en, state.sm);
      const stoneRate = gatherModel(2, c.en, { walkTiles: 3, techIds: new Set(stoneTechs) }).rate.stone * 60 * state.sv;
      const startStone = getCivStartStone(c.en);
      const featured = isDonjon || c.en === 'Koreans' || c.en === 'Bohemians' || c.en === 'Burgundians' || c.en === 'Poles' || startStone > 200;

      const mechParts = [isDonjon ? `城楼 ${Math.round(cost.Wood ?? 50)} 木 ${Math.round(cost.Stone ?? 175)} 石` : `箭塔 ${Math.round(cost.Wood ?? 50)} 木 ${Math.round(cost.Stone ?? 125)} 石`];
      if (startStone > 200) mechParts.push(`起石 ${startStone}`);
      if (c.en === 'Bohemians') mechParts.push('采石术免费');
      if (c.en === 'Burgundians') mechParts.push('可双层采石');
      if (c.en === 'Poles') mechParts.push('采石副产金');
      if (c.en === 'Koreans') mechParts.push('采石提速');

      const hl = evidenceByCiv.get(c.en) ?? [];
      const fallbackEv: StrategyEvidenceDisclosureItem = {
        id: `afi-trush:${c.en}`,
        subject: `${c.zh}封建塔爆`,
        condition: `封建 · ${state.tb} 民建${isDonjon ? '城楼' : '箭塔'} · ${state.sv} 农采石`,
        dataBasis: `建塔 ${fmt2(buildSec)} 秒；采石 ${fmt2(stoneRate)} 石/分；起始 ${startStone} 石。`,
        version: 'DE Update 188329',
        sourceLabel: 'DE 188329 施工与采石数据派生',
        participates: 'calculated',
      };

      return {
        civEn: c.en,
        civZh: c.zh,
        py: c.py,
        pyi: c.pyi,
        mechanism: mechParts.join(' · '),
        featured,
        groupKeys: isDonjon ? ['donjon'] : c.en === 'Koreans' || c.en === 'Bohemians' || c.en === 'Burgundians' || c.en === 'Poles' ? ['stone'] : ['std'],
        relevanceScore: isDonjon ? 98 : c.en === 'Koreans' ? 96 : c.en === 'Bohemians' ? 94 : featured ? 85 : 10,
        cells: {
          build: buildBad
            ? { kind: 'na', notApplicableReason: '施工人数待修正' }
            : {
                kind: 'numeric',
                primary: {
                  key: 'buildSec',
                  rawValue: buildSec,
                  formattedValue: `${fmt2(buildSec)} 秒`,
                  unit: '秒',
                  decimals: 2,
                  direction: 'lower-better',
                  baselineId: isDonjon ? null : 'trush-vanilla',
                  deltaRaw: isDonjon ? null : buildSec - vanillaBuild,
                  ...(isDonjon ? { standaloneReason: '城楼与箭塔的造价和用途不同' } : {}),
                },
              },
          stone: stoneBad
            ? { kind: 'na', notApplicableReason: '采石参数待修正', subNote: `起石 ${startStone}` }
            : {
                kind: 'numeric',
                primary: {
                  key: 'stoneRate',
                  rawValue: stoneRate,
                  formattedValue: `${fmt2(stoneRate)} 石/分`,
                  unit: '石/分',
                  decimals: 2,
                  direction: 'higher-better',
                  baselineId: 'trush-vanilla',
                  deltaRaw: stoneRate - vanillaStoneRate,
                },
                subNote: `起石 ${startStone}`,
              },
        },
        ...(isDonjon ? { sideBadges: [{ label: '城楼体系', kind: 'system' as const }] } : {}),
        evidenceItems: hl.length > 0 ? hl : [fallbackEv],
      };
    });

    return {
      title: '封建塔爆 · 换个文明会怎样',
      subtitle: '选行只换己方文明。',
      activeConditionLine: `当前路线：封建塔爆 · ${buildBad ? '施工人数待修正' : `${state.tb} 民施工`} · ${stoneBad ? '采石参数待修正' : `${state.sv} 农采石`}`,
      axisOrScopeLine: '西西里城楼独列，不与其他 55 国箭塔标差；后方采石速率按共同口径比较。',
      baselines: [{
        id: 'trush-vanilla',
        label: '白板基准',
        conditionSummary: `${buildBad ? '施工人数待修正' : `${state.tb} 民箭塔 ${fmt2(vanillaBuild)} 秒`} · ${stoneBad ? '采石参数待修正' : `${state.sv} 农采石 ${fmt2(vanillaStoneRate)} 石/分`}`,
        valuesByMetric: { buildSec: buildBad ? null : vanillaBuild, stoneRate: stoneBad ? null : vanillaStoneRate },
        formattedByMetric: { buildSec: buildBad ? '待修正' : `${fmt2(vanillaBuild)} 秒`, stoneRate: stoneBad ? '待修正' : `${fmt2(vanillaStoneRate)} 石/分` },
      }],
      columns: [
        { key: 'build', label: buildBad ? '建塔耗时' : `${state.tb} 民建塔`, hint: '用时越短越好 · 城楼单列', primaryKind: 'numeric', direction: 'lower-better', unit: '秒', decimals: 2 },
        { key: 'stone', label: stoneBad ? '后方采石' : `${state.sv} 农采石`, hint: '越快越好', primaryKind: 'numeric', direction: 'higher-better', unit: '石/分', decimals: 2 },
      ],
      groupFilters: [
        { key: 'stone', label: '采石优势' },
        { key: 'donjon', label: '城楼体系' },
      ],
      rows,
      initialVisibleCount: 7,
      ...(buildBad || stoneBad
        ? { scopeBanner: { message: '部分条件待修正，受影响比较列已暂停；不受影响的列已保留。', status: 'ready' as const } }
        : {}),
    };
  }

  if (state.plan === 'raid') {
    const wallBad = flags.raidWallBad;
    const surviveBad = flags.raidSurviveBad;
    const tcTiers = computeTcArrowTiers(simCtx, core);
    const tcSelected = tcTiers.find((t) => t.tier === state.tca) ?? tcTiers[2]!;
    const vanillaTechs = raidTechIdsForBs(core, trees, 'Chinese', state.bs);
    const vanillaWall = computeVariantSiege(simCtx, core, 38, 'Chinese', 3, vanillaTechs, state.rn, 1800, WALL_117_CASTLE_ARMS)?.gameSeconds ?? 133.2;
    const kVanillaStats = simulate(simCtx, core.unitById[38]!, 'Chinese', 3, new Set(vanillaTechs), new Set());
    const vanillaSurvive = kVanillaStats.hp / ((Math.max(1, tcSelected.atk - kVanillaStats.pa) * CASTLE_TC_10VIL_ARROWS) / tcSelected.rof);

    const rows: StrategyCivComparisonRow[] = civs.map((c) => {
      const uid = projectAntiFiRaidUnitForCiv(core, trees, c.en, state.ru, ruExplicit);
      const u = core.unitById[uid]!;
      const techs = raidTechIdsForBs(core, trees, c.en, state.bs);
      const wallRes = computeVariantSiege(simCtx, core, uid, c.en, 3, techs, state.rn, 1800, WALL_117_CASTLE_ARMS);
      const wallSec = wallRes?.gameSeconds ?? 0;
      const stats = simulate(simCtx, u, c.en, 3, new Set(techs), new Set());
      const dmgPerArrow = Math.max(1, tcSelected.atk - stats.pa);
      const dps = (dmgPerArrow * CASTLE_TC_10VIL_ARROWS) / tcSelected.rof;
      const surviveSec = dps > 0 ? stats.hp / dps : 0;
      const isKnight = uid === 38;
      const badges: StrategyCivComparisonBadge[] = [{ label: u.zh, kind: isKnight ? 'neutral' : 'system' }];
      const hl = evidenceByCiv.get(c.en) ?? [];
      const fallbackEv: StrategyEvidenceDisclosureItem = {
        id: `afi-raid:${c.en}`,
        subject: `${c.zh}破墙劫掠`,
        condition: `城堡 · ${state.rn} 名${u.zh} · 箭攻 ${tcSelected.atk}`,
        dataBasis: `破石墙 ${fmt1(wallSec)} 秒；单兵抗箭存活 ${fmt1(surviveSec)} 秒（${Math.round(stats.hp)} HP / 远甲 ${stats.pa}）。`,
        version: 'DE Update 188329',
        sourceLabel: 'DE 188329 攻城与箭雨数据派生',
        participates: 'calculated',
      };

      return {
        civEn: c.en,
        civZh: c.zh,
        py: c.py,
        pyi: c.pyi,
        mechanism: `${u.zh}主力${isKnight ? '（骑士基准可比）' : '（非骑士兵种）'}`,
        featured: uid === 755 || !isKnight || c.en === 'Franks' || c.en === 'Persians' || c.en === 'Lithuanians' || c.en === 'Khitans',
        groupKeys: isKnight ? ['knight'] : ['non-knight'],
        relevanceScore: uid === 755 ? 99 : !isKnight ? 85 : c.en === 'Khitans' ? 92 : 20,
        cells: {
          wall: wallBad
            ? { kind: 'na', notApplicableReason: '主力或科技参数待修正' }
            : {
                kind: 'numeric',
                primary: {
                  key: 'wallSec',
                  rawValue: wallSec,
                  formattedValue: `${fmt1(wallSec)} 秒`,
                  unit: '秒',
                  decimals: 1,
                  direction: 'lower-better',
                  baselineId: isKnight ? 'raid-knight' : null,
                  deltaRaw: isKnight ? wallSec - vanillaWall : null,
                  ...(!isKnight ? { standaloneReason: '非骑士兵种，不套用骑士基准差' } : {}),
                },
              },
          survive: surviveBad
            ? { kind: 'na', notApplicableReason: '箭攻或科技参数待修正' }
            : {
                kind: 'numeric',
                primary: {
                  key: 'surviveSec',
                  rawValue: surviveSec,
                  formattedValue: `${fmt1(surviveSec)} 秒`,
                  unit: '秒',
                  decimals: 1,
                  direction: 'higher-better',
                  baselineId: isKnight ? 'raid-knight' : null,
                  deltaRaw: isKnight ? surviveSec - vanillaSurvive : null,
                  ...(!isKnight ? { standaloneReason: '非骑士兵种，不套用骑士基准差' } : {}),
                },
              },
        },
        sideBadges: badges,
        evidenceItems: hl.length > 0 ? hl : [fallbackEv],
      };
    });

    return {
      title: '破墙劫掠 · 换个文明会怎样',
      subtitle: '选行只换己方文明。',
      activeConditionLine: `当前路线：破墙劫掠 · ${flags.rnBad ? '数量待修正' : `${state.rn} 名主力`} · 铁匠铺 ${flags.bsBad ? '待修正' : `${state.bs} 阶`} · 中心箭攻 ${flags.tcaBad ? '待修正' : tcSelected.atk}`,
      axisOrScopeLine: '非骑士方案单列实值，不套用骑士优劣差。单兵抗箭存活不可外推整队战损。',
      baselines: [{
        id: 'raid-knight',
        label: '骑士白板基准',
        conditionSummary: `${flags.rnBad ? '数量待修正' : `${state.rn} 名骑士`} · 破墙 ${wallBad ? '待修正' : `${fmt1(vanillaWall)} 秒`} · 单兵抗箭 ${surviveBad ? '待修正' : `${fmt1(vanillaSurvive)} 秒`}`,
        valuesByMetric: { wallSec: wallBad ? null : vanillaWall, surviveSec: surviveBad ? null : vanillaSurvive },
        formattedByMetric: { wallSec: wallBad ? '待修正' : `${fmt1(vanillaWall)} 秒`, surviveSec: surviveBad ? '待修正' : `${fmt1(vanillaSurvive)} 秒` },
      }],
      columns: [
        { key: 'wall', label: flags.rnBad ? '主力破石墙' : `${state.rn} 主力破石墙`, hint: '用时越短越好 · 非骑士单列', primaryKind: 'numeric', direction: 'lower-better', unit: '秒', decimals: 1 },
        { key: 'survive', label: '单兵抗箭存活', hint: '越久越好 · 驻 10 民 TC', primaryKind: 'numeric', direction: 'higher-better', unit: '秒', decimals: 1 },
      ],
      groupFilters: [
        { key: 'knight', label: '骑士系' },
        { key: 'non-knight', label: '非骑士系' },
      ],
      rows,
      initialVisibleCount: 7,
      ...(wallBad || surviveBad
        ? { scopeBanner: { message: '部分条件待修正，受影响比较列已暂停；不受影响的列已保留。', status: 'ready' as const } }
        : {}),
    };
  }

  // breach 路线：统一复用 projectAntiFiBreachTarget，保留显式合法 bn (1-20) 并清除战象 bg=0。
  const bnBad = flags.bnBad;
  const bgBad = flags.bgBad && state.btool === 'ram';
  const breachBad = flags.breachSpecBad || bnBad;
  const ramGar = state.btool === 'ram' && !bgBad ? state.bg : 0;
  const ramLoadLabel = bgBad ? '装载待修正' : ramGar > 0 ? `装载 ${ramGar} 步兵` : '空载';
  const ramBaseAge: 2 | 3 = state.btool === 'ram' && currentCiv === 'Cumans' && state.bage === 2 ? 2 : 3;
  const wallBaseHp = ramBaseAge === 2 ? 1080 : 1800;
  const gateBaseHp = ramBaseAge === 2 ? 1650 : 2750;
  const ramBaseBn = bnExplicit && !bnBad ? state.bn : 1;
  const eleBaseBn = bnExplicit && !bnBad ? state.bn : 3;
  const ramBaseWall = computeVariantSiege(simCtx, core, 1258, 'Chinese', 3, [], ramBaseBn, 1800, WALL_117_CASTLE_ARMS, ramGar)?.gameSeconds ?? 65;
  const ramBaseGate = computeVariantSiege(simCtx, core, 1258, 'Chinese', 3, [], ramBaseBn, 2750, GATE_64_ARMS, ramGar)?.gameSeconds ?? 105;
  const eleBaseWall = computeVariantSiege(simCtx, core, 1744, 'Bengalis', 3, [], eleBaseBn, 1800, WALL_117_CASTLE_ARMS, 0)?.gameSeconds ?? 72;
  const eleBaseGate = computeVariantSiege(simCtx, core, 1744, 'Bengalis', 3, [], eleBaseBn, 2750, GATE_64_ARMS, 0)?.gameSeconds ?? 117;

  const rows: StrategyCivComparisonRow[] = civs.map((c) => {
    const proj = projectAntiFiBreachTarget(core, trees, currentCiv, c.en, state.btool, state.bn, ramGar, state.bage, bnExplicit && !bnBad);
    const effAge: 2 | 3 = (proj.btool === 'ram' && c.en === 'Cumans' && proj.bage === 2) || (proj.btool === 'archer' && c.en === 'Saracens') ? 2 : 3;
    const wallHp = effAge === 2 ? 1080 : 1800;
    const gateHp = effAge === 2 ? 1650 : 2750;
    const hasJurchenSe = c.en === 'Jurchens' && effAge === 3 && techUsableInAge(core, trees, c.en, 377, 3);
    const seTech = hasJurchenSe && (proj.btool === 'ram' || proj.btool === 'petard') ? [377] : [];
    const uid = proj.btool === 'ram' ? 1258 : proj.btool === 'elephant' ? 1744 : proj.btool === 'archer' ? 4 : 440;
    const subNote = proj.switched ? `切为${BREACH_TOOL_LABEL[proj.btool]} · ${proj.bn} 台` : undefined;
    const badges: StrategyCivComparisonBadge[] = [{ label: BREACH_TOOL_LABEL[proj.btool], kind: 'system' }];
    const hl = evidenceByCiv.get(c.en) ?? [];
    const rowBlocked = breachBad || (bgBad && proj.btool === 'ram');
    const rowBlockReason = bnBad ? '出动数量待修正' : bgBad && proj.btool === 'ram' ? '驻步兵数量待修正' : '破墙参数待修正';

    if (rowBlocked) {
      const ev: StrategyEvidenceDisclosureItem = {
        id: `afi-breach:${c.en}`,
        subject: `${c.zh}快速破墙（${BREACH_TOOL_LABEL[proj.btool]}）`,
        condition: `${effAge === 2 ? '封建' : '城堡'}（待修正参数）`,
        dataBasis: rowBlockReason,
        version: 'DE Update 188329',
        sourceLabel: 'DE 188329 攻城数据派生',
        participates: 'reference-only',
        uncalculatedReason: rowBlockReason,
      };
      return {
        civEn: c.en, civZh: c.zh, py: c.py, pyi: c.pyi,
        mechanism: `${BREACH_TOOL_LABEL[proj.btool]}${effAge === 2 ? ' · 封建提前' : ''}`,
        featured: c.en === 'Gurjaras' || c.en === 'Celts' || c.en === 'Cumans' || c.en === 'Saracens' || hasJurchenSe || proj.btool === 'elephant',
        groupKeys: [proj.btool],
        relevanceScore: c.en === 'Gurjaras' ? 99 : c.en === 'Celts' ? 96 : proj.btool === 'elephant' ? 90 : c.en === 'Cumans' ? 88 : 20,
        cells: {
          wall: { kind: 'na', notApplicableReason: rowBlockReason },
          gate: { kind: 'na', notApplicableReason: rowBlockReason },
        },
        sideBadges: badges,
        evidenceItems: hl.length > 0 ? hl : [ev],
      };
    }

    if (proj.btool === 'petard') {
      const dmgW = computePetardDamage(WALL_117_CASTLE_ARMS, hasJurchenSe);
      const dmgG = computePetardDamage(GATE_64_ARMS, hasJurchenSe);
      const needW = Math.ceil(wallHp / dmgW);
      const needG = Math.ceil(gateHp / dmgG);
      const ev: StrategyEvidenceDisclosureItem = {
        id: `afi-breach:${c.en}`,
        subject: `${c.zh}快速破墙（爆破兵）`,
        condition: `城堡 · ${proj.bn} 名爆破兵`,
        dataBasis: `石墙需 ${needW} 名（当前 ${proj.bn >= needW ? '足够' : `缺 ${needW - proj.bn} 名`}）；实闭门需 ${needG} 名。`,
        version: 'DE Update 188329',
        sourceLabel: 'DE 188329 瞬爆伤害派生',
        participates: 'calculated',
      };
      return {
        civEn: c.en, civZh: c.zh, py: c.py, pyi: c.pyi,
        mechanism: `${proj.bn} 名爆破兵瞬爆${hasJurchenSe ? '（女真提前攻城技师）' : ''}`,
        featured: hasJurchenSe || c.en === 'Spanish',
        groupKeys: ['petard'],
        relevanceScore: hasJurchenSe ? 95 : c.en === 'Spanish' ? 90 : 30,
        cells: {
          wall: { kind: 'category', categoryLabel: proj.bn >= needW ? `需 ${needW} 名（已够）` : `缺 ${needW - proj.bn} 名（需 ${needW}）`, categoryTone: proj.bn >= needW ? 'good' : 'muted', ...(subNote ? { subNote } : {}) },
          gate: { kind: 'category', categoryLabel: proj.bn >= needG ? `需 ${needG} 名（已够）` : `缺 ${needG - proj.bn} 名（需 ${needG}）`, categoryTone: proj.bn >= needG ? 'good' : 'muted' },
        },
        sideBadges: badges,
        evidenceItems: hl.length > 0 ? hl : [ev],
      };
    }

    const wallSec = computeVariantSiege(simCtx, core, uid, c.en, effAge, seTech, proj.bn, wallHp, WALL_117_CASTLE_ARMS, proj.bg)?.gameSeconds ?? 0;
    const gateSec = computeVariantSiege(simCtx, core, uid, c.en, effAge, seTech, proj.bn, gateHp, GATE_64_ARMS, proj.bg)?.gameSeconds ?? 0;
    const canCmpRam = proj.btool === 'ram' && effAge === 3 && proj.bn === ramBaseBn && proj.bg === ramGar;
    const canCmpEle = proj.btool === 'elephant' && effAge === 3 && proj.bn === eleBaseBn;

    const ev: StrategyEvidenceDisclosureItem = {
      id: `afi-breach:${c.en}`,
      subject: `${c.zh}快速破墙（${BREACH_TOOL_LABEL[proj.btool]}）`,
      condition: `${effAge === 2 ? '封建' : '城堡'} · ${proj.bn} ${BREACH_TOOL_LABEL[proj.btool]}`,
      dataBasis: `石墙 ${fmt1(wallSec)} 秒；实闭门 ${fmt1(gateSec)} 秒。`,
      version: 'DE Update 188329',
      sourceLabel: 'DE 188329 攻城数据派生',
      participates: 'calculated',
    };

    return {
      civEn: c.en, civZh: c.zh, py: c.py, pyi: c.pyi,
      mechanism: `${proj.bn} ${BREACH_TOOL_LABEL[proj.btool]}${proj.bg > 0 ? `（驻 ${proj.bg} 步兵）` : ''}${effAge === 2 ? ' · 封建提前' : ''}`,
      featured: c.en === 'Gurjaras' || c.en === 'Celts' || c.en === 'Cumans' || c.en === 'Saracens' || hasJurchenSe || proj.btool === 'elephant',
      groupKeys: [proj.btool],
      relevanceScore: c.en === 'Gurjaras' ? 99 : c.en === 'Celts' ? 96 : proj.btool === 'elephant' ? 90 : c.en === 'Cumans' ? 88 : 20,
      cells: {
        wall: {
          kind: 'numeric',
          primary: {
            key: 'wallSec',
            rawValue: wallSec,
            formattedValue: `${fmt1(wallSec)} 秒`,
            unit: '秒',
            decimals: 1,
            direction: 'lower-better',
            baselineId: canCmpRam ? 'breach-ram' : canCmpEle ? 'breach-ele' : null,
            deltaRaw: canCmpRam ? wallSec - ramBaseWall : canCmpEle ? wallSec - eleBaseWall : null,
            ...(!canCmpRam && !canCmpEle ? { standaloneReason: '没有同类基准' } : {}),
          },
          ...(subNote ? { subNote } : {}),
        },
        gate: {
          kind: 'numeric',
          primary: {
            key: 'gateSec',
            rawValue: gateSec,
            formattedValue: `${fmt1(gateSec)} 秒`,
            unit: '秒',
            decimals: 1,
            direction: 'lower-better',
            baselineId: canCmpRam ? 'breach-ram' : canCmpEle ? 'breach-ele' : null,
            deltaRaw: canCmpRam ? gateSec - ramBaseGate : canCmpEle ? gateSec - eleBaseGate : null,
            ...(!canCmpRam && !canCmpEle ? { standaloneReason: '没有同类基准' } : {}),
          },
        },
      },
      sideBadges: badges,
      evidenceItems: hl.length > 0 ? hl : [ev],
    };
  });

  return {
    title: '快速破墙 · 换个文明会怎样',
    subtitle: '选行只换己方文明。',
    activeConditionLine: `当前路线：快速破墙 · ${BREACH_TOOL_LABEL[state.btool]} ${bnBad ? '数量待修正' : `${bnExplicit ? state.bn : '默认'} 台`}${state.btool === 'ram' ? (bgBad ? ' · 装载待修正' : state.bg > 0 ? ` · 驻 ${state.bg} 步兵` : ' · 空载') : ''}`,
    axisOrScopeLine: `封建（石墙 1,080 HP / 实闭门 1,650 HP）与城堡（石墙 1,800 HP / 实闭门 2,750 HP）分组计算；当前基准目标石墙 ${wallBaseHp.toLocaleString('zh-CN')} HP / 实闭门 ${gateBaseHp.toLocaleString('zh-CN')} HP（冲车：${ramLoadLabel}）。重攻城互切保留显式合法数量（1–20）。`,
    baselines: [
      {
        id: 'breach-ram',
        label: `攻城锤基准（${ramBaseBn} 台 · ${ramLoadLabel}）`,
        conditionSummary: breachBad || bgBad
          ? '参数待修正'
          : `城堡${ramLoadLabel} · 石墙（1,800 HP）${fmt1(ramBaseWall)} 秒 / 实闭门（2,750 HP）${fmt1(ramBaseGate)} 秒`,
        valuesByMetric: { wallSec: breachBad || bgBad ? null : ramBaseWall, gateSec: breachBad || bgBad ? null : ramBaseGate },
        formattedByMetric: { wallSec: breachBad || bgBad ? '待修正' : `${fmt1(ramBaseWall)} 秒`, gateSec: breachBad || bgBad ? '待修正' : `${fmt1(ramBaseGate)} 秒` },
      },
      {
        id: 'breach-ele',
        label: `装甲战象基准（${eleBaseBn} 头）`,
        conditionSummary: breachBad
          ? '参数待修正'
          : `南亚标准 · 石墙（1,800 HP）${fmt1(eleBaseWall)} 秒 / 实闭门（2,750 HP）${fmt1(eleBaseGate)} 秒`,
        valuesByMetric: { wallSec: breachBad ? null : eleBaseWall, gateSec: breachBad ? null : eleBaseGate },
        formattedByMetric: { wallSec: breachBad ? '待修正' : `${fmt1(eleBaseWall)} 秒`, gateSec: breachBad ? '待修正' : `${fmt1(eleBaseGate)} 秒` },
      },
    ],
    columns: [
      { key: 'wall', label: '石墙', hint: '首击至破墙 · 封建 1,080 / 城堡 1,800 HP', primaryKind: 'numeric', direction: 'lower-better', unit: '秒', decimals: 1 },
      { key: 'gate', label: '实闭门', hint: '护甲 6/6 · 封建 1,650 / 城堡 2,750 HP', primaryKind: 'numeric', direction: 'lower-better', unit: '秒', decimals: 1 },
    ],
    groupFilters: [
      { key: 'ram', label: '攻城锤' },
      { key: 'elephant', label: '装甲战象' },
      { key: 'petard', label: '爆破兵' },
    ],
    rows,
    initialVisibleCount: 7,
    ...(breachBad || bgBad
      ? { scopeBanner: { message: '部分条件待修正，受影响破墙比较项已暂停。', status: 'ready' as const } }
      : {}),
  };
}
