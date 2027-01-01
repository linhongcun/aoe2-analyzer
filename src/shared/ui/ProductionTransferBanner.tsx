import { useLocation, useNavigate } from 'react-router-dom';
import { civByEn } from '../../data';
import { DEFAULT_PRODUCTION_COUNT } from '../../domain/productionCatalog';
import type { ProductionTransferNotice } from '../../domain/productionTransfer';
import { AGE_ZH } from '../../domain/ratings';
import { readProductionTransfer, withoutProductionTransfer } from '../utils/productionTransferState';
import { Icon } from './Icon';
import { NumWrappedText } from './widgets';
import { useLayoutEffect, useRef } from 'react';
import './productionTransfer.css';

function ProductionModeTransferText({ value }: { value: Extract<ProductionTransferNotice, { source: 'total' | 'production' }> }) {
  const restored = value.restoredLines ?? [];
  const pending = value.pendingLines ?? [];
  if (value.transferKind) {
    const total = value.source === 'production';
    const civ = civByEn(value.civ!)?.zh ?? value.civ;
    const age = AGE_ZH[value.age!];
    const change = value.contextChange;
    const field = total ? '训练数量' : '建筑数量';
    return (
      <>
        <strong>
          {!value.count
            ? '没有可带入的兵种'
            : value.transferKind === 'initial'
              ? change && change.kind !== 'age'
                ? `已带入${civ}的兵种`
                : `已带入${total ? '持续生产' : '训练总价'}的兵种`
              : value.transferKind === 'mixed'
                ? `部分${field}已恢复`
                : `已恢复离开前的${field}`}
        </strong>
        <p>
          {civ} · {age}。
          {change && (
            <>
              {change.kind !== 'age' && `文明已从${civByEn(change.fromCiv)?.zh ?? change.fromCiv}改为${civ}。`}
              {change.kind !== 'civ' && `时代已从${AGE_ZH[change.fromAge]}改为${age}。`}
            </>
          )}
        </p>
        {restored.map((line, i) => (
          <p key={i}>
            {line.name}
            {total ? ' ' : `：${line.buildingName ?? '生产建筑'} `}
            <span className="num nw">{total ? `${line.qty} 个` : `${line.count} 座`}</span>
            {line.paused && '（已暂停）'}
            {line.originalBuildingUnavailable && '（原建筑不可选）'}。
          </p>
        ))}
        {pending.map((line, i) => (
          <p key={i}>
            {line.name}
            {total ? (
              '待填写训练数量，未按建筑数量换算。'
            ) : (
              <>
                按{line.buildingName || '生产建筑'} <span className="num nw">1 座</span>起算，未按训练数量换算。
              </>
            )}
          </p>
        ))}
        {value.skipped.map((row, i) => (
          <p key={i}>
            {row.reason === 'pending'
              ? '待选行未带入。'
              : row.reason === 'hero'
                ? `已跳过${row.name}：唯一英雄不持续生产。`
                : `已跳过${row.name}：${row.reason === 'current' ? '当前不可用' : '目标模式不可选'}。`}
          </p>
        ))}
        {!value.count && <p>{total ? '训练列表为空。' : '下面是默认方案。'}</p>}
        {value.walk != null && (
          <p>
            木金石单程 <span className="num nw">{value.walk} 格</span>，农田单程 <span className="num nw">{value.farm} 格</span>。
          </p>
        )}
        <p>{value.techNames?.length ? `已带入可用科技：${value.techNames.join('、')}。` : '没有需带入的可用科技。'}</p>
      </>
    );
  }
  return (
    <>
      <strong>
        {value.count ? (
          <>
            已带入{value.source === 'total' ? '训练总价' : '持续生产'}的 <span className="num nw">{value.count} 种兵种</span>
          </>
        ) : (
          <>{value.source === 'total' ? '训练总价' : '持续生产'}的兵种没有带入</>
        )}
      </strong>
      {value.count > 0 && (
        <p>
          {value.source === 'total' ? (
            <>
              建筑数量是默认的 <span className="num nw">{DEFAULT_PRODUCTION_COUNT} 座</span>，没有按训练数量换算。请按实际的生产建筑数填写。
            </>
          ) : (
            <>训练数量需要填写：建筑数量不会换算成训练数量。填好后显示合计。</>
          )}
        </p>
      )}
      {value.skipped.length > 0 && (
        <p className="production-transfer-skipped">
          有 <span className="num nw">{value.skipped.length} 行</span>没有带入：
          {value.skipped.map((row, index) => (
            <span key={index}>
              {index > 0 ? '、' : ''}
              {row.reason === 'pending'
                ? '待选行'
                : row.reason === 'hero'
                  ? `${row.name}（唯一英雄不持续生产）`
                  : `${row.name}（${row.reason === 'current' ? '当前不可用' : `${value.source === 'total' ? '持续生产' : '训练总价'}不可选`}）`}
            </span>
          ))}
          。{value.source === 'total' && !value.count ? '下面是默认方案。' : ''}
        </p>
      )}
    </>
  );
}

export function ProductionTransferBanner({ armySummary }: { armySummary?: string } = {}) {
  const location = useLocation();
  const navigate = useNavigate();
  const value = readProductionTransfer(location.state);
  const restoreFocus = useRef(false);
  useLayoutEffect(() => {
    if (!restoreFocus.current) return;
    restoreFocus.current = false;
    document.querySelector<HTMLElement>('nav[aria-label="生产模式"] [aria-current="page"]')?.focus({ preventScroll: true });
  }, [location.key]);
  if (!value || (value.source === 'mixed-duel' && value.search !== location.search)) return null;
  return (
    <aside className="production-transfer ds-row" data-testid="production-transfer">
      <Icon name="info" />
      <div className="production-transfer-copy ds-flex-1" role="status" aria-live="polite">
        {value.source === 'duel' ? (
          <>
            <strong>已带入单位 PK 的 {value.side.toUpperCase()} 方</strong>
            <p>
              {civByEn(value.civ)?.zh ?? value.civ}、{AGE_ZH[value.age]}、{value.unit} <span className="num nw">× {value.qty}</span>
              ，以及影响训练单价的已选科技。另一方、对战模式和战斗结果没有带入。
            </p>
          </>
        ) : value.source === 'mixed-duel' ? (
          <>
            <strong>已带入混编 PK 的 {value.side.toUpperCase()} 方</strong>
            <p>
              {civByEn(value.civ)?.zh ?? value.civ} · {AGE_ZH[value.age]} · <span className="num nw">{value.count} 行</span>
            </p>
            <p>计入单价：{value.pricing.join('、') || '目录训练价与适用的文明折扣'}</p>
            {value.unlocks.length > 0 && <p>训练解锁条件：{value.unlocks.join('、')}</p>}
            <p>
              未带入：
              <NumWrappedText text={[...value.omitted, '另一方', '战斗结果'].join('、')} />
              。合计只含训练费。
            </p>
          </>
        ) : value.source === 'train-compare' ? (
          <>
            <p>
              已恢复{value.unitName}的对照：目标 <span className="num nw">{value.n} 个</span>，
              {value.civNames.length ? `文明为${value.civNames.join('、')}` : '未选择文明'}。
            </p>
          </>
        ) : value.source === 'army-cost' ? (
          <>
            <p>
              已恢复{civByEn(value.civ)?.zh ?? value.civ}
              {AGE_ZH[value.age]}账本：
              {armySummary ? (
                <NumWrappedText text={armySummary} />
              ) : (
                <>
                  <span className="num nw">{value.rowCount} 行兵种</span>、<span className="num nw">{value.doneCount} 项已完成</span>、
                  <span className="num nw">{value.targetCount} 项目标</span>
                </>
              )}
              。
            </p>
          </>
        ) : value.source === 'relic-redirect' ? (
          <p>{value.message}</p>
        ) : (
          <ProductionModeTransferText value={value} />
        )}
      </div>
      <button
        className="btn"
        type="button"
        onClick={() => {
          restoreFocus.current = true;
          navigate(
            { pathname: location.pathname, search: location.search, hash: location.hash },
            { replace: true, state: withoutProductionTransfer(location.state) },
          );
        }}
      >
        知道了
      </button>
    </aside>
  );
}
