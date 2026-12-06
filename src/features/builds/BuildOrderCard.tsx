import { Link } from 'react-router-dom';
import type { BuildOrder } from '../../domain/buildOrder';
import type { MissingCoreUnit } from '../../domain/buildFeasibility';
import { Icon } from '../../shared/ui/Icon';
import { displayBuildMap } from './buildMapLabel';
import type { ListMeta } from './listMeta';
import { NumUnitText } from './NumUnitText';

const AGE = ['', '黑暗', '封建', '城堡', '帝王'];

function scale(id: string, vils: number, age: number) {
  return `${vils} ${id === 'hybrid-fish-18' ? '村民' : '人口'}${AGE[age] ?? ''}`;
}

export function BuildOrderCard({
  order,
  to,
  abPath,
  meta,
  timePending = false,
  feasible = true,
  missingUnits = [],
  recommendation = null,
  degraded = false,
  waterConflict = false,
}: {
  order: BuildOrder;
  to: string;
  abPath: string;
  meta?: ListMeta;
  timePending?: boolean;
  feasible?: boolean;
  missingUnits?: readonly MissingCoreUnit[];
  recommendation?: 'listed' | 'generic' | null;
  degraded?: boolean;
  waterConflict?: boolean;
}) {
  const showTime = feasible && !degraded && !waterConflict;
  return (
    <li
      id={`bo-${order.id}`}
      className={`bo-catalog-item${recommendation ? ' is-recommended' : ''}${feasible ? '' : ' is-infeasible'}`}
      data-t="build-order"
      data-feasible={feasible ? 'true' : 'false'}
    >
      <div>
        <h3 className="bo-catalog-name">
          <Link to={to}>{order.name.zh}</Link>
        </h3>
        <p className="bo-catalog-facts">
          <span className="bo-catalog-en">{order.name.en}</span>
          <span className="bo-catalog-dot" aria-hidden="true">
            ·
          </span>
          <span className="num nw">{scale(order.id, order.target.vils, order.target.age)}</span>
          <span className="bo-catalog-dot" aria-hidden="true">
            ·
          </span>
          <span>{displayBuildMap(order.map)}</span>
        </p>
        {recommendation && (
          <p className={`bo-rec-badge is-${recommendation}`} data-t="bo-rec">
            <Icon name={recommendation === 'listed' ? 'check' : 'compass'} />
            {recommendation === 'listed' ? '资料标注适用' : '常见开局参考'}
          </p>
        )}
        {!feasible && missingUnits.length > 0 && (
          <p className="bo-missing-badge" data-t="bo-missing">
            <Icon name="x" />
            <span>缺少：</span>
            {missingUnits.map((unit, index) => (
              <span className="nw" key={unit.id}>
                {unit.zh}
                {index < missingUnits.length - 1 ? '、' : ''}
              </span>
            ))}
          </p>
        )}
        {waterConflict && (
          <p className="bo-water-conflict-badge" data-t="bo-water-conflict">
            <Icon name="triangle-alert" />
            <span>无水体不适用 · 需船坞与渔船</span>
          </p>
        )}
        {showTime && (
          <p className={`bo-timebox${timePending || !meta?.time ? ' is-pending' : ''}`}>
            <Icon name="clock" />
            {timePending || !meta?.time ? (
              <span className="bo-time-pending">正在估算…</span>
            ) : (
              <>
                <span className="num nw" data-t="bo-time">
                  {meta.time}
                </span>
                <span className="bo-catalog-dot" aria-hidden="true">
                  ·
                </span>
                <span className="bo-basis nw" data-t="bo-basis">
                  {meta.basis}
                </span>
              </>
            )}
          </p>
        )}
        <p className="bo-catalog-summary">
          <NumUnitText text={order.summary} />
        </p>
      </div>
      <div className="bo-catalog-actions">
        {!waterConflict && (
          <Link className={`bo-catalog-ab${feasible ? '' : ' is-secondary'}`} to={abPath} data-t="bo-launch-ab">
            <Icon name="scale" />
            <span>{feasible ? '载入基线 A 发起 A/B 实验' : '作经济参考载入 A/B'}</span>
          </Link>
        )}
        <Link className={feasible && !waterConflict ? 'bo-catalog-go' : 'bo-catalog-go is-secondary'} to={to}>
          {waterConflict ? '查看冲突说明' : feasible ? '查看时间线' : '仍查看通用步骤'}
        </Link>
      </div>
    </li>
  );
}
