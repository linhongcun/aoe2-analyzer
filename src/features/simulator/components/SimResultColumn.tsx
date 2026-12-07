/** 科技模拟器右栏「模拟结果」（有效训练价、累计研究、属性对比表、已计入说明、克制加成、护甲类别与近似说明，Issue 1912）。 */
import type { RefObject } from 'react';
import { civByEn } from '../../../data';
import type { CivRelicBonus } from '../../../domain/effects';
import { mainAttackType } from '../../../domain/duel';
import type { SimEffectiveCostView } from '../../../domain/simEffectiveCost';
import type { SimResearchSummary } from '../../../domain/simResearchCost';
import type { SimReadyState } from '../../../domain/simWorkbench';
import type { StatSet } from '../../../domain/types';
import { Icon } from '../../../shared/ui/Icon';
import { ArmorClasses, BonusTable } from '../../../shared/ui/sim/SimCombatBasis';
import { OrderedCost, SimEffectiveCost } from '../../../shared/ui/sim/SimEffectiveCost';
import { StatRows, type StatRow } from '../../../shared/ui/sim/SimPanelStats';
import { SimResearchSummaryCard } from '../../../shared/ui/sim/SimResearchSummary';
import { ownSimTeamBonuses, type SimTeamBonusItem } from '../../../shared/ui/sim/SimTeamBonusCard';
import { NumWrappedText } from '../../../shared/ui/widgets';
import { DATA_SOURCES } from '../../../shared/utils/dataInfo';
import { fmtStat, SIM_ROWS } from '../../../shared/utils/simFormat';
import '../../../shared/ui/sim/sim-form.css';

export interface SimResultColumnProps {
  state: SimReadyState;
  base: StatSet;
  cur: StatSet;
  cmpStats: StatSet | null;
  cmpRelic: CivRelicBonus | null;
  effectiveCost: SimEffectiveCostView | undefined;
  researchSummary: SimResearchSummary;
  civNotes: readonly string[];
  teamBonuses: readonly SimTeamBonusItem[];
  resultHeadingRef: RefObject<HTMLHeadingElement>;
}

export function SimResultColumn({
  state,
  base,
  cur,
  cmpStats,
  cmpRelic,
  effectiveCost,
  researchSummary,
  civNotes,
  teamBonuses,
  resultHeadingRef,
}: SimResultColumnProps) {
  const unit = state.resolved.unit;
  const origin = unit.formOrigin;
  const rows: StatRow[] = SIM_ROWS.map(([k, n, ic]) => [k, n, ic === null ? (mainAttackType(unit) === '穿刺' ? 'patk' : 'atk') : ic]);
  const ownTeamBonuses = ownSimTeamBonuses(state.civ, teamBonuses);
  const cmpZh = state.cmp ? (civByEn(state.cmp)?.zh ?? state.cmp) : '';
  const thumbRof = (state.sel.has(437) ? state.avail.find((x) => x.t.id === 437)?.ef : null)?.filter((e) => e.s === 'rof') ?? [];

  return (
    <div className="simw-right">
      <h2 ref={resultHeadingRef} id="sim-result-heading" tabIndex={-1} className="simw-col-title simw-result-heading">
        模拟结果
      </h2>

      {origin ? (
        <p className="sim-form-cost-note ds-subcard ds-row ds-text2-sm" data-t="sim-form-cost-note">
          <Icon name="info" className="ic" />
          <span>
            无独立训练造价 · 造价归属{origin.kind === 'dismount' ? '骑乘原单位' : '原单位'}「{origin.ownerZh}」（
            <OrderedCost cost={origin.ownerCost} /> · <span className="num nw">{origin.ownerTt} 秒</span>）
          </span>
        </p>
      ) : (
        effectiveCost && <SimEffectiveCost view={effectiveCost} headingLevel={2} />
      )}

      <SimResearchSummaryCard
        civ={state.civ}
        age={state.age}
        selectedCount={state.sel.size}
        summary={researchSummary}
        headingLevel={2}
        researchCostNote={origin ? '一次性研究投入，不计入原单位训练价' : '一次性研究投入，不计入单兵训练价'}
      />

      <div className="sim-table-scroll" tabIndex={0} role="region" aria-label="属性对比表">
        <table className="stat simtab">
          <tbody>
            <tr>
              <th>属性</th>
              <th>目录基础</th>
              <th>当前设置下的近似模拟值</th>
              {cmpStats && <th>{cmpZh ? `${cmpZh}满科技` : '对照文明满科技'}</th>}
            </tr>
            <StatRows rows={rows} B={base} S={cur} C={cmpStats} />
          </tbody>
        </table>
      </div>

      {(civNotes.length > 0 || ownTeamBonuses.length > 0) && (
        <div className="simw-included-notes ds-stack-md">
          {civNotes.length > 0 && (
            <p className="note simw-included-note" data-t="sim-civ-bonus-note">
              <Icon name="check" className="ic simw-included-ic" />
              <span>
                已计入文明加成：
                <NumWrappedText text={civNotes.join('；')} />
              </span>
            </p>
          )}
          {ownTeamBonuses.length > 0 && (
            <p className="note simw-included-note" data-t="sim-own-team-note">
              <Icon name="check" className="ic simw-included-ic" />
              <span>
                已自动计入本方常驻团队加成：
                <NumWrappedText text={ownTeamBonuses.map(({ item }) => item.label).join('；')} />
              </span>
            </p>
          )}
        </div>
      )}

      {cmpRelic && (
        <p className="note" data-t="sim-cmp-relic-note">
          对比列「{cmpZh} 满科技」按 <span className="num nw">0 件</span>圣物计算，不含圣物加攻（每件 <span className="num nw">+{cmpRelic.perRelicAtk}</span>
          ，最多 <span className="num nw">+{cmpRelic.maxAtk}</span>）。
        </p>
      )}

      {thumbRof.length > 0 && base.rof > 0 && (
        <p className="note" data-t="thumb-ring-interval">
          扳指单项换算：Δ = 基间隔 × (1/(1+v) − 1)。
          {thumbRof.map((e, i) => (
            <span key={i}>
              基间隔 <span className="num nw">{fmtStat('rof', base.rof)}</span>，仅扳指 <span className="num nw">{fmtStat('rof', base.rof / (1 + e.v))}</span>
              ，单项Δ <span className="num nw">{fmtStat('rof', base.rof / (1 + e.v) - base.rof)}</span>（<span className="num nw">v:{e.v}</span>）。
            </span>
          ))}
          面板总差值还叠加文明与其他效果，不能全部归因于扳指。来源：effects.json / Thumb Ring / s:rof；DE {DATA_SOURCES.patch?.build ?? '待确认'}。
        </p>
      )}

      <BonusTable B={base.bonus} S={cur.bonus} C={cmpStats?.bonus ?? null} cmpLabel={`${cmpZh} 满`} headingLevel={3} />
      <ArmorClasses list={Object.entries(cur.armc)} headingLevel={3} />

      <p className="note" data-t="sim-approx-note">
        <Icon name="triangle-alert" className="ic warn" />
        近似属性只计已建模科技与文明加成。仅文本的独特科技与效果不计入；未建模的文明加成、圣物和英雄效果可能改变实战数值。
      </p>
    </div>
  );
}
