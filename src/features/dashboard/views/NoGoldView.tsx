import { useState } from 'react';
import { useCivEvaluation } from '../../../data/civEvaluation';
import type { EvalAge } from '../../../domain/civEvaluationTypes';
import ScissorsSection from './ScissorsSection';

function NoGoldAgeContent({ age, onAgeChange }: { age: EvalAge; onAgeChange: (age: EvalAge) => void }) {
  const full = useCivEvaluation({ age, goldState: 'full', enabled: true });
  const none = useCivEvaluation({ age, goldState: 'none', enabled: true });
  return <ScissorsSection full={full} none={none} age={age} onAgeChange={onAgeChange} />;
}

export default function NoGoldView() {
  const [age, setAge] = useState<EvalAge>(4);
  return <NoGoldAgeContent key={age} age={age} onAgeChange={setAge} />;
}
