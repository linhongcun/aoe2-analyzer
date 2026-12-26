/**
 * issue 2586：20 项二期特色机制贡献账本视图模型（零 React / 零 DOM / 零静态 CORE）。
 * 严守 issue 2580 冻结口径：46 侧级标量五类分账（仅 31 累计类允许求非野战正差额），
 * 严禁复用缺行回退，支持纯驻军独立侧级明细行、无数据阻断与 5 态分流。
 */
import { civByEn } from '../../../data';
import {
  collectDuelUnmodeled,
  partitionDuelSpecialMechanisms,
  type DuelUnmodeledEntry,
  type DuelUnmodeledInput,
} from '../../../domain/duelUnmodeled';
import type {
  Sim2dRowSpecialTelemetry,
  Sim2dSide,
  Sim2dSideSpecialTelemetry,
  Sim2dSpecialMechId,
  Sim2dSpecialTelemetry,
  Sim2dSummary,
} from '../../../domain/sim2d/types';
import type { Unit } from '../../../domain/types';
import { buildCombatBreakdownAndRamRows, isCoveredByCombatBreakdown } from './duelMechLedgerRam';
import { buildModeledMechanismView, collectUniqueHeroLimitNotices, modeledBasePillLabel, type UniqueHeroLimitNotice } from './duelModeledCopy';
import type { DuelEngineKind } from './sim2dAdapter';

const EPS = 1e-6;
const fmtInt = (v: number) => String(Math.max(0, Math.round(v)));
const fmtNum = (v: number) => (Number.isInteger(v) ? String(v) : String(Number(v.toFixed(1))));
const fmtSec = (v: number) => String(Number(v.toFixed(1)));

export const NON_FIELD_CUMULATIVE_LABEL = '非野战来源合计（防御建筑 + 弹出驻军）';

export const LEDGER_CUMULATIVE_KEYS = [
  'chargeHits', 'chargeBonusDamage', 'chargeBlastHits', 'chargeBlastDamage',
  'meleePassThroughHits', 'meleePassThroughDamage',
  'dismountCount', 'dismountDamage', 'regenHealed', 'totalKillStacksGained',
  'secondaryFired', 'secondaryHits', 'secondaryDamage', 'secondaryPassThroughHits', 'secondaryPassThroughDamage',
  'shieldBlocks', 'shieldBlockedDamage', 'hussiteMitigated', 'auraHealed',
  'meleeShieldBlocks', 'meleeShieldBlockedDamage', 'meleeReflectionHits', 'meleeReflectionDamage',
  'bleedTriggers', 'bleedDamage', 'poisonTriggers', 'poisonDamage', 'slowTriggers', 'atkSpeedTriggers',
  'damagedBonusDamage', 'hamaskBonusDamage', 'deathHealZones', 'deathHealHealed',
  'lowHpTransformUnits', 'lowHpRevertCount', 'rangedChargeShots', 'rangedChargeDamage', 'rangedChargeSlows',
] as const satisfies readonly (keyof Sim2dRowSpecialTelemetry)[];

export const LEDGER_PEAK_KEYS = [
  'maxArmorStrippedBySelf', 'maxArmorStrippedReceived', 'maxKillStacks', 'auraPeakCovered',
  'formationPeakValue', 'formationPeakHpBonus', 'formationPeakAllies',
  'atkSpeedPeakStacks', 'atkSpeedMinRof', 'damagedBonusMaxAtk', 'hamaskBonusMaxAtk',
] as const satisfies readonly (keyof Sim2dRowSpecialTelemetry)[];

export const LEDGER_UNIQUE_KEYS = ['slowUniqueTargets'] as const satisfies readonly (keyof Sim2dRowSpecialTelemetry)[];
export const LEDGER_INSTANT_KEYS = ['auraCoveredNow', 'auraSourceState'] as const satisfies readonly (keyof Sim2dSideSpecialTelemetry)[];
export const LEDGER_NULLABLE_TIME_KEYS = ['auraLostAt'] as const satisfies readonly (keyof Sim2dRowSpecialTelemetry)[];

export type LedgerRowStatus = 'triggered' | 'triggered-zero' | 'idle' | 'unmodeled' | 'fallback-no-data' | 'no-data';

export interface LedgerSummaryChip {
  readonly key: string;
  readonly side: Sim2dSide;
  readonly label: string;
  readonly tone: 'good' | 'warn' | 'link' | 'neutral';
  readonly unitId?: number;
  readonly mechId?: Sim2dSpecialMechId;
  readonly active: boolean;
}

export interface LedgerTableRow {
  readonly key: string;
  readonly side: Sim2dSide;
  readonly sideBadge: string;
  readonly kind: 'field' | 'garrison-side' | 'non-field-delta';
  readonly unit?: Unit;
  readonly unitTitle: string;
  readonly mechLabel: string;
  readonly rowNote: string;
  readonly contribution: string;
  readonly detail?: string;
  readonly status: LedgerRowStatus;
  readonly statusLabel: string;
  readonly mechId?: Sim2dSpecialMechId;
}

export interface DuelMechLedgerModel {
  readonly hasContent: boolean;
  readonly isFallback: boolean;
  readonly hasAnyInactive: boolean;
  readonly chipsA: readonly LedgerSummaryChip[];
  readonly chipsB: readonly LedgerSummaryChip[];
  readonly tableRows: readonly LedgerTableRow[];
  readonly heroNotices: readonly UniqueHeroLimitNotice[];
  readonly modeledEntries: readonly DuelUnmodeledEntry[];
  readonly fallbackNotice?: string;
}

export interface LedgerGarrisonEntry {
  readonly side: Sim2dSide;
  readonly name: string;
  readonly unit?: Unit;
  readonly count: number;
  readonly ejected: number;
  readonly buildingIndex?: number;
  readonly placementLabel?: string;
  readonly mechs?: readonly { readonly mechId: Sim2dSpecialMechId; readonly label: string; readonly techId?: number }[];
}

/** 严禁复用缺行回退：越界或缺失一律返回 undefined。 */
export function resolveStrictRowTelemetry(
  sideTel: Sim2dSideSpecialTelemetry | undefined,
  rowIndex: number | undefined,
): Sim2dRowSpecialTelemetry | undefined {
  if (!sideTel || rowIndex === undefined || !Number.isInteger(rowIndex) || rowIndex < 0 || rowIndex >= sideTel.rows.length) {
    return undefined;
  }
  return sideTel.rows[rowIndex];
}

const CUMULATIVE_LABELS: Readonly<Record<(typeof LEDGER_CUMULATIVE_KEYS)[number], { mech: string; unit: string }>> = {
  chargeHits: { mech: '蓄力重击次数', unit: '次' },
  chargeBonusDamage: { mech: '蓄力额外伤害', unit: '点' },
  chargeBlastHits: { mech: '蓄力溅射命中', unit: '次' },
  chargeBlastDamage: { mech: '蓄力溅射伤害', unit: '点' },
  meleePassThroughHits: { mech: '近战穿透命中', unit: '次' },
  meleePassThroughDamage: { mech: '近战穿透伤害', unit: '点' },
  dismountCount: { mech: '下马续战次数', unit: '次' },
  dismountDamage: { mech: '下马续战伤害', unit: '点' },
  regenHealed: { mech: '战斗回复生命', unit: '点' },
  totalKillStacksGained: { mech: '击杀成长累计层数', unit: '层' },
  secondaryFired: { mech: '副弹丸发射', unit: '枚' },
  secondaryHits: { mech: '副弹丸命中', unit: '发' },
  secondaryDamage: { mech: '副弹丸伤害', unit: '点' },
  secondaryPassThroughHits: { mech: '副弹穿透命中', unit: '次' },
  secondaryPassThroughDamage: { mech: '副弹穿透伤害', unit: '点' },
  shieldBlocks: { mech: '闪避盾拦截弹道', unit: '发' },
  shieldBlockedDamage: { mech: '闪避盾吸收伤害', unit: '点' },
  hussiteMitigated: { mech: '胡斯战车减伤', unit: '点' },
  auraHealed: { mech: '光环累计回复', unit: '点' },
  meleeShieldBlocks: { mech: '近战盾格挡', unit: '次' },
  meleeShieldBlockedDamage: { mech: '近战盾抵消伤害', unit: '点' },
  meleeReflectionHits: { mech: '近战反伤次数', unit: '次' },
  meleeReflectionDamage: { mech: '近战反伤真伤', unit: '点' },
  bleedTriggers: { mech: '流血触发', unit: '次' },
  bleedDamage: { mech: '流血持续伤害', unit: '点' },
  poisonTriggers: { mech: '箭毒触发', unit: '次' },
  poisonDamage: { mech: '箭毒持续伤害', unit: '点' },
  slowTriggers: { mech: '减速触发', unit: '次' },
  atkSpeedTriggers: { mech: '攻速叠加触发', unit: '次' },
  damagedBonusDamage: { mech: '伤员增伤', unit: '点' },
  hamaskBonusDamage: { mech: '失血加攻增伤', unit: '点' },
  deathHealZones: { mech: '阵亡回血区域', unit: '次' },
  deathHealHealed: { mech: '阵亡回血量', unit: '点' },
  lowHpTransformUnits: { mech: '低血变身人数', unit: '名' },
  lowHpRevertCount: { mech: '低血变身恢复', unit: '次' },
  rangedChargeShots: { mech: '充能远程射击', unit: '发' },
  rangedChargeDamage: { mech: '充能远程伤害', unit: '点' },
  rangedChargeSlows: { mech: '充能远程减速', unit: '次' },
};

function statusLabelOf(status: LedgerRowStatus): string {
  if (status === 'triggered') return '已触发';
  if (status === 'triggered-zero') return '已触发 · 零输出';
  if (status === 'idle') return '已启用 · 本局未触发';
  if (status === 'unmodeled') return '未计入';
  if (status === 'fallback-no-data') return '回落无数据';
  return '无数据';
}

function isTriggeredZeroOutput(mechId: Sim2dSpecialMechId | undefined, tel: Sim2dRowSpecialTelemetry | Sim2dSideSpecialTelemetry | undefined, techId?: number): boolean {
  if (!tel) return false;
  if (mechId === 'charge-attack') return Math.round(tel.chargeHits) > 0 && tel.chargeBonusDamage <= EPS;
  if (mechId === 'dismount') return Math.round(tel.dismountCount) > 0 && tel.dismountDamage <= EPS;
  if (mechId === 'dodge-shield') return Math.round(tel.shieldBlocks) > 0 && tel.shieldBlockedDamage <= EPS;
  if (mechId === 'melee-shield') return Math.round(tel.meleeShieldBlocks) > 0 && tel.meleeShieldBlockedDamage <= EPS;
  if (mechId === 'melee-reflection') return Math.round(tel.meleeReflectionHits) > 0 && tel.meleeReflectionDamage <= EPS;
  if (mechId === 'secondary-projectile') return Math.round(tel.secondaryHits) > 0 && tel.secondaryDamage <= EPS && tel.secondaryPassThroughDamage <= EPS;
  if (mechId === 'melee-pass-through') return Math.round(tel.meleePassThroughHits) > 0 && tel.meleePassThroughDamage <= EPS;
  if (mechId === 'on-hit-dot') return techId ? Math.round(tel.poisonTriggers) > 0 && tel.poisonDamage <= EPS : Math.round(tel.bleedTriggers) > 0 && tel.bleedDamage <= EPS;
  if (mechId === 'ranged-charge') return Math.round(tel.rangedChargeShots) > 0 && tel.rangedChargeDamage <= EPS;
  if (mechId === 'death-heal') return Math.round(tel.deathHealZones) > 0 && tel.deathHealHealed <= EPS;
  return false;
}

function mechActiveFromTel(mechId: Sim2dSpecialMechId | undefined, tel: Sim2dRowSpecialTelemetry | Sim2dSideSpecialTelemetry, techId?: number): boolean {
  if (mechId === 'unit-aura') return Math.round(tel.auraPeakCovered) > 0;
  if (mechId === 'formation-aura') return tel.formationPeakValue > EPS;
  if (mechId === 'charge-attack') return Math.round(tel.chargeHits) > 0;
  if (mechId === 'dismount') return Math.round(tel.dismountCount) > 0;
  if (mechId === 'regen') return tel.regenHealed > EPS;
  if (mechId === 'dodge-shield') return Math.round(tel.shieldBlocks) > 0;
  if (mechId === 'melee-shield') return Math.round(tel.meleeShieldBlocks) > 0;
  if (mechId === 'hussite-cover') return tel.hussiteMitigated > EPS;
  if (mechId === 'secondary-projectile') return Math.round(tel.secondaryHits) > 0 || Math.round(tel.secondaryPassThroughHits) > 0;
  if (mechId === 'melee-pass-through') return Math.round(tel.meleePassThroughHits) > 0;
  if (mechId === 'armor-strip') return Math.round(tel.maxArmorStrippedBySelf) > 0;
  if (mechId === 'melee-reflection') return Math.round(tel.meleeReflectionHits) > 0;
  if (mechId === 'kill-scaling') return Math.round(tel.totalKillStacksGained) > 0 || Math.round(tel.maxKillStacks) > 0;
  if (mechId === 'on-hit-dot') return techId ? Math.round(tel.poisonTriggers) > 0 : Math.round(tel.bleedTriggers) > 0;
  if (mechId === 'on-hit-slow') return Math.round(tel.slowTriggers) > 0;
  if (mechId === 'on-hit-attack-speed') return Math.round(tel.atkSpeedTriggers) > 0 && Math.round(tel.atkSpeedPeakStacks) > 0;
  if (mechId === 'damaged-bonus') return techId === 1484 ? Math.round(tel.hamaskBonusMaxAtk) > 0 : Math.round(tel.damagedBonusMaxAtk) > 0;
  if (mechId === 'death-heal') return Math.round(tel.deathHealZones) > 0;
  if (mechId === 'low-hp-transform') return Math.round(tel.lowHpTransformUnits) > 0;
  if (mechId === 'ranged-charge') return Math.round(tel.rangedChargeShots) > 0;
  return false;
}

function summarizeContribution(
  mechId: Sim2dSpecialMechId | undefined,
  unit: Unit,
  tel: Sim2dRowSpecialTelemetry | Sim2dSideSpecialTelemetry | undefined,
  active: boolean,
  rowShots?: { shotsFired: number; shotsHit: number },
  techId?: number,
  auraSourceState?: 0 | 1 | 2,
): string {
  if (!tel) return '无数据';
  if (mechId === 'unit-aura') {
    const peak = Math.round(tel.auraPeakCovered);
    const healed = tel.auraHealed > EPS ? ` · 回复 ${fmtNum(tel.auraHealed)} 点` : '';
    const lost = tel.auraLostAt != null ? ` · ${fmtSec(tel.auraLostAt)} 秒撤销` : '';
    const dead = auraSourceState === 2 ? ' · 光环源已全灭' : '';
    return active ? `覆盖峰值 ${peak} 名${healed}${lost}${dead}` : `覆盖 0 名${dead}`;
  }
  if (mechId === 'formation-aura') {
    if (techId === 1070) return active ? `生命 +${fmtNum(tel.formationPeakValue)}%（+${fmtInt(tel.formationPeakHpBonus)} 点）` : '+0% 生命';
    if (techId === 1464) return active ? `双防 +${fmtInt(tel.formationPeakValue)}/+${fmtInt(tel.formationPeakValue)}` : '+0/+0 护甲';
    return active ? `加攻 +${fmtInt(tel.formationPeakValue)}` : '+0 攻击';
  }
  if (mechId === 'charge-attack') return `${fmtInt(tel.chargeHits)} 次 · 额外伤 ${fmtNum(tel.chargeBonusDamage)} 点`;
  if (mechId === 'dismount') return `${fmtInt(tel.dismountCount)} 次 · 续战伤 ${fmtNum(tel.dismountDamage)} 点`;
  if (mechId === 'regen') return `回复 ${fmtNum(tel.regenHealed)} 点`;
  if (mechId === 'dodge-shield') return `拦截 ${fmtInt(tel.shieldBlocks)} 发 · 吸收 ${fmtNum(tel.shieldBlockedDamage)} 点`;
  if (mechId === 'melee-shield') return `格挡 ${fmtInt(tel.meleeShieldBlocks)} 次 · 抵消 ${fmtNum(tel.meleeShieldBlockedDamage)} 点`;
  if (mechId === 'hussite-cover') return `减伤 ${fmtNum(tel.hussiteMitigated)} 点`;
  if (mechId === 'secondary-projectile') return `命中 ${fmtInt(tel.secondaryHits + tel.secondaryPassThroughHits)} 发 · 伤 ${fmtNum(tel.secondaryDamage + tel.secondaryPassThroughDamage)} 点`;
  if (mechId === 'melee-pass-through') return active ? `${fmtInt(tel.meleePassThroughHits)} 次 · ${fmtNum(tel.meleePassThroughDamage)} 点` : '额外命中 0 次 · 0 点';
  if (mechId === 'armor-strip') return `削甲峰值 -${fmtInt(tel.maxArmorStrippedBySelf)}`;
  if (mechId === 'melee-reflection') return `${fmtInt(tel.meleeReflectionHits)} 次 · 反伤 ${fmtNum(tel.meleeReflectionDamage)} 点`;
  if (mechId === 'kill-scaling') return `峰值 +${fmtInt(tel.maxKillStacks)} 层 · 累计 ${fmtInt(tel.totalKillStacksGained)} 层`;
  if (mechId === 'on-hit-dot') {
    if (techId) return `${fmtInt(tel.poisonTriggers)} 次 · 箭毒 ${fmtNum(tel.poisonDamage)} 点`;
    return `${fmtInt(tel.bleedTriggers)} 次 · 流血 ${fmtNum(tel.bleedDamage)} 点`;
  }
  if (mechId === 'on-hit-slow') return `${fmtInt(tel.slowTriggers)} 次 · ${fmtInt(tel.slowUniqueTargets)} 名目标`;
  if (mechId === 'on-hit-attack-speed') {
    const rof = tel.atkSpeedMinRof > 0 ? `（最短 ${tel.atkSpeedMinRof.toFixed(1)}s）` : '';
    return `${fmtInt(tel.atkSpeedTriggers)} 次 · 峰值 ${fmtInt(tel.atkSpeedPeakStacks)} 层${rof}`;
  }
  if (mechId === 'damaged-bonus') {
    if (techId === 1484) return `峰值 +${fmtInt(tel.hamaskBonusMaxAtk)} 攻 · 增伤 ${fmtNum(tel.hamaskBonusDamage)} 点`;
    return `峰值 +${fmtInt(tel.damagedBonusMaxAtk)} 攻 · 增伤 ${fmtNum(tel.damagedBonusDamage)} 点`;
  }
  if (mechId === 'death-heal') return `${fmtInt(tel.deathHealZones)} 处 · 回复 ${fmtNum(tel.deathHealHealed)} 点`;
  if (mechId === 'low-hp-transform') return `变身 ${fmtInt(tel.lowHpTransformUnits)} 名 · 恢复 ${fmtInt(tel.lowHpRevertCount)} 次`;
  if (mechId === 'ranged-charge') {
    const slowPart = tel.rangedChargeSlows > 0 ? ` · 减速 ${fmtInt(tel.rangedChargeSlows)} 次` : '';
    return `${fmtInt(tel.rangedChargeShots)} 发 · 伤 ${fmtNum(tel.rangedChargeDamage)} 点${slowPart}`;
  }
  if (mechId === 'projectile-guidance') {
    if (rowShots) return `发射 ${fmtInt(rowShots.shotsFired)} 发 · 命中 ${fmtInt(rowShots.shotsHit)} 发`;
    return `${unit.zh} 追踪提速生效`;
  }
  return active ? '已触发' : '0';
}

function buildNonFieldDeltaRows(
  side: Sim2dSide,
  sideTel: Sim2dSideSpecialTelemetry | undefined,
  hasMissingFieldRowTel: boolean,
): LedgerTableRow[] {
  if (!sideTel || hasMissingFieldRowTel) return [];
  const rows: LedgerTableRow[] = [];
  const sideBadge = side.toUpperCase();
  for (const key of LEDGER_CUMULATIVE_KEYS) {
    const sideVal = sideTel[key];
    if (!(sideVal > EPS)) continue;
    let fieldSum = 0;
    for (let i = 0; i < sideTel.rows.length; i++) {
      fieldSum += sideTel.rows[i]![key];
    }
    const diff = sideVal - fieldSum;
    if (diff > EPS) {
      const meta = CUMULATIVE_LABELS[key];
      rows.push({
        key: `${side}-delta-${key}`,
        side,
        sideBadge,
        kind: 'non-field-delta',
        unitTitle: NON_FIELD_CUMULATIVE_LABEL,
        mechLabel: meta.mech,
        rowNote: '累计差额（不可拆源）',
        contribution: `${fmtNum(diff)} ${meta.unit}`,
        status: 'triggered',
        statusLabel: statusLabelOf('triggered'),
      });
    }
  }
  return rows;
}

function buildGarrisonSideRows(
  side: Sim2dSide,
  sideTel: Sim2dSideSpecialTelemetry | undefined,
  simSummary: Sim2dSummary | undefined,
  garrisonEntries: readonly LedgerGarrisonEntry[],
  fieldMechsOnSide: ReadonlySet<Sim2dSpecialMechId>,
): { rows: LedgerTableRow[]; chips: LedgerSummaryChip[] } {
  const rows: LedgerTableRow[] = [];
  const chips: LedgerSummaryChip[] = [];
  if (!sideTel) return { rows, chips };
  const sideBadge = side.toUpperCase();
  const sideGarrisons = garrisonEntries.filter((g) => g.side === side);
  const bldGarrisons = simSummary?.[side].garrison ?? [];
  const hasFieldRows = (simSummary?.[side].rows.length ?? 0) > 0;
  const sideGarrisonLabel = sideGarrisons.length
    ? sideGarrisons.map((g) => `${g.name}×${g.count}`).join('、')
    : bldGarrisons.map((g) => `${g.name}×${g.initial}`).join('、');

  if (!sideGarrisonLabel) return { rows, chips };

  // 未弹出驻军（ejected === 0）绝不借用野战遥测；同机制野战与弹出驻军共存时标注全侧粒度
  const handledMechs = new Set<Sim2dSpecialMechId>();
  const emittedSideMechs = new Set<Sim2dSpecialMechId>();
  const pushSideMech = (gKey: string, unitName: string, unit: Unit | undefined, mechId: Sim2dSpecialMechId, mechLabel: string, contribution: string, status: LedgerRowStatus, ejected: number, prefix: string, sharedWithField = false, duplicateOfFirst = false) => {
    const note = ejected <= 0 ? `${prefix} · 庇护休眠（未弹出）` : duplicateOfFirst ? `${prefix} · 已弹出（全侧合计见首行，不可拆）` : sharedWithField ? `${prefix} · 全侧粒度（含野战与弹出驻军）` : `${prefix} · 侧级实算（已弹出）`;
    const key = `${side}-gar-${gKey}-${mechId}-${unitName}`;
    rows.push({ key, side, sideBadge, kind: 'garrison-side', ...(unit ? { unit } : {}), unitTitle: unitName, mechLabel, rowNote: note, contribution, status, statusLabel: statusLabelOf(status), mechId });
    if ((status === 'triggered' || status === 'triggered-zero') && !duplicateOfFirst) {
      chips.push({ key: `${key}-chip`, side, label: `${mechLabel}：${contribution}`, tone: mechId === 'unit-aura' ? 'good' : 'link', mechId, active: true });
    }
    handledMechs.add(mechId);
  };

  for (let gIdx = 0; gIdx < sideGarrisons.length; gIdx++) {
    const g = sideGarrisons[gIdx]!;
    const gSum = g.buildingIndex !== undefined
      ? bldGarrisons.find((bg) => bg.buildingIndex === g.buildingIndex && (g.unit ? bg.uid === g.unit.id : bg.name === g.name))
      : bldGarrisons.find((bg) => (g.unit ? bg.uid === g.unit.id : bg.name === g.name));
    const ejected = gSum?.ejected ?? g.ejected;
    const gKey = g.buildingIndex !== undefined ? `b${g.buildingIndex}-${gIdx}` : `i${gIdx}`;
    const prefix = g.placementLabel ? `驻军（${g.placementLabel}）` : '驻军';
    for (const m of g.mechs ?? []) {
      const shared = hasFieldRows && fieldMechsOnSide.has(m.mechId);
      if (ejected <= 0) {
        pushSideMech(gKey, g.name, g.unit, m.mechId, m.label, '未弹出（庇护休眠）', 'idle', 0, prefix, false);
        continue;
      }
      if (emittedSideMechs.has(m.mechId)) {
        const active = mechActiveFromTel(m.mechId, sideTel, m.techId);
        const zeroOut = active && isTriggeredZeroOutput(m.mechId, sideTel, m.techId);
        pushSideMech(gKey, g.name, g.unit, m.mechId, m.label, '见上方同机制全侧合计', active ? (zeroOut ? 'triggered-zero' : 'triggered') : 'idle', ejected, prefix, shared, true);
        continue;
      }
      emittedSideMechs.add(m.mechId);
      if (m.mechId === 'unit-aura') {
        const peak = Math.round(sideTel.auraPeakCovered), active = peak > 0;
        const lost = sideTel.auraLostAt != null ? ` · ${fmtSec(sideTel.auraLostAt)} 秒撤销` : '';
        const dead = sideTel.auraSourceState === 2 ? ' · 光环源已全灭' : '';
        const healed = sideTel.auraHealed > EPS ? ` · 回复 ${fmtNum(sideTel.auraHealed)} 点` : '';
        pushSideMech(gKey, g.name, g.unit, 'unit-aura', m.label, `${active ? `最高覆盖 ${peak} 名${healed}` : '覆盖 0 名'}${lost}${dead}`, active ? 'triggered' : 'idle', ejected, prefix, shared);
      } else if (m.mechId === 'kill-scaling') {
        const peak = Math.round(sideTel.maxKillStacks), total = Math.round(sideTel.totalKillStacksGained), active = total > 0 || peak > 0;
        pushSideMech(gKey, g.name, g.unit, 'kill-scaling', m.label, shared ? `全侧峰值 +${peak} 层（不可拆）` : `峰值 +${peak} 层 · 累计 ${total} 层`, active ? 'triggered' : 'idle', ejected, prefix, shared);
      } else if (m.mechId === 'formation-aura') {
        const active = sideTel.formationPeakValue > EPS;
        pushSideMech(gKey, g.name, g.unit, 'formation-aura', m.label, active ? `全侧峰值 +${fmtNum(sideTel.formationPeakValue)}` : '0', active ? 'triggered' : 'idle', ejected, prefix, shared);
      } else {
        const active = mechActiveFromTel(m.mechId, sideTel, m.techId);
        const zeroOut = active && isTriggeredZeroOutput(m.mechId, sideTel, m.techId);
        const baseContrib = g.unit ? summarizeContribution(m.mechId, g.unit, sideTel, active, undefined, m.techId, sideTel.auraSourceState) : '驻军侧级实算';
        pushSideMech(gKey, g.name, g.unit, m.mechId, m.label, shared ? `全侧 ${baseContrib}（不可拆）` : baseContrib, active ? (zeroOut ? 'triggered-zero' : 'triggered') : 'idle', ejected, prefix, shared);
      }
    }
  }

  if (!hasFieldRows) {
    const totEj = bldGarrisons.reduce((s, x) => s + x.ejected, 0);
    if (!handledMechs.has('unit-aura') && (sideTel.auraPeakCovered > 0 || sideTel.auraSourceState === 2)) {
      const lost = sideTel.auraLostAt != null ? ` · ${fmtSec(sideTel.auraLostAt)} 秒撤销` : '';
      const dead = sideTel.auraSourceState === 2 ? ' · 光环源已全灭' : '';
      const active = sideTel.auraPeakCovered > 0;
      pushSideMech('fb', sideGarrisonLabel, undefined, 'unit-aura', '友军光环', `${active ? `最高覆盖 ${Math.round(sideTel.auraPeakCovered)} 名` : '覆盖 0 名'}${lost}${dead}`, active ? 'triggered' : 'idle', totEj, '驻军');
    }
    if (!handledMechs.has('kill-scaling') && (sideTel.maxKillStacks > 0 || sideTel.totalKillStacksGained > 0)) {
      pushSideMech('fb', sideGarrisonLabel, undefined, 'kill-scaling', '击杀成长', `峰值 +${Math.round(sideTel.maxKillStacks)} 层 · 累计 ${Math.round(sideTel.totalKillStacksGained)} 层`, 'triggered', totEj, '驻军');
    }
  }
  return { rows, chips };
}

function buildArmorStripReceivedRows(
  side: Sim2dSide,
  sideTel: Sim2dSideSpecialTelemetry | undefined,
  simSummary: Sim2dSummary | undefined,
  entries: readonly DuelUnmodeledInput[],
): { rows: LedgerTableRow[]; chips: LedgerSummaryChip[] } {
  const rows: LedgerTableRow[] = [];
  const chips: LedgerSummaryChip[] = [];
  if (!sideTel || !(sideTel.maxArmorStrippedReceived > 0)) return { rows, chips };
  const sideBadge = side.toUpperCase();
  const sideEntries = entries.filter((e) => e.side === side);
  let matchedRow = false;
  for (let i = 0; i < sideTel.rows.length; i++) {
    const rt = sideTel.rows[i]!;
    if (!(rt.maxArmorStrippedReceived > 0)) continue;
    matchedRow = true;
    const entry = sideEntries.find((e) => e.rowIndex === i);
    const civZh = entry ? (civByEn(entry.civ)?.zh ?? entry.civ) : sideBadge;
    const unitTitle = entry ? `${civZh} · ${entry.unit.zh}` : (simSummary?.[side].rows[i]?.name ?? `${sideBadge} 第 ${i + 1} 行`);
    const peak = Math.round(rt.maxArmorStrippedReceived);
    const key = `${side}-armor-recv-${i}`;
    rows.push({
      key, side, sideBadge, kind: 'field', ...(entry ? { unit: entry.unit } : {}),
      unitTitle, mechLabel: '承受撕裂护甲', rowNote: `野战第 ${i + 1} 行（受削甲）`,
      contribution: `承受削甲峰值 -${peak}`, status: 'triggered', statusLabel: statusLabelOf('triggered'), mechId: 'armor-strip',
    });
    chips.push({ key: `${key}-chip`, side, label: `承受削甲峰值 -${peak}`, tone: 'warn', ...(entry ? { unitId: entry.unit.id } : {}), mechId: 'armor-strip', active: true });
  }
  if (!matchedRow) {
    const peak = Math.round(sideTel.maxArmorStrippedReceived);
    const key = `${side}-armor-recv-side`;
    rows.push({
      key, side, sideBadge, kind: 'garrison-side', unitTitle: `${sideBadge} 侧`,
      mechLabel: '承受撕裂护甲', rowNote: '侧级承受峰值',
      contribution: `承受削甲峰值 -${peak}`, status: 'triggered', statusLabel: statusLabelOf('triggered'), mechId: 'armor-strip',
    });
    chips.push({ key: `${key}-chip`, side, label: `承受削甲峰值 -${peak}`, tone: 'warn', mechId: 'armor-strip', active: true });
  }
  return { rows, chips };
}

export function buildDuelMechLedgerModel(params: {
  readonly entries: readonly DuelUnmodeledInput[];
  readonly garrisonEntries?: readonly LedgerGarrisonEntry[];
  readonly group?: boolean;
  readonly mixed?: boolean;
  readonly engineKind?: DuelEngineKind;
  readonly activeSim2dMechs?: ReadonlySet<Sim2dSpecialMechId>;
  readonly specialTelemetry?: Sim2dSpecialTelemetry;
  readonly simSummary?: Sim2dSummary;
}): DuelMechLedgerModel {
  const { entries, garrisonEntries = [], group = false, mixed = false, engineKind, activeSim2dMechs, specialTelemetry, simSummary } = params;
  const allItems = collectDuelUnmodeled(entries, { omitModeledMeleeTrample: true, omitModeledRangedSplash: true, omitModeledPassThrough: true });
  const engineMode = engineKind === 'sim2d' ? 'sim2d' : engineKind === 'analytic-fallback' ? 'analytic' : 'static';
  const { modeled } = partitionDuelSpecialMechanisms(allItems, { engineMode, activeSim2dMechs });
  const isFallback = engineMode !== 'sim2d';

  const chipsA: LedgerSummaryChip[] = [];
  const chipsB: LedgerSummaryChip[] = [];
  const tableRows: LedgerTableRow[] = [];
  let hasAnyInactive = false;

  const missingRowBySide: Record<Sim2dSide, boolean> = { a: false, b: false };
  const fieldMechsBySide: Record<Sim2dSide, Set<Sim2dSpecialMechId>> = { a: new Set(), b: new Set() };

  for (const item of modeled) {
    const sideTel = specialTelemetry?.[item.side];
    const hasRowIndex = item.rowIndex !== undefined;
    const rowTel = isFallback ? undefined : hasRowIndex ? resolveStrictRowTelemetry(sideTel, item.rowIndex) : sideTel;
    if (!isFallback && hasRowIndex && !rowTel) missingRowBySide[item.side] = true;

    const rowSummary = item.rowIndex !== undefined ? simSummary?.[item.side].rows[item.rowIndex] : undefined;
    const rowShots = rowSummary ? { shotsFired: rowSummary.shotsFired, shotsHit: rowSummary.shotsHit } : undefined;
    const civZh = civByEn(item.civ)?.zh ?? item.civ;

    for (let i = 0; i < item.mechanisms.length; i++) {
      const m = item.mechanisms[i]!;
      if (m.sim2dMechId) fieldMechsBySide[item.side].add(m.sim2dMechId);
      if (!isFallback && rowTel && isCoveredByCombatBreakdown(item.unit.id, m.sim2dMechId, rowSummary?.combatBreakdown)) {
        continue;
      }
      const baseLabel = modeledBasePillLabel(m, item.unit);
      if (isFallback) {
        hasAnyInactive = true;
        tableRows.push({
          key: `${item.side}-${item.rowIndex ?? 's'}-${item.unit.id}-${m.kind}-${m.techId ?? 'b'}-${i}`,
          side: item.side,
          sideBadge: item.badge,
          kind: 'field',
          unit: item.unit,
          unitTitle: `${civZh} · ${item.unit.zh}`,
          mechLabel: baseLabel,
          rowNote: '野战行',
          contribution: '回落无数据',
          status: 'fallback-no-data',
          statusLabel: statusLabelOf('fallback-no-data'),
          mechId: m.sim2dMechId,
        });
        continue;
      }

      if (!rowTel) {
        hasAnyInactive = true;
        tableRows.push({
          key: `${item.side}-${item.rowIndex ?? 's'}-${item.unit.id}-${m.kind}-${m.techId ?? 'b'}-${i}`,
          side: item.side,
          sideBadge: item.badge,
          kind: 'field',
          unit: item.unit,
          unitTitle: `${civZh} · ${item.unit.zh}`,
          mechLabel: baseLabel,
          rowNote: '野战行（缺行遥测）',
          contribution: '无数据',
          status: 'no-data',
          statusLabel: statusLabelOf('no-data'),
          mechId: m.sim2dMechId,
        });
        continue;
      }

      const view = buildModeledMechanismView(item, m, entries, rowTel, { simSummary, group, mixed });
      if (!view.active) hasAnyInactive = true;
      const contrib = summarizeContribution(m.sim2dMechId, item.unit, rowTel, view.active, rowShots, m.techId, sideTel?.auraSourceState);
      const zeroOut = view.active && isTriggeredZeroOutput(m.sim2dMechId, rowTel, m.techId);
      const status: LedgerRowStatus = view.active ? (zeroOut ? 'triggered-zero' : 'triggered') : 'idle';
      const chip: LedgerSummaryChip = {
        key: `${item.side}-${item.rowIndex ?? 's'}-${item.unit.id}-${m.kind}-${m.techId ?? 'b'}-${i}`,
        side: item.side,
        label: view.active ? `${baseLabel} · ${contrib}` : `${baseLabel} · 未触发`,
        tone: !view.active || zeroOut ? 'neutral' : m.sim2dMechId === 'unit-aura' || m.sim2dMechId === 'formation-aura' || m.sim2dMechId === 'regen' ? 'good' : 'warn',
        unitId: item.unit.id,
        mechId: m.sim2dMechId,
        active: view.active,
      };
      if (item.side === 'a') chipsA.push(chip);
      else chipsB.push(chip);

      tableRows.push({
        key: chip.key,
        side: item.side,
        sideBadge: item.badge,
        kind: 'field',
        unit: item.unit,
        unitTitle: `${civZh} · ${item.unit.zh}`,
        mechLabel: baseLabel,
        rowNote: hasRowIndex ? `野战第 ${item.rowIndex! + 1} 行` : '野战',
        contribution: contrib,
        detail: view.detail,
        status,
        statusLabel: statusLabelOf(status),
        mechId: m.sim2dMechId,
      });
    }
  }

  // 非野战侧级驻军明细行、承受撕裂护甲行 & 38 项累计类非野战正差额行（缺行严格阻断）
  if (!isFallback) {
    const bdRes = buildCombatBreakdownAndRamRows({ simSummary, specialTelemetry, entries });
    tableRows.push(...bdRes.rows);
    chipsA.push(...bdRes.chipsA);
    chipsB.push(...bdRes.chipsB);
    for (const side of ['a', 'b'] as const) {
      const recvRes = buildArmorStripReceivedRows(side, specialTelemetry?.[side], simSummary, entries);
      tableRows.push(...recvRes.rows);
      if (side === 'a') chipsA.push(...recvRes.chips);
      else chipsB.push(...recvRes.chips);

      const garRes = buildGarrisonSideRows(side, specialTelemetry?.[side], simSummary, garrisonEntries, fieldMechsBySide[side]);
      tableRows.push(...garRes.rows);
      if (side === 'a') chipsA.push(...garRes.chips);
      else chipsB.push(...garRes.chips);

      const deltaRows = buildNonFieldDeltaRows(side, specialTelemetry?.[side], missingRowBySide[side]);
      tableRows.push(...deltaRows);
      for (const dr of deltaRows) {
        const chip: LedgerSummaryChip = {
          key: dr.key,
          side,
          label: `${dr.mechLabel} ${dr.contribution}`,
          tone: 'link',
          active: true,
        };
        if (side === 'a') chipsA.push(chip);
        else chipsB.push(chip);
      }
    }
  }

  const heroNotices = modeled.length > 0 ? collectUniqueHeroLimitNotices(entries) : [];
  const hasContent = tableRows.length > 0;
  return {
    hasContent,
    isFallback,
    hasAnyInactive,
    chipsA,
    chipsB,
    tableRows,
    heroNotices,
    modeledEntries: modeled,
  };
}
