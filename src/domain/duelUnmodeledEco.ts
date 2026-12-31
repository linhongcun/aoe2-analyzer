/**
 * issue 1482：单位 PK 未建模机制的纯 eco/充能/作用域谓词（下层无环纯函数模块，仅依赖 datEffects / unitCostAttrs / types）。
 * 100% 由固定 DAT 导出数据驱动，零硬编码单位或科技 ID 白名单。
 */
import { DAT, type DatEco, type DatFile, type DatProjectileGuidanceScope } from './datEffects';
import { matchesScriptedTechUnit, matchesShipOrBuildingTarget, scriptedTechMechanism } from './scriptedUnmodeled';
import type { Tech, Unit } from './types';
import { isUnitCostAttribute } from './unitCostAttrs';

const EPS = 1e-9;

export interface TechChargeGrant {
  chargeType: number;
  chargeEvent: number;
}

const isUnitEco = (item: DatEco, unitId: number): item is DatEco & { v: number } =>
  Boolean(item.t?.includes(unitId) && typeof item.v === 'number' && Number.isFinite(item.v));

function aggregateEcoAttr(eco: readonly DatEco[] | undefined, unitId: number, attr: number): readonly [number, number, number | null] | null {
  let addSum = 0, mulProd = 1, maxSet: number | null = null, matched = false;
  if (eco?.length) {
    for (const item of eco) {
      if (item.a !== attr || !isUnitEco(item, unitId)) continue;
      matched = true;
      if (item.op === 'add') addSum += item.v;
      else if (item.op === 'mul') mulProd *= item.v;
      else if (item.op === 'set') maxSet = maxSet === null ? item.v : Math.max(maxSet, item.v);
    }
  }
  return matched ? [addSum, mulProd, maxSet] : null;
}

/** 针对单一属性号独立聚合 eco 效果净值，过滤正负抵消并严格区分 set 0 与正值 set。 */
export function hasPositiveEcoAttr(eco: readonly DatEco[] | undefined, unitId: number, attr: number, minSet: number): boolean {
  const agg = aggregateEcoAttr(eco, unitId, attr);
  if (!agg) return false;
  const [addSum, mulProd, maxSet] = agg;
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
function formatGuidance(s: GuidanceScope, kind: 0 | 1 | 2 | 3, techZh?: string): string | null {
  const { tracking: t, speed: p } = s;
  if (!t && !p) return null;
  if (kind === 0) return `弹丸${t ? (p ? '追踪与提速' : '追踪') : '提速'}`;
  const core = t && p ? '具备移动目标追踪并提升飞行速度' : t ? '具备移动目标追踪' : '飞行速度提升';
  if (kind === 1) return `研究后该单位投射物${core}；面板数值${p ? '（含移速）' : ''}与 PK 伤害均未计入。`;
  if (kind === 2) return `研究后本建筑投射物${core}；面板数值未计入。`;
  const what = t && p ? '对移动目标的追踪提前量与弹丸飞行速度提升' : t ? '对移动目标的追踪提前量' : '飞行速度提升';
  return `当前未计入弹丸${what}（已选科技「${techZh}」；未勾选该科技时本项不会触发）；面板与 PK 数值不变，对移动目标与${t ? '拉扯作战' : '远距离交火'}的实际命中表现可能更优。`;
}
export const projectileGuidanceLabel = (s: GuidanceScope): string | null => formatGuidance(s, 0);
export const projectileGuidanceUnitScopeNote = (s: GuidanceScope): string | null => formatGuidance(s, 1);
export const projectileGuidanceBuildingScopeNote = (s: GuidanceScope): string | null => formatGuidance(s, 2);
export const projectileGuidanceDuelDetail = (s: GuidanceScope, techZh: string): string | null => formatGuidance(s, 3, techZh);

function reduceSeqEcoAttr(eco: readonly DatEco[] | undefined, unitId: number, attr: number): number | null {
  let matched = false, val = 0;
  for (const item of eco ?? []) {
    if (item.a !== attr || !isUnitEco(item, unitId)) continue;
    const op = item.op;
    if (op === 'set') { matched = true; val = item.v; }
    else if (op === 'add') { matched = true; val += item.v; }
    else if (op === 'mul') { matched = true; val *= item.v; }
  }
  return matched && Number.isFinite(val) ? val : null;
}

function hasAnyUnitMatchingAttr(eco: readonly DatEco[] | undefined, attr: number, pred: (unitId: number) => boolean): boolean {
  if (!eco?.length) return false;
  const seen = new Set<number>();
  for (const item of eco) {
    if (item.a !== attr || !item.t?.length) continue;
    for (const id of item.t) {
      if (seen.has(id)) continue;
      seen.add(id);
      if (pred(id)) return true;
    }
  }
  return false;
}

/** issue 1482 / issue 2045：按命令顺序解析近战伤害反弹比例（a:118），支持后续 set 0 / mul 0 / 负 add 抵消。 */
export function resolveDamageReflectionRatio(eco: readonly DatEco[] | undefined, unitId: number): number {
  const val = eco?.length ? reduceSeqEcoAttr(eco, unitId, 118) : null;
  return val !== null && val > EPS ? val : 0;
}

/** issue 1482：按命令顺序检测近战伤害反弹（a:118），支持后续 set 0 / mul 0 / 负 add 抵消。 */
export const hasPositiveDamageReflection = (eco: readonly DatEco[] | undefined, unitId: number): boolean =>
  resolveDamageReflectionRatio(eco, unitId) > EPS;

export const hasAnyPositiveDamageReflection = (eco: readonly DatEco[] | undefined): boolean =>
  hasAnyUnitMatchingAttr(eco, 118, (id) => hasPositiveDamageReflection(eco, id));

/** issue 1482：解析科技赋予的充能攻击（a:62 chargeType 与伴生 a:61 chargeEvent），严格要求固有 baseChargeType <= 0。 */
export function resolveTechChargeGrant(eco: readonly DatEco[] | undefined, unitId: number, baseChargeType = 0): TechChargeGrant | null {
  if (!eco?.length || typeof baseChargeType !== 'number' || !Number.isFinite(baseChargeType) || baseChargeType > EPS) return null;
  const ct = reduceSeqEcoAttr(eco, unitId, 62);
  const chargeType = ct !== null ? Math.trunc(ct) : 0;
  if (chargeType <= 0) return null;
  const ce = reduceSeqEcoAttr(eco, unitId, 61);
  return { chargeType, chargeEvent: ce !== null ? Math.trunc(ce) : 0 };
}

export const hasAnyPositiveTechCharge = (eco: readonly DatEco[] | undefined): boolean =>
  hasAnyUnitMatchingAttr(eco, 62, (id) => resolveTechChargeGrant(eco, id, 0) !== null);

/** issue 1482：单发充能远程抑制冗余「额外弹矢」（零硬编码 ID）。 */
export function isSingleShotChargeProjectileEco(eco: readonly DatEco[] | undefined, unitId: number, techCharge: TechChargeGrant | null): boolean {
  if (!eco?.length || !techCharge || (techCharge.chargeType !== 6 && techCharge.chargeType !== 7) || hasPositiveEcoAttr(eco, unitId, 102, 1)) return false;
  const agg = aggregateEcoAttr(eco, unitId, 107);
  return agg !== null && agg[0] <= EPS && agg[1] <= 1 + EPS && agg[2] !== null && agg[2] >= 1 - EPS && agg[2] <= 1 + EPS;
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
  const t = unit.chargeTarget;
  if (typeof t !== 'number' || !Number.isInteger(t) || t <= 0 || (t & 0xbf) !== 0) return true;
  return matchesShipOrBuildingTarget((t & 0x40) !== 0, (t & 0x100) !== 0, Boolean(opponents?.length) || opponentHasBuildings === true, unit, opponents, opponentHasBuildings);
}
