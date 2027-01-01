/**
 * 黑森林专题一「窄口封墙与决战推进」56 国定量比较表构建器（issue 2683，纯函数）。
 * 跨时代实算 3 民单段石墙 0/56 差异，固定以帝王推进准入 + 3 民石墙对照。
 */
import type { Core } from '../../../data';
import { getTopicContent } from '../../../data/mapStrategies';
import { calculateConstruction } from '../../../domain/construction';
import {
  buildBfChokeMatrix56,
  buildBfChokeRowEvidence,
  type BfChokeMatrixRow,
} from '../../../domain/strategyBlackForestChoke';
import { buildBfChokeComparisonFirepowerText } from '../../../domain/strategyBlackForestChokeFirepowerText';
import type { Trees } from '../../../domain/types';
import { fmt2, groupEvidenceByCiv } from '../strategyFormatHelpers';
import type {
  StrategyCivComparisonBadge,
  StrategyCivComparisonCell,
  StrategyCivComparisonModel,
  StrategyCivComparisonRow,
} from '../strategyWorkbenchContract';

const EPS = 1e-9;

const NBSP = '\u00A0';
const bindUnits = (s: string): string =>
  s.replace(/(\d(?:[.,]\d+)?)\s+(秒|分钟|分|格|发|木|石|金|食|资|人|民|名|艘|条|头|件|国|台|下|座|HP)/gu, `$1${NBSP}$2`);

function fmtCost(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

function resolvePushTier(r: BfChokeMatrixRow): {
  readonly label: string;
  readonly tone: 'good' | 'accent' | 'neutral' | 'muted';
  readonly sortRank: number;
  readonly mangonelOnly: boolean;
} {
  if (r.hasSiegeOnager) return { label: '重投', tone: 'good', sortRank: 1, mangonelOnly: false };
  if (r.hasHeavyRocketCart) return { label: '重火箭', tone: 'accent', sortRank: 2, mangonelOnly: false };
  if (r.hasOnager) return { label: '中投', tone: 'neutral', sortRank: 3, mangonelOnly: false };
  return { label: '仅轻投', tone: 'muted', sortRank: 4, mangonelOnly: true };
}

function resolveRangedSummary(r: BfChokeMatrixRow): string {
  const parts: string[] = [];
  if (r.hasHoufnice) parts.push('榴弹炮');
  else if (r.hasBombardCannon) parts.push('手推炮');
  if (r.hasSiegeEngineers) parts.push('攻城技师');
  if (r.hasTractionTrebuchet) parts.push('牵引抛石机');
  else if (r.hasTrebuchet) parts.push('巨投');
  return parts.length > 0 ? parts.join('、') : '—';
}

export function buildBlackForestChokeComparisonModel(
  core: Core,
  trees: Trees,
): StrategyCivComparisonModel {
  const topicContent = getTopicContent('black-forest', 'chokepoint')!;
  const matrix = buildBfChokeMatrix56(core, trees, 4, 3);
  const evMap = groupEvidenceByCiv(topicContent.highlights, core, trees, 4);

  const vanillaCons = calculateConstruction(
    { core, trees },
    {
      buildingId: 117,
      civ: '',
      age: 4,
      techs: [],
      builders: '3',
      baseline: '1',
      hasTownCenter: true,
      task: '',
      walk: '3',
      farm: '0',
    },
  );
  const baseSec = vanillaCons.target?.seconds ?? 6;
  const baseStone = core.buildingById[117]?.cost.Stone ?? 5;

  const rows: StrategyCivComparisonRow[] = matrix.map((r) => {
    const push = resolvePushTier(r);
    const rangedTxt = resolveRangedSummary(r);
    const fasterSec = r.hasStoneWall && r.wallSecPerTile !== null && r.wallSecPerTile < baseSec - EPS;
    const cheaperStone = r.hasStoneWall && r.wallUnitCost < baseStone - EPS;
    const hasWallBonus = fasterSec || cheaperStone;

    const stoneCell: StrategyCivComparisonCell =
      r.hasStoneWall && r.wallSecPerTile !== null
        ? {
            kind: 'numeric',
            primary: {
              key: 'secPerTile',
              rawValue: r.wallSecPerTile,
              formattedValue: `${fmt2(r.wallSecPerTile)}${NBSP}秒`,
              unit: '秒',
              decimals: 2,
              minDisplayStep: 0.01,
              direction: 'lower-better',
              baselineId: 'stone-wall-3v',
              deltaRaw: r.wallSecPerTile - baseSec,
            },
            secondary: [
              {
                key: 'stoneCost',
                label: '石费',
                rawValue: r.wallUnitCost,
                formattedValue: `${fmtCost(r.wallUnitCost)}${NBSP}石`,
                unit: '石',
                decimals: 1,
                minDisplayStep: 0.1,
                direction: 'lower-better',
                baselineId: 'stone-wall-3v',
                deltaRaw: r.wallUnitCost - baseStone,
              },
            ],
          }
        : {
            kind: 'na',
            notApplicableReason: '无石墙，改木栅栏',
            subNote: `木栅栏 ${r.wallSecPerTile !== null ? `${fmt2(r.wallSecPerTile)}${NBSP}秒` : '—'} / ${fmtCost(r.wallUnitCost)}${NBSP}木`,
          };

    const fpText = buildBfChokeComparisonFirepowerText(r.firepower);
    const pushSubParts: string[] = [];
    if (fpText.shortPhrase) pushSubParts.push(bindUnits(fpText.shortPhrase));
    pushSubParts.push(`远射：${rangedTxt}`);

    const pushCell: StrategyCivComparisonCell = {
      kind: 'category',
      categoryLabel: push.label,
      categoryTone: push.tone,
      sortRank: push.sortRank,
      subNote: pushSubParts.join(' · '),
    };

    const sideBadges: StrategyCivComparisonBadge[] = [];
    if (r.teamWallDiscountApplied) {
      sideBadges.push({ label: '团队墙费 −50%', detail: '玛雅团队加成也适用于己方', kind: 'unlock' });
    }
    if (!r.hasFortifiedWall) {
      sideBadges.push({ label: '无垛墙', detail: '不可研发垛墙', kind: 'neutral' });
    }
    if (r.hasTractionTrebuchet) {
      sideBadges.push({ label: '牵引抛石机', detail: '替代巨型投石机（蜀/魏/吴）', kind: 'system' });
    }

    const groupKeys: string[] = [];
    if (hasWallBonus) groupKeys.push('wall-bonus');
    if (!r.hasStoneWall) groupKeys.push('no-stone');
    if (!r.hasFortifiedWall) groupKeys.push('no-fortified');
    if (r.hasTractionTrebuchet) groupKeys.push('traction-treb');
    if (push.mangonelOnly) groupKeys.push('mangonel-only');

    const mechParts: string[] = [];
    if (!r.hasStoneWall) {
      mechParts.push(`无石墙，改木栅栏（${r.wallSecPerTile !== null ? `${fmt2(r.wallSecPerTile)}${NBSP}秒` : '—'} / ${fmtCost(r.wallUnitCost)}${NBSP}木）`);
    } else if (fasterSec) {
      mechParts.push(`3${NBSP}民单段石墙 ${fmt2(r.wallSecPerTile!)}${NBSP}秒（建筑加速）`);
    } else if (cheaperStone) {
      mechParts.push(`3${NBSP}民单段石墙 ${fmtCost(r.wallUnitCost)}${NBSP}石（石费减免）`);
    } else {
      mechParts.push(`石墙基准 ${fmt2(r.wallSecPerTile ?? baseSec)}${NBSP}秒 / ${fmtCost(r.wallUnitCost)}${NBSP}石`);
    }
    if (push.mangonelOnly) mechParts.push('无中投/重投/火箭推车');
    else if (r.hasHeavyRocketCart) mechParts.push('重型火箭推车替代投石车系');
    else if (r.hasHeavyScorpion) mechParts.push('含重弩炮直线贯穿');
    if (fpText.mechanismNote) mechParts.push(bindUnits(fpText.mechanismNote));

    const hl = evMap.get(r.civEn) ?? [];
    const baseEv = buildBfChokeRowEvidence(r);
    const fpEvRaw = fpText.evidenceSentences.join('');
    const fpUnmodeledMatch = fpEvRaw.match(/([^。]*未(?:计入|核实)。)$/u);
    const fpCalculated = fpUnmodeledMatch ? fpEvRaw.slice(0, fpUnmodeledMatch.index) : fpEvRaw;
    const fpUnmodeled = fpUnmodeledMatch ? fpUnmodeledMatch[1]! : '';
    const fpEvNote = fpEvRaw
      ? `${fpCalculated}上述炮火指标已计入（不影响封墙工期和花费）。${fpUnmodeled ? `另注：${fpUnmodeled}` : ''}`
      : '';
    const mergedDataBasis = fpEvNote ? `${baseEv.dataBasis} ${fpEvNote}` : baseEv.dataBasis;
    const boundBaseEv = {
      ...baseEv,
      condition: bindUnits(baseEv.condition),
      dataBasis: bindUnits(mergedDataBasis),
    };
    const seenEvSubjects = new Set<string>([boundBaseEv.subject]);
    const extraHl = hl
      .map((e) => ({ ...e, condition: bindUnits(e.condition), dataBasis: bindUnits(e.dataBasis) }))
      .filter((e) => {
        if (seenEvSubjects.has(e.subject)) return false;
        seenEvSubjects.add(e.subject);
        return true;
      });
    const featured = hasWallBonus || !r.hasStoneWall || push.mangonelOnly || r.hasTractionTrebuchet || r.firepower.isTierA || hl.length > 0;
    const relevanceScore =
      (hasWallBonus ? 50 : 0) +
      (!r.hasStoneWall ? 40 : 0) +
      (r.firepower.isTierA ? 35 : 0) +
      (push.mangonelOnly ? 30 : 0) +
      (r.hasTractionTrebuchet ? 25 : 0) +
      (hl.length > 0 ? 15 : 0);

    return {
      civEn: r.civEn,
      civZh: r.civZh,
      mechanism: mechParts.join('；'),
      conditionNote: `垛墙${r.hasFortifiedWall ? '可研' : '无'} · ${rangedTxt}`,
      featured,
      groupKeys,
      relevanceScore,
      cells: {
        stoneWall: stoneCell,
        imperialPush: pushCell,
      },
      ...(sideBadges.length > 0 ? { sideBadges } : {}),
      evidenceItems: [...extraHl, boundBaseEv],
    };
  });

  return {
    title: '换个文明会怎样',
    subtitle: '选行只换己方文明。',
    activeConditionLine: `固定条件为有城镇中心时 3${NBSP}民修一段石墙。推进与远射按帝王时代的最高阶单位和所列科技计算。`,
    axisOrScopeLine: `3${NBSP}民单段石墙，工期和石费越低越好。推进按帝王准入。`,
    baselines: [
      {
        id: 'stone-wall-3v',
        label: '白板基准',
        conditionSummary: `有城镇中心下 3${NBSP}民单段石墙 ${fmt2(baseSec)}${NBSP}秒 / ${fmtCost(baseStone)}${NBSP}石`,
        valuesByMetric: { secPerTile: baseSec, stoneCost: baseStone },
        formattedByMetric: { secPerTile: `${fmt2(baseSec)}${NBSP}秒`, stoneCost: `${fmtCost(baseStone)}${NBSP}石` },
      },
    ],
    columns: [
      {
        key: 'stoneWall',
        label: '3 民单段石墙',
        hint: '工期和石费越低越好',
        primaryKind: 'numeric',
        primaryMetricKey: 'secPerTile',
        unit: '秒',
        decimals: 2,
        direction: 'lower-better',
      },
      {
        key: 'imperialPush',
        label: '帝王推进',
        hint: '按梯队排序，远射另注',
        primaryKind: 'category',
      },
    ],
    groupFilters: [
      { key: 'wall-bonus', label: '封墙有加成' },
      { key: 'no-stone', label: '无石墙' },
      { key: 'no-fortified', label: '无垛墙' },
      { key: 'traction-treb', label: '牵引抛石机' },
      { key: 'mangonel-only', label: '仅轻投' },
    ],
    rows,
    initialVisibleCount: 7,
  };
}
