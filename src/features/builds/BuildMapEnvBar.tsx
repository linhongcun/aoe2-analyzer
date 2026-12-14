/**
 * #/sandbox 共享地图环境选择器条（issue 1868 / issue 2004 / issue 2005 冻结共享契约）。
 * 支持 inline 行内嵌入顶部环境条与方案卡，以及独立卡片形态；去除冗长 RMS/P10-P90 工程长文。
 */
import { Link } from 'react-router-dom';
import { BUILD_MAP_TIER_LABELS, buildPureMapModelHref, MODELED_BUILD_MAPS, type ResolvedBuildMapEnv } from '../../domain/buildMapEnv';
import type { DistanceTier, MapHerdPresetId } from '../../domain/mapModelTypes';
import { Icon } from '../../shared/ui/Icon';
import { radioKeyboard } from '../../shared/ui/radioKeyboard';
import './buildMapEnv.css';

const TIERS: readonly DistanceTier[] = ['min', 'typical', 'max'];

export interface BuildMapNotice {
  readonly text: string;
  readonly catalogMap?: { readonly id: string; readonly name: string; readonly hasPhysicalModel?: boolean } | null;
}

export interface BuildMapEnvBarProps {
  readonly env: ResolvedBuildMapEnv;
  readonly nomadActive?: boolean;
  readonly activeHerd?: MapHerdPresetId;
  readonly statusNotice?: BuildMapNotice | null;
  /** true 时以轻量横向行内条嵌入顶部环境条或 issue 2005 对称方案卡（不渲染外层卡片框与重复 testid）。默认 false。 */
  readonly inline?: boolean;
  /** 地图分段槽的 radiogroup 无障碍名，默认 '地图环境'；issue 2005 双卡可传 '方案 A 地图' / '方案 B 地图'。 */
  readonly mapGroupLabel?: string;
  /** 档位分段槽的 radiogroup 无障碍名，默认 '布局档位'。 */
  readonly tierGroupLabel?: string;
  /** 选中建模地图时是否展示「查看物理模型」轻链，默认 true。 */
  readonly showModelLink?: boolean;
  /** 非 inline 时的根容器 data-testid，默认 'build-map-env-bar'。 */
  readonly testId?: string;
  /** 可选：为「查看物理模型」轻链指定 data-testid（供 issue 2005 传 'sbx-a-map-model-link' / 'sbx-b-map-model-link'）。 */
  readonly modelLinkTestId?: string;
  readonly onSelectMap: (mapId: string | null) => void;
  readonly onSelectTier: (tier: DistanceTier) => void;
}

export function BuildMapEnvBar({
  env,
  nomadActive = false,
  activeHerd = 'sheep',
  statusNotice,
  inline = false,
  mapGroupLabel = '地图环境',
  tierGroupLabel = '布局档位',
  showModelLink = true,
  testId = 'build-map-env-bar',
  modelLinkTestId,
  onSelectMap,
  onSelectTier,
}: BuildMapEnvBarProps) {
  const isModeled = env.kind === 'modeled' && env.model !== null;
  const mapDetailHref = buildPureMapModelHref(env.model?.mapId ?? null, env.tier, activeHerd);

  const controls = (
    <div className="sbx-map-inline">
      <span className="sbx-env-label">地图</span>
      <div className="sbx-seg" role="radiogroup" aria-label={mapGroupLabel} onKeyDown={radioKeyboard}>
        <button
          type="button"
          role="radio"
          aria-checked={!isModeled && !nomadActive}
          aria-label="通用标准陆图"
          tabIndex={!isModeled && !nomadActive ? 0 : -1}
          className={!isModeled && !nomadActive ? 'is-on' : undefined}
          onClick={() => onSelectMap(null)}
        >
          通用
        </button>
        {MODELED_BUILD_MAPS.map((model) => {
          const checked = env.mapId === model.mapId;
          const shortName = model.mapId === 'arabia' ? '阿拉伯' : model.name;
          return (
            <button
              key={model.mapId}
              type="button"
              role="radio"
              aria-checked={checked}
              aria-label={`${model.name} 1v1`}
              tabIndex={checked ? 0 : -1}
              className={checked ? 'is-on' : undefined}
              onClick={() => onSelectMap(model.mapId)}
            >
              {shortName} <span className="num nw">1v1</span>
            </button>
          );
        })}
      </div>

      {isModeled && env.model && (
        <>
          <div className="sbx-seg is-compact" role="radiogroup" aria-label={tierGroupLabel} onKeyDown={radioKeyboard}>
            {TIERS.map((tier) => {
              const checked = env.tier === tier;
              return (
                <button
                  key={tier}
                  type="button"
                  role="radio"
                  aria-checked={checked}
                  tabIndex={checked ? 0 : -1}
                  className={checked ? 'is-on' : undefined}
                  onClick={() => onSelectTier(tier)}
                >
                  {BUILD_MAP_TIER_LABELS[tier]}
                </button>
              );
            })}
          </div>
          {showModelLink && (
            <Link
              className="bo-map-model-link nw"
              data-testid={modelLinkTestId}
              aria-label={`查看物理模型（${env.model.name}）`}
              to={mapDetailHref}
            >
              查看物理模型
              <Icon name="arrow-right" />
            </Link>
          )}
        </>
      )}
    </div>
  );

  const noticeNode = statusNotice ? (
    <div className="bo-map-status" role="status" data-testid="build-map-env-status">
      <Icon name="info" />
      <span>{statusNotice.text}</span>
      {statusNotice.catalogMap && (
        <Link className="bo-map-status-link nw" to={`/maps?map=${encodeURIComponent(statusNotice.catalogMap.id)}`}>
          {statusNotice.catalogMap.hasPhysicalModel ? `查看${statusNotice.catalogMap.name}物理模型` : `查看${statusNotice.catalogMap.name}简介`}
          <Icon name="arrow-right" />
        </Link>
      )}
    </div>
  ) : null;

  if (inline) {
    return (
      <>
        {controls}
        {noticeNode}
      </>
    );
  }

  return (
    <section className={`bo-map-env${isModeled ? ' is-modeled' : ''}`} aria-label={mapGroupLabel} data-testid={testId}>
      {controls}
      {noticeNode}
    </section>
  );
}
