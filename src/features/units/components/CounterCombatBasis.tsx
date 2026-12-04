import type { Unit } from '../../../domain/types';
import { ArmorClasses, BonusTable } from '../../../shared/ui/sim/SimPanel';

export const COUNTER_BONUS_HEADING_ID = 'unit-counter-bonus-title';

export function CounterCombatBasis({ u, invalid }: { u: Unit; invalid: boolean }) {
  const bonuses = Object.fromEntries(u.atks.filter(([name, amount]) => name !== '近战' && name !== '穿刺' && amount !== 0));
  const armorClasses = u.armc.filter(([name]) => !/^类别\d+$/.test(name));
  return (
    <div className="ud-counter-combat" data-t="counter-combat-basis">
      {u.id === 331 && <p className="ud-kicker">下列攻击加成按已核同的展开攻击字段列出。</p>}
      <div className="ud-combat">
        {Object.keys(bonuses).length > 0 && (
          <BonusTable
            B={bonuses}
            signedBase={u.formOrigin?.kind === 'dismount'}
            headingLevel={3}
            compact
            headingId={COUNTER_BONUS_HEADING_ID}
            headingTabIndex={-1}
          />
        )}
        <div className="ud-armor">
          {u.id === 331 && (
            <p className="ud-kicker" data-t="trebuchet-armor">
              下列为目录打包记录的护甲类别，不代表展开态。
            </p>
          )}
          <ArmorClasses list={armorClasses} headingLevel={3} compact />
          {u.formOrigin?.kind === 'dismount' && <p className="ud-kicker">下马后不再属于骑兵，改按步兵受克制；数值为该类别护甲。</p>}
        </div>
      </div>
      {invalid && (
        <p className="ud-kicker" role="status" data-t="unit-category-warning">
          本单位类别资料部分无法解析；已跳过异常值，不会补成 0。
        </p>
      )}
    </div>
  );
}
