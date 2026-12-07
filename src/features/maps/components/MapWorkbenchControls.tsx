/**
 * 地图物理工作台共享控制栏（Issue 1952，自 MapPhysicalWorkbench.tsx 拆分）。
 * 包含行 0（排位四档规模 + 条件边家/内家站位）、行 1（双 CivPicker + AgePicker + 档位）、
 * 行 2（起始牲畜 + 条件敌方主金侦察 + 侦察说明）及特例/状态提示条。
 */
import type { DistanceTier, MapHerdPreset, MapPlayerRole } from '../../../domain/mapModelTypes';
import { MAP_MATCH_SIZES, MAP_RANKED_SIZE_SPECS } from '../../../domain/mapSpatial';
import { AgePicker, buildAgeOptions } from '../../../shared/ui/AgePicker';
import { CivPicker } from '../../../shared/ui/CivPicker';
import { Icon } from '../../../shared/ui/Icon';
import type { MapWorkbenchCapabilities } from '../mapWorkbenchCapabilities';
import type { MapAnalysisAge, MapAnalysisState, MapWorkbenchActions } from '../mapWorkbenchContract';
import { GOLDPOS_OPTIONS } from '../mapWorkbenchGoldpos';
import type { CivSpecialNotice } from '../mapWorkbenchViewModel';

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
  readonly state: MapAnalysisState;
  readonly actions: MapWorkbenchActions;
  readonly herdPresets: readonly MapHerdPreset[];
  readonly showHerdChoice: boolean;
  readonly civNotices: readonly CivSpecialNotice[];
  readonly liveNotice: string;
}

export function MapWorkbenchControls({ capabilities, state, actions, herdPresets, showHerdChoice, civNotices, liveNotice }: MapWorkbenchControlsProps) {
  const activeSpec = MAP_RANKED_SIZE_SPECS[state.size];
  const seedLabelText = capabilities.isOpenMap ? '样本档位' : capabilities.isTeamSize ? '单局同角色档位' : '随机生成档位';
  const showScoutRow = showHerdChoice || capabilities.supportsGoldposScout;
  const isSingleScout = Number(showHerdChoice) + Number(capabilities.supportsGoldposScout) === 1;

  return (
    <div className="map-wb-controls ds-card ds-stack-md" data-testid="map-wb-controls">
      {/* 行 0：对局规模（排位默认四档）与条件己方站位 */}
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

        {state.size === '2v2' && (
          <div className="map-wb-role-readonly" data-testid="map-wb-2v2-role-badge">
            <span className="map-wb-pill map-wb-pill-neutral nw">双边家 · 每队 2 边家，无内家</span>
          </div>
        )}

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

      {/* 行 1：双方文明、时代与档位 */}
      <div className="map-wb-control-grid">
        <div className="map-wb-field map-wb-field-civ ds-stack-md">
          <label htmlFor="map-wb-civ" className="map-wb-label">
            我方文明
          </label>
          <CivPicker id="map-wb-civ" label="我方文明" value={state.civ} onChange={(en) => actions.patchState({ civ: en })} />
        </div>
        <div className="map-wb-field map-wb-field-opp ds-stack-md">
          <label htmlFor="map-wb-opp" className="map-wb-label">
            对手文明
          </label>
          <CivPicker id="map-wb-opp" label="对手文明" value={state.opp} onChange={(en) => actions.patchState({ opp: en })} />
        </div>
        <div className="map-wb-field map-wb-field-age ds-stack-md">
          <span className="map-wb-label">时代</span>
          <AgePicker
            variant="inline"
            inlineStyle="segmented"
            compact
            className="map-wb-age-picker"
            label="时代"
            value={String(state.age)}
            options={buildAgeOptions([2, 3, 4], { short: true })}
            onChange={(v) => actions.switchAge(Number(v) as MapAnalysisAge)}
          />
        </div>
        <div className="map-wb-field map-wb-field-seed ds-stack-md">
          <span className="map-wb-label">{seedLabelText}</span>
          <div className="map-wb-seg" role="group" aria-label={seedLabelText}>
            {SEED_OPTIONS.map(([tier, label]) => (
              <button
                key={tier}
                type="button"
                className={state.seed === tier ? 'on' : undefined}
                aria-pressed={state.seed === tier}
                onClick={() => actions.patchState({ seed: tier })}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* 行 2：起始牲畜与敌方主金侦察 */}
      {showScoutRow && (
        <div className="map-wb-scout-row">
          <div className={`map-wb-scout-grid${isSingleScout ? ' is-single-scout' : ''}`}>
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
            {capabilities.supportsGoldposScout && (
              <div className="map-wb-field map-wb-field-goldpos ds-stack-md">
                <span className="map-wb-label">敌方主金位置</span>
                <div className="map-wb-seg" role="group" aria-label="敌方主金位置">
                  {GOLDPOS_OPTIONS.map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      className={state.goldpos === id ? 'on' : undefined}
                      aria-pressed={state.goldpos === id}
                      onClick={() => actions.patchState({ goldpos: id })}
                    >
                      <span className="nw">{label}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
            <p className="note map-wb-scout-note">
              {capabilities.isOpenMap
                ? '3 局 6 出生位实测下界（最小 / 中位 / 最大），非 30 局以上全量排位分位，不含树林与地形绕行。起始牲畜对应 Arabia.rms 常规 8 羊（4+2+2）与肥牲畜 7 牛（3+2+2）两支变体。'
                : capabilities.isTeamSize
                  ? '前金/背金按当前对位敌家轴线判断；切换规模、站位或敌方目标会自动重置为「未侦察」。单局三档对应同角色实测最小/中位/最大下界。'
                  : '按这一局看到的选。前金：敌方主金刷在朝你一侧的墙内；背金：刷在背对你的一侧。没侦察到就留在「未侦察」，压金结论会带前提。'}
            </p>
          </div>
        </div>
      )}

      {civNotices.length > 0 && (
        <div className="map-wb-notices ds-stack-md" data-testid="map-wb-civ-notices">
          {civNotices.map((item) => (
            <div key={item.id} className={`ds-row map-wb-notice-bar is-${item.tone}`}>
              <Icon name={item.tone === 'warn' ? 'triangle-alert' : 'info'} className="ic map-wb-inline-ic" />
              <span>{item.text}</span>
            </div>
          ))}
        </div>
      )}

      {liveNotice && (
        <div className="map-wb-notice-bar is-status ds-row" role="status" aria-live="polite" data-testid="map-wb-status-notice">
          <Icon name="info" className="ic map-wb-inline-ic" />
          <span>{liveNotice}</span>
        </div>
      )}
    </div>
  );
}
