/** 沙盘顶部统一紧凑环境条（先文明、再地图、后条件档位；mode=ab 下隐藏，issue 2004 / issue 2005）。 */
import { Link } from 'react-router-dom';
import { civs } from '../../data';
import type { ResolvedBuildMapEnv } from '../../domain/buildMapEnv';
import type { DistanceTier, MapHerdPresetId } from '../../domain/mapModelTypes';
import type { Civ } from '../../domain/types';
import { CivPicker } from '../../shared/ui/CivPicker';
import { Icon } from '../../shared/ui/Icon';
import { BuildMapEnvBar, type BuildMapNotice } from './BuildMapEnvBar';
import { BuildCatalogOverview, type BuildCatalogGroups } from './BuildTemplatesCatalog';

export function SandboxEnvStep({
  isAbMode,
  isPlannerWorkspace,
  activeCiv,
  mapEnv,
  activeHerd,
  mapStatusNotice,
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
  loadingSelected: boolean;
  listMetaError: boolean;
  groups: BuildCatalogGroups | null;
  simSupported: boolean;
  onSelectCiv: (en: string) => void;
  onSelectMap: (mapId: string | null) => void;
  onSelectTier: (tier: DistanceTier) => void;
}) {
  if (isAbMode) return null;

  return (
    <section
      className={`sbx-env-bar${mapEnv.kind === 'modeled' ? ' is-modeled' : ''}`}
      aria-label="文明与地图环境"
      data-testid="build-map-env-bar"
    >
      <div className="sbx-env-row">
        <div className="sbx-env-civ">
          <span className="sbx-env-label">文明</span>
          <div className="sbx-env-civ-picker">
            <CivPicker
              id="bociv"
              label="文明"
              none="通用文明"
              emptyText={`搜索或选择文明（全部 ${civs.length} 个）`}
              value={activeCiv?.en ?? ''}
              onChange={onSelectCiv}
            />
          </div>
          {activeCiv && (
            <div className="sbx-env-actions">
              <Link className="sbx-env-action" to={`/civ/${encodeURIComponent(activeCiv.en)}`} aria-label={`查看${activeCiv.zh}详情`}>
                详情
                <Icon name="arrow-right" />
              </Link>
              <button
                type="button"
                className="sbx-env-action is-ghost is-icon"
                aria-label="清除当前文明，恢复通用预览"
                onClick={() => onSelectCiv('')}
              >
                <Icon name="x" />
              </button>
            </div>
          )}
        </div>

        <span className="sbx-env-divider" aria-hidden="true" />

        <BuildMapEnvBar
          inline
          env={mapEnv}
          activeHerd={activeHerd}
          statusNotice={null}
          onSelectMap={onSelectMap}
          onSelectTier={onSelectTier}
        />
      </div>

      <BuildCatalogOverview
        isPlannerWorkspace={isPlannerWorkspace}
        activeCiv={activeCiv}
        loadingSelected={loadingSelected}
        listMetaError={listMetaError}
        groups={groups}
        simSupported={simSupported}
      />

      {mapStatusNotice && (
        <div className="bo-map-status" role="status" data-testid="build-map-env-status">
          <Icon name="info" />
          <span>{mapStatusNotice.text}</span>
          {mapStatusNotice.catalogMap && (
            <Link className="bo-map-status-link nw" to={`/maps?map=${encodeURIComponent(mapStatusNotice.catalogMap.id)}`}>
              {mapStatusNotice.catalogMap.hasPhysicalModel ? `查看${mapStatusNotice.catalogMap.name}物理模型` : `查看${mapStatusNotice.catalogMap.name}简介`}
              <Icon name="arrow-right" />
            </Link>
          )}
        </div>
      )}
    </section>
  );
}
