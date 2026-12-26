/** Standalone combat breakpoints page (issue 2643). */
import { useMemo } from 'react';
import { computeCombatBreakpoints } from '../../../domain/dashboardCombatBreakpoints';
import { makeSimContext } from '../../../domain/simulator';
import { SliceStateGuard } from '../../../shared/ui/DashboardSectionShell';
import { useCoreTrees } from '../../../shared/utils/useCoreTrees';
import type { DashboardViewProps } from '../boardMeta';
import { DashboardBoardShell } from '../components/DashboardBoardShell';
import { DashboardSliceError } from '../components/DashboardPrimitives';
import { CombatBreakpointsSection } from '../views/CombatBreakpointsSection';
import '../views/combat-view.css';

function BreakpointsBody({ search, onViewParamsChange }: DashboardViewProps) {
  const params = new URLSearchParams(search);
  const ageParam = params.get('age');
  const era = ageParam === '2' || ageParam === '3' || ageParam === '4' ? (Number(ageParam) as 2 | 3 | 4) : 0;
  const effectParam = params.get('effect');
  const effect = effectParam === 'crossed' || effectParam === 'unchanged' ? effectParam : 'all';

  const resources = useCoreTrees();
  const computed = useMemo(() => {
    const core = resources.core.data;
    const trees = resources.trees.data;
    if (!core || !trees) return {};
    try {
      return {
        cards: computeCombatBreakpoints({
          ctx: makeSimContext(core.techs, trees),
          unitById: core.unitById,
        }),
      };
    } catch (error) {
      return { error };
    }
  }, [resources.core.data, resources.trees.data]);

  const failure = resources.core.error
    ? { label: '核心目录', retry: () => { resources.core.retry(); if (resources.trees.error) resources.trees.retry(); } }
    : resources.trees.error ? { label: '科技树', retry: resources.trees.retry }
    : computed.error ? { label: '关键升级断点', retry: resources.retry, incomplete: true }
    : null;
  if (failure) {
    return (
      <div className="dash-combat" data-testid="dashboard-breakpoints-view">
        <DashboardSliceError sliceLabel={failure.label} incomplete={'incomplete' in failure && failure.incomplete === true} onRetry={failure.retry} />
      </div>
    );
  }
  if (resources.core.pending || resources.trees.pending || !computed.cards) {
    return (
      <div className="dash-combat" data-testid="dashboard-breakpoints-view">
        <SliceStateGuard status="loading" label="关键升级断点" />
      </div>
    );
  }

  return (
    <div className="dash-combat" data-testid="dashboard-breakpoints-view">
      <CombatBreakpointsSection
        cards={computed.cards}
        era={era}
        result={effect}
        onEraChange={(next) => onViewParamsChange({ age: next === 0 ? undefined : String(next) })}
        onResultChange={(next) => onViewParamsChange({ effect: next === 'all' ? undefined : next })}
      />
    </div>
  );
}

export default function BreakpointsPage() {
  return <DashboardBoardShell slug="breakpoints">{(props) => <BreakpointsBody {...props} />}</DashboardBoardShell>;
}
