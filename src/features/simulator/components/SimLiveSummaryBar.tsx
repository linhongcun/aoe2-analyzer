/** 科技模拟器窄屏吸顶实时结果摘要条（<=900px 呈现，>=901px display:none，Issue 1912）。 */
import { civByEn } from '../../../data';
import type { SimResearchSummary } from '../../../domain/simResearchCost';
import type { NumStat, StatSet, Unit } from '../../../domain/types';
import { CivIcon, StatIcon, UnitIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { OrderedCost } from '../../../shared/ui/sim/SimEffectiveCost';
import { fmtStat } from '../../../shared/utils/simFormat';

export interface SimLiveSummaryBarProps {
  unit: Unit;
  civ: string;
  base: StatSet;
  cur: StatSet;
  selectedCount: number;
  summary: SimResearchSummary;
  onJumpResult: () => void;
}

const BASE_SUMMARY_STATS: readonly [NumStat, string][] = [
  ['hp', '生命值'],
  ['atk', '攻击力'],
  ['ma', '近战护甲'],
  ['pa', '穿刺护甲'],
];

export function SimLiveSummaryBar({ unit, civ, base, cur, selectedCount, summary, onJumpResult }: SimLiveSummaryBarProps) {
  const civObj = civByEn(civ);
  const showRange = base.rng > 0 || cur.rng > 0;
  const stats: readonly [NumStat, string][] = showRange ? [...BASE_SUMMARY_STATS, ['rng', '射程']] : BASE_SUMMARY_STATS;

  return (
    <section className="simw-sticky-summary" aria-label="实时结果摘要" data-t="simw-sticky-summary">
      <div className="simw-sum-head">
        <div className="simw-sum-who">
          <UnitIcon u={unit} />
          <span className="simw-sum-unit">{unit.zh}</span>
          <span className="simw-sum-dot" aria-hidden="true">
            ·
          </span>
          {civObj && <CivIcon c={civObj} alt="" />}
          <span className="simw-sum-civ">{civObj?.zh ?? civ}</span>
        </div>
        <button type="button" className="simw-sum-jump" onClick={onJumpResult}>
          <span>看完整结果</span>
          <Icon name="arrow-down" />
        </button>
      </div>

      <div className="simw-sum-stats" data-cols={showRange ? 5 : 4}>
        {stats.map(([key, label]) => {
          const delta = cur[key] - base[key];
          const hasDelta = Math.abs(delta) > 1e-9;
          const deltaText = hasDelta ? `${delta > 0 ? '+' : ''}${fmtStat(key, delta)}` : '';
          return (
            <div className="simw-sum-cell" key={key} data-stat={key}>
              <span className="simw-sum-label">{label}</span>
              <span className="simw-sum-val">
                <strong className="num nw">{fmtStat(key, cur[key])}</strong>
                {hasDelta && <span className={`simw-sum-delta num nw ${delta > 0 ? 'up' : 'dn'}`}>{deltaText}</span>}
              </span>
            </div>
          );
        })}
      </div>

      <div className="simw-sum-research" data-t="simw-sum-research">
        <span className="simw-sum-count">
          累计研究 <strong className="num nw">{selectedCount} 项</strong>
        </span>
        {summary.state !== 'empty' && (
          <>
            <span className="simw-sum-cost">
              {summary.state === 'free' || summary.allVerifiedFree ? (
                <span className="sim-price-pill is-good nw">免费</span>
              ) : summary.state === 'unverified-only' ? (
                <span className="sim-price-pill is-warn nw">费用未核实</span>
              ) : (
                <OrderedCost cost={summary.cost} base={summary.discounted ? summary.baseCost : undefined} />
              )}
            </span>
            <span className="simw-sum-time num nw">
              <StatIcon k="time" t="研究时间" />
              {summary.time}s
            </span>
          </>
        )}
      </div>
    </section>
  );
}
