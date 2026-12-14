/**
 * issue 2075：含防御建筑时的单表三段式零双算战损账本（防御建筑 / 野战部队 / 驻军部队 + 圣物）。
 * 从 MixedArmyResult.tsx 拆出以保持全模块 < 500 行。
 */
import { civByEn } from '../../../data';
import { formatHp } from '../../../domain/hpFormat';
import { formatGameSeconds } from '../logic/duelTime';
import type { MixedDuelInput } from '../../../domain/mixedDuelParams';
import type { Sim2dCostBreakdown, Sim2dReplay } from '../../../domain/sim2d/types';
import type { Cost, Unit } from '../../../domain/types';
import { Icon } from '../../../shared/ui/Icon';
import { UnitIcon } from '../../../shared/ui/art';
import { formatMixedDismountTag, formatMountedShort } from '../logic/dismountFormat';
import { BUILDING_PLACEMENT_META } from '../logic/mixedBuildings';
import type { MixedSideView } from '../logic/mixedDuel';
import { BuildingThumb } from './BuildingOptionPicker';
import type { ArmyTableData } from './MixedArmyResult';

interface CostAcc {
  Food: number;
  Wood: number;
  Gold: number;
  Stone: number;
  total: number;
}

function addCost(acc: CostAcc, cost: Cost | Sim2dCostBreakdown | undefined, mult = 1): void {
  if (!cost || mult <= 0) return;
  const f = (cost.Food ?? 0) * mult;
  const w = (cost.Wood ?? 0) * mult;
  const g = (cost.Gold ?? 0) * mult;
  const s = (cost.Stone ?? 0) * mult;
  acc.Food += f;
  acc.Wood += w;
  acc.Gold += g;
  acc.Stone += s;
  acc.total += f + w + g + s;
}

function fmtCostCompact(c: Pick<CostAcc, 'Food' | 'Wood' | 'Gold' | 'Stone' | 'total'> | undefined): string {
  if (!c || c.total <= 0) return '0';
  const parts: string[] = [];
  if (c.Food > 0) parts.push(`${formatHp(c.Food)} 食`);
  if (c.Wood > 0) parts.push(`${formatHp(c.Wood)} 木`);
  if (c.Gold > 0) parts.push(`${formatHp(c.Gold)} 金`);
  if (c.Stone > 0) parts.push(`${formatHp(c.Stone)} 石`);
  if (parts.length <= 1) return parts[0] ?? formatHp(c.total);
  return `${formatHp(c.total)}（${parts.join(' · ')}）`;
}

function collapseTimeMap(replay: Sim2dReplay | undefined, side: 'a' | 'b'): Map<number, number> {
  const map = new Map<number, number>();
  if (!replay) return map;
  for (const ev of replay.events) {
    if (ev.kind === 'building_destroyed' && ev.side === side && ev.buildingIndex !== undefined && !map.has(ev.buildingIndex)) {
      map.set(ev.buildingIndex, ev.t);
    }
  }
  return map;
}

export function MixedBuildingLedger({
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
  const totalDis = value.total.dismountedAlive ?? 0;
  const totalDisCount = value.total.dismountedTotal ?? 0;
  const sideBuildings = value.buildings ?? [];
  const sideGarrison = value.garrison ?? [];
  const viewBuildings = view.buildings ?? [];
  const collapsedAt = collapseTimeMap(replay, side);
  const relicTotal = buildingsExcludedByFallback
    ? viewBuildings.reduce((s, b) => s + (b.preview?.relicCount ?? 0), 0)
    : sideBuildings.reduce((s, b) => s + b.relicCount, 0);

  const budgetAcc: CostAcc = { Food: 0, Wood: 0, Gold: 0, Stone: 0, total: 0 };
  for (let i = 0; i < value.rows.length; i++) addCost(budgetAcc, view.army?.[i]?.fighter.cost, value.rows[i]!.initial);
  if (!buildingsExcludedByFallback) {
    for (const b of sideBuildings) addCost(budgetAcc, b.cost, 1);
    for (const slotView of viewBuildings) {
      for (const g of slotView.slot?.garrison ?? []) addCost(budgetAcc, g.fighter.cost, g.count);
    }
  }
  const lostAcc: CostAcc = value.total.lostCost
    ? { ...value.total.lostCost }
    : (() => {
        const acc: CostAcc = { Food: 0, Wood: 0, Gold: 0, Stone: 0, total: 0 };
        for (let i = 0; i < value.rows.length; i++) addCost(acc, view.army?.[i]?.fighter.cost, value.rows[i]!.lost);
        return acc;
      })();

  const excludedGarrisonRows = buildingsExcludedByFallback
    ? viewBuildings.flatMap((bv) =>
        bv.garrisonRows.map((gr, gi) => ({
          key: `ex-gar-${bv.index}-${gi}`,
          name: gr.unit?.zh ?? gr.candidate?.zh ?? `单位 ${gr.canonicalId}`,
          isRelic: gr.isRelic,
        })),
      )
    : [];
  const hasGarrisonSection = sideGarrison.length > 0 || relicTotal > 0 || excludedGarrisonRows.length > 0;

  return (
    <section className="mix-army-result" aria-labelledby={`mix-${side}-result-title`} data-t={`mix-ledger-${side}`}>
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

      <div className="mix-ledger-bar" data-t={`mix-ledger-bar-${side}`}>
        <span>
          总投入 <strong className="num nw">{fmtCostCompact(budgetAcc)}</strong> · 已损资源 <strong className="num nw">{fmtCostCompact(lostAcc)}</strong>
        </span>
        {buildingsExcludedByFallback ? (
          <span className="mix-ledger-badge is-warn" data-t={`mix-ledger-excluded-${side}`}>
            超限回落 · 建筑与驻军未计入
          </span>
        ) : (
          <span className="mix-ledger-badge" data-t={`mix-ledger-zero-double-${side}`}>
            建筑 + 野战 + 驻军零双算
          </span>
        )}
      </div>

      <table className="mix-results-table is-ledger">
        <caption className="sr-only">{side.toUpperCase()} 方防御建筑、野战部队与驻军三段式战损及合计</caption>
        <thead>
          <tr>
            {['项目', '初始', '损毁 / 阵亡', '剩余', '剩余总生命', '战损资源'].map((s) => (
              <th key={s} scope="col">
                {s}
              </th>
            ))}
          </tr>
        </thead>

        <tbody>
          <tr className="mix-group-row">
            <th colSpan={6} scope="colgroup">
              防御建筑（石 / 木 / 金建造成本）
            </th>
          </tr>
          {buildingsExcludedByFallback
            ? viewBuildings.map((bv) => (
                <tr key={`bldg-ex-${bv.index}`}>
                  <th scope="row">
                    <span className="mix-result-unit">
                      <BuildingThumb pic={bv.building?.pic} />
                      <span>
                        {bv.building?.zh ?? `建筑 ${bv.input.bid}`}
                        <span className="mix-ledger-tag is-warn nw">超限未计入</span>
                      </span>
                    </span>
                  </th>
                  <td data-label="初始" className="num nw">
                    —
                  </td>
                  <td data-label="损毁 / 阵亡" className="num nw">
                    —
                  </td>
                  <td data-label="剩余" className="num nw">
                    —
                  </td>
                  <td data-label="剩余总生命" className="num nw">
                    —
                  </td>
                  <td data-label="战损资源" className="num nw">
                    —
                  </td>
                </tr>
              ))
            : sideBuildings.map((b) => {
                const bv = viewBuildings[b.buildingIndex];
                const colSec = collapsedAt.get(b.buildingIndex);
                return (
                  <tr key={`bldg-${b.buildingIndex}`}>
                    <th scope="row">
                      <span className="mix-result-unit">
                        <BuildingThumb pic={bv?.building?.pic} />
                        <span>
                          {b.name}
                          <span className="mix-ledger-tag nw">{BUILDING_PLACEMENT_META[b.placement].label}</span>
                          <span className="mix-ledger-sub">
                            累计输出 <span className="num nw">{formatHp(b.damageDealt)}</span> · 发射 <span className="num nw">{b.shotsFired} 发</span>
                          </span>
                        </span>
                      </span>
                    </th>
                    <td data-label="初始" className="num nw">
                      1 座
                    </td>
                    <td data-label="损毁 / 阵亡">
                      <span className="num nw">{b.alive ? '0 座' : '1 座'}</span>
                      {!b.alive && colSec !== undefined && (
                        <>
                          {' '}
                          <span className="mix-cell-sub is-warn num nw">@{formatGameSeconds(colSec)} 秒倒塌</span>
                        </>
                      )}
                    </td>
                    <td data-label="剩余" className="num nw">
                      {b.alive ? '1 座' : '0 座'}
                    </td>
                    <td data-label="剩余总生命" className="num nw">
                      {formatHp(b.hp)}
                    </td>
                    <td data-label="战损资源" className="num nw">
                      {fmtCostCompact(b.lostCost)}
                    </td>
                  </tr>
                );
              })}
        </tbody>

        {value.rows.length > 0 && (
          <tbody>
            <tr className="mix-group-row">
              <th colSpan={6} scope="colgroup">
                野战部队
              </th>
            </tr>
            {value.rows.map((r, i) => {
              const unit = view.rows[i]?.unit;
              const rDis = r.dismountedAlive ?? 0;
              const rDisTotal = r.dismountedTotal ?? 0;
              const rowLostCost =
                r.lostCost ??
                (() => {
                  const acc: CostAcc = { Food: 0, Wood: 0, Gold: 0, Stone: 0, total: 0 };
                  addCost(acc, view.army?.[i]?.fighter.cost, r.lost);
                  return acc;
                })();
              return (
                <tr key={`row-${r.uid}`}>
                  <th scope="row">
                    <span className="mix-result-unit">
                      {unit && <UnitIcon u={unit} />}
                      <span>
                        {unit ? formatUnitLabel(unit) : ''}
                        {unit?.en && <small className="note">{unit.en}</small>}
                      </span>
                    </span>
                  </th>
                  <td data-label="初始" className="num nw">
                    {r.initial}
                  </td>
                  <td data-label="损毁 / 阵亡">
                    <span className="num nw">{r.lost}</span>
                    {rDis > 0 && (
                      <>
                        {' '}
                        <span className="mix-cell-sub is-warn num nw">失马 {rDisTotal} 骑</span>
                      </>
                    )}
                  </td>
                  <td data-label="剩余">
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
                  <td data-label="战损资源" className="num nw">
                    {fmtCostCompact(rowLostCost)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        )}

        {hasGarrisonSection && (
          <tbody>
            <tr className="mix-group-row">
              <th colSpan={6} scope="colgroup">
                驻军部队（未塌塔内完好 · 爆塔满血弹出接战）
              </th>
            </tr>
            {buildingsExcludedByFallback ? (
              excludedGarrisonRows.map((eg) => (
                <tr key={eg.key}>
                  <th scope="row">
                    <span className="mix-result-unit">
                      {eg.isRelic && <Icon name="church" className="ic" />}
                      <span>
                        {eg.name}
                        <span className="mix-ledger-tag is-warn nw">超限未计入</span>
                      </span>
                    </span>
                  </th>
                  <td data-label="初始" className="num nw">
                    —
                  </td>
                  <td data-label="损毁 / 阵亡" className="num nw">
                    —
                  </td>
                  <td data-label="剩余" className="num nw">
                    —
                  </td>
                  <td data-label="剩余总生命" className="num nw">
                    —
                  </td>
                  <td data-label="战损资源" className="num nw">
                    —
                  </td>
                </tr>
              ))
            ) : (
              <>
                {sideGarrison.map((g, gi) => (
                  <tr key={`gar-${g.buildingIndex}-${g.uid}-${gi}`}>
                    <th scope="row">
                      <span className="mix-result-unit">
                        <span>
                          {g.name}
                          <span className={`mix-ledger-tag nw${g.ejected > 0 ? ' is-warn' : ' is-good'}`}>{g.ejected > 0 ? '爆塔弹出接战' : '塔内完好'}</span>
                          {g.ejected > 0 && (
                            <span className="mix-ledger-sub">
                              弹出后输出 <span className="num nw">{formatHp(g.damageDealt)}</span>
                            </span>
                          )}
                        </span>
                      </span>
                    </th>
                    <td data-label="初始" className="num nw">
                      {g.initial}
                    </td>
                    <td data-label="损毁 / 阵亡" className="num nw">
                      {g.lost}
                    </td>
                    <td data-label="剩余">
                      <span className="num nw">{g.alive}</span>
                      {g.shelteredAlive > 0 && (
                        <>
                          {' '}
                          <span className="mix-cell-sub is-good num nw">塔内 {g.shelteredAlive}</span>
                        </>
                      )}
                    </td>
                    <td data-label="剩余总生命" className="num nw">
                      {formatHp(g.hp)}
                    </td>
                    <td data-label="战损资源" className="num nw">
                      {fmtCostCompact(g.lostCost)}
                    </td>
                  </tr>
                ))}
                {relicTotal > 0 && (
                  <tr key="gar-relic">
                    <th scope="row">
                      <span className="mix-result-unit">
                        <Icon name="church" className="ic" />
                        <span>
                          圣物
                          <span className="mix-ledger-tag nw">圣物 · 不弹出</span>
                        </span>
                      </span>
                    </th>
                    <td data-label="初始" className="num nw">
                      {relicTotal} 件
                    </td>
                    <td data-label="损毁 / 阵亡" className="num nw">
                      0
                    </td>
                    <td data-label="剩余" className="num nw">
                      —
                    </td>
                    <td data-label="剩余总生命" className="num nw">
                      —
                    </td>
                    <td data-label="战损资源" className="num nw">
                      不计费
                    </td>
                  </tr>
                )}
              </>
            )}
          </tbody>
        )}

        <tfoot>
          <tr>
            <th scope="row">本方总计</th>
            <td data-label="初始" className="num nw">
              {value.total.initial}
            </td>
            <td data-label="损毁 / 阵亡">
              <span className="num nw">{value.total.lost}</span>
              {totalDis > 0 && (
                <>
                  {' '}
                  <span className="mix-cell-sub is-warn num nw">失马 {totalDisCount} 骑</span>
                </>
              )}
            </td>
            <td data-label="剩余">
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
            <td data-label="战损资源" className="num nw">
              {fmtCostCompact(lostAcc)}
            </td>
          </tr>
        </tfoot>
      </table>

      {!buildingsExcludedByFallback && (
        <p className="mix-ledger-footnote">
          零双算口径：总战损 = 损毁防御建筑造价 + 阵亡野战兵 + 爆塔弹出后阵亡驻军（倒塌瞬间仅计建筑损失，未倒塌建筑内驻军计为完好零战损，圣物不计训练费）。
        </p>
      )}
      {(value.total.friendlyFireKills ?? 0) > 0 && (
        <p className="note mix-ff-note" data-t={`mix-ff-note-${side}`}>
          注：本方阵亡数包含同侧远程溅射友军误杀 <span className="num nw">{value.total.friendlyFireKills} 人</span>，详见上方友伤统计。
        </p>
      )}
    </section>
  );
}
