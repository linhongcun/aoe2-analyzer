import type { MissingCoreUnit } from '../../domain/buildFeasibility';
import { isWaterDependentBuildOrder, type ResolvedBuildMapEnv } from '../../domain/buildMapEnv';
import type { BuildOrder } from '../../domain/buildOrder';
import type { Civ } from '../../domain/types';
import { Icon } from '../../shared/ui/Icon';
import { BuildOrderCard } from './BuildOrderCard';
import { customCivSummary } from './custom/customCivSummary';
import type { classifyCatalogForCiv, ListMeta } from './listMeta';

export type BuildCatalogGroups = ReturnType<typeof classifyCatalogForCiv>;

export function CountText({ n, suffix }: { n: number; suffix: string }) {
  return (
    <span className="num nw">
      {n} {suffix}
    </span>
  );
}

export function BuildCatalogOverview({
  isPlannerWorkspace,
  activeCiv,
  loadingSelected,
  listMetaError,
  groups,
  simSupported,
}: {
  isPlannerWorkspace: boolean;
  activeCiv: Civ | undefined;
  loadingSelected: boolean;
  listMetaError: boolean;
  groups: BuildCatalogGroups | null;
  simSupported: boolean;
}) {
  if (isPlannerWorkspace) {
    return (
      <div className="bo-civ-summary">
        {customCivSummary(activeCiv).map((line) => (
          <p key={line}>{line}</p>
        ))}
      </div>
    );
  }
  if (!activeCiv) {
    return (
      <p className="bo-overview is-info">
        <Icon name="info" />
        <span>选定文明后，下方自动按该文明重算到达时间、置顶适配战术，并收起缺少核心兵种的开局。</span>
      </p>
    );
  }
  if (loadingSelected) {
    return (
      <p className="bo-overview is-info" role="status">
        <Icon name="info" />
        <span>正在按{activeCiv.zh}整理开局与到达时间…</span>
      </p>
    );
  }
  if (listMetaError || !groups) return null;
  if (!simSupported) {
    return (
      <p className="bo-overview is-warn">
        <Icon name="triangle-alert" />
        <span>{activeCiv.zh}经济加成暂未计入模拟，到达时间暂按通用估算</span>
      </p>
    );
  }
  const recCount = groups.recommended.length;
  const recLabel = groups.recommendKind === 'listed' ? '资料标注适用' : '常见开局参考';
  return (
    <p className="bo-overview is-good">
      <Icon name="check" />
      <span>
        <CountText n={groups.feasible.length} suffix="套可用" />
        {recCount > 0 && (
          <>
            （<CountText n={recCount} suffix={`套${recLabel}已置顶`} />）
          </>
        )}
        {groups.infeasible.length > 0 && (
          <>
            ，<CountText n={groups.infeasible.length} suffix="套因缺核心兵种已折叠" />
          </>
        )}
        {groups.infeasible.length > 0 || recCount === 0 ? ' · ' : '· '}到达时间已按{activeCiv.zh}实算
      </span>
    </p>
  );
}

export function BuildTemplatesPanel({
  orders,
  activeCiv,
  mapEnv,
  metaMap,
  loadingSelected,
  listMetaError,
  groups,
  showInfeasible,
  onToggleInfeasible,
  orderPath,
  abPath,
}: {
  orders: readonly BuildOrder[];
  activeCiv: Civ | undefined;
  mapEnv: ResolvedBuildMapEnv;
  metaMap: Record<string, ListMeta> | undefined;
  loadingSelected: boolean;
  listMetaError: boolean;
  groups: BuildCatalogGroups | null;
  showInfeasible: boolean;
  onToggleInfeasible: () => void;
  orderPath: (id: string) => string;
  abPath: (id: string) => string;
}) {
  const cardFor = (
    order: BuildOrder,
    options: {
      recommendation?: 'listed' | 'generic' | null;
      feasible?: boolean;
      missingUnits?: readonly MissingCoreUnit[];
      degraded?: boolean;
    } = {},
  ) => {
    const feasible = options.feasible ?? true;
    const waterConflict = Boolean(mapEnv.model && !mapEnv.model.topology.hasWater && isWaterDependentBuildOrder(order));
    const meta = metaMap?.[order.id];
    return (
      <BuildOrderCard
        key={order.id}
        order={order}
        to={orderPath(order.id)}
        abPath={abPath(order.id)}
        meta={meta}
        timePending={!meta?.time && !waterConflict}
        feasible={feasible}
        missingUnits={options.missingUnits ?? []}
        recommendation={options.recommendation ?? null}
        degraded={options.degraded ?? false}
        waterConflict={waterConflict}
      />
    );
  };
  const renderGrid = (items: readonly BuildOrder[], recommendation: 'listed' | 'generic' | null = null) => (
    <ul className="bo-catalog-list">{items.map((order) => cardFor(order, { recommendation }))}</ul>
  );

  return (
    <div id="bo-panel-classic" role="tabpanel" aria-labelledby="bo-tab-classic">
      {loadingSelected ? (
        <p className="note bo-catalog-loading" role="status" data-t="catalog-loading">
          正在按{activeCiv?.zh}整理可用开局与到达时间…
        </p>
      ) : listMetaError ? (
        <ul className="bo-catalog-list">{orders.map((order) => cardFor(order, { degraded: true }))}</ul>
      ) : !activeCiv ? (
        renderGrid(orders)
      ) : groups ? (
        <>
          {groups.recommended.length > 0 && (
            <>
              <div className="bo-group-head">
                <span>{groups.recommendKind === 'listed' ? '适配推荐' : '常见开局参考'}</span>
                <CountText n={groups.recommended.length} suffix="套" />
              </div>
              {renderGrid(groups.recommended, groups.recommendKind === 'listed' ? 'listed' : 'generic')}
            </>
          )}
          {groups.otherFeasible.length > 0 && (
            <>
              {groups.recommended.length > 0 && (
                <div className="bo-group-head">
                  <span>其余可执行开局</span>
                  <CountText n={groups.otherFeasible.length} suffix="套" />
                </div>
              )}
              {renderGrid(groups.otherFeasible)}
            </>
          )}
          {groups.infeasible.length > 0 && (
            <div className="bo-infeasible">
              <button
                type="button"
                className="bo-infeasible-toggle"
                aria-expanded={showInfeasible}
                aria-controls="bo-infeasible-list"
                onClick={onToggleInfeasible}
              >
                <Icon name="circle-alert" />
                <span className="bo-infeasible-title">
                  不适用{activeCiv.zh}（<CountText n={groups.infeasible.length} suffix="套" />）
                </span>
                <span className="bo-infeasible-sub">缺少核心兵种</span>
                <span className="bo-infeasible-action">
                  {showInfeasible ? '收起' : '展开查看'}
                  <Icon name={showInfeasible ? 'chevron-up' : 'chevron-down'} />
                </span>
              </button>
              {showInfeasible && (
                <ul className="bo-catalog-list bo-infeasible-list" id="bo-infeasible-list">
                  {groups.infeasible.map((entry) => cardFor(entry.order, { feasible: false, missingUnits: entry.missingUnits }))}
                </ul>
              )}
            </div>
          )}
        </>
      ) : null}
    </div>
  );
}
