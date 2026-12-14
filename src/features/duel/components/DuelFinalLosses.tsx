import { formatHp } from '../../../domain/hpFormat';
import { SIM2D_UNIT_FRAME_STRIDE, SIM2D_UNIT_STATE, type Sim2dSummary } from '../../../domain/sim2d/types';
import { formatWeighted, weightedCost } from '../../../domain/weightedCost';
import { costBreakdownParts, formatCostBreakdown, getSim2dFrameLossBreakdown } from '../logic/sim2dFrameCost';
import { formatGameSeconds } from '../logic/duelTime';
import type { Sim2dReplayViewModel } from '../logic/sim2dViewModel';

interface LossRow {
  readonly key: string;
  readonly source: string;
  readonly lostCount: string;
  readonly output: number;
  readonly cost: { readonly Food: number; readonly Wood: number; readonly Gold: number; readonly Stone: number; readonly total: number };
  readonly note?: string;
}

function sideRows(side: Sim2dSummary['a']): LossRow[] {
  const rows: LossRow[] = side.rows.map((row, idx) => ({
    key: `row-${idx}`,
    source: row.name,
    lostCount: `${row.lost} / ${row.initial}`,
    output: row.damageDealt,
    cost: row.lostCost,
    note: row.dismountedAlive > 0 ? `${row.dismountedAlive} 下马存活不计损失` : undefined,
  }));
  for (const building of side.buildings ?? []) {
    rows.push({
      key: `building-${building.buildingIndex}`,
      source: building.name,
      lostCount: building.alive ? `0 / 1` : `1 / 1`,
      output: building.damageDealt,
      cost: building.lostCost,
      note: building.garrisonInitial > 0 ? `原驻军 ${building.garrisonInitial} 人，弹出不等于损失` : undefined,
    });
  }
  for (const garrison of side.garrison ?? []) {
    rows.push({
      key: `garrison-${garrison.buildingIndex}-${garrison.uid}`,
      source: `驻军 ${garrison.name}`,
      lostCount: `${garrison.lost} / ${garrison.initial}`,
      output: garrison.damageDealt,
      cost: garrison.lostCost,
      note: garrison.ejected > garrison.lost ? `${garrison.ejectedAlive} 弹出存活不计损失` : undefined,
    });
  }
  return rows;
}

function lossNote(loss: LossRow['cost']): string {
  return formatCostBreakdown(loss);
}

export function DuelFinalLosses({
  summary,
  vm,
  onSeekTime,
  budgetMode = 'r',
}: {
  readonly summary: Sim2dSummary;
  readonly vm?: Sim2dReplayViewModel;
  readonly onSeekTime?: (t: number) => void;
  readonly budgetMode?: 'r' | 'w' | 't';
}) {
  const sides = [
    { key: 'a' as const, label: 'A', data: summary.a },
    { key: 'b' as const, label: 'B', data: summary.b },
  ];
  const hasGarrison = sides.some(({ data }) => (data.garrison ?? []).some((g) => g.initial > 0));
  const garrisonDeaths = vm
    ? vm.replay.units
        .flatMap((unit, unitIndex) => {
          if (unit.entityKind !== 'garrison' || (unit.side !== 'a' && unit.side !== 'b')) return [];
          let deathFrame = -1;
          for (let frame = 0; frame < vm.replay.frameCount; frame++) {
            const state = vm.replay.unitFrames[(frame * vm.replay.unitCount + unitIndex) * SIM2D_UNIT_FRAME_STRIDE + 4];
            if (state === SIM2D_UNIT_STATE.Dead) {
              deathFrame = frame;
              break;
            }
          }
          if (deathFrame < 0) return [];
          const t = vm.replay.times[deathFrame] ?? 0;
          const base = deathFrame * vm.replay.unitCount;
          const sameGroup = vm.replay.units
            .map((other, otherIndex) => ({ other, otherIndex }))
            .filter(
              ({ other }) =>
                other.side === unit.side && other.entityKind === 'garrison' && other.uid === unit.uid && other.sourceBuildingIndex === unit.sourceBuildingIndex,
            );
          const alive = sameGroup.reduce((count, { otherIndex }) => {
            const state = vm.replay.unitFrames[(base + otherIndex) * SIM2D_UNIT_FRAME_STRIDE + 4];
            return state === SIM2D_UNIT_STATE.Dead || state === SIM2D_UNIT_STATE.Unborn ? count : count + 1;
          }, 0);
          const loss = getSim2dFrameLossBreakdown(vm, deathFrame, unit.side);
          return [
            {
              key: `${unit.side}-${unitIndex}-${deathFrame}`,
              t,
              label: `${formatGameSeconds(t)} 秒 ${unit.side.toUpperCase()} 驻军${unit.name}阵亡 · 驻军剩余 ${alive}/${sameGroup.length} · 累计损失 ${loss.total > 0 ? `${formatHp(loss.total)}（${costBreakdownParts(loss).join(' · ')}）` : '0'}`,
            },
          ];
        })
        .sort((x, y) => x.t - y.t)
    : [];
  const collapseNotes = (vm?.replay.events ?? [])
    .filter((ev) => ev.kind === 'building_destroyed' && (ev.side === 'a' || ev.side === 'b'))
    .map((ev, index) => {
      const marker = vm?.markers.filter((m) => m.kind === 'building-collapsed' && m.side === ev.side && m.t >= ev.t).sort((x, y) => x.t - y.t)[0];
      const side = summary[ev.side as 'a' | 'b'];
      const name = ev.buildingIndex !== undefined ? side.buildings?.[ev.buildingIndex]?.name : undefined;
      return {
        key: `collapse-note-${index}`,
        text: `${ev.side?.toUpperCase()} ${name ?? '建筑'}倒塌事件 ${formatGameSeconds(ev.t)} 秒${marker ? `；首个可见帧 ${formatGameSeconds(marker.t)} 秒` : ''}`,
      };
    });
  const ejections = (vm?.replay.events ?? [])
    .filter((ev) => ev.kind === 'garrison_ejected' && (ev.side === 'a' || ev.side === 'b') && ev.buildingIndex !== undefined)
    .sort((x, y) => x.t - y.t)
    .map((ev, index) => {
      const side = summary[ev.side as 'a' | 'b'];
      const building = side.buildings?.[ev.buildingIndex!];
      const garrisonNames = (side.garrison ?? [])
        .filter((g) => g.buildingIndex === ev.buildingIndex)
        .map((g) => g.name)
        .filter((name, i, arr) => arr.indexOf(name) === i)
        .join('、');
      return {
        key: `${ev.side}-${ev.buildingIndex}-${index}`,
        t: ev.t,
        count: ev.ejectedCount ?? 0,
        label: `${formatGameSeconds(ev.t)} 秒 ${building?.name ?? '建筑'}倒塌弹出 ${ev.ejectedCount ?? 0}${garrisonNames ? ` ${garrisonNames}` : ''}`,
      };
    });
  return (
    <section className="duel-result-card duel-final-losses" data-t="duel-final-losses" aria-labelledby="duel-final-losses-title">
      <h3 id="duel-final-losses-title">终局战损</h3>
      <p className="duel-result-note" data-t="duel-loss-rule">
        损失只计阵亡或损毁。{hasGarrison ? '驻军弹出时不计损失。' : '存活单位掉血不计损失。'}
      </p>
      <div className="duel-loss-grid">
        {sides.map(({ key, label, data }) => (
          <article key={key} className={`duel-loss-side is-${key}`} data-t={`duel-loss-side-${key}`}>
            <div className="duel-loss-title">
              <span>{label} 方</span>
              <span className="num nw">
                存活 {data.total.alive} / {data.total.initial}
              </span>
            </div>
            <p className="duel-loss-main">
              终局生命 <span className="num nw">{formatHp(data.total.hp)}</span> · 已损{' '}
              <span className="num nw" data-t={`duel-final-lost-${key}`}>
                {lossNote(data.total.lostCost)}
              </span>
              {budgetMode === 'w' && (
                <>
                  {' '}
                  · 加权 <span className="num nw">{formatWeighted(weightedCost({ Food: data.total.lostCost.Food, Wood: data.total.lostCost.Wood, Gold: data.total.lostCost.Gold, Stone: data.total.lostCost.Stone }))}</span>
                </>
              )}
            </p>
            <p className="duel-loss-detail">
              总输出 <span className="num nw">{formatHp(data.total.damageDealt)}</span>
              {data.total.dismountedAlive > 0 ? ` · ${data.total.dismountedAlive} 下马存活未计损失` : ''}
            </p>
          </article>
        ))}
      </div>

      {collapseNotes.length > 0 && (
        <div className="duel-collapse-notes" data-t="duel-collapse-notes">
          {collapseNotes.map((note) => (
            <p key={note.key} className="duel-result-note">
              {note.text}
            </p>
          ))}
        </div>
      )}

      <h4>来源 / 损失数 / 输出 / 损失资源</h4>
      <table className="duel-loss-table" data-t="duel-loss-table">
        <thead>
          <tr>
            <th scope="col">来源</th>
            <th scope="col">损失数</th>
            <th scope="col">输出</th>
            <th scope="col">损失资源</th>
          </tr>
        </thead>
        <tbody>
          {sides.flatMap(({ key, label, data }) =>
            sideRows(data).map((row) => (
              <tr key={`${key}-${row.key}`} data-t={`duel-loss-row-${key}-${row.key}`}>
                <th scope="row">
                  {label} · {row.source}
                  {row.note && <div className="duel-loss-detail">{row.note}</div>}
                </th>
                <td className="num nw">{row.lostCount}</td>
                <td className="num nw">{formatHp(row.output)}</td>
                <td className="num nw">
                  {lossNote(row.cost)}
                  {budgetMode === 'w' && row.cost.total > 0 && <span className="duel-loss-detail">加权 {formatWeighted(weightedCost({ Food: row.cost.Food, Wood: row.cost.Wood, Gold: row.cost.Gold, Stone: row.cost.Stone }))}</span>}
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
            {(garrisonDeaths.length > 0 ? garrisonDeaths : ejections).map((ev, index) => (
              <button
                key={ev.key}
                type="button"
                className="duel-garrison-loss-row"
                data-t={garrisonDeaths.length > 0 ? `duel-garrison-death-${index}` : `duel-garrison-loss-${ev.key}`}
                disabled={!onSeekTime}
                onClick={() => onSeekTime?.(Math.min(summary.duration, garrisonDeaths.length > 0 ? ev.t : ev.t + 0.05))}
              >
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
