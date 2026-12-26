/** 战略模块二期共享格式化与校准文案辅助（issue 2645，含 R2 P2-2 严格判空）。 */
import { formatMapSampleSourceZh, formatRevealBreakdownZh, resolveMapCalibrationSummary } from '../../domain/mapCalibrationSummary';
import type { MapMatchSize, MapPhysicalModel } from '../../domain/mapModelTypes';
import { isSingleUnrankedExploredChokeSample } from '../../domain/strategyBlackForestChoke';
import { resolveHighlightEvidence } from '../../domain/strategyEvidence';
import type { StrategyCivHighlight } from '../../data/mapStrategies';
import type { Core } from '../../data';
import type { Trees } from '../../domain/types';
import type { StrategyAge } from '../../domain/strategyRoute';

export const fmt0 = (n: number) => Math.round(n).toLocaleString('zh-CN');
export const fmt1 = (n: number) => n.toLocaleString('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
export const fmt2 = (n: number) => n.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function groupEvidenceByCiv(
  highlights: readonly StrategyCivHighlight[],
  core: Core,
  trees: Trees,
  age: StrategyAge,
): Map<string, ReturnType<typeof resolveHighlightEvidence>[]> {
  const out = new Map<string, ReturnType<typeof resolveHighlightEvidence>[]>();
  for (const h of highlights) {
    const list = out.get(h.civ) ?? [];
    list.push(resolveHighlightEvidence(h, core, trees, age, null));
    out.set(h.civ, list);
  }
  return out;
}

export function buildCalibrationMeta(
  mapZh: string,
  size: MapMatchSize,
  model: MapPhysicalModel | null,
  extraSuffix: string,
): { readonly metaLine: string; readonly warningLines: readonly string[] } {
  if (!model) {
    return {
      metaLine: `正在读取${mapZh} ${size} 数据…`,
      warningLines: [],
    };
  }
  const cal = resolveMapCalibrationSummary(model);
  const warnings: string[] = [];
  const revealPart = formatRevealBreakdownZh(cal).replace(/\u3000/g, ' / ');
  if (cal.state === 'small_sample') {
    warnings.push(`小样本 · 仅 ${cal.sampleMatchCount} 局，未满 30 局。`);
  }
  if (model.mapId === 'black-forest' && isSingleUnrankedExploredChokeSample(cal, model)) {
    warnings.push('非排位，探索视野，不能代表常态。');
  } else if (cal.evidenceIntegrity === 'unranked_standard_2p') {
    warnings.push(`来源：${formatMapSampleSourceZh(cal)}（${revealPart}）。`);
  }
  const sizeLabel = size === '1v1' ? '单挑' : size;
  const countPart = cal.observedCount !== null
    ? `${cal.sampleMatchCount} 局 · ${cal.observedCount} 个样本位`
    : `${cal.sampleMatchCount} 局`;
  const sourcePart = cal.evidenceIntegrity === 'unranked_standard_2p'
    ? `非排位标准 2 人局 · ${revealPart}`
    : cal.evidenceIntegrity === 'ranked'
      ? '排位录像'
      : '来源待核实';
  const statePrefix = cal.state === 'small_sample' ? '小样本 · ' : '';
  return {
    metaLine: `${statePrefix}${sizeLabel} · ${countPart} · ${sourcePart} · ${extraSuffix}`,
    warningLines: warnings,
  };
}
