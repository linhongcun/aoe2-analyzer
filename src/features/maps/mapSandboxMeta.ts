/** 地图目录卡片、速览与详情共享的沙盘去向能力与逐字文案解析（单向消费纯领域 sandboxMapCapability 与 mapDetailHref）。 */
import { formatBfTierLabelZh, type MapCalibrationState } from '../../domain/mapCalibrationSummary';
import type { DistanceTier, MapHerdPresetId, MapMatchSize, MapPlayerRole, MapSpatialRouteId } from '../../domain/mapModelTypes';
import {
  mapDetailSandboxCtaLabelZh,
  resolveSandboxMapCapability,
  type SandboxMapCapabilityKind,
} from '../../domain/sandboxMapCapability';
import { buildMapSandboxHref, DEFAULT_MAP_ANALYSIS_HERD, DEFAULT_MAP_ANALYSIS_SEED } from './mapAnalysisParams';

export interface MapSandboxGuidance {
  readonly cardLabel: string;
  readonly heading: string;
  readonly description: string;
  readonly actionLabel: string | null;
  readonly href: string | null;
  readonly isCrossSizeSwitch: boolean;
  readonly capabilityKind: SandboxMapCapabilityKind;
}

const SEED_ZH: Readonly<Record<DistanceTier, string>> = {
  min: '偏近',
  typical: '典型',
  max: '偏远',
};

const NOMAD_TIER_ZH: Readonly<Record<DistanceTier, string>> = {
  min: '近档',
  typical: '中档',
  max: '远档',
};

export function resolveMapSandboxGuidance(args: {
  readonly mapId: string;
  readonly mapName: string;
  readonly size: MapMatchSize;
  readonly role?: MapPlayerRole;
  readonly route?: MapSpatialRouteId | null;
  readonly seed?: DistanceTier;
  readonly herd?: MapHerdPresetId;
  readonly calibrationState: MapCalibrationState;
  readonly nomadPublicEnabled?: boolean;
}): MapSandboxGuidance {
  const { mapId, mapName, size, role, route, calibrationState, nomadPublicEnabled } = args;
  const seed = args.seed ?? DEFAULT_MAP_ANALYSIS_SEED;
  const herd = args.herd ?? DEFAULT_MAP_ANALYSIS_HERD;
  const cap = resolveSandboxMapCapability(mapId, size, { nomadPublicEnabled });

  if (calibrationState === 'rms_only') {
    return {
      cardLabel: '仅脚本资料',
      heading: '仅查资料',
      description: '缺少同版录像，本档仅查脚本资料。',
      actionLabel: null,
      href: null,
      isCrossSizeSwitch: false,
      capabilityKind: cap.kind,
    };
  }

  if (cap.kind === 'full_plan') {
    const href = buildMapSandboxHref(mapId, { size, seed, role, route, herd });
    const tierSuffix = seed !== DEFAULT_MAP_ANALYSIS_SEED ? `（${SEED_ZH[seed]}）` : '';
    const herdSuffix = herd === 'cow' ? ' · 7 牛' : '';
    return {
      cardLabel: '1v1 开局方案',
      heading: '1v1 开局方案',
      description: `将带入${mapName} 1v1${tierSuffix}${herdSuffix}。`,
      actionLabel: mapDetailSandboxCtaLabelZh(cap) ?? '带入 1v1 开局方案',
      href,
      isCrossSizeSwitch: false,
      capabilityKind: cap.kind,
    };
  }

  if (cap.kind === 'forest_choke_trial') {
    const href = buildMapSandboxHref(mapId, { size, seed, role, route, herd });
    const herdNote = herd === 'cow' ? '　起始牲畜 7 牛' : '';
    const tierLabel = formatBfTierLabelZh(seed, cap.supportsTierChoice);
    if (cap.supportsTierChoice) {
      return {
        cardLabel: '1v1 林道试算',
        heading: '1v1 林道试算',
        description: `按 ${tierLabel} 的林道和资源站距试算，可在沙盘切换三档。${herdNote}`,
        actionLabel: mapDetailSandboxCtaLabelZh(cap) ?? '带入沙盘',
        href,
        isCrossSizeSwitch: false,
        capabilityKind: cap.kind,
      };
    }
    return {
      cardLabel: '1v1 中位试算',
      heading: '1v1 中位试算',
      description: `未满 30 局，沙盘仅按样本中位值试算。${herdNote}`,
      actionLabel: mapDetailSandboxCtaLabelZh(cap) ?? '带入沙盘（中位）',
      href,
      isCrossSizeSwitch: false,
      capabilityKind: cap.kind,
    };
  }

  if (cap.kind === 'nomad_first_vil_trial') {
    if (!cap.canSolveDirectly) {
      return {
        cardLabel: '仅查资料',
        heading: '仅查资料',
        description: '无初始城镇中心，暂不提供首民试算。',
        actionLabel: null,
        href: null,
        isCrossSizeSwitch: false,
        capabilityKind: cap.kind,
      };
    }
    const href = buildMapSandboxHref(mapId, { size, seed });
    return {
      cardLabel: '1v1 首民试算',
      heading: '1v1 首民试算',
      description: `按 3 散民、0 斥候、无城镇中心（${NOMAD_TIER_ZH[seed]}汇合）落城试算，止于首名新训村民。`,
      actionLabel: mapDetailSandboxCtaLabelZh(cap) ?? '算至首名新训村民',
      href,
      isCrossSizeSwitch: false,
      capabilityKind: cap.kind,
    };
  }

  if (cap.kind === 'reference_only' && cap.convertibleTo1v1) {
    const target1v1 = resolveSandboxMapCapability(mapId, '1v1', { nomadPublicEnabled });
    if (!target1v1.canSolveDirectly) {
      return {
        cardLabel: '仅查资料',
        heading: '仅查资料',
        description: '无初始城镇中心，暂不提供首民试算。',
        actionLabel: null,
        href: null,
        isCrossSizeSwitch: false,
        capabilityKind: cap.kind,
      };
    }
    const href = buildMapSandboxHref(mapId, { size, seed, role, route, herd });
    const targetSummary =
      target1v1.kind === 'full_plan'
        ? '按 1v1 生成开局方案'
        : target1v1.kind === 'forest_choke_trial'
          ? target1v1.supportsTierChoice
            ? '按 1v1 林道试算'
            : '按 1v1 中位试算'
          : '按标准游牧 1v1 算至首名新训村民';
    return {
      cardLabel: '本档仅查资料 · 可改用 1v1',
      heading: '本档仅查资料 · 可改用 1v1',
      description: `${size} 仅有物理资料。转入沙盘后${targetSummary}，并保留当前原资料条件便于返回。`,
      actionLabel: cap.convertibleTo1v1.detailCtaLabelZh,
      href,
      isCrossSizeSwitch: true,
      capabilityKind: cap.kind,
    };
  }

  return {
    cardLabel: '仅查资料',
    heading: '仅查资料',
    description: '当前地图仅提供物理资料，暂不提供沙盘推演。',
    actionLabel: null,
    href: null,
    isCrossSizeSwitch: false,
    capabilityKind: cap.kind,
  };
}
