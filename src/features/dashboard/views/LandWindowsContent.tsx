import { useCivEvaluation, type CivEvaluationState } from '../../../data/civEvaluation';
import type { EcoCliffSpan } from '../../../domain/dashboardWindows';
import AgeWindowsSection from './AgeWindowsSection';
import PolarizationSection from './PolarizationSection';

export interface LandFullSliceStates {
  a4Full: CivEvaluationState;
  a3Full: CivEvaluationState;
  a2Full: CivEvaluationState;
}

export default function LandWindowsContent({
  ecoSpan,
  onEcoSpanChange,
  polarScope,
  onPolarScopeChange,
}: {
  ecoSpan: EcoCliffSpan;
  onEcoSpanChange: (span: EcoCliffSpan) => void;
  polarScope: 'full' | 'all';
  onPolarScopeChange: (scope: 'full' | 'all') => void;
}) {
  const states: LandFullSliceStates = {
    a4Full: useCivEvaluation({ age: 4, goldState: 'full', enabled: true }),
    a3Full: useCivEvaluation({ age: 3, goldState: 'full', enabled: true }),
    a2Full: useCivEvaluation({ age: 2, goldState: 'full', enabled: true }),
  };
  return (
    <>
      <AgeWindowsSection states={states} ecoSpan={ecoSpan} onEcoSpanChange={onEcoSpanChange} />
      <PolarizationSection state={states.a4Full} sample={polarScope} onSampleChange={onPolarScopeChange} />
    </>
  );
}
