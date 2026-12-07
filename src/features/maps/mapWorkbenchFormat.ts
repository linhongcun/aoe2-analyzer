/** Issue 1988 纯物理地图工作台格式化、口径微标映射与抬头文案（零 React）。 */
import type { DistanceMeasurementBasis, DistanceTier, MapPhysicalModel, ProvenanceKind } from '../../domain/mapModelTypes';

export interface ProvenanceBadgeMeta {
  readonly label: string;
  readonly tone: 'good' | 'link' | 'warn';
  readonly icon: 'database' | 'map' | 'triangle-alert';
}

export const PROVENANCE_KIND_META: Readonly<Record<string, ProvenanceBadgeMeta>> = {
  dat_fixed: { label: '.dat 实算', tone: 'good', icon: 'database' },
  rms_script_bound: { label: 'RMS 区间模型', tone: 'link', icon: 'map' },
  modeled_estimate: { label: '待客户端校准项', tone: 'warn', icon: 'triangle-alert' },
  unknown: { label: '未采样未知项', tone: 'warn', icon: 'triangle-alert' },
  seed_measured: { label: '客户端种子采样', tone: 'good', icon: 'database' },
};

export function getProvenanceBadgeMeta(kind: ProvenanceKind | string): ProvenanceBadgeMeta {
  return PROVENANCE_KIND_META[kind] ?? PROVENANCE_KIND_META.unknown!;
}

export function formatNumber(value: number, maxDecimals = 2): string {
  const factor = 10 ** maxDecimals;
  const rounded = Math.round(value * factor) / factor;
  const normalized = Object.is(rounded, -0) ? 0 : rounded;
  return normalized.toLocaleString('zh-CN', { maximumFractionDigits: maxDecimals });
}

export function formatSeedLabel(seed: DistanceTier): string {
  return seed === 'min' ? '偏近' : seed === 'max' ? '偏远' : '典型';
}

export interface DistanceBasisBadgeMeta {
  readonly label: string;
  readonly tone: 'link' | 'warn' | 'neutral';
}

export function getDistanceBasisMeta(basis: DistanceMeasurementBasis | 'mixed' | 'unknown'): DistanceBasisBadgeMeta {
  if (basis === 'rms_script_radius') return { label: '脚本半径', tone: 'link' };
  if (basis === 'straight_line_lower_bound') return { label: '直线下界', tone: 'warn' };
  if (basis === 'mixed') return { label: '情景估算 + 直线下界', tone: 'warn' };
  if (basis === 'unknown') return { label: '待校准', tone: 'warn' };
  return { label: '情景估算', tone: 'neutral' };
}

/** 扫描模型全部已登记 provenance，判断是否含待客户端校准或未知项。 */
export function hasPendingCalibration(model: MapPhysicalModel): boolean {
  const kinds: ProvenanceKind[] = [
    model.topology.dimensionsProvenance.kind,
    model.topology.waterProvenance.kind,
    model.topology.wallThicknessProvenance.kind,
    model.topology.scriptWallRadiusTiles.provenance.kind,
    model.topology.backForestCuttableProvenance.kind,
    model.topology.wallForestClosureRatio.provenance.kind,
    model.topology.gatePlacement.provenance.kind,
    model.topology.backForestCutDepthTiles.provenance.kind,
    model.startingAssets.provenance.kind,
    model.zones.inside.wood.woodTotal.provenance.kind,
    model.zones.center.relicProvenance.kind,
  ];
  for (const metric of Object.values(model.distances)) {
    if (metric) kinds.push(metric.provenance.kind);
  }
  if (model.backGoldReference) kinds.push(model.backGoldReference.provenance.kind);
  if (model.goldPositionSamples) kinds.push(model.goldPositionSamples.provenance.kind);
  return kinds.some((k) => k === 'modeled_estimate' || k === 'unknown');
}

export interface WorkbenchHeaderCopy {
  readonly title: string;
  readonly metaSuffix: string;
  readonly intro: string;
  readonly rmsPillText: string;
  readonly pendingPillText: string;
}

export function buildWorkbenchHeaderCopy(
  model: MapPhysicalModel,
  opts: { readonly isOpenMap: boolean; readonly isTeamSize: boolean; readonly sizePresetZh: string },
): WorkbenchHeaderCopy {
  const scriptBase = model.rmsAnchor.scriptFile.split('/').pop() ?? `${model.en}.rms`;
  if (opts.isOpenMap) {
    return {
      title: `${model.matchSize} 开放图物理建模工作台`,
      metaSuffix: ` · ${opts.sizePresetZh}${!model.topology.hasWater ? ' · 开放陆图无水体' : ''}`,
      intro: `同源读取 DE 188329 固定 .dat、${scriptBase} ${model.rmsAnchor.scriptVersion} 脚本约束与 3 场官方排位录像（6 出生位），切换样本档位或起始牲畜时同步刷新 2D 开放空间拓扑、7 行纯空间几何距离表与三分区开放资源账。`,
      rmsPillText: `RMS 脚本约束 · ${model.en} ${model.rmsAnchor.scriptVersion}`,
      pendingPillText: '3 局 6 出生位实测下界 · 非全量分位',
    };
  }
  return {
    title: opts.isTeamSize ? `${model.matchSize} 物理空间建模工作台` : '1v1 物理空间建模工作台',
    metaSuffix: ` · ${opts.sizePresetZh}${!model.topology.hasWater ? ' · 陆图无水体' : ''}`,
    intro: opts.isTeamSize
      ? `同源读取 DE 188329 固定 .dat、Arena.rms ${model.rmsAnchor.scriptVersion} 脚本约束与 ${model.matchSize} 单局排位录像，切换规模、站位、路段、单局同角色档位或起始牲畜时同步刷新多人数 2D 拓扑、纯格数空间距离与三分区资源账。`
      : `同源读取 DE 188329 固定 .dat、Arena.rms ${model.rmsAnchor.scriptVersion} 脚本约束与 2 场官方 1v1 排位录像，切换随机生成档位或起始牲畜时同步刷新 2D 比例拓扑、1v1 纯格数空间几何距离与三分区资源账。`,
    rmsPillText: `RMS 脚本约束 · ${model.en} ${model.rmsAnchor.scriptVersion}`,
    pendingPillText: opts.isTeamSize ? '单局直线下界 · 未经多种子校准' : '含待客户端校准项（部分距离区间）',
  };
}
