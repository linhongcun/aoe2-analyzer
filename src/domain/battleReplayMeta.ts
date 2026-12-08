/**
 * 战斗过程回放的阶段推导、关键帧提取与底部胶囊文案纯函数（issue 2008 从 battleReplay 抽离，由 battleReplay 原样 re-export）。
 */
import type { ContactSummary, FightEnd } from './contactFight';
import type { ContactReplayEvent, ContactReplayRowFrame, ContactReplayTrace, ReplayBlindZone, ReplayPhase, ReplaySide, StageBounds } from './contactReplayTrace';

const EPS = 1e-9;

export const COMPACT_AGGREGATE_THRESHOLD = 60;

export type ReplayKind = 'one' | 'group' | 'mixed';

export interface ReplayRowMeta {
  uid: number;
  name: string;
  initial: number;
  maxHpPerUnit: number;
  totalMaxHp: number;
  ranged: boolean;
  rng: number;
  minRange: number;
  radiusX: number;
  canFightAtMultipleDepths: boolean;
  firstVolley: number;
  maxMelee: number;
  maxRanged: number;
  expandDuration: number;
  flankJoinAt: number | null;
  flankJoinedBeforeFrontCleared: boolean;
}

export interface ReplaySideMeta {
  civZh: string;
  rows: ReplayRowMeta[];
  totalInitial: number;
  totalMaxHp: number;
}

export interface ReplayMarker {
  id: string;
  kind:
    | 'start'
    | 'opening-start'
    | 'min-range-enter'
    | 'melee-contact'
    | 'flank-expanded'
    | 'flank-join'
    | 'row-cleared'
    | 'kite-start'
    | 'retreat-cap'
    | 'disengaged'
    | 'end';
  t: number;
  label: string;
  shortLabel: string;
  side?: ReplaySide;
  rowIndex?: number;
}

export interface BattleReplayModel {
  kind: ReplayKind;
  status: FightEnd;
  winner: 'a' | 'b' | 'draw' | null;
  duration: number;
  a: ReplaySideMeta;
  b: ReplaySideMeta;
  trace: ContactReplayTrace;
  contact: ContactSummary;
  markers: ReplayMarker[];
  bounds: StageBounds;
  maxSideInitial: number;
  aPeakActive: number;
  bPeakActive: number;
}

export interface ReplayPhaseInfo {
  phase: ReplayPhase;
  label: string;
  tone: 'link' | 'warn' | 'bad' | 'good';
  icon: 'footprints' | 'bow-arrow' | 'swords' | 'check' | 'info';
}

export interface BattleReplaySnapshot {
  t: number;
  aPos: number;
  bPos: number;
  gap: number;
  vxA: number;
  vxB: number;
  openingSide: ReplaySide | null;
  openingVolley: number;
  aFrontRow: number;
  bFrontRow: number;
  aRows: ContactReplayRowFrame[];
  bRows: ContactReplayRowFrame[];
  aAlive: number;
  bAlive: number;
  aHp: number;
  bHp: number;
  aActive: number;
  bActive: number;
  expanding: boolean;
  hasFlankCoop: boolean;
  phase: ReplayPhase;
  phaseLabel: string;
  phaseTone: 'link' | 'warn' | 'bad' | 'good';
  phaseIcon: 'footprints' | 'bow-arrow' | 'swords' | 'check' | 'info';
  clearedEvents: Extract<ContactReplayEvent, { kind: 'row-cleared' }>[];
  blindZone: ReplayBlindZone | null;
  silencedMinRange: number | null;
  activeMarkerIndex: number;
  aRetreated?: number;
  bRetreated?: number;
  aRetreatCapHit?: boolean;
  bRetreatCapHit?: boolean;
}

/** 仅用于 SVG 紧凑圆点密度控制（issue 2008 不再用于阶段/胶囊文案分裂）。 */
export function isLargeAggregate(model: Pick<BattleReplayModel, 'kind' | 'maxSideInitial'>): boolean {
  return model.kind !== 'one' && model.maxSideInitial > COMPACT_AGGREGATE_THRESHOLD;
}

/** 统一近战阶段底部胶囊文案：1v1 保持简明口径，群战/混编统一显示当刻可出手与全场峰值。 */
export function formatMeleeCaption(
  model: Pick<BattleReplayModel, 'kind' | 'aPeakActive' | 'bPeakActive'>,
  snap: Pick<BattleReplaySnapshot, 'aActive' | 'bActive' | 'expanding'>,
): string {
  if (model.kind === 'one') return `贴身接敌 ${snap.aActive} vs ${snap.bActive}`;
  if (snap.expanding) return `当刻 ${snap.aActive} vs ${snap.bActive} · 展开中（峰值 ${model.aPeakActive} vs ${model.bPeakActive}）`;
  return `当刻 ${snap.aActive} vs ${snap.bActive} · 峰值 ${model.aPeakActive} vs ${model.bPeakActive}`;
}

function fmtMarkerSec(t: number): string {
  return !Number.isFinite(t) || Math.abs(t) <= EPS ? '0s' : `${Number(t.toFixed(2))}s`;
}

export function extractReplayMarkers(trace: ContactReplayTrace, duration: number, kind: ReplayKind, a: ReplaySideMeta, b: ReplaySideMeta): ReplayMarker[] {
  const markers: ReplayMarker[] = [{ id: 'start', kind: 'start', t: 0, label: '初始阵型 0s', shortLabel: '初始阵型' }];
  const safeDur = Math.max(0, duration);
  let openingEndSide: ReplaySide | undefined;
  let hasDisengaged = false;
  const pushUnique = (marker: ReplayMarker) => {
    const safeT = Math.max(0, Math.min(safeDur, marker.t));
    if (safeT <= EPS && marker.kind !== 'start' && marker.kind !== 'end') return;
    if (safeT >= safeDur - EPS && marker.kind !== 'end') {
      if (marker.kind === 'opening-start') openingEndSide = marker.side;
      if (marker.kind === 'disengaged') hasDisengaged = true;
      return;
    }
    if (markers.some((m) => m.kind === marker.kind && m.side === marker.side && m.rowIndex === marker.rowIndex)) return;
    markers.push({ ...marker, t: safeT });
  };
  for (const ev of trace.events) {
    if (ev.kind === 'opening-start') {
      pushUnique({ id: `opening-${ev.side}`, kind: 'opening-start', t: ev.t, label: `先手齐射 ${fmtMarkerSec(ev.t)}`, shortLabel: '先手齐射', side: ev.side });
    } else if (ev.kind === 'min-range-enter') {
      pushUnique({ id: `minr-${ev.side}`, kind: 'min-range-enter', t: ev.t, label: `突入盲区 ${fmtMarkerSec(ev.t)}`, shortLabel: '突入盲区', side: ev.side });
    } else if (ev.kind === 'melee-contact') {
      pushUnique({ id: 'melee', kind: 'melee-contact', t: ev.t, label: `近战接敌 ${fmtMarkerSec(ev.t)}`, shortLabel: '近战接敌' });
    } else if (ev.kind === 'flank-expanded' && kind !== 'one') {
      pushUnique({ id: 'flank-expanded', kind: 'flank-expanded', t: ev.t, label: `展开峰值 ${fmtMarkerSec(ev.t)}`, shortLabel: '展开峰值' });
    } else if (ev.kind === 'flank-join' && kind === 'mixed') {
      const tag = `${ev.side.toUpperCase()}${ev.rowIndex + 1}`;
      pushUnique({
        id: `flank-join-${ev.side}-${ev.rowIndex}`,
        kind: 'flank-join',
        t: ev.t,
        label: `${tag} 侧翼参战 ${fmtMarkerSec(ev.t)}`,
        shortLabel: `${tag} 侧翼参战`,
        side: ev.side,
        rowIndex: ev.rowIndex,
      });
    } else if (ev.kind === 'kite-start') {
      pushUnique({
        id: `kite-${ev.side}`,
        kind: 'kite-start',
        t: ev.t,
        label: `${ev.side.toUpperCase()} 转入拉扯 ${fmtMarkerSec(ev.t)}`,
        shortLabel: `${ev.side.toUpperCase()} 拉扯`,
        side: ev.side,
      });
    } else if (ev.kind === 'retreat-cap') {
      pushUnique({
        id: `cap-${ev.side}`,
        kind: 'retreat-cap',
        t: ev.t,
        label: `${ev.side.toUpperCase()} 触及 40 格上限 ${fmtMarkerSec(ev.t)}`,
        shortLabel: `${ev.side.toUpperCase()} 触底`,
        side: ev.side,
      });
    } else if (ev.kind === 'disengaged') {
      pushUnique({ id: 'disengaged', kind: 'disengaged', t: ev.t, label: `脱离接战 ${fmtMarkerSec(ev.t)}`, shortLabel: '脱离接战' });
    } else if (ev.kind === 'row-cleared') {
      const sideMeta = ev.side === 'a' ? a : b;
      if (kind === 'mixed' && sideMeta.rows.length > 1 && ev.rowIndex < sideMeta.rows.length - 1) {
        const tag = `${ev.side.toUpperCase()}${ev.rowIndex + 1}`;
        pushUnique({
          id: `clear-${ev.side}-${ev.rowIndex}`,
          kind: 'row-cleared',
          t: ev.t,
          label: `${tag} 前排清空 ${fmtMarkerSec(ev.t)}`,
          shortLabel: `${tag} 清空`,
          side: ev.side,
          rowIndex: ev.rowIndex,
        });
      }
    }
  }
  markers.sort((x, y) => x.t - y.t);
  if (safeDur > EPS) {
    markers.push(
      hasDisengaged
        ? { id: 'end', kind: 'disengaged', t: safeDur, label: `脱离接战 ${fmtMarkerSec(safeDur)}`, shortLabel: '脱离接战' }
        : openingEndSide !== undefined
          ? { id: 'end', kind: 'end', t: safeDur, label: `先手终局 ${fmtMarkerSec(safeDur)}`, shortLabel: '先手终局', side: openingEndSide }
          : { id: 'end', kind: 'end', t: safeDur, label: `终局 ${fmtMarkerSec(safeDur)}`, shortLabel: '终局' },
    );
  }
  return markers;
}

/** TRD v2 冻结 10 级阶段优先级：保留 1v1 既有口径，群战/混编细化展开中、后排侧翼协同与侧翼已展开。 */
export function deriveReplayPhase(
  model: BattleReplayModel,
  snap: Pick<
    BattleReplaySnapshot,
    't' | 'gap' | 'vxA' | 'vxB' | 'openingSide' | 'openingVolley' | 'aFrontRow' | 'bFrontRow' | 'aRows' | 'bRows' | 'expanding' | 'hasFlankCoop'
  >,
): ReplayPhaseInfo {
  const frames = model.trace.frames;
  if (model.status === 'disengaged' && (!frames.length || snap.t >= model.duration - EPS)) {
    return { phase: 'disengaged', label: '双方脱离接战', tone: 'link', icon: 'info' };
  }
  if (!frames.length || snap.t >= model.duration - EPS) {
    if (model.status === 'timeout' || model.status === 'limit') {
      return { phase: 'ended', label: '模拟已停止', tone: 'link', icon: 'info' };
    }
    return { phase: 'ended', label: '战斗结束', tone: 'good', icon: 'check' };
  }
  if (model.trace.disengagedAt != null && snap.t >= model.trace.disengagedAt - EPS) {
    return { phase: 'disengaged', label: '双方脱离接战', tone: 'link', icon: 'info' };
  }
  if (snap.vxA < -EPS || snap.vxB > EPS) {
    return { phase: 'kiting', label: '远程拉扯后撤', tone: 'warn', icon: 'footprints' };
  }
  const hasClearedRow = snap.aRows.some((r) => r.cleared) || snap.bRows.some((r) => r.cleared);
  if (hasClearedRow && snap.gap > EPS && (snap.vxA > EPS || snap.vxB < -EPS)) {
    return { phase: 'row-shift', label: '前排清空 · 推进换行', tone: 'warn', icon: 'footprints' };
  }
  if (snap.openingSide !== null && snap.openingVolley >= 1) {
    return { phase: 'opening', label: `远程先手齐射 · 第 ${snap.openingVolley} 轮`, tone: 'warn', icon: 'bow-arrow' };
  }
  const anyMeleeActive =
    snap.aRows.some((r, i) => Boolean(model.a.rows[i] && !model.a.rows[i]!.ranged) && r.active > 0) ||
    snap.bRows.some((r, i) => Boolean(model.b.rows[i] && !model.b.rows[i]!.ranged) && r.active > 0);
  if (anyMeleeActive) {
    if (model.kind === 'one') return { phase: 'melee', label: '近战接敌 · 换血中', tone: 'bad', icon: 'swords' };
    if (snap.hasFlankCoop) return { phase: 'melee', label: '近战接敌 · 后排侧翼协同', tone: 'bad', icon: 'swords' };
    if (snap.expanding) return { phase: 'melee', label: '初接敌 · 侧翼展开中', tone: 'warn', icon: 'swords' };
    const multiDepth =
      snap.aRows.some((r, i) => Boolean(model.a.rows[i] && !model.a.rows[i]!.ranged && model.a.rows[i]!.canFightAtMultipleDepths) && r.ranks > 1) ||
      snap.bRows.some((r, i) => Boolean(model.b.rows[i] && !model.b.rows[i]!.ranged && model.b.rows[i]!.canFightAtMultipleDepths) && r.ranks > 1);
    if (multiDepth) return { phase: 'melee', label: '近战接敌 · 1 射程多排输出', tone: 'bad', icon: 'swords' };
    return { phase: 'melee', label: '近战接敌 · 侧翼已展开', tone: 'bad', icon: 'swords' };
  }
  const anyRangedActive =
    snap.aRows.some((r, i) => Boolean(model.a.rows[i]?.ranged) && r.active > 0) || snap.bRows.some((r, i) => Boolean(model.b.rows[i]?.ranged) && r.active > 0);
  if (snap.openingSide === null && ((Math.abs(snap.vxA) <= EPS && Math.abs(snap.vxB) <= EPS) || anyRangedActive)) {
    return { phase: 'ranged-exchange', label: '远程对射 · 换血中', tone: 'bad', icon: 'bow-arrow' };
  }
  const silenced = snap.aRows.some((r) => r.silencedByMinRange) || snap.bRows.some((r) => r.silencedByMinRange);
  if (silenced) {
    return { phase: 'approach', label: '前进接敌 · 突破最小射程', tone: 'link', icon: 'footprints' };
  }
  if (snap.openingSide !== null && snap.openingVolley === 0) {
    return { phase: 'approach', label: '前进接敌 · 远程瞄准中', tone: 'link', icon: 'footprints' };
  }
  return { phase: 'approach', label: '前进接敌', tone: 'link', icon: 'footprints' };
}
