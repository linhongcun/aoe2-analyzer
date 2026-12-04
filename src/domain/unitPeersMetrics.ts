/** Issue 1811 同类对照指标行纯函数构建。所有攻击类别读取先经 safeAtks 清洗，兼容受损目录投影。 */
import { mainAttackType, unitHasNormalAttack } from './duelFighter';
import { formatHp } from './hpFormat';
import { unitTrainCount } from './trainBatch';
import type { Cost, Unit, UnitForm } from './types';
import type { UnitPeerArchetype } from './unitPeersCatalog';

export type PeerMetricTemplate = 'melee' | 'ranged' | 'siege' | 'naval' | 'religious';

export interface PeerMetricTextPart {
  readonly text: string;
  readonly num?: boolean;
  readonly nowrap?: boolean;
}

export interface PeerMetricCell {
  readonly text: string;
  readonly sub?: string;
  readonly parts: readonly PeerMetricTextPart[];
  readonly subParts?: readonly PeerMetricTextPart[];
  readonly empty: boolean;
  readonly diffSignature: string;
  readonly changed: boolean;
}

export interface PeerMetricRow {
  readonly key: string;
  readonly label: string;
  readonly cells: readonly PeerMetricCell[];
}

export interface PeerMetricColumnInput {
  readonly unit: Unit;
  readonly owner: Unit;
  readonly isSubform: boolean;
  readonly formKind?: UnitForm['kind'];
}

/** 过滤受损攻击类别，供 mainAttackType / unitHasNormalAttack 与加成提取统一使用。 */
export function safeAtks(u: Pick<Unit, 'atks'>): [string, number][] {
  if (!Array.isArray(u.atks)) return [];
  return u.atks.filter(
    (pair): pair is [string, number] => Array.isArray(pair) && typeof pair[0] === 'string' && typeof pair[1] === 'number' && Number.isFinite(pair[1]),
  );
}

export function resolvePeerMetricTemplate(unitId: number, archetype: UnitPeerArchetype): PeerMetricTemplate {
  if (archetype === 'religious') return 'religious';
  if (archetype.startsWith('sg_')) return 'siege';
  if (archetype.startsWith('nv_')) return 'naval';
  if (archetype === 'inf_ranged_melee' || archetype.startsWith('rng_') || [282, 556, 2708, 2709].includes(unitId)) return 'ranged';
  return 'melee';
}

const text = (value: string): PeerMetricTextPart => ({ text: value });
const num = (value: string): PeerMetricTextPart => ({ text: value, num: true, nowrap: true });
const nw = (value: string): PeerMetricTextPart => ({ text: value, nowrap: true });
const joinParts = (parts: readonly PeerMetricTextPart[]) => parts.map((part) => part.text).join('');

function cell(parts: readonly PeerMetricTextPart[], subParts?: readonly PeerMetricTextPart[], diffSignature?: string): PeerMetricCell {
  const main = joinParts(parts);
  const sub = subParts?.length ? joinParts(subParts) : undefined;
  return {
    text: main,
    ...(sub !== undefined ? { sub } : {}),
    parts,
    ...(subParts?.length ? { subParts } : {}),
    empty: !main && !sub,
    diffSignature: diffSignature ?? `${main}|${sub ?? ''}`,
    changed: false,
  };
}

const emptyCell = () => cell([], undefined, 'empty');
const fmt = (value: number) => String(Math.round(value * 100) / 100);
const dashed = (signature = 'dash') => cell([text('—')], undefined, signature);

const RESOURCE_ORDER = ['Food', 'Wood', 'Gold', 'Stone'] as const;
const RESOURCE_SHORT_ZH: Record<string, string> = { Food: '食', Wood: '木', Gold: '金', Stone: '石' };

function costEntries(cost: Cost): readonly [string, number][] {
  const rows: [string, number][] = [];
  for (const key of RESOURCE_ORDER) {
    const value = cost[key];
    if (typeof value === 'number' && value > 0) rows.push([key, value]);
  }
  for (const [key, value] of Object.entries(cost)) {
    if (!(RESOURCE_ORDER as readonly string[]).includes(key) && typeof value === 'number' && value > 0) rows.push([key, value]);
  }
  return rows;
}

function costCell(input: PeerMetricColumnInput): PeerMetricCell {
  const source = input.isSubform ? input.owner : input.unit;
  const entries = costEntries(source.cost);
  if (!entries.length) {
    if (input.unit.id === 1260) return cell([nw('免费召唤（无训练价）')], undefined, 'free-summon');
    return emptyCell();
  }
  const parts: PeerMetricTextPart[] = [];
  entries.forEach(([key, value], index) => {
    if (index) parts.push(text(' '));
    parts.push(num(`${fmt(value)} ${RESOURCE_SHORT_ZH[key] ?? key}`));
  });
  const subParts: PeerMetricTextPart[] = [];
  if (input.isSubform) subParts.push(nw('归属原单位'));
  else if (unitTrainCount(input.unit) > 1) subParts.push(nw('每对 '), num(`${unitTrainCount(input.unit)} 只`));
  const signature = entries.map(([key, value]) => `${key}:${value}`).join(',') + `|tc${input.isSubform ? 1 : unitTrainCount(input.unit)}`;
  return cell(parts, subParts, signature);
}

const hpCell = ({ unit }: PeerMetricColumnInput) => cell([num(formatHp(unit.hp))], undefined, `hp:${unit.hp}`);
const armorCell = ({ unit }: PeerMetricColumnInput) => cell([num(`${fmt(unit.ma)} / ${fmt(unit.pa)}`)], undefined, `armor:${unit.ma}/${unit.pa}`);
const speedCell = ({ unit }: PeerMetricColumnInput) => cell([num(fmt(unit.spd))], undefined, `spd:${unit.spd}`);

function positiveBonuses(unit: Unit): readonly [string, number][] {
  return safeAtks(unit).filter(([name, amount]) => name !== '近战' && name !== '穿刺' && amount > 0);
}

function attackCell({ unit }: PeerMetricColumnInput): PeerMetricCell {
  if (!unitHasNormalAttack({ atks: safeAtks(unit) })) return emptyCell();
  const type = mainAttackType({ atks: safeAtks(unit), rng: unit.rng });
  const parts: PeerMetricTextPart[] = [text(`${type} `), num(fmt(unit.atk))];
  if ((unit.totalProjectiles ?? 1) > 1 && !unit.hasSecondaryProjectile) parts.push(text(' '), num(`×${unit.totalProjectiles}`));
  const subParts: PeerMetricTextPart[] = [];
  if ((unit.totalProjectiles ?? 1) > 1 && unit.hasSecondaryProjectile) subParts.push(nw('含副弹丸，共 '), num(`${unit.totalProjectiles} 支`));
  if (unit.formOrigin?.kind === 'barrage' && (unit.accuracyDispersion ?? 0) > 0) {
    if (subParts.length) subParts.push(text('；'));
    subParts.push(nw('掩护散射'));
  }
  return cell(parts, subParts, `${type}:${unit.atk}|tp${unit.totalProjectiles ?? 1}|sec${unit.hasSecondaryProjectile ? 1 : 0}|${joinParts(subParts)}`);
}

const meleeAttackCell = ({ unit }: PeerMetricColumnInput) =>
  unitHasNormalAttack({ atks: safeAtks(unit) }) ? cell([num(fmt(unit.atk))], undefined, `atk:${unit.atk}`) : emptyCell();

function hasMixedDamage(template: PeerMetricTemplate, columns: readonly PeerMetricColumnInput[]): boolean {
  if (template !== 'melee') return false;
  return columns.some(({ unit }) => {
    const atks = safeAtks(unit);
    return unitHasNormalAttack({ atks }) && mainAttackType({ atks, rng: unit.rng }) !== '近战';
  });
}

function mixedMeleeAttackCell({ unit }: PeerMetricColumnInput): PeerMetricCell {
  const atks = safeAtks(unit);
  if (!unitHasNormalAttack({ atks })) return emptyCell();
  const type = mainAttackType({ atks, rng: unit.rng });
  const parts: PeerMetricTextPart[] = [num(`${type} ${fmt(unit.atk)}`)];
  if ((unit.totalProjectiles ?? 1) > 1 && !unit.hasSecondaryProjectile) {
    parts.push(text(' '), num(`×${unit.totalProjectiles}`));
  }
  const subParts: PeerMetricTextPart[] = [];
  if (unit.rng > 1) {
    subParts.push(num(`射程 ${fmt(unit.rng)} ·`), text(' '), num(`命中 ${fmt(unit.acc)}%`));
  }
  if ((unit.totalProjectiles ?? 1) > 1 && unit.hasSecondaryProjectile) {
    if (subParts.length) subParts.push(text('；'));
    subParts.push(nw('含副弹丸，共 '), num(`${unit.totalProjectiles} 支`));
  }
  if (unit.formOrigin?.kind === 'barrage' && (unit.accuracyDispersion ?? 0) > 0) {
    if (subParts.length) subParts.push(text('；'));
    subParts.push(nw('掩护散射'));
  }
  const tp = unit.totalProjectiles ?? 1;
  const sec = unit.hasSecondaryProjectile ? 1 : 0;
  const rngSig = unit.rng > 1 ? `r${unit.rng}:a${unit.acc}` : 'r0';
  return cell(parts, subParts, `mixed:${type}:${unit.atk}|tp${tp}|sec${sec}|${rngSig}|${joinParts(subParts)}`);
}

function rangeCell({ unit }: PeerMetricColumnInput): PeerMetricCell {
  if (unit.rng <= 0) return cell([num('0')], [nw('近战接触攻击')], `range:${unit.rng}|melee`);
  const sub = unit.minr > 0 ? [nw('最小 '), num(fmt(unit.minr))] : undefined;
  return cell([num(fmt(unit.rng))], sub, `range:${unit.rng}|min${unit.minr}`);
}

function accuracyCell({ unit }: PeerMetricColumnInput): PeerMetricCell {
  if (unit.rng <= 1) return dashed('accuracy-melee');
  if (unit.acc === 0) return cell([num('0%')], [nw('散射/溅射')], 'accuracy-zero-special');
  return cell([num(`${fmt(unit.acc)}%`)], undefined, `accuracy:${unit.acc}`);
}

function intervalCell({ unit }: PeerMetricColumnInput): PeerMetricCell {
  if (unit.rof <= 0 && unitHasNormalAttack({ atks: safeAtks(unit) })) return cell([nw('一次性自爆')], undefined, 'suicide');
  return unit.rof > 0 ? cell([num(`${fmt(unit.rof)} 秒`)], undefined, `rof:${unit.rof}`) : emptyCell();
}

function mechanismItems(unit: Unit): string[] {
  const items = positiveBonuses(unit).map(([name, amount]) => `对${name} +${fmt(amount)}`);
  const ca = unit.combatAbility ?? 0;
  if (ca & 1) items.push('无视护甲');
  if (ca & 4) items.push('攻击降甲');
  if (unit.blast > 0) items.push(`溅射 ${fmt(unit.blast)}`);
  if (unit.regenRate) items.push(`自回 ${fmt(unit.regenRate)}/分`);
  if (unit.onHitEffect === 'dot') items.push('流血伤害');
  else if (unit.onHitEffect === 'slow') items.push('命中减速');
  else if (unit.onHitEffect === 'attack-speed') items.push('叠加攻速');
  if (unit.damagedTargetBonus) items.push('对残血增伤');
  if (unit.lowHpTransform) items.push('低血破盾');
  if (unit.chargeMultiProjectiles) items.push('充能齐射');
  else if (unit.chargeType === 4) items.push(`格挡箭矢(${fmt(unit.maxCharge ?? 0)})`);
  else if (unit.chargeType === 5) items.push('格挡近战');
  else if (unit.chargeType === 1 || unit.chargeType === 3) items.push(`充能 +${fmt(unit.maxCharge ?? 0)}`);
  else if (unit.chargeType === 6) items.push('远程充能');
  if (ca & 32) items.push('光环增益');
  if (ca & 64) items.push('集群加攻');
  return items;
}

function phraseCell(items: readonly string[]): PeerMetricCell {
  if (!items.length) return emptyCell();
  const parts: PeerMetricTextPart[] = [];
  items.forEach((item, index) => {
    if (index) parts.push(text('、'));
    parts.push(nw(item));
  });
  return cell(parts, undefined, items.join('、'));
}

const meleeMechanismCell = ({ unit }: PeerMetricColumnInput) => phraseCell(mechanismItems(unit));

const BUILDING_CLASSES = new Set(['所有建筑', '标准建筑', '石质防御', '城墙/城门', '城堡']);

function siegeBuildingCell({ unit }: PeerMetricColumnInput): PeerMetricCell {
  const items = positiveBonuses(unit)
    .filter(([name]) => BUILDING_CLASSES.has(name))
    .map(([name, amount]) => `${name} +${fmt(amount)}`);
  return phraseCell(items);
}

const CONFIRMED_SIEGE_GARRISON = new Set([1258, 422, 548]);

function siegeSpecialCell({ unit }: PeerMetricColumnInput): PeerMetricCell {
  const items: string[] = [];
  if (unit.blast > 0) items.push(`溅射 ${fmt(unit.blast)}`);
  if (unit.projectilePassThrough) items.push('直线穿透');
  if (CONFIRMED_SIEGE_GARRISON.has(unit.id) && (unit.garrisonCapacity ?? 0) > 0) items.push(`驻军 ${unit.garrisonCapacity}`);
  return phraseCell(items);
}

const NAVAL_SHIP_CLASSES = new Set(['船只', '远程战船', '喷火船']);

function navalBonusCell({ unit }: PeerMetricColumnInput): PeerMetricCell {
  const items = positiveBonuses(unit)
    .filter(([name]) => NAVAL_SHIP_CLASSES.has(name) || BUILDING_CLASSES.has(name))
    .map(([name, amount]) => `对${name} +${fmt(amount)}`);
  if (unit.rof <= 0 && unit.blast > 0) items.push(`自爆溅射 ${fmt(unit.blast)}`);
  if (unit.chargeMultiProjectiles) items.push('充能齐射');
  return phraseCell(items);
}

function religiousAttackCell({ unit }: PeerMetricColumnInput): PeerMetricCell {
  if (!unitHasNormalAttack({ atks: safeAtks(unit) })) return cell([nw(`射程 ${fmt(unit.rng)}`)], [nw('无普通攻击')], `religious-range:${unit.rng}`);
  const type = mainAttackType({ atks: safeAtks(unit), rng: unit.rng });
  return cell([text(`${type} `), num(fmt(unit.atk))], [nw(`射程 ${fmt(unit.rng)}`)], `religious-attack:${type}:${unit.atk}|${unit.rng}`);
}

function religiousAbilityCell({ unit }: PeerMetricColumnInput): PeerMetricCell {
  const ability =
    unit.id === 125
      ? '步行招降、治疗、可收集圣物'
      : unit.id === 775
        ? '骑乘招降、治疗、可收集圣物；高移速短射程'
        : unit.id === 1811
          ? '近战步兵、治疗、可收集圣物；不可招降'
          : '';
  return ability ? cell([text(ability)], undefined, ability) : emptyCell();
}

type RowKind = 'required' | 'optional';

function makeRows(
  columns: readonly PeerMetricColumnInput[],
  definitions: readonly { key: string; label: string; kind: RowKind; build: (input: PeerMetricColumnInput) => PeerMetricCell }[],
): PeerMetricRow[] {
  return definitions.flatMap((definition) => {
    const cells = columns.map(definition.build);
    if (definition.kind === 'optional' && cells.every((item) => item.empty)) return [];
    return [{ key: definition.key, label: definition.label, cells }];
  });
}

function markMultiformChanges(rows: readonly PeerMetricRow[], isMultiform: boolean): PeerMetricRow[] {
  if (!isMultiform) return [...rows];
  return rows.map((row) => ({
    ...row,
    cells: row.cells.map((item, index) =>
      index === 1 && row.cells[0] && item.diffSignature !== row.cells[0].diffSignature ? { ...item, changed: true } : item,
    ),
  }));
}

/** 按生态位模板构建 6–7 行对照指标；可选行全列为空时整行省略。 */
export function buildPeerMetricRows(
  archetype: UnitPeerArchetype,
  template: PeerMetricTemplate,
  columns: readonly PeerMetricColumnInput[],
  isMultiform: boolean,
): PeerMetricRow[] {
  const commonCost = { key: 'cost', label: '造价', kind: 'required' as const, build: costCell };
  const hp = { key: 'hp', label: '生命值', kind: 'required' as const, build: hpCell };
  const armor = { key: 'armor', label: '近 / 远护甲', kind: 'required' as const, build: armorCell };
  const speed = { key: 'speed', label: '移动速度', kind: 'required' as const, build: speedCell };
  let rows: PeerMetricRow[];
  if (template === 'religious') {
    rows = makeRows(columns, [
      commonCost,
      hp,
      { key: 'attack-range', label: '射程 / 攻击', kind: 'required', build: religiousAttackCell },
      armor,
      speed,
      { key: 'ability', label: '核心能力摘要', kind: 'required', build: religiousAbilityCell },
    ]);
  } else if (template === 'ranged') {
    rows = makeRows(columns, [
      commonCost,
      hp,
      { key: 'attack', label: '攻击力', kind: 'required', build: attackCell },
      { key: 'range', label: '基础射程', kind: 'required', build: rangeCell },
      armor,
      { key: 'accuracy', label: '命中率', kind: 'required', build: accuracyCell },
      speed,
    ]);
  } else if (template === 'siege') {
    const suicide = archetype === 'sg_suicide';
    rows = makeRows(columns, [
      commonCost,
      hp,
      { key: 'attack', label: '攻击力', kind: 'required', build: attackCell },
      suicide
        ? { key: 'interval', label: '攻击间隔', kind: 'required' as const, build: intervalCell }
        : { key: 'range', label: '射程', kind: 'required' as const, build: rangeCell },
      armor,
      { key: 'building-bonus', label: '对建筑加成', kind: 'optional', build: siegeBuildingCell },
      { key: 'special', label: '溅射 / 穿透 / 驻军', kind: 'optional', build: siegeSpecialCell },
    ]);
  } else if (template === 'naval') {
    const demo = archetype === 'nv_demo';
    rows = makeRows(columns, [
      commonCost,
      hp,
      { key: 'attack', label: '攻击力', kind: 'required', build: attackCell },
      demo
        ? { key: 'interval', label: '攻击间隔', kind: 'required' as const, build: intervalCell }
        : { key: 'range', label: '射程', kind: 'required' as const, build: rangeCell },
      armor,
      speed,
      { key: 'ship-building-bonus', label: '对船 / 对建筑加成', kind: 'optional', build: navalBonusCell },
    ]);
  } else {
    const mixed = hasMixedDamage(template, columns);
    rows = makeRows(columns, [
      commonCost,
      hp,
      {
        key: 'attack',
        label: mixed ? '攻击力' : '近战攻击',
        kind: 'required',
        build: mixed ? mixedMeleeAttackCell : meleeAttackCell,
      },
      armor,
      speed,
      { key: 'interval', label: '攻击间隔', kind: 'required', build: intervalCell },
      { key: 'mechanics', label: '加成与机制', kind: 'optional', build: meleeMechanismCell },
    ]);
  }
  return markMultiformChanges(rows, isMultiform);
}
