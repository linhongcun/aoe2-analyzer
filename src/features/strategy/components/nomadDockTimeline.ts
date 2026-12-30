/**
 * 游牧专题一「抢海渔业账」纯 SVG 分段线性时序曲线构建器（issue 2683）。
 * 合并 0 点、1..N 艘下水、5/10/15/20 分、当前观察分钟与精确回本交点，重合 x 合为一站。
 */
import { cumulativeShipSeconds } from '../../../domain/strategyNomadDock';
import { fmt1, fmt2 } from '../strategyFormatHelpers';
import type {
  StrategyTimelineMarker,
  StrategyTimelinePoint,
  StrategyTimelineThreshold,
} from '../strategyWorkbenchContract';

export interface NomadDockTimelineInput {
  readonly boats: number;
  readonly trainTimeSec: number;
  readonly selfShipFoodPerMin: number;
  readonly farmWood: number;
  readonly farmFood: number;
  readonly totalWoodInvest: number;
  readonly paybackMinutes: number | null;
  readonly selectedMinutes: number;
}

export interface NomadDockTimelineData {
  readonly points: readonly StrategyTimelinePoint[];
  readonly xTicks: readonly { readonly x: number; readonly label: string }[];
  readonly thresholds: readonly StrategyTimelineThreshold[];
  readonly markers: readonly StrategyTimelineMarker[];
  readonly selectedX: number;
}

interface RawNode {
  readonly id: string;
  readonly x: number;
  readonly kind: StrategyTimelinePoint['kind'];
  readonly eventLabel: string;
  readonly selectable: boolean;
  readonly commitValue?: number;
  readonly commitText?: string;
}

const fmtWood = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

function formatElapsedLabel(sec: number): string {
  if (Math.abs(sec) <= 1e-6) return '0 分';
  const min = sec / 60;
  if (Math.abs(min - Math.round(min)) <= 1e-6) {
    return `${Math.round(min)} 分`;
  }
  return `${fmt2(min)} 分`;
}

function resolveKindPriority(kind: StrategyTimelinePoint['kind']): number {
  if (kind === 'selected') return 5;
  if (kind === 'payback') return 4;
  if (kind === 'event') return 3;
  if (kind === 'regular') return 2;
  return 1;
}

export function buildNomadDockTimelineData(input: NomadDockTimelineInput): NomadDockTimelineData {
  const {
    boats,
    trainTimeSec,
    selfShipFoodPerMin,
    farmWood,
    farmFood,
    totalWoodInvest,
    paybackMinutes,
    selectedMinutes,
  } = input;

  if (
    !(boats > 0)
    || !(trainTimeSec > 0)
    || !(farmFood > 0)
    || !(farmWood > 0)
    || !Number.isFinite(selfShipFoodPerMin)
    || selfShipFoodPerMin < 0
  ) {
    return { points: [], xTicks: [], thresholds: [], markers: [], selectedX: selectedMinutes * 60 };
  }

  const woodPerShipSec = (selfShipFoodPerMin / 60) * (farmWood / farmFood);
  const paybackSec =
    paybackMinutes !== null && Number.isFinite(paybackMinutes) && paybackMinutes > 0
      ? paybackMinutes * 60
      : null;

  const raw: RawNode[] = [
    { id: 'origin', x: 0, kind: 'origin', eventLabel: '船坞完工', selectable: false },
  ];
  for (let k = 1; k <= boats; k += 1) {
    raw.push({
      id: `launch-${k}`,
      x: k * trainTimeSec,
      kind: 'event',
      eventLabel: `第 ${k} 艘下水`,
      selectable: false,
    });
  }
  for (const m of [5, 10, 15, 20]) {
    raw.push({
      id: `reg-${m}`,
      x: m * 60,
      kind: 'regular',
      eventLabel: `${m} 分钟`,
      selectable: true,
      commitValue: m,
      commitText: String(m),
    });
  }
  const safeSelMin = Math.min(60, Math.max(1, Math.round(selectedMinutes)));
  raw.push({
    id: 'selected',
    x: safeSelMin * 60,
    kind: 'selected',
    eventLabel: `当前观察（${safeSelMin} 分）`,
    selectable: true,
    commitValue: safeSelMin,
    commitText: String(safeSelMin),
  });
  if (paybackSec !== null) {
    raw.push({
      id: 'payback',
      x: paybackSec,
      kind: 'payback',
      eventLabel: `回本 ${fmt2(paybackMinutes!)} 分`,
      selectable: false,
    });
  }

  raw.sort((a, b) => a.x - b.x || resolveKindPriority(b.kind) - resolveKindPriority(a.kind));

  const groups: RawNode[][] = [];
  for (const node of raw) {
    const prev = groups[groups.length - 1];
    if (prev && Math.abs(node.x - prev[0]!.x) <= 1e-6) {
      prev.push(node);
    } else {
      groups.push([node]);
    }
  }

  const points: StrategyTimelinePoint[] = groups.map((group) => {
    const x = group[0]!.x;
    const selectedNode = group.find((g) => g.id === 'selected');
    const paybackNode = group.find((g) => g.id === 'payback');
    const bestKindNode = [...group].sort((a, b) => resolveKindPriority(b.kind) - resolveKindPriority(a.kind))[0]!;
    const selectableNode = group.find((g) => g.selectable && g.commitValue !== undefined);
    const id = selectedNode?.id ?? paybackNode?.id ?? group[0]!.id;
    const eventLabels = [...new Set(group.map((g) => g.eventLabel))];
    const eventLabel = eventLabels.join(' · ');

    const shipSec = cumulativeShipSeconds(boats, trainTimeSec, x);
    const y = shipSec * woodPerShipSec;
    const diff = y - totalWoodInvest;
    const xLabel = formatElapsedLabel(x);
    const yLabel = `${fmt1(y)} 木`;
    const balanceNote = Math.abs(diff) < 0.05
      ? '已收回木耗'
      : diff > 0
        ? `已多省 ${fmt1(diff)} 木`
        : `还差 ${fmt1(Math.abs(diff))} 木`;
    const selectable = Boolean(selectableNode);
    const accessNote = selectable ? '可选，按回车或轻触设为观察时长' : '只读';
    const ariaValueText = `经过 ${xLabel}，${eventLabel}，累计省木 ${yLabel}，${balanceNote}，${accessNote}`;

    return {
      id,
      x,
      y,
      kind: bestKindNode.kind,
      xLabel,
      eventLabel,
      yLabel,
      ariaValueText,
      selectable,
      ...(selectableNode
        ? { commitValue: selectableNode.commitValue, commitText: selectableNode.commitText }
        : {}),
    };
  });

  const maxX = points[points.length - 1]?.x ?? safeSelMin * 60;
  const xTicks: { x: number; label: string }[] = [0, 5, 10, 15, 20]
    .filter((m) => m * 60 <= maxX + 1e-6)
    .map((m) => ({ x: m * 60, label: `${m} 分` }));
  if (maxX > 20 * 60 + 1) {
    xTicks.push({ x: maxX, label: formatElapsedLabel(maxX) });
  }

  const thresholds: StrategyTimelineThreshold[] = [
    {
      id: 'wood-invest',
      y: totalWoodInvest,
      label: `初始木耗 ${fmtWood(totalWoodInvest)} 木`,
      tone: 'warn',
    },
  ];
  const markers: StrategyTimelineMarker[] = paybackSec !== null
    ? [
        {
          id: 'payback-cross',
          x: paybackSec,
          y: totalWoodInvest,
          label: `回本 ${fmt2(paybackMinutes!)} 分`,
          tone: 'good',
        },
      ]
    : [];

  return {
    points,
    xTicks,
    thresholds,
    markers,
    selectedX: safeSelMin * 60,
  };
}
