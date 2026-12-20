import { activeMeleeTrample, activePassThrough, activeRangedSplash } from '../../../domain/contactValidate';
import { fighterProjectiles } from '../../../domain/duelFighter';
import { formatHp } from '../../../domain/hpFormat';
import {
  SIM2D_ENGINE_VERSION,
  type Sim2dEventKind,
  type Sim2dReplay,
  type Sim2dRowInput,
  type Sim2dRowSummary,
  type Sim2dSide,
  type Sim2dSideSummary,
  type Sim2dSpecialMechId,
  type Sim2dStatus,
  type Sim2dSummary,
} from '../../../domain/sim2d/types';
import type { Mode } from '../../../domain/duelState';
import type { DuelEngineKind } from './sim2dAdapter';

const EPS = 1e-6;
const TIME_EPS = 1e-4;
const HP_EPS = 1e-3;
const COMPACT_NAME_CHAR_LIMIT = 8;

const AMBIGUOUS_EVENT_KINDS: ReadonlySet<Sim2dEventKind> = new Set([
  'disengaged',
  'first_dismount',
  'first_shield_break',
  'first_charge_hit',
  'first_melee_shield_break',
  'aura_source_lost',
  'first_low_hp_transform',
  'first_death_heal',
  'first_ranged_charge',
  'building_destroyed',
  'garrison_ejected',
]);

export function duelOutcomeTitle(status: Sim2dStatus | 'limit', winner: Sim2dSide | 'draw' | null, winnerName: string, mixed = false): string {
  if (status === 'win' && (winner === 'a' || winner === 'b')) {
    return `${winner.toUpperCase()}${mixed ? ' 方' : ''} · ${winnerName} 获胜`;
  }
  if (status === 'draw') return '平局 · 同时全灭';
  if (status === 'timeout') return '未分 · 超时';
  if (status === 'disengaged') return '未分 · 双方脱离';
  return '未分 · 达到解析上限';
}

export type FinalReading = { hp: number; dismountedAlive?: number } & (
  | { kind: 'one'; maxHpTotal: number; aliveMaxHpTotal?: number }
  | { kind: 'group'; alive: number; initial: number; entities?: boolean }
);

function percentLabel(value: number, max: number) {
  const rounded = Math.round((value * 100) / max);
  if (rounded === 0 && value > 0) return '不足 1%';
  if (rounded === 100 && value < max) return '超过 99%';
  return `${value * 100 === rounded * max ? '' : '约 '}${rounded}%`;
}

/** 只消费胜方结算。单挑下马后的步行上限缺失时，骑乘生命没有可比性。 */
export function finalReading(result: FinalReading) {
  const one = result.kind === 'one';
  const dis = result.dismountedAlive;
  const down = dis !== undefined && Number.isInteger(dis) && dis > 0;
  const value = one ? result.hp : result.alive;
  const max = one ? (down ? result.aliveMaxHpTotal : result.maxHpTotal) : result.initial;
  const valid = (n: number | undefined): n is number => n !== undefined && Number.isFinite(n) && n >= 0 && (one || Number.isInteger(n));
  const ratio = valid(value) && valid(max) && max > 0 && value <= max
    ? { percent: (value / max) * 100, max }
    : null;
  const label = one ? '终局剩余生命' : '终局存活';
  const unit = one ? '' : result.entities ? ' 个实体' : ' 名';
  const fraction = ratio ? ` / ${formatHp(ratio.max)}` : '';
  return {
    primary: valid(value) ? `${label} ${formatHp(value)}${fraction}${unit}` : '终局余量暂无数据',
    percent: ratio?.percent,
    percentText: ratio && percentLabel(value, ratio.max),
    health: !one && Number.isFinite(result.hp) && result.hp >= 0 ? `终局生命 ${formatHp(result.hp)}` : null,
    form: down ? (one ? '已下马' : `下马 ${dis}`) : null,
  };
}

export interface KeyClashEvidenceInput {
  readonly mode: Mode;
  readonly engineKind: DuelEngineKind;
  readonly summary: Sim2dSummary | undefined;
  readonly replay: Sim2dReplay | undefined;
  readonly aRow: Sim2dRowInput | undefined;
  readonly bRow: Sim2dRowInput | undefined;
  readonly activeSim2dMechs?: ReadonlySet<Sim2dSpecialMechId>;
  readonly aName: string;
  readonly bName: string;
}

export interface KeyClashCopyData {
  readonly winner: Sim2dSide;
  readonly loser: Sim2dSide;
  readonly winnerHits: number;
  readonly loserHits: number;
  readonly fullWinnerLabel: string;
  readonly fullLoserLabel: string;
  readonly compactWinnerLabel: string;
  readonly compactLoserLabel: string;
  readonly useCompactByLength: boolean;
}

const isFinitePos = (n: number | undefined): n is number => typeof n === 'number' && Number.isFinite(n) && n > EPS;
const isNonNegSafeInt = (n: number | undefined): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;

function isCleanSingleRowInput(row: Sim2dRowInput, dt: number): boolean {
  if (!Number.isSafeInteger(row.uid) || row.count !== 1) return false;
  if (row.special) return false;
  const f = row.fighter;
  if (f.projectiles !== undefined && f.projectiles !== 1) return false;
  if (fighterProjectiles(f) !== 1) return false;
  if (activeMeleeTrample(f) !== null || activeRangedSplash(f) !== null || activePassThrough(f) !== null) return false;
  if (f.accuracyMode !== undefined && f.accuracyMode !== 'catalog') return false;
  if (!Number.isFinite(f.rof) || f.rof <= dt + EPS) return false;
  return true;
}

function isCleanSingleSideSummary(side: Sim2dSideSummary, expectedUid: number): Sim2dRowSummary | null {
  if ((side.buildings?.length ?? 0) > 0 || (side.garrison?.length ?? 0) > 0) return null;
  if (side.rows.length !== 1) return null;
  const row = side.rows[0]!;
  const total = side.total;
  if (row.uid !== expectedUid) return null;
  if (row.initial !== 1 || total.initial !== 1) return null;
  if (row.spawned !== 0 || total.spawned !== 0) return null;
  if (row.hasDismount || total.hasDismount) return null;
  if (row.dismountedTotal !== 0 || total.dismountedTotal !== 0) return null;
  if (row.dismountedAlive !== 0 || total.dismountedAlive !== 0) return null;
  if (row.strayHits !== 0) return null;
  if (row.friendlyFireDamage !== 0 || total.friendlyFireDamage !== 0) return null;
  if (row.friendlyFireKills !== 0 || total.friendlyFireKills !== 0) return null;
  if (row.alive !== total.alive || row.lost !== total.lost) return null;
  if (!Number.isFinite(row.hp) || !Number.isFinite(total.hp) || Math.abs(row.hp - total.hp) > HP_EPS) return null;
  if (!Number.isFinite(row.maxHpTotal) || !Number.isFinite(total.maxHpTotal) || !isFinitePos(row.maxHpTotal)) return null;
  if (Math.abs(row.maxHpTotal - total.maxHpTotal) > HP_EPS) return null;
  if (!Number.isFinite(row.damageDealt) || !Number.isFinite(total.damageDealt) || row.damageDealt < 0) return null;
  if (Math.abs(row.damageDealt - total.damageDealt) > HP_EPS) return null;
  if (!isNonNegSafeInt(row.shotsFired) || !isNonNegSafeInt(row.shotsHit)) return null;
  if (row.shotsFired !== row.shotsHit) return null;
  return row;
}

/** 仅当单挑 2D 结算具备唯一伤源、完整实中与终局事件闭环时返回短句数据，其余一律返回 null。 */
export function resolveOneVOneKeyClash(input: KeyClashEvidenceInput): KeyClashCopyData | null {
  const { mode, engineKind, summary, replay, aRow, bRow, activeSim2dMechs } = input;
  if (mode !== '1' || engineKind !== 'sim2d' || !summary || !replay || !aRow || !bRow) return null;
  if (summary.engine !== SIM2D_ENGINE_VERSION) return null;
  if (summary.status !== 'win' || (summary.winner !== 'a' && summary.winner !== 'b')) return null;

  const aName = input.aName.trim();
  const bName = input.bName.trim();
  if (!aName || !bName) return null;

  if (summary.specialTelemetry || (activeSim2dMechs && activeSim2dMechs.size > 0)) return null;
  if (!Number.isSafeInteger(summary.stochasticRolls) || summary.stochasticRolls !== 0) return null;
  if (!isFinitePos(summary.dt) || !Number.isSafeInteger(summary.ticks) || summary.ticks < 1 || !isFinitePos(summary.duration)) return null;
  if (Math.abs(summary.ticks * summary.dt - summary.duration) > TIME_EPS) return null;

  if (!isCleanSingleRowInput(aRow, summary.dt) || !isCleanSingleRowInput(bRow, summary.dt)) return null;

  const rowA = isCleanSingleSideSummary(summary.a, aRow.uid);
  const rowB = isCleanSingleSideSummary(summary.b, bRow.uid);
  if (!rowA || !rowB) return null;

  if (replay.aRowCount !== 1 || replay.bRowCount !== 1 || replay.unitCount !== 2 || replay.units.length !== 2) return null;
  if (replay.frameCount < 2 || replay.times.length !== replay.frameCount) return null;
  if (Math.abs((replay.times[0] ?? Number.NaN) - 0) > EPS) return null;
  if (Math.abs((replay.times[replay.frameCount - 1] ?? Number.NaN) - summary.duration) > TIME_EPS) return null;
  if (replay.rowHp.length !== replay.frameCount * 2 || replay.rowAlive.length !== replay.frameCount * 2) return null;

  const lastBase = (replay.frameCount - 1) * 2;
  if (replay.rowAlive[lastBase] !== summary.a.total.alive || replay.rowAlive[lastBase + 1] !== summary.b.total.alive) return null;
  if (Math.abs((replay.rowHp[lastBase] ?? Number.NaN) - summary.a.total.hp) > HP_EPS) return null;
  if (Math.abs((replay.rowHp[lastBase + 1] ?? Number.NaN) - summary.b.total.hp) > HP_EPS) return null;

  const unitA = replay.units.filter((u) => u.side === 'a' && u.rowIndex === 0 && u.uid === aRow.uid);
  const unitB = replay.units.filter((u) => u.side === 'b' && u.rowIndex === 0 && u.uid === bRow.uid);
  if (unitA.length !== 1 || unitB.length !== 1) return null;
  for (const u of [unitA[0]!, unitB[0]!]) {
    if (u.isDynamicSpawn || u.entityKind === 'building' || u.entityKind === 'garrison') return null;
  }

  const winner = summary.winner;
  const loser: Sim2dSide = winner === 'a' ? 'b' : 'a';
  const wRow = winner === 'a' ? rowA : rowB;
  const lRow = loser === 'a' ? rowA : rowB;

  if (wRow.alive !== 1 || wRow.lost !== 0 || !(wRow.hp > EPS) || wRow.hp > wRow.maxHpTotal + HP_EPS) return null;
  if (lRow.alive !== 0 || lRow.lost !== 1 || Math.abs(lRow.hp) > EPS) return null;

  if (wRow.shotsHit < 1) return null;
  if (!(wRow.damageDealt > EPS) || Math.abs(wRow.damageDealt - lRow.maxHpTotal) > HP_EPS) return null;
  const winnerLostHp = Math.max(0, wRow.maxHpTotal - wRow.hp);
  if (Math.abs(lRow.damageDealt - winnerLostHp) > HP_EPS) return null;
  if (lRow.shotsHit === 0) {
    if (lRow.damageDealt !== 0 || Math.abs(wRow.hp - wRow.maxHpTotal) > HP_EPS) return null;
  } else if (!(lRow.damageDealt > EPS) || !(winnerLostHp > EPS)) {
    return null;
  }

  if (replay.events.some((e) => AMBIGUOUS_EVENT_KINDS.has(e.kind))) return null;
  const depleted = replay.events.filter((e) => e.kind === 'row_depleted');
  const ended = replay.events.filter((e) => e.kind === 'battle_end');
  if (depleted.length !== 1 || ended.length !== 1) return null;

  const depEv = depleted[0]!;
  const endEv = ended[0]!;
  if (depEv.side !== loser || depEv.rowIndex !== 0 || depEv.uid !== lRow.uid || !Number.isFinite(depEv.t)) return null;
  if (endEv.side !== winner || !Number.isFinite(endEv.t) || Math.abs(endEv.t - summary.duration) > TIME_EPS) return null;
  if (Math.abs(endEv.t - depEv.t - summary.dt) > TIME_EPS) return null;

  const sameName = aName === bName;
  const compactWinnerLabel = `${winner.toUpperCase()} 方`;
  const compactLoserLabel = `${loser.toUpperCase()} 方`;
  const winnerName = winner === 'a' ? aName : bName;
  const loserName = loser === 'a' ? aName : bName;
  return {
    winner,
    loser,
    winnerHits: wRow.shotsHit,
    loserHits: lRow.shotsHit,
    fullWinnerLabel: sameName ? compactWinnerLabel : winnerName,
    fullLoserLabel: sameName ? compactLoserLabel : loserName,
    compactWinnerLabel,
    compactLoserLabel,
    useCompactByLength: [...aName].length + [...bName].length > COMPACT_NAME_CHAR_LIMIT,
  };
}

export function keyClashSideLabels(data: KeyClashCopyData, isNarrow: boolean): { winnerLabel: string; loserLabel: string } {
  if (isNarrow && data.useCompactByLength) {
    return { winnerLabel: data.compactWinnerLabel, loserLabel: data.compactLoserLabel };
  }
  return { winnerLabel: data.fullWinnerLabel, loserLabel: data.fullLoserLabel };
}

export function formatKeyClashText(data: KeyClashCopyData, isNarrow: boolean): string {
  const { winnerLabel, loserLabel } = keyClashSideLabels(data, isNarrow);
  return `终局 · ${winnerLabel}第 ${data.winnerHits} 击取胜，${loserLabel}命中 ${data.loserHits} 次。`;
}
