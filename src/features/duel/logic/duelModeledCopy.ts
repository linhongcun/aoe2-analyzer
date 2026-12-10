/**
 * issue 2045：2D 实算特色机制绿卡纯文案与生效/未触发/混编按行分计映射（零 React/DOM，严守体验设计第一部分逐字稿）。
 */
import type { DuelUnmodeledEntry, DuelUnmodeledInput, UnmodeledMechanism } from '../../../domain/duelUnmodeled';
import type { Sim2dRowSpecialTelemetry, Sim2dSideSpecialTelemetry, Sim2dSummary } from '../../../domain/sim2d/types';
import type { Unit } from '../../../domain/types';
import { buildStatusChargeMechanismView, statusChargeBasePillLabel } from './duelModeledStatusCopy';

export type ModeledTelemetrySource = Sim2dRowSpecialTelemetry | Sim2dSideSpecialTelemetry;

export interface ModeledMechanismView {
  readonly mech: UnmodeledMechanism;
  readonly baseLabel: string;
  readonly pillLabel: string;
  readonly active: boolean;
  readonly detail: string;
}

export interface UniqueHeroLimitNotice {
  readonly key: string;
  readonly heroName: string;
  readonly count: number;
  readonly text: string;
}

const fmtInt = (v: number) => String(Math.max(0, Math.round(v)));
const fmtSec = (v: number) => String(Number(v.toFixed(1)));
const fmtPct = (v: number) => String(Number(Math.max(0, v).toFixed(1)));

export function resolveRowSpecialTelemetry(sideTel: Sim2dSideSpecialTelemetry | undefined, rowIndex: number | undefined): ModeledTelemetrySource | undefined {
  if (!sideTel) return undefined;
  if (rowIndex !== undefined && rowIndex >= 0 && rowIndex < sideTel.rows.length) {
    return sideTel.rows[rowIndex];
  }
  return sideTel;
}

export function modeledBasePillLabel(m: UnmodeledMechanism, unit: Unit): string {
  const id = m.sim2dMechId;
  const suffix = m.techId && m.pill.includes(' · ') ? m.pill.slice(m.pill.indexOf(' · ')) : '';
  if (id === 'formation-aura') {
    if (m.techId === 1070) return '相邻额外生命 · 盘蛇阵';
    if (m.techId === 1464) return '成群额外护甲 · 盾墙';
    return '编队加攻 · 莫纳斯帕';
  }
  if (id === 'unit-aura') {
    if (unit.id === 1790) return '步兵光环 · 百夫长';
    if (unit.id === 1792) return '步兵光环 · 精锐百夫长';
    if (unit.id === 1954) return '英雄攻速光环';
    if (unit.id === 1966) return '英雄回血光环';
    if (unit.id === 1978) return '英雄移速光环';
    return '友军光环';
  }
  if (id === 'melee-shield') return '充能近战格挡盾';
  if (id === 'melee-reflection') return `近战伤害反弹${suffix}`;
  if (id === 'charge-attack') return `蓄力增伤攻击${suffix}`;
  if (id === 'dismount') return '阵亡下马二阶段';
  if (id === 'regen') return `战斗生命回复${suffix}`;
  if (id === 'armor-strip') return '撕裂护甲';
  if (id === 'kill-scaling') return unit.id === 1949 || unit.id === 1951 ? '击杀属性成长' : '击杀攻击成长';
  if (id === 'secondary-projectile') return `独立副弹丸${suffix}`;
  if (id === 'dodge-shield') return '充能躲箭盾';
  if (id === 'hussite-cover') return '后排远程减伤 50%';
  const statusLabel = statusChargeBasePillLabel(m);
  if (statusLabel) return statusLabel;
  return m.pill;
}

function hasEligibleUnitAuraAlly(item: DuelUnmodeledEntry, allEntries: readonly DuelUnmodeledInput[]): boolean {
  const auraTasks = item.unit.auraTasks?.filter((t) => t.mode === 'aura');
  if (!auraTasks?.length) return false;
  for (const e of allEntries) {
    if (e.side !== item.side) continue;
    const isSelfRow = e.unit.id === item.unit.id && (e.rowIndex === undefined || item.rowIndex === undefined || e.rowIndex === item.rowIndex);
    if (isSelfRow && (e.count ?? 1) <= 1) continue;
    for (const t of auraTasks) {
      if (t.targetUnits?.includes(e.unit.id)) return true;
      if (t.targetClasses && e.unit.datClass !== undefined && t.targetClasses.includes(e.unit.datClass)) return true;
    }
  }
  return false;
}

function buildFormationView(m: UnmodeledMechanism, baseLabel: string, tel?: ModeledTelemetrySource): ModeledMechanismView {
  const peakVal = tel?.formationPeakValue ?? 0;
  const peakAllies = fmtInt(tel?.formationPeakAllies ?? 0);
  const active = peakVal > 0;
  const pillLabel = active ? baseLabel : `${baseLabel} · 未触发`;

  if (m.techId === 1070) {
    const detail = active
      ? `15 格内每名其他长矛兵系或白毦兵友军（不含自身，可跨行合并计数）提供 +0.5% 最大生命，上限 +15%（30 名满层）；本行单兵本场最高触发 +${fmtPct(peakVal)}% 生命（+${fmtInt(tel?.formationPeakHpBonus ?? 0)} 点，峰值周边合格友军 ${peakAllies} 名）。`
      : '15 格内每名其他长矛兵系或白毦兵友军（不含自身）提供 +0.5% 最大生命，上限 +15%；本场无其他合格友军在范围内，本行触发 0 次（+0% 生命）。';
    return { mech: m, baseLabel, pillLabel, active, detail };
  }
  if (m.techId === 1464) {
    const arm = fmtInt(peakVal);
    const detail = active
      ? `7 格内每满 15 / 30 / 44 名其他步兵友军（不含自身，跨步兵子兵种合并计数）分别提供 +1/+1、+2/+2、+3/+3 近/远护甲；本行单兵本场最高触发 +${arm}/+${arm} 护甲（峰值 7 格内其他步兵 ${peakAllies} 名）。`
      : `7 格内需至少 15 名其他步兵友军（不含自身）触发首档 +1/+1 护甲，上限 44 名 +3/+3；本场 7 格内其他步兵峰值 ${peakAllies} 名（不足首档 15 名，需同队至少 16 名步兵聚集），本行本场触发 0 次（+0/+0 护甲）。`;
    return { mech: m, baseLabel, pillLabel, active, detail };
  }
  const atk = fmtInt(peakVal);
  const alliesNum = Math.max(0, Math.round(tel?.formationPeakAllies ?? 0));
  const detail = active
    ? `15 格内每 7 名其他莫纳斯帕或骑士系友军（不含自身）提供 +1 近战攻击，上限 +4（仅莫纳斯帕自身加攻）；本行本场最高触发 +${atk} 近战攻击（峰值周边合格友军 ${peakAllies} 名）。`
    : alliesNum === 0
      ? '15 格内每 7 名其他莫纳斯帕或骑士系友军（不含自身）提供 +1 近战攻击，上限 +4；当前无其他合格友军（需至少 7 名），本行本场触发 0 次（+0 攻击）。'
      : `15 格内每 7 名其他莫纳斯帕或骑士系友军（不含自身）提供 +1 近战攻击，上限 +4；本场 15 格内其他合格友军峰值 ${peakAllies} 名（不足 7 名），本行本场触发 0 次（+0 攻击）。`;
  return { mech: m, baseLabel, pillLabel, active, detail };
}

function buildUnitAuraView(
  item: DuelUnmodeledEntry,
  m: UnmodeledMechanism,
  baseLabel: string,
  allEntries: readonly DuelUnmodeledInput[],
  tel?: ModeledTelemetrySource,
): ModeledMechanismView {
  const peak = Math.max(0, Math.round(tel?.auraPeakCovered ?? 0));
  const active = peak > 0;
  const pillLabel = active ? baseLabel : `${baseLabel} · 未触发`;
  const lostAt = tel?.auraLostAt ?? null;
  const lostTail = lostAt !== null ? `，光环源阵亡后已于 ${fmtSec(lostAt)} 秒撤销。` : '。';
  const uid = item.unit.id;

  if (uid === 1790 || uid === 1792) {
    const rng = uid === 1792 ? 12 : 10;
    const spdPct = uid === 1792 ? 15 : 10;
    if (active) {
      return {
        mech: m,
        baseLabel,
        pillLabel,
        active,
        detail: `为 ${rng} 格内己方民兵系与罗马军提供 +${spdPct}% 移速、+20% 攻速（不含自身，同类不叠加取最优，阵亡即失效）；本行本场最高同时覆盖 ${peak} 名友军${lostTail}`,
      };
    }
    const hasAlly = hasEligibleUnitAuraAlly(item, allEntries);
    const reason = hasAlly ? '本场无合格友军进入光环范围，覆盖 0 名友军（触发 0 次）。' : '本方未编入民兵系或罗马军友军，本场覆盖 0 名友军（触发 0 次）。';
    return {
      mech: m,
      baseLabel,
      pillLabel,
      active,
      detail: `为 ${rng} 格内己方民兵系与罗马军提供 +${spdPct}% 移速、+20% 攻速（不含自身）；${reason}`,
    };
  }

  if (uid === 1954) {
    const detail = active
      ? `为 10 格内非攻城陆地军事友军缩短约 8.7% 攻击间隔（攻速约 +9.5%，不含自身，同源不叠加，阵亡即失效）；本行本场最高同时覆盖 ${peak} 名友军${lostTail}`
      : '为 10 格内非攻城陆地军事友军缩短约 8.7% 攻击间隔（攻速约 +9.5%，不含自身）；本方未编入可受惠的非攻城陆地军事友军，本场覆盖 0 名友军（触发 0 次）。';
    return { mech: m, baseLabel, pillLabel, active, detail };
  }
  if (uid === 1966) {
    const detail = active
      ? `为 10 格内非攻城陆地军事友军（含战车）每秒回复 +0.75 点生命（+45 / 分，不含自身，同源不叠加，阵亡即失效）；本行本场最高同时覆盖 ${peak} 名友军，光环累计为友军回复 ${fmtInt(tel?.auraHealed ?? 0)} 点生命${lostTail}`
      : '为 10 格内非攻城陆地军事友军（含战车）每秒回复 +0.75 点生命（+45 / 分，不含自身）；本方未编入可受惠的非攻城陆地军事友军，本场覆盖 0 名友军（触发 0 次）。';
    return { mech: m, baseLabel, pillLabel, active, detail };
  }
  const detail = active
    ? `为 10 格内非攻城陆地军事友军提供 +15% 移速（不含自身，同源不叠加，阵亡即失效）；本行本场最高同时覆盖 ${peak} 名友军${lostTail}`
    : '为 10 格内非攻城陆地军事友军提供 +15% 移速（不含自身）；本方未编入可受惠的非攻城陆地军事友军，本场覆盖 0 名友军（触发 0 次）。';
  return { mech: m, baseLabel, pillLabel, active, detail };
}

function buildExistingMechanismDetail(m: UnmodeledMechanism, unit: Unit, tel?: ModeledTelemetrySource): string {
  const id = m.sim2dMechId;
  if (id === 'charge-attack') {
    const isComitatenses = m.techId === 884;
    const bonus = isComitatenses ? 5 : (unit.maxCharge ?? 0);
    const dur = isComitatenses ? 20 : (unit.rechargeDuration ?? (unit.maxCharge && unit.rechargeRate ? unit.maxCharge / unit.rechargeRate : 0));
    return `按 ${fmtSec(dur)} 秒周期蓄满 +${fmtInt(bonus)} 额外近战爆发；本场累计触发蓄力重击 ${fmtInt(tel?.chargeHits ?? 0)} 次。`;
  }
  if (id === 'dismount') {
    return `骑乘阵亡后原地生成下马步兵续战并继承本方步兵科技；本场实算下马 ${fmtInt(tel?.dismountCount ?? 0)} 次，下马阶段续战输出 ${fmtInt(tel?.dismountDamage ?? 0)} 点伤害。`;
  }
  if (id === 'regen') {
    return `作战全程按周期持续恢复生命（不超过生命上限）；本场累计回复 ${fmtInt(tel?.regenHealed ?? 0)} 点生命。`;
  }
  if (id === 'armor-strip') {
    return `每次近战命中永久削减目标近/远护甲各 1 点（最低 0，持续至目标阵亡）；本场单名敌军最高被剥除 ${fmtInt(tel?.maxArmorStrippedBySelf ?? 0)} 点护甲。`;
  }
  if (id === 'kill-scaling') {
    const peak = fmtInt(tel?.maxKillStacks ?? 0);
    if (unit.id === 1949 || unit.id === 1951) {
      return `每击杀 1 名敌方军事单位 +1 攻击、+10 生命上限（上限 4 层）；本场单兵最高叠至 +${peak} 层（累计触发 ${fmtInt(tel?.totalKillStacksGained ?? 0)} 次）。`;
    }
    return `每击杀 1 名敌方军事单位 +1 攻击（上限 +4）；本场单兵最高叠至 +${peak} 攻击。`;
  }
  if (id === 'secondary-projectile') {
    const extra = Math.max(
      1,
      (unit.totalProjectiles ?? 1) - 1 + (m.techId || !unit.hasSecondaryProjectile ? (unit.totalProjectiles && unit.totalProjectiles > 1 ? 0 : 1) : 0),
    );
    const dmg = fmtInt(tel?.secondaryDamage ?? 0);
    if (unit.id === 1001 || unit.id === 1003) {
      return `每轮主弹外额外散射 ${extra} 枚全伤弹丸并在 2D 空间独立判定命中；本场散射副弹丸累计造成 ${dmg} 点伤害。`;
    }
    return `每轮主弹后额外发射 ${extra} 枚独立副弹丸并在 2D 空间独立判定命中与护甲；本场副弹丸累计造成 ${dmg} 点伤害。`;
  }
  if (id === 'dodge-shield') {
    const maxC = fmtInt(unit.maxCharge ?? 0);
    const dur = unit.rechargeDuration ?? (unit.maxCharge && unit.rechargeRate ? unit.maxCharge / unit.rechargeRate : 0);
    return `满盾 ${maxC} 层直接吸收远程弹道并按 ${fmtSec(dur)} 秒回充；本场累计拦截 ${fmtInt(tel?.shieldBlocks ?? 0)} 支远程弹道。`;
  }
  if (id === 'hussite-cover') {
    return `敌方远程弹道穿过战车几何投影时，为身后友军减免 50% 伤害；本场累计为后排减免 ${fmtInt(tel?.hussiteMitigated ?? 0)} 点远程伤害。`;
  }
  return m.detail;
}

export function buildModeledMechanismView(
  item: DuelUnmodeledEntry,
  m: UnmodeledMechanism,
  allEntries: readonly DuelUnmodeledInput[],
  tel?: ModeledTelemetrySource,
  opts?: { simSummary?: Sim2dSummary; group?: boolean; mixed?: boolean },
): ModeledMechanismView {
  const baseLabel = modeledBasePillLabel(m, item.unit);
  const id = m.sim2dMechId;

  if (id === 'formation-aura') return buildFormationView(m, baseLabel, tel);
  if (id === 'unit-aura') return buildUnitAuraView(item, m, baseLabel, allEntries, tel);
  if (id === 'melee-shield') {
    const blocks = Math.max(0, Math.round(tel?.meleeShieldBlocks ?? 0));
    const active = blocks > 0;
    const dur = Math.round(item.unit.rechargeDuration ?? (item.unit.maxCharge && item.unit.rechargeRate ? item.unit.maxCharge / item.unit.rechargeRate : 40));
    const detail = active
      ? `开局满充 1 层，每 ${dur} 秒回充，格挡 1 次非投射物近战攻击并完全抵消伤害（不耗敌方蓄力槽）；本行本场累计格挡 ${blocks} 次近战攻击，共抵消 ${fmtInt(tel?.meleeShieldBlockedDamage ?? 0)} 点伤害。`
      : `开局满充 1 层，每 ${dur} 秒回充，仅拦截非投射物近战攻击；本场对手无非投射物近战单位（弓箭与近战投射物不触发），本行触发 0 次（抵消 0 点伤害）。`;
    return { mech: m, baseLabel, pillLabel: active ? baseLabel : `${baseLabel} · 未触发`, active, detail };
  }
  if (id === 'melee-reflection') {
    const hits = Math.max(0, Math.round(tel?.meleeReflectionHits ?? 0));
    const active = hits > 0;
    const detail = active
      ? `受非投射物近战攻击时，按护甲结算后实际伤害的 25% 无视攻击者护甲直接反伤（不递归触发、被格挡归 0 不触发）；本行本场累计触发 ${hits} 次反伤，共反弹 ${fmtInt(tel?.meleeReflectionDamage ?? 0)} 点真实伤害。`
      : '受非投射物近战攻击时反弹 25% 护甲结算后伤害（无视护甲）；本场对手无非投射物近战攻击（远程与近战投射物不触发），本行触发 0 次（反伤 0 点）。';
    return { mech: m, baseLabel, pillLabel: active ? baseLabel : `${baseLabel} · 未触发`, active, detail };
  }

  const statusView = buildStatusChargeMechanismView({
    item,
    m,
    baseLabel,
    allEntries,
    tel,
    simSummary: opts?.simSummary,
    group: opts?.group,
    mixed: opts?.mixed,
  });
  if (statusView) return statusView;

  return {
    mech: m,
    baseLabel,
    pillLabel: baseLabel,
    active: true,
    detail: buildExistingMechanismDetail(m, item.unit, tel),
  };
}

export function collectUniqueHeroLimitNotices(entries: readonly DuelUnmodeledInput[]): UniqueHeroLimitNotice[] {
  const seen = new Set<string>();
  const out: UniqueHeroLimitNotice[] = [];
  for (const e of entries) {
    if (!e.unit.cls.includes(36) || !(e.count && e.count > 1)) continue;
    const key = `${e.side}:${e.unit.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      key,
      heroName: e.unit.zh,
      count: e.count,
      text: `唯一英雄边界提示：游戏内「${e.unit.zh}」全局限造 1 名；当前配置 ${e.count} 名仍按自由配兵推演，但同源光环严格不叠加，场上任意受惠友军至多生效 1 层光环。`,
    });
  }
  return out;
}
