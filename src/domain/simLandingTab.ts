/** 轻量科技模拟器落点 Tab 解析（供 routeScroll 与 simWorkbenchCodec 复用，避免将完整编解码拉入主公共桶，issue 2624）。 */
import { isPlainRecord } from '../shared/utils/queryCodec';

export type SimWorkbenchTab = 'stats' | 'audit';

export interface SimLandingTabResolution {
  readonly tab: SimWorkbenchTab;
  readonly source: 'explicit-tab' | 'focus-audit' | 'opp-param' | 'default';
  readonly canonicalTab: SimWorkbenchTab | undefined;
  readonly targetsAuditFocus: boolean;
  readonly consumedFocusAudit: boolean;
}

export function parseSimTabHint(search: string): { readonly explicitTab: SimWorkbenchTab | null; readonly hasOppParam: boolean } {
  const raw = search.startsWith('?') ? search.slice(1) : search;
  const params = new URLSearchParams(raw);
  const hasOppParam = params.getAll('opp').length > 0;
  const tabValues = params.getAll('tab');
  const explicitTab: SimWorkbenchTab | null =
    tabValues.length === 1 && (tabValues[0] === 'stats' || tabValues[0] === 'audit') ? tabValues[0] : null;
  return { explicitTab, hasOppParam };
}

/** 4 级落点优先级纯函数：explicit tab -> focusAudit -> opp param -> default stats。 */
export function resolveSimulatorLandingTab(
  parsed: { readonly explicitTab: SimWorkbenchTab | null; readonly hasOppParam: boolean },
  state: unknown,
): SimLandingTabResolution {
  const rec = isPlainRecord(state) ? state : null;
  const focusAudit = rec?.focusAudit === true;
  const hasOpp = parsed.hasOppParam;

  if (parsed.explicitTab !== null) {
    const keepStats = parsed.explicitTab === 'stats' && hasOpp;
    return {
      tab: parsed.explicitTab,
      source: 'explicit-tab',
      canonicalTab: parsed.explicitTab === 'audit' ? 'audit' : keepStats ? 'stats' : undefined,
      targetsAuditFocus: parsed.explicitTab === 'audit',
      consumedFocusAudit: focusAudit,
    };
  }
  if (focusAudit) {
    return { tab: 'audit', source: 'focus-audit', canonicalTab: 'audit', targetsAuditFocus: true, consumedFocusAudit: true };
  }
  if (hasOpp) {
    return { tab: 'audit', source: 'opp-param', canonicalTab: undefined, targetsAuditFocus: true, consumedFocusAudit: false };
  }
  return { tab: 'stats', source: 'default', canonicalTab: undefined, targetsAuditFocus: false, consumedFocusAudit: false };
}
