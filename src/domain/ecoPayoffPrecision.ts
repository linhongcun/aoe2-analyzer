/** issue 2614：经济科技收益三态诚实精度引擎（complete / estimated / blocked）。 */
import { ECO as eco } from '../data/eco';
import type { GatherRes } from './realCost';
import type { Cost } from './types';

export type PayoffPrecision = 'complete' | 'estimated' | 'blocked';

export type PayoffImpactDirection = 'slower' | 'faster' | 'unchanged' | 'undetermined';

export interface PayoffOmission {
  readonly key: string;
  readonly label: string;
  readonly direction: PayoffImpactDirection;
  readonly directionZh: string;
  readonly detail: string;
  readonly shortTag: string;
}

export interface PayoffBlockingReason {
  readonly key: string;
  readonly label: string;
  readonly reason: string;
}

export const STONE_RATE_TARGETS: ReadonlySet<number> = new Set([278, 279, 213, 249]);
export const FARM_RATE_TARGETS: ReadonlySet<number> = new Set([213, 249, 13]);
export const FARM_PAYOFF_TARGET_SET: ReadonlySet<number> = new Set([14, 13, 12]);
export const WHEEL_PAYOFF_TARGET_SET: ReadonlySet<number> = new Set([213, 249]);
export const WOOD_PAYOFF_TARGETS: ReadonlySet<number> = new Set([202, 203, 221]);

const NON_BLOCKING_GATHER_KEYS: ReadonlySet<string> = new Set(['res:69', 'res:267']);
const RESOURCE_BOUND_GATHER_KEYS: ReadonlyMap<string, GatherRes> = new Map([
  ['civ:pasture', 'Food'],
  ['task:farm:workRate', 'Food'],
  ['res:237', 'Food'],
  ['res:238', 'Food'],
  ['res:239', 'Food'],
  ['res:299', 'Food'],
  ['task:wood:workRate', 'Wood'],
  ['res:502', 'Wood'],
  ['task:gold:workRate', 'Gold'],
  ['res:276', 'Gold'],
  ['task:stone:workRate', 'Stone'],
  ['res:241', 'Stone'],
]);
const CARRY_OR_SPEED_GATHER_KEYS: ReadonlySet<string> = new Set(['class:4:carry', 'class:4:speed']);

/** issue 2583 / issue 2614：按参与计算的资源集合与农田步距过滤未建模采集告警；未知键一律 fail-closed 拦截。 */
export function isEcoPayoffGatherWarningRelevant(key: string, activeResources: ReadonlySet<GatherRes>, farmTiles: number): boolean {
  if (NON_BLOCKING_GATHER_KEYS.has(key)) return false;
  const bound = RESOURCE_BOUND_GATHER_KEYS.get(key);
  if (bound !== undefined) return activeResources.has(bound);
  if (CARRY_OR_SPEED_GATHER_KEYS.has(key)) {
    return (
      activeResources.has('Wood') ||
      activeResources.has('Gold') ||
      activeResources.has('Stone') ||
      (farmTiles > 0 && activeResources.has('Food'))
    );
  }
  return true;
}

const KNOWN_REGISTERED_GATHER_KEYS: ReadonlySet<string> = new Set([
  'res:276',
  'res:299',
  'res:237',
  'res:238',
  'res:239',
  'res:241',
  'civ:pasture',
  'res:502',
  'task:farm:workRate',
  'task:wood:workRate',
  'task:gold:workRate',
  'task:stone:workRate',
  'class:4:carry',
  'class:4:speed',
]);

/** 从固定 eco.json 读取高棉免回仓连续参考农速（0.53 * 0.95 = 0.5035）；读取失败返回 null。 */
export function khmerNoDropoffFarmRef(age: number): number | null {
  const base = eco.villager?.tasks?.farm?.workRate;
  if (typeof base !== 'number' || !Number.isFinite(base) || base <= 0) return null;
  let mul = 1;
  const rows = [...(eco.civEco['Khmer'] ?? [])].filter((r) => r.age <= age).sort((a, b) => a.age - b.age);
  for (const row of rows) {
    for (const e of row.effects) {
      if (e.kind === 'attr' && e.target === 'task:farm' && e.attr === 'workRate' && e.op === 'mul' && typeof e.v === 'number' && Number.isFinite(e.v)) {
        mul *= e.v;
      }
    }
  }
  const ref = base * mul;
  return Number.isFinite(ref) && ref > 0 ? ref : null;
}

export interface PrecisionEvalInput {
  civ: string;
  age: number;
  targetId: number;
  targetCategory: 'camp' | 'wheel' | 'farm' | 'civ';
  isKnown: boolean;
  isFree: boolean;
  isZeroResearch: boolean;
  cost: Cost;
  workers: Record<GatherRes, number>;
  activeResources: ReadonlySet<GatherRes>;
  farmTiles: number;
  beforeFarmRate: number;
  relevantGatherSources: readonly { key: string; label: string }[];
  researchWarnings: readonly string[];
  farmFoodStatus: 'known' | 'pending' | null;
}

export interface PrecisionEvaluation {
  precision: PayoffPrecision;
  omissions: PayoffOmission[];
  blockingReasons: PayoffBlockingReason[];
  unreliableResources: ReadonlySet<GatherRes>;
  warnings: string[];
}

export function evaluatePayoffPrecision(input: PrecisionEvalInput): PrecisionEvaluation {
  const {
    civ,
    age,
    targetId,
    targetCategory,
    isKnown,
    isFree,
    isZeroResearch,
    cost,
    workers,
    activeResources,
    beforeFarmRate,
    relevantGatherSources,
    researchWarnings,
    farmFoodStatus,
  } = input;

  const blockingMap = new Map<string, PayoffBlockingReason>();
  const omissionMap = new Map<string, PayoffOmission>();
  const unreliable = new Set<GatherRes>();
  const pushBlock = (b: PayoffBlockingReason) => {
    if (!blockingMap.has(b.key)) blockingMap.set(b.key, b);
  };
  const pushOmit = (o: PayoffOmission) => {
    if (!omissionMap.has(o.key)) omissionMap.set(o.key, o);
  };

  // B1：魏研究经济科技赠送 1 名村民
  if (civ === 'Wei' && !isKnown && !isFree && !isZeroResearch) {
    pushBlock({
      key: 'custom:wei-villager',
      label: '研究赠送村民',
      reason: '研究会赠送 1 名村民，人数会改变，无法按固定人口计算回本。',
    });
  }

  // B5：玛雅/未知农田储量
  if (FARM_PAYOFF_TARGET_SET.has(targetId) && farmFoodStatus !== 'known') {
    unreliable.add('Food');
    pushBlock({
      key: 'custom:farm-food-pending',
      label: '农田实际食物量未核实',
      reason: '尚未核实农田实际可收的食物量，无法估算补种省木。',
    });
  }

  // B6：研究费用/时间未核实（fail-closed）
  if (researchWarnings.length > 0) {
    for (const r of ['Food', 'Wood', 'Gold', 'Stone'] as const) unreliable.add(r);
    pushBlock({
      key: 'custom:research-warning',
      label: '科研修正未核实',
      reason: '存在尚未核实的采集效果，无法判断影响。',
    });
  }

  const keys = new Set(relevantGatherSources.map((s) => s.key));

  // 检查全部相关采集告警键
  let hasUnknownGatherKey = false;
  for (const s of relevantGatherSources) {
    if (!KNOWN_REGISTERED_GATHER_KEYS.has(s.key)) {
      hasUnknownGatherKey = true;
      break;
    }
  }
  if (hasUnknownGatherKey) {
    for (const r of ['Food', 'Wood', 'Gold', 'Stone'] as const) unreliable.add(r);
    pushBlock({
      key: 'custom:unknown-gather-key',
      label: '未注册采集效果',
      reason: '存在尚未核实的采集效果，无法判断影响。',
    });
  }

  // B2：波兰采石换金
  if (keys.has('res:241')) {
    if (workers.Stone > 0 && STONE_RATE_TARGETS.has(targetId)) {
      pushBlock({
        key: 'res:241',
        label: '波兰采石换金',
        reason: '采石还会获得相当于石料 1/3 的黄金。漏掉这笔黄金，回本会显得过慢。',
      });
    } else {
      pushOmit({
        key: 'res:241',
        label: '波兰采石换金',
        direction: 'undetermined',
        directionZh: '方向未定',
        detail: '未计波兰采石附带 1/3 黄金，石料相关折算方向未定。',
        shortTag: '未计采石换金（方向未定）',
      });
    }
  }

  // B3：契丹牧场取代农田
  if (keys.has('civ:pasture')) {
    if (workers.Food > 0) {
      unreliable.add('Food');
      pushBlock({
        key: 'civ:pasture',
        label: '牧场取代农田',
        reason: '牧场取代农田，无法按农田步距计算食物收益。',
      });
    } else if ((cost.Food ?? 0) > 0) {
      pushOmit({
        key: 'civ:pasture',
        label: '牧场食物费用近似',
        direction: 'undetermined',
        directionZh: '方向未定',
        detail: '牧场取代农田，当前无农夫，食物研究费以农田近似，影响方向未定。',
        shortTag: '牧场食物费用近似（方向未定）',
      });
    }
  }

  // B4 显式阻断（issue 2627）：无论 farmTiles 是否为 0，高棉有农夫测 213/249/13 均须阻断；其余分支仅在 farm=0 时保留 khmer:farm 遗漏
  if (civ === 'Khmer' && workers.Food > 0 && FARM_RATE_TARGETS.has(targetId)) {
    unreliable.add('Food');
    pushBlock({
      key: 'task:farm:workRate',
      label: '高棉农田免回仓',
      reason: '高棉农夫无需回仓。按往返计算会虚增农田收益。',
    });
  } else if (civ === 'Khmer' && keys.has('task:farm:workRate')) {
    if ((targetId === 14 || targetId === 12) && workers.Food > 0) {
      pushOmit({
        key: 'khmer:farm',
        label: '高棉农田免回仓',
        direction: 'undetermined',
        directionZh: '方向未定',
        detail: '未计高棉农田免回仓与采速修正（−5%），同时影响食物费用折算、稳态补种省木速率与旧田寿命，影响方向未定。',
        shortTag: '未计农田免回仓（方向未定）',
      });
    } else {
      const ref = khmerNoDropoffFarmRef(age);
      const isCostSlower = (cost.Food ?? 0) > 0 && ref !== null && beforeFarmRate < ref;
      if (isCostSlower) {
        // R2 P2-1：零农夫测农田科技无有限平衡时间，只说食物费用折算偏高、不说回本偏慢。
        const noFiniteBalance = FARM_PAYOFF_TARGET_SET.has(targetId) && workers.Food === 0;
        pushOmit({
          key: 'khmer:farm',
          label: '高棉农田免回仓',
          direction: 'slower',
          directionZh: noFiniteBalance ? '食物费用折算可能偏高' : '回本可能偏慢',
          detail: noFiniteBalance
            ? '未计农田免回仓与采速修正，食物费用折算可能偏高。'
            : '未计农田免回仓与采速修正，食物费用折算可能偏高，回本偏慢。',
          shortTag: '未计农田免回仓（偏慢）',
        });
      } else {
        pushOmit({
          key: 'khmer:farm',
          label: '高棉农田免回仓',
          direction: 'undetermined',
          directionZh: '方向未定',
          detail: '未计农田免回仓与采速修正（−5%）；当前农田步距下模型可能偏高或偏低估食物折算，影响方向未定。',
          shortTag: '未计农田免回仓（方向未定）',
        });
      }
    }
  }

  // 马里采金加成（res:276）
  if (keys.has('res:276')) {
    const pureGoldGain =
      workers.Gold > 0 &&
      workers.Food === 0 &&
      workers.Wood === 0 &&
      workers.Stone === 0 &&
      (cost.Gold ?? 0) === 0 &&
      (targetId === 55 || targetId === 182);
    pushOmit(
      pureGoldGain
        ? {
            key: 'res:276',
            label: '马里采金加成',
            direction: 'unchanged',
            directionZh: '平衡时间不变',
            detail: '未计采金加成，黄金增量偏低约 9.1%。采速倍率在工时折算时抵消，平衡时间不变。',
            shortTag: '未计采金加成（时间不变）',
          }
        : {
            key: 'res:276',
            label: '马里采金加成',
            direction: 'undetermined',
            directionZh: '方向未定',
            detail: '未计马里采金加成，当前资源配比下影响方向未定。',
            shortTag: '未计采金加成（方向未定）',
          },
    );
  }

  // 穆伊斯卡自身团队天然黄金机制
  if (civ === 'Muisca' && activeResources.has('Gold')) {
    pushOmit({
      key: 'custom:muisca-gold',
      label: '穆伊斯卡天然黄金',
      direction: 'undetermined',
      directionZh: '误差小于 1%',
      detail: '穆伊斯卡自身团队天然黄金机制尚未完整核实，净采速误差小于 1%。',
      shortTag: '天然黄金机制（误差 <1%）',
    });
  }

  // 丹麦食物采集加成（res:299）
  if (keys.has('res:299')) {
    const costOnly = workers.Food === 0;
    pushOmit({
      key: 'res:299',
      label: '丹麦食物采集加成',
      direction: costOnly ? 'slower' : 'undetermined',
      directionZh: costOnly ? '回本可能偏慢' : '方向未定',
      detail: costOnly ? '未计丹麦食物采集加成，食物折算工时偏高，回本可能偏慢。' : '未计丹麦食物采集加成，食物采集与费用同时受影响，方向未定。',
      shortTag: costOnly ? '未计食物加成（偏慢）' : '未计食物加成（方向未定）',
    });
  }

  // 波兰庄园农田加成（合并 res:237/238/239）
  if (keys.has('res:237') || keys.has('res:238') || keys.has('res:239')) {
    const costOnly = workers.Food === 0;
    pushOmit({
      key: 'res:folwark',
      label: '波兰庄园农田加成',
      direction: costOnly ? 'slower' : 'undetermined',
      directionZh: costOnly ? '回本可能偏慢' : '方向未定',
      detail: costOnly ? '未计波兰庄园即时收粮，食物折算工时偏高，回本可能偏慢。' : '未计波兰庄园即时收粮，食物采集与费用同时受影响，方向未定。',
      shortTag: costOnly ? '未计庄园加成（偏慢）' : '未计庄园加成（方向未定）',
    });
  }

  // 蜀伐木产食（res:502）
  if (keys.has('res:502')) {
    const woodOnlyCost = workers.Wood === 0;
    pushOmit({
      key: 'res:502',
      label: '蜀伐木产食',
      direction: 'slower',
      directionZh: '回本可能偏慢',
      detail: woodOnlyCost
        ? '未计蜀伐木附带食物产出，木材研究费折算偏保守，回本可能偏慢。'
        : '未计蜀伐木附带食物产出，木材折算偏保守，回本可能偏慢。',
      shortTag: '未计伐木产食（偏慢）',
    });
  }

  // 玛雅非农田系采集速度修正（合并 task:*:workRate）
  const hasMayanTask =
    civ === 'Mayans' &&
    !FARM_PAYOFF_TARGET_SET.has(targetId) &&
    (keys.has('task:farm:workRate') || keys.has('task:wood:workRate') || keys.has('task:gold:workRate') || keys.has('task:stone:workRate'));
  if (hasMayanTask) {
    pushOmit({
      key: 'mayan:workRate',
      label: '玛雅采速修正',
      direction: 'faster',
      directionZh: '回本可能偏快',
      detail: '未计玛雅采集速度修正（资源更持久但采速较慢），模型回本可能偏快。',
      shortTag: '未计玛雅采速修正（偏快）',
    });
  }

  // 阿兹特克 +3 携带量（class:4:carry）
  if (keys.has('class:4:carry')) {
    const mixedOrWheel = targetCategory === 'wheel' || targetCategory === 'farm';
    pushOmit({
      key: 'class:4:carry',
      label: '村民携带量',
      direction: mixedOrWheel ? 'undetermined' : 'slower',
      directionZh: mixedOrWheel ? '方向未定' : '回本可能偏慢',
      detail: mixedOrWheel
        ? '未计阿兹特克村民 +3 携带量，当前组合下影响方向未定。'
        : '未计阿兹特克村民 +3 携带量，常规采集与费用折算偏保守，回本可能偏慢。',
      shortTag: mixedOrWheel ? '未计携带量 +3（方向未定）' : '未计携带量 +3（偏慢）',
    });
  }

  // 通用移速修正（class:4:speed）
  if (keys.has('class:4:speed')) {
    const mixedOrWheel = targetCategory === 'wheel' || targetCategory === 'farm';
    pushOmit({
      key: 'class:4:speed',
      label: '村民移速修正',
      direction: mixedOrWheel ? 'undetermined' : 'slower',
      directionZh: mixedOrWheel ? '方向未定' : '回本可能偏慢',
      detail: '未计村民移速修正，往返采集折算偏保守，回本可能偏慢。',
      shortTag: '未计移速修正（偏慢）',
    });
  }

  // 西班牙研究返 20 黄金
  if (civ === 'Spanish' && !isKnown && !isFree && !isZeroResearch) {
    pushOmit({
      key: 'custom:spanish-gold',
      label: '研究赠送黄金',
      direction: 'slower',
      directionZh: '回本可能偏慢',
      detail: '未计西班牙研究科技赠送的 20 黄金，净研究投入偏高，回本可能偏慢。',
      shortTag: '未计研究返 20 金（偏慢）',
    });
  }

  // 越南帝王纸币与伐木额外产金
  if (civ === 'Vietnamese' && age === 4 && (activeResources.has('Wood') || WOOD_PAYOFF_TARGETS.has(targetId))) {
    pushOmit({
      key: 'custom:vietnamese-paper-money',
      label: '纸币伐木产金',
      direction: 'slower',
      directionZh: '回本可能偏慢',
      detail: '未计越南帝王纸币与伐木的额外产金收益，可能低估额外收益，回本偏慢。',
      shortTag: '未计纸币产金（偏慢）',
    });
  }

  // 结构近似：推车与农田系列即使零文明告警仍强制标 estimated
  if (targetCategory === 'wheel') {
    pushOmit({
      key: 'approx:wheel-tc',
      label: '固定人口近似',
      direction: 'faster',
      directionZh: '实际回本可能更晚',
      detail: '固定人数估算，未扣停产影响。若原本一直出村民，实际回本可能更晚。',
      shortTag: '未扣停产影响',
    });
  } else if (targetCategory === 'farm') {
    pushOmit({
      key: 'approx:farm-reseed',
      label: '稳态补种近似',
      direction: 'faster',
      directionZh: '稳态近似，回本可能偏早',
      detail: '按研究后新建/补种农田的稳态连续近似计算，回本可能偏早。',
      shortTag: '稳态补种近似',
    });
  }

  const blockingReasons = [...blockingMap.values()];
  const omissions = [...omissionMap.values()];
  const precision: PayoffPrecision = blockingReasons.length > 0 ? 'blocked' : omissions.length > 0 ? 'estimated' : 'complete';
  const warnings = [...new Set([...blockingReasons.map((b) => b.reason), ...omissions.map((o) => o.detail)])];
  return { precision, omissions, blockingReasons, unreliableResources: unreliable, warnings };
}
