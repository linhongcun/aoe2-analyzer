/**
 * issue 2046：命中状态特效、伤员/低血/阵亡、陆战充能远程与火绳枪 14 项绿卡逐字中文文案与未触发诚实态。
 * 严守体验设计第一部分 §3 逐字稿，1379 正式译名严格写「突袭」（禁写「马隆突袭」）。
 */
import { DAT } from '../../../domain/datEffects';
import { collectDuelUnmodeled, type DuelUnmodeledEntry, type DuelUnmodeledInput, type UnmodeledMechanism } from '../../../domain/duelUnmodeled';
import { getProjectileGuidanceScope } from '../../../domain/duelUnmodeledEco';
import type { Sim2dSummary } from '../../../domain/sim2d/types';
import type { Unit } from '../../../domain/types';
import { fmtNum } from './duelMechLedgerTelemetry';
import type { ModeledMechanismView, ModeledTelemetrySource } from './duelModeledCopy';

const fmtRof = (v: number) => v.toFixed(1);
const fmtSpd = (v: number) => v.toFixed(1);

const MECHANICAL_SIEGE_DAT_CLASSES = new Set([13, 51, 54, 55]);
const SHIP_DAT_CLASSES = new Set([2, 20, 21, 22]);

function isMechanicalSiegeCatalogUnit(u: Unit): boolean {
  if (u.datClass !== undefined) return MECHANICAL_SIEGE_DAT_CLASSES.has(u.datClass);
  return u.cls.includes(20) && !u.cls.includes(8) && !u.cls.includes(30);
}

function isShipCatalogUnit(u: Unit): boolean {
  if (u.datClass !== undefined) return SHIP_DAT_CLASSES.has(u.datClass);
  return u.cls.includes(16);
}

function allOpponentsImmuneOrganic(item: DuelUnmodeledEntry, allEntries: readonly DuelUnmodeledInput[]): boolean {
  const opps = allEntries.filter((e) => e.side !== item.side);
  return opps.length > 0 && opps.every((e) => isMechanicalSiegeCatalogUnit(e.unit) || isShipCatalogUnit(e.unit));
}

function allOpponentsShips(item: DuelUnmodeledEntry, allEntries: readonly DuelUnmodeledInput[]): boolean {
  const opps = allEntries.filter((e) => e.side !== item.side);
  return opps.length > 0 && opps.every((e) => isShipCatalogUnit(e.unit));
}

const CIV_GUIDANCE_MECH: UnmodeledMechanism = {
  kind: 'projectile-guidance',
  pill: '弹丸追踪与提速',
  detail: '当前未计入弹丸对移动目标的追踪提前量与弹丸飞行速度提升（文明加成）；面板与 PK 数值不变，对移动目标与拉扯作战的实际命中表现可能更优。',
  sim2dMechId: 'projectile-guidance',
};

function hasValidCivGuidance(civ: string, unitId: number): boolean {
  const raw = DAT.civProjectileGuidance?.[civ]?.[String(unitId)];
  return typeof raw === 'number' && Number.isFinite(raw) && raw > 0;
}

/** 按原收集器去重序补充文明级弹丸追踪与提速机制，绝不修改原返回值。 */
export function collectDuelUnmodeledWithCivGuidance(
  entries: readonly DuelUnmodeledInput[],
  options: { omitModeledMeleeTrample?: boolean; omitModeledRangedSplash?: boolean; omitModeledPassThrough?: boolean } = {},
): DuelUnmodeledEntry[] {
  const base = collectDuelUnmodeled(entries, options);
  const byKey = new Map(base.map((item) => [`${item.side}:${item.unit.id}`, item]));
  const seen = new Set<string>();
  const out: DuelUnmodeledEntry[] = [];
  for (const entry of entries) {
    const key = `${entry.side}:${entry.unit.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const existing = byKey.get(key);
    if (!hasValidCivGuidance(entry.civ, entry.unit.id)) {
      if (existing) out.push(existing);
      continue;
    }
    if (existing) {
      const hasCiv = existing.mechanisms.some((m) => m.kind === 'projectile-guidance' && m.techId === undefined);
      out.push(hasCiv ? existing : { ...existing, mechanisms: [...existing.mechanisms, CIV_GUIDANCE_MECH] });
    } else {
      out.push({
        side: entry.side,
        badge: entry.badge,
        unit: entry.unit,
        civ: entry.civ,
        mechanisms: [CIV_GUIDANCE_MECH],
        ...(entry.rowIndex !== undefined ? { rowIndex: entry.rowIndex } : {}),
        ...(entry.count !== undefined ? { count: entry.count } : {}),
        ...(entry.fighter ? { fighter: entry.fighter } : {}),
      });
    }
  }
  return out;
}

export function statusChargeBasePillLabel(m: UnmodeledMechanism): string | null {
  const id = m.sim2dMechId;
  const suffix = m.techId && m.pill.includes(' · ') ? m.pill.slice(m.pill.indexOf(' · ')) : '';
  if (id === 'on-hit-dot') return m.techId ? `命中后持续伤害${suffix}` : '命中后持续伤害';
  if (id === 'on-hit-slow') return '命中减速';
  if (id === 'on-hit-attack-speed') return '越战越快';
  if (id === 'damaged-bonus') return m.techId === 1484 ? `失血提高攻击${suffix}` : '对伤员递增伤害';
  if (id === 'low-hp-transform') return '受伤后变形态';
  if (id === 'death-heal') return '同伴阵亡回血';
  if (id === 'ranged-charge') {
    if (m.techId) return `充能远程攻击${suffix}`;
    return m.pill;
  }
  if (id === 'projectile-guidance') return `弹丸追踪与提速${suffix}`;
  return null;
}

export interface StatusCopyContext {
  readonly item: DuelUnmodeledEntry;
  readonly m: UnmodeledMechanism;
  readonly baseLabel: string;
  readonly allEntries: readonly DuelUnmodeledInput[];
  readonly tel?: ModeledTelemetrySource;
  readonly simSummary?: Sim2dSummary;
  readonly group?: boolean;
  readonly mixed?: boolean;
}

export function buildStatusChargeMechanismView(c: StatusCopyContext): ModeledMechanismView | null {
  const { item, m, baseLabel, allEntries, tel, simSummary, group = false, mixed = false } = c;
  const id = m.sim2dMechId;
  const unit = item.unit;

  if (id === 'on-hit-dot') {
    const isPoison = Boolean(m.techId);
    if (isPoison) {
      const triggers = Math.max(0, Math.round(tel?.poisonTriggers ?? 0));
      const dmg = fmtNum(tel?.poisonDamage ?? 0);
      const total = unit.id === 2579 || unit.id === 2581 ? 2 : 5;
      const active = triggers > 0;
      const detail = active
        ? `每次命中附加 15 秒中毒（共 ${total} 点无视护甲持续伤害，独立叠加可致死；对机械攻城器与船只无效）；本行本场累计触发 ${triggers} 次中毒，造成 ${dmg} 点持续伤害。`
        : allOpponentsImmuneOrganic(item, allEntries)
          ? '每次命中附加 15 秒中毒持续伤害；本场对手为机械攻城器或船只（免疫中毒），本行触发 0 次（持续伤害 0 点）。'
          : '每次命中附加 15 秒中毒持续伤害；本行本场未造成有效远程命中，触发 0 次（持续伤害 0 点）。';
      return { mech: m, baseLabel, pillLabel: active ? baseLabel : `${baseLabel} · 未触发`, active, detail };
    }
    const triggers = Math.max(0, Math.round(tel?.bleedTriggers ?? 0));
    const dmg = fmtNum(tel?.bleedDamage ?? 0);
    const active = triggers > 0;
    const detail = active
      ? `每次命中附加 3 秒流血（每秒 3 点，共 9 点无视护甲伤害，独立叠加可致死；对机械攻城器与船只无效）；本行本场累计触发 ${triggers} 次流血，造成 ${dmg} 点持续伤害。`
      : allOpponentsImmuneOrganic(item, allEntries)
        ? '每次命中附加 3 秒流血（共 9 点无视护甲伤害）；本场对手为机械攻城器或船只（免疫流血），本行触发 0 次（持续伤害 0 点）。'
        : '每次命中附加 3 秒流血（共 9 点无视护甲伤害）；本行本场未造成有效近战命中，触发 0 次（持续伤害 0 点）。';
    return { mech: m, baseLabel, pillLabel: active ? baseLabel : `${baseLabel} · 未触发`, active, detail };
  }

  if (id === 'on-hit-slow') {
    const triggers = Math.max(0, Math.round(tel?.slowTriggers ?? 0));
    const uniq = Math.max(0, Math.round(tel?.slowUniqueTargets ?? 0));
    const active = triggers > 0;
    const detail = active
      ? `每次命中使非机械攻城与非船只敌军移速降低 15%，持续 10 秒（不叠加仅刷新时长，到期自动复原）；本行本场累计触发 ${triggers} 次减速（覆盖 ${uniq} 名敌军）。`
      : allOpponentsImmuneOrganic(item, allEntries)
        ? '每次命中使目标移速降低 15%（持续 10 秒）；本场对手为机械攻城器或船只（免疫减速），本行触发 0 次。'
        : '每次命中使目标移速降低 15%（持续 10 秒）；本行本场未造成有效近战命中，触发 0 次。';
    return { mech: m, baseLabel, pillLabel: active ? baseLabel : `${baseLabel} · 未触发`, active, detail };
  }

  if (id === 'on-hit-attack-speed') {
    const triggers = Math.max(0, Math.round(tel?.atkSpeedTriggers ?? 0));
    const peak = Math.max(0, Math.round(tel?.atkSpeedPeakStacks ?? 0));
    const minRof = tel?.atkSpeedMinRof ?? 0;
    const active = triggers > 0 && peak > 0;
    const detail = active
      ? `每次命中使自身攻击间隔缩短 0.2 秒（独立持续 5 秒，基准 ${fmtRof(unit.rof)} 秒动态收敛至 1.0 秒）；本行单兵最高叠至 ${peak} 层（最低间隔 ${fmtRof(minRof)} 秒，累计触发 ${triggers} 次叠层）。`
      : '每次命中缩短 0.2 秒攻击间隔（独立持续 5 秒）；本行本场未造成有效近战命中，触发 0 次。';
    return { mech: m, baseLabel, pillLabel: active ? baseLabel : `${baseLabel} · 未触发`, active, detail };
  }

  if (id === 'damaged-bonus') {
    if (m.techId === 1484) {
      const peak = Math.max(0, Math.round(tel?.hamaskBonusMaxAtk ?? 0));
      const dmg = fmtNum(tel?.hamaskBonusDamage ?? 0);
      const active = peak > 0;
      const detail = active
        ? `步兵自身每损失 10% 生命获得 +1 基础近战攻击（上限 +9）；本行最高触发 +${peak} 攻击，累计造成 ${dmg} 点额外伤害。`
        : '步兵自身每损失 10% 生命获得 +1 基础近战攻击（上限 +9）；本行本场未在失血达 10% 状态下出手，额外伤害 0 点。';
      return { mech: m, baseLabel, pillLabel: active ? baseLabel : `${baseLabel} · 未触发`, active, detail };
    }
    const peak = Math.max(0, Math.round(tel?.damagedBonusMaxAtk ?? 0));
    const dmg = fmtNum(tel?.damagedBonusDamage ?? 0);
    const active = peak > 0;
    const detail = active
      ? `攻击受伤敌军时，目标每损失 15% 生命获得 +1 基础近战攻击（上限 +6）；本行最高触发 +${peak} 攻击，累计造成 ${dmg} 点额外伤害。`
      : '目标每损失 15% 生命获得 +1 基础近战攻击（上限 +6）；本行本场未攻击到失血达 15% 的敌军，额外伤害 0 点。';
    return { mech: m, baseLabel, pillLabel: active ? baseLabel : `${baseLabel} · 未触发`, active, detail };
  }

  if (id === 'death-heal') {
    const zones = Math.max(0, Math.round(tel?.deathHealZones ?? 0));
    const rawHealed = tel?.deathHealHealed ?? 0;
    const healedText = fmtNum(rawHealed);
    const active = zones > 0;
    let detail: string;
    if (active) {
      detail = `同伴阵亡时为 6 格内其他存活格查战士回复生命（每秒约 1.67 点，持续 3 秒，单名阵亡回 5 点，多源不叠加速率）；本行本场触发 ${zones} 次回血圈，累计回复 ${rawHealed > 1e-6 ? healedText : '0'} 点生命。`;
    } else {
      const targetIds = new Set(unit.deathHealDetail?.targetUnits ?? [2562, 2564]);
      const friendlyGuechaCount = allEntries
        .filter((e) => e.side === item.side && targetIds.has(e.unit.id))
        .reduce((s, e) => s + (e.count ?? 1), 0);
      if (!group && !mixed) {
        detail = '同伴阵亡时为 6 格内其他格查战士回复生命；1v1 无友方同伴，本场回复 0 点（群战/混编生效）。';
      } else if (friendlyGuechaCount <= 1) {
        detail = '同伴阵亡时为 6 格内其他格查战士回复生命；本方仅 1 名格查战士，无其他友方同伴，本场回复 0 点。';
      } else {
        detail = '同伴阵亡时为 6 格内其他格查战士回复生命；本场未有同伴阵亡或 6 格内无受伤存活同伴，本场回复 0 点。';
      }
    }
    return { mech: m, baseLabel, pillLabel: active ? baseLabel : `${baseLabel} · 未触发`, active, detail };
  }

  if (id === 'low-hp-transform') {
    const units = Math.max(0, Math.round(tel?.lowHpTransformUnits ?? 0));
    const reverts = Math.max(0, Math.round(tel?.lowHpRevertCount ?? 0));
    const active = units > 0;
    const detail = active
      ? `剩余生命低于 45 点时切换无盾形态（近战攻击 +3、移速 +0.1、远程护甲 -3，攻击间隔不变，回血至 45 点及以上自动复原）；本行本场共 ${units} 名剑士触发低血变身${reverts > 0 ? `，其中 ${reverts} 次回血复原` : ''}。`
      : '剩余生命低于 45 点时切换无盾形态（近战攻击 +3、移速 +0.1、远程护甲 -3）；本行本场无人跌破 45 点生命，触发 0 次。';
    return { mech: m, baseLabel, pillLabel: active ? baseLabel : `${baseLabel} · 未触发`, active, detail };
  }

  if (id === 'ranged-charge') {
    const shots = Math.max(0, Math.round(tel?.rangedChargeShots ?? 0));
    const dmg = fmtNum(tel?.rangedChargeDamage ?? 0);
    const slows = Math.max(0, Math.round(tel?.rangedChargeSlows ?? 0));
    const active = shots > 0;
    const rcp = unit.rangedChargeProjectile;
    let detail: string;
    if (m.techId === 1474 || rcp?.grantedByTechId === 1474) {
      detail = active
        ? `最多蓄 2 层（每层 30 秒），距敌 1–3 格窗口投掷飞斧（伤害继承当前近战面板攻击与加成，投斧交战时长计入产金估算）；本行本场触发 ${shots} 次充能投斧，累计造成 ${dmg} 点远程伤害。`
        : '最多蓄 2 层（每层 30 秒），距敌 1–3 格窗口投掷飞斧；本行本场触发 0 次充能投斧（伤害 0 点）。';
    } else if (rcp?.secondary) {
      detail = active
        ? `每 30 秒蓄满发射 1 发主充能箭 + 5 发副箭（继承铁匠铺、化学、弹道学与帕提亚战术加成）；本行本场触发 ${shots} 次多箭齐射，副箭累计造成 ${dmg} 点伤害。`
        : '每 30 秒蓄满发射 1 发主充能箭 + 5 发副箭；本行本场触发 0 次多箭齐射（副箭伤害 0 点）。';
    } else if (rcp?.onHitSlow) {
      const ownEntry = allEntries.find((e) => e.side === item.side && e.unit.id === unit.id && (e.rowIndex ?? 0) === (item.rowIndex ?? 0));
      const hasMalon = Boolean(ownEntry?.selectedTechs.some((t) => t.id === 1379));
      detail = active
        ? hasMalon
          ? `每 30 秒蓄满发射 1 枚穿透充能掷石绳，沿途命中敌军均附带 10 秒 -15% 减速（普通弹穿透不减速）；本行本场触发 ${shots} 次充能投掷，造成 ${dmg} 点伤害并触发 ${slows} 次减速。`
          : `每 30 秒蓄满发射 1 枚充能掷石绳并附带 10 秒 -15% 命中减速（可被躲箭盾拦截，对攻城器与船只不触发）；本行本场触发 ${shots} 次充能投掷，造成 ${dmg} 点伤害并触发 ${slows} 次减速。`
        : '充能减速弹仅对非攻城、非船只陆地单位生效；本场对手不受影响，本行触发 0 次。';
    } else if (unit.rng > 1) {
      detail = active
        ? `对陆地单位无冷却，每轮连射 3 发全额火箭（继承铁匠铺与化学加成）；本行本场触发 ${shots} 轮多箭齐射，副火箭累计造成 ${dmg} 点伤害。`
        : allOpponentsShips(item, allEntries)
          ? '仅对陆地单位触发每轮 3 发充能齐射；本场对手为船只，本行触发 0 次。'
          : '对陆地单位无冷却，每轮连射 3 发全额火箭；本行本场未发射充能齐射，触发 0 次。';
    } else if ((rcp?.count ?? 1) > 1) {
      const rng = unit.chargeEvent ?? (unit.id === 1903 ? 5 : 4);
      detail = active
        ? `开局满充且每 30 秒回充，距敌 1–${rng} 格窗口连发 3 枚无视生物护甲火矢后接近战；本行本场触发 ${shots} 次充能齐射，累计造成 ${dmg} 点远程爆发伤害。`
        : `开局满充且每 30 秒回充，距敌 1–${rng} 格窗口连发 3 枚无视生物护甲火矢后接近战；本行本场触发 0 次充能齐射（伤害 0 点）。`;
    } else {
      const dur = (unit.rechargeDuration ?? (unit.rechargeRate ? 1 / unit.rechargeRate : 14.9)).toFixed(1);
      detail = active
        ? `开局满充且每 ${dur} 秒回充，距敌 1–6 格窗口投掷 1 枚远程投枪后接近战（继承铁匠铺、化学与弹道学加成，按常规穿刺护甲结算）；本行本场触发 ${shots} 次充能投枪，累计造成 ${dmg} 点远程伤害。`
        : `开局满充且每 ${dur} 秒回充，距敌 1–6 格窗口投掷 1 枚远程投枪后接近战；本行本场触发 0 次充能投枪（伤害 0 点）。`;
    }
    return { mech: m, baseLabel, pillLabel: active ? baseLabel : `${baseLabel} · 未触发`, active, detail };
  }

  if (id === 'projectile-guidance') {
    const scope = m.techEn ? getProjectileGuidanceScope(m.techEn) : undefined;
    const baseSpd = unit.projectileSpeed ?? 0;
    const rawDelta = m.techEn
      ? scope?.unitSpeedDeltas?.[String(unit.id)]
      : DAT.civProjectileGuidance?.[item.civ]?.[String(unit.id)];
    const delta = typeof rawDelta === 'number' && Number.isFinite(rawDelta) && rawDelta > 0 ? rawDelta : 0;
    const boostedSpd = baseSpd + delta;
    const isOrgan = unit.id === 1001 || unit.id === 1003;
    const spdPhrase = isOrgan ? '将主弹与散射副弹丸飞行速度同步由' : '将弹丸飞行速度由';
    const rowSum = simSummary?.[item.side].rows[item.rowIndex ?? 0];
    const fired = rowSum?.shotsFired ?? 0;
    const hit = rowSum?.shotsHit ?? 0;
    const active = fired > 0;
    const detail = active
      ? `已实算弹道对移动目标的追踪提前量，并${spdPhrase} ${fmtSpd(baseSpd)} 格/秒提升至 ${fmtSpd(boostedSpd)} 格/秒（+${fmtSpd(delta)} 格/秒）；本行本场共发射 ${fired} 发，命中 ${hit} 发。`
      : `已启用弹道追踪提前量并${spdPhrase} ${fmtSpd(baseSpd)} 格/秒提升至 ${fmtSpd(boostedSpd)} 格/秒（+${fmtSpd(delta)} 格/秒）；本行本场尚未发射弹丸即阵亡，发射 0 发（命中 0 发）。`;
    return { mech: m, baseLabel, pillLabel: active ? baseLabel : `${baseLabel} · 未触发`, active, detail };
  }

  return null;
}
