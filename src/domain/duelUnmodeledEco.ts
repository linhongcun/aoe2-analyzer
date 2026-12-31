/**
 * issue 1482：单位 PK 未建模机制的纯 eco/充能/作用域谓词（下层无环纯函数模块，仅依赖 datEffects / unitCostAttrs / types）。
 * 100% 由固定 DAT 导出数据驱动，零硬编码单位或科技 ID 白名单。
 */
import { DAT, type DatEco, type DatFile, type DatProjectileGuidanceScope } from './datEffects';
import { matchesScriptedTechUnit, scriptedTechMechanism } from './scriptedUnmodeled';
import type { Tech, Unit } from './types';
import { isUnitCostAttribute } from './unitCostAttrs';

const EPS = 1e-9;

export interface TechChargeGrant {
  chargeType: number;
  chargeEvent: number;
}

function aggregateEcoAttr(eco: readonly DatEco[] | undefined, unitId: number, attr: number) {
  let addSum = 0,
    mulProd = 1,
    maxSet: number | null = null,
    matched = false;
  if (eco?.length) {
    for (const item of eco) {
      if (item.a !== attr || !item.t?.includes(unitId) || typeof item.v !== 'number' || !Number.isFinite(item.v)) continue;
      matched = true;
      if (item.op === 'add') addSum += item.v;
      else if (item.op === 'mul') mulProd *= item.v;
      else if (item.op === 'set') maxSet = maxSet === null ? item.v : Math.max(maxSet, item.v);
    }
  }
  return { matched, addSum, mulProd, maxSet };
}

/** 针对单一属性号独立聚合 eco 效果净值，过滤正负抵消并严格区分 set 0 与正值 set。 */
export function hasPositiveEcoAttr(eco: readonly DatEco[] | undefined, unitId: number, attr: number, minSet: number): boolean {
  const { matched, addSum, mulProd, maxSet } = aggregateEcoAttr(eco, unitId, attr);
  if (!matched) return false;
  return addSum > EPS || mulProd > 1 + EPS || (maxSet !== null && (minSet > EPS ? maxSet >= minSet - EPS : maxSet > EPS));
}

export const hasPositiveSplash = (eco: readonly DatEco[] | undefined, unitId: number) => hasPositiveEcoAttr(eco, unitId, 22, EPS);
export const hasPositiveExtraProjectiles = (eco: readonly DatEco[] | undefined, unitId: number) =>
  hasPositiveEcoAttr(eco, unitId, 102, 1) || hasPositiveEcoAttr(eco, unitId, 107, 1);
export const hasPositiveRegen = (eco: readonly DatEco[] | undefined, unitId: number) => hasPositiveEcoAttr(eco, unitId, 109, EPS);
export const hasProjectilePoison = (techEn: string, unitId: number): boolean => DAT.projectilePoison?.[techEn]?.units.includes(unitId) ?? false;
export const hasProjectilePassThrough = (techEn: string, unitId: number): boolean => DAT.projectilePassThrough?.[techEn]?.units.includes(unitId) ?? false;

/** issue 1509：读取有效投射物追踪/弹速范围（要求 tracking || speed 至少一项为真，支持测试注入 dat）。 */
export function getProjectileGuidanceScope(techEn: string, dat: DatFile = DAT): DatProjectileGuidanceScope | undefined {
  const scope = dat.projectileGuidance?.[techEn];
  return scope && (scope.tracking || scope.speed) ? scope : undefined;
}

export const hasProjectileGuidance = (techEn: string, unitId: number): boolean => getProjectileGuidanceScope(techEn)?.units.includes(unitId) ?? false;

type GuidanceScope = Pick<DatProjectileGuidanceScope, 'tracking' | 'speed'>;
const guidanceMode = (s: GuidanceScope): 0 | 1 | 2 | null => (s.tracking && s.speed ? 0 : s.tracking ? 1 : s.speed ? 2 : null);

export const projectileGuidanceLabel = (scope: GuidanceScope): string | null => {
  const m = guidanceMode(scope);
  return m === null ? null : (['弹丸追踪与提速', '弹丸追踪', '弹丸提速'] as const)[m];
};

export const projectileGuidanceUnitScopeNote = (scope: GuidanceScope): string | null => {
  const m = guidanceMode(scope);
  return m === null
    ? null
    : (
        [
          '研究后该单位投射物具备移动目标追踪并提升飞行速度；面板数值（含移速）与 PK 伤害均未计入。',
          '研究后该单位投射物具备移动目标追踪；面板数值与 PK 伤害均未计入。',
          '研究后该单位投射物飞行速度提升；面板数值（含移速）与 PK 伤害均未计入。',
        ] as const
      )[m];
};

export const projectileGuidanceBuildingScopeNote = (scope: GuidanceScope): string | null => {
  const m = guidanceMode(scope);
  return m === null
    ? null
    : (
        [
          '研究后本建筑投射物具备移动目标追踪并提升飞行速度；面板数值未计入。',
          '研究后本建筑投射物具备移动目标追踪；面板数值未计入。',
          '研究后本建筑投射物飞行速度提升；面板数值未计入。',
        ] as const
      )[m];
};

export const projectileGuidanceDuelDetail = (scope: GuidanceScope, techZh: string): string | null => {
  const m = guidanceMode(scope);
  if (m === null) return null;
  const [what, tail] = (
    [
      ['弹丸对移动目标的追踪提前量与弹丸飞行速度提升', '对移动目标与拉扯作战'],
      ['弹丸对移动目标的追踪提前量', '对移动目标与拉扯作战'],
      ['弹丸飞行速度提升', '对移动目标与远距离交火'],
    ] as const
  )[m];
  return `当前未计入${what}（已选科技「${techZh}」；未勾选该科技时本项不会触发）；面板与 PK 数值不变，${tail}的实际命中表现可能更优。`;
};

function applySeqOp(val: number, op: string, v: number): [number, boolean] {
  if (op === 'set') return [v, true];
  if (op === 'add') return [val + v, true];
  if (op === 'mul') return [val * v, true];
  return [val, false];
}

function hasAnyUnitMatchingAttr(eco: readonly DatEco[] | undefined, attr: number, pred: (unitId: number) => boolean): boolean {
  if (!eco?.length) return false;
  const unitIds = new Set<number>();
  for (const item of eco) if (item.a === attr && item.t?.length) for (const id of item.t) unitIds.add(id);
  for (const id of unitIds) if (pred(id)) return true;
  return false;
}

/** issue 1482 / issue 2045：按命令顺序解析近战伤害反弹比例（a:118），支持后续 set 0 / mul 0 / 负 add 抵消。 */
export function resolveDamageReflectionRatio(eco: readonly DatEco[] | undefined, unitId: number): number {
  if (!eco?.length) return 0;
  let matched = false,
    val = 0;
  for (const item of eco) {
    if (item.a !== 118 || !item.t?.includes(unitId) || typeof item.v !== 'number' || !Number.isFinite(item.v)) continue;
    const [next, hit] = applySeqOp(val, item.op, item.v);
    if (hit) {
      matched = true;
      val = next;
    }
  }
  return matched && Number.isFinite(val) && val > EPS ? val : 0;
}

/** issue 1482：按命令顺序检测近战伤害反弹（a:118），支持后续 set 0 / mul 0 / 负 add 抵消。 */
export function hasPositiveDamageReflection(eco: readonly DatEco[] | undefined, unitId: number): boolean {
  return resolveDamageReflectionRatio(eco, unitId) > EPS;
}

export const hasAnyPositiveDamageReflection = (eco: readonly DatEco[] | undefined): boolean =>
  hasAnyUnitMatchingAttr(eco, 118, (id) => hasPositiveDamageReflection(eco, id));

/** issue 1482：解析科技赋予的充能攻击（a:62 chargeType 与伴生 a:61 chargeEvent），严格要求固有 baseChargeType <= 0。 */
export function resolveTechChargeGrant(eco: readonly DatEco[] | undefined, unitId: number, baseChargeType = 0): TechChargeGrant | null {
  if (!eco?.length || typeof baseChargeType !== 'number' || !Number.isFinite(baseChargeType) || baseChargeType > EPS) return null;
  let hasChargeTypeCmd = false,
    ct = 0,
    ce = 0;
  for (const item of eco) {
    if (!item.t?.includes(unitId) || typeof item.v !== 'number' || !Number.isFinite(item.v)) continue;
    if (item.a === 62) {
      const [next, hit] = applySeqOp(ct, item.op, item.v);
      if (hit) {
        hasChargeTypeCmd = true;
        ct = next;
      }
    } else if (item.a === 61) {
      [ce] = applySeqOp(ce, item.op, item.v);
    }
  }
  const chargeType = Number.isFinite(ct) ? Math.trunc(ct) : 0;
  return !hasChargeTypeCmd || chargeType <= 0 ? null : { chargeType, chargeEvent: Number.isFinite(ce) ? Math.trunc(ce) : 0 };
}

export const hasAnyPositiveTechCharge = (eco: readonly DatEco[] | undefined): boolean =>
  hasAnyUnitMatchingAttr(eco, 62, (id) => resolveTechChargeGrant(eco, id, 0) !== null);

/** issue 1482：单发充能远程抑制冗余「额外弹矢」（零硬编码 ID）。 */
export function isSingleShotChargeProjectileEco(eco: readonly DatEco[] | undefined, unitId: number, techCharge: TechChargeGrant | null): boolean {
  if (!eco?.length || !techCharge || (techCharge.chargeType !== 6 && techCharge.chargeType !== 7)) return false;
  if (hasPositiveEcoAttr(eco, unitId, 102, 1)) return false;
  const { matched, addSum, mulProd, maxSet } = aggregateEcoAttr(eco, unitId, 107);
  return matched && addSum <= EPS && mulProd <= 1 + EPS && maxSet !== null && maxSet >= 1 - EPS && maxSet <= 1 + EPS;
}

/** 统一裁剪按固定数据限定单位作用域的未建模科技。 */
export function keepsScopedUnmodeledTech(
  tech: Tech | undefined,
  civ: string | undefined,
  unitId: number,
  baseChargeType = 0,
  unitCls?: readonly number[],
): boolean {
  if (!tech) return true;
  const poison = DAT.projectilePoison?.[tech.en];
  const passThrough = DAT.projectilePassThrough?.[tech.en];
  const guidance = getProjectileGuidanceScope(tech.en);
  const scripted = scriptedTechMechanism(tech.en);
  const datTech = DAT.techs[tech.en];
  const eco = datTech?.eco;
  if (!poison && !passThrough && !guidance && !scripted && !hasAnyPositiveDamageReflection(eco) && !hasAnyPositiveTechCharge(eco)) return true;
  if (civ !== undefined && !tech.civs.includes(civ)) return false;
  return Boolean(
    poison?.units.includes(unitId) ||
    passThrough?.units.includes(unitId) ||
    guidance?.units.includes(unitId) ||
    (scripted && matchesScriptedTechUnit(scripted, unitId, unitCls)) ||
    hasPositiveDamageReflection(eco, unitId) ||
    resolveTechChargeGrant(eco, unitId, baseChargeType) !== null ||
    hasPositiveExtraProjectiles(eco, unitId) ||
    hasPositiveSplash(eco, unitId) ||
    hasPositiveRegen(eco, unitId) ||
    eco?.some((item) => isUnitCostAttribute(item.a) && item.t?.includes(unitId)) ||
    datTech?.rules.some((r) => !r.b && r.t.includes(unitId)),
  );
}

/** .dat charge_target 位掩码（步/骑/弓/骑射/僧/民/攻城 = 0xBF；船只 = 0x40；建筑 = 0x100；护甲类 16 = 船只）。 */
export function allowsRangedChargeTarget(
  unit: Pick<Unit, 'chargeTarget' | 'cls'>,
  opponents?: readonly Unit[],
  opponentHasBuildings?: boolean,
): boolean {
  const target = unit.chargeTarget;
  if (typeof target !== 'number' || !Number.isInteger(target) || target <= 0) return true;
  if ((target & 0xbf) !== 0) return true;
  const hasKnownOpponent = (opponents !== undefined && opponents.length > 0) || opponentHasBuildings === true;
  if (hasKnownOpponent) {
    if (opponentHasBuildings === true && (target & 0x100) !== 0) return true;
    return (target & 0x40) !== 0 && Boolean(opponents?.some((o) => o.cls.includes(16)));
  }
  return (target & 0x40) !== 0 && unit.cls.includes(16);
}
