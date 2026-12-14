import { civByEn } from '../../../data';
import { AGE_ZH } from '../../../domain/ratings';
import type { SimResearchSummary } from '../../../domain/simResearchCost';
import type { NumStat, StatSet, Unit } from '../../../domain/types';
import { Icon } from '../../../shared/ui/Icon';
import { fmtStat } from '../../../shared/utils/simFormat';
import { SimResourceList } from './SimCostAtoms';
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

const BASE_SUMMARY_STATS: readonly [NumStat, string][] = [
  ['atk', '攻击力'],
  ['hp', '生命值'],
  ['ma', '近战护甲'],
  ['pa', '穿刺护甲'],
];

/** Narrow-screen sticky summary bar (<= 900px visible, >= 901px hidden). */
export function SimLiveSummaryBar({ unit, civ, age, base, cur, selectedCount, summary, stepDiff, onJumpResult, onJumpTarget }: SimLiveSummaryBarProps) {
  const civZh = civByEn(civ)?.zh ?? civ;
  const ageShort = AGE_ZH[age]?.slice(0, 2) ?? '';
  const showRange = base.rng > 0 || cur.rng > 0;
  const stats: readonly [NumStat, string][] = showRange ? [...BASE_SUMMARY_STATS, ['rng', '射程']] : BASE_SUMMARY_STATS;

  return (
    <section className="simw-sticky-summary" aria-label="实时结果摘要" data-t="simw-sticky-summary">
      <div className="simw-sum-head">
        <div className="simw-sum-who">
          <span className="simw-sum-who-text">
            {civZh} · {unit.zh} · {ageShort}
          </span>
        </div>
        <button type="button" className="simw-sum-jump" onClick={onJumpResult}>
          <span>看完整结果</span>
          <Icon name="arrow-down" />
        </button>
      </div>

      <div className="simw-sum-stats" data-cols={showRange ? 5 : 4}>
        {stats.map(([key, label]) => {
          const delta = cur[key] - base[key];
          const changed = Math.abs(delta) > 1e-9;
          return (
            <div className={`simw-sum-cell${changed ? ' is-changed' : ''}`} key={key} data-stat={key}>
              <span className="simw-sum-label">{label}</span>
              <strong className="simw-sum-num num nw">{fmtStat(key, cur[key])}</strong>
            </div>
          );
        })}
      </div>

      <div className="simw-sum-research" data-t="simw-sum-research">
        <strong className="simw-sum-count num nw">{selectedCount} 项</strong>
        <span className="simw-sum-cost-label">实付</span>
        <span className="simw-sum-cost">
          {summary.state === 'empty' ? (
            <span className="num nw">—</span>
          ) : summary.state === 'unverified-only' ? (
            <span className="simw-bill-unverified nw">费用未核实</span>
          ) : summary.state === 'partial' ? (
            <span className="simw-bill-partial">
              <span className="simw-bill-partial-tag nw">已核小计</span>
              {summary.allVerifiedFree ? (
                <span className="simw-bill-zero num nw">0 资源</span>
              ) : (
                <SimResourceList cost={summary.cost} base={summary.discounted ? summary.baseCost : undefined} compact />
              )}
            </span>
          ) : summary.state === 'free' || summary.allVerifiedFree ? (
            <span className="simw-bill-zero num nw">0 资源</span>
          ) : (
            <SimResourceList cost={summary.cost} base={summary.discounted ? summary.baseCost : undefined} compact />
          )}
        </span>
      </div>

      {stepDiff && (
        <div className={`simw-sum-diff${stepDiff.hasChanges ? '' : ' is-unchanged'}`} data-t="simw-sticky-diff">
          <div className="simw-sum-diff-head">
            <div className="simw-sum-diff-meta">
              <span className="simw-diff-k nw">本次差额</span>
              <span className="simw-diff-act">{stepDiff.actionLabel}</span>
              {stepDiff.extraCount > 0 && <span className="simw-diff-extra num nw">另有 {stepDiff.extraCount} 项变化</span>}
            </div>
            <button type="button" className="simw-diff-jump" onClick={() => onJumpTarget(stepDiff.primaryJumpId)}>
              <span>{stepDiff.primaryJumpLabel}</span>
              <Icon name="arrow-right" />
            </button>
          </div>
          {stepDiff.ageTransitionLabel && <p className="simw-diff-age">{stepDiff.ageTransitionLabel}</p>}
          <p className="simw-sum-diff-headline">{stepDiff.headline}</p>
          <p className="simw-sum-diff-cost">
            <span className="num nw">{stepDiff.costDiffText}</span>
            <span className="num nw">{stepDiff.timeDiffText}</span>
          </p>
        </div>
      )}
    </section>
  );
}
