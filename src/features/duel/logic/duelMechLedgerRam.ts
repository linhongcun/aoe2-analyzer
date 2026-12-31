/**
 * issue 2628：L1 统一机制账本扩展（无条件读取 Sim2dCombatBreakdown 分项与冲车驻军去向行）。
 * 按侧、原行、互斥来源严格去重：已由分项表展开的机制不再在旧 modeled 循环重复列行；
 * 蓄力额外伤害仅作注记不叠加；主弹首中/偏矢/穿透与副弹首中/穿透严格拆分。
 */
import type { DuelUnmodeledInput } from '../../../domain/duelUnmodeled';
import type {
  Sim2dCombatBreakdown,
  Sim2dRowSpecialTelemetry,
  Sim2dSide,
  Sim2dSpecialMechId,
  Sim2dSpecialTelemetry,
  Sim2dSummary,
} from '../../../domain/sim2d/types';
import type { LedgerSummaryChip, LedgerTableRow } from './duelMechLedgerView';
import { computeSecondaryProjectileExtraCount, isSequentialBurstSecondary } from '../../../domain/secondaryProjectileModel';
import { fmtTrim } from '../../../domain/shared/formatNumbers';

const fmtInt = (v: number) => String(Math.max(0, Math.round(v)));
const fmtNum = (v: number) => (Number.isInteger(v) ? String(v) : String(Number(v.toFixed(1))));

const RAM_SPLASH_IDS = new Set([422, 548, 1746]);
const KHMER_DOUBLE_CROSSBOW_IDS = new Set([279, 542, 1120, 1122]);
const SHU_ARCHER_IDS = new Set([4, 24, 492]);
const URUMI_IDS = new Set([1735, 1737]);
const GHULAM_IDS = new Set([1747, 1749]);

const hasKhmerActivity = (bd: Sim2dCombatBreakdown) =>
  bd.secondaryFired > 0 || bd.secondaryDirect.hits > 0 || bd.secondaryPassThrough.hits > 0;
const hasShuActivity = (bd: Sim2dCombatBreakdown) =>
  bd.secondaryFired > 0 || bd.secondaryDirect.hits > 0;

/** 判断某野战行的机制是否已由 Sim2dCombatBreakdown 互斥分项表接管（防止旧行重复列账）。 */
export function isCoveredByCombatBreakdown(
  uid: number,
  mechId: Sim2dSpecialMechId | undefined,
  bd: Sim2dCombatBreakdown | undefined,
): boolean {
  if (!bd || !mechId) return false;
  if (URUMI_IDS.has(uid) && mechId === 'charge-attack') return true;
  if (GHULAM_IDS.has(uid) && mechId === 'melee-pass-through') return true;
  if (KHMER_DOUBLE_CROSSBOW_IDS.has(uid) && mechId === 'secondary-projectile' && hasKhmerActivity(bd)) return true;
  if (SHU_ARCHER_IDS.has(uid) && mechId === 'secondary-projectile' && hasShuActivity(bd)) return true;
  return false;
}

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
  entry?: DuelUnmodeledInput;
  bd: Sim2dCombatBreakdown | undefined;
  rowTel: Sim2dRowSpecialTelemetry | undefined;
  rows: LedgerTableRow[];
  chips: LedgerSummaryChip[];
}): void {
  const { side, badge, rowIndex, uid, unitName, entry, bd, rowTel, rows, chips } = params;
  const unit = entry?.unit;
  const isUrumi = URUMI_IDS.has(uid);
  const isGhulam = GHULAM_IDS.has(uid);
  const isRamSplash = RAM_SPLASH_IDS.has(uid) || (uid === 1258 && (bd?.meleeSplash.hits ?? 0) > 0);
  const isKhmer = KHMER_DOUBLE_CROSSBOW_IDS.has(uid) && Boolean(bd && hasKhmerActivity(bd));
  const isShu = SHU_ARCHER_IDS.has(uid) && Boolean(bd && hasShuActivity(bd));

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

  const extraCount = unit && entry
    ? computeSecondaryProjectileExtraCount(entry.civ, entry.age ?? 4, unit, entry.selectedTechs ?? [])
    : 0;
  const burstMode = Boolean(unit && entry && isSequentialBurstSecondary(unit.id, entry.selectedTechs ?? []));
  const staticCycle = entry?.fighter?.secondaryVolley?.effectiveCycleRof ?? entry?.fighter?.rof ?? unit?.rof ?? 0;
  const volleyPrefix = extraCount > 0
    ? burstMode
      ? `每轮最多依次发射 ${extraCount} 支副箭。`
      : `每轮随主弹齐射 ${extraCount} 枚独立副弹丸，周期仍为 ${fmtTrim(staticCycle, 3)} 秒。`
    : '';

  if (isUrumi) {
    const regularHits = Math.max(0, bd.primaryDirect.hits - bd.chargePrimary.hits);
    const regularDmg = Math.max(0, bd.primaryDirect.damage - bd.chargePrimary.damage);
    if (regularHits > 0) {
      pushPair(rows, chips, {
        key: `${baseKey}-reg-pri`, side, sideBadge: badge, kind: 'field', unit, unitTitle: unitName,
        mechLabel: '常规主击', rowNote: note,
        contribution: `${fmtInt(regularHits)} 次 · ${fmtNum(regularDmg)} 点`,
        status: 'triggered', statusLabel: '已触发',
      }, 'good', true);
    }
    const hasChargeHit = bd.chargePrimary.hits > 0;
    const bonusNote = rowTel && rowTel.chargeBonusDamage > 0
      ? `蓄力理论额外伤注记 ${fmtNum(rowTel.chargeBonusDamage)} 点（含主击增量与溅射，不重复计入总伤）。`
      : undefined;
    pushPair(rows, chips, {
      key: `${baseKey}-chg-pri`, side, sideBadge: badge, kind: 'field', unit, unitTitle: unitName,
      mechLabel: '蓄力主击', rowNote: note,
      contribution: `${fmtInt(bd.chargePrimary.hits)} 次 · 实扣 ${fmtNum(bd.chargePrimary.damage)} 点`,
      ...(bonusNote ? { detail: bonusNote } : {}),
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
      detail: '从主目标向前穿透 1.0 格，按各目标独立计甲后的 50% 结算，至少 1 点；主击被近战盾格挡则不扫廊，副目标逐个接受近战格挡判定，不伤友军。',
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
    pushPair(rows, chips, {
      key: `${baseKey}-kh-pd`, side, sideBadge: badge, kind: 'field', unit, unitTitle: unitName,
      mechLabel: '主弹首中', rowNote: note,
      contribution: `${fmtInt(bd.primaryDirect.hits)} 次 · ${fmtNum(bd.primaryDirect.damage)} 点`,
      status: bd.primaryDirect.hits > 0 ? 'triggered' : 'idle', statusLabel: bd.primaryDirect.hits > 0 ? '已触发' : '已启用 · 本局未触发',
    }, 'good', bd.primaryDirect.hits > 0);
    if (bd.primaryStray.hits > 0) {
      pushPair(rows, chips, {
        key: `${baseKey}-kh-ps`, side, sideBadge: badge, kind: 'field', unit, unitTitle: unitName,
        mechLabel: '主弹偏矢', rowNote: note,
        contribution: `${fmtInt(bd.primaryStray.hits)} 次 · ${fmtNum(bd.primaryStray.damage)} 点`,
        status: 'triggered', statusLabel: '已触发',
      }, 'neutral', true);
    }
    const pPtActive = bd.primaryPassThrough.hits > 0;
    pushPair(rows, chips, {
      key: `${baseKey}-kh-ppt`, side, sideBadge: badge, kind: 'field', unit, unitTitle: unitName,
      mechLabel: '主弹穿透', rowNote: note,
      contribution: pPtActive ? `${fmtInt(bd.primaryPassThrough.hits)} 次 · ${fmtNum(bd.primaryPassThrough.damage)} 点` : '额外命中 0 次 · 0 点',
      status: pPtActive ? 'triggered' : 'idle', statusLabel: pPtActive ? '已触发' : '已启用 · 本局未触发',
    }, 'good', pPtActive);
    const sDirActive = bd.secondaryDirect.hits > 0;
    const perVolleyNote = volleyPrefix;
    pushPair(rows, chips, {
      key: `${baseKey}-kh-sd`, side, sideBadge: badge, kind: 'field', unit, unitTitle: unitName,
      mechLabel: '副弹首中', rowNote: note,
      contribution: sDirActive ? `${fmtInt(bd.secondaryDirect.hits)} 次 · ${fmtNum(bd.secondaryDirect.damage)} 点` : `发射 ${fmtInt(bd.secondaryFired)} 枚，命中 0 次`,
      detail: `${perVolleyNote}本场共发射 ${fmtInt(bd.secondaryFired)} 枚副弹，首中 ${fmtInt(bd.secondaryDirect.hits)} 次（${fmtNum(bd.secondaryDirect.damage)} 点）。`,
      status: sDirActive ? 'triggered' : bd.secondaryFired > 0 ? 'triggered-zero' : 'idle',
      statusLabel: sDirActive ? '已触发' : bd.secondaryFired > 0 ? '已触发 · 零输出' : '已启用 · 本局未触发',
      mechId: 'secondary-projectile',
    }, 'warn', sDirActive || bd.secondaryFired > 0);
    const sPtActive = bd.secondaryPassThrough.hits > 0;
    pushPair(rows, chips, {
      key: `${baseKey}-kh-spt`, side, sideBadge: badge, kind: 'field', unit, unitTitle: unitName,
      mechLabel: '副弹穿透', rowNote: note,
      contribution: sPtActive ? `${fmtInt(bd.secondaryPassThrough.hits)} 次 · ${fmtNum(bd.secondaryPassThrough.damage)} 点` : '额外命中 0 次 · 0 点',
      status: sPtActive ? 'triggered' : 'idle', statusLabel: sPtActive ? '已触发' : '已启用 · 本局未触发',
      mechId: 'secondary-projectile',
    }, 'warn', sPtActive);
  }

  if (isShu) {
    pushPair(rows, chips, {
      key: `${baseKey}-shu-pd`, side, sideBadge: badge, kind: 'field', unit, unitTitle: unitName,
      mechLabel: '主弹首中', rowNote: note,
      contribution: `${fmtInt(bd.primaryDirect.hits)} 次 · ${fmtNum(bd.primaryDirect.damage)} 点`,
      status: bd.primaryDirect.hits > 0 ? 'triggered' : 'idle', statusLabel: bd.primaryDirect.hits > 0 ? '已触发' : '已启用 · 本局未触发',
    }, 'good', bd.primaryDirect.hits > 0);
    if (bd.primaryStray.hits > 0) {
      pushPair(rows, chips, {
        key: `${baseKey}-shu-ps`, side, sideBadge: badge, kind: 'field', unit, unitTitle: unitName,
        mechLabel: '主弹偏矢', rowNote: note,
        contribution: `${fmtInt(bd.primaryStray.hits)} 次 · ${fmtNum(bd.primaryStray.damage)} 点`,
        status: 'triggered', statusLabel: '已触发',
      }, 'neutral', true);
    }
    const secHit = bd.secondaryDirect.hits > 0;
    const perVolleyNote = volleyPrefix;
    pushPair(rows, chips, {
      key: `${baseKey}-shu-sec`, side, sideBadge: badge, kind: 'field', unit, unitTitle: unitName,
      mechLabel: '副弹首中', rowNote: note,
      contribution: secHit
        ? `发射 ${fmtInt(bd.secondaryFired)} 枚 · 命中 ${fmtInt(bd.secondaryDirect.hits)} 次 · ${fmtNum(bd.secondaryDirect.damage)} 点`
        : `发射 ${fmtInt(bd.secondaryFired)} 枚，命中 0 次`,
      detail: `${perVolleyNote}在 2D 空间按独立精度与散布判定命中；本场共发射 ${fmtInt(bd.secondaryFired)} 枚，命中 ${fmtInt(bd.secondaryDirect.hits)} 次（${fmtNum(bd.secondaryDirect.damage)} 点）。`,
      status: secHit ? 'triggered' : bd.secondaryFired > 0 ? 'triggered-zero' : 'idle',
      statusLabel: secHit ? '已触发' : bd.secondaryFired > 0 ? '已触发 · 零输出' : '已启用 · 本局未触发',
      mechId: 'secondary-projectile',
    }, 'warn', secHit || bd.secondaryFired > 0);
  }
}

export function buildCombatBreakdownAndRamRows(params: {
  readonly simSummary: Sim2dSummary | undefined;
  readonly specialTelemetry?: Sim2dSpecialTelemetry;
  readonly entries: readonly DuelUnmodeledInput[];
}): { readonly rows: LedgerTableRow[]; readonly chipsA: LedgerSummaryChip[]; readonly chipsB: LedgerSummaryChip[] } {
  const { simSummary, specialTelemetry, entries } = params;
  const rows: LedgerTableRow[] = [];
  const chipsA: LedgerSummaryChip[] = [];
  const chipsB: LedgerSummaryChip[] = [];
  if (!simSummary) return { rows, chipsA, chipsB };

  for (const side of ['a', 'b'] as const) {
    const badge = side.toUpperCase();
    const targetChips = side === 'a' ? chipsA : chipsB;
    const sRows = simSummary[side].rows;
    const telRows = specialTelemetry?.[side].rows;
    for (let i = 0; i < sRows.length; i++) {
      const r = sRows[i]!;
      const matched = entries.find((e) => e.side === side && (e.rowIndex === i || (e.rowIndex === undefined && e.unit.id === r.uid)));
      appendBreakdownRowsForRow({
        side,
        badge,
        rowIndex: i,
        uid: r.uid,
        unitName: r.name,
        entry: matched,
        bd: r.combatBreakdown,
        rowTel: telRows?.[i],
        rows,
        chips: targetChips,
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
