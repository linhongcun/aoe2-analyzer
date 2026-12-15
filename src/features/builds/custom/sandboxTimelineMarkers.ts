/**
 * 沙盘动画底栏关键时代与首兵节点提取、同刻圆点合并与窄轨防重叠几何排布。
 * 纯函数零 React 依赖，便于对极端轨道宽度做确定性单测。
 */
import type { BuildTimeline } from '../../../domain/buildSim';

export interface SandboxTimelineKeyMarker {
  readonly id: 'feudal' | 'castle' | 'imperial' | 'first_unit';
  readonly labelZh: string;
  readonly atSec: number;
  readonly atTenth: number;
}

export interface SandboxTimelineMarkerLayout {
  readonly marker: SandboxTimelineKeyMarker;
  readonly anchorX: number;
  readonly centerX: number;
  readonly width: number;
  readonly needsLeader: boolean;
}

const AGE_MARKER_LABEL: Readonly<Record<'feudal' | 'castle' | 'imperial', string>> = {
  feudal: '点封建',
  castle: '点城堡',
  imperial: '点帝王',
};
const MARKER_ORDER: Readonly<Record<SandboxTimelineKeyMarker['id'], number>> = {
  feudal: 0,
  castle: 1,
  imperial: 2,
  first_unit: 3,
};

const r1 = (n: number) => Math.round(n * 10) / 10;
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));

export function resolveTimelineKeyMarkers(
  timeline: BuildTimeline | null,
  effectiveEndSec: number,
  firstCombatUnitAt: number | null,
): readonly SandboxTimelineKeyMarker[] {
  if (!timeline || effectiveEndSec <= 0) return [];
  const rows: SandboxTimelineKeyMarker[] = [];
  for (const ageUp of timeline.ageUps) {
    if (!(ageUp.clickAt > 0) || ageUp.clickAt > effectiveEndSec + 1e-6) continue;
    const atSec = r1(ageUp.clickAt);
    rows.push({ id: ageUp.age, labelZh: AGE_MARKER_LABEL[ageUp.age], atSec, atTenth: Math.round(atSec * 10) });
  }
  if (firstCombatUnitAt !== null && firstCombatUnitAt <= effectiveEndSec + 1e-6) {
    const atSec = r1(firstCombatUnitAt);
    rows.push({ id: 'first_unit', labelZh: '首兵', atSec, atTenth: Math.round(atSec * 10) });
  }
  return rows.sort((a, b) => a.atTenth - b.atTenth || MARKER_ORDER[a.id] - MARKER_ORDER[b.id]);
}

export function uniqueMarkerTenths(markers: readonly SandboxTimelineKeyMarker[]): readonly number[] {
  return [...new Set(markers.map((m) => m.atTenth))].sort((a, b) => a - b);
}

export function layoutTimelineMarkers(
  markers: readonly SandboxTimelineKeyMarker[],
  effectiveEndTenth: number,
  trackWidthPx: number,
): readonly SandboxTimelineMarkerLayout[] {
  const K = markers.length;
  const W = trackWidthPx;
  if (K === 0 || !(W > 0) || !(effectiveEndTenth > 0)) return [];

  let gap = 4;
  const slotStep = Math.min(W / K, W >= 500 ? 82 : 65);
  let btnWidth = Math.max(44, Math.floor(slotStep - gap));
  if (K * 44 + (K - 1) * 4 > W) {
    if (W >= K * 44) {
      btnWidth = 44;
      gap = K > 1 ? (W - K * 44) / (K - 1) : 0;
    } else {
      gap = 0;
      btnWidth = W / K;
    }
  }

  const minC = markers.map((_, i) => btnWidth / 2 + i * (btnWidth + gap));
  const maxC = markers.map((_, i) => W - btnWidth / 2 - (K - 1 - i) * (btnWidth + gap));
  const anchors = markers.map((m) => (m.atTenth / effectiveEndTenth) * W);
  const centers = markers.map((_, i) => clamp(anchors[i] ?? 0, minC[i] ?? 0, maxC[i] ?? 0));

  for (let i = 1; i < K; i += 1) {
    centers[i] = Math.max(centers[i] ?? 0, (centers[i - 1] ?? 0) + btnWidth + gap);
    centers[i] = clamp(centers[i] ?? 0, minC[i] ?? 0, maxC[i] ?? 0);
  }
  for (let i = K - 2; i >= 0; i -= 1) {
    centers[i] = Math.min(centers[i] ?? 0, (centers[i + 1] ?? 0) - btnWidth - gap);
    centers[i] = clamp(centers[i] ?? 0, minC[i] ?? 0, maxC[i] ?? 0);
  }

  return markers.map((marker, i) => {
    const anchorX = anchors[i] ?? 0;
    const centerX = centers[i] ?? 0;
    return {
      marker,
      anchorX,
      centerX,
      width: btnWidth,
      needsLeader: Math.abs(centerX - anchorX) > 1,
    };
  });
}
