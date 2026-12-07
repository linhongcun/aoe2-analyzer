/** 沙盘步骤 01（文明与地图环境）及 mode=ab 紧凑折叠条（issue 1953）。 */
import { Link } from 'react-router-dom';
import { civs } from '../../data';
import { formatMapEnvLabel, type ResolvedBuildMapEnv } from '../../domain/buildMapEnv';
import type { DistanceTier, MapHerdPresetId } from '../../domain/mapModelTypes';
import type { Civ } from '../../domain/types';
import { CivPicker } from '../../shared/ui/CivPicker';
import { Icon } from '../../shared/ui/Icon';
import { BuildMapEnvBar, type BuildMapNotice } from './BuildMapEnvBar';
import { BuildCatalogOverview, type BuildCatalogGroups } from './BuildTemplatesCatalog';

export interface SandboxDefaultEnv {
  readonly civ: string;
  readonly mapId: string | null;
  readonly tier: DistanceTier;
}

export function SandboxEnvStep({
  isAbMode,
  isPlannerWorkspace,
  activeCiv,
  mapEnv,
  activeHerd,
  mapStatusNotice,
  defaultEnv,
  defaultCivObj,
  defaultMapEnv,
  envFoldOpen,
  onToggleFold,
  loadingSelected,
  listMetaError,
  groups,
  simSupported,
  onSelectCiv,
  onSelectMap,
  onSelectTier,
}: {
  isAbMode: boolean;
  isPlannerWorkspace: boolean;
  activeCiv: Civ | undefined;
  mapEnv: ResolvedBuildMapEnv;
  activeHerd: MapHerdPresetId;
  mapStatusNotice: BuildMapNotice | null;
  defaultEnv: SandboxDefaultEnv;
  defaultCivObj: Civ | undefined;
  defaultMapEnv: ResolvedBuildMapEnv;
  envFoldOpen: boolean;
  onToggleFold: () => void;
  loadingSelected: boolean;
  listMetaError: boolean;
  groups: BuildCatalogGroups | null;
  simSupported: boolean;
  onSelectCiv: (en: string) => void;
  onSelectMap: (mapId: string | null) => void;
  onSelectTier: (tier: DistanceTier) => void;
}) {
  if (isAbMode) {
    return (
      <div className="sbx-env-fold" data-testid="sbx-env-fold">
        <button
          type="button"
          className="sbx-env-fold-btn ds-row-between"
          data-testid="sbx-env-fold-btn"
          aria-expanded={envFoldOpen}
          aria-controls="sbx-env-fold-panel"
          onClick={onToggleFold}
        >
          <span className="sbx-env-fold-main ds-row">
            <span className="bo-step-no is-active">01</span>
            <span>
              默认起始环境：{defaultCivObj?.zh ?? '通用文明'} · {formatMapEnvLabel(defaultEnv.mapId, defaultEnv.tier)}
            </span>
          </span>
          <span className="sbx-env-fold-side ds-row-sm ds-muted-xs">
            <span className="sbx-env-fold-hint">A/B 各自独立调参 · {envFoldOpen ? '收起' : '展开改默认'}</span>
            <Icon name={envFoldOpen ? 'chevron-up' : 'chevron-down'} />
          </span>
        </button>
        {envFoldOpen && (
          <div id="sbx-env-fold-panel" className="sbx-env-fold-panel ds-grid-sm">
            <p className="note">仅作切回经典场景或自由推演时的默认起始环境，不改动当前锁定的 A/B 方案。</p>
            <div className="bo-civ-row">
              <div className="bo-civ-picker">
                <CivPicker
                  id="bociv"
                  label="默认起始文明"
                  none="不指定（按通用预览）"
                  emptyText={`搜索或选择文明（全部 ${civs.length} 个）`}
                  value={defaultEnv.civ}
                  onChange={onSelectCiv}
                />
              </div>
            </div>
            <BuildMapEnvBar
              env={defaultMapEnv}
              activeCivEn={defaultEnv.civ}
              activeHerd="sheep"
              statusNotice={null}
              onSelectMap={onSelectMap}
              onSelectTier={onSelectTier}
            />
          </div>
        )}
      </div>
    );
  }

  return (
    <>
      <section className="bo-step bo-step1" aria-labelledby="bo-step1-title">
        <div className="bo-step-head">
          <span className="bo-step-no is-active">01</span>
          <h2 id="bo-step1-title">选择文明</h2>
          {!activeCiv && (
            <span className="bo-step-side">
              <span className="num nw">{civs.length} 个</span>文明均支持实时经济模拟
            </span>
          )}
        </div>
        <div className="bo-civ-row">
          <div className="bo-civ-picker">
            <CivPicker
              id="bociv"
              label="选择文明"
              none="不指定（按通用预览）"
              emptyText={`搜索或选择文明（全部 ${civs.length} 个）`}
              value={activeCiv?.en ?? ''}
              onChange={onSelectCiv}
            />
          </div>
          {activeCiv && (
            <div className="bo-civ-actions">
              <Link className="bo-civ-action" to={`/civ/${encodeURIComponent(activeCiv.en)}`}>
                查看{activeCiv.zh}详情
                <Icon name="arrow-right" />
              </Link>
              <button type="button" className="bo-civ-action is-ghost" aria-label="清除当前文明，恢复通用预览" onClick={() => onSelectCiv('')}>
                <Icon name="x" />
                清除文明
              </button>
            </div>
          )}
        </div>
        <BuildCatalogOverview
          isPlannerWorkspace={isPlannerWorkspace}
          activeCiv={activeCiv}
          loadingSelected={loadingSelected}
          listMetaError={listMetaError}
          groups={groups}
          simSupported={simSupported}
        />
      </section>

      <BuildMapEnvBar
        env={mapEnv}
        activeCivEn={activeCiv?.en ?? ''}
        activeHerd={activeHerd}
        statusNotice={mapStatusNotice}
        onSelectMap={onSelectMap}
        onSelectTier={onSelectTier}
      />
    </>
  );
}
