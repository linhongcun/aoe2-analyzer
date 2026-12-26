/**
 * 沙盘「1 初始情况」五选一地图选择卡组、当前生效图元信息、档位/牲畜开关、只读来源胶囊与错链/多人阻断恢复条。
 */
import { useRef, type KeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import { preloadMapModel } from '../../../data/mapModelsLoader';
import { BUILD_MAP_TIER_LABELS, getSandboxEconomyMapModel } from '../../../domain/buildMapEnv';
import {
  formatBfStatsLineZh,
  formatBfTierLabelZh,
  formatMapSampleSourceZh,
  formatRevealBreakdownZh,
  resolveMapCalibrationLightSummary,
  resolveMapCalibrationSummary,
} from '../../../domain/mapCalibrationSummary';
import { getMapHerdPresets, hasMapHerdChoice } from '../../../domain/mapHerdPresets';
import type { DistanceTier, MapHerdPresetId } from '../../../domain/mapModelTypes';
import { NOMAD_TIER_LABELS } from '../../../domain/nomadTrialTypes';
import { mapCapabilityBadgeLabelZh, SANDBOX_SELECTABLE_MAPS, type SandboxMapCapability } from '../../../domain/sandboxMapCapability';
import { Icon } from '../../../shared/ui/Icon';
import { radioKeyboard } from '../../../shared/ui/radioKeyboard';
import type { CustomBuildDraft, SandboxMapRequestError } from './customBuildCodec';
import { buildSandboxReturnMapHref, formatOriginBannerZh } from './sandboxMapCodec';
import { SandboxOriginBanner } from './sandboxUiParts';

const TIERS: readonly DistanceTier[] = ['min', 'typical', 'max'];
const CAP_KIND_LABEL = { full_plan: '完整开局方案', forest_choke_trial: '林道试算', nomad_first_vil_trial: '首民条件试算' } as const;

export interface SandboxMapSelectorProps {
  readonly draft: CustomBuildDraft;
  readonly capability: SandboxMapCapability;
  readonly mapRequestError: SandboxMapRequestError | null;
  readonly suppressAlert?: boolean;
  readonly onSelectMap: (mapId: string | null, triggerEl: HTMLElement | null) => void;
  readonly onSelectTier: (tier: DistanceTier) => void;
  readonly onSelectHerd: (herd: MapHerdPresetId) => void;
  readonly onConvertErrorTo1v1: () => void;
  readonly onConvertErrorToGeneric: () => void;
}

export function SandboxMapSelector({
  draft, capability, mapRequestError, suppressAlert = false,
  onSelectMap, onSelectTier, onSelectHerd, onConvertErrorTo1v1, onConvertErrorToGeneric,
}: SandboxMapSelectorProps) {
  const btnRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const hasError = mapRequestError !== null;
  const activeMapId = hasError ? undefined : draft.mapId;

  const onGroupKeyDown = (e: KeyboardEvent<HTMLButtonElement>, idx: number) => {
    const last = SANDBOX_SELECTABLE_MAPS.length - 1;
    const next = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? (idx === last ? 0 : idx + 1)
      : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? (idx === 0 ? last : idx - 1)
      : e.key === 'Home' ? 0 : e.key === 'End' ? last : -1;
    if (next >= 0) { e.preventDefault(); btnRefs.current[next]?.focus(); }
  };

  const ecoModel = !hasError ? getSandboxEconomyMapModel(draft.mapId) : null;
  const showHerd = !hasError && capability.supportsHerdChoice && hasMapHerdChoice(ecoModel);
  const herdPresets = showHerd ? getMapHerdPresets(ecoModel) : [];
  const tierLabels = draft.mapId === 'nomad' ? NOMAD_TIER_LABELS : BUILD_MAP_TIER_LABELS;
  const mapDetailHref = !hasError ? buildSandboxReturnMapHref({ origin: null, mapId: draft.mapId, matchSize: draft.mapId ? '1v1' : null, tier: draft.tier, herd: draft.herd }) : null;
  const originBannerText = !hasError ? formatOriginBannerZh(draft.mapOrigin ?? null, draft.mapId) : null;
  const originReturnHref = !hasError && draft.mapOrigin ? buildSandboxReturnMapHref({ origin: draft.mapOrigin, mapId: draft.mapId }) : null;
  const isBfSelected = !hasError && draft.mapId === 'black-forest';
  const bfCal = isBfSelected ? (ecoModel ? resolveMapCalibrationSummary(ecoModel) : resolveMapCalibrationLightSummary('black-forest', '1v1')) : null;
  const bfStatsLine = isBfSelected ? formatBfStatsLineZh(ecoModel?.chokepointProfile, draft.tier) : null;
  const isWarnErr = mapRequestError?.kind === 'team_size_reference_only' || mapRequestError?.kind === 'unmodeled_catalog';

  return (
    <div className="sbx-map-block" data-testid="build-map-env-bar">
      <div className="cbo-start-subhead">
        <h4>地图</h4>
        {!hasError && draft.mapId && (
          <span className="sbx-map-cap-pill nw" data-testid="sbx-map-cap-badge">
            {capability.kind === 'forest_choke_trial'
              ? `${capability.supportsTierChoice ? '林道试算' : '样本中位'}`
              : mapCapabilityBadgeLabelZh(capability)}
            {capability.sampleMatchCount > 0 && <> · <span className="num nw">{capability.sampleMatchCount} 局</span></>}
          </span>
        )}
      </div>

      <div className="sbx-map-grid" role="group" aria-label="地图" data-testid="sandbox-map-group">
        {SANDBOX_SELECTABLE_MAPS.map((opt, idx) => {
          const selected = !hasError && activeMapId === opt.mapId;
          const testKey = opt.mapId ?? 'generic';
          return (
            <button
              key={testKey} ref={(el) => { btnRefs.current[idx] = el; }} type="button"
              className={`sbx-map-card${selected ? ' is-on' : ''}`} data-testid={`sbx-map-opt-${testKey}`} aria-pressed={selected}
              onKeyDown={(e) => onGroupKeyDown(e, idx)}
              onPointerEnter={() => { if (opt.mapId) preloadMapModel(opt.mapId, '1v1'); }}
              onFocus={() => { if (opt.mapId) preloadMapModel(opt.mapId, '1v1'); }}
              onClick={(e) => onSelectMap(opt.mapId, e.currentTarget)}
            >
              <span className="sbx-map-thumb" aria-hidden="true">
                {opt.previewImage ? <img src={`${import.meta.env.BASE_URL}${opt.previewImage}`} width="36" height="36" alt="" loading="lazy" /> : <Icon name="map" />}
              </span>
              <span className="sbx-map-card-copy"><strong>{opt.shortNameZh}</strong><small className="num nw">{opt.subLabelZh}</small></span>
            </button>
          );
        })}
      </div>

      {!hasError && draft.mapId && (
        <div className="sbx-map-meta-box" data-testid="sbx-map-active-meta">
          <div className="sbx-map-meta-top">
            <span className="sbx-map-meta-name">
              <strong>{capability.mapNameZh}</strong> <span className="num nw">1v1</span> ·{' '}
              {isBfSelected && bfCal
                ? formatBfTierLabelZh(draft.tier, bfCal.canUseMultiSeedTiers)
                : (CAP_KIND_LABEL[capability.kind as keyof typeof CAP_KIND_LABEL] ?? '首民条件试算')}
              {!isBfSelected && capability.sampleMatchCount > 0 && <> · 独立 <span className="num nw">{capability.sampleMatchCount} 局</span></>}
            </span>
            {mapDetailHref && (
              <Link className="bo-map-model-link nw" data-testid="sbx-map-detail-link" to={mapDetailHref}>查看地图资料<Icon name="arrow-right" /></Link>
            )}
          </div>

          <div className="sbx-map-controls-row">
            {capability.supportsTierChoice && (
              <div className="sbx-map-ctl">
                <span className="sbx-map-ctl-label">{draft.mapId === 'nomad' ? '汇合距离' : '布局档位'}</span>
                <div className="sbx-seg is-compact" role="radiogroup" aria-label={draft.mapId === 'nomad' ? '散民汇合档位' : '布局档位'} onKeyDown={radioKeyboard}>
                  {TIERS.map((tier) => (
                    <button key={tier} type="button" role="radio" aria-checked={draft.tier === tier} tabIndex={draft.tier === tier ? 0 : -1} className={draft.tier === tier ? 'is-on' : undefined} data-testid={`sbx-map-tier-${tier}`} onClick={() => onSelectTier(tier)}>
                      {tierLabels[tier]}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {showHerd && herdPresets.length > 0 && (
              <div className="sbx-map-ctl">
                <span className="sbx-map-ctl-label">起始牲畜</span>
                <div className="sbx-seg is-compact" role="radiogroup" aria-label="起始牲畜" onKeyDown={radioKeyboard}>
                  {herdPresets.map((preset) => (
                    <button key={preset.id} type="button" role="radio" aria-checked={draft.herd === preset.id} tabIndex={draft.herd === preset.id ? 0 : -1} className={draft.herd === preset.id ? 'is-on' : undefined} data-testid={`sbx-map-herd-${preset.id}`} onClick={() => onSelectHerd(preset.id)}>
                      <span className="num nw">{preset.shortLabelZh}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {capability.kind === 'forest_choke_trial' && bfCal && (
            <p className="sbx-map-caveat" data-testid="sbx-bf-pre-notice">
              {formatMapSampleSourceZh(bfCal)} · {formatRevealBreakdownZh(bfCal)}
              {bfStatsLine && <> · {bfStatsLine}</>}
              {capability.waterEvidence.kind === 'assumed_available'
                ? '。样本中有家池，试算假设水域可用。实际开局请先侦察。'
                : capability.waterEvidence.kind === 'unverified_in_sample'
                  ? `。${capability.waterEvidence.reasonZh}`
                  : ''}
            </p>
          )}
          {capability.kind === 'reference_only' && draft.mapId === 'black-forest' && (
            <p className="sbx-map-caveat" data-testid="sbx-bf-pre-notice">暂无同版录像，无法进行林道试算。</p>
          )}
          {capability.kind === 'nomad_first_vil_trial' && <p className="sbx-map-caveat" data-testid="sbx-nomad-pre-notice"><span className="num nw">3 名</span>散民均能到达同一落城点，到齐同建，期间不采集。</p>}
        </div>
      )}

      {originBannerText && <SandboxOriginBanner banner={originBannerText} href={originReturnHref} role="status" testId="sbx-origin-banner" linkTestId="sbx-origin-return-link" />}

      {mapRequestError && (
        <div className={`cbo-start-notice ${isWarnErr ? 'is-warn' : 'is-bad'}`} role={isWarnErr || suppressAlert ? 'status' : 'alert'} data-testid="build-map-env-status" data-map-error-kind={mapRequestError.kind}>
          <Icon name={mapRequestError.kind === 'team_size_reference_only' ? 'map' : 'triangle-alert'} />
          <div className="cbo-start-notice-body">
            <strong>{mapRequestError.headlineZh}</strong>
            {mapRequestError.requestLabelZh && <p className="sbx-map-err-req">{mapRequestError.requestLabelZh}</p>}
            <p>{mapRequestError.detailZh}</p>
            <div className="cbo-start-notice-actions">
              {mapRequestError.canConvertTo1v1 && mapRequestError.convertCtaLabelZh && (
                <button type="button" className="cbo-start-notice-btn is-primary nw" data-testid="sbx-map-convert-1v1" onClick={onConvertErrorTo1v1}>{mapRequestError.convertCtaLabelZh}</button>
              )}
              <button type="button" className="cbo-start-notice-btn nw" data-testid="sbx-map-convert-generic" onClick={onConvertErrorToGeneric}>改用通用</button>
              <button type="button" className="cbo-start-notice-btn nw" onClick={() => btnRefs.current[0]?.focus({ preventScroll: true })}>重新选图</button>
              {mapRequestError.returnHref && (
                <Link className="cbo-start-notice-btn nw" data-testid="sbx-map-err-return-link" to={mapRequestError.returnHref}>查看原资料<Icon name="arrow-right" /></Link>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
