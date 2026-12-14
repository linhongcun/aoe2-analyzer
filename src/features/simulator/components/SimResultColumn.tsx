import { Fragment, type RefObject } from 'react';
import { civByEn } from '../../../data';
import { clampBonusDamageResistance, formatBdrPercent, formatBdrSigned, hasIgnoreArmor } from '../../../domain/damageCore';
import { mainAttackType } from '../../../domain/duel';
import type { CivRelicBonus } from '../../../domain/effects';
import { AGE_ZH } from '../../../domain/ratings';
import type { SimEffectiveCostView } from '../../../domain/simEffectiveCost';
import type { SimResearchSummary } from '../../../domain/simResearchCost';
import type { SimReadyState } from '../../../domain/simWorkbench';
import type { NumStat, StatSet } from '../../../domain/types';
import type { UnitPortraitDpsView } from '../../../domain/unitPortrait';
import { StatIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { ArmorClasses, BonusTable } from '../../../shared/ui/sim/SimCombatBasis';
import { OrderedCost, SimEffectiveCost } from '../../../shared/ui/sim/SimEffectiveCost';
import { ownSimTeamBonuses, type SimTeamBonusItem } from '../../../shared/ui/sim/SimTeamBonusCard';
import { NumWrappedText } from '../../../shared/ui/widgets';
import { DATA_SOURCES } from '../../../shared/utils/dataInfo';
import { fmtStat, SIM_ROWS } from '../../../shared/utils/simFormat';
import '../../../shared/ui/sim/sim-form.css';
import { SimResearchBlock } from './SimCostAtoms';
import { SimKpiHero } from './SimLiveCard';
import { SimMethodologyCard, SimRelatedToolsCard, SimSelectedReceiptCard } from './SimResultExtras';
import type { SimStepDiffView } from './simWorkbenchDiff';
import type { SimSelectedReceiptRow } from './simWorkbenchTechView';
import type { SimDuelExport } from './simWorkbenchUrlAudit';

export interface SimResultColumnProps {
  state: SimReadyState;
  base: StatSet;
  cur: StatSet;
  dps: UnitPortraitDpsView;
  cmpStats: StatSet | null;
  cmpDps: UnitPortraitDpsView | null;
  cmpRelic: CivRelicBonus | null;
  effectiveCost: SimEffectiveCostView | undefined;
  researchSummary: SimResearchSummary;
  selectedReceipt: readonly SimSelectedReceiptRow[];
  civNotes: readonly string[];
  teamBonuses: readonly SimTeamBonusItem[];
  stepDiff: SimStepDiffView | null;
  duelExport: SimDuelExport;
  highlightTargetId: string | null;
  resultHeadingRef: RefObject<HTMLHeadingElement>;
  onJumpTarget: (targetId: string) => void;
  onReturnToSelection: () => void;
  onBeforeDetailLink?: (el: HTMLElement | null) => void;
}

const MINUS = '\u2212';

function formatTableDelta(key: NumStat, delta: number): { text: string; tone: 'up' | 'dn' | 'flat' } {
  if (Math.abs(delta) <= 1e-9) return { text: '—', tone: 'flat' };
  const absText = fmtStat(key, Math.abs(delta)).replace(/s$/, '');
  const sign = delta > 0 ? '+' : MINUS;
  const good = key === 'rof' || key === 'bt' || key === 'minr' ? delta < 0 : delta > 0;
  return { text: `${sign}${absText}`, tone: good ? 'up' : 'dn' };
}

function formatDpsDelta(dps: UnitPortraitDpsView): { text: string; tone: 'up' | 'dn' | 'flat' } {
  if (!dps.applicable || dps.value === null || dps.baseValue === null) return { text: '—', tone: 'flat' };
  const diff = dps.value - dps.baseValue;
  if (Math.abs(diff) <= 0.005) return { text: '—', tone: 'flat' };
  return { text: `${diff > 0 ? '+' : MINUS}${Math.abs(diff).toFixed(2)}`, tone: diff > 0 ? 'up' : 'dn' };
}

/** Full result section below the split workspace. */
export function SimResultColumn({
  state,
  base,
  cur,
  dps,
  cmpStats,
  cmpDps,
  cmpRelic,
  effectiveCost,
  researchSummary,
  selectedReceipt,
  civNotes,
  teamBonuses,
  stepDiff,
  duelExport,
  highlightTargetId,
  resultHeadingRef,
  onJumpTarget,
  onReturnToSelection,
  onBeforeDetailLink,
}: SimResultColumnProps) {
  const unit = state.resolved.unit;
  const origin = unit.formOrigin;
  const civZh = civByEn(state.civ)?.zh ?? state.civ;
  const cmpZh = state.cmp ? (civByEn(state.cmp)?.zh ?? state.cmp) : '';
  const ageShort = AGE_ZH[state.age]?.slice(0, 2) ?? '';
  const ownTeamBonuses = ownSimTeamBonuses(state.civ, teamBonuses);
  const rows: [NumStat, string, string][] = SIM_ROWS.map(([k, n, ic]) => [k, n, ic === null ? (mainAttackType(unit) === '穿刺' ? 'patk' : 'atk') : ic]);
  const thumbRof = (state.sel.has(437) ? state.avail.find((x) => x.t.id === 437)?.ef : null)?.filter((e) => e.s === 'rof') ?? [];

  const showIgnoreArmor = hasIgnoreArmor(base.ca) || hasIgnoreArmor(cur.ca) || (cmpStats !== null && hasIgnoreArmor(cmpStats.ca));
  const bBdr = clampBonusDamageResistance(base.bdr);
  const sBdr = clampBonusDamageResistance(cur.bdr);
  const cBdr = cmpStats ? clampBonusDamageResistance(cmpStats.bdr) : 0;
  const showBdr = bBdr > 0 || sBdr > 0 || (cmpStats !== null && cBdr > 0);
  const bdrDelta = sBdr - bBdr;

  const normalizeRegen = (v: number | undefined): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);
  const bRegen = normalizeRegen(base.regenPerMin);
  const sRegen = normalizeRegen(cur.regenPerMin);
  const cRegen = cmpStats ? normalizeRegen(cmpStats.regenPerMin) : 0;
  const showRegen = bRegen > 0 || sRegen > 0 || (cmpStats !== null && cRegen > 0);
  const regenDelta = sRegen - bRegen;
  const fmtRegenNum = (v: number) => String(Number(v.toFixed(1)));
  const dpsDelta = formatDpsDelta(dps);

  return (
    <section id="sim-full-result" className="simw-full-result" aria-labelledby="sim-result-heading" data-t="simw-full-result">
      <div className="simw-result-bar">
        <h2 ref={resultHeadingRef} id="sim-result-heading" tabIndex={-1} className="simw-result-heading">
          模拟结果
        </h2>
        <button type="button" className="simw-back-btn" onClick={onReturnToSelection} data-t="simw-back-to-select">
          <Icon name="arrow-up" />
          <span>回到选择</span>
        </button>
      </div>

      <div className="simw-result-top ds-panel">
        <div className="simw-result-mobile-hero">
          <p className="simw-result-who">
            {civZh} · {unit.zh} · {ageShort}
          </p>
          <SimKpiHero base={base} cur={cur} dps={dps} compact />
        </div>

        <div className={highlightTargetId === 'sim-research-bill' ? 'simw-flash-wrap is-flash-target' : 'simw-flash-wrap'}>
          <SimResearchBlock selectedCount={state.sel.size} summary={researchSummary} asLedger />
        </div>

        {stepDiff && (
          <section className="simw-result-diff" aria-label="本次差额详情" data-t="simw-result-diff">
            <div className="simw-result-diff-head">
              <span className="simw-diff-k nw">本次差额</span>
              <span className="simw-diff-act">{stepDiff.actionLabel}</span>
              {stepDiff.ageTransitionLabel && <span className="simw-diff-age-inline">{stepDiff.ageTransitionLabel}</span>}
            </div>

            {stepDiff.hasChanges ? (
              <div className="simw-result-diff-list">
                {stepDiff.items.map((item, idx) => (
                  <button
                    key={item.id}
                    type="button"
                    className={idx === 0 ? 'simw-diff-item is-primary' : 'simw-diff-item'}
                    onClick={() => onJumpTarget(item.jumpTargetId)}
                  >
                    <span className="simw-diff-item-text">{item.summaryText}</span>
                    <Icon name="arrow-down" />
                  </button>
                ))}
              </div>
            ) : (
              <p className="simw-diff-unchanged-line">{stepDiff.headline}</p>
            )}

            <p className="simw-result-diff-cost">
              <span className="num nw">{stepDiff.costDiffText}</span>
              <span className="num nw">{stepDiff.timeDiffText}</span>
            </p>

            {(stepDiff.addedNames.length > 0 || stepDiff.removedNames.length > 0) && (
              <div className="simw-result-diff-techs">
                {stepDiff.addedNames.length > 0 && <span>新增 {stepDiff.addedNames.join('、')}</span>}
                {stepDiff.removedNames.length > 0 && <span>移除 {stepDiff.removedNames.join('、')}</span>}
              </div>
            )}

            <p className="simw-result-diff-note">差额只比较两次方案，不代表退款。</p>
          </section>
        )}
      </div>

      <section className="simw-section-card ds-panel" aria-labelledby="sim-stats-heading">
        <h3 id="sim-stats-heading" className="simw-card-title">
          属性对比
        </h3>
        <p className="simw-card-sub" data-t="sim-compare-context">
          {cmpStats
            ? `当前为${civZh}自选方案，${cmpZh}为同一单位的帝王满数值科技，圣物为 0 件。对照不计入账单。`
            : `当前为${civZh}自选方案。较基础包含已计入的文明和团队效果。`}
        </p>

        <div className="sim-table-scroll simw-table-scroll" tabIndex={0} role="region" aria-label="属性对比表">
          <table className="stat simtab">
            <thead>
              <tr>
                <th scope="col">属性</th>
                <th scope="col">基础</th>
                <th scope="col">较基础</th>
                <th scope="col">当前</th>
                {cmpStats && <th scope="col">{cmpZh ? `${cmpZh}满科技` : '对照文明满科技'}</th>}
              </tr>
            </thead>
            <tbody>
              {rows.map(([k, n, ic]) => {
                const delta = formatTableDelta(k, cur[k] - base[k]);
                const rowId = `sim-row-${k}`;
                return (
                  <Fragment key={k}>
                    <tr id={rowId} tabIndex={-1} className={highlightTargetId === rowId ? 'is-flash-target' : undefined}>
                      <td>
                        <StatIcon k={ic} t={n} />
                        {n}
                      </td>
                      <td className="num nw">{fmtStat(k, base[k])}</td>
                      <td className={`num nw${delta.tone === 'up' ? ' up' : delta.tone === 'dn' ? ' dn' : ' simw-flat'}`}>{delta.text}</td>
                      <td className="num nw">
                        <b>{fmtStat(k, cur[k])}</b>
                      </td>
                      {cmpStats && <td className="num nw">{fmtStat(k, cmpStats[k])}</td>}
                    </tr>
                    {k === 'acc' && (
                      <>
                        {showIgnoreArmor && (
                          <tr
                            id="sim-row-ignore-armor"
                            tabIndex={-1}
                            data-t="sim-ignore-armor"
                            className={highlightTargetId === 'sim-row-ignore-armor' ? 'is-flash-target' : undefined}
                          >
                            <td>无视护甲</td>
                            <td className="nw">{hasIgnoreArmor(base.ca) ? '是' : '否'}</td>
                            <td className="nw">{hasIgnoreArmor(cur.ca) !== hasIgnoreArmor(base.ca) ? (hasIgnoreArmor(cur.ca) ? '新增' : '移除') : '—'}</td>
                            <td className="nw">
                              <b>{hasIgnoreArmor(cur.ca) ? '是' : '否'}</b>
                            </td>
                            {cmpStats && <td className="nw">{hasIgnoreArmor(cmpStats.ca) ? '是' : '否'}</td>}
                          </tr>
                        )}
                        {showBdr && (
                          <tr id="sim-row-bdr" tabIndex={-1} data-t="sim-bdr" className={highlightTargetId === 'sim-row-bdr' ? 'is-flash-target' : undefined}>
                            <td>额外伤害减免</td>
                            <td className="num nw">{formatBdrSigned(bBdr)}</td>
                            <td className={`num nw${Math.abs(bdrDelta) > 1e-9 ? (bdrDelta > 0 ? ' up' : ' dn') : ' simw-flat'}`}>
                              {Math.abs(bdrDelta) > 1e-9 ? (bdrDelta > 0 ? `${MINUS}${formatBdrPercent(bdrDelta)}` : `+${formatBdrPercent(-bdrDelta)}`) : '—'}
                            </td>
                            <td className="num nw">
                              <b>{formatBdrSigned(sBdr)}</b>
                            </td>
                            {cmpStats && <td className="num nw">{formatBdrSigned(cBdr)}</td>}
                          </tr>
                        )}
                        {showRegen && (
                          <tr
                            id="sim-row-regen"
                            tabIndex={-1}
                            data-t="sim-regen"
                            className={highlightTargetId === 'sim-row-regen' ? 'is-flash-target' : undefined}
                          >
                            <td>生命回复</td>
                            <td className="num nw">{fmtRegenNum(bRegen)} HP/分</td>
                            <td className={`num nw${Math.abs(regenDelta) > 1e-9 ? (regenDelta > 0 ? ' up' : ' dn') : ' simw-flat'}`}>
                              {Math.abs(regenDelta) > 1e-9 ? `${regenDelta > 0 ? '+' : MINUS}${fmtRegenNum(Math.abs(regenDelta))}` : '—'}
                            </td>
                            <td className="num nw">
                              <b>{fmtRegenNum(sRegen)} HP/分</b>
                            </td>
                            {cmpStats && <td className="num nw">{fmtRegenNum(cRegen)} HP/分</td>}
                          </tr>
                        )}
                      </>
                    )}
                  </Fragment>
                );
              })}

              <tr
                id="sim-row-dps"
                tabIndex={-1}
                data-t="sim-row-dps"
                className={highlightTargetId === 'sim-row-dps' ? 'simw-dps-row is-flash-target' : 'simw-dps-row'}
              >
                <td>裸 DPS</td>
                <td className="num nw">{dps.applicable ? dps.baseText : '不适用'}</td>
                <td className={`num nw${dpsDelta.tone === 'up' ? ' up' : dpsDelta.tone === 'dn' ? ' dn' : ' simw-flat'}`}>{dpsDelta.text}</td>
                <td className="num nw">
                  <b>{dps.applicable ? dps.valueText : '不适用'}</b>
                </td>
                {cmpStats && <td className="num nw">{cmpDps?.applicable ? cmpDps.valueText : '不适用'}</td>}
              </tr>
            </tbody>
          </table>
        </div>

        <div
          id="sim-effective-cost"
          tabIndex={-1}
          className={highlightTargetId === 'sim-effective-cost' ? 'simw-effective-wrap is-flash-target' : 'simw-effective-wrap'}
        >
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
      </section>

      <SimSelectedReceiptCard selectedReceipt={selectedReceipt} onBeforeDetailLink={onBeforeDetailLink} />

      <section className="simw-section-card ds-panel" aria-label="攻击加成与护甲类别">
        <div
          id="sim-bonus-section"
          tabIndex={-1}
          className={highlightTargetId === 'sim-bonus-section' ? 'simw-combat-block is-flash-target' : 'simw-combat-block'}
        >
          <BonusTable B={base.bonus} S={cur.bonus} C={cmpStats?.bonus ?? null} cmpLabel={`${cmpZh}满科技`} headingLevel={3} title="攻击加成" />
        </div>
        <div
          id="sim-armor-section"
          tabIndex={-1}
          className={highlightTargetId === 'sim-armor-section' ? 'simw-combat-block is-flash-target' : 'simw-combat-block'}
        >
          <ArmorClasses list={Object.entries(cur.armc)} headingLevel={3} />
        </div>
      </section>

      <SimMethodologyCard />
      <SimRelatedToolsCard civ={state.civ} civZh={civZh} duelExport={duelExport} />
    </section>
  );
}
