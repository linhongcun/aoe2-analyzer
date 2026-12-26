/** Issue 1988 / Issue 1995 / Issue 1997 纯物理地图工作台格式化、分位区间取值与抬头文案（零 React）。 */
import { formatMapSampleSourceZh, type MapCalibrationState, type MapCalibrationSummary } from '../../domain/mapCalibrationSummary';
import type { DistanceMeasurementBasis, DistanceQuantileSummary, DistanceTier, MapPhysicalModel, ProvenanceKind } from '../../domain/mapModelTypes';

/** 按校准态返回分位主值与区间端点：满校准取 P10–P90，小样本/未满校准严格取 min–max 防误标。 */
export function resolveQuantileBand(
  q: DistanceQuantileSummary,
  seed: DistanceTier,
  state: MapCalibrationState,
): { readonly value: number; readonly lo: number; readonly hi: number } {
  const isCal = state === 'calibrated';
  const lo = isCal ? q.p10 : q.min;
  const hi = isCal ? q.p90 : q.max;
  const value = seed === 'min' ? lo : seed === 'max' ? hi : q.p50;
  return { value, lo, hi };
}

export interface ProvenanceBadgeMeta {
  readonly label: string;
  readonly tone: 'good' | 'link' | 'warn';
  readonly icon: 'database' | 'map' | 'triangle-alert';
}

export const PROVENANCE_KIND_META: Readonly<Record<string, ProvenanceBadgeMeta>> = {
  dat_fixed: { label: '.dat 实算', tone: 'good', icon: 'database' },
  rms_script_bound: { label: 'RMS 区间模型', tone: 'link', icon: 'map' },
  modeled_estimate: { label: '小样本实测 / 估算', tone: 'warn', icon: 'triangle-alert' },
  unknown: { label: '未采样边界', tone: 'warn', icon: 'triangle-alert' },
  seed_measured: { label: '多局排位实测', tone: 'good', icon: 'database' },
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

export type ProvenanceRowBasis =
  | DistanceMeasurementBasis
  | 'mixed'
  | 'unknown'
  | 'replay_action_stream'
  | 'terrain_measured';

export interface DistanceBasisBadgeMeta {
  readonly label: string;
  readonly tone: 'link' | 'warn' | 'neutral';
}

export function getDistanceBasisMeta(basis: ProvenanceRowBasis): DistanceBasisBadgeMeta {
  if (basis === 'walkable_path_bfs') return { label: '可通行路径', tone: 'link' };
  if (basis === 'rms_script_radius') return { label: '脚本半径', tone: 'link' };
  if (basis === 'straight_line_lower_bound') return { label: '直线下界', tone: 'warn' };
  if (basis === 'replay_action_stream') return { label: '动作流实测', tone: 'neutral' };
  if (basis === 'terrain_measured') return { label: '地形实测', tone: 'neutral' };
  if (basis === 'mixed') return { label: '情景估算 + 直线下界', tone: 'warn' };
  if (basis === 'unknown') return { label: '未采样', tone: 'neutral' };
  return { label: '情景估算', tone: 'neutral' };
}

export interface WorkbenchHeaderCopy {
  readonly title: string;
  readonly metaSuffix: string;
  readonly intro: string;
  readonly rmsPillText: string;
}

export function buildWorkbenchHeaderCopy(
  model: MapPhysicalModel,
  opts: {
    readonly isOpenMap: boolean;
    readonly isForestChoke?: boolean;
    readonly isTeamSize: boolean;
    readonly sizePresetZh: string;
    readonly calibration: MapCalibrationSummary;
  },
): WorkbenchHeaderCopy {
  const { calibration } = opts;
  const scriptBase = calibration.scriptFile;
  const isScatteredNomad = (model.teamLayout.spawnLayoutKind ?? 'ring_team_positions') === 'scattered_nomad';
  const waterSuffix = opts.isForestChoke
    ? ' · 树海林道封闭'
    : !model.topology.hasWater
      ? opts.isOpenMap
        ? ' · 开放陆图无水体'
        : ' · 陆图无水体'
      : isScatteredNomad
        ? ' · 环海陆岛'
        : '';
  const metaSuffix = ` · ${opts.sizePresetZh}${waterSuffix}`;
  const rmsPillText = `RMS 脚本约束 · ${model.en} ${model.rmsAnchor.scriptVersion}`;

  if (isScatteredNomad) {
    const title = `标准游牧 ${model.matchSize} 物理建模工作台（环海陆岛）`;
    return {
      title,
      metaSuffix,
      intro:
        calibration.state === 'calibrated'
          ? `标准游牧（环海陆岛，不含陆地游牧 / 水上游牧）：同源读取 DE ${calibration.dataBuild} 固定 .dat、${scriptBase} ${model.rmsAnchor.scriptVersion} 脚本约束与 ${calibration.sampleMatchCount} 局官方 ${model.matchSize} 排位录像实测，切换规模或分位档位（P10 / P50 / P90）时同步刷新 2D 环海陆岛统计拓扑、散民落城与贴脸实测、外环渔场及全岛海陆离散资源账本。`
          : `标准游牧（环海陆岛，不含陆地游牧 / 水上游牧）：同源读取 DE ${calibration.dataBuild} 固定 .dat 与 ${scriptBase} ${model.rmsAnchor.scriptVersion} 脚本约束，呈现 0-TC 散民开局与外环海域渔场物理边界。`,
      rmsPillText,
    };
  }

  if (opts.isForestChoke) {
    const title = `${model.matchSize} 林道隘口物理建模工作台`;
    if (calibration.evidenceIntegrity === 'unranked_standard_2p') {
      const sourceText = formatMapSampleSourceZh(calibration);
      return {
        title,
        metaSuffix,
        intro: calibration.canUseMultiSeedTiers
          ? `同源读取 DE ${calibration.dataBuild} 固定 .dat、${scriptBase} ${model.rmsAnchor.scriptVersion} 脚本约束与 ${sourceText}，切换距离档位对照林道步距和隘口宽度。各项分位独立统计，不代表同一张地图。`
          : `同源读取 DE ${calibration.dataBuild} 固定 .dat、${scriptBase} ${model.rmsAnchor.scriptVersion} 脚本约束与 ${sourceText}（${calibration.isFlagOffWithEnoughSamples ? '尚未校准' : '未满 30 局'}），按实测最小 / 中位 / 最大展示，同步刷新 2D 树海林道拓扑、实际绕行步距与隘口格宽。`,
        rmsPillText,
      };
    }
    if (calibration.evidenceIntegrity === 'unverified' && calibration.sampleMatchCount > 0) {
      return {
        title,
        metaSuffix,
        intro: `样本来源或视野构成待核实，暂不提供三档试算。当前仅呈现可独立核实的资料。`,
        rmsPillText,
      };
    }
    if (calibration.state === 'calibrated') {
      return {
        title,
        metaSuffix,
        intro: `同源读取 DE ${calibration.dataBuild} 固定 .dat、${scriptBase} ${model.rmsAnchor.scriptVersion} 脚本约束与 ${calibration.sampleMatchCount} 局官方 ${model.matchSize} 排位录像实测，切换规模、站位、林间路段、多局分位档位（P10 / P50 / P90）或起始牲畜时同步刷新 2D 树海林道拓扑、8 邻接可通行绕行步距、4 邻接最小节点割隘口格宽与黑森林三分区资源账。`,
        rmsPillText,
      };
    }
    if (calibration.state === 'small_sample') {
      return {
        title,
        metaSuffix,
        intro: `同源读取 DE ${calibration.dataBuild} 固定 .dat、${scriptBase} ${model.rmsAnchor.scriptVersion} 脚本约束与 ${calibration.sampleMatchCount} 局同版标准 2 人局实测录像（未满 30 局校准门槛），档位按实测最小 / 中位 / 最大展示，同步刷新 2D 树海林道拓扑、实际绕行步距、隘口格宽与黑森林三分区资源账。`,
        rmsPillText,
      };
    }
    return {
      title,
      metaSuffix,
      intro: `同源读取 DE ${calibration.dataBuild} 固定 .dat 与 ${scriptBase} ${model.rmsAnchor.scriptVersion} 脚本约束（当前 ${model.matchSize} 规模 0 局实测录像），仅提供客观脚本约束与黑森林三分区资源账。`,
      rmsPillText,
    };
  }

  if (opts.isOpenMap) {
    const openTitle = `${model.matchSize} 开放图物理建模工作台`;
    if (calibration.isMultiSeedCalibrated) {
      return {
        title: openTitle,
        metaSuffix,
        intro: opts.isTeamSize
          ? `同源读取 DE ${calibration.dataBuild} 固定 .dat、${scriptBase} ${model.rmsAnchor.scriptVersion} 脚本约束与 ${calibration.sampleMatchCount} 局 ${model.matchSize} 排位录像实测分位，切换规模、站位、推进轴、多局分位档位或起始牲畜时同步刷新无围墙 2D 开放拓扑、双口径路径、开放地形与高地起伏实测及三分区开放资源账。`
          : `同源读取 DE ${calibration.dataBuild} 固定 .dat、${scriptBase} ${model.rmsAnchor.scriptVersion} 脚本约束与 ${calibration.sampleMatchCount} 局 1v1 排位录像实测分位，切换多局分位档位或起始牲畜时同步刷新 2D 开放空间拓扑、双口径路径、开放地形与高地起伏实测及三分区开放资源账。`,
        rmsPillText,
      };
    }
    if (calibration.state === 'small_sample') {
      return {
        title: openTitle,
        metaSuffix,
        intro: `同源读取 DE ${calibration.dataBuild} 固定 .dat、${scriptBase} ${model.rmsAnchor.scriptVersion} 脚本约束与 ${calibration.sampleMatchCount} 局同版排位录像实测（未满 30 局校准门槛），切换小样本实测档位或起始牲畜时同步刷新 2D 开放空间拓扑、双口径路径与三分区开放资源账。`,
        rmsPillText,
      };
    }
    return {
      title: openTitle,
      metaSuffix,
      intro: `同源读取 DE ${calibration.dataBuild} 固定 .dat 与 ${scriptBase} ${model.rmsAnchor.scriptVersion} 脚本约束（当前规模 0 局实测录像），仅提供开放地形脚本约束与三分区开放资源账。`,
      rmsPillText,
    };
  }

  const title = opts.isTeamSize ? `${model.matchSize} 物理空间建模工作台` : '1v1 物理空间建模工作台';
  if (calibration.state === 'calibrated') {
    return {
      title,
      metaSuffix,
      intro: opts.isTeamSize
        ? `同源读取 DE ${calibration.dataBuild} 固定 .dat、${scriptBase} ${model.rmsAnchor.scriptVersion} 脚本约束与 ${calibration.sampleMatchCount} 局官方 ${model.matchSize} 排位录像实测，切换规模、站位、路段、多局分位档位（P10 / P50 / P90）或起始牲畜时同步刷新 2D 环列拓扑、可通行与直线双口径距离、基地资源实测与三分区资源账。`
        : `同源读取 DE ${calibration.dataBuild} 固定 .dat、${scriptBase} ${model.rmsAnchor.scriptVersion} 脚本约束与 ${calibration.sampleMatchCount} 局官方 1v1 排位录像实测，切换多局分位档位（P10 / P50 / P90）或起始牲畜时同步刷新 2D 比例拓扑、可通行与直线双口径距离、基地资源实测与三分区资源账。`,
      rmsPillText,
    };
  }

  if (calibration.state === 'small_sample') {
    return {
      title,
      metaSuffix,
      intro: `同源读取 DE ${calibration.dataBuild} 固定 .dat、${scriptBase} ${model.rmsAnchor.scriptVersion} 脚本约束与 ${calibration.sampleMatchCount} 局同版实测录像（未满 30 局校准门槛），档位按实测最小 / 中位 / 最大展示，同步刷新 2D 拓扑、纯格数空间距离与三分区资源账。`,
      rmsPillText,
    };
  }

  return {
    title,
    metaSuffix,
    intro: `同源读取 DE ${calibration.dataBuild} 固定 .dat 与 ${scriptBase} ${model.rmsAnchor.scriptVersion} 脚本约束（当前规模 0 局实测录像），仅提供客观脚本区间与三分区资源账。`,
    rmsPillText,
  };
}
