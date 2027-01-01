/** 同预算拆建筑横向对照的辅助子块（前置门槛块 + 4 类次级分区）。 */
import type { ReactNode } from 'react';
import { SIEGE_MAX_COUNT } from '../../domain/siege';
import type {
  SiegeBudgetBreakableRow,
  SiegeBudgetInsufficientRow,
  SiegeBudgetRowBase,
  SiegeBudgetUnbreakableRow,
  SiegeBudgetUntrainableRow,
  SiegeBudgetUnverifiedRow,
} from '../../domain/siegeBudgetCompare';
import type { Cost } from '../../domain/types';
import { Icon } from '../../shared/ui/Icon';
import { costEntries, formatBudgetNumber, formatRegenAmount, formatSiegeDamage } from './siegeDisplay';

export function BudgetSchemeBody({ row, showActiveBadge = false }: { row: SiegeBudgetBreakableRow; showActiveBadge?: boolean }) {
  return (
    <span className="sbg-scheme-body ds-stack-md">
      <span className="sbg-scheme-title ds-row-wrap">
        <span className="nw">{row.unitZh}</span>
        <span className="sbg-civ-badge nw">{row.schemeLabel}</span>
        {showActiveBadge && <span className="sbg-active-badge nw">当前配置</span>}
      </span>
      <span className="sbg-sub">{row.techNames.length ? row.techNames.join('、') : '无攻方科技'}</span>
    </span>
  );
}

export function BudgetCostSummary({ row }: { row: SiegeBudgetBreakableRow }) {
  return (
    <>
      <span className="sbg-main-val nw">
        <span className="num nw">{`${formatBudgetNumber(row.unitTotal)} 资`}</span> × <span className="num nw">{`${row.count} ${row.counter}`}</span>
      </span>
      <span className="sbg-sub">
        实花 <span className="num nw">{formatBudgetNumber(row.spent)}</span> · 余 <span className="num nw">{formatBudgetNumber(row.remain)}</span>
      </span>
      {row.cappedByMaxCount && (
        <span className="sbg-cap-tag nw">
          受主面板上限 <span className="num nw">{SIEGE_MAX_COUNT}</span> 约束
        </span>
      )}
    </>
  );
}

function CostInline({ cost }: { cost: Cost }) {
  const entries = costEntries(cost);
  if (!entries.length) return null;
  return (
    <>
      {entries.map((item, idx) => (
        <span key={item.unit}>
          {idx > 0 && ' + '}
          <span className="num nw">{formatBudgetNumber(item.value)} {item.unit}</span>
        </span>
      ))}
    </>
  );
}

export function PrereqBlock({ row }: { row: SiegeBudgetRowBase }) {
  const hasUpgrade = costEntries(row.upgradeCost).length > 0;
  const hasTech = costEntries(row.techCost).length > 0;
  return (
    <div className="sbg-prereq ds-stack-md">
      <span className={`sbg-gate ${row.requiresCastle ? 'sbg-gate-castle' : 'sbg-gate-free'} ds-pill`}>
        <Icon name={row.requiresCastle ? 'castle' : 'check'} />
        {row.requiresCastle ? <span className="nw">需城堡（<span className="num nw">{formatBudgetNumber(row.castleStoneCost ?? 650)} 石</span>）</span> : <span className="nw">免城堡（攻城厂）</span>}
      </span>
      {(hasUpgrade || hasTech || row.requiresChemistryUnlock) && (
        <span className="sbg-sub">
          {hasUpgrade && <span className="sbg-sub-part">升级 <CostInline cost={row.upgradeCost} /></span>}
          {hasTech && <span className="sbg-sub-part">科技 <CostInline cost={row.techCost} /></span>}
          {row.requiresChemistryUnlock && <span className="sbg-sub-part nw">需先研究化学</span>}
        </span>
      )}
    </div>
  );
}

function BudgetZone({ className, testId, title, children }: { className: string; testId: string; title: string; children: ReactNode }) {
  return (
    <div className={`sbg-zone ${className} ds-subcard`} data-testid={testId}>
      <h3>{title}</h3>
      <ul className="sbg-zone-list ds-stack-md ds-list-reset">{children}</ul>
    </div>
  );
}

export function SiegeBudgetSecondaryZones({
  unbreakable,
  insufficientBudget,
  untrainable,
  unverified,
  onApply,
}: {
  unbreakable: readonly SiegeBudgetUnbreakableRow[];
  insufficientBudget: readonly SiegeBudgetInsufficientRow[];
  untrainable: readonly SiegeBudgetUntrainableRow[];
  unverified: readonly SiegeBudgetUnverifiedRow[];
  onApply: (row: SiegeBudgetUnbreakableRow) => void;
}) {
  return (
    <>
      {unbreakable.length > 0 && (
        <BudgetZone className="sbg-zone-unbreakable" testId="sbg-zone-unbreakable" title="持续打不掉（净伤 ≤ 0）">
          {unbreakable.map((row) => (
            <li key={row.key} className="sbg-zone-item ds-row-wrap-between">
              <div className="sbg-zone-copy ds-stack-md">
                <strong>{row.unitZh} · {row.schemeLabel}</strong>
                <span className="sbg-sub">
                  <span className="num nw">{row.count} {row.counter}</span> 每轮总伤{' '}
                  <span className="num nw">{formatSiegeDamage(row.unbreakable.volleyDamage)}</span> ≤ 轮间回复{' '}
                  <span className="num nw">+{formatRegenAmount(row.unbreakable.regenPerInterval)} HP</span>
                </span>
              </div>
              <button type="button" className="sbg-zone-btn" onClick={() => onApply(row)}>载入主面板</button>
            </li>
          ))}
        </BudgetZone>
      )}
      {insufficientBudget.length > 0 && (
        <BudgetZone className="sbg-zone-insufficient" testId="sbg-zone-insufficient" title="预算不足 1 台">
          {insufficientBudget.map((row) => (
            <li key={row.key} className="sbg-zone-item ds-row-wrap-between">
              <div className="sbg-zone-copy ds-stack-md">
                <strong>{row.unitZh} · {row.schemeLabel}</strong>
                <span className="sbg-sub">
                  预算不足 <span className="num nw">1 {row.counter}</span>（需 ≥ <span className="num nw">{formatBudgetNumber(row.unitTotal)} 资</span>）
                </span>
              </div>
            </li>
          ))}
        </BudgetZone>
      )}
      {untrainable.length > 0 && (
        <BudgetZone className="sbg-zone-untrainable" testId="sbg-zone-untrainable" title="不可造">
          {untrainable.map((row) => (
            <li key={row.key} className="sbg-zone-item ds-row-wrap-between">
              <div className="sbg-zone-copy ds-stack-md">
                <strong>{row.unitZh}</strong>
                <span className="sbg-sub">{row.reason}</span>
              </div>
            </li>
          ))}
        </BudgetZone>
      )}
      {unverified.length > 0 && (
        <BudgetZone className="sbg-zone-unverified" testId="sbg-zone-unverified" title="规则或数据未核实（不参与排名）">
          {unverified.map((row) => (
            <li key={row.key} className="sbg-zone-item ds-row-wrap-between">
              <div className="sbg-zone-copy ds-stack-md">
                <strong>{row.unitZh} · {row.schemeLabel}</strong>
                <span className="sbg-sub">{row.reason}</span>
              </div>
            </li>
          ))}
        </BudgetZone>
      )}
    </>
  );
}
