import { Fragment, type ReactNode } from 'react';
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
import { hasJurchenFriendlyFireReduction } from '../logic/friendlyFireView';
import type { MixedSideView } from '../logic/mixedDuel';
import type { DuelEngineKind } from '../logic/sim2dAdapter';

const fmtAcc = (value: number) => String(Number(value.toFixed(1)));

export function AoeDamagePhrase({ fixed, damage, fmtFixed, fmtPct }: { fixed: boolean; damage: number; fmtFixed: (v: number) => string; fmtPct: (v: number) => string }) {
  return fixed ? (
    <>
      固定 <span className="num nw">{fmtFixed(damage)} 点</span>无视护甲伤害
    </>
  ) : (
    <>
      <span className="num nw">{fmtPct(damage)}%</span> 比例
    </>
  );
}

export function AoeZeroTargetsSuffix({ isOneVOne, noun, suggestGroup = false }: { isOneVOne: boolean; noun: string; suggestGroup?: boolean }) {
  return (
    <>
      {isOneVOne ? (
        <>
          <span className="num nw">1v1</span> {noun}
        </>
      ) : (
        <>
          敌方仅 <span className="num nw">1 名</span>目标
        </>
      )}
      （副目标数为{' '}
      <span className="nw">
        <span className="num">0</span>），
      </span>
      {suggestGroup ? '' : ''}
    </>
  );
}

function AccBoostNote({
  prefix,
  boost,
  kindLabel,
  dataT,
  side,
  rowIndex,
}: {
  prefix: string;
  boost: { techZh: string; from: number; to: number };
  kindLabel: '溅射' | '穿透';
  dataT: string;
  side?: string;
  rowIndex?: number;
}) {
  return (
    <p className="note" data-t={dataT} data-side={side} data-row={rowIndex}>
      {prefix}
      {boost.techZh}另把主目标命中率由 <span className="num nw">{fmtAcc(boost.from)}%</span> 提到{' '}
      <span className="nw">
        <span className="num">{fmtAcc(boost.to)}%</span>，
      </span>
      已计入主目标期望伤害；这部分不是{kindLabel}收益。
    </p>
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

const SplashPhrase = ({ splash }: { splash: RangedSplashInfo }) => (
  <AoeDamagePhrase fixed={splash.isFixedTrueDamage} damage={splash.damage} fmtFixed={formatRangedAoeFixed} fmtPct={formatRangedAoePercent} />
);

const RadiusSpan = ({ radius, punct }: { radius: number; punct: string }) => (
  <span className="nw">
    <span className="num">{formatRangedAoeRadius(radius)} 格</span>
    {punct}
  </span>
);

function renderDualInactiveNote(
  head: ReactNode,
  group: boolean,
  oneVOneTail: string,
  singleEnemyTail: string,
  dataT: string,
) {
  return (
    <p className="note" data-t={dataT}>
      {head}
      <AoeZeroTargetsSuffix isOneVOne={!group} noun="仅单一目标" />
      {!group ? oneVOneTail : singleEnemyTail}
    </p>
  );
}

export function hasMixedRangedAoe(a: MixedSideView, b: MixedSideView): boolean {
  return [...a.rows, ...b.rows].some((row) => Boolean(row.resolved?.rangedSplash || row.resolved?.passThrough));
}

/** 单兵结果区「远程溅射」与「直线穿透」已计入说明行（顺序：溅射 A/B → 穿透 A/B，命中率行紧跟所属行）。 */
export function DuelRangedAoeNotes({
  a,
  b,
  group = false,
  na = 1,
  nb = 1,
  engineKind,
  friendlyFireOnAllies = true,
}: {
  a: Resolved;
  b: Resolved;
  group?: boolean;
  na?: number;
  nb?: number;
  engineKind?: DuelEngineKind;
  friendlyFireOnAllies?: boolean;
}) {
  const isSim2d = engineKind === 'sim2d';
  const pairs = [
    ['A', a, b, nb, na],
    ['B', b, a, na, nb],
  ] as const;

  return (
    <>
      {pairs.map(([side, attacker, defender, enemyCount, selfCount]) => {
        const splash = attacker.rangedSplash;
        if (!splash) return null;
        const sideLower = side.toLowerCase();
        const inactive = !group || (isSim2d ? enemyCount <= 1 && (!friendlyFireOnAllies || selfCount <= 1) : enemyCount <= 1);
        return (
          <Fragment key={`splash-${side}`}>
            {inactive ? (
              renderDualInactiveNote(
                <>
                  {side} · {attacker.u.zh}具备远程溅射（{splash.sourceCompactLabel}，半径 <RadiusSpan radius={splash.radius} punct="、" />
                  <SplashPhrase splash={splash} />
                  ）：
                </>,
                group,
                '不触发溅射副伤；切至群战或混编可查看范围伤害。',
                '本场不触发溅射副伤。',
                `splash-note-${sideLower}`,
              )
            ) : isSim2d ? (
              <p className="note" data-t={`splash-note-${sideLower}`}>
                {side} · {attacker.u.zh}远程溅射（
                <RangedSplashSourceSpan splash={splash} suffix="）：" />
                2D 仿真按弹道实际落点半径 <RadiusSpan radius={splash.radius} punct="" />结算，对落点内敌军副目标
                {splash.isFixedTrueDamage ? (
                  <>
                    固定造成 <span className="num nw">{formatRangedAoeFixed(splash.damage)} 点</span>无视护甲伤害
                  </>
                ) : (
                  <>
                    按 <span className="num nw">{formatRangedAoePercent(splash.damage)}%</span> 比例独立结算护甲
                  </>
                )}
                {friendlyFireOnAllies ? (
                  <>
                    ，并计入对落点内同侧友军的真实友军误伤
                    {attacker.friendlyFire.civReduced && (
                      <>
                        （本方女真军事单位受友军误伤伤害 <span className="num nw">-50%</span> 已计入）
                      </>
                    )}
                    。
                  </>
                ) : (
                  '；当前已手动关闭对友军误伤（微操避伤参照）。'
                )}
              </p>
            ) : (
              <p className="note" data-t={`splash-note-${sideLower}`}>
                {side} · {attacker.u.zh}远程溅射（
                <RangedSplashSourceSpan splash={splash} suffix="）：" />
                半径 <RadiusSpan radius={splash.radius} punct="，" />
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
                敌军（各自按护甲结算，分散扣血，不叠加到主目标；当前为快速解析引擎估算，未计入远程溅射友军误伤）。
              </p>
            )}
            {splash.accBoost && <AccBoostNote prefix={`${side} · `} boost={splash.accBoost} kindLabel="溅射" dataT={`acc-boost-note-${sideLower}`} />}
          </Fragment>
        );
      })}
      {pairs.map(([side, attacker, defender, enemyCount]) => {
        const pt = attacker.passThrough;
        if (!pt) return null;
        const sideLower = side.toLowerCase();
        const pctStr = formatRangedAoePercent(pt.ratio);
        return (
          <Fragment key={`pass-${side}`}>
            {!group || enemyCount <= 1 ? (
              renderDualInactiveNote(
                <>
                  {side} · {attacker.u.zh}具备直线穿透（{pt.sourceLabel}，副伤{' '}
                  <span className="nw">
                    <span className="num">{pctStr}%</span>）：
                  </span>
                </>,
                group,
                '不触发穿透副伤；切至群战或混编可查看范围伤害。',
                '本场不触发穿透副伤。',
                `pass-note-${sideLower}`,
              )
            ) : isSim2d ? (
              <p className="note" data-t={`pass-note-${sideLower}`}>
                {side} · {attacker.u.zh}直线穿透（{pt.sourceLabel}）：2D 仿真沿弹道直线贯穿主目标身后敌军（不伤及友军），副伤按{' '}
                <span className="num nw">{pctStr}%</span> 结算（{pt.ratioOriginLong}），各敌军按自身护甲独立结算。
              </p>
            ) : (
              <p className="note" data-t={`pass-note-${sideLower}`}>
                {side} · {attacker.u.zh}直线穿透（{pt.sourceLabel}）：投射物穿过主目标后继续伤及身后同一直线上的敌军，副伤按{' '}
                <span className="num nw">{pctStr}%</span> 结算（{pt.ratioOriginLong}），单发估计贯穿最多{' '}
                <span className="num nw">{estimatePassThroughExtraTargets(defender.F.contact?.radiusX, enemyCount)} 名</span>
                （各自按护甲结算，分散扣血，不叠加到主目标）。
              </p>
            )}
            {pt.accBoost && <AccBoostNote prefix={`${side} · `} boost={pt.accBoost} kindLabel="穿透" dataT={`acc-boost-note-${sideLower}`} />}
          </Fragment>
        );
      })}
    </>
  );
}

/** 混编结果区「远程溅射」与「直线穿透」已计入说明行（按参战行输出，与接触面同源传 count）。 */
export function MixedRangedAoeNotes({
  a,
  b,
  aTotal,
  bTotal,
  engineKind,
  friendlyFireOnAllies = true,
}: {
  a: MixedSideView;
  b: MixedSideView;
  aTotal: number;
  bTotal: number;
  engineKind?: DuelEngineKind;
  friendlyFireOnAllies?: boolean;
}) {
  const isSim2d = engineKind === 'sim2d';
  const pairs = [
    ['A', a, b, bTotal, aTotal],
    ['B', b, a, aTotal, bTotal],
  ] as const;

  return (
    <>
      {pairs.map(([prefix, atkView, defView, enemyTotal, selfTotal]) => {
        const side = prefix.toLowerCase();
        const sideHasJurchenFf = hasJurchenFriendlyFireReduction(atkView.rows.map((r) => r.resolved));
        const enemyRows = defView.army?.length
          ? defView.army.map((row) => ({ rx: row.fighter.contact?.radiusX, ry: row.fighter.contact?.radiusY, count: row.count }))
          : defView.rows.flatMap((row) => (row.resolved ? [{ rx: row.resolved.F.contact?.radiusX, ry: row.resolved.F.contact?.radiusY }] : []));

        return atkView.rows.map((row, rowIndex) => {
          const resolved = row.resolved;
          const splash = resolved?.rangedSplash;
          const pt = resolved?.passThrough;
          if (!resolved || (!splash && !pt)) return null;
          const rowLabel = `${prefix}${rowIndex + 1} ${resolved.u.zh}`;
          const splashInactive = isSim2d ? enemyTotal <= 1 && (!friendlyFireOnAllies || selfTotal <= 1) : enemyTotal <= 1;
          return (
            <Fragment key={`mix-raoe-${side}-${rowIndex}`}>
              {splash && (
                <>
                  <p className="note" data-t="mixed-splash-note" data-side={side} data-row={rowIndex}>
                    {splashInactive ? (
                      <>
                        远程溅射：{rowLabel}（{splash.sourceCompactLabel}，半径 <RadiusSpan radius={splash.radius} punct="、" />
                        <SplashPhrase splash={splash} />
                        ）；
                        <AoeZeroTargetsSuffix isOneVOne={false} noun="" />
                        本场不触发溅射副伤。
                      </>
                    ) : isSim2d ? (
                      <>
                        远程溅射：{rowLabel}（{splash.sourceCompactLabel}），2D 仿真按弹道实际落点半径{' '}
                        <RadiusSpan radius={splash.radius} punct="" />结算，对落点内敌军副目标
                        {splash.isFixedTrueDamage ? (
                          <>
                            固定造成 <span className="num nw">{formatRangedAoeFixed(splash.damage)} 点</span>无视护甲伤害
                          </>
                        ) : (
                          <>
                            按 <span className="num nw">{formatRangedAoePercent(splash.damage)}%</span> 比例独立结算护甲
                          </>
                        )}
                        {friendlyFireOnAllies ? (
                          <>
                            ，并计入对落点内同侧友军的真实友军误伤
                            {sideHasJurchenFf && (
                              <>
                                （{prefix} 方女真军事单位受友军误伤伤害 <span className="num nw">-50%</span> 已计入）
                              </>
                            )}
                            。
                          </>
                        ) : (
                          '；当前已手动关闭对友军误伤（微操避伤参照）。'
                        )}
                      </>
                    ) : (
                      <>
                        远程溅射：{rowLabel}（{splash.sourceCompactLabel}），半径 <RadiusSpan radius={splash.radius} punct="、" />
                        {splash.isFixedTrueDamage ? (
                          <>
                            对副目标固定造成 <span className="num nw">{formatRangedAoeFixed(splash.damage)} 点</span>无视护甲伤害
                          </>
                        ) : (
                          <>
                            按 <span className="num nw">{formatRangedAoePercent(splash.damage)}%</span> 比例伤及副目标
                          </>
                        )}
                        ，单发估计波及最多 <span className="num nw">{estimateMixedRangedSplashExtraTargets(splash.radius, enemyRows, enemyTotal)} 名</span>
                        敌军；同排优先分散扣血（不叠砸排头），同排不足时仅顺延至半径内后排
                        {splash.isFixedTrueDamage ? '。' : '，各副目标按自身护甲独立结算。'}
                        当前已回落快速解析引擎，未计入远程溅射友军误伤。
                      </>
                    )}
                  </p>
                  {splash.accBoost && (
                    <AccBoostNote prefix={`${rowLabel}：`} boost={splash.accBoost} kindLabel="溅射" dataT="mixed-acc-boost-note" side={side} rowIndex={rowIndex} />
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
                        <AoeZeroTargetsSuffix isOneVOne={false} noun="" />
                        本场不触发穿透副伤。
                      </>
                    ) : isSim2d ? (
                      <>
                        直线穿透：{rowLabel}（{pt.sourceLabel}），2D 仿真沿弹道直线贯穿主目标身后敌军（不伤及友军），副伤按{' '}
                        <span className="num nw">{formatRangedAoePercent(pt.ratio)}%</span> 结算（{pt.ratioOriginLong}），各敌军按自身护甲独立结算。
                      </>
                    ) : (
                      <>
                        直线穿透：{rowLabel}（{pt.sourceLabel}），副伤按 <span className="num nw">{formatRangedAoePercent(pt.ratio)}%</span> 结算（
                        {pt.ratioOriginLong}），单发估计贯穿最多 <span className="num nw">{estimateMixedPassThroughExtraTargets(enemyRows, enemyTotal)} 名</span>
                        身后敌军；前排未清空时也会沿射击方向穿入紧邻后排，各排按自身护甲独立结算。
                      </>
                    )}
                  </p>
                  {pt.accBoost && (
                    <AccBoostNote prefix={`${rowLabel}：`} boost={pt.accBoost} kindLabel="穿透" dataT="mixed-acc-boost-note" side={side} rowIndex={rowIndex} />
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
