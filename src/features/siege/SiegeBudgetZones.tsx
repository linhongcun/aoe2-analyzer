/** issue 1873：同预算拆建筑横向对照的辅助子块（前置门槛块 + 分区 2–5：持续打不掉 / 预算不足 / 不可造 / 未核实）。 */
import type {
  SiegeBudgetInsufficientRow,
  SiegeBudgetRowBase,
  SiegeBudgetUnbreakableRow,
  SiegeBudgetUntrainableRow,
  SiegeBudgetUnverifiedRow,
} from '../../domain/siegeBudgetCompare';
import type { Cost } from '../../domain/types';
import { Icon } from '../../shared/ui/Icon';
import { costEntries, formatBudgetNumber, formatRegenAmount, formatSiegeDamage } from './siegeDisplay';

function CostInline({ cost }: { cost: Cost }) {
  const entries = costEntries(cost);
  if (!entries.length) return null;
  return (
    <>
      {entries.map((item, idx) => (
        <span key={item.unit}>
          {idx > 0 && ' + '}
          <span className="num nw">
            {formatBudgetNumber(item.value)} {item.unit}
          </span>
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
      <span className={row.requiresCastle ? 'sbg-gate sbg-gate-castle ds-pill' : 'sbg-gate sbg-gate-free ds-pill'}>
        <Icon name={row.requiresCastle ? 'castle' : 'check'} />
        {row.requiresCastle ? (
          <span className="nw">
            需城堡（<span className="num nw">650 石</span>）
          </span>
        ) : (
          <span className="nw">免城堡（攻城厂）</span>
        )}
      </span>
      {(hasUpgrade || hasTech || row.requiresChemistryUnlock) && (
        <span className="sbg-sub">
          {hasUpgrade && (
            <span className="sbg-sub-part">
              升级 <CostInline cost={row.upgradeCost} />
            </span>
          )}
          {hasTech && (
            <span className="sbg-sub-part">
              科技 <CostInline cost={row.techCost} />
            </span>
          )}
          {row.requiresChemistryUnlock && <span className="sbg-sub-part nw">需先研究化学</span>}
        </span>
      )}
    </div>
  );
}

interface SiegeBudgetSecondaryZonesProps {
  unbreakable: readonly SiegeBudgetUnbreakableRow[];
  insufficientBudget: readonly SiegeBudgetInsufficientRow[];
  untrainable: readonly SiegeBudgetUntrainableRow[];
  unverified: readonly SiegeBudgetUnverifiedRow[];
  onApply: (row: SiegeBudgetUnbreakableRow) => void;
}

export function SiegeBudgetSecondaryZones({ unbreakable, insufficientBudget, untrainable, unverified, onApply }: SiegeBudgetSecondaryZonesProps) {
  return (
    <>
      {unbreakable.length > 0 && (
        <div className="sbg-zone sbg-zone-unbreakable ds-subcard" data-testid="sbg-zone-unbreakable">
          <h3>持续打不掉（净伤 ≤ 0）</h3>
          <ul className="sbg-zone-list ds-stack-md ds-list-reset">
            {unbreakable.map((row) => (
              <li key={row.key} className="sbg-zone-item ds-row-wrap-between">
                <div className="sbg-zone-copy ds-stack-md">
                  <strong>
                    {row.unitZh} · {row.schemeLabel}
                  </strong>
                  <span className="sbg-sub">
                    <span className="num nw">
                      {row.count} {row.counter}
                    </span>{' '}
                    每轮总伤 <span className="num nw">{formatSiegeDamage(row.unbreakable.volleyDamage)}</span> ≤ 轮间回复{' '}
                    <span className="num nw">+{formatRegenAmount(row.unbreakable.regenPerInterval)} HP</span>
                  </span>
                </div>
                <button type="button" className="sbg-zone-btn" onClick={() => onApply(row)}>
                  载入主面板
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {insufficientBudget.length > 0 && (
        <div className="sbg-zone sbg-zone-insufficient ds-subcard" data-testid="sbg-zone-insufficient">
          <h3>预算不足 1 台</h3>
          <ul className="sbg-zone-list ds-stack-md ds-list-reset">
            {insufficientBudget.map((row) => (
              <li key={row.key} className="sbg-zone-item ds-row-wrap-between">
                <div className="sbg-zone-copy ds-stack-md">
                  <strong>
                    {row.unitZh} · {row.schemeLabel}
                  </strong>
                  <span className="sbg-sub">
                    预算不足 <span className="num nw">1 {row.counter}</span>（需 ≥ <span className="num nw">{formatBudgetNumber(row.unitTotal)} 资</span>）
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {untrainable.length > 0 && (
        <div className="sbg-zone sbg-zone-untrainable ds-subcard" data-testid="sbg-zone-untrainable">
          <h3>不可造</h3>
          <ul className="sbg-zone-list ds-stack-md ds-list-reset">
            {untrainable.map((row) => (
              <li key={row.key} className="sbg-zone-item ds-row-wrap-between">
                <div className="sbg-zone-copy ds-stack-md">
                  <strong>{row.unitZh}</strong>
                  <span className="sbg-sub">{row.reason}</span>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {unverified.length > 0 && (
        <div className="sbg-zone sbg-zone-unverified ds-subcard" data-testid="sbg-zone-unverified">
          <h3>规则或数据未核实（不参与排名）</h3>
          <ul className="sbg-zone-list ds-stack-md ds-list-reset">
            {unverified.map((row) => (
              <li key={row.key} className="sbg-zone-item ds-row-wrap-between">
                <div className="sbg-zone-copy ds-stack-md">
                  <strong>
                    {row.unitZh} · {row.schemeLabel}
                  </strong>
                  <span className="sbg-sub">{row.reason}</span>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}
