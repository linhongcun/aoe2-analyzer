import { civByEn } from '../../../data';
import { AGE_ZH } from '../../../domain/ratings';
import type { SimEffectiveCostView } from '../../../domain/simEffectiveCost';
import type { SimResearchSummary } from '../../../domain/simResearchCost';
import type { NumStat, StatSet, Unit } from '../../../domain/types';
import type { UnitPortraitDpsView } from '../../../domain/unitPortrait';
import { UnitIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { fmtStat } from '../../../shared/utils/simFormat';
import { SimResearchBlock, SimUnitTrainingInline } from './SimCostAtoms';
import type { SimStepDiffView } from './simWorkbenchDiff';

export interface SimLiveCardProps {
  unit: Unit;
  civ: string;
  age: number;
  base: StatSet;
  cur: StatSet;
  dps: UnitPortraitDpsView;
  selectedCount: number;
  summary: SimResearchSummary;
  effectiveCost: SimEffectiveCostView | undefined;
  stepDiff: SimStepDiffView | null;
  onJumpResult: () => void;
  onJumpTarget: (targetId: string) => void;
}

const MINUS = '\u2212';
export const BASE_KPIS: readonly [NumStat, string][] = [
  ['atk', '攻击力'],
  ['hp', '生命值'],
  ['ma', '近战护甲'],
  ['pa', '穿刺护甲'],
];

export function SimStepDiffBox({
  stepDiff,
  onJumpTarget,
  compact = false,
}: {
  stepDiff: SimStepDiffView;
  onJumpTarget: (targetId: string) => void;
  compact?: boolean;
}) {
  const jumpBtn = (
    <button type="button" className="simw-diff-jump" onClick={() => onJumpTarget(stepDiff.primaryJumpId)}>
      <span>{stepDiff.primaryJumpLabel}</span>
      <Icon name="arrow-right" />
    </button>
  );
  const extra = stepDiff.extraCount > 0 && <span className="simw-diff-extra num nw">另有 {stepDiff.extraCount} 项变化</span>;
  return (
    <div
      className={`${compact ? 'simw-sum-diff' : 'simw-diff-box'}${stepDiff.hasChanges ? '' : ' is-unchanged'}`}
      data-t={compact ? 'simw-sticky-diff' : 'simw-live-diff'}
    >
      <div className={compact ? 'simw-sum-diff-head' : 'simw-diff-head'}>
        <div className={compact ? 'simw-sum-diff-meta' : 'simw-diff-title-row'}>
          <span className="simw-diff-k nw">本次差额</span>
          <span className="simw-diff-act">{stepDiff.actionLabel}</span>
          {compact && extra}
        </div>
        {compact ? jumpBtn : <div className="simw-diff-actions">{jumpBtn}{extra}</div>}
      </div>
      {stepDiff.ageTransitionLabel && <p className="simw-diff-age">{stepDiff.ageTransitionLabel}</p>}
      <p className={compact ? 'simw-sum-diff-headline' : 'simw-diff-headline'}>{stepDiff.headline}</p>
      <p className={compact ? 'simw-sum-diff-cost' : 'simw-diff-cost'}>
        <span className="num nw">{stepDiff.costDiffText}</span>
        <span className="num nw">{stepDiff.timeDiffText}</span>
      </p>
    </div>
  );
}

function formatBaseDeltaText(key: NumStat, delta: number): { text: string; tone: 'up' | 'dn' | 'flat' } {
  if (Math.abs(delta) <= 1e-9) return { text: '较基础 不变', tone: 'flat' };
  const absFormatted = fmtStat(key, Math.abs(delta)).replace(/s$/, '');
  const sign = delta > 0 ? '+' : MINUS;
  const good = key === 'rof' || key === 'bt' || key === 'minr' ? delta < 0 : delta > 0;
  return { text: `较基础 ${sign}${absFormatted}`, tone: good ? 'up' : 'dn' };
}

/** Shared dark DPS hero + 4/5 KPI grid used by both the desktop live aside and mobile full result top band. */
export function SimKpiHero({ base, cur, dps, compact = false }: { base: StatSet; cur: StatSet; dps: UnitPortraitDpsView; compact?: boolean }) {
  const showRange = base.rng > 0 || cur.rng > 0;
  const kpis: readonly [NumStat, string][] = showRange ? [...BASE_KPIS, ['rng', '射程']] : BASE_KPIS;

  return (
    <div className={compact ? 'simw-kpi-hero is-compact' : 'simw-kpi-hero'}>
      <div className="simw-dps-bento" data-t="simw-dps-bento">
        <div className="simw-dps-main">
          <span className="simw-dps-k">裸 DPS</span>
          <strong className="simw-dps-val num nw">{dps.applicable ? dps.valueText : '不适用'}</strong>
        </div>
        <div className="simw-dps-meta">
          {dps.applicable ? (
            <>
              <span className="simw-dps-base num nw">基础 {dps.baseText}</span>
              <span className="simw-dps-foot">{dps.footnote}</span>
            </>
          ) : (
            <span className="simw-dps-foot">{dps.unavailableReason}</span>
          )}
        </div>
      </div>

      <div className="simw-kpi-grid" data-cols={showRange ? 5 : 4}>
        {kpis.map(([key, label]) => {
          const delta = cur[key] - base[key];
          const info = formatBaseDeltaText(key, delta);
          return (
            <div className={`simw-kpi-cell is-${info.tone}`} key={key} data-live-stat={key}>
              <span className="simw-kpi-label">{label}</span>
              <strong className="simw-kpi-val num nw">{fmtStat(key, cur[key])}</strong>
              <span className={`simw-kpi-delta num nw is-${info.tone}`}>{info.text}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Desktop right-column sticky live summary card (>= 901px). */
export function SimLiveCard({ unit, civ, age, base, cur, dps, selectedCount, summary, effectiveCost, stepDiff, onJumpResult, onJumpTarget }: SimLiveCardProps) {
  const civZh = civByEn(civ)?.zh ?? civ;
  const ageZh = AGE_ZH[age] ?? '';

  return (
    <aside className="simw-live-aside" aria-label="即时结果" data-t="simw-live-card">
      <div className="simw-live-card ds-panel">
        <div className="simw-live-head">
          <div className="simw-live-who">
            <UnitIcon u={unit} eager fetchPriority="high" />
            <div className="simw-live-who-copy">
              <strong className="simw-live-unit">{unit.zh}</strong>
              <span className="simw-live-sub">
                {civZh} · {ageZh}
              </span>
            </div>
          </div>
          <span className="simw-live-badge nw">即时结果</span>
        </div>

        <SimKpiHero base={base} cur={cur} dps={dps} />

        {stepDiff && <SimStepDiffBox stepDiff={stepDiff} onJumpTarget={onJumpTarget} />}

        <SimResearchBlock selectedCount={selectedCount} summary={summary} />

        <SimUnitTrainingInline unit={unit} effectiveCost={effectiveCost} />

        <button type="button" className="simw-jump-full-btn" onClick={onJumpResult}>
          <span>看完整结果</span>
          <Icon name="arrow-down" />
        </button>
      </div>
    </aside>
  );
}
