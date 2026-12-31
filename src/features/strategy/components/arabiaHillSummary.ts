/**
 * 阿拉伯高地控坡结论主句、三档站位卡与随机命中措辞纯格式化模块（issue 2682）。
 * 严格先验可攻击与有限正 HTK 再比大小；按 simStatus 分支判别，零 Infinity / NaN / null / 假余血。
 */
import type { Core } from '../../../data';
import type { ArabiaHillComputation, HillPosition, HillScenarioOutcome } from '../../../domain/strategyArabiaHill';
import { techUsableInAge } from '../../../domain/strategyMatrixHelpers';
import type { StrategyAge } from '../../../domain/strategyRoute';
import type { Trees } from '../../../domain/types';

export const HILL_ELEV_TITLE: Readonly<Record<HillPosition, string>> = {
  high: '己方居高',
  flat: '平地基准',
  low: '己方坡下',
};

export interface HillCardView {
  readonly pos: HillPosition;
  readonly title: string;
  readonly selected: boolean;
  readonly badgeText: string | null;
  readonly mulText: string;
  readonly dmgText: string;
  readonly htkText: string;
  readonly outcomeLabel: string;
  readonly hpText: string;
  readonly reverseText: string;
  readonly durationText: string;
  readonly tone: 'good' | 'warn' | 'bad' | 'neutral';
}

export interface HillSummaryView {
  readonly headline: string;
  readonly subline: string;
  readonly hitWord: '发' | '次';
  readonly randomNotice: string | null;
  readonly cards: readonly [HillCardView, HillCardView, HillCardView];
  readonly activeDiffNote: string;
}

const fmt2 = (n: number): string => n.toFixed(2);
const isFinitePos = (n: number): boolean => Number.isFinite(n) && n > 0;
const THUMB_RING_TECH_ID = 437;

function formatScenarioCard(
  sc: HillScenarioOutcome,
  selectedPos: HillPosition,
  canRun2dDuel: boolean,
  neutralTarget: boolean,
  hitWord: '发' | '次',
): HillCardView {
  const selected = sc.pos === selectedPos;
  const badgeText = selected ? (canRun2dDuel ? '当前带入 PK' : '当前站位') : null;
  const mulText = `×${fmt2(sc.kAB)} / ×${fmt2(sc.kBA)}`;

  const hasFwdStatic = neutralTarget && isFinitePos(sc.dmgAB) && isFinitePos(sc.htkAB);
  const dmgText = hasFwdStatic ? `${fmt2(sc.dmgAB)} 伤` : '—';
  const htkText = !neutralTarget
    ? '—'
    : sc.simStatus === 'both-no-attack'
      ? '无法普攻'
      : hasFwdStatic
        ? `${sc.htkAB} ${hitWord}击杀`
        : '—';

  const hasRevStatic = neutralTarget && isFinitePos(sc.dmgBA) && isFinitePos(sc.htkBA);
  const reverseText = hasRevStatic
    ? `标靶反伤 ${fmt2(sc.dmgBA)} 伤 / ${sc.htkBA} ${hitWord}`
    : neutralTarget
      ? '标靶无法反击或未估算'
      : '未核实标靶，不计反伤';

  const durationText = sc.durationSec !== null && Number.isFinite(sc.durationSec)
    ? `${fmt2(sc.durationSec)} 秒`
    : '—';

  let outcomeLabel: string;
  let hpText: string;
  let tone: HillCardView['tone'] = 'neutral';

  switch (sc.simStatus) {
    case 'win':
      if (sc.winner === 'a' && sc.hpLeftA !== null && Number.isFinite(sc.hpLeftA)) {
        outcomeLabel = '己方胜';
        hpText = `${fmt2(sc.hpLeftA)} HP`;
        tone = 'good';
      } else if (sc.winner === 'b' && sc.hpLeftB !== null && Number.isFinite(sc.hpLeftB)) {
        outcomeLabel = '标靶胜';
        hpText = `${fmt2(sc.hpLeftB)} HP`;
        tone = 'bad';
      } else {
        outcomeLabel = '未分胜负';
        hpText = '—';
      }
      break;
    case 'draw':
      outcomeLabel = '同归于尽';
      hpText = '0.00 HP';
      tone = 'warn';
      break;
    case 'both-no-attack':
      outcomeLabel = '双方均无法普攻';
      hpText = '无 2D 实跑';
      break;
    case 'fallback':
      outcomeLabel = '仅静态伤害';
      hpText = '暂无法估算余血';
      tone = 'warn';
      break;
    case 'timeout':
      outcomeLabel = '时限内未分胜负';
      if (
        sc.hpLeftA !== null && Number.isFinite(sc.hpLeftA)
        && sc.hpLeftB !== null && Number.isFinite(sc.hpLeftB)
      ) {
        hpText = `己 ${fmt2(sc.hpLeftA)} / 靶 ${fmt2(sc.hpLeftB)} HP`;
      } else {
        hpText = '未分胜负';
      }
      tone = 'warn';
      break;
    case 'unverified-target':
      outcomeLabel = '未核实通用标靶';
      hpText = '暂不复验';
      break;
    default:
      outcomeLabel = '双方脱离交战';
      hpText = '未分胜负';
      tone = 'warn';
      break;
  }

  return {
    pos: sc.pos,
    title: HILL_ELEV_TITLE[sc.pos],
    selected,
    badgeText,
    mulText,
    dmgText,
    htkText,
    outcomeLabel,
    hpText,
    reverseText,
    durationText,
    tone,
  };
}

export function buildHillSummaryView(
  res: ArabiaHillComputation,
  selectedPos: HillPosition,
  civ: string,
  age: StrategyAge,
  core: Core,
  trees: Trees,
): HillSummaryView {
  const scenarios = res.scenarios!;
  const [sHigh, sFlat, sLow] = scenarios;
  const active = res.activeScenario!;
  const isRanged = Boolean(res.selfUnit && (res.selfUnit.rng ?? 0) > 1);
  const hitWord: '发' | '次' = isRanged ? '发' : '次';
  const canCompareHtk = res.targetCheck.neutral && isFinitePos(sHigh.htkAB) && isFinitePos(sFlat.htkAB);
  const outputLabel = res.hasIndependentSecondary && selectedPos !== 'flat' ? '主弹输出' : '输出';
  const outputNote = res.hasIndependentSecondary && selectedPos !== 'flat' ? '（副弹不乘高地）' : '';

  let headline: string;
  let subline: string;
  if (!res.targetCheck.neutral) {
    headline = `${outputLabel} ×${fmt2(active.kAB)}${outputNote} · 承伤 ×${fmt2(active.kBA)}`;
    subline = '此组合尚未核实通用标靶，暂不复验。仅展示地形倍率，不估算单伤、击杀次数和余血。';
  } else if (active.simStatus === 'both-no-attack') {
    headline = '双方均无法普攻，无法计算击杀次数';
    subline = `当前站位固有倍率：${outputLabel} ×${fmt2(active.kAB)}${outputNote} · 承伤 ×${fmt2(active.kBA)}。无法进行 2D 战斗复核。`;
  } else if (canCompareHtk) {
    const diff = sFlat.htkAB - sHigh.htkAB;
    if (diff > 0) {
      headline = `居高 ${sHigh.htkAB} ${hitWord}击杀，比平地少 ${diff} ${hitWord}`;
    } else if (diff < 0) {
      headline = `居高 ${sHigh.htkAB} ${hitWord}击杀，比平地多 ${Math.abs(diff)} ${hitWord}`;
    } else {
      headline = `居高 ${sHigh.htkAB} ${hitWord}击杀，与平地相同`;
    }
    subline = active.simStatus === 'fallback'
      ? '当前单位仅有静态伤害，暂无法估算 2D 余血，无法进行 2D 战斗复核。'
      : `当前${HILL_ELEV_TITLE[selectedPos]}：${outputLabel} ×${fmt2(active.kAB)}${outputNote} · 承伤 ×${fmt2(active.kBA)} · ${active.summaryText}`;
  } else {
    headline = '当前单位暂无法计算有限击杀次数';
    subline = `当前站位固有倍率：${outputLabel} ×${fmt2(active.kAB)}${outputNote} · 承伤 ×${fmt2(active.kBA)}。`;
  }

  let randomNotice: string | null = null;
  if (res.hasRandomAccuracy) {
    const missingThumbRing = isRanged && age >= 3 && !techUsableInAge(core, trees, civ, THUMB_RING_TECH_ID, age);
    randomNotice = missingThumbRing
      ? '缺扳指，单次余血受随机命中影响。'
      : '当前命中率低于 100%，单次余血受随机命中影响。';
  }

  return {
    headline,
    subline,
    hitWord,
    randomNotice,
    cards: [
      formatScenarioCard(sHigh, selectedPos, res.canRun2dDuel, res.targetCheck.neutral, hitWord),
      formatScenarioCard(sFlat, selectedPos, res.canRun2dDuel, res.targetCheck.neutral, hitWord),
      formatScenarioCard(sLow, selectedPos, res.canRun2dDuel, res.targetCheck.neutral, hitWord),
    ],
    activeDiffNote: res.flatBaselineDiffNote,
  };
}
