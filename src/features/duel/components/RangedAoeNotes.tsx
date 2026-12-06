import { Fragment } from 'react';
import {
  estimateMixedPassThroughExtraTargets,
  estimateMixedRangedSplashExtraTargets,
  estimatePassThroughExtraTargets,
  estimateRangedSplashExtraTargets,
  formatRangedAoeFixed,
  formatRangedAoePercent,
  formatRangedAoeRadius,
  type RangedSplashInfo,
} from '../../../domain/rangedAoe';
import type { Resolved } from '../logic/duelSide';
import type { MixedSideView } from '../logic/mixedDuel';

const fmtAcc = (value: number) => String(Number(value.toFixed(1)));

function RangedSplashDamagePhrase({ splash }: { splash: RangedSplashInfo }) {
  return splash.isFixedTrueDamage ? (
    <>
      固定 <span className="num nw">{formatRangedAoeFixed(splash.damage)} 点</span>无视护甲伤害
    </>
  ) : (
    <>
      <span className="num nw">{formatRangedAoePercent(splash.damage)}%</span> 比例
    </>
  );
}

function RangedSplashSourceSpan({ splash, suffix }: { splash: RangedSplashInfo; suffix: string }) {
  if (
    splash.sourceKind === 'intrinsic-plus-tech' &&
    splash.baseRadius !== undefined &&
    splash.techDelta !== undefined &&
    splash.sourceTechZh &&
    Math.abs(splash.techDelta) > 1e-9
  ) {
    const sign = splash.techDelta >= 0 ? '+' : '';
    return (
      <>
        固有{' '}
        <span className="nw">
          <span className="num">{formatRangedAoeRadius(splash.baseRadius)} 格</span>，
        </span>
        {splash.sourceTechZh}{' '}
        <span className="nw">
          <span className="num">
            {sign}
            {formatRangedAoeRadius(splash.techDelta)} 格
          </span>
          {suffix}
        </span>
      </>
    );
  }
  return (
    <>
      {splash.sourceLabel}
      {suffix}
    </>
  );
}

export function hasMixedRangedAoe(a: MixedSideView, b: MixedSideView): boolean {
  return [...a.rows, ...b.rows].some((row) => Boolean(row.resolved?.rangedSplash || row.resolved?.passThrough));
}

/** 单兵结果区「远程溅射」与「直线穿透」已计入说明行（顺序：溅射 A/B → 穿透 A/B，命中率行紧跟所属行）。 */
export function DuelRangedAoeNotes({ a, b, group = false, na = 1, nb = 1 }: { a: Resolved; b: Resolved; group?: boolean; na?: number; nb?: number }) {
  const pairs = [
    ['A', a, b, nb],
    ['B', b, a, na],
  ] as const;

  return (
    <>
      {pairs.map(([side, attacker, defender, enemyCount]) => {
        const splash = attacker.rangedSplash;
        if (!splash) return null;
        const sideLower = side.toLowerCase();
        const radiusStr = formatRangedAoeRadius(splash.radius);
        const accBoost = splash.accBoost;
        return (
          <Fragment key={`splash-${side}`}>
            {!group ? (
              <p className="note" data-t={`splash-note-${sideLower}`}>
                {side} · {attacker.u.zh}具备远程溅射（{splash.sourceCompactLabel}，半径{' '}
                <span className="nw">
                  <span className="num">{radiusStr} 格</span>、
                </span>
                <RangedSplashDamagePhrase splash={splash} />
                ）：<span className="num nw">1v1</span> 仅单一目标（副目标数为{' '}
                <span className="nw">
                  <span className="num">0</span>），
                </span>
                不触发溅射副伤；切至群战或混编可查看范围伤害。
              </p>
            ) : enemyCount <= 1 ? (
              <p className="note" data-t={`splash-note-${sideLower}`}>
                {side} · {attacker.u.zh}具备远程溅射（{splash.sourceCompactLabel}，半径{' '}
                <span className="nw">
                  <span className="num">{radiusStr} 格</span>、
                </span>
                <RangedSplashDamagePhrase splash={splash} />
                ）：敌方仅 <span className="num nw">1 名</span>目标（副目标数为{' '}
                <span className="nw">
                  <span className="num">0</span>），
                </span>
                本场不触发溅射副伤。
              </p>
            ) : (
              <p className="note" data-t={`splash-note-${sideLower}`}>
                {side} · {attacker.u.zh}远程溅射（
                <RangedSplashSourceSpan splash={splash} suffix="）：" />
                半径{' '}
                <span className="nw">
                  <span className="num">{radiusStr} 格</span>，
                </span>
                {splash.isFixedTrueDamage ? (
                  <>
                    对落点周围的副目标固定造成 <span className="num nw">{formatRangedAoeFixed(splash.damage)} 点</span>无视护甲伤害
                  </>
                ) : (
                  <>
                    按 <span className="num nw">{formatRangedAoePercent(splash.damage)}%</span> 比例伤及落点周围的副目标
                  </>
                )}
                ，单发估计波及最多{' '}
                <span className="num nw">
                  {estimateRangedSplashExtraTargets(splash.radius, defender.F.contact?.radiusX, defender.F.contact?.radiusY, enemyCount)} 名
                </span>
                敌军（各自按护甲结算，分散扣血，不叠加到主目标）。
              </p>
            )}
            {accBoost && (
              <p className="note" data-t={`acc-boost-note-${sideLower}`}>
                {side} · {accBoost.techZh}另把主目标命中率由 <span className="num nw">{fmtAcc(accBoost.from)}%</span> 提到{' '}
                <span className="nw">
                  <span className="num">{fmtAcc(accBoost.to)}%</span>，
                </span>
                已计入主目标期望伤害；这部分不是溅射收益。
              </p>
            )}
          </Fragment>
        );
      })}
      {pairs.map(([side, attacker, defender, enemyCount]) => {
        const pt = attacker.passThrough;
        if (!pt) return null;
        const sideLower = side.toLowerCase();
        const pctStr = formatRangedAoePercent(pt.ratio);
        const accBoost = pt.accBoost;
        return (
          <Fragment key={`pass-${side}`}>
            {!group ? (
              <p className="note" data-t={`pass-note-${sideLower}`}>
                {side} · {attacker.u.zh}具备直线穿透（{pt.sourceLabel}，副伤{' '}
                <span className="nw">
                  <span className="num">{pctStr}%</span>）：
                </span>
                <span className="num nw">1v1</span> 仅单一目标（副目标数为{' '}
                <span className="nw">
                  <span className="num">0</span>），
                </span>
                不触发穿透副伤；切至群战或混编可查看范围伤害。
              </p>
            ) : enemyCount <= 1 ? (
              <p className="note" data-t={`pass-note-${sideLower}`}>
                {side} · {attacker.u.zh}具备直线穿透（{pt.sourceLabel}，副伤{' '}
                <span className="nw">
                  <span className="num">{pctStr}%</span>）：
                </span>
                敌方仅 <span className="num nw">1 名</span>目标（副目标数为{' '}
                <span className="nw">
                  <span className="num">0</span>），
                </span>
                本场不触发穿透副伤。
              </p>
            ) : (
              <p className="note" data-t={`pass-note-${sideLower}`}>
                {side} · {attacker.u.zh}直线穿透（{pt.sourceLabel}）：投射物穿过主目标后继续伤及身后同一直线上的敌军，副伤按{' '}
                <span className="num nw">{pctStr}%</span> 结算（{pt.ratioOriginLong}），单发估计贯穿最多{' '}
                <span className="num nw">{estimatePassThroughExtraTargets(defender.F.contact?.radiusX, enemyCount)} 名</span>
                （各自按护甲结算，分散扣血，不叠加到主目标）。
              </p>
            )}
            {accBoost && (
              <p className="note" data-t={`acc-boost-note-${sideLower}`}>
                {side} · {accBoost.techZh}另把主目标命中率由 <span className="num nw">{fmtAcc(accBoost.from)}%</span> 提到{' '}
                <span className="nw">
                  <span className="num">{fmtAcc(accBoost.to)}%</span>，
                </span>
                已计入主目标期望伤害；这部分不是穿透收益。
              </p>
            )}
          </Fragment>
        );
      })}
    </>
  );
}

/** 混编结果区「远程溅射」与「直线穿透」已计入说明行（按参战行输出，与接触面同源传 count）。 */
export function MixedRangedAoeNotes({ a, b, aTotal, bTotal }: { a: MixedSideView; b: MixedSideView; aTotal: number; bTotal: number }) {
  const pairs = [
    ['A', a, b, bTotal],
    ['B', b, a, aTotal],
  ] as const;

  return (
    <>
      {pairs.map(([prefix, atkView, defView, enemyTotal]) => {
        const side = prefix.toLowerCase();
        const enemyRows = defView.army?.length
          ? defView.army.map((row) => ({ rx: row.fighter.contact?.radiusX, ry: row.fighter.contact?.radiusY, count: row.count }))
          : defView.rows.flatMap((row) => (row.resolved ? [{ rx: row.resolved.F.contact?.radiusX, ry: row.resolved.F.contact?.radiusY }] : []));

        return atkView.rows.map((row, rowIndex) => {
          const resolved = row.resolved;
          if (!resolved) return null;
          const rowLabel = `${prefix}${rowIndex + 1} ${resolved.u.zh}`;
          const splash = resolved.rangedSplash;
          const pt = resolved.passThrough;
          if (!splash && !pt) return null;
          return (
            <Fragment key={`mix-raoe-${side}-${rowIndex}`}>
              {splash && (
                <>
                  <p className="note" data-t="mixed-splash-note" data-side={side} data-row={rowIndex}>
                    {enemyTotal <= 1 ? (
                      <>
                        远程溅射：{rowLabel}（{splash.sourceCompactLabel}，半径{' '}
                        <span className="nw">
                          <span className="num">{formatRangedAoeRadius(splash.radius)} 格</span>、
                        </span>
                        <RangedSplashDamagePhrase splash={splash} />
                        ）；敌方仅 <span className="num nw">1 名</span>目标（副目标数为{' '}
                        <span className="nw">
                          <span className="num">0</span>），
                        </span>
                        本场不触发溅射副伤。
                      </>
                    ) : splash.isFixedTrueDamage ? (
                      <>
                        远程溅射：{rowLabel}（{splash.sourceCompactLabel}），半径{' '}
                        <span className="nw">
                          <span className="num">{formatRangedAoeRadius(splash.radius)} 格</span>、
                        </span>
                        对副目标固定造成 <span className="num nw">{formatRangedAoeFixed(splash.damage)} 点</span>无视护甲伤害，单发估计波及最多{' '}
                        <span className="num nw">{estimateMixedRangedSplashExtraTargets(splash.radius, enemyRows, enemyTotal)} 名</span>
                        敌军；同排优先分散扣血（不叠砸排头），同排不足时仅顺延至半径内后排。
                      </>
                    ) : (
                      <>
                        远程溅射：{rowLabel}（{splash.sourceCompactLabel}），半径{' '}
                        <span className="nw">
                          <span className="num">{formatRangedAoeRadius(splash.radius)} 格</span>、
                        </span>
                        按 <span className="num nw">{formatRangedAoePercent(splash.damage)}%</span> 比例伤及副目标，单发估计波及最多{' '}
                        <span className="num nw">{estimateMixedRangedSplashExtraTargets(splash.radius, enemyRows, enemyTotal)} 名</span>
                        敌军；同排优先分散扣血（不叠砸排头），同排不足时仅顺延至半径内后排，各副目标按自身护甲独立结算。
                      </>
                    )}
                  </p>
                  {splash.accBoost && (
                    <p className="note" data-t="mixed-acc-boost-note" data-side={side} data-row={rowIndex}>
                      {rowLabel}：{splash.accBoost.techZh}另把主目标命中率由 <span className="num nw">{fmtAcc(splash.accBoost.from)}%</span> 提到{' '}
                      <span className="nw">
                        <span className="num">{fmtAcc(splash.accBoost.to)}%</span>，
                      </span>
                      已计入主目标期望伤害；这部分不是溅射收益。
                    </p>
                  )}
                </>
              )}
              {pt && (
                <>
                  <p className="note" data-t="mixed-pass-note" data-side={side} data-row={rowIndex}>
                    {enemyTotal <= 1 ? (
                      <>
                        直线穿透：{rowLabel}（{pt.sourceLabel}，副伤{' '}
                        <span className="nw">
                          <span className="num">{formatRangedAoePercent(pt.ratio)}%</span>）；
                        </span>
                        敌方仅 <span className="num nw">1 名</span>目标（副目标数为{' '}
                        <span className="nw">
                          <span className="num">0</span>），
                        </span>
                        本场不触发穿透副伤。
                      </>
                    ) : (
                      <>
                        直线穿透：{rowLabel}（{pt.sourceLabel}），副伤按 <span className="num nw">{formatRangedAoePercent(pt.ratio)}%</span> 结算（
                        {pt.ratioOriginLong}），单发估计贯穿最多{' '}
                        <span className="num nw">{estimateMixedPassThroughExtraTargets(enemyRows, enemyTotal)} 名</span>
                        身后敌军；前排未清空时也会沿射击方向穿入紧邻后排，各排按自身护甲独立结算。
                      </>
                    )}
                  </p>
                  {pt.accBoost && (
                    <p className="note" data-t="mixed-acc-boost-note" data-side={side} data-row={rowIndex}>
                      {rowLabel}：{pt.accBoost.techZh}另把主目标命中率由 <span className="num nw">{fmtAcc(pt.accBoost.from)}%</span> 提到{' '}
                      <span className="nw">
                        <span className="num">{fmtAcc(pt.accBoost.to)}%</span>，
                      </span>
                      已计入主目标期望伤害；这部分不是穿透收益。
                    </p>
                  )}
                </>
              )}
            </Fragment>
          );
        });
      })}
    </>
  );
}
