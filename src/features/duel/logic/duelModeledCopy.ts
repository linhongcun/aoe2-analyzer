/** 2D 实算特色机制绿卡纯文案与生效/未触发/混编按行分计映射（零 React/DOM）。 */
import type { DuelUnmodeledEntry, DuelUnmodeledInput, UnmodeledMechanism } from '../../../domain/duelUnmodeled';
import type { Sim2dRowSpecialTelemetry, Sim2dSideSpecialTelemetry, Sim2dSummary } from '../../../domain/sim2d/types';
import type { Unit } from '../../../domain/types';
import { fmtNum } from './duelMechLedgerTelemetry';
import { buildStatusChargeMechanismView, statusChargeBasePillLabel } from './duelModeledStatusCopy';
import { computeSecondaryProjectileExtraCount, isSequentialBurstSecondary } from '../../../domain/secondaryProjectileModel';
import { fmtTrim } from '../../../domain/shared/formatNumbers';

export type ModeledTelemetrySource = Sim2dRowSpecialTelemetry | Sim2dSideSpecialTelemetry;
export interface ModeledMechanismView { readonly mech: UnmodeledMechanism; readonly baseLabel: string; readonly pillLabel: string; readonly active: boolean; readonly detail: string }
export interface UniqueHeroLimitNotice { readonly key: string; readonly heroName: string; readonly count: number; readonly text: string }

const fmtInt = (v: number) => String(Math.max(0, Math.round(v)));
const fmtSec = (v: number) => String(Number(v.toFixed(1)));
const fmtPct = (v: number) => String(Number(Math.max(0, v).toFixed(1)));
const UNIT_AURA_LABELS: Readonly<Record<number, string>> = { 1790: '步兵光环 · 百夫长', 1792: '步兵光环 · 精锐百夫长', 1954: '英雄攻速光环', 1966: '英雄回血光环', 1978: '英雄移速光环' };

export const resolveRowSpecialTelemetry = (sideTel: Sim2dSideSpecialTelemetry | undefined, rowIndex: number | undefined): ModeledTelemetrySource | undefined =>
  !sideTel ? undefined : rowIndex !== undefined && rowIndex >= 0 && rowIndex < sideTel.rows.length ? sideTel.rows[rowIndex] : sideTel;

export function modeledBasePillLabel(m: UnmodeledMechanism, unit: Unit): string {
  const id = m.sim2dMechId;
  const suffix = m.techId && m.pill.includes(' · ') ? m.pill.slice(m.pill.indexOf(' · ')) : '';
  if (id === 'formation-aura') return m.techId === 1070 ? '相邻额外生命 · 盘蛇阵' : m.techId === 1464 ? '成群额外护甲 · 盾墙' : '编队加攻 · 莫纳斯帕';
  if (id === 'unit-aura') return UNIT_AURA_LABELS[unit.id] ?? '友军光环';
  if (id === 'melee-shield') return '充能近战格挡盾';
  if (id === 'melee-reflection') return `近战伤害反弹${suffix}`;
  if (id === 'charge-attack') return `蓄力增伤攻击${suffix}`;
  if (id === 'dismount') return '阵亡下马二阶段';
  if (id === 'regen') return `战斗生命回复${suffix}`;
  if (id === 'armor-strip') return '撕裂护甲';
  if (id === 'kill-scaling') return unit.id === 1949 || unit.id === 1951 ? '击杀属性成长' : '击杀攻击成长';
  if (id === 'secondary-projectile') return `独立副弹丸${suffix}`;
  if (id === 'melee-pass-through') return '直线穿透';
  if (id === 'dodge-shield') return '充能躲箭盾';
  if (id === 'hussite-cover') return '后排远程减伤 50%';
  return statusChargeBasePillLabel(m) ?? m.pill;
}

function hasEligibleUnitAuraAlly(item: DuelUnmodeledEntry, allEntries: readonly DuelUnmodeledInput[]): boolean {
  const auraTasks = item.unit.auraTasks?.filter((t) => t.mode === 'aura');
  if (!auraTasks?.length) return false;
  return allEntries.some((e) => {
    if (e.side !== item.side) return false;
    const isSelfRow = e.unit.id === item.unit.id && (e.rowIndex === undefined || item.rowIndex === undefined || e.rowIndex === item.rowIndex);
    if (isSelfRow && (e.count ?? 1) <= 1) return false;
    return auraTasks.some((t) => t.targetUnits?.includes(e.unit.id) || Boolean(t.targetClasses && e.unit.datClass !== undefined && t.targetClasses.includes(e.unit.datClass)));
  });
}

function buildFormationView(m: UnmodeledMechanism, baseLabel: string, tel?: ModeledTelemetrySource): ModeledMechanismView {
  const peakVal = tel?.formationPeakValue ?? 0, peakAllies = fmtInt(tel?.formationPeakAllies ?? 0), active = peakVal > 0;
  const pillLabel = active ? baseLabel : `${baseLabel} · 未触发`;
  if (m.techId === 1070) {
    return {
      mech: m, baseLabel, pillLabel, active,
      detail: active
        ? `15 格内每名其他长矛兵系或白毦兵友军（不含自身，可跨行合并计数）提供 +0.5% 最大生命，上限 +15%（30 名满层）；本行单兵本场最高触发 +${fmtPct(peakVal)}% 生命（+${fmtInt(tel?.formationPeakHpBonus ?? 0)} 点，峰值周边合格友军 ${peakAllies} 名）。`
        : '15 格内每名其他长矛兵系或白毦兵友军（不含自身）提供 +0.5% 最大生命，上限 +15%；本场无其他合格友军在范围内，本行触发 0 次（+0% 生命）。',
    };
  }
  if (m.techId === 1464) {
    const arm = fmtInt(peakVal);
    return {
      mech: m, baseLabel, pillLabel, active,
      detail: active
        ? `7 格内每满 15 / 30 / 44 名其他步兵友军（不含自身，跨步兵子兵种合并计数）分别提供 +1/+1、+2/+2、+3/+3 近/远护甲；本行单兵本场最高触发 +${arm}/+${arm} 护甲（峰值 7 格内其他步兵 ${peakAllies} 名）。`
        : `7 格内需至少 15 名其他步兵友军（不含自身）触发首档 +1/+1 护甲，上限 44 名 +3/+3；本场 7 格内其他步兵峰值 ${peakAllies} 名（不足首档 15 名，需同队至少 16 名步兵聚集），本行本场触发 0 次（+0/+0 护甲）。`,
    };
  }
  const alliesNum = Math.max(0, Math.round(tel?.formationPeakAllies ?? 0));
  return {
    mech: m, baseLabel, pillLabel, active,
    detail: active
      ? `15 格内每 7 名其他莫纳斯帕或骑士系友军（不含自身）提供 +1 近战攻击，上限 +4（仅莫纳斯帕自身加攻）；本行本场最高触发 +${fmtInt(peakVal)} 近战攻击（峰值周边合格友军 ${peakAllies} 名）。`
      : alliesNum === 0
        ? '15 格内每 7 名其他莫纳斯帕或骑士系友军（不含自身）提供 +1 近战攻击，上限 +4；当前无其他合格友军（需至少 7 名），本行本场触发 0 次（+0 攻击）。'
        : `15 格内每 7 名其他莫纳斯帕或骑士系友军（不含自身）提供 +1 近战攻击，上限 +4；本场 15 格内其他合格友军峰值 ${peakAllies} 名（不足 7 名），本行本场触发 0 次（+0 攻击）。`,
  };
}

function buildUnitAuraView(item: DuelUnmodeledEntry, m: UnmodeledMechanism, baseLabel: string, allEntries: readonly DuelUnmodeledInput[], tel?: ModeledTelemetrySource): ModeledMechanismView {
  const peak = Math.max(0, Math.round(tel?.auraPeakCovered ?? 0)), active = peak > 0;
  const pillLabel = active ? baseLabel : `${baseLabel} · 未触发`;
  const lostTail = tel?.auraLostAt != null ? `，光环源阵亡后已于 ${fmtSec(tel.auraLostAt)} 秒撤销。` : '。';
  const uid = item.unit.id;
  if (uid === 1790 || uid === 1792) {
    const rng = uid === 1792 ? 12 : 10, spdPct = uid === 1792 ? 15 : 10;
    const detail = active
      ? `为 ${rng} 格内己方民兵系与罗马军提供 +${spdPct}% 移速、+20% 攻速（不含自身，同类不叠加取最优，阵亡即失效）；本行本场最高同时覆盖 ${peak} 名友军${lostTail}`
      : `为 ${rng} 格内己方民兵系与罗马军提供 +${spdPct}% 移速、+20% 攻速（不含自身）；${hasEligibleUnitAuraAlly(item, allEntries) ? '本场无合格友军进入光环范围，覆盖 0 名友军（触发 0 次）。' : '本方未编入民兵系或罗马军友军，本场覆盖 0 名友军（触发 0 次）。'}`;
    return { mech: m, baseLabel, pillLabel, active, detail };
  }
  const [effect, target, extra] = uid === 1954
    ? ['缩短约 8.7% 攻击间隔（攻速约 +9.5%', '为 10 格内非攻城陆地军事友军', '']
    : uid === 1966
      ? ['每秒回复 +0.75 点生命（+45 / 分', '为 10 格内非攻城陆地军事友军（含战车）', `，光环累计为友军回复 ${fmtNum(tel?.auraHealed ?? 0)} 点生命`]
      : ['提供 +15% 移速（', '为 10 格内非攻城陆地军事友军', ''];
  const sep = effect.endsWith('（') ? '' : '，';
  const detail = active
    ? `${target}${effect}${sep}不含自身，同源不叠加，阵亡即失效）；本行本场最高同时覆盖 ${peak} 名友军${extra}${lostTail}`
    : `${target}${effect}${sep}不含自身）；本方未编入可受惠的非攻城陆地军事友军，本场覆盖 0 名友军（触发 0 次）。`;
  return { mech: m, baseLabel, pillLabel, active, detail };
}

function buildExistingMechanismDetail(item: DuelUnmodeledEntry, m: UnmodeledMechanism, unit: Unit, allEntries: readonly DuelUnmodeledInput[], tel?: ModeledTelemetrySource): string {
  const id = m.sim2dMechId;
  if (id === 'charge-attack') {
    const isCom = m.techId === 884;
    const bonus = isCom ? 5 : (unit.maxCharge ?? 0);
    const dur = isCom ? 20 : (unit.rechargeDuration ?? (unit.maxCharge && unit.rechargeRate ? unit.maxCharge / unit.rechargeRate : 0));
    const bonusDmg = fmtNum(tel?.chargeBonusDamage ?? 0);
    return `按 ${fmtSec(dur)} 秒周期蓄满 +${fmtInt(bonus)} 额外近战爆发；本场累计触发蓄力重击 ${fmtInt(tel?.chargeHits ?? 0)} 次（实际额外伤害 ${bonusDmg} 点）。`;
  }
  if (id === 'dismount') return `骑乘阵亡后原地生成下马步兵续战并继承本方步兵科技；本场实算下马 ${fmtInt(tel?.dismountCount ?? 0)} 次，下马阶段续战输出 ${fmtNum(tel?.dismountDamage ?? 0)} 点伤害。`;
  if (id === 'regen') return `作战全程按周期持续恢复生命（不超过生命上限）；本场累计回复 ${fmtNum(tel?.regenHealed ?? 0)} 点生命。`;
  if (id === 'armor-strip') return `每次近战命中永久削减目标近/远护甲各 1 点（最低 0，持续至目标阵亡）；本场单名敌军最高被剥除 ${fmtInt(tel?.maxArmorStrippedBySelf ?? 0)} 点护甲。`;
  if (id === 'kill-scaling') {
    const peak = fmtInt(tel?.maxKillStacks ?? 0);
    return unit.id === 1949 || unit.id === 1951
      ? `每击杀 1 名敌方军事单位 +1 攻击、+10 生命上限（上限 4 层）；本场单兵最高叠至 +${peak} 层（累计触发 ${fmtInt(tel?.totalKillStacksGained ?? 0)} 次）。`
      : `每击杀 1 名敌方军事单位 +1 攻击（上限 +4）；本场单兵最高叠至 +${peak} 攻击。`;
  }
  if (id === 'secondary-projectile') {
    const matched = allEntries.find((e) => e.side === item.side && e.unit.id === unit.id && (item.rowIndex === undefined || e.rowIndex === item.rowIndex));
    const computedExtra = unit.secondaryProjectile
      ? computeSecondaryProjectileExtraCount(item.civ, matched?.age ?? 4, unit, matched?.selectedTechs ?? [])
      : Math.max(0, (unit.totalProjectiles ?? 1) - 1);
    const extra = computedExtra > 0 ? computedExtra : Math.max(1, (unit.totalProjectiles ?? 1) - 1 + (m.techId || !unit.hasSecondaryProjectile ? (unit.totalProjectiles && unit.totalProjectiles > 1 ? 0 : 1) : 0));
    const hits = fmtInt((tel?.secondaryHits ?? 0) + (tel?.secondaryPassThroughHits ?? 0));
    const dmg = fmtNum((tel?.secondaryDamage ?? 0) + (tel?.secondaryPassThroughDamage ?? 0));
    if (unit.id === 1001 || unit.id === 1003) {
      return `每轮主弹外额外散射 ${extra} 枚全伤弹丸并在 2D 空间独立判定命中；本场散射副弹丸命中 ${hits} 发，累计造成 ${dmg} 点伤害。`;
    }
    const isBurst = isSequentialBurstSecondary(unit.id, matched?.selectedTechs ?? []);
    const cycle = item.fighter?.secondaryVolley?.effectiveCycleRof ?? item.fighter?.rof ?? unit.rof;
    const modeSentence = isBurst
      ? `每轮最多依次发射 ${extra} 支副箭。`
      : `每轮随主弹齐射 ${extra} 枚独立副弹丸，周期仍为 ${fmtTrim(cycle, 3)} 秒。`;
    return `${modeSentence}本场副弹丸命中 ${hits} 发，累计造成 ${dmg} 点伤害。`;
  }
  if (id === 'dodge-shield') {
    const dur = unit.rechargeDuration ?? (unit.maxCharge && unit.rechargeRate ? unit.maxCharge / unit.rechargeRate : 0);
    const blockedDmg = fmtNum(tel?.shieldBlockedDamage ?? 0);
    return `满盾 ${fmtInt(unit.maxCharge ?? 0)} 层直接吸收远程弹道并按 ${fmtSec(dur)} 秒回充；本场累计拦截 ${fmtInt(tel?.shieldBlocks ?? 0)} 支远程弹道（吸收约 ${blockedDmg} 点伤害）。`;
  }
  if (id === 'hussite-cover') return `敌方远程弹道穿过战车几何投影时，为身后友军减免 50% 伤害；本场累计为后排减免 ${fmtNum(tel?.hussiteMitigated ?? 0)} 点远程伤害。`;
  if (id === 'melee-pass-through') {
    const hits = Math.max(0, Math.round(tel?.meleePassThroughHits ?? 0));
    const dmg = fmtNum(tel?.meleePassThroughDamage ?? 0);
    return `从主目标向前穿透 1.0 格，按各目标独立计甲后的 50% 结算，至少 1 点。通道半宽按 0.25 格加目标碰撞半径估算，尚未经游戏实测。只计主目标后方，不伤友军；本行额外命中 ${hits} 次 · ${dmg} 点。`;
  }
  return m.detail;
}

function existingMechanismActive(m: UnmodeledMechanism, tel?: ModeledTelemetrySource): boolean {
  if (!tel) return false;
  const id = m.sim2dMechId;
  if (id === 'charge-attack') return Math.round(tel.chargeHits) > 0;
  if (id === 'dismount') return Math.round(tel.dismountCount) > 0;
  if (id === 'regen') return tel.regenHealed > 1e-6;
  if (id === 'armor-strip') return Math.round(tel.maxArmorStrippedBySelf) > 0;
  if (id === 'kill-scaling') return Math.round(tel.totalKillStacksGained) > 0 || Math.round(tel.maxKillStacks) > 0;
  if (id === 'secondary-projectile') return Math.round(tel.secondaryHits) > 0 || Math.round(tel.secondaryPassThroughHits) > 0 || Math.round(tel.secondaryFired) > 0;
  if (id === 'melee-pass-through') return Math.round(tel.meleePassThroughHits) > 0;
  if (id === 'dodge-shield') return Math.round(tel.shieldBlocks) > 0;
  if (id === 'hussite-cover') return tel.hussiteMitigated > 1e-6;
  return false;
}

export function buildModeledMechanismView(
  item: DuelUnmodeledEntry, m: UnmodeledMechanism, allEntries: readonly DuelUnmodeledInput[], tel?: ModeledTelemetrySource,
  opts?: { simSummary?: Sim2dSummary; group?: boolean; mixed?: boolean },
): ModeledMechanismView {
  const baseLabel = modeledBasePillLabel(m, item.unit);
  const id = m.sim2dMechId;
  if (id === 'formation-aura') return buildFormationView(m, baseLabel, tel);
  if (id === 'unit-aura') return buildUnitAuraView(item, m, baseLabel, allEntries, tel);
  if (id === 'melee-shield') {
    const blocks = Math.max(0, Math.round(tel?.meleeShieldBlocks ?? 0)), active = blocks > 0;
    const dur = Math.round(item.unit.rechargeDuration ?? (item.unit.maxCharge && item.unit.rechargeRate ? item.unit.maxCharge / item.unit.rechargeRate : 40));
    return {
      mech: m, baseLabel, pillLabel: active ? baseLabel : `${baseLabel} · 未触发`, active,
      detail: active
        ? `开局满充 1 层，每 ${dur} 秒回充，格挡 1 次非投射物近战攻击并完全抵消伤害（不耗敌方蓄力槽）；本行本场累计格挡 ${blocks} 次近战攻击，共抵消 ${fmtNum(tel?.meleeShieldBlockedDamage ?? 0)} 点伤害。`
        : `开局满充 1 层，每 ${dur} 秒回充，仅拦截非投射物近战攻击；本场对手无非投射物近战单位（弓箭与近战投射物不触发），本行触发 0 次（抵消 0 点伤害）。`,
    };
  }
  if (id === 'melee-reflection') {
    const hits = Math.max(0, Math.round(tel?.meleeReflectionHits ?? 0)), active = hits > 0;
    return {
      mech: m, baseLabel, pillLabel: active ? baseLabel : `${baseLabel} · 未触发`, active,
      detail: active
        ? `受非投射物近战攻击时，按护甲结算后实际伤害的 25% 无视攻击者护甲直接反伤（不递归触发、被格挡归 0 不触发）；本行本场累计触发 ${hits} 次反伤，共反弹 ${fmtNum(tel?.meleeReflectionDamage ?? 0)} 点真实伤害。`
        : '受非投射物近战攻击时反弹 25% 护甲结算后伤害（无视护甲）；本场对手无非投射物近战攻击（远程与近战投射物不触发），本行触发 0 次（反伤 0 点）。',
    };
  }
  const statusView = buildStatusChargeMechanismView({ item, m, baseLabel, allEntries, tel, simSummary: opts?.simSummary, group: opts?.group, mixed: opts?.mixed });
  if (statusView) return statusView;
  const active = existingMechanismActive(m, tel);
  return { mech: m, baseLabel, pillLabel: active ? baseLabel : `${baseLabel} · 未触发`, active, detail: buildExistingMechanismDetail(item, m, item.unit, allEntries, tel) };
}

export function collectUniqueHeroLimitNotices(entries: readonly DuelUnmodeledInput[]): UniqueHeroLimitNotice[] {
  const seen = new Set<string>();
  return entries.flatMap((e) => {
    const key = `${e.side}:${e.unit.id}`;
    const lim = typeof e.unit.trainLimit === 'number' && Number.isFinite(e.unit.trainLimit) && e.unit.trainLimit > 0 ? Math.trunc(e.unit.trainLimit) : null;
    if (lim === null || !(e.count && e.count > lim) || seen.has(key)) return [];
    seen.add(key);
    return [{ key, heroName: e.unit.zh, count: e.count, text: `唯一英雄边界提示：游戏内「${e.unit.zh}」全局限造 ${lim} 名；当前配置 ${e.count} 名，同源光环严格不叠加，场上任意受惠友军至多生效 1 层光环。` }];
  });
}
