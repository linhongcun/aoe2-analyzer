/** 同类对照指标行纯函数构建。所有攻击类别读取先经 safeAtks 清洗，兼容受损目录投影。 */
import { mainAttackType, unitHasNormalAttack } from './duelFighter';
import { formatHp } from './hpFormat';
import { fmtTrim, RESOURCE_KEYS } from './shared/formatNumbers';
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

export const safeAtks = (u: Pick<Unit, 'atks'>): [string, number][] =>
  Array.isArray(u.atks)
    ? u.atks.filter(
        (pair): pair is [string, number] => Array.isArray(pair) && typeof pair[0] === 'string' && typeof pair[1] === 'number' && Number.isFinite(pair[1]),
      )
    : [];

export function resolvePeerMetricTemplate(unitId: number, archetype: UnitPeerArchetype): PeerMetricTemplate {
  if (archetype === 'religious') return 'religious';
  if (archetype.startsWith('sg_')) return 'siege';
  if (archetype.startsWith('nv_')) return 'naval';
  return archetype === 'inf_ranged_melee' || archetype.startsWith('rng_') || [282, 556, 2708, 2709].includes(unitId) ? 'ranged' : 'melee';
}

const text = (v: string): PeerMetricTextPart => ({ text: v });
const num = (v: string): PeerMetricTextPart => ({ text: v, num: true, nowrap: true });
const nw = (v: string): PeerMetricTextPart => ({ text: v, nowrap: true });
const joinParts = (parts: readonly PeerMetricTextPart[]) => parts.map((p) => p.text).join('');
const fmt = (v: number) => fmtTrim(v, 2);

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
const phraseCell = (items: readonly string[]) =>
  items.length
    ? cell(
        items.flatMap((item, i) => (i ? [text('、'), nw(item)] : [nw(item)])),
        undefined,
        items.join('、'),
      )
    : emptyCell();

const RESOURCE_SHORT_ZH: Record<string, string> = { Food: '食', Wood: '木', Gold: '金', Stone: '石' };
const BUILDING_CLASSES = new Set(['所有建筑', '标准建筑', '石质防御', '城墙/城门', '城堡']);
const NAVAL_SHIP_CLASSES = new Set(['船只', '远程战船', '喷火船']);
const CONFIRMED_SIEGE_GARRISON = new Set([1258, 422, 548]);
const RELIGIOUS_ABILITIES: Record<number, string> = {
  125: '步行招降、治疗、可收集圣物',
  775: '骑乘招降、治疗、可收集圣物；高移速短射程',
  1811: '近战步兵、治疗、可收集圣物；不可招降',
};

function costEntries(cost: Cost): readonly [string, number][] {
  const ordered = [...RESOURCE_KEYS, ...Object.keys(cost).filter((k) => !(RESOURCE_KEYS as readonly string[]).includes(k))];
  return ordered.flatMap((k) => {
    const v = cost[k];
    return typeof v === 'number' && v > 0 ? [[k, v] as [string, number]] : [];
  });
}

function costCell(input: PeerMetricColumnInput): PeerMetricCell {
  const entries = costEntries((input.isSubform ? input.owner : input.unit).cost);
  if (!entries.length) return input.unit.id === 1260 ? cell([nw('免费召唤（无训练价）')], undefined, 'free-summon') : emptyCell();
  const parts = entries.flatMap(([k, v], i) =>
    i ? [text(' '), num(`${fmt(v)} ${RESOURCE_SHORT_ZH[k] ?? k}`)] : [num(`${fmt(v)} ${RESOURCE_SHORT_ZH[k] ?? k}`)],
  );
  const subParts = input.isSubform ? [nw('归属原单位')] : unitTrainCount(input.unit) > 1 ? [nw('每对 '), num(`${unitTrainCount(input.unit)} 只`)] : [];
  return cell(parts, subParts, `${entries.map(([k, v]) => `${k}:${v}`).join(',')}|tc${input.isSubform ? 1 : unitTrainCount(input.unit)}`);
}

const hpCell = ({ unit }: PeerMetricColumnInput) => cell([num(formatHp(unit.hp))], undefined, `hp:${unit.hp}`);
const armorCell = ({ unit }: PeerMetricColumnInput) => cell([num(`${fmt(unit.ma)} / ${fmt(unit.pa)}`)], undefined, `armor:${unit.ma}/${unit.pa}`);
const speedCell = ({ unit }: PeerMetricColumnInput) => cell([num(fmt(unit.spd))], undefined, `spd:${unit.spd}`);
const positiveBonuses = (unit: Unit) => safeAtks(unit).filter(([n, a]) => n !== '近战' && n !== '穿刺' && a > 0);

function formatAttackCell({ unit }: PeerMetricColumnInput, mixed: boolean): PeerMetricCell {
  const atks = safeAtks(unit);
  if (!unitHasNormalAttack({ atks })) return emptyCell();
  const type = mainAttackType({ atks, rng: unit.rng });
  const parts: PeerMetricTextPart[] = mixed ? [num(`${type} ${fmt(unit.atk)}`)] : [text(`${type} `), num(fmt(unit.atk))];
  const tp = unit.totalProjectiles ?? 1;
  if (tp > 1 && !unit.hasSecondaryProjectile) parts.push(text(' '), num(`×${tp}`));
  const subParts: PeerMetricTextPart[] = [];
  if (mixed && unit.rng > 1) subParts.push(num(`射程 ${fmt(unit.rng)} ·`), text(' '), num(`命中 ${fmt(unit.acc)}%`));
  if (tp > 1 && unit.hasSecondaryProjectile) {
    if (subParts.length) subParts.push(text('；'));
    subParts.push(nw('含副弹丸，共 '), num(`${tp} 支`));
  }
  if (unit.formOrigin?.kind === 'barrage' && (unit.accuracyDispersion ?? 0) > 0) {
    if (subParts.length) subParts.push(text('；'));
    subParts.push(nw('掩护散射'));
  }
  const sec = unit.hasSecondaryProjectile ? 1 : 0;
  const sig = mixed
    ? `mixed:${type}:${unit.atk}|tp${tp}|sec${sec}|${unit.rng > 1 ? `r${unit.rng}:a${unit.acc}` : 'r0'}|${joinParts(subParts)}`
    : `${type}:${unit.atk}|tp${tp}|sec${sec}|${joinParts(subParts)}`;
  return cell(parts, subParts, sig);
}

const attackCell = (input: PeerMetricColumnInput) => formatAttackCell(input, false);
const mixedMeleeAttackCell = (input: PeerMetricColumnInput) => formatAttackCell(input, true);
const meleeAttackCell = ({ unit }: PeerMetricColumnInput) =>
  unitHasNormalAttack({ atks: safeAtks(unit) }) ? cell([num(fmt(unit.atk))], undefined, `atk:${unit.atk}`) : emptyCell();

const rangeCell = ({ unit }: PeerMetricColumnInput) =>
  unit.rng <= 0
    ? cell([num('0')], [nw('近战接触攻击')], `range:${unit.rng}|melee`)
    : cell([num(fmt(unit.rng))], unit.minr > 0 ? [nw('最小 '), num(fmt(unit.minr))] : undefined, `range:${unit.rng}|min${unit.minr}`);

const accuracyCell = ({ unit }: PeerMetricColumnInput) =>
  unit.rng <= 1
    ? cell([text('—')], undefined, 'accuracy-melee')
    : unit.acc === 0
      ? cell([num('0%')], [nw('散射/溅射')], 'accuracy-zero-special')
      : cell([num(`${fmt(unit.acc)}%`)], undefined, `accuracy:${unit.acc}`);

const intervalCell = ({ unit }: PeerMetricColumnInput) =>
  unit.rof <= 0 && unitHasNormalAttack({ atks: safeAtks(unit) })
    ? cell([nw('一次性自爆')], undefined, 'suicide')
    : unit.rof > 0
      ? cell([num(`${fmt(unit.rof)} 秒`)], undefined, `rof:${unit.rof}`)
      : emptyCell();

function mechanismItems(u: Unit): string[] {
  const ca = u.combatAbility ?? 0;
  const onHit = u.onHitEffect === 'dot' ? '流血伤害' : u.onHitEffect === 'slow' ? '命中减速' : u.onHitEffect === 'attack-speed' ? '叠加攻速' : '';
  const charge = u.chargeMultiProjectiles
    ? '充能齐射'
    : u.chargeType === 4
      ? `格挡箭矢(${fmt(u.maxCharge ?? 0)})`
      : u.chargeType === 5
        ? '格挡近战'
        : u.chargeType === 1 || u.chargeType === 3
          ? `充能 +${fmt(u.maxCharge ?? 0)}`
          : u.chargeType === 6
            ? '远程充能'
            : '';
  return [
    ...positiveBonuses(u).map(([n, a]) => `对${n} +${fmt(a)}`),
    ...(ca & 1 ? ['无视护甲'] : []),
    ...(ca & 4 ? ['攻击降甲'] : []),
    ...(u.blast > 0 ? [`溅射 ${fmt(u.blast)}`] : []),
    ...(u.regenRate ? [`自回 ${fmt(u.regenRate)}/分`] : []),
    ...(onHit ? [onHit] : []),
    ...(u.damagedTargetBonus ? ['对残血增伤'] : []),
    ...(u.lowHpTransform ? ['低血破盾'] : []),
    ...(charge ? [charge] : []),
    ...(ca & 32 ? ['光环增益'] : []),
    ...(ca & 64 ? ['集群加攻'] : []),
  ];
}

const siegeBuildingCell = ({ unit }: PeerMetricColumnInput) =>
  phraseCell(
    positiveBonuses(unit)
      .filter(([n]) => BUILDING_CLASSES.has(n))
      .map(([n, a]) => `${n} +${fmt(a)}`),
  );
const siegeSpecialCell = ({ unit }: PeerMetricColumnInput) =>
  phraseCell([
    ...(unit.blast > 0 ? [`溅射 ${fmt(unit.blast)}`] : []),
    ...(unit.projectilePassThrough ? ['直线穿透'] : []),
    ...(CONFIRMED_SIEGE_GARRISON.has(unit.id) && (unit.garrisonCapacity ?? 0) > 0 ? [`驻军 ${unit.garrisonCapacity}`] : []),
  ]);
const navalBonusCell = ({ unit }: PeerMetricColumnInput) =>
  phraseCell([
    ...positiveBonuses(unit)
      .filter(([n]) => NAVAL_SHIP_CLASSES.has(n) || BUILDING_CLASSES.has(n))
      .map(([n, a]) => `对${n} +${fmt(a)}`),
    ...(unit.rof <= 0 && unit.blast > 0 ? [`自爆溅射 ${fmt(unit.blast)}`] : []),
    ...(unit.chargeMultiProjectiles ? ['充能齐射'] : []),
  ]);

function religiousAttackCell({ unit }: PeerMetricColumnInput): PeerMetricCell {
  const atks = safeAtks(unit);
  if (!unitHasNormalAttack({ atks })) return cell([nw(`射程 ${fmt(unit.rng)}`)], [nw('无普通攻击')], `religious-range:${unit.rng}`);
  const type = mainAttackType({ atks, rng: unit.rng });
  return cell([text(`${type} `), num(fmt(unit.atk))], [nw(`射程 ${fmt(unit.rng)}`)], `religious-attack:${type}:${unit.atk}|${unit.rng}`);
}

const religiousAbilityCell = ({ unit }: PeerMetricColumnInput) => {
  const a = RELIGIOUS_ABILITIES[unit.id];
  return a ? cell([text(a)], undefined, a) : emptyCell();
};

type RowDef = readonly [string, string, 'required' | 'optional', (input: PeerMetricColumnInput) => PeerMetricCell];

/** 按生态位模板构建 6–7 行对照指标；可选行全列为空时整行省略。 */
export function buildPeerMetricRows(
  archetype: UnitPeerArchetype,
  template: PeerMetricTemplate,
  columns: readonly PeerMetricColumnInput[],
  isMultiform: boolean,
): PeerMetricRow[] {
  const cost: RowDef = ['cost', '造价', 'required', costCell];
  const hp: RowDef = ['hp', '生命值', 'required', hpCell];
  const armor: RowDef = ['armor', '近 / 远护甲', 'required', armorCell];
  const speed: RowDef = ['speed', '移动速度', 'required', speedCell];
  const mixed =
    template === 'melee' &&
    columns.some(({ unit }) => {
      const atks = safeAtks(unit);
      return unitHasNormalAttack({ atks }) && mainAttackType({ atks, rng: unit.rng }) !== '近战';
    });
  const defs: readonly RowDef[] =
    template === 'religious'
      ? [
          cost,
          hp,
          ['attack-range', '射程 / 攻击', 'required', religiousAttackCell],
          armor,
          speed,
          ['ability', '核心能力摘要', 'required', religiousAbilityCell],
        ]
      : template === 'ranged'
        ? [
            cost,
            hp,
            ['attack', '攻击力', 'required', attackCell],
            ['range', '基础射程', 'required', rangeCell],
            armor,
            ['accuracy', '命中率', 'required', accuracyCell],
            speed,
          ]
        : template === 'siege'
          ? [
              cost,
              hp,
              ['attack', '攻击力', 'required', attackCell],
              archetype === 'sg_suicide' ? ['interval', '攻击间隔', 'required', intervalCell] : ['range', '射程', 'required', rangeCell],
              armor,
              ['building-bonus', '对建筑加成', 'optional', siegeBuildingCell],
              ['special', '溅射 / 穿透 / 驻军', 'optional', siegeSpecialCell],
            ]
          : template === 'naval'
            ? [
                cost,
                hp,
                ['attack', '攻击力', 'required', attackCell],
                archetype === 'nv_demo' ? ['interval', '攻击间隔', 'required', intervalCell] : ['range', '射程', 'required', rangeCell],
                armor,
                speed,
                ['ship-building-bonus', '对船 / 对建筑加成', 'optional', navalBonusCell],
              ]
            : [
                cost,
                hp,
                ['attack', mixed ? '攻击力' : '近战攻击', 'required', mixed ? mixedMeleeAttackCell : meleeAttackCell],
                armor,
                speed,
                ['interval', '攻击间隔', 'required', intervalCell],
                ['mechanics', '加成与机制', 'optional', ({ unit }) => phraseCell(mechanismItems(unit))],
              ];

  const rows = defs.flatMap(([key, label, kind, build]) => {
    const cells = columns.map(build);
    return kind === 'optional' && cells.every((c) => c.empty) ? [] : [{ key, label, cells }];
  });
  return isMultiform
    ? rows.map((row) => ({
        ...row,
        cells: row.cells.map((c, i) => (i === 1 && row.cells[0] && c.diffSignature !== row.cells[0].diffSignature ? { ...c, changed: true } : c)),
      }))
    : rows;
}
