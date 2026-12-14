/** 群战结果内的等资源预算摘要与交换比区块（从 DuelResults 抽离，支持成对训练口径 issue 1384）。 */
import { costSum } from '../../../domain/duel';
import type { Sim2dCostBreakdown } from '../../../domain/sim2d/types';
import { formatTrade, tradeLosses, type Trade } from '../../../domain/trade';
import { batchesForQty, ceilToBatch, isPairTrained, unitTrainCount } from '../../../domain/trainBatch';
import type { Cost, Unit } from '../../../domain/types';
import { formatWeighted, weightedCost, weightedTradeRatio } from '../../../domain/weightedCost';
import { CostView } from '../../../shared/ui/art';
import { PairHintLine } from '../../../shared/ui/PairTrainingHint';
import { DATA_SOURCES } from '../../../shared/utils/dataInfo';
import { formatZeroDeadDismountPhrase, toCost } from '../logic/dismountFormat';
import { isUnavail, type Resolved, type SideState } from '../logic/duelSide';

/** N vs M 模式下由非成对单位切入成对单位时向上取最近偶数；其余切换与参数改动保留原数量。 */
export function pairBatchQtyPatch(mode: string, k: 'a' | 'b', prevUnit: Unit, nextUnit: Unit | undefined, qty: number): Record<string, string> {
  if (mode !== 'n' || isPairTrained(prevUnit) || !isPairTrained(nextUnit)) return {};
  return { [k === 'a' ? 'na' : 'nb']: String(ceilToBatch(qty, unitTrainCount(nextUnit), 200)) };
}

/** N vs M 模式下成对单位在场数为奇数时的提示行（不打断输入栏 Tab 序，360px 独立换行）。仅对数量合法的一侧渲染。 */
export function DuelNPairHints({ A, B, na, nb }: { A: SideState; B: SideState; na: number | null; nb: number | null }) {
  const oddSides = (
    [
      ['A', A, na],
      ['B', B, nb],
    ] as const
  ).filter((entry): entry is readonly ['A' | 'B', SideState, number] => {
    const [, side, qty] = entry;
    return qty !== null && !isUnavail(side) && unitTrainCount(side.owner) > 1 && Math.floor(qty) % unitTrainCount(side.owner) !== 0;
  });
  if (!oddSides.length) return null;
  return (
    <div className="duel-n-pair-hints" data-t="duel-n-pair-hints">
      {oddSides.map(([label, side, qty]) => (
        <PairHintLine key={label} dataT={`duel-n-pair-hint-${label.toLowerCase()}`}>
          {oddSides.length > 1 ? `${label} 方：` : ''}游戏里只能成对训练；带入训练总价时按{' '}
          <span className="num nw">{batchesForQty(Math.floor(qty), unitTrainCount(side.owner))} 对</span>计费。
        </PairHintLine>
      ))}
    </div>
  );
}

export function BudgetSummary({
  A,
  B,
  na,
  nb,
  bud,
  budgetMode = 'r',
  vils = 0,
  mins = 0,
}: {
  A: Resolved;
  B: Resolved;
  na: number;
  nb: number;
  bud: number;
  budgetMode?: 'r' | 'w' | 't';
  vils?: number;
  mins?: number;
}) {
  if (budgetMode === 't') {
    return (
      <div className="pk-budget-summary is-time" data-t="pk-budget-summary">
        <p className="note">
          <strong>
            <span className="num nw">{vils} 名村民</span> × <span className="num nw">{mins} 分钟</span>
          </strong>
        </p>
        <p className="note">等采集时间决定实派数量。损失仍按原资源计算。</p>
        <p className="note">
          A {A.u.zh} <span className="num nw">× {na}</span> · B {B.u.zh} <span className="num nw">× {nb}</span>
        </p>
      </div>
    );
  }
  if (bud <= 0) return null;
  if (budgetMode === 'w') {
    return (
      <div className="pk-budget-summary is-weighted" data-t="pk-budget-summary">
        <p className="note">
          <strong>
            加权预算 <span className="num nw">{bud}</span>
          </strong>
          （折算公式：食 <span className="num nw">×1.0</span> · 木 <span className="num nw">×0.9</span> · 金 <span className="num nw">×1.1</span>）
        </p>
        {(
          [
            ['A', A, na],
            ['B', B, nb],
          ] as const
        ).map(([key, side, count]) => {
          const tc = unitTrainCount(side.owner);
          const isPair = tc > 1;
          const rawUnit = costSum(side.training.price.cost);
          const unitW = weightedCost(side.training.price.cost);
          const batches = isPair ? batchesForQty(count, tc) : count;
          const spentW = Math.round(batches * unitW * 100) / 100;
          const spentRaw = batches * rawUnit;
          return (
            <p key={key} className="note">
              {key} {side.u.zh} <span className="num nw">× {count}</span>：{isPair ? '每对加权价' : '加权单价'}{' '}
              <span className="num nw">{formatWeighted(unitW)}</span>（原价 <span className="num nw">{rawUnit}</span>），加权投入{' '}
              <span className="num nw">{formatWeighted(spentW)}</span>（原始总资源 <span className="num nw">{spentRaw}</span>）
            </p>
          );
        })}
      </div>
    );
  }
  return (
    <p className="note" data-t="pk-budget-summary">
      总资源预算 <span className="num nw">{bud}</span>：
      {(
        [
          ['A', A, na],
          ['B', B, nb],
        ] as const
      ).map(([key, side, count]) => {
        const tc = unitTrainCount(side.owner);
        const isPair = tc > 1;
        const unitCost = costSum(side.training.price.cost);
        const batches = isPair ? batchesForQty(count, tc) : count;
        const spent = batches * unitCost;
        return (
          <span key={key}>
            {' '}
            {key} {side.u.zh} <span className="num nw">× {count}</span>（
            {isPair ? (
              <>
                每对 <span className="num nw">{unitCost}</span>，<span className="num nw">{batches} 对</span>，投入 <span className="num nw">{spent}</span>
              </>
            ) : (
              <>
                单价 <span className="num nw">{unitCost}</span>，投入 <span className="num nw">{spent}</span>
              </>
            )}
            ）
          </span>
        );
      })}
    </p>
  );
}

const fmtRatioNum = (v: number) => {
  const r = Math.round(v * 100) / 100;
  return r.toFixed(2).replace(/\.?0+$/, '');
};

export interface TradeDismountSide {
  readonly dismountedAlive: number;
  readonly dismountedTotal: number;
  readonly mountedLostCost: Sim2dCostBreakdown;
}

export interface TradeDismountInfo {
  readonly a: TradeDismountSide;
  readonly b: TradeDismountSide;
}

function TradeDismountRefCard({
  t,
  budgetMode,
  dismount,
}: {
  t: Trade;
  budgetMode: 'r' | 'w' | 't';
  dismount: TradeDismountInfo;
}) {
  const isWeighted = budgetMode === 'w';
  const aDis = dismount.a.dismountedAlive;
  const bDis = dismount.b.dismountedAlive;
  const refCostA: Cost = aDis > 0 ? toCost(dismount.a.mountedLostCost) : t.a.res;
  const refCostB: Cost = bDis > 0 ? toCost(dismount.b.mountedLostCost) : t.b.res;
  const refWt = weightedTradeRatio(refCostA, refCostB);
  const refA = isWeighted ? refWt.aWeighted : refWt.aRaw;
  const refB = isWeighted ? refWt.bWeighted : refWt.bRaw;
  const bothRefLost = refA > 0 && refB > 0;
  const refRatioW = bothRefLost && refWt.weightedRatio !== null ? fmtRatioNum(refWt.weightedRatio) : null;
  const refRatioRaw = bothRefLost && refWt.rawRatio !== null ? (isWeighted ? fmtRatioNum(refWt.rawRatio) : refWt.rawRatio.toFixed(2)) : null;
  const refValue = bothRefLost
    ? `1 : ${isWeighted ? refRatioW : refRatioRaw}`
    : refA <= 0 && refB <= 0
      ? '双方均无失马与阵亡'
      : refA <= 0
        ? 'A 无失马与阵亡'
        : 'B 无失马与阵亡';
  const build = DATA_SOURCES.patch?.build;

  return (
    <div className="pk-trade-ref" data-t="pk-trade-ref">
      <p className="pk-trade-ref-main">
        失马按骑兵全损参照（A : B）{' '}
        <b className={bothRefLost ? 'pk-trade-value num nw' : 'pk-trade-value is-wrap'} data-t="pk-trade-ref-value">
          {refValue}
        </b>
        {isWeighted && bothRefLost && refRatioRaw && (
          <>
            {' '}
            <span className="pk-trade-raw-pill num nw" data-t="pk-trade-ref-raw-ratio">
              原始 1:1:1 参照 1 : {refRatioRaw}
            </span>
          </>
        )}
      </p>
      {bothRefLost && (
        <p className="note">
          若按失马骑兵全损计：A 每损失 <span className="num nw">1</span> {isWeighted ? '加权资源' : '资源'}，B 损失{' '}
          <span className="num nw">{isWeighted ? refRatioW : refRatioRaw}</span>
          {isWeighted && (
            <>
              （按食 <span className="num nw">1.0</span> · 木 <span className="num nw">0.9</span> · 金 <span className="num nw">1.1</span> 折算）
            </>
          )}
        </p>
      )}
      {(['a', 'b'] as const).map((k) => {
        const sideDis = dismount[k];
        if (sideDis.dismountedAlive <= 0) return null;
        const dead = t[k].dead;
        const cost = k === 'a' ? refCostA : refCostB;
        const wVal = k === 'a' ? refWt.aWeighted : refWt.bWeighted;
        const rVal = k === 'a' ? refWt.aRaw : refWt.bRaw;
        return (
          <p key={k} className="note pk-trade-ref-loss" data-t={`pk-trade-ref-loss-${k}`}>
            {k.toUpperCase()} 失马 <span className="num nw">{sideDis.dismountedTotal} 骑</span>
            {dead > 0 && (
              <>
                （含 <span className="num nw">{dead} 彻底阵亡</span> + <span className="num nw">{sideDis.dismountedAlive} 下马存活</span>）
              </>
            )}
            按全损计{' '}
            {isWeighted ? (
              <>
                <span className="num nw">{formatWeighted(wVal)} 加权</span>（原始总资源 <span className="num nw">{rVal}</span>：
                <CostView c={cost} />）
              </>
            ) : (
              <>
                <span className="num nw">{rVal}</span>（<CostView c={cost} />）
              </>
            )}
          </p>
        );
      })}
      <p className="note pk-trade-ref-note">
        {build ? `DE ${build} 数据` : '当前固定数据'}中下马步兵无独立训练造价，本站不编造残值比例；主口径「彻底阵亡」为战损下限，「失马按骑兵全损」为骑兵机动价值全损上限参照。
      </p>
    </div>
  );
}

/** issue 107 / issue 1384 / issue 2017 / issue 2027 交换比：彻底阵亡主口径 + 下马存活时失马全损上限参照 */
export function TradeRow({
  A,
  B,
  na,
  nb,
  aAlive,
  bAlive,
  budgetMode = 'r',
  dismount,
}: {
  A: Resolved;
  B: Resolved;
  na: number;
  nb: number;
  aAlive: number;
  bAlive: number;
  budgetMode?: 'r' | 'w' | 't';
  dismount?: TradeDismountInfo;
}) {
  const t = tradeLosses({
    na,
    nb,
    aAlive,
    bAlive,
    costA: A.training.price.cost,
    costB: B.training.price.cost,
    trainCountA: unitTrainCount(A.owner),
    trainCountB: unitTrainCount(B.owner),
  });
  const f = formatTrade(t);
  const aDis = dismount?.a.dismountedAlive ?? 0;
  const bDis = dismount?.b.dismountedAlive ?? 0;
  const hasDismountRef = aDis > 0 || bDis > 0;

  const renderMainZeroLabel = () => {
    if (!t.a.total && !t.b.total) {
      if (!hasDismountRef) return '双方均无资源损失';
      return (
        <>
          双方无彻底阵亡（A{' '}
          {aDis > 0 ? <span className="num nw">{formatZeroDeadDismountPhrase(aDis, na)}</span> : '无失马'} · B{' '}
          {bDis > 0 ? <span className="num nw">{formatZeroDeadDismountPhrase(bDis, nb)}</span> : '无失马'}）
        </>
      );
    }
    if (!t.a.total && aDis === 0) return 'A 未损失资源';
    if (!t.b.total && bDis === 0) return 'B 未损失资源';
    if (!t.a.total && aDis > 0) {
      return (
        <>
          A 无彻底阵亡（<span className="num nw">{formatZeroDeadDismountPhrase(aDis, na)}</span>）
        </>
      );
    }
    if (!t.b.total && bDis > 0) {
      return (
        <>
          B 无彻底阵亡（<span className="num nw">{formatZeroDeadDismountPhrase(bDis, nb)}</span>）
        </>
      );
    }
    return f.value;
  };

  if (budgetMode === 'w') {
    const wt = weightedTradeRatio(t.a.res, t.b.res);
    const bothLost = wt.weightedRatio !== null && wt.rawRatio !== null;
    const wRatioStr = wt.weightedRatio !== null ? fmtRatioNum(wt.weightedRatio) : null;
    const rRatioStr = wt.rawRatio !== null ? fmtRatioNum(wt.rawRatio) : null;
    const useWrapMain = !bothLost && hasDismountRef;
    return (
      <div className="pk-trade is-weighted" data-t="pk-trade">
        <p className="pk-trade-main">
          加权交换比（A 对 B）{' '}
          <b className={useWrapMain ? 'pk-trade-value is-wrap' : 'pk-trade-value num nw'} data-t="pk-trade-value">
            {bothLost ? `1 : ${wRatioStr}` : renderMainZeroLabel()}
          </b>
          {bothLost && (
            <>
              {' '}
              <span className="pk-trade-raw-pill num nw" data-t="pk-trade-raw-ratio">
                原始 1:1:1 交换比 1 : {rRatioStr}
              </span>
            </>
          )}
        </p>
        {bothLost && (
          <p className="note">
            A 每损失 <span className="num nw">1</span> 加权资源，B 损失 <span className="num nw">{wRatioStr}</span>（按食{' '}
            <span className="num nw">1.0</span> · 木 <span className="num nw">0.9</span> · 金 <span className="num nw">1.1</span> 折算）
          </p>
        )}
        {(['a', 'b'] as const).map((k) => {
          const wLoss = k === 'a' ? wt.aWeighted : wt.bWeighted;
          const sideDis = k === 'a' ? aDis : bDis;
          return (
            <p key={k} className="note pk-trade-loss" data-t={`pk-trade-loss-${k}`}>
              <span className="num nw">
                {k.toUpperCase()} {sideDis > 0 ? '彻底阵亡损失' : '损失'} {formatWeighted(wLoss)} 加权
              </span>
              （原始总资源 <span className="num nw">{t[k].total}</span>，{sideDis > 0 ? '彻底阵亡' : '阵亡'}{' '}
              <span className="num nw">{t[k].dead}</span>
              {t[k].dead > 0 && (
                <>
                  ：<CostView c={t[k].res} />
                </>
              )}
              {sideDis > 0 && (
                <>
                  ；另 <span className="num nw">{sideDis} 骑</span>已下马失马
                </>
              )}
              ）
            </p>
          );
        })}
        <p className="note">只计阵亡单位，存活单位掉的血不算；加权口径按食 1.0 / 木 0.9 / 金 1.1 计入，括号内为原始 1:1:1 训练总价。</p>
        {hasDismountRef && dismount && <TradeDismountRefCard t={t} budgetMode="w" dismount={dismount} />}
      </div>
    );
  }
  const useWrapMain = t.ratio === null && hasDismountRef;
  return (
    <div className="pk-trade" data-t="pk-trade">
      <p className="pk-trade-main">
        {f.label.replace('A : B', 'A 对 B')}{' '}
        <b className={useWrapMain ? 'pk-trade-value is-wrap' : 'pk-trade-value'} data-t="pk-trade-value">
          {t.ratio !== null ? f.value : renderMainZeroLabel()}
        </b>
      </p>
      {f.note && <p className="note">{f.note}</p>}
      {(['a', 'b'] as const).map((k) => {
        const sideDis = k === 'a' ? aDis : bDis;
        return (
          <p key={k} className="note pk-trade-loss" data-t={`pk-trade-loss-${k}`}>
            <span className="num nw">
              {k.toUpperCase()} {sideDis > 0 ? '彻底阵亡损失' : '损失'} {t[k].total}
            </span>
            （{sideDis > 0 ? '彻底阵亡' : '阵亡'} <span className="num nw">{t[k].dead}</span>
            {t[k].dead > 0 && (
              <>
                ：<CostView c={t[k].res} />
              </>
            )}
            {sideDis > 0 && (
              <>
                ；另 <span className="num nw">{sideDis} 骑</span>已下马失马
              </>
            )}
            ）
          </p>
        );
      })}
      <p className="note">只计阵亡单位，存活单位掉的血不算；金按 1:1 计入。</p>
      {hasDismountRef && dismount && <TradeDismountRefCard t={t} budgetMode="r" dismount={dismount} />}
    </div>
  );
}
