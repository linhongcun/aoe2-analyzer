import { Link } from 'react-router-dom';
import type { Civ, Unit } from '../../../domain/types';
import { Icon } from '../../../shared/ui/Icon';

const CONFIRMED_TRANSPORT_IDS = new Set([422, 545, 548, 1105, 1258]);
const RAM_UNIT_IDS = new Set([422, 548, 1258]);

export function UnitTransportCapacity({ unit, civ }: { unit: Unit; civ?: Civ }) {
  if (!CONFIRMED_TRANSPORT_IDS.has(unit.id)) return null;

  const capacity = unit.garrisonCapacity;
  const hasCapacity = capacity !== undefined && Number.isSafeInteger(capacity) && capacity >= 0;
  const saracenBonus =
    unit.id === 545 && civ?.en === 'Saracens'
      ? civ.bon.find((bonus) => bonus.startsWith('运输船'))?.match(/运载量\s*(\+\d+)(?=\s*[，。；]|$)/u)?.[1]
      : undefined;

  return (
    <div className="ud-capacity ds-subcard" data-t="unit-capacity">
      <dl className="ud-capacity-row ds-row-between">
        <dt className="ud-stat-lab">
          <Icon name="package" />
          基础容量
        </dt>
        <dd className={hasCapacity ? 'ud-capacity-value num nw' : 'nw'}>{hasCapacity ? capacity : '待核实'}</dd>
      </dl>
      <p className="ud-kicker">{hasCapacity ? '本单位的基础载量，不含文明加成。' : '暂无可靠的基础载量。'}</p>
      {saracenBonus && (
        <dl className="ud-capacity-row ud-capacity-bonus ds-row-between ds-text2-sm">
          <dt>{civ?.zh}文明加成</dt>
          <dd>
            运载量 <span className="num nw">{saracenBonus}</span>
          </dd>
        </dl>
      )}
      {RAM_UNIT_IDS.has(unit.id) && hasCapacity && (
        <div className="ud-ram-garrison" data-t="unit-ram-garrison">
          <div className="ud-ram-garrison-head ds-row-between">
            <span className="ud-ram-garrison-title">{unit.zh}驻兵</span>
            <span className="ud-ram-garrison-ver num nw">DE {__DATA_SOURCES__.patch.build}</span>
          </div>
          <p className="ud-ram-garrison-copy">
            最多搭载 <span className="num nw">6 名</span>。每名步兵使移速 <span className="num nw">+0.05 格/秒</span>、对所有建筑攻击 <span className="num nw">+10</span>，最多 <span className="num nw">6 名</span>生效。
          </p>
          <p className="ud-ram-garrison-copy">步弓手、徒步火药兵和村民仅受庇护，车毁后弹出。</p>
          <Link className="ud-ram-garrison-link" data-t="unit-ram-siege-link" to={`/siege?unit=${unit.id}&gar=6`}>
            <span>带 <span className="num nw">6 名</span>步兵试算拆建筑</span>
            <Icon name="arrow-right" className="ic" />
          </Link>
        </div>
      )}
    </div>
  );
}
