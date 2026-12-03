import { useState } from 'react';
import { useCivEvaluation, type CivEvaluationState } from '../../../data/civEvaluation';
import type { EvalAge } from '../../../domain/civEvaluationTypes';
import ScissorsSection from './ScissorsSection';
import AgeWindowsSection from './AgeWindowsSection';
import PolarizationSection from './PolarizationSection';

export interface LandSliceStates {
  a4Full: CivEvaluationState;
  a4None: CivEvaluationState;
  a3Full: CivEvaluationState;
  a3None: CivEvaluationState;
  a2Full: CivEvaluationState;
  a2None: CivEvaluationState;
}

export default function LandWindowsContent() {
  const [scissorAge, setScissorAge] = useState<EvalAge>(4);
  const states: LandSliceStates = {
    a4Full: useCivEvaluation({ age: 4, goldState: 'full', enabled: true }),
    a4None: useCivEvaluation({ age: 4, goldState: 'none', enabled: true }),
    a3Full: useCivEvaluation({ age: 3, goldState: 'full', enabled: true }),
    a3None: useCivEvaluation({ age: 3, goldState: 'none', enabled: scissorAge === 3 }),
    a2Full: useCivEvaluation({ age: 2, goldState: 'full', enabled: true }),
    a2None: useCivEvaluation({ age: 2, goldState: 'none', enabled: scissorAge === 2 }),
  };
  return (
    <>
      <ScissorsSection states={states} age={scissorAge} onAgeChange={setScissorAge} />
      <AgeWindowsSection states={states} />
      <PolarizationSection state={states.a4Full} />
    </>
  );
}
