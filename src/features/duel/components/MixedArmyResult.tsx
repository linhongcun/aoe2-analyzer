/**
 * 混编结果页单方逐兵种战损表（零建筑且零冲车驻军时 100% 保持原 5 列表格；含防御建筑或冲车驻军时委托 MixedBuildingLedger 渲染单表零双算账本）。
 */
import { civByEn } from '../../../data';
import { formatHp } from '../../../domain/hpFormat';
import type { MixedDuelInput } from '../../../domain/mixedDuelParams';
import type { Sim2dBuildingSummary, Sim2dCostBreakdown, Sim2dGarrisonSummary, Sim2dReplay } from '../../../domain/sim2d/types';
import type { Unit } from '../../../domain/types';
import { UnitIcon } from '../../../shared/ui/art';
import { formatMixedDismountTag, formatMountedShort } from '../logic/dismountFormat';
import type { MixedSideView } from '../logic/mixedDuel';
import { MixedBuildingLedger } from './MixedBuildingLedger';

export interface ArmyTableData {
  readonly rows: readonly {
    readonly uid: number;
    readonly initial: number;
    readonly lost: number;
    readonly alive: number;
    readonly hp: number;
    readonly lostCost?: Sim2dCostBreakdown;
    readonly hasDismount?: boolean;
    readonly dismountedAlive?: number;
    readonly dismountedTotal?: number;
  }[];
  readonly buildings?: readonly Sim2dBuildingSummary[];
  readonly garrison?: readonly Sim2dGarrisonSummary[];
  readonly total: {
    readonly initial: number;
    readonly lost: number;
    readonly alive: number;
    readonly hp: number;
    readonly lostCost?: Sim2dCostBreakdown;
    readonly dismountedAlive?: number;
    readonly dismountedTotal?: number;
    readonly friendlyFireKills?: number;
  };
}

export function ArmyResult({
  side,
  value,
  view,
  input,
  replay,
  buildingsExcludedByFallback = false,
  formatUnitLabel,
}: {
  side: 'a' | 'b';
  value: ArmyTableData;
  view: MixedSideView;
  input: MixedDuelInput;
  replay?: Sim2dReplay;
  buildingsExcludedByFallback?: boolean;
  formatUnitLabel: (unit: Unit) => string;
}) {
  const hasAnyBuildings = (value.buildings?.length ?? 0) > 0 || (buildingsExcludedByFallback && (view.buildings?.length ?? 0) > 0);
  const hasRamGarrison = (value.garrison ?? []).some((g) => g.sourceType === 'ram');
  if (hasAnyBuildings || hasRamGarrison) {
    return (
      <MixedBuildingLedger
        side={side}
        value={value}
        view={view}
        input={input}
        replay={replay}
        buildingsExcludedByFallback={buildingsExcludedByFallback}
        formatUnitLabel={formatUnitLabel}
      />
    );
  }

  const totalDis = value.total.dismountedAlive ?? 0;
  const totalDisCount = value.total.dismountedTotal ?? 0;
  return (
    <section className="mix-army-result" aria-labelledby={`mix-${side}-result-title`}>
      <div className="mix-side-head">
        <h3 id={`mix-${side}-result-title`}>
          {side.toUpperCase()} 方 · {civByEn(input[side].civ)?.zh}
        </h3>
        <span className="mix-side-summary">
          <span className="num nw">
            剩余 {value.total.alive} / {value.total.initial}
          </span>
          {totalDis > 0 && (
            <>
              {' '}
              <span className="mix-dismount-pill" data-t={`mix-dismount-pill-${side}`}>
                {formatMixedDismountTag(totalDis)}
              </span>
            </>
          )}
        </span>
      </div>
      <table className="mix-results-table">
        <caption className="sr-only">{side.toUpperCase()} 方逐兵种损失及合计</caption>
        <thead>
          <tr>
            {['单位', '初始（个）', '阵亡（个）', '剩余（个）', '剩余总生命'].map((s) => (
              <th key={s} scope="col">
                {s}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {value.rows.map((r, i) => {
            const unit = view.rows[i]?.unit;
            const rDis = r.dismountedAlive ?? 0;
            const rDisTotal = r.dismountedTotal ?? 0;
            return (
              <tr key={r.uid}>
                <th scope="row">
                  <span className="mix-result-unit">
                    {unit && <UnitIcon u={unit} />}
                    <span>
                      {unit ? formatUnitLabel(unit) : ''}
                      {unit?.en && <small className="note">{unit.en}</small>}
                    </span>
                  </span>
                </th>
                <td data-label="初始（个）" className="num nw">
                  {r.initial}
                </td>
                <td data-label="阵亡（个）">
                  <span className="num nw">{r.lost}</span>
                  {rDis > 0 && (
                    <>
                      {' '}
                      <span className="mix-cell-sub is-warn num nw">失马 {rDisTotal} 骑</span>
                    </>
                  )}
                </td>
                <td data-label="剩余（个）">
                  <span className="num nw">{r.alive}</span>
                  {rDis > 0 && (
                    <>
                      {' '}
                      <span className="mix-cell-sub is-good num nw">{formatMountedShort(r.alive, rDis)}</span>
                    </>
                  )}
                </td>
                <td data-label="剩余总生命" className="num nw">
                  {formatHp(r.hp)}
                </td>
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">本方合计</th>
            <td data-label="初始（个）" className="num nw">
              {value.total.initial}
            </td>
            <td data-label="阵亡（个）">
              <span className="num nw">{value.total.lost}</span>
              {totalDis > 0 && (
                <>
                  {' '}
                  <span className="mix-cell-sub is-warn num nw">失马 {totalDisCount} 骑</span>
                </>
              )}
            </td>
            <td data-label="剩余（个）">
              <span className="num nw">{value.total.alive}</span>
              {totalDis > 0 && (
                <>
                  {' '}
                  <span className="mix-cell-sub is-good num nw">{formatMixedDismountTag(totalDis)}</span>
                </>
              )}
            </td>
            <td data-label="剩余总生命" className="num nw">
              {formatHp(value.total.hp)}
            </td>
          </tr>
        </tfoot>
      </table>
      {(value.total.friendlyFireKills ?? 0) > 0 && (
        <p className="note mix-ff-note" data-t={`mix-ff-note-${side}`}>
          注：本方阵亡数包含同侧远程溅射友军误杀 <span className="num nw">{value.total.friendlyFireKills} 人</span>，详见上方友伤统计。
        </p>
      )}
    </section>
  );
}
