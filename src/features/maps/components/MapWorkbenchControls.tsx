/** 纯物理参数共享控制栏：人数、己方站位与距离档位/样本值。 */
import type { MapCalibrationSummary } from '../../../domain/mapCalibrationSummary';
import { formatMapInt, getQuantileTierLabels } from '../../../domain/mapMetricFormat';
import type { DistanceTier, MapPlayerRole } from '../../../domain/mapModelTypes';
import { MAP_MATCH_SIZES, MAP_RANKED_SIZE_SPECS } from '../../../domain/mapSpatial';
import { Icon } from '../../../shared/ui/Icon';
import type { MapWorkbenchCapabilities } from '../mapWorkbenchCapabilities';
import type { MapAnalysisState, MapWorkbenchActions } from '../mapWorkbenchContract';

const CALIBRATED_SEED_OPTIONS: readonly (readonly [DistanceTier, string])[] = [
  ['min', '偏近'],
  ['typical', '典型'],
  ['max', '偏远'],
];
const SMALL_SAMPLE_SEED_OPTIONS: readonly (readonly [DistanceTier, string])[] = [
  ['min', '最小'],
  ['typical', '中位'],
  ['max', '最大'],
];
const ROLE_OPTIONS: readonly (readonly [MapPlayerRole, string])[] = [
  ['flank', '边家'],
  ['pocket', '内家'],
];

export interface MapWorkbenchControlsProps {
  readonly capabilities: MapWorkbenchCapabilities;
  readonly calibration: MapCalibrationSummary;
  readonly state: MapAnalysisState;
  readonly actions: MapWorkbenchActions;
  readonly liveNotice: string;
}

export function MapWorkbenchControls({ capabilities, calibration, state, actions, liveNotice }: MapWorkbenchControlsProps) {
  const activeSpec = MAP_RANKED_SIZE_SPECS[state.size];
  const tierLabels = getQuantileTierLabels(calibration.state);
  const isRmsOnly = calibration.state === 'rms_only';
  const isSmallSample = calibration.state === 'small_sample';
  const seedLabelText = isSmallSample ? '样本值' : '距离档位';
  const seedOptions = isSmallSample ? SMALL_SAMPLE_SEED_OPTIONS : CALIBRATED_SEED_OPTIONS;

  const physicalNote = isRmsOnly
    ? capabilities.isForestChoke && state.size === '1v1'
      ? '0 局实测 · 仅脚本约束'
      : '暂无同版录像。仅展示基础开局和脚本约束。'
    : calibration.isFlagOffWithEnoughSamples && capabilities.isForestChoke
      ? '样本尚未完成校准，暂不开放三档试算。'
      : isSmallSample
        ? capabilities.isForestChoke && state.size === '1v1'
          ? '地图展示样本最小、中位和最大值。'
          : `小样本 · 未满 30 局（当前 ${formatMapInt(calibration.sampleMatchCount)} 局）。只列最小、中位与最大值。`
        : '';

  return (
    <div className="map-wb-controls ds-card ds-stack-md" data-testid="map-wb-controls">
      <div
        className={`map-wb-size-row${capabilities.supportsRoleChoice ? ' has-role-choice' : ''}${!isRmsOnly ? ' has-seed-choice' : ''}${physicalNote ? ' has-param-note' : ''}`}
      >
        <div className="map-wb-field map-wb-field-size ds-stack-md">
          <div className="map-wb-size-label-row">
            <h3 id="map-wb-topology-head" className="map-wb-label map-wb-size-heading" tabIndex={-1} aria-label="地形与距离，人数">
              人数
            </h3>
            {capabilities.isScatteredNomad ? (
              <span className="map-wb-pill map-wb-pill-neutral nw" data-testid="map-wb-nomad-role-badge">
                3 散民 · 无固定边家或内家
              </span>
            ) : state.size === '2v2' ? (
              <span className="map-wb-pill map-wb-pill-neutral nw" data-testid="map-wb-2v2-role-badge">
                双边家 · 无内家
              </span>
            ) : capabilities.supportsRoleChoice ? (
              <span className="map-wb-pill map-wb-pill-neutral nw" data-testid="map-wb-team-layout-badge">
                每队{' '}
                <span className="num nw">
                  {activeSpec.flanksPerTeam} 边 {activeSpec.pocketsPerTeam} 内
                </span>
              </span>
            ) : null}
          </div>
          <div className="map-wb-seg map-wb-size-seg" role="group" aria-label="对局规模">
            {MAP_MATCH_SIZES.filter((sz) => capabilities.availableSizes.includes(sz)).map((sz) => {
              const spec = MAP_RANKED_SIZE_SPECS[sz];
              const active = state.size === sz;
              return (
                <button key={sz} type="button" className={active ? 'on' : undefined} aria-pressed={active} onClick={() => actions.switchSize(sz)}>
                  <span className="map-wb-size-main nw">{sz}</span>
                  <span className="map-wb-size-sub num nw">
                    {spec.widthTiles}×{spec.heightTiles}
                  </span>
                </button>
              );
            })}
          </div>
          {!capabilities.supportsMultiSize && <p className="note map-wb-size-note">当前地图暂仅含 1v1 物理模型，2v2–4v4 尚未建模。</p>}
        </div>

        {capabilities.supportsRoleChoice && (
          <div className="map-wb-field map-wb-field-role ds-stack-md">
            <span className="map-wb-label">己方站位</span>
            <div className="map-wb-seg map-wb-role-seg" role="group" aria-label="己方站位">
              {ROLE_OPTIONS.map(([roleId, label]) => (
                <button
                  key={roleId}
                  type="button"
                  className={state.role === roleId ? 'on' : undefined}
                  aria-pressed={state.role === roleId}
                  onClick={() => actions.switchRole(roleId)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        )}

        {!isRmsOnly && (
          <div className="map-wb-field map-wb-field-seed ds-stack-md">
            <span className="map-wb-label">{seedLabelText}</span>
            <div className="map-wb-seg map-wb-seed-seg" role="group" aria-label={seedLabelText}>
              {seedOptions.map(([tier, label]) => (
                <button
                  key={tier}
                  type="button"
                  className={state.seed === tier ? 'on' : undefined}
                  aria-pressed={state.seed === tier}
                  onClick={() => actions.patchState({ seed: tier })}
                >
                  <span className="map-wb-seed-main nw">{label}</span>
                  {!isSmallSample && <span className="map-wb-seed-sub num nw">{tierLabels.tierCode[tier]}</span>}
                </button>
              ))}
            </div>
          </div>
        )}

        {physicalNote && <p className={`note map-wb-param-note${isSmallSample ? ' is-small-sample' : ''}`}>{physicalNote}</p>}
      </div>

      {liveNotice && (
        <div className="map-wb-notice-bar is-status ds-row" role="status" aria-live="polite" data-testid="map-wb-status-notice">
          <Icon name="info" className="ic map-wb-inline-ic" />
          <span>{liveNotice}</span>
        </div>
      )}
    </div>
  );
}
