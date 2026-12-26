/** Standalone counters & special mechanisms page (issue 2643). */
import { useMemo } from 'react';
import { civs } from '../../../data';
import { computeHighMultiplierCounters, computeNegativeArmorUnits } from '../../../domain/dashboardCombatCounters';
import { computeSpecialMechanisms } from '../../../domain/dashboardCombatMechanisms';
import { buildReverseCounterCatalogMeta } from '../../../domain/reverseCounters';
import { makeSimContext } from '../../../domain/simulator';
import { SliceStateGuard } from '../../../shared/ui/DashboardSectionShell';
import { useCoreTrees } from '../../../shared/utils/useCoreTrees';
import type { DashboardViewProps } from '../boardMeta';
import { DashboardBoardShell } from '../components/DashboardBoardShell';
import { DashboardSliceError } from '../components/DashboardPrimitives';
import { CombatMechanismsSection } from '../views/CombatMechanismsSection';
import '../views/combat-view.css';

function MechanismsBody({ search, onViewParamsChange }: DashboardViewProps) {
  const params = new URLSearchParams(search);
  const armorMode = params.get('armor') === 'all' ? 'all' : 'melee';
  const resources = useCoreTrees();

  const computed = useMemo(() => {
    const core = resources.core.data;
    const trees = resources.trees.data;
    if (!core || !trees) return {};
    try {
      const ctx = makeSimContext(core.techs, trees);
      const input = { ctx, civs, units: core.units, unitById: core.unitById, techs: core.techs, trees };
      const meta = buildReverseCounterCatalogMeta(core.units, core.unitById);
      const civNames = Object.fromEntries(civs.map((c) => [c.en, c.zh]));
      return {
        highCounters: computeHighMultiplierCounters(input),
        negativeArmor: computeNegativeArmorUnits(meta.canonicalUnits),
        specialMechanisms: computeSpecialMechanisms({ ...input, civNames }),
      };
    } catch (error) {
      return { error };
    }
  }, [resources.core.data, resources.trees.data]);

  const failure = resources.core.error
    ? { label: '核心目录', retry: () => { resources.core.retry(); if (resources.trees.error) resources.trees.retry(); } }
    : resources.trees.error ? { label: '科技树', retry: resources.trees.retry }
    : computed.error ? { label: '克制与特殊机制', retry: resources.retry, incomplete: true }
    : null;
  if (failure) {
    return (
      <div className="dash-combat" data-testid="dashboard-mechanisms-view">
        <DashboardSliceError sliceLabel={failure.label} incomplete={'incomplete' in failure && failure.incomplete === true} onRetry={failure.retry} />
      </div>
    );
  }
  if (resources.core.pending || resources.trees.pending || !computed.highCounters || !computed.negativeArmor || !computed.specialMechanisms) {
    return (
      <div className="dash-combat" data-testid="dashboard-mechanisms-view">
        <SliceStateGuard status="loading" label="高倍克制与特殊机制" />
      </div>
    );
  }

  return (
    <div className="dash-combat" data-testid="dashboard-mechanisms-view">
      <CombatMechanismsSection
        highCounters={computed.highCounters}
        negativeArmor={computed.negativeArmor}
        specialMechanisms={computed.specialMechanisms}
        armorMode={armorMode}
        onArmorModeChange={(next) => onViewParamsChange({ armor: next === 'melee' ? undefined : next })}
      />
    </div>
  );
}

export default function MechanismsPage() {
  return <DashboardBoardShell slug="mechanisms">{(props) => <MechanismsBody {...props} />}</DashboardBoardShell>;
}
