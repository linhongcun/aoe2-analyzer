/**
 * 阿拉伯高地控坡 56 国定量比较表组装器（issue 2682）。
 * 纯 TS、零 React、零 sim2d-runtime；坏参 tradeBlocked 态彻底停显列 2 与白板弩手依据。
 */
import { civByEn, type Core } from '../../../data';
import {
  buildArabiaHillStatic56,
  buildArabiaHillStaticEvidence,
  type HillStaticTechTier,
} from '../../../domain/strategyArabiaHillStatic';
import type { StrategyAge } from '../../../domain/strategyRoute';
import type { Trees } from '../../../domain/types';
import type {
  StrategyCivComparisonBadge,
  StrategyCivComparisonBaseline,
  StrategyCivComparisonCell,
  StrategyCivComparisonColumn,
  StrategyCivComparisonModel,
  StrategyCivComparisonRow,
  StrategyEvidenceDisclosureItem,
} from '../strategyWorkbenchContract';

const AGE_ZH: Readonly<Record<StrategyAge, string>> = {
  1: '黑暗',
  2: '封建',
  3: '城堡',
  4: '帝王',
};

const FEATURED_CIVS: ReadonlySet<string> = new Set([
  'Tatars', 'Georgians', 'Bohemians', 'Italians', 'Vietnamese', 'Burmese',
  'Britons', 'Ethiopians', 'Mayans', 'Japanese', 'Saracens', 'Koreans',
]);

const fmt2 = (n: number): string => n.toFixed(2);

export interface ArabiaHillComparisonInput {
  readonly core: Core;
  readonly trees: Trees;
  readonly unitId: number;
  readonly age: StrategyAge;
  readonly techTier: HillStaticTechTier;
  readonly tradeBlocked: boolean;
  readonly evidenceByCiv: ReadonlyMap<string, readonly StrategyEvidenceDisclosureItem[]>;
}

export function buildArabiaHillComparisonModel(input: ArabiaHillComparisonInput): StrategyCivComparisonModel {
  const { core, trees, unitId, age, techTier, tradeBlocked, evidenceByCiv } = input;
  // 坏参态传入不存在的单位 ID (-1)，只计算 56 国固有高地倍率与城堡科技树，绝对不调用兵种静态伤害分支
  const staticRes = buildArabiaHillStatic56(core, trees, tradeBlocked ? -1 : unitId, age, techTier);
  const unitZh = !tradeBlocked ? (staticRes.unit?.zh ?? '') : '';
  const hitWord: '发' | '次' = staticRes.isRanged ? '发' : '次';
  const techLabel = techTier === 'full' ? '满科技' : '零科技';
  const hasComparableStatic = !tradeBlocked && staticRes.targetCheck.neutral && staticRes.canAttack;

  const baseDmg = hasComparableStatic ? staticRes.baselineDmgHigh : null;
  const baseHtk = hasComparableStatic ? staticRes.baselineHtkHigh : null;

  const baseline: StrategyCivComparisonBaseline = {
    id: 'hill-vanilla',
    label: '白板基准',
    conditionSummary: tradeBlocked
      ? '居高固有输出 ×1.25 / 承伤 ×0.75 · 兵种条件待修正'
      : hasComparableStatic && baseDmg !== null && baseHtk !== null
        ? `${AGE_ZH[age]}${techLabel}${unitZh} · 居高输出 ×1.25 / 承伤 ×0.75 · 单伤 ${fmt2(baseDmg)} / ${baseHtk} ${hitWord}击杀`
        : `${AGE_ZH[age]}${techLabel}${unitZh} · 居高固有输出 ×1.25 / 承伤 ×0.75 · 无同类可比静态基准`,
    valuesByMetric: {
      highDmgMul: 1.25,
      highDefMul: 0.75,
      dmgHigh: baseDmg,
      htkHigh: baseHtk,
    },
    formattedByMetric: {
      highDmgMul: '×1.25',
      highDefMul: '×0.75',
      dmgHigh: tradeBlocked ? '待修正条件' : (baseDmg !== null ? `${fmt2(baseDmg)} 伤` : '无基准'),
      htkHigh: tradeBlocked ? '待修正条件' : (baseHtk !== null ? `${baseHtk} ${hitWord}` : '无基准'),
    },
  };

  const elevCol: StrategyCivComparisonColumn = {
    key: 'elev',
    label: '居高输出与承伤',
    hint: '固有高地倍率，承伤越低越好。',
    primaryKind: 'numeric',
    primaryMetricKey: 'highDmgMul',
    direction: 'higher-better',
    decimals: 2,
    sortable: true,
  };

  const staticCol: StrategyCivComparisonColumn = {
    key: 'static',
    label: '居高单伤与击杀',
    hint: '单伤按命中计，次数越少越好。单局余血不参与比较。',
    primaryKind: 'numeric',
    primaryMetricKey: 'dmgHigh',
    direction: 'higher-better',
    unit: '伤',
    decimals: 2,
    sortable: hasComparableStatic,
  };

  const isDefaultXbow = !tradeBlocked && unitId === 24 && age === 3 && techTier === 'full';

  const rows: StrategyCivComparisonRow[] = staticRes.rows.map((r) => {
    const civObj = civByEn(r.civEn);
    const hasElevBonus = r.highDmgMul !== 1.25 || r.highDefMul !== 0.75;
    const groupKeys: string[] = [];
    if (hasElevBonus) groupKeys.push('elev-bonus');
    if (!r.hasXbowCastle) groupKeys.push('no-xbow');
    if (!r.hasCavArcherCastle) groupKeys.push('no-ca');
    if (!r.hasThumbRingCastle) groupKeys.push('no-thumb');

    const sideBadges: StrategyCivComparisonBadge[] = [];
    if (r.highDmgMul > 1.25) {
      sideBadges.push({ label: '居高增伤', detail: `居高输出倍率 ×${fmt2(r.highDmgMul)}`, kind: 'unlock' });
    }
    if (r.highDefMul < 0.75) {
      sideBadges.push({ label: '居高减伤', detail: `仅居高承伤 ×${fmt2(r.highDefMul)}，坡下仍 ×${fmt2(r.lowDefMul)}`, kind: 'unlock' });
    }
    if (!r.hasThumbRingCastle) {
      sideBadges.push({ label: '缺扳指', detail: '城堡科技树缺少扳指，单次远程余血受随机命中影响', kind: 'neutral' });
    }

    const mechParts: string[] = [];
    if (r.highDmgMul > 1.25) mechParts.push('居高输出额外 +25%');
    else if (r.highDefMul < 0.75) mechParts.push('仅居高承受坡下攻击减伤，坡下仍 ×1.25');
    else mechParts.push(`城堡攻城：${r.antiRangedSiegeLabel} / ${r.ramLabel}`);
    const mechanism = mechParts.join('；');

    const conditionNote = !tradeBlocked
      ? (!r.hasUnit
          ? `${AGE_ZH[age]}无${unitZh}`
          : r.selfHp !== null && r.selfMa !== null && r.selfPa !== null
            ? `HP ${r.selfHp} · 甲 ${r.selfMa}/${r.selfPa}${r.selfRange !== null && r.selfRange > 1 ? ` · 射程 ${r.selfRange}` : ''}`
            : undefined)
      : `城堡树：弩手${r.hasXbowCastle ? '有' : '无'} · 骑射${r.hasCavArcherCastle ? '有' : '无'} · 扳指${r.hasThumbRingCastle ? '有' : '无'}`;

    const elevCell: StrategyCivComparisonCell = {
      kind: 'numeric',
      primary: {
        key: 'highDmgMul',
        rawValue: r.highDmgMul,
        formattedValue: `×${fmt2(r.highDmgMul)}`,
        unit: '',
        decimals: 2,
        direction: 'higher-better',
        baselineId: 'hill-vanilla',
        deltaRaw: r.highDmgMul - 1.25,
      },
      secondary: [
        {
          key: 'highDefMul',
          label: '承伤',
          rawValue: r.highDefMul,
          formattedValue: `×${fmt2(r.highDefMul)}`,
          unit: '',
          decimals: 2,
          direction: 'lower-better',
          baselineId: 'hill-vanilla',
          deltaRaw: r.highDefMul - 0.75,
        },
      ],
    };

    let staticCell: StrategyCivComparisonCell;
    if (tradeBlocked) {
      staticCell = {
        kind: 'na',
        notApplicableReason: '请先修正无效的单位、时代或科技条件',
      };
    } else if (!r.hasUnit) {
      staticCell = {
        kind: 'na',
        notApplicableReason: `${AGE_ZH[age]}无${unitZh}`,
      };
    } else if (!staticRes.targetCheck.neutral) {
      staticCell = {
        kind: 'na',
        notApplicableReason: '未核实同兵种标靶',
      };
    } else if (!staticRes.canAttack) {
      staticCell = {
        kind: 'na',
        notApplicableReason: '无法普攻',
      };
    } else if (r.dmgHigh !== null && r.htkHigh !== null && baseDmg !== null && baseHtk !== null) {
      staticCell = {
        kind: 'numeric',
        primary: {
          key: 'dmgHigh',
          rawValue: r.dmgHigh,
          formattedValue: `${fmt2(r.dmgHigh)} 伤`,
          unit: '伤',
          decimals: 2,
          direction: 'higher-better',
          baselineId: 'hill-vanilla',
          deltaRaw: r.dmgHigh - baseDmg,
        },
        secondary: [
          {
            key: 'htkHigh',
            label: '击杀',
            rawValue: r.htkHigh,
            formattedValue: `${r.htkHigh} ${hitWord}`,
            unit: hitWord,
            decimals: 0,
            direction: 'lower-better',
            baselineId: 'hill-vanilla',
            deltaRaw: r.htkHigh - baseHtk,
          },
          ...(r.dmgBackHigh !== null && r.htkBackHigh !== null
            ? [{
                key: 'dmgBackHigh',
                label: '反伤',
                rawValue: r.dmgBackHigh,
                formattedValue: `${fmt2(r.dmgBackHigh)} 伤 / ${r.htkBackHigh} ${hitWord}`,
                unit: '伤',
                decimals: 2 as const,
                direction: 'neutral' as const,
                baselineId: null,
                deltaRaw: null,
                neutral: true,
                neutralReason: '标靶反向单次伤害与击杀次数，仅供参考。',
              }]
            : []),
        ],
      };
    } else {
      staticCell = {
        kind: 'na',
        notApplicableReason: '无法计算有限击杀次数',
      };
    }

    const staticEv = buildArabiaHillStaticEvidence(r, unitZh, hitWord, tradeBlocked);
    const extraEv = isDefaultXbow ? (evidenceByCiv.get(r.civEn) ?? []) : [];
    const relevanceScore = (hasElevBonus ? 100 : 0)
      + (hasComparableStatic && r.dmgHigh !== null && baseDmg !== null && r.dmgHigh > baseDmg ? 80 : 0)
      + (FEATURED_CIVS.has(r.civEn) ? 40 : 0)
      + (r.hasUnit && !tradeBlocked ? 10 : 0);

    return {
      civEn: r.civEn,
      civZh: r.civZh,
      py: civObj?.py,
      pyi: civObj?.pyi,
      mechanism,
      conditionNote,
      featured: hasElevBonus || FEATURED_CIVS.has(r.civEn),
      groupKeys,
      relevanceScore,
      cells: { elev: elevCell, static: staticCell },
      sideBadges,
      evidenceItems: extraEv.length > 0 ? [staticEv, ...extraEv] : [staticEv],
    };
  });

  const comparableCount = rows.filter((r) => r.cells.static?.kind === 'numeric').length;
  const activeConditionLine = tradeBlocked
    ? '条件待修正 · 暂不输出兵种静态单伤与击杀'
    : hasComparableStatic
      ? `${AGE_ZH[age]}时代 · ${techLabel} · ${unitZh} · 固定居高静态口径（可比 ${comparableCount}/56 国）`
      : !staticRes.targetCheck.neutral
        ? `${AGE_ZH[age]}时代 · ${techLabel} · ${unitZh} · 固定居高静态口径（可比 0/56 国，可训练 ${staticRes.usableCount}/56 国；未核实通用标靶）`
        : `${AGE_ZH[age]}时代 · ${techLabel} · ${unitZh} · 固定居高静态口径（可比 0/56 国，可训练 ${staticRes.usableCount}/56 国；无法普攻）`;

  const axisOrScopeLine = tradeBlocked
    ? '固有地形倍率仍可查询与搜索；修正单位、时代或科技参数后恢复静态单伤与击杀比较。'
    : '单伤按命中计，击杀次数越少越好；缺失扳指等随机命中仅影响上方单局 2D 余血，余血不进入横向排序。';

  return {
    title: '换个文明会怎样',
    subtitle: '选行只换己方文明。',
    activeConditionLine,
    axisOrScopeLine,
    baselines: [baseline],
    columns: [elevCol, staticCol],
    groupFilters: [
      { key: 'elev-bonus', label: '高地修正' },
      { key: 'no-xbow', label: '缺弩手' },
      { key: 'no-ca', label: '缺骑射' },
      { key: 'no-thumb', label: '缺扳指' },
    ],
    rows,
    initialVisibleCount: 7,
  };
}
