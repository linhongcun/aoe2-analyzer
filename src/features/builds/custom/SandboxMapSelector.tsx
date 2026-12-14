/**
 * 沙盘「1 初始情况」五选一地图选择卡组、当前生效图元信息、档位/牲畜开关、只读来源胶囊与错链/多人阻断恢复条。
 */
import { useRef, type KeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import { BUILD_MAP_TIER_LABELS, getSandboxEconomyMapModel } from '../../../domain/buildMapEnv';
import { getMapHerdPresets, hasMapHerdChoice } from '../../../domain/mapHerdPresets';
import type { DistanceTier, MapHerdPresetId } from '../../../domain/mapModelTypes';
import { NOMAD_TIER_LABELS } from '../../../domain/nomadTrialTypes';
import {
  mapCapabilityBadgeLabelZh,
  SANDBOX_SELECTABLE_MAPS,
  type SandboxMapCapability,
} from '../../../domain/sandboxMapCapability';
import { Icon } from '../../../shared/ui/Icon';
import { radioKeyboard } from '../../../shared/ui/radioKeyboard';
import type { CustomBuildDraft, SandboxMapRequestError } from './customBuildCodec';
import { buildSandboxReturnMapHref, formatOriginBannerZh } from './sandboxMapCodec';

const TIERS: readonly DistanceTier[] = ['min', 'typical', 'max'];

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
  draft,
  capability,
  mapRequestError,
  suppressAlert = false,
  onSelectMap,
  onSelectTier,
  onSelectHerd,
  onConvertErrorTo1v1,
  onConvertErrorToGeneric,
}: SandboxMapSelectorProps) {
  const btnRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const hasError = mapRequestError !== null;
  const activeMapId = hasError ? undefined : draft.mapId;

  const onGroupKeyDown = (e: KeyboardEvent<HTMLButtonElement>, idx: number) => {
    const last = SANDBOX_SELECTABLE_MAPS.length - 1;
    let next = -1;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = idx === last ? 0 : idx + 1;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = idx === 0 ? last : idx - 1;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = last;
    if (next >= 0) {
      e.preventDefault();
      btnRefs.current[next]?.focus();
    }
  };

  const focusMapGroup = () => {
    btnRefs.current[0]?.focus({ preventScroll: true });
  };

  const ecoModel = !hasError ? getSandboxEconomyMapModel(draft.mapId) : null;
  const showHerd = !hasError && capability.supportsHerdChoice && hasMapHerdChoice(ecoModel);
  const herdPresets = showHerd ? getMapHerdPresets(ecoModel) : [];
  const tierLabels = draft.mapId === 'nomad' ? NOMAD_TIER_LABELS : BUILD_MAP_TIER_LABELS;
  const tierGroupLabel = draft.mapId === 'nomad' ? '散民汇合档位' : '布局档位';
  const mapDetailHref = !hasError
    ? buildSandboxReturnMapHref({
        origin: null,
        mapId: draft.mapId,
        matchSize: draft.mapId ? '1v1' : null,
        tier: draft.tier,
        herd: draft.herd,
      })
    : null;
  const originBannerText = !hasError ? formatOriginBannerZh(draft.mapOrigin ?? null, draft.mapId) : null;
  const originReturnHref =
    !hasError && draft.mapOrigin
      ? buildSandboxReturnMapHref({ origin: draft.mapOrigin, mapId: draft.mapId })
      : null;

  return (
    <div className="sbx-map-block" data-testid="build-map-env-bar">
      <div className="cbo-start-subhead">
        <h4>地图</h4>
        {!hasError && draft.mapId && (
          <span className="sbx-map-cap-pill nw" data-testid="sbx-map-cap-badge">
            {mapCapabilityBadgeLabelZh(capability)}
            {capability.sampleMatchCount > 0 && (
              <>
                {' · '}
                <span className="num nw">{capability.sampleMatchCount} 局</span>
              </>
            )}
          </span>
        )}
      </div>

      <div className="sbx-map-grid" role="group" aria-label="地图" data-testid="sandbox-map-group">
        {SANDBOX_SELECTABLE_MAPS.map((opt, idx) => {
          const selected = !hasError && activeMapId === opt.mapId;
          const testKey = opt.mapId ?? 'generic';
          return (
            <button
              key={testKey}
              ref={(el) => {
                btnRefs.current[idx] = el;
              }}
              type="button"
              className={`sbx-map-card${selected ? ' is-on' : ''}`}
              data-testid={`sbx-map-opt-${testKey}`}
              aria-pressed={selected}
              onKeyDown={(e) => onGroupKeyDown(e, idx)}
              onClick={(e) => onSelectMap(opt.mapId, e.currentTarget)}
            >
              <span className="sbx-map-thumb" aria-hidden="true">
                {opt.previewImage ? (
                  <img src={`${import.meta.env.BASE_URL}${opt.previewImage}`} width="36" height="36" alt="" loading="lazy" />
                ) : (
                  <Icon name="map" />
                )}
              </span>
              <span className="sbx-map-card-copy">
                <strong>{opt.shortNameZh}</strong>
                <small className="num nw">{opt.subLabelZh}</small>
              </span>
            </button>
          );
        })}
      </div>

      {/* 已生效地图的元信息、档位、牲畜与地图资料链接 */}
      {!hasError && draft.mapId && (
        <div className="sbx-map-meta-box" data-testid="sbx-map-active-meta">
          <div className="sbx-map-meta-top">
            <span className="sbx-map-meta-name">
              <strong>{capability.mapNameZh}</strong>{' '}
              <span className="num nw">1v1</span>
              {' · '}
              {capability.kind === 'full_plan'
                ? '完整开局方案'
                : capability.kind === 'single_match_trial'
                  ? '单局样本试算'
                  : '首民条件试算'}
              {capability.sampleMatchCount > 0 && (
                <>
                  {' · 独立 '}
                  <span className="num nw">{capability.sampleMatchCount} 局</span>
                </>
              )}
            </span>
            {mapDetailHref && (
              <Link className="bo-map-model-link nw" data-testid="sbx-map-detail-link" to={mapDetailHref}>
                查看地图资料
                <Icon name="arrow-right" />
              </Link>
            )}
          </div>

          <div className="sbx-map-controls-row">
            {capability.supportsTierChoice && (
              <div className="sbx-map-ctl">
                <span className="sbx-map-ctl-label">{draft.mapId === 'nomad' ? '汇合距离' : '布局档位'}</span>
                <div className="sbx-seg is-compact" role="radiogroup" aria-label={tierGroupLabel} onKeyDown={radioKeyboard}>
                  {TIERS.map((tier) => {
                    const checked = draft.tier === tier;
                    return (
                      <button
                        key={tier}
                        type="button"
                        role="radio"
                        aria-checked={checked}
                        tabIndex={checked ? 0 : -1}
                        className={checked ? 'is-on' : undefined}
                        data-testid={`sbx-map-tier-${tier}`}
                        onClick={() => onSelectTier(tier)}
                      >
                        {tierLabels[tier]}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {showHerd && herdPresets.length > 0 && (
              <div className="sbx-map-ctl">
                <span className="sbx-map-ctl-label">起始牲畜</span>
                <div className="sbx-seg is-compact" role="radiogroup" aria-label="起始牲畜" onKeyDown={radioKeyboard}>
                  {herdPresets.map((preset) => {
                    const checked = draft.herd === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        role="radio"
                        aria-checked={checked}
                        tabIndex={checked ? 0 : -1}
                        className={checked ? 'is-on' : undefined}
                        data-testid={`sbx-map-herd-${preset.id}`}
                        onClick={() => onSelectHerd(preset.id)}
                      >
                        <span className="num nw">{preset.shortLabelZh}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {capability.kind === 'single_match_trial' && (
            <p className="sbx-map-caveat" data-testid="sbx-bf-pre-notice">
              非排位 · 探索视野。同一局的观测取中位值，不能还原某一家的完整出生点。
            </p>
          )}
          {capability.kind === 'nomad_first_vil_trial' && (
            <p className="sbx-map-caveat" data-testid="sbx-nomad-pre-notice">
              <span className="num nw">3 名</span>散民均能到达同一落城点，到齐同建，期间不采集。
            </p>
          )}
        </div>
      )}

      {/* 只读来源胶囊（主动改用或从多人/未建模图切换后展示，严禁再触发改档弹窗） */}
      {originBannerText && (
        <div className="sbx-origin-bar" role="status" data-testid="sbx-origin-banner">
          <Icon name="git-branch" />
          <span>{originBannerText}</span>
          {originReturnHref && (
            <Link className="bo-map-model-link nw" data-testid="sbx-origin-return-link" to={originReturnHref}>
              返回原资料
              <Icon name="arrow-right" />
            </Link>
          )}
        </div>
      )}

      {/* 地图错链 / 12 多人档仅查资料 / 旧链阻断恢复条 */}
      {mapRequestError && (
        <div
          className={`cbo-start-notice ${mapRequestError.kind === 'team_size_reference_only' || mapRequestError.kind === 'unmodeled_catalog' ? 'is-warn' : 'is-bad'}`}
          role={
            mapRequestError.kind === 'team_size_reference_only' || mapRequestError.kind === 'unmodeled_catalog' || suppressAlert
              ? 'status'
              : 'alert'
          }
          data-testid="build-map-env-status"
          data-map-error-kind={mapRequestError.kind}
        >
          <Icon name={mapRequestError.kind === 'team_size_reference_only' ? 'map' : 'triangle-alert'} />
          <div className="cbo-start-notice-body">
            <strong>{mapRequestError.headlineZh}</strong>
            {mapRequestError.requestLabelZh && <p className="sbx-map-err-req">{mapRequestError.requestLabelZh}</p>}
            <p>{mapRequestError.detailZh}</p>
            <div className="cbo-start-notice-actions">
              {mapRequestError.canConvertTo1v1 && mapRequestError.convertCtaLabelZh && (
                <button
                  type="button"
                  className="cbo-start-notice-btn is-primary nw"
                  data-testid="sbx-map-convert-1v1"
                  onClick={onConvertErrorTo1v1}
                >
                  {mapRequestError.convertCtaLabelZh}
                </button>
              )}
              <button
                type="button"
                className="cbo-start-notice-btn nw"
                data-testid="sbx-map-convert-generic"
                onClick={onConvertErrorToGeneric}
              >
                改用通用
              </button>
              <button type="button" className="cbo-start-notice-btn nw" onClick={focusMapGroup}>
                重新选图
              </button>
              {mapRequestError.returnHref && (
                <Link className="cbo-start-notice-btn nw" data-testid="sbx-map-err-return-link" to={mapRequestError.returnHref}>
                  查看原资料
                  <Icon name="arrow-right" />
                </Link>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
