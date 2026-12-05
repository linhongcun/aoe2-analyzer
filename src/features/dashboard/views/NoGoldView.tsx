import { useState } from 'react';
import { useCivEvaluation } from '../../../data/civEvaluation';
import type { EvalAge } from '../../../domain/civEvaluationTypes';
import ScissorsSection from './ScissorsSection';
import NoGoldEcoShiftSection from './NoGoldEcoShiftSection';

export default function NoGoldView() {
  const [age, setAge] = useState<EvalAge>(4);
  const full = useCivEvaluation({ age, goldState: 'full', enabled: true });
  const none = useCivEvaluation({ age, goldState: 'none', enabled: true });
  return (
    <>
      <ScissorsSection full={full} none={none} age={age} onAgeChange={setAge} />
      <NoGoldEcoShiftSection full={full} none={none} age={age} />
    </>
  );
}
