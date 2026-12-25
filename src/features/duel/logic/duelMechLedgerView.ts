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
import { buildModeledMechanismView, collectUniqueHeroLimitNotices, modeledBasePillLabel, type UniqueHeroLimitNotice } from './duelModeledCopy';
import type { DuelEngineKind } from './sim2dAdapter';

const EPS = 1e-6;
const fmtInt = (v: number) => String(Math.max(0, Math.round(v)));
const fmtNum = (v: number) => (Number.isInteger(v) ? String(v) : String(Number(v.toFixed(1))));
const fmtSec = (v: number) => String(Number(v.toFixed(1)));

export const NON_FIELD_CUMULATIVE_LABEL = '非野战来源合计（防御建筑 + 弹出驻军）';

export const LEDGER_CUMULATIVE_KEYS = [
  'chargeHits',
  'chargeBonusDamage',
  'dismountCount',
  'dismountDamage',
  'regenHealed',
  'totalKillStacksGained',
  'secondaryHits',
  'secondaryDamage',
  'shieldBlocks',
  'shieldBlockedDamage',
  'hussiteMitigated',
  'auraHealed',
  'meleeShieldBlocks',
  'meleeShieldBlockedDamage',
  'meleeReflectionHits',
  'meleeReflectionDamage',
  'bleedTriggers',
  'bleedDamage',
  'poisonTriggers',
  'poisonDamage',
  'slowTriggers',
  'atkSpeedTriggers',
  'damagedBonusDamage',
  'hamaskBonusDamage',
  'deathHealZones',
  'deathHealHealed',
  'lowHpTransformUnits',
  'lowHpRevertCount',
  'rangedChargeShots',
  'rangedChargeDamage',
  'rangedChargeSlows',
] as const satisfies readonly (keyof Sim2dRowSpecialTelemetry)[];

export const LEDGER_PEAK_KEYS = [
  'maxArmorStrippedBySelf',
  'maxArmorStrippedReceived',
  'maxKillStacks',
  'auraPeakCovered',
  'formationPeakValue',
  'formationPeakHpBonus',
  'formationPeakAllies',
  'atkSpeedPeakStacks',
  'atkSpeedMinRof',
  'damagedBonusMaxAtk',
  'hamaskBonusMaxAtk',
] as const satisfies readonly (keyof Sim2dRowSpecialTelemetry)[];

export const LEDGER_UNIQUE_KEYS = ['slowUniqueTargets'] as const satisfies readonly (keyof Sim2dRowSpecialTelemetry)[];
export const LEDGER_INSTANT_KEYS = ['auraCoveredNow', 'auraSourceState'] as const satisfies readonly (keyof Sim2dSideSpecialTelemetry)[];
export const LEDGER_NULLABLE_TIME_KEYS = ['auraLostAt'] as const satisfies readonly (keyof Sim2dRowSpecialTelemetry)[];

export type LedgerRowStatus = 'triggered' | 'idle' | 'unmodeled' | 'fallback-no-data' | 'no-data';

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
  readonly mechs?: readonly { readonly mechId: Sim2dSpecialMechId; readonly label: string }[];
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
  dismountCount: { mech: '下马续战次数', unit: '次' },
  dismountDamage: { mech: '下马续战伤害', unit: '点' },
  regenHealed: { mech: '战斗回复生命', unit: '点' },
  totalKillStacksGained: { mech: '击杀成长累计层数', unit: '层' },
  secondaryHits: { mech: '副弹丸命中', unit: '发' },
  secondaryDamage: { mech: '副弹丸伤害', unit: '点' },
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
  if (status === 'idle') return '已启用 · 本局未触发';
  if (status === 'unmodeled') return '未计入';
  if (status === 'fallback-no-data') return '回落无数据';
  return '无数据';
}

function summarizeContribution(
  mechId: Sim2dSpecialMechId | undefined,
  unit: Unit,
  tel: Sim2dRowSpecialTelemetry | Sim2dSideSpecialTelemetry | undefined,
  active: boolean,
  rowShots?: { shotsFired: number; shotsHit: number },
  techId?: number,
): string {
  if (!tel) return '无数据';
  if (mechId === 'unit-aura') {
    const peak = Math.round(tel.auraPeakCovered);
    const healed = tel.auraHealed > EPS ? ` · 回复 ${fmtNum(tel.auraHealed)} 点` : '';
    const lost = tel.auraLostAt != null ? ` · ${fmtSec(tel.auraLostAt)} 秒撤销` : '';
    return active ? `覆盖峰值 ${peak} 名${healed}${lost}` : '覆盖 0 名';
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
  if (mechId === 'secondary-projectile') return `命中 ${fmtInt(tel.secondaryHits)} 发 · 伤 ${fmtNum(tel.secondaryDamage)} 点`;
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
  fieldRowIndices: readonly number[],
  hasMissingFieldRowTel: boolean,
): LedgerTableRow[] {
  if (!sideTel || hasMissingFieldRowTel) return [];
  const rows: LedgerTableRow[] = [];
  const sideBadge = side.toUpperCase();
  const seenFieldRows = new Set(fieldRowIndices);
  for (const key of LEDGER_CUMULATIVE_KEYS) {
    const sideVal = sideTel[key];
    if (!(sideVal > EPS)) continue;
    let fieldSum = 0;
    for (let i = 0; i < sideTel.rows.length; i++) {
      if (seenFieldRows.size === 0 || seenFieldRows.has(i)) {
        fieldSum += sideTel.rows[i]![key];
      }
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

  // 当该侧存在驻军且包含光环/编队/击杀成长/其他侧级峰值或无野战行时，渲染独立侧级明细行（不套用差额标签、绝不对峰值相减）
  const handledMechs = new Set<Sim2dSpecialMechId>();
  const pushSideMech = (unitName: string, unit: Unit | undefined, mechId: Sim2dSpecialMechId, mechLabel: string, contribution: string, active: boolean, ejected: number) => {
    const status: LedgerRowStatus = active ? 'triggered' : 'idle';
    const note = ejected > 0 ? '驻军 · 侧级实算（已弹出）' : '驻军 · 侧级实算（庇护休眠/未弹出）';
    rows.push({
      key: `${side}-gar-${mechId}-${unitName}`,
      side,
      sideBadge,
      kind: 'garrison-side',
      ...(unit ? { unit } : {}),
      unitTitle: unitName,
      mechLabel,
      rowNote: note,
      contribution,
      status,
      statusLabel: statusLabelOf(status),
      mechId,
    });
    if (active) {
      chips.push({
        key: `${side}-gar-chip-${mechId}-${unitName}`,
        side,
        label: `${mechLabel}：${contribution}`,
        tone: mechId === 'unit-aura' ? 'good' : 'link',
        mechId,
        active: true,
      });
    }
    handledMechs.add(mechId);
  };

  for (const g of sideGarrisons) {
    const gSum = bldGarrisons.find((bg) => bg.name === g.name);
    const ejected = gSum?.ejected ?? g.ejected;
    for (const m of g.mechs ?? []) {
      if (m.mechId === 'unit-aura') {
        const peak = Math.round(sideTel.auraPeakCovered);
        const active = peak > 0;
        const lost = sideTel.auraLostAt != null ? ` · ${fmtSec(sideTel.auraLostAt)} 秒撤销` : '';
        const healed = sideTel.auraHealed > EPS ? ` · 回复 ${fmtNum(sideTel.auraHealed)} 点` : '';
        const contrib = active ? `最高覆盖 ${peak} 名${healed}${lost}` : '覆盖 0 名';
        pushSideMech(g.name, g.unit, 'unit-aura', m.label, contrib, active, ejected);
      } else if (m.mechId === 'kill-scaling') {
        const peak = Math.round(sideTel.maxKillStacks);
        const total = Math.round(sideTel.totalKillStacksGained);
        const active = total > 0 || peak > 0;
        pushSideMech(g.name, g.unit, 'kill-scaling', m.label, `峰值 +${peak} 层 · 累计 ${total} 层`, active, ejected);
      } else if (m.mechId === 'formation-aura') {
        const active = sideTel.formationPeakValue > EPS;
        pushSideMech(g.name, g.unit, 'formation-aura', m.label, active ? `峰值 +${fmtNum(sideTel.formationPeakValue)}` : '0', active, ejected);
      } else {
        const contrib = g.unit ? summarizeContribution(m.mechId, g.unit, sideTel, true) : '驻军侧级实算';
        const active = contrib !== '0' && !contrib.includes('0 名') && !contrib.includes('0 次 · 反伤 0 点') && !contrib.includes('0 次 · 额外伤 0 点');
        pushSideMech(g.name, g.unit, m.mechId, m.label, contrib, active, ejected);
      }
    }
  }

  // 零野战行且驻军明细未覆盖侧级峰值时兜底显示侧级非零光环/成长状态
  if (!hasFieldRows) {
    if (!handledMechs.has('unit-aura') && sideTel.auraPeakCovered > 0) {
      const lost = sideTel.auraLostAt != null ? ` · ${fmtSec(sideTel.auraLostAt)} 秒撤销` : '';
      pushSideMech(sideGarrisonLabel, undefined, 'unit-aura', '友军光环', `最高覆盖 ${Math.round(sideTel.auraPeakCovered)} 名${lost}`, true, bldGarrisons.reduce((s, x) => s + x.ejected, 0));
    }
    if (!handledMechs.has('kill-scaling') && (sideTel.maxKillStacks > 0 || sideTel.totalKillStacksGained > 0)) {
      pushSideMech(sideGarrisonLabel, undefined, 'kill-scaling', '击杀成长', `峰值 +${Math.round(sideTel.maxKillStacks)} 层 · 累计 ${Math.round(sideTel.totalKillStacksGained)} 层`, true, bldGarrisons.reduce((s, x) => s + x.ejected, 0));
    }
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
  const fieldRowIndicesBySide: Record<Sim2dSide, number[]> = { a: [], b: [] };

  for (const item of modeled) {
    const sideTel = specialTelemetry?.[item.side];
    const hasRowIndex = item.rowIndex !== undefined;
    if (hasRowIndex) fieldRowIndicesBySide[item.side].push(item.rowIndex!);
    const rowTel = isFallback ? undefined : hasRowIndex ? resolveStrictRowTelemetry(sideTel, item.rowIndex) : sideTel;
    if (!isFallback && hasRowIndex && !rowTel) missingRowBySide[item.side] = true;

    const rowSummary = item.rowIndex !== undefined ? simSummary?.[item.side].rows[item.rowIndex] : undefined;
    const rowShots = rowSummary ? { shotsFired: rowSummary.shotsFired, shotsHit: rowSummary.shotsHit } : undefined;
    const civZh = civByEn(item.civ)?.zh ?? item.civ;

    for (let i = 0; i < item.mechanisms.length; i++) {
      const m = item.mechanisms[i]!;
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
      const contrib = summarizeContribution(m.sim2dMechId, item.unit, rowTel, view.active, rowShots, m.techId);
      const status: LedgerRowStatus = view.active ? 'triggered' : 'idle';
      const chip: LedgerSummaryChip = {
        key: `${item.side}-${item.rowIndex ?? 's'}-${item.unit.id}-${m.kind}-${m.techId ?? 'b'}-${i}`,
        side: item.side,
        label: view.active ? `${baseLabel} · ${contrib}` : `${baseLabel} · 未触发`,
        tone: !view.active ? 'neutral' : m.sim2dMechId === 'unit-aura' || m.sim2dMechId === 'formation-aura' || m.sim2dMechId === 'regen' ? 'good' : 'warn',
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

  // 非野战侧级驻军明细行 & 31 项累计类非野战正差额行（缺行严格阻断）
  if (!isFallback) {
    for (const side of ['a', 'b'] as const) {
      const garRes = buildGarrisonSideRows(side, specialTelemetry?.[side], simSummary, garrisonEntries);
      tableRows.push(...garRes.rows);
      if (side === 'a') chipsA.push(...garRes.chips);
      else chipsB.push(...garRes.chips);

      const deltaRows = buildNonFieldDeltaRows(side, specialTelemetry?.[side], fieldRowIndicesBySide[side], missingRowBySide[side]);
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
