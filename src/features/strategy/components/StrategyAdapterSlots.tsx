/** 战略工作台适配器渲染槽与规范化分享链接构造（issue 2681 自 StrategyPage 拆出以守 500 行线）。 */
import { useEffect } from 'react';
import type { Core } from '../../../data';
import type { MapMatchSize, MapPhysicalModel } from '../../../domain/mapModelTypes';
import {
  buildStrategyHref,
  type StrategyAge,
  type StrategyInvalidField,
  type StrategyMapId,
  type StrategyTopicSlug,
} from '../../../domain/strategyRoute';
import type { Trees } from '../../../domain/types';
import { setStrategyAdapterRuntimeCtx } from '../strategyAdapterRegistry';
import { focusStrategyErrorField } from '../strategyPageHelpers';
import type {
  StrategyTopicAdapter,
  StrategyTopicCivComparisonSlotProps,
  StrategyTopicDataDeps,
  StrategyTopicSharedContext,
} from '../strategyWorkbenchContract';

/** 监听结果区或比较表的定位请求（如手机端「更改路程」），展开窄屏条件区后双帧移焦。 */
export function useStrategyFocusFieldListener(setControlsOpenOverride: (open: boolean) => void): void {
  useEffect(() => {
    const onFocusReq = (ev: Event) => {
      const fieldId = (ev as CustomEvent<{ fieldId?: string }>).detail?.fieldId;
      if (!fieldId) return;
      if (window.matchMedia?.('(max-width: 900px)').matches) setControlsOpenOverride(true);
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          focusStrategyErrorField([{ param: fieldId, fieldId, label: fieldId, reason: '' }], fieldId, 'auto');
        });
      });
    };
    window.addEventListener('st:focus-field', onFocusReq);
    return () => window.removeEventListener('st:focus-field', onFocusReq);
  }, [setControlsOpenOverride]);
}

export interface StrategyAdapterSlotProps {
  readonly adapter: StrategyTopicAdapter<unknown>;
  readonly shared: StrategyTopicSharedContext;
  readonly state: unknown;
  readonly deps: StrategyTopicDataDeps;
  readonly invalidFields: readonly StrategyInvalidField[];
  readonly onChangeShared: (patch: Partial<Pick<StrategyTopicSharedContext, 'civ' | 'age'>>) => void;
  readonly onChangeState: (next: unknown) => void;
  readonly onPatchQuery: (patch: Readonly<Record<string, string | undefined>>, note?: string) => void;
  readonly onRetryModel: () => void;
  readonly onRetryRelic: () => void;
  readonly onResetTopic: () => void;
}

export const AdapterControlsSlot = ({ adapter, ...rest }: StrategyAdapterSlotProps) => adapter.renderControls(rest);
export const AdapterResultsSlot = ({ adapter, ...rest }: StrategyAdapterSlotProps) => adapter.renderResults(rest);
export const AdapterCivComparisonSlot = ({
  adapter,
  ...rest
}: StrategyTopicCivComparisonSlotProps<unknown> & { readonly adapter: StrategyTopicAdapter<unknown> }) =>
  adapter.renderCivComparison ? adapter.renderCivComparison(rest) : null;

export function buildStrategyShareUrl(opts: {
  readonly adapter: StrategyTopicAdapter<unknown> | null;
  readonly state: unknown;
  readonly hasParsed: boolean;
  readonly core: Core | null;
  readonly trees: Trees | null;
  readonly shared: StrategyTopicSharedContext;
  readonly size: MapMatchSize;
  readonly model: MapPhysicalModel | null;
  readonly map: StrategyMapId;
  readonly topic: StrategyTopicSlug;
  readonly explicitCiv: string | null;
  readonly explicitAge: StrategyAge | null;
  readonly age: StrategyAge;
}): string {
  const { adapter, state, hasParsed, core, trees, shared, size, model, map, topic, explicitCiv, explicitAge, age } = opts;
  if (!adapter?.encodeCanonicalShareQuery || !hasParsed || !core || !trees) {
    return window.location.href;
  }
  setStrategyAdapterRuntimeCtx({ core, trees, prevShared: shared });
  const extra = adapter.encodeCanonicalShareQuery(state, size, model, shared);
  const href = buildStrategyHref({
    map,
    topic,
    size,
    civ: explicitCiv ?? undefined,
    age: explicitAge !== null ? age : undefined,
    extra,
  });
  return `${window.location.origin}${window.location.pathname}#${href}`;
}
