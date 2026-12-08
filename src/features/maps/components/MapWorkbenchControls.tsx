/** Issue 1988 / Issue 1995 纯物理参数共享控制栏：规模/站位、自适应多局分位档位与起始牲畜。 */
import type { MapCalibrationSummary } from '../../../domain/mapCalibrationSummary';
import { formatMapInt, getQuantileTierLabels } from '../../../domain/mapMetricFormat';
import type { DistanceTier, MapHerdPreset, MapPlayerRole } from '../../../domain/mapModelTypes';
import { MAP_MATCH_SIZES, MAP_RANKED_SIZE_SPECS } from '../../../domain/mapSpatial';
import { Icon } from '../../../shared/ui/Icon';
import type { MapWorkbenchCapabilities } from '../mapWorkbenchCapabilities';
import type { MapAnalysisState, MapWorkbenchActions } from '../mapWorkbenchContract';

const SEED_OPTIONS: readonly (readonly [DistanceTier, string])[] = [
  ['min', '偏近'],
  ['typical', '典型'],
  ['max', '偏远'],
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
  readonly herdPresets: readonly MapHerdPreset[];
  readonly showHerdChoice: boolean;
  readonly liveNotice: string;
}

export function MapWorkbenchControls({ capabilities, calibration, state, actions, herdPresets, showHerdChoice, liveNotice }: MapWorkbenchControlsProps) {
  const activeSpec = MAP_RANKED_SIZE_SPECS[state.size];
  const tierLabels = getQuantileTierLabels(calibration.state);
  const isLegacyOpenSmallSample = capabilities.isOpenMap && calibration.state === 'small_sample';
  const seedLabelText = isLegacyOpenSmallSample ? '样本档位' : tierLabels.groupLabel;

  const physicalNote = isLegacyOpenSmallSample
    ? '3 局 6 出生位实测直线下界（最小 / 中位 / 最大），非 30 局以上全量排位分位，不含林木与坡地绕行；起始牲畜对应 Arabia.rms 8 羊（4+2+2）与 7 牛（3+2+2）变体。'
    : capabilities.isForestChoke
      ? calibration.state === 'calibrated'
        ? `基于 ${formatMapInt(calibration.sampleMatchCount)} 局 DE ${calibration.dataBuild} 官方黑森林排位录像实测分位（偏近 P10 / 典型 P50 / 偏远 P90），林道步距采用 8 邻接加权可通行路径并同步对照直线下界，隘口格宽采用 4 邻接最小节点割；起始牲畜对应 8 羊（4+2+2）与 7 牛（3+2+2）变体。`
        : calibration.state === 'small_sample'
          ? `当前为同版 DE ${calibration.dataBuild} 标准 2 人局 ${formatMapInt(calibration.sampleMatchCount)} 局实测（未满 30 局校准门槛），档位对应实测最小 / 中位 / 最大，不标 P10 / P90；起始牲畜对应 8 羊（4+2+2）与 7 牛（3+2+2）变体。`
          : `当前规模 0 局实测，档位仅反映 ${calibration.scriptFile} 脚本静态区间下限 / 中位 / 上限；起始牲畜对应 8 羊（4+2+2）与 7 牛（3+2+2）变体。`
      : calibration.state === 'calibrated'
        ? `基于 ${formatMapInt(calibration.sampleMatchCount)} 局 DE ${calibration.dataBuild} 官方排位录像实测分位（偏近 P10 / 典型 P50 / 偏远 P90），主读数采用 8 邻接加权可通行路径并同步对照直线下界；起始牲畜对应 8 羊（4+2+2）与 7 牛（3+2+2）变体。`
        : calibration.state === 'small_sample'
          ? `当前仅 ${formatMapInt(calibration.sampleMatchCount)} 局同版实测（未满 30 局校准门槛），档位对应实测最小 / 中位 / 最大，非全量分位；起始牲畜对应 8 羊（4+2+2）与 7 牛（3+2+2）变体。`
          : `当前规模 0 局实测，档位仅反映 ${calibration.scriptFile} 脚本生成区间下限 / 中位 / 上限。`;

  return (
    <div className="map-wb-controls ds-card ds-stack-md" data-testid="map-wb-controls">
      <div className={`ds-grid-2 map-wb-size-row${capabilities.supportsRoleChoice ? ' has-role-choice' : ''}`}>
        <div className="map-wb-field map-wb-field-size ds-stack-md">
          <span className="map-wb-label">对局规模（排位默认尺寸）</span>
          <div className="map-wb-seg map-wb-size-seg" role="group" aria-label="对局规模">
            {MAP_MATCH_SIZES.map((sz) => {
              const spec = MAP_RANKED_SIZE_SPECS[sz];
              const available = capabilities.availableSizes.includes(sz);
              const active = state.size === sz;
              return (
                <button
                  key={sz}
                  type="button"
                  className={active ? 'on' : undefined}
                  aria-pressed={active}
                  aria-disabled={!available ? true : undefined}
                  disabled={!available}
                  onClick={() => actions.switchSize(sz)}
                >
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
        {capabilities.isScatteredNomad && state.size !== '1v1' ? (
          <div className="map-wb-role-readonly" data-testid="map-wb-nomad-role-badge">
            <span className="map-wb-pill map-wb-pill-neutral nw">3 散民随机分布 · 无固定边家/内家</span>
          </div>
        ) : state.size === '2v2' ? (
          <div className="map-wb-role-readonly" data-testid="map-wb-2v2-role-badge">
            <span className="map-wb-pill map-wb-pill-neutral nw">双边家 · 每队 2 边家，无内家</span>
          </div>
        ) : null}
        {capabilities.supportsRoleChoice && (
          <div className="map-wb-field map-wb-field-role ds-stack-md">
            <span className="map-wb-label">
              己方站位（每队{' '}
              <span className="num nw">
                {activeSpec.flanksPerTeam} 边 {activeSpec.pocketsPerTeam} 内
              </span>
              ）
            </span>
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
      </div>

      <div className="map-wb-param-grid">
        <div className="map-wb-field map-wb-field-seed ds-stack-md">
          <span className="map-wb-label">{seedLabelText}</span>
          <div className="map-wb-seg map-wb-seed-seg" role="group" aria-label={seedLabelText}>
            {SEED_OPTIONS.map(([tier, label]) => (
              <button
                key={tier}
                type="button"
                className={state.seed === tier ? 'on' : undefined}
                aria-pressed={state.seed === tier}
                onClick={() => actions.patchState({ seed: tier })}
              >
                <span className="map-wb-seed-main nw">{label}</span>
                {!isLegacyOpenSmallSample && <span className="map-wb-seed-sub num nw">{tierLabels.tierCode[tier]}</span>}
              </button>
            ))}
          </div>
        </div>
        {showHerdChoice && (
          <div className="map-wb-field map-wb-field-herd ds-stack-md">
            <span className="map-wb-label">起始牲畜</span>
            <div className="map-wb-seg" role="group" aria-label="起始牲畜">
              {herdPresets.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  className={state.herd === preset.id ? 'on' : undefined}
                  aria-pressed={state.herd === preset.id}
                  onClick={() => actions.patchState({ herd: preset.id })}
                >
                  <span className="num nw">{preset.shortLabelZh}</span>
                </button>
              ))}
            </div>
          </div>
        )}
        <p className="note map-wb-param-note">{physicalNote}</p>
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
