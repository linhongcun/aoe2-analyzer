/**
 * issue 2628：L1 统一机制账本扩展（无条件读取 Sim2dCombatBreakdown 分项与冲车驻军去向行）。
 * 脱离被 omit 的黄卡与 specialTelemetry 依赖；缺记录标「暂无数据」，绝不补零。
 */
import type { DuelUnmodeledEntry } from '../../../domain/duelUnmodeled';
import type { Sim2dCombatBreakdown, Sim2dSide, Sim2dSummary } from '../../../domain/sim2d/types';
import type { LedgerSummaryChip, LedgerTableRow } from './duelMechLedgerView';

const fmtInt = (v: number) => String(Math.max(0, Math.round(v)));
const fmtNum = (v: number) => (Number.isInteger(v) ? String(v) : String(Number(v.toFixed(1))));

const RAM_SPLASH_IDS = new Set([422, 548, 1746]);
const KHMER_DOUBLE_CROSSBOW_IDS = new Set([279, 542, 1120, 1122]);
const SHU_ARCHER_IDS = new Set([4, 24, 492]);
const URUMI_IDS = new Set([1735, 1737]);
const GHULAM_IDS = new Set([1747, 1749]);

function pushPair(
  rows: LedgerTableRow[],
  chips: LedgerSummaryChip[],
  row: LedgerTableRow,
  chipTone: LedgerSummaryChip['tone'],
  active: boolean,
): void {
  rows.push(row);
  chips.push({
    key: row.key,
    side: row.side,
    label: `${row.mechLabel} · ${row.contribution}`,
    tone: active ? chipTone : 'neutral',
    ...(row.unit ? { unitId: row.unit.id } : {}),
    ...(row.mechId ? { mechId: row.mechId } : {}),
    active,
  });
}

function appendBreakdownRowsForRow(params: {
  side: Sim2dSide;
  badge: string;
  rowIndex: number;
  uid: number;
  unitName: string;
  unit?: DuelUnmodeledEntry['unit'];
  bd: Sim2dCombatBreakdown | undefined;
  hasT575?: boolean;
  rows: LedgerTableRow[];
  chips: LedgerSummaryChip[];
}): void {
  const { side, badge, rowIndex, uid, unitName, unit, bd, rows, chips } = params;
  const isUrumi = URUMI_IDS.has(uid);
  const isGhulam = GHULAM_IDS.has(uid);
  const isRamSplash = RAM_SPLASH_IDS.has(uid) || (uid === 1258 && (bd?.meleeSplash.hits ?? 0) > 0);
  const isKhmer = KHMER_DOUBLE_CROSSBOW_IDS.has(uid) && ((bd?.secondaryFired ?? 0) > 0 || (bd?.secondaryDirect.hits ?? 0) > 0 || (bd?.secondaryPassThrough.hits ?? 0) > 0);
  const isShu = SHU_ARCHER_IDS.has(uid) && ((bd?.secondaryFired ?? 0) > 0 || (bd?.secondaryDirect.hits ?? 0) > 0);

  if (!isUrumi && !isGhulam && !isRamSplash && !isKhmer && !isShu) return;

  const baseKey = `bd-${side}-${rowIndex}-${uid}`;
  const note = `野战第 ${rowIndex + 1} 行`;

  if (!bd) {
    pushPair(rows, chips, {
      key: `${baseKey}-nodata`, side, sideBadge: badge, kind: 'field', unit, unitTitle: unitName,
      mechLabel: '分项伤害', rowNote: note, contribution: '暂无数据', status: 'no-data', statusLabel: '暂无数据',
    }, 'neutral', false);
    return;
  }

  if (isUrumi) {
    const hasChargeHit = bd.chargePrimary.hits > 0;
    pushPair(rows, chips, {
      key: `${baseKey}-chg-pri`, side, sideBadge: badge, kind: 'field', unit, unitTitle: unitName,
      mechLabel: '蓄力主击', rowNote: note,
      contribution: `${fmtInt(bd.chargePrimary.hits)} 次 · 实扣 ${fmtNum(bd.chargePrimary.damage)} 点`,
      status: hasChargeHit ? 'triggered' : 'idle', statusLabel: hasChargeHit ? '已触发' : '已启用 · 本局未触发', mechId: 'charge-attack',
    }, 'warn', hasChargeHit);
    const hasBlast = bd.chargeBlast.hits > 0;
    pushPair(rows, chips, {
      key: `${baseKey}-chg-blast`, side, sideBadge: badge, kind: 'field', unit, unitTitle: unitName,
      mechLabel: '蓄力溅射', rowNote: note,
      contribution: `${fmtInt(bd.chargeBlast.hits)} 次 · ${fmtNum(bd.chargeBlast.damage)} 点`,
      status: hasBlast ? 'triggered' : 'idle', statusLabel: hasBlast ? '已触发' : '已启用 · 本局未触发', mechId: 'charge-attack',
    }, 'warn', hasBlast);
  }

  if (isGhulam) {
    pushPair(rows, chips, {
      key: `${baseKey}-ghu-pri`, side, sideBadge: badge, kind: 'field', unit, unitTitle: unitName,
      mechLabel: '主击', rowNote: note,
      contribution: `${fmtInt(bd.primaryDirect.hits)} 次 · ${fmtNum(bd.primaryDirect.damage)} 点`,
      status: bd.primaryDirect.hits > 0 ? 'triggered' : 'idle', statusLabel: bd.primaryDirect.hits > 0 ? '已触发' : '已启用 · 本局未触发',
    }, 'good', bd.primaryDirect.hits > 0);
    const ptActive = bd.meleePassThrough.hits > 0;
    pushPair(rows, chips, {
      key: `${baseKey}-ghu-pt`, side, sideBadge: badge, kind: 'field', unit, unitTitle: unitName,
      mechLabel: '直线穿透', rowNote: note,
      contribution: ptActive ? `${fmtInt(bd.meleePassThrough.hits)} 次 · ${fmtNum(bd.meleePassThrough.damage)} 点` : '额外命中 0 次 · 0 点',
      status: ptActive ? 'triggered' : 'idle', statusLabel: ptActive ? '已触发' : '已启用 · 本局未触发', mechId: 'melee-pass-through',
    }, 'warn', ptActive);
  }

  if (isRamSplash) {
    pushPair(rows, chips, {
      key: `${baseKey}-ram-pri`, side, sideBadge: badge, kind: 'field', unit, unitTitle: unitName,
      mechLabel: '主击', rowNote: note,
      contribution: `${fmtInt(bd.primaryDirect.hits)} 次 · ${fmtNum(bd.primaryDirect.damage)} 点`,
      status: bd.primaryDirect.hits > 0 ? 'triggered' : 'idle', statusLabel: bd.primaryDirect.hits > 0 ? '已触发' : '已启用 · 本局未触发',
    }, 'good', bd.primaryDirect.hits > 0);
    const spActive = bd.meleeSplash.hits > 0;
    pushPair(rows, chips, {
      key: `${baseKey}-ram-sp`, side, sideBadge: badge, kind: 'field', unit, unitTitle: unitName,
      mechLabel: '近战溅射', rowNote: note,
      contribution: spActive ? `${fmtInt(bd.meleeSplash.hits)} 次 · ${fmtNum(bd.meleeSplash.damage)} 点` : '额外命中 0 次 · 0 点',
      status: spActive ? 'triggered' : 'idle', statusLabel: spActive ? '已触发' : '已启用 · 本局未触发',
    }, 'warn', spActive);
  }

  if (isKhmer) {
    const priHits = bd.primaryDirect.hits + bd.primaryStray.hits + bd.primaryPassThrough.hits;
    const priDmg = bd.primaryDirect.damage + bd.primaryStray.damage + bd.primaryPassThrough.damage;
    pushPair(rows, chips, {
      key: `${baseKey}-kh-pri`, side, sideBadge: badge, kind: 'field', unit, unitTitle: unitName,
      mechLabel: '主弹', rowNote: note,
      contribution: `${fmtInt(priHits)} 次 · ${fmtNum(priDmg)} 点`,
      status: priHits > 0 ? 'triggered' : 'idle', statusLabel: priHits > 0 ? '已触发' : '已启用 · 本局未触发',
    }, 'good', priHits > 0);
    const sDirActive = bd.secondaryDirect.hits > 0;
    pushPair(rows, chips, {
      key: `${baseKey}-kh-sd`, side, sideBadge: badge, kind: 'field', unit, unitTitle: unitName,
      mechLabel: '双箭弩 · 副弹', rowNote: note,
      contribution: sDirActive ? `${fmtInt(bd.secondaryDirect.hits)} 次 · ${fmtNum(bd.secondaryDirect.damage)} 点` : `发射 ${fmtInt(bd.secondaryFired)} 枚，命中 0 次`,
      status: sDirActive ? 'triggered' : bd.secondaryFired > 0 ? 'triggered-zero' : 'idle',
      statusLabel: sDirActive ? '已触发' : bd.secondaryFired > 0 ? '已触发 · 0 点' : '已启用 · 本局未触发',
      mechId: 'secondary-projectile',
    }, 'warn', sDirActive || bd.secondaryFired > 0);
    const sPtActive = bd.secondaryPassThrough.hits > 0;
    pushPair(rows, chips, {
      key: `${baseKey}-kh-spt`, side, sideBadge: badge, kind: 'field', unit, unitTitle: unitName,
      mechLabel: '双箭弩 · 副弹穿透', rowNote: note,
      contribution: sPtActive ? `${fmtInt(bd.secondaryPassThrough.hits)} 次 · ${fmtNum(bd.secondaryPassThrough.damage)} 点` : '额外命中 0 次 · 0 点',
      status: sPtActive ? 'triggered' : 'idle', statusLabel: sPtActive ? '已触发' : '已启用 · 本局未触发',
      mechId: 'secondary-projectile',
    }, 'warn', sPtActive);
  }

  if (isShu) {
    const priHits = bd.primaryDirect.hits + bd.primaryStray.hits;
    const priDmg = bd.primaryDirect.damage + bd.primaryStray.damage;
    const strayNote = bd.primaryStray.hits > 0 ? `（含偏矢 ${fmtInt(bd.primaryStray.hits)} 次 · ${fmtNum(bd.primaryStray.damage)} 点）` : '';
    pushPair(rows, chips, {
      key: `${baseKey}-shu-pri`, side, sideBadge: badge, kind: 'field', unit, unitTitle: unitName,
      mechLabel: '主弹', rowNote: note,
      contribution: `${fmtInt(priHits)} 次 · ${fmtNum(priDmg)} 点${strayNote}`,
      status: priHits > 0 ? 'triggered' : 'idle', statusLabel: priHits > 0 ? '已触发' : '已启用 · 本局未触发',
    }, 'good', priHits > 0);
    const secHit = bd.secondaryDirect.hits > 0;
    pushPair(rows, chips, {
      key: `${baseKey}-shu-sec`, side, sideBadge: badge, kind: 'field', unit, unitTitle: unitName,
      mechLabel: '弩箭匣', rowNote: note,
      contribution: secHit
        ? `发射 ${fmtInt(bd.secondaryFired)} 枚 · 命中 ${fmtInt(bd.secondaryDirect.hits)} 次 · ${fmtNum(bd.secondaryDirect.damage)} 点`
        : `发射 ${fmtInt(bd.secondaryFired)} 枚，命中 0 次`,
      status: secHit ? 'triggered' : bd.secondaryFired > 0 ? 'triggered-zero' : 'idle',
      statusLabel: secHit ? '已触发' : bd.secondaryFired > 0 ? '已触发 · 0 点' : '已启用 · 本局未触发',
      mechId: 'secondary-projectile',
    }, 'warn', secHit || bd.secondaryFired > 0);
  }
}

export function buildCombatBreakdownAndRamRows(params: {
  readonly simSummary: Sim2dSummary | undefined;
  readonly entries: readonly { side: Sim2dSide; badge: string; unit: DuelUnmodeledEntry['unit']; rowIndex?: number }[];
}): { readonly rows: LedgerTableRow[]; readonly chipsA: LedgerSummaryChip[]; readonly chipsB: LedgerSummaryChip[] } {
  const { simSummary, entries } = params;
  const rows: LedgerTableRow[] = [];
  const chipsA: LedgerSummaryChip[] = [];
  const chipsB: LedgerSummaryChip[] = [];
  if (!simSummary) return { rows, chipsA, chipsB };

  for (const side of ['a', 'b'] as const) {
    const badge = side.toUpperCase();
    const targetChips = side === 'a' ? chipsA : chipsB;
    const sRows = simSummary[side].rows;
    for (let i = 0; i < sRows.length; i++) {
      const r = sRows[i]!;
      const matched = entries.find((e) => e.side === side && (e.rowIndex === i || (e.rowIndex === undefined && e.unit.id === r.uid)));
      appendBreakdownRowsForRow({
        side, badge, rowIndex: i, uid: r.uid, unitName: r.name, unit: matched?.unit, bd: r.combatBreakdown, rows, chips: targetChips,
      });
    }

    for (const g of simSummary[side].garrison ?? []) {
      if (g.sourceType !== 'ram') continue;
      const ejectedText = g.ejected > 0
        ? `已弹出 ${fmtInt(g.ejected)}（存活 ${fmtInt(g.ejectedAlive)} · 阵亡 ${fmtInt(g.lost)}）`
        : '受庇护';
      const statusText = g.shelteredAlive > 0 && g.ejected > 0
        ? `车内存活 ${fmtInt(g.shelteredAlive)} · ${ejectedText}`
        : g.shelteredAlive > 0
          ? `受庇护 ${fmtInt(g.shelteredAlive)} 名`
          : ejectedText;
      pushPair(rows, targetChips, {
        key: `ram-gar-${side}-${g.garrisonGroupIndex}-${g.uid}`,
        side,
        sideBadge: badge,
        kind: 'garrison-side',
        unitTitle: `冲车驻军 · ${g.name}`,
        mechLabel: `原第 ${(g.sourceRowIndex ?? 0) + 1} 行 · ${g.initial} 名`,
        rowNote: '冲车驻军',
        contribution: `${statusText}${g.damageDealt > 0 ? ` · 输出 ${fmtNum(g.damageDealt)} 点` : ''}`,
        status: g.ejected > 0 ? 'triggered' : 'idle',
        statusLabel: g.ejected > 0 ? '已弹出' : '受庇护',
      }, 'link', g.ejected > 0);
    }
  }
  return { rows, chipsA, chipsB };
}
