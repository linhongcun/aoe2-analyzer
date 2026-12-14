/** 地图目录卡片、速览与详情共享的沙盘去向能力与逐字文案解析（严格按当前站内真实能力边界）。 */
import { isSandboxSupportedMapId } from '../../domain/buildMapEnv';
import type { MapCalibrationState } from '../../domain/mapCalibrationSummary';
import type { DistanceTier, MapHerdPresetId, MapMatchSize } from '../../domain/mapModelTypes';
import { buildMapSandboxHref, DEFAULT_MAP_ANALYSIS_HERD, DEFAULT_MAP_ANALYSIS_SEED } from './mapAnalysisParams';

export interface MapSandboxGuidance {
  readonly cardLabel: string;
  readonly heading: string;
  readonly description: string;
  readonly actionLabel: string | null;
  readonly href: string | null;
  readonly isCrossSizeSwitch: boolean;
}

const SEED_ZH: Readonly<Record<DistanceTier, string>> = {
  min: '偏近',
  typical: '典型',
  max: '偏远',
};

function buildReselectSuffix(items: readonly string[]): string {
  if (items.length === 0) return '';
  const joined = items.map((item, idx) => (/^\d/u.test(item) ? `${idx > 0 ? ' ' : ' '}${item}` : item)).join('和');
  return `请在沙盘重选${joined}。`;
}

export function resolveMapSandboxGuidance(args: {
  readonly mapId: string;
  readonly mapName: string;
  readonly size: MapMatchSize;
  readonly seed?: DistanceTier;
  readonly herd?: MapHerdPresetId;
  readonly calibrationState: MapCalibrationState;
}): MapSandboxGuidance {
  const { mapId, mapName, size, calibrationState } = args;
  const seed = args.seed ?? DEFAULT_MAP_ANALYSIS_SEED;
  const herd = args.herd ?? DEFAULT_MAP_ANALYSIS_HERD;

  if (calibrationState === 'rms_only') {
    return {
      cardLabel: '仅脚本资料',
      heading: '仅查资料',
      description: '缺少同版录像，本档仅查脚本资料。',
      actionLabel: null,
      href: null,
      isCrossSizeSwitch: false,
    };
  }

  if (isSandboxSupportedMapId(mapId)) {
    const href = buildMapSandboxHref(mapId, { size, seed });
    if (size === '1v1') {
      const tierSuffix = seed !== DEFAULT_MAP_ANALYSIS_SEED ? `（${SEED_ZH[seed]}）` : '';
      const missing: string[] = [];
      if (herd === 'cow') missing.push('7 牛');
      return {
        cardLabel: '1v1 开局方案',
        heading: '1v1 开局方案',
        description: `将带入${mapName} 1v1${tierSuffix}。${buildReselectSuffix(missing)}`,
        actionLabel: '带入 1v1 开局方案',
        href,
        isCrossSizeSwitch: false,
      };
    }

    const missing: string[] = [];
    if (seed !== DEFAULT_MAP_ANALYSIS_SEED) missing.push(SEED_ZH[seed]);
    if (herd === 'cow') missing.push('7 牛');
    return {
      cardLabel: '本档仅查资料 · 可改用 1v1',
      heading: '本档仅查资料 · 可改用 1v1',
      description: `${size} 仅有物理资料。转入沙盘后按 1v1 生成开局方案。${buildReselectSuffix(missing)}`,
      actionLabel: '改用 1v1 生成开局方案',
      href,
      isCrossSizeSwitch: true,
    };
  }

  if (mapId === 'black-forest') {
    return {
      cardLabel: '仅查资料',
      heading: '仅查资料',
      description: '1v1 只有单局样本，暂不提供试算。',
      actionLabel: null,
      href: null,
      isCrossSizeSwitch: false,
    };
  }

  if (mapId === 'nomad') {
    return {
      cardLabel: '仅查资料',
      heading: '仅查资料',
      description: '无初始城镇中心，暂不提供首民试算。',
      actionLabel: null,
      href: null,
      isCrossSizeSwitch: false,
    };
  }

  return {
    cardLabel: '仅查资料',
    heading: '仅查资料',
    description: '当前地图仅提供物理资料，暂不提供沙盘推演。',
    actionLabel: null,
    href: null,
    isCrossSizeSwitch: false,
  };
}
