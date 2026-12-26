/**
 * issue 2628：终局战损「驻军阵亡时刻」纯计算逻辑（零 React/DOM）。
 * 分批爆车时按来源组以「初始人数 − 截至该帧实际阵亡数」计算剩余驻军，
 * 并显式区分仍在车内未弹出人数与弹出后存活人数，确保全程单调不增。
 */
import { formatHp } from '../../../domain/hpFormat';
import { SIM2D_UNIT_FRAME_STRIDE, SIM2D_UNIT_STATE, type Sim2dSummary } from '../../../domain/sim2d/types';
import { formatGameSeconds } from './duelTime';
import { costBreakdownParts, getSim2dFrameLossBreakdown } from './sim2dFrameCost';
import type { Sim2dReplayViewModel } from './sim2dViewModel';

export interface GarrisonDeathTimelineItem {
  readonly key: string;
  readonly t: number;
  readonly side: 'a' | 'b';
  readonly groupKey: string;
  readonly remaining: number;
  readonly total: number;
  readonly sheltered: number;
  readonly ejectedAlive: number;
  readonly label: string;
}

const garGroupKey = (u: Sim2dReplayViewModel['replay']['units'][number]): string =>
  `${u.side}:${u.sourceGarrisonType ?? 'building'}:${u.sourceGarrisonGroupIndex ?? `${u.sourceBuildingIndex ?? -1}:${u.uid}`}`;

export function computeGarrisonDeathTimeline(
  summary: Sim2dSummary,
  vm: Sim2dReplayViewModel | undefined,
): GarrisonDeathTimelineItem[] {
  if (!vm) return [];
  const { replay } = vm;
  const totalRows = replay.aRowCount + replay.bRowCount;
  const garGroupsWithDismount = new Set<string>();
  const unitsByGroup = new Map<string, { o: (typeof replay.units)[number]; oi: number }[]>();
  for (let oi = 0; oi < replay.units.length; oi++) {
    const o = replay.units[oi]!;
    if (o.entityKind !== 'garrison' || (o.side !== 'a' && o.side !== 'b')) continue;
    const gKey = garGroupKey(o);
    if (o.spawnKind === 'dismount') garGroupsWithDismount.add(gKey);
    const list = unitsByGroup.get(gKey);
    if (list) list.push({ o, oi });
    else unitsByGroup.set(gKey, [{ o, oi }]);
  }

  const items: GarrisonDeathTimelineItem[] = [];
  for (let idx = 0; idx < replay.units.length; idx++) {
    const unit = replay.units[idx]!;
    if (unit.entityKind !== 'garrison' || (unit.side !== 'a' && unit.side !== 'b')) continue;
    const gKey = garGroupKey(unit);
    if (garGroupsWithDismount.has(gKey) && unit.spawnKind !== 'dismount') continue;

    let deathFrame = -1;
    for (let f = 0; f < replay.frameCount; f++) {
      if (replay.unitFrames[(f * replay.unitCount + idx) * SIM2D_UNIT_FRAME_STRIDE + 4] === SIM2D_UNIT_STATE.Dead) {
        deathFrame = f;
        break;
      }
    }
    if (deathFrame < 0) continue;

    const t = replay.times[deathFrame] ?? 0;
    const base = deathFrame * replay.unitCount;
    const sameGroup = unitsByGroup.get(gKey) ?? [];
    const primaryUnits = sameGroup.filter(({ o }) => o.spawnKind !== 'dismount');
    const displayName = primaryUnits[0]?.o.name ?? unit.name;
    const isRam = unit.sourceGarrisonType === 'ram';
    const sumGroup = (summary[unit.side].garrison ?? []).find((g) => {
      const sType = g.sourceType ?? 'building';
      if (sType !== (unit.sourceGarrisonType ?? 'building')) return false;
      if (unit.sourceGarrisonGroupIndex !== undefined) return g.garrisonGroupIndex === unit.sourceGarrisonGroupIndex;
      return g.buildingIndex === (unit.sourceBuildingIndex ?? -1) && g.uid === unit.uid;
    });

    const total = sumGroup?.initial ?? (primaryUnits.length || sameGroup.length);
    const trackedForDeath = garGroupsWithDismount.has(gKey)
      ? sameGroup.filter(({ o }) => o.spawnKind === 'dismount')
      : primaryUnits;
    const deadSoFar = trackedForDeath.filter(({ oi }) => {
      const st = replay.unitFrames[(base + oi) * SIM2D_UNIT_FRAME_STRIDE + 4];
      return st === SIM2D_UNIT_STATE.Dead;
    }).length;
    const remaining = Math.max(0, total - deadSoFar);

    const ejectedAlive = sameGroup.filter(({ oi }) => {
      const st = replay.unitFrames[(base + oi) * SIM2D_UNIT_FRAME_STRIDE + 4];
      return st !== SIM2D_UNIT_STATE.Dead && st !== SIM2D_UNIT_STATE.Unborn;
    }).length;
    let sheltered = Math.max(0, remaining - ejectedAlive);
    if (isRam && sumGroup?.sourceRowIndex !== undefined && sumGroup.countPerRam !== undefined) {
      const sideOffset = unit.side === 'a' ? 0 : replay.aRowCount;
      const aliveRams = replay.rowAlive[deathFrame * totalRows + sideOffset + sumGroup.sourceRowIndex] ?? 0;
      sheltered = Math.min(remaining, Math.max(0, aliveRams * sumGroup.countPerRam));
    }

    const loss = getSim2dFrameLossBreakdown(vm, deathFrame, unit.side);
    const splitNote = isRam ? `（车内 ${sheltered} · 弹出存活 ${ejectedAlive}）` : '';
    items.push({
      key: `${unit.side}-${idx}-${deathFrame}`,
      t,
      side: unit.side,
      groupKey: gKey,
      remaining,
      total,
      sheltered,
      ejectedAlive,
      label: `${formatGameSeconds(t)} 秒 ${unit.side.toUpperCase()} 驻军${displayName}阵亡 · 驻军剩余 ${remaining}/${total}${splitNote} · 累计损失 ${loss.total > 0 ? `${formatHp(loss.total)}（${costBreakdownParts(loss).join(' · ')}）` : '0'}`,
    });
  }

  return items.sort((x, y) => x.t - y.t || y.remaining - x.remaining);
}
