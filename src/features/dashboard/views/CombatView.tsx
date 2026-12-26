import { useEffect, useMemo, useState } from 'react';
import { civs } from '../../../data';
import { computeDashboardCombatData, type DashboardCombatData } from '../../../domain/dashboardCombat';
import { DASHBOARD_SUBTABS, defaultDashboardSubTab } from '../../../domain/dashboardUrl';
import { makeSimContext } from '../../../domain/simulator';
import { SliceStateGuard } from '../../../shared/ui/DashboardSectionShell';
import { handleDynamicImportError } from '../../../shared/utils/chunkRecoveryBrowser';
import { useCoreTrees } from '../../../shared/utils/useCoreTrees';
import { DashboardSliceError } from '../components/DashboardPrimitives';
import { DashboardSubTabs } from '../components/DashboardSubTabs';
import type { DashboardViewProps } from '../dashboardRegistry';
import { CombatBreakpointsSection } from './CombatBreakpointsSection';
import { CombatMechanismsSection } from './CombatMechanismsSection';
import { CombatTeamBonusSection } from './CombatTeamBonusSection';
import './combat-view.css';

type BonusUsageModule = typeof import('../../../domain/bonusUsage');
let bonusUsagePromise: Promise<BonusUsageModule> | null = null;
const loadBonusUsage = () =>
  (bonusUsagePromise ??= import('../../../domain/bonusUsage').catch((err: unknown) => { bonusUsagePromise = null; throw err; }));

const COMBAT_SUBTABS = DASHBOARD_SUBTABS.combat!;

export default function CombatView({ search, subTab, onSubTabChange, onViewParamsChange }: DashboardViewProps) {
  const activeSub = subTab && COMBAT_SUBTABS.some((item) => item.key === subTab) ? subTab : defaultDashboardSubTab('combat')!;
  const params = new URLSearchParams(search);
  const ageParam = params.get('age');
  const breakpointEra = ageParam === '2' || ageParam === '3' || ageParam === '4' ? (Number(ageParam) as 2 | 3 | 4) : 0;
  const effectParam = params.get('effect');
  const breakpointEffect = effectParam === 'crossed' || effectParam === 'unchanged' ? effectParam : 'all';
  const armorMode = params.get('armor') === 'all' ? 'all' : 'melee';
  const useParam = params.get('use');
  const teamCategory = useParam === 'speed' || useParam === 'unlock' || useParam === 'combat' || useParam === 'eco' || useParam === 'vision' ? useParam : 'all';
  const teamQuery = params.get('q') ?? '';
  const waterOnly = params.get('water') === '1';
  const ageOnly = params.get('limited') === '1';

  const resources = useCoreTrees();
  const [bonusModule, setBonusModule] = useState<BonusUsageModule | null>(null);
  const [bonusError, setBonusError] = useState(false);
  const [bonusAttempt, setBonusAttempt] = useState(0);

  useEffect(() => {
    if (!resources.core.data || !resources.trees.data || bonusModule) return;
    let live = true;
    void loadBonusUsage().then(
      (mod) => { if (live) setBonusModule(mod); },
      (error: unknown) => { handleDynamicImportError(error, () => { if (live) setBonusError(true); }, { manual: bonusAttempt > 0, shouldProceed: () => live }); },
    );
    return () => { live = false; };
  }, [resources.core.data, resources.trees.data, bonusModule, bonusAttempt]);

  const computed = useMemo((): { data?: DashboardCombatData; error?: unknown } => {
    const core = resources.core.data;
    const trees = resources.trees.data;
    if (!core || !trees || !bonusModule) return {};
    try {
      return {
        data: computeDashboardCombatData({
          ctx: makeSimContext(core.techs, trees),
          civs,
          units: core.units,
          unitById: core.unitById,
          techs: core.techs,
          trees,
          resolveBonusLevel: bonusModule.bonusLevel,
        }),
      };
    } catch (error) {
      return { error };
    }
  }, [resources.core.data, resources.trees.data, bonusModule]);

  const failure = resources.core.error
    ? { label: '核心目录', retry: () => { resources.core.retry(); if (resources.trees.error) resources.trees.retry(); } }
    : resources.trees.error ? { label: '科技树', retry: resources.trees.retry }
    : bonusError ? { label: '加成使用模块', retry: () => { setBonusError(false); setBonusAttempt((v) => v + 1); } }
    : computed.error ? { label: '实战冷知识', retry: resources.retry, incomplete: true }
    : null;

  if (failure) {
    return (
      <div className="dash-combat" data-testid="dashboard-combat-view">
        <DashboardSubTabs groupKey="combat" ariaLabel="实战冷知识子专题" items={COMBAT_SUBTABS} activeSub={activeSub} onSelect={onSubTabChange}>
          <DashboardSliceError sliceLabel={failure.label} incomplete={'incomplete' in failure && failure.incomplete === true} onRetry={failure.retry} />
        </DashboardSubTabs>
      </div>
    );
  }
  if (resources.core.pending || resources.trees.pending || !resources.core.data || !resources.trees.data || !bonusModule || !computed.data) {
    return (
      <div className="dash-combat" data-testid="dashboard-combat-view">
        <DashboardSubTabs groupKey="combat" ariaLabel="实战冷知识子专题" items={COMBAT_SUBTABS} activeSub={activeSub} onSelect={onSubTabChange}>
          <SliceStateGuard status="loading" label="实战冷知识" />
        </DashboardSubTabs>
      </div>
    );
  }

  return (
    <div className="dash-combat" data-testid="dashboard-combat-view">
      <DashboardSubTabs groupKey="combat" ariaLabel="实战冷知识子专题" items={COMBAT_SUBTABS} activeSub={activeSub} onSelect={onSubTabChange}>
        {activeSub === 'breakpoints' && (
          <CombatBreakpointsSection
            cards={computed.data.breakpoints}
            era={breakpointEra}
            result={breakpointEffect}
            onEraChange={(next) => onViewParamsChange({ age: next === 0 ? undefined : String(next) })}
            onResultChange={(next) => onViewParamsChange({ effect: next === 'all' ? undefined : next })}
          />
        )}
        {activeSub === 'mechanisms' && (
          <CombatMechanismsSection
            highCounters={computed.data.highCounters}
            negativeArmor={computed.data.negativeArmor}
            specialMechanisms={computed.data.specialMechanisms}
            armorMode={armorMode}
            onArmorModeChange={(next) => onViewParamsChange({ armor: next === 'melee' ? undefined : next })}
          />
        )}
        {activeSub === 'team-bonuses' && (
          <CombatTeamBonusSection
            catalog={computed.data.teamBonuses}
            category={teamCategory}
            query={teamQuery}
            waterOnly={waterOnly}
            ageOnly={ageOnly}
            onCategoryChange={(next) => onViewParamsChange({ use: next === 'all' ? undefined : next })}
            onQueryChange={(next) => onViewParamsChange({ q: next || undefined }, { replace: true })}
            onWaterOnlyChange={(next) => onViewParamsChange({ water: next ? '1' : undefined })}
            onAgeOnlyChange={(next) => onViewParamsChange({ limited: next ? '1' : undefined })}
            onClearFilters={() => onViewParamsChange({ use: undefined, q: undefined, water: undefined, limited: undefined })}
          />
        )}
      </DashboardSubTabs>
    </div>
  );
}
