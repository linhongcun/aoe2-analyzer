import type { ReactNode } from 'react';
import { formatHp } from '../../../domain/hpFormat';
import { SIM2D_UNIT_FRAME_STRIDE, SIM2D_UNIT_STATE, type Sim2dSummary } from '../../../domain/sim2d/types';
import { formatWeighted, weightedCost } from '../../../domain/weightedCost';
import { formatMountedLong } from '../logic/dismountFormat';
import { formatGameSeconds } from '../logic/duelTime';
import { costBreakdownParts, formatCostBreakdown, getSim2dFrameLossBreakdown } from '../logic/sim2dFrameCost';
import type { Sim2dReplayViewModel } from '../logic/sim2dViewModel';

interface LossRow {
  readonly key: string;
  readonly source: string;
  readonly lostCount: string;
  readonly output: number;
  readonly cost: { readonly Food: number; readonly Wood: number; readonly Gold: number; readonly Stone: number; readonly total: number };
  readonly note?: string;
}

const sideRows = (side: Sim2dSummary['a']): LossRow[] => [
  ...side.rows.map((r, i) => ({
    key: `row-${i}`, source: r.name, lostCount: `${r.lost} / ${r.initial}`, output: r.damageDealt, cost: r.lostCost,
    note: r.dismountedAlive > 0 ? `${r.dismountedAlive} 下马存活不计损失` : undefined,
  })),
  ...(side.buildings ?? []).map((b) => ({
    key: `building-${b.buildingIndex}`, source: b.name, lostCount: b.alive ? '0 / 1' : '1 / 1', output: b.damageDealt, cost: b.lostCost,
    note: b.garrisonInitial > 0 ? `原驻军 ${b.garrisonInitial} 人，弹出不等于损失` : undefined,
  })),
  ...(side.garrison ?? []).map((g) => {
    const isRam = g.sourceType === 'ram';
    const counts = isRam
      ? `车内存活 ${g.shelteredAlive} 名 · 弹出存活 ${g.ejectedAlive} 名 · 弹出后阵亡 ${g.lost} 名`
      : g.ejected > g.lost
        ? `${g.ejectedAlive} 弹出存活不计损失`
        : undefined;
    return {
      key: `garrison-${g.sourceType}-${g.garrisonGroupIndex}-${g.uid}`,
      source: `${isRam ? '冲车驻军' : '建筑驻军'} ${g.name}`,
      lostCount: `${g.lost} / ${g.initial}`,
      output: g.damageDealt,
      cost: g.lostCost,
      note: counts,
    };
  }),
];

const weightedLoss = (c: LossRow['cost']) => formatWeighted(weightedCost({ Food: c.Food, Wood: c.Wood, Gold: c.Gold, Stone: c.Stone }));

export function DuelFinalLosses({
  summary, vm, onSeekTime, budgetMode = 'r', budgetNode,
}: {
  readonly summary: Sim2dSummary; readonly vm?: Sim2dReplayViewModel; readonly onSeekTime?: (t: number) => void; readonly budgetMode?: 'r' | 'w' | 't'; readonly budgetNode?: ReactNode;
}) {
  const sides = [{ key: 'a' as const, label: 'A', data: summary.a }, { key: 'b' as const, label: 'B', data: summary.b }];
  const hasGarrison = sides.some(({ data }) => (data.garrison ?? []).some((g) => g.initial > 0));
  const garGroupKey = (u: Sim2dReplayViewModel['replay']['units'][number]) =>
    `${u.side}:${u.sourceGarrisonType ?? 'building'}:${u.sourceGarrisonGroupIndex ?? `${u.sourceBuildingIndex ?? -1}:${u.uid}`}`;
  const garGroupsWithDismount = new Set<string>();
  if (vm) {
    for (const u of vm.replay.units) {
      if (u.entityKind === 'garrison' && u.spawnKind === 'dismount' && (u.side === 'a' || u.side === 'b')) {
        garGroupsWithDismount.add(garGroupKey(u));
      }
    }
  }
  const garrisonDeaths = vm
    ? vm.replay.units.flatMap((unit, idx) => {
        if (unit.entityKind !== 'garrison' || (unit.side !== 'a' && unit.side !== 'b')) return [];
        const gKey = garGroupKey(unit);
        if (garGroupsWithDismount.has(gKey) && unit.spawnKind !== 'dismount') return [];
        let deathFrame = -1;
        for (let f = 0; f < vm.replay.frameCount; f++) {
          if (vm.replay.unitFrames[(f * vm.replay.unitCount + idx) * SIM2D_UNIT_FRAME_STRIDE + 4] === SIM2D_UNIT_STATE.Dead) { deathFrame = f; break; }
        }
        if (deathFrame < 0) return [];
        const t = vm.replay.times[deathFrame] ?? 0;
        const base = deathFrame * vm.replay.unitCount;
        const sameGroup = vm.replay.units.flatMap((o, oi) =>
          o.side === unit.side && o.entityKind === 'garrison' && garGroupKey(o) === gKey ? [{ o, oi }] : [],
        );
        const primaryUnits = sameGroup.filter(({ o }) => o.spawnKind !== 'dismount');
        const displayName = primaryUnits[0]?.o.name ?? unit.name;
        const denom = primaryUnits.length || sameGroup.length;
        const alive = sameGroup.filter(({ oi }) => {
          const st = vm.replay.unitFrames[(base + oi) * SIM2D_UNIT_FRAME_STRIDE + 4];
          return st !== SIM2D_UNIT_STATE.Dead && st !== SIM2D_UNIT_STATE.Unborn;
        }).length;
        const loss = getSim2dFrameLossBreakdown(vm, deathFrame, unit.side);
        return [{ key: `${unit.side}-${idx}-${deathFrame}`, t, label: `${formatGameSeconds(t)} 秒 ${unit.side.toUpperCase()} 驻军${displayName}阵亡 · 驻军剩余 ${alive}/${denom} · 累计损失 ${loss.total > 0 ? `${formatHp(loss.total)}（${costBreakdownParts(loss).join(' · ')}）` : '0'}` }];
      }).sort((x, y) => x.t - y.t)
    : [];
  const collapseNotes = (vm?.replay.events ?? [])
    .filter((ev) => ev.kind === 'building_destroyed' && (ev.side === 'a' || ev.side === 'b'))
    .map((ev, i) => {
      const marker = vm?.markers.filter((m) => m.kind === 'building-collapsed' && m.side === ev.side && m.t >= ev.t).sort((x, y) => x.t - y.t)[0];
      const name = ev.buildingIndex !== undefined ? summary[ev.side as 'a' | 'b'].buildings?.[ev.buildingIndex]?.name : undefined;
      return { key: `collapse-note-${i}`, text: `${ev.side?.toUpperCase()} ${name ?? '建筑'}倒塌事件 ${formatGameSeconds(ev.t)} 秒${marker ? `；首个可见帧 ${formatGameSeconds(marker.t)} 秒` : ''}` };
    });
  const ejections = (vm?.replay.events ?? [])
    .filter((ev) => ev.kind === 'garrison_ejected' && (ev.side === 'a' || ev.side === 'b'))
    .sort((x, y) => x.t - y.t)
    .map((ev, i) => {
      const side = summary[ev.side as 'a' | 'b'];
      if (ev.sourceType === 'ram') {
        const g = (side.garrison ?? []).find((x) => x.sourceType === 'ram' && x.sourceRowIndex === ev.rowIndex);
        const carrierName = ev.rowIndex !== undefined ? side.rows[ev.rowIndex]?.name : undefined;
        return {
          key: `ram-${ev.side}-${ev.rowIndex ?? i}-${i}`,
          t: ev.t,
          label: `${formatGameSeconds(ev.t)} 秒 ${carrierName ?? '冲车'}被毁弹出 ${ev.ejectedCount ?? 0}${g ? ` ${g.name}` : ''}`,
        };
      }
      if (ev.buildingIndex === undefined) return null;
      const bldg = side.buildings?.[ev.buildingIndex];
      const names = [...new Set((side.garrison ?? []).filter((g) => g.sourceType !== 'ram' && g.buildingIndex === ev.buildingIndex).map((g) => g.name))].join('、');
      return { key: `${ev.side}-${ev.buildingIndex}-${i}`, t: ev.t, label: `${formatGameSeconds(ev.t)} 秒 ${bldg?.name ?? '建筑'}倒塌弹出 ${ev.ejectedCount ?? 0}${names ? ` ${names}` : ''}` };
    })
    .filter((x): x is { key: string; t: number; label: string } => x !== null);

  return (
    <section className="duel-result-card duel-final-losses" data-t="duel-final-losses" aria-labelledby="duel-final-losses-title">
      <h3 id="duel-final-losses-title">终局战损</h3>
      <p className="duel-result-note" data-t="duel-loss-rule">损失只计阵亡或损毁。{hasGarrison ? '驻军弹出时不计损失。' : '存活单位掉血不计损失。'}</p>
      {budgetNode}
      <div className="duel-loss-grid">
        {sides.map(({ key, label, data }) => (
          <article key={key} className={`duel-loss-side is-${key}`} data-t={`duel-loss-side-${key}`}>
            <div className="duel-loss-title"><span>{label} 方</span><span className="num nw">存活 {data.total.alive} / {data.total.initial}</span></div>
            <p className="duel-loss-main">
              终局生命 <span className="num nw">{formatHp(data.total.hp)}</span> · 已损 <span className="num nw" data-t={`duel-final-lost-${key}`}>{formatCostBreakdown(data.total.lostCost)}</span>
              {budgetMode === 'w' && <> · 加权 <span className="num nw">{weightedLoss(data.total.lostCost)}</span></>}
            </p>
            <p className="duel-loss-detail">
              总输出 <span className="num nw">{formatHp(data.total.damageDealt)}</span>
              {data.total.dismountedAlive > 0 && (
                <> · <span className="num nw" data-t={`contact-dismount-${key}`}>{formatMountedLong(data.total.alive, data.total.dismountedAlive)}</span>（下马存活未计损失）</>
              )}
            </p>
          </article>
        ))}
      </div>
      {collapseNotes.length > 0 && <div className="duel-collapse-notes" data-t="duel-collapse-notes">{collapseNotes.map((n) => <p key={n.key} className="duel-result-note">{n.text}</p>)}</div>}
      <h4>来源 / 损失数 / 输出 / 损失资源</h4>
      <table className="duel-loss-table" data-t="duel-loss-table" role="table" aria-labelledby="duel-final-losses-title">
        <thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader">来源</th><th scope="col" role="columnheader">损失数</th><th scope="col" role="columnheader">输出</th><th scope="col" role="columnheader">损失资源</th></tr></thead>
        <tbody role="rowgroup">
          {sides.flatMap(({ key, label, data }) =>
            sideRows(data).map((row) => (
              <tr key={`${key}-${row.key}`} data-t={`duel-loss-row-${key}-${row.key}`} role="row">
                <th scope="row" role="rowheader">{label} · {row.source}{row.note && <div className="duel-loss-detail">{row.note}</div>}</th>
                <td className="num nw" role="cell" data-label="损失数">{row.lostCount}</td>
                <td className="num nw" role="cell" data-label="输出">{formatHp(row.output)}</td>
                <td className="duel-loss-cost" role="cell" data-label="损失资源">
                  <span className="duel-loss-cost-group">
                    <span className="duel-loss-cost-main num nw">{formatCostBreakdown(row.cost)}</span>
                    {budgetMode === 'w' && row.cost.total > 0 && <span className="duel-loss-detail duel-loss-weighted num nw">加权 {weightedLoss(row.cost)}</span>}
                  </span>
                </td>
              </tr>
            )),
          )}
        </tbody>
      </table>
      {(garrisonDeaths.length > 0 || ejections.length > 0) && (
        <>
          <h4>{garrisonDeaths.length > 0 ? '驻军阵亡时刻' : '驻军弹出时刻'}</h4>
          <div className="duel-garrison-losses" data-t="duel-garrison-losses">
            {(garrisonDeaths.length > 0 ? garrisonDeaths : ejections).map((ev, i) => (
              <button key={ev.key} type="button" className="duel-garrison-loss-row" data-t={garrisonDeaths.length > 0 ? `duel-garrison-death-${i}` : `duel-garrison-loss-${ev.key}`} disabled={!onSeekTime} onClick={() => onSeekTime?.(Math.min(summary.duration, garrisonDeaths.length > 0 ? ev.t : ev.t + 0.05))}>
                <span>{ev.label}</span>
                <span className="num nw">{garrisonDeaths.length > 0 ? '跳到阵亡帧' : '跳到弹出后一帧'}</span>
              </button>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
