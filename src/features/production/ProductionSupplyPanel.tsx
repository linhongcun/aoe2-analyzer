import { useState, type ReactNode } from 'react';
import { Icon } from '../../shared/ui/Icon';
import type { ProductionConfig, ProductionContext } from '../../domain/production';
import { validateProductionSupply } from '../../domain/productionSupply';
import type { ProductionEditAction } from '../../domain/productionSupplyCodec';
import { DEFAULT_PRODUCTION_SUPPLY, type ProductionSupplyConfig, type ProductionSupplyLedger } from '../../domain/productionSupplyTypes';
import { ProductionRelicPanelStatus, type RelicRetryHandlers } from './ProductionRelicStatus';
import { ProductionSupplySections } from './ProductionSupplySections';
import type { RelicIncomeLoadState } from '../../shared/hooks/useRelicIncomeData';
import { SUPPLY_ENABLE_HELP, SUPPLY_ENABLE_LABEL, SUPPLY_NOTICE, SUPPLY_PANEL_TITLE, relicSupplyReadiness, supplyHeadBadge } from './productionSupplyCopy';

/** 首次进入或经外部导航（非页内 replace 更新）切到另一链接时，同步展开态与当前链接的供给启用态。 */
export function useAutoExpandSupply(enabled: boolean, search: string, navigationType: string): [boolean, (open: boolean) => void] {
  const [state, setState] = useState({ search, expanded: enabled });
  if (state.search !== search) {
    setState({
      search,
      expanded: navigationType === 'REPLACE' ? state.expanded : enabled,
    });
  }
  return [state.expanded, (expanded: boolean) => setState((current) => ({ ...current, expanded }))];
}

export function ProductionSupplyPanel({
  ctx,
  config,
  ledger,
  relic,
  expanded,
  onExpandedChange,
  onSupply,
  mode,
  syncedTechs,
  extraSection,
  relicRetryHandlers,
  fromFormationOrigin = false,
  extraHasError = false,
}: {
  ctx: ProductionContext;
  config: ProductionConfig;
  ledger?: ProductionSupplyLedger;
  relic: RelicIncomeLoadState;
  expanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
  onSupply: (next: ProductionSupplyConfig | undefined, action?: ProductionEditAction) => void;
  mode: 'legacy' | 'army';
  syncedTechs?: ReadonlySet<number>;
  extraSection?: ReactNode;
  relicRetryHandlers: RelicRetryHandlers;
  fromFormationOrigin?: boolean;
  extraHasError?: boolean;
}) {
  const supply = config.supply ?? { ...DEFAULT_PRODUCTION_SUPPLY };
  const enabled = supply.enabled === true;
  const validation = enabled ? validateProductionSupply(ctx, config, supply) : { errors: [], fieldErrors: {} };
  const hasErrors = validation.errors.length > 0 || extraHasError;
  const readiness = relicSupplyReadiness(config.supply, relic, !hasErrors);
  const relicState = readiness.state;
  const summary = extraHasError && validation.errors.length === 0
    ? '待修正节奏'
    : supplyHeadBadge(config, supply, validation.fieldErrors, validation.errors.length, relicState === 'ready');
  return (
    <section className="production-supply-panel ds-surface" aria-labelledby="production-supply-title">
      <h2 id="production-supply-title" className="supply-accordion-heading">
        <button
          type="button"
          id="production-supply-toggle"
          className="supply-accordion-head ds-grid-2"
          aria-expanded={expanded}
          aria-controls={expanded ? 'production-supply-body' : undefined}
          aria-describedby={relicState !== 'not-required' && relicState !== 'ready' ? 'production-supply-relic-status' : undefined}
          onClick={() => onExpandedChange(!expanded)}
        >
          <span className="supply-accordion-title ds-row">
            <Icon name="filter" />
            <span>{SUPPLY_PANEL_TITLE}</span>
          </span>
          <span className={`supply-head-badge${hasErrors ? ' is-error' : ''}`} data-testid="supply-head-badge">
            {summary}
          </span>
          <Icon name={expanded ? 'chevron-up' : 'chevron-down'} />
        </button>
      </h2>
      <ProductionRelicPanelStatus state={relicState} relic={relic} handlers={relicRetryHandlers} />
      {expanded && (
        <div className="supply-panel-body" id="production-supply-body">
          <div className="supply-master-row ds-row-wrap-between">
            <label className="production-checkbox">
              <input
                type="checkbox"
                checked={enabled}
                onChange={(event) => {
                  if (event.target.checked) onSupply({ ...supply, enabled: true }, { kind: 'supply-keys', keys: ['sup'] });
                  else onSupply({ ...supply, enabled: false }, { kind: 'supply-reset-all' });
                }}
              />
              <span>{SUPPLY_ENABLE_LABEL}</span>
            </label>
            {enabled && (
              <button type="button" className="btn supply-reset" onClick={() => onSupply(undefined, { kind: 'supply-reset-all' })}>
                <Icon name="rotate-ccw" />
                恢复基础基线
              </button>
            )}
          </div>
          <p className="note">{SUPPLY_ENABLE_HELP}</p>
          <ProductionSupplySections
            ctx={ctx}
            config={config}
            supply={supply}
            ledger={ledger}
            onSupply={(next, action) => onSupply(next, action)}
            relic={relic}
            mode={mode}
            syncedTechs={syncedTechs}
            readiness={readiness}
            relicRetryHandlers={relicRetryHandlers}
            fromFormationOrigin={fromFormationOrigin}
          />
          {extraSection ?? null}
        </div>
      )}
    </section>
  );
}

export function SupplyUrlNotice({ notices, onClear }: { notices?: readonly string[]; onClear: () => void }) {
  const list = notices?.length ? notices : [SUPPLY_NOTICE];
  return (
    <div className="supply-url-notice ds-row-wrap-between" role="status" data-testid="supply-url-notice">
      <div>
        {list.map((text) => (
          <p key={text}>{text}</p>
        ))}
      </div>
      <button type="button" className="btn" onClick={onClear}>
        清除提示
      </button>
    </div>
  );
}

export function SupplyDistanceFields({
  walk,
  farm,
  walkOptions,
  farmOptions,
  className = 'production-settings',
  onWalk,
  onFarm,
}: {
  walk: number;
  farm: number;
  walkOptions: readonly number[];
  farmOptions: readonly number[];
  className?: string;
  onWalk: (walk: number) => void;
  onFarm: (farm: number) => void;
}) {
  return (
    <div className={className}>
      <label>
        木金石单程距离
        <select value={walk} onChange={(event) => onWalk(Number(event.target.value))}>
          {walkOptions.map((distance) => (
            <option key={distance} value={distance}>
              {distance} 格
            </option>
          ))}
        </select>
      </label>
      <label>
        农田单程距离
        <select value={farm} onChange={(event) => onFarm(Number(event.target.value))}>
          {farmOptions.map((distance) => (
            <option key={distance} value={distance}>
              {distance} 格
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
