import { useCivEvaluation } from '../../../data/civEvaluation';
import type { EvalAge } from '../../../domain/civEvaluationTypes';
import type { ScissorsSortKey } from '../../../domain/dashboardWindows';
import type { DashboardViewProps } from '../dashboardRegistry';
import ScissorsSection from './ScissorsSection';
import NoGoldEcoShiftSection from './NoGoldEcoShiftSection';

const asAge = (value: string | null): EvalAge => (value === '2' || value === '3' ? (Number(value) as EvalAge) : 4);
const asSort = (value: string | null): ScissorsSortKey => (value === 'noneAvg' || value === 'noneMilPeak' ? value : 'drop');
const NOGOLD_SORT_RESET_KEYS = ['nogold.expandedAge', 'nogold.evidence'] as const;
const NOGOLD_AGE_RESET_KEYS = ['nogold.expandedAge', 'nogold.evidence', 'nogold.eco.expandedAge'] as const;

export default function NoGoldView({ search, onViewParamsChange }: DashboardViewProps) {
  const params = new URLSearchParams(search);
  const age = asAge(params.get('age'));
  const sort = asSort(params.get('sort'));
  const full = useCivEvaluation({ age, goldState: 'full', enabled: true });
  const none = useCivEvaluation({ age, goldState: 'none', enabled: true });
  return (
    <>
      <ScissorsSection
        full={full}
        none={none}
        age={age}
        sort={sort}
        onAgeChange={(next) => onViewParamsChange({ age: String(next) }, { resetEntryKeys: NOGOLD_AGE_RESET_KEYS })}
        onSortChange={(next) => {
          if (next !== sort) onViewParamsChange({ sort: next === 'drop' ? undefined : next }, { resetEntryKeys: NOGOLD_SORT_RESET_KEYS });
        }}
      />
      <NoGoldEcoShiftSection full={full} none={none} age={age} />
    </>
  );
}
