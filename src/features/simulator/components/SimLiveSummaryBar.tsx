import { civByEn } from '../../../data';
import { AGE_ZH } from '../../../domain/ratings';
import type { SimResearchSummary } from '../../../domain/simResearchCost';
import type { NumStat, StatSet, Unit } from '../../../domain/types';
import { Icon } from '../../../shared/ui/Icon';
import { fmtStat } from '../../../shared/utils/simFormat';
import { SimResearchCostValue } from './SimCostAtoms';
import { BASE_KPIS, SimStepDiffBox } from './SimLiveCard';
import type { SimStepDiffView } from './simWorkbenchDiff';

export interface SimLiveSummaryBarProps {
  unit: Unit;
  civ: string;
  age: number;
  base: StatSet;
  cur: StatSet;
  selectedCount: number;
  summary: SimResearchSummary;
  stepDiff: SimStepDiffView | null;
  onJumpResult: () => void;
  onJumpTarget: (targetId: string) => void;
}

/** Narrow-screen sticky summary bar (<= 900px visible, >= 901px hidden). */
export function SimLiveSummaryBar({ unit, civ, age, base, cur, selectedCount, summary, stepDiff, onJumpResult, onJumpTarget }: SimLiveSummaryBarProps) {
  const civZh = civByEn(civ)?.zh ?? civ;
  const ageShort = AGE_ZH[age]?.slice(0, 2) ?? '';
  const showRange = base.rng > 0 || cur.rng > 0;
  const stats: readonly [NumStat, string][] = showRange ? [...BASE_KPIS, ['rng', '射程']] : BASE_KPIS;

  return (
    <section className="simw-sticky-summary" aria-label="实时结果摘要" data-t="simw-sticky-summary">
      <div className="simw-sum-head">
        <div className="simw-sum-who">
          <span className="simw-sum-who-text">{civZh} · {unit.zh} · {ageShort}</span>
        </div>
        <button type="button" className="simw-sum-jump" onClick={onJumpResult}>
          <span>看完整结果</span>
          <Icon name="arrow-down" />
        </button>
      </div>

      <div className="simw-sum-stats" data-cols={showRange ? 5 : 4}>
        {stats.map(([key, label]) => (
          <div className={`simw-sum-cell${Math.abs(cur[key] - base[key]) > 1e-9 ? ' is-changed' : ''}`} key={key} data-stat={key}>
            <span className="simw-sum-label">{label}</span>
            <strong className="simw-sum-num num nw">{fmtStat(key, cur[key])}</strong>
          </div>
        ))}
      </div>

      <div className="simw-sum-research" data-t="simw-sum-research">
        <strong className="simw-sum-count num nw">{selectedCount} 项</strong>
        <span className="simw-sum-cost-label">实付</span>
        <span className="simw-sum-cost">
          <SimResearchCostValue summary={summary} compact />
        </span>
      </div>

      {stepDiff && <SimStepDiffBox stepDiff={stepDiff} onJumpTarget={onJumpTarget} compact />}
    </section>
  );
}
