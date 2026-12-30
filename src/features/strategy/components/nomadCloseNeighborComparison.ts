/**
 * 游牧专题二「近邻前置拍堡与拆城」两阶段 56 国比较表构建器（issue 2683，纯函数）。
 * Stage 1 固定首堡/首 TC/城堡拆城与库曼封建攻城锤；Stage 2 仅随时代切换拆城列，严禁封建带出城堡秒数。
 */
import type { Core } from '../../../data';
import { getTopicContent } from '../../../data/mapStrategies';
import { calculateConstruction } from '../../../domain/construction';
import { calculateSiege } from '../../../domain/siege';
import {
  buildNomadCloseMatrix56,
  buildNomadCloseRowEvidence,
  computeNomadClose,
  createDefaultNomadCloseState,
  type NomadCloseMatrixRow,
} from '../../../domain/strategyNomadCloseNeighbor';
import type { StrategyAge } from '../../../domain/strategyRoute';
import type { Trees } from '../../../domain/types';
import { fmt1, fmt2, groupEvidenceByCiv } from '../strategyFormatHelpers';
import type {
  StrategyCivComparisonBadge,
  StrategyCivComparisonCell,
  StrategyCivComparisonModel,
  StrategyCivComparisonRow,
  StrategyEvidenceDisclosureItem,
} from '../strategyWorkbenchContract';

const EPS = 1e-6;
const NBSP = '\u00A0';
const fmtStone = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
const bindUnits = (s: string): string =>
  s.replace(/(\d(?:[.,]\d+)?)\s+(秒|分钟|分|格|木|石|金|食|资|人|民|名|艘|条|头|件|国|台|下|座|HP)/gu, `$1${NBSP}$2`);

export interface NomadCloseComparisonStage1 {
  readonly matrix: readonly NomadCloseMatrixRow[];
  readonly evMapCastle: ReadonlyMap<string, readonly StrategyEvidenceDisclosureItem[]>;
  readonly evMapFeudal: ReadonlyMap<string, readonly StrategyEvidenceDisclosureItem[]>;
  readonly baseFirstTcSec: number;
  readonly baseCastleSec: number;
  readonly baseCastleStone: number;
  readonly baseRamSec: number;
  readonly baseEleSec: number;
  readonly donjonWoodCost: number;
  readonly cumanFeudalRamSec: number | null;
}

export function buildNomadCloseComparisonStage1(
  core: Core,
  trees: Trees,
): NomadCloseComparisonStage1 {
  const topicContent = getTopicContent('nomad', 'close-neighbor')!;
  const matrix = buildNomadCloseMatrix56(core, trees, 3, 8);
  const evMapCastle = groupEvidenceByCiv(topicContent.highlights, core, trees, 3);
  const evMapFeudal = groupEvidenceByCiv(topicContent.highlights, core, trees, 2);

  const firstTcBase = calculateConstruction(
    { core, trees },
    { buildingId: 109, civ: '', age: 1, techs: [], builders: '3', baseline: '1', hasTownCenter: false, task: '', walk: '3', farm: '0' },
  );
  const castleBase = calculateConstruction(
    { core, trees },
    { buildingId: 82, civ: '', age: 3, techs: [], builders: '8', baseline: '1', hasTownCenter: true, task: '', walk: '3', farm: '0' },
  );

  const tc = core.buildingById[109];
  const ram = core.unitById[1258];
  const ele = core.unitById[1744];
  const ramRes = tc && ram ? calculateSiege(ram, tc, 1, '', [], [], { techs: core.techs, trees }, 3, 3) : null;
  const eleRes = tc && ele ? calculateSiege(ele, tc, 1, '', [], [], { techs: core.techs, trees }, 3, 3) : null;
  const cumanFeudal = computeNomadClose(createDefaultNomadCloseState(null, 2), 'Cumans', 2, null, core, trees);

  return {
    matrix,
    evMapCastle,
    evMapFeudal,
    baseFirstTcSec: firstTcBase.target?.seconds ?? 90,
    baseCastleSec: castleBase.target?.seconds ?? 60,
    baseCastleStone: core.buildingById[82]?.cost.Stone ?? 650,
    baseRamSec: ramRes?.verified ? ramRes.gameSeconds : 75,
    baseEleSec: eleRes?.verified ? eleRes.gameSeconds : 78,
    donjonWoodCost: core.buildingById[1665]?.cost.Wood ?? 50,
    cumanFeudalRamSec: cumanFeudal.cumanFeudalRamSec,
  };
}

export function buildNomadCloseComparisonModel(
  stage1: NomadCloseComparisonStage1,
  age: StrategyAge,
  ageInvalid = false,
): StrategyCivComparisonModel {
  const isFeudal = age === 2;
  const {
    matrix,
    evMapCastle,
    evMapFeudal,
    baseFirstTcSec,
    baseCastleSec,
    baseCastleStone,
    baseRamSec,
    baseEleSec,
    donjonWoodCost,
    cumanFeudalRamSec,
  } = stage1;

  const rows: StrategyCivComparisonRow[] = matrix.map((r) => {
    const castleSec = r.castleSec ?? baseCastleSec;
    const firstTcSec = r.firstTcSec ?? baseFirstTcSec;
    const fasterCastle = castleSec < baseCastleSec - EPS;
    const cheaperCastle = r.castleStone < baseCastleStone - EPS;
    const fasterFirstTc = firstTcSec < baseFirstTcSec - EPS;
    const hasBuildBonus = fasterCastle || cheaperCastle || fasterFirstTc;
    const isCumanFeudal = isFeudal && r.civEn === 'Cumans' && cumanFeudalRamSec !== null;

    const castleAndTcCell: StrategyCivComparisonCell = {
      kind: 'numeric',
      primary: {
        key: 'castleSec',
        rawValue: castleSec,
        formattedValue: `${fmt2(castleSec)}${NBSP}秒`,
        unit: '秒',
        decimals: 2,
        minDisplayStep: 0.01,
        direction: 'lower-better',
        baselineId: 'castle-8v',
        deltaRaw: castleSec - baseCastleSec,
      },
      secondary: [
        {
          key: 'castleStone',
          label: '石费',
          rawValue: r.castleStone,
          formattedValue: `${fmtStone(r.castleStone)}${NBSP}石`,
          unit: '石',
          decimals: 1,
          minDisplayStep: 0.1,
          direction: 'lower-better',
          baselineId: 'castle-8v',
          deltaRaw: r.castleStone - baseCastleStone,
        },
        {
          key: 'firstTcSec',
          label: '首 TC',
          rawValue: firstTcSec,
          formattedValue: `${fmt2(firstTcSec)}${NBSP}秒`,
          unit: '秒',
          decimals: 2,
          minDisplayStep: 0.01,
          direction: 'lower-better',
          baselineId: 'first-tc-3v',
          deltaRaw: firstTcSec - baseFirstTcSec,
        },
      ],
    };

    let siegeCell: StrategyCivComparisonCell;
    let fasterSiege = false;
    if (ageInvalid) {
      siegeCell = {
        kind: 'na',
        notApplicableReason: '时代参数待修正',
      };
    } else if (isFeudal) {
      if (isCumanFeudal) {
        siegeCell = {
          kind: 'numeric',
          primary: {
            key: 'siegeSec',
            rawValue: cumanFeudalRamSec,
            formattedValue: `${fmt1(cumanFeudalRamSec)}${NBSP}秒`,
            unit: '秒',
            decimals: 1,
            minDisplayStep: 0.1,
            direction: 'lower-better',
            baselineId: null,
            deltaRaw: null,
            standaloneReason: '封建期仅库曼可用攻城锤',
          },
          subNote: '封建通用城镇中心',
        };
      } else {
        siegeCell = {
          kind: 'na',
          notApplicableReason: '封建无攻城器',
        };
      }
    } else if (r.siegeSec !== null) {
      const baseId = r.hasBatteringRam ? 'siege-ram-1258' : 'siege-ele-1744';
      const baseVal = r.hasBatteringRam ? baseRamSec : baseEleSec;
      fasterSiege = r.siegeSec < baseVal - EPS;
      siegeCell = {
        kind: 'numeric',
        primary: {
          key: 'siegeSec',
          rawValue: r.siegeSec,
          formattedValue: `${fmt1(r.siegeSec)}${NBSP}秒`,
          unit: '秒',
          decimals: 1,
          minDisplayStep: 0.1,
          direction: 'lower-better',
          baselineId: baseId,
          deltaRaw: r.siegeSec - baseVal,
        },
        subNote: r.hasBatteringRam ? '攻城锤' : '装甲战象',
      };
    } else {
      siegeCell = {
        kind: 'na',
        notApplicableReason: '暂无已核实拆城数据',
      };
    }

    const sideBadges: StrategyCivComparisonBadge[] = [];
    if (r.hasDonjon) {
      sideBadges.push({
        label: '城楼 · 单列',
        detail: `无箭塔，城楼 ${fmt2(r.towerSec ?? 25)}${NBSP}秒 / ${fmtStone(r.towerStone)}${NBSP}石 / ${donjonWoodCost}${NBSP}木`,
        kind: 'system',
      });
    }
    if (!ageInvalid && !r.hasBatteringRam) {
      sideBadges.push({
        label: '装甲战象',
        detail: '城堡期以装甲战象独立计秒',
        kind: 'system',
      });
    }
    if (!ageInvalid && isCumanFeudal) {
      sideBadges.push({ label: '封建可拆', detail: '封建期唯一可用攻城锤', kind: 'unlock' });
    }
    if (r.startStone > 200) {
      sideBadges.push({ label: `起石 ${r.startStone}`, kind: 'neutral' });
    }

    const groupKeys: string[] = [];
    if (hasBuildBonus) groupKeys.push('build-bonus');
    if (r.hasDonjon) groupKeys.push('donjon');
    if (!ageInvalid && !r.hasBatteringRam) groupKeys.push('armored-ele');
    if (!ageInvalid && r.civEn === 'Cumans') groupKeys.push('feudal-ram');

    const mechParts: string[] = [];
    if (fasterFirstTc) mechParts.push(`首 TC ${fmt2(firstTcSec)}${NBSP}秒（仅罗马加速）`);
    if (fasterCastle) mechParts.push(`首堡 ${fmt2(castleSec)}${NBSP}秒（建筑加速）`);
    if (cheaperCastle) mechParts.push(`首堡石费 ${fmtStone(r.castleStone)}${NBSP}石`);
    if (r.hasDonjon) {
      mechParts.push(`无箭塔，城楼单列（${fmt2(r.towerSec ?? 25)}${NBSP}秒 / ${fmtStone(r.towerStone)}${NBSP}石 / ${donjonWoodCost}${NBSP}木）`);
    } else {
      mechParts.push(`箭塔 ${fmt2(r.towerSec ?? 24)}${NBSP}秒 / ${fmtStone(r.towerStone)}${NBSP}石`);
    }
    if (ageInvalid) mechParts.push('拆城待修正时代参数');
    else if (isCumanFeudal) mechParts.push('封建可用攻城锤');
    else if (isFeudal) mechParts.push('封建无攻城器');
    else if (!r.hasBatteringRam) mechParts.push('城堡改用装甲战象拆城');
    else if (fasterSiege) mechParts.push('攻城锤拆城更快');

    // 无效时代与封建期严禁调用 buildNomadCloseRowEvidence 或混入城堡拆城依据。
    const evidenceItems: StrategyEvidenceDisclosureItem[] = (
      ageInvalid
        ? [
            {
              id: `row-age-invalid:${r.civEn}`,
              subject: `${r.civZh}固定施工参考`,
              condition: `开局 3${NBSP}民首 TC 与城堡期 8${NBSP}民首堡参考（时代待修正，拆城已暂停）`,
              dataBasis: `首 TC ${fmt2(firstTcSec)}${NBSP}秒，${r.hasDonjon ? `城楼 ${fmt2(r.towerSec ?? 25)}${NBSP}秒（${fmtStone(r.towerStone)}${NBSP}石 / ${donjonWoodCost}${NBSP}木）` : `瞭望箭塔 ${fmt2(r.towerSec ?? 24)}${NBSP}秒（${fmtStone(r.towerStone)}${NBSP}石）`}；首堡参考（城堡 8${NBSP}民）${fmt2(castleSec)}${NBSP}秒（${fmtStone(r.castleStone)}${NBSP}石），起石 ${r.startStone}；拆通用城镇中心：时代参数待修正，未计入。`,
              version: 'DE Update 188329',
              sourceLabel: '游戏数据施工工期与起始石料',
              participates: 'calculated' as const,
            },
          ]
        : isFeudal
          ? [
              ...(evMapFeudal.get(r.civEn) ?? []).filter((e) => !/拆通用城堡城镇中心/u.test(e.dataBasis)),
              {
                id: `row-feudal:${r.civEn}`,
                subject: `${r.civZh}落基施工与封建拆城`,
                condition: `开局 3${NBSP}民首 TC、城堡期 8${NBSP}民首堡参考及封建拆城准入`,
                dataBasis: `首 TC ${fmt2(firstTcSec)}${NBSP}秒，${r.hasDonjon ? `城楼 ${fmt2(r.towerSec ?? 25)}${NBSP}秒（${fmtStone(r.towerStone)}${NBSP}石 / ${donjonWoodCost}${NBSP}木）` : `瞭望箭塔 ${fmt2(r.towerSec ?? 24)}${NBSP}秒（${fmtStone(r.towerStone)}${NBSP}石）`}；首堡参考（城堡 8${NBSP}民，封建不可建）${fmt2(castleSec)}${NBSP}秒（${fmtStone(r.castleStone)}${NBSP}石），起石 ${r.startStone}；封建拆通用城镇中心：${isCumanFeudal ? `攻城锤 ${fmt1(cumanFeudalRamSec)}${NBSP}秒（唯一可用）` : '不适用（封建无攻城器）'}。`,
                version: 'DE Update 188329',
                sourceLabel: '游戏数据施工工期、起始石料与封建攻城准入',
                participates: 'calculated' as const,
              },
            ]
          : [...(evMapCastle.get(r.civEn) ?? []), buildNomadCloseRowEvidence(r)]
    ).map((e) => ({ ...e, condition: bindUnits(e.condition), dataBasis: bindUnits(e.dataBasis) }));

    const featured = ageInvalid
      ? hasBuildBonus || r.hasDonjon || r.startStone > 200
      : hasBuildBonus || r.hasDonjon || !r.hasBatteringRam || fasterSiege || r.civEn === 'Cumans' || r.startStone > 200;
    const relevanceScore =
      (fasterFirstTc ? 90 : 0) +
      (!ageInvalid && isCumanFeudal ? 85 : 0) +
      (fasterCastle || cheaperCastle ? 60 : 0) +
      (!ageInvalid && fasterSiege ? 55 : 0) +
      (r.hasDonjon ? 40 : 0) +
      (!ageInvalid && !r.hasBatteringRam ? 35 : 0) +
      (r.startStone > 200 ? 15 : 0);

    return {
      civEn: r.civEn,
      civZh: r.civZh,
      mechanism: mechParts.join('；'),
      conditionNote: `起石 ${r.startStone} · ${r.hasDonjon ? '城楼替代箭塔' : '瞭望箭塔'}`,
      featured,
      groupKeys,
      relevanceScore,
      cells: {
        castleAndTc: castleAndTcCell,
        siegeTc: siegeCell,
      },
      ...(sideBadges.length > 0 ? { sideBadges } : {}),
      evidenceItems,
    };
  });

  // scopeBanner 在参数错误时用 status='ready'，避免与顶部壳层横幅同时触发两个 role="alert"（与竞技场专题一致）。
  return {
    title: '换个文明会怎样',
    subtitle: '选行只换己方文明，首堡与首座城镇中心参考不受左侧人数影响。',
    activeConditionLine: ageInvalid
      ? `首堡按城堡时代 8${NBSP}民，首座城镇中心按开局 3${NBSP}民。拆城按当前时代（时代待修正，已暂停拆城对比）。`
      : `首堡按城堡时代 8${NBSP}民，首座城镇中心按开局 3${NBSP}民。拆城按当前时代（${isFeudal ? '封建' : '城堡'}）。`,
    axisOrScopeLine: ageInvalid
      ? '工期与石费越低越好；时代参数无效，已暂停单台拆城镇中心对比与基准。'
      : isFeudal
        ? '工期与拆城秒数越低越好。封建仅库曼可用攻城锤，其余 55 国不适用。'
        : '工期、石费与拆城秒数越低越好。攻城锤与南亚装甲战象分设独立基准。',
    ...(ageInvalid
      ? {
          scopeBanner: {
            message: '当前时代参数无效，已暂停单台拆城镇中心对比与基准（保留固定首堡与首座城镇中心参考）。',
            status: 'ready' as const,
          },
        }
      : {}),
    baselines: [
      {
        id: 'castle-8v',
        label: '首堡基准',
        conditionSummary: `城堡 8${NBSP}民首堡 ${fmt2(baseCastleSec)}${NBSP}秒 / ${fmtStone(baseCastleStone)}${NBSP}石`,
        valuesByMetric: { castleSec: baseCastleSec, castleStone: baseCastleStone },
        formattedByMetric: { castleSec: `${fmt2(baseCastleSec)}${NBSP}秒`, castleStone: `${fmtStone(baseCastleStone)}${NBSP}石` },
      },
      {
        id: 'first-tc-3v',
        label: '首 TC 基准',
        conditionSummary: `开局 3${NBSP}民首座城镇中心 ${fmt2(baseFirstTcSec)}${NBSP}秒`,
        valuesByMetric: { firstTcSec: baseFirstTcSec },
        formattedByMetric: { firstTcSec: `${fmt2(baseFirstTcSec)}${NBSP}秒` },
      },
      ...(!ageInvalid && !isFeudal
        ? [
            {
              id: 'siege-ram-1258',
              label: '攻城锤基准',
              conditionSummary: `52${NBSP}国城堡单台拆通用 TC ${fmt1(baseRamSec)}${NBSP}秒`,
              valuesByMetric: { siegeSec: baseRamSec },
              formattedByMetric: { siegeSec: `${fmt1(baseRamSec)}${NBSP}秒` },
            },
            {
              id: 'siege-ele-1744',
              label: '装甲战象基准',
              conditionSummary: `4${NBSP}南亚城堡单台拆通用 TC ${fmt1(baseEleSec)}${NBSP}秒`,
              valuesByMetric: { siegeSec: baseEleSec },
              formattedByMetric: { siegeSec: `${fmt1(baseEleSec)}${NBSP}秒` },
            },
          ]
        : []),
    ],
    columns: [
      {
        key: 'castleAndTc',
        label: '首堡与首座城镇中心',
        hint: `城堡 8${NBSP}民 / 开局 3${NBSP}民`,
        primaryKind: 'numeric',
        primaryMetricKey: 'castleSec',
        unit: '秒',
        decimals: 2,
        direction: 'lower-better',
      },
      {
        key: 'siegeTc',
        label: '单台拆城镇中心',
        hint: ageInvalid ? '时代待修正' : isFeudal ? '封建仅库曼可拆' : '冲车与战象分基准',
        primaryKind: 'numeric',
        primaryMetricKey: 'siegeSec',
        unit: '秒',
        decimals: 1,
        direction: 'lower-better',
      },
    ],
    groupFilters: [
      { key: 'build-bonus', label: '施工有加成' },
      { key: 'donjon', label: '城楼' },
      ...(!ageInvalid ? [{ key: 'armored-ele', label: '装甲战象' }, { key: 'feudal-ram', label: '封建可拆' }] : []),
    ],
    rows,
    initialVisibleCount: 7,
  };
}
