import type { ReactNode } from 'react';
import type { Unit } from '../../../domain/types';
import { Icon } from '../../../shared/ui/Icon';
import './unit-notes-traits.css';

type BlastUnit = Pick<Unit, 'blast' | 'blastDamage' | 'blastAttackLevel' | 'friendlyFireDamage'>;
const levelNames = ['含资源', '含树木', '周边单位', '仅主目标'] as const;
const known = (n: number | undefined): n is number => typeof n === 'number' && Number.isFinite(n);
// DAT stores single-precision floats. Keep their raw values in the catalog and drop binary tails for display.
const displayValue = (n: number) => Number(n.toPrecision(7));

export function hasUnitBlastTrait(unit: BlastUnit): boolean {
  const offense = known(unit.blast) && unit.blast > 0;
  const recipient = unit.friendlyFireDamage;
  const hasRecipient = known(recipient) && recipient >= 0;
  return offense || (hasRecipient && recipient !== 1);
}

export function UnitBlast({ unit }: { unit: BlastUnit }) {
  const recipient = unit.friendlyFireDamage;
  const hasRecipient = known(recipient) && recipient >= 0;
  const offense = known(unit.blast) && unit.blast > 0;
  if (!offense && (!hasRecipient || recipient === 1)) return null;

  let damageNode: ReactNode = '待确认';
  const damage = unit.blastDamage;
  if (known(damage)) {
    if (damage > 0) damageNode = <span className="num nw">×{displayValue(damage)}</span>;
    else if (damage === 0) damageNode = <span className="num nw">×0</span>;
    else
      damageNode = (
        <>
          固定伤害 <span className="num nw">{displayValue(damage)}</span>
        </>
      );
  }
  const level = unit.blastAttackLevel;
  const decoded = known(level) && Number.isSafeInteger(level) && level >= 0 ? levelNames[level] : undefined;

  return (
    <>
      {offense && (
        <div className="ud-trait-row" data-trait="blast" data-blast="offense">
          <span className="ud-trait-label ds-row-sm ds-field-label">
            <Icon name="swords" />
            范围溅射
          </span>
          <div className="ud-trait-main">
            <span>
              范围{' '}
              <strong className="num nw" data-blast-field="radius">
                {displayValue(unit.blast)}
              </strong>
            </span>
            <span className="ud-trait-sep" aria-hidden="true">
              ·
            </span>
            <span>
              次要伤害 <strong data-blast-field="damage">{damageNode}</strong>
            </span>
            {decoded !== undefined && (
              <span className="ud-trait-pill is-neutral" data-blast-field="level" data-blast-level={level}>
                {decoded}
              </span>
            )}
          </div>
        </div>
      )}
      {(!hasRecipient || recipient !== 1) && (
        <div className="ud-trait-row" data-trait="friendly-fire" data-blast="friendly-fire">
          <span className="ud-trait-label ds-row-sm ds-field-label">
            <Icon name="shield" />
            友军溅射
          </span>
          <div className="ud-trait-main">
            <span>
              受友军溅射{' '}
              <strong data-blast-field="friendly-fire">{hasRecipient ? <span className="num nw">×{displayValue(recipient)}</span> : '待确认'}</strong>
            </span>
          </div>
          <p className="ud-trait-note">
            {hasRecipient ? (
              '仅受方减伤，不影响打出误伤。'
            ) : (
              <>
                当前形态未收录，不补 <span className="num nw">0</span> 或 <span className="num nw">1</span>。
              </>
            )}
          </p>
        </div>
      )}
    </>
  );
}
