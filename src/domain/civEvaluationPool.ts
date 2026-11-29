/**
 * Issue 1563: Frozen military pool definitions (197 trainable land combat units, 0 dups, 0 omissions),
 * 11 non-combat bonus exclusion classes, and 20 excluded non-combat/duplicate/hero unit IDs.
 */
import { CUMAN_MERCENARY_KIPCHAK_ID } from './gameIds';
import type { MilAxisKey } from './civEvaluationTypes';

/** Frozen 11 non-combat / building / naval bonus classes to prevent fake anti-unit bonus leaks. */
export const NON_COMBAT_BONUS_CLASSES: ReadonlySet<string> = new Set([
  '标准建筑',
  '所有建筑',
  '石质防御',
  '城墙/城门',
  '城堡',
  '树木',
  '掠食动物',
  '船只',
  '远程战船',
  '喷火船',
  '重型战舰',
]);

/** Explicitly excluded non-trainable, non-combat, duplicate-building, and hero unit IDs (20 units). */
export const EXCLUDED_MIL_UNIT_IDS: ReadonlySet<number> = new Set([
  CUMAN_MERCENARY_KIPCHAK_ID, // 1260 Cuman Mercenary Kipchak
  83,
  128,
  440,
  1105,
  1263,
  1786,
  1787,
  1788,
  759,
  761,
  886,
  887,
  1254,
  1255,
  1658,
  1661,
  1954,
  1966,
  1978,
]);

export interface MilBranchDef {
  id: string;
  zh: string;
  core: boolean;
  unitIds: readonly number[];
}

export const ALL_MIL_BRANCHES: Readonly<Record<MilAxisKey, readonly MilBranchDef[]>> = {
  cavalry: [
    { id: 'cav_light', zh: '轻骑/翼骑系', core: true, unitIds: [448, 546, 441, 1707] },
    { id: 'cav_heavy', zh: '重骑系', core: true, unitIds: [38, 283, 569, 1813, 1944, 1946, 1132, 1134] },
    { id: 'cav_camel', zh: '骆驼骑兵系', core: false, unitIds: [1755, 329, 330, 207] },
    { id: 'cav_lancer', zh: '草原枪兵系', core: false, unitIds: [1370, 1372] },
    {
      id: 'cav_unique',
      zh: '骑兵独特单位',
      core: false,
      unitIds: [
        40, 553, 239, 558, 282, 556, 755, 757, 869, 871, 876, 878, 1225, 1227, 1228, 1230, 1234, 1236, 1655, 1657, 1751, 1753, 1790, 1792, 1803, 1805, 1908,
        1910, 1949, 1951, 2566, 2568, 2708, 2709,
      ],
    },
  ],
  ranged: [
    { id: 'rng_foot', zh: '步弓系', core: true, unitIds: [4, 24, 492] },
    { id: 'rng_skirm', zh: '散兵/投石手系', core: true, unitIds: [7, 6, 1155, 185, 1010, 1012] },
    { id: 'rng_ca', zh: '骑射/象弓/骑马弩系', core: true, unitIds: [39, 474, 873, 875, 2700, 2701, 1952, 2569, 2571] },
    { id: 'rng_gp', zh: '火药远程系', core: false, unitIds: [5, 1911] },
    {
      id: 'rng_unique',
      zh: '远程独特单位',
      core: false,
      unitIds: [
        8, 530, 11, 561, 46, 557, 73, 559, 763, 765, 771, 773, 827, 829, 866, 868, 1007, 1009, 1126, 1128, 1129, 1131, 1231, 1233, 1759, 1761, 1800, 1802, 1968,
        1970, 2562, 2564, 2579, 2581,
      ],
    },
  ],
  infantry: [
    { id: 'inf_militia', zh: '剑士/军团兵系', core: true, unitIds: [74, 75, 77, 473, 567, 1793] },
    { id: 'inf_spear', zh: '长矛/长戟系', core: true, unitIds: [93, 358, 359] },
    { id: 'inf_regional', zh: '区域步兵系', core: false, unitIds: [751, 753, 752, 2550, 2588, 2552, 2554, 1901, 1903, 2703, 2704] },
    {
      id: 'inf_unique',
      zh: '步兵独特单位',
      core: false,
      unitIds: [
        25, 554, 41, 555, 232, 534, 281, 531, 291, 560, 692, 694, 725, 726, 879, 881, 882, 1013, 1015, 1016, 1018, 1123, 1125, 1660, 1659, 1699, 1701, 1703,
        1735, 1737, 1741, 1743, 1747, 1749, 1920, 1922, 1959, 1961, 1974, 2582, 2584, 2586, 2587, 2705, 2706, 2711, 2712,
      ],
    },
  ],
  siege: [
    { id: 'sg_ram', zh: '冲车/攻城象系', core: true, unitIds: [1258, 422, 548, 1744, 1746] },
    { id: 'sg_mangonel', zh: '投石车/火箭推车系', core: true, unitIds: [280, 550, 588, 1904, 1907] },
    { id: 'sg_scorpion', zh: '弩炮系', core: true, unitIds: [279, 542] },
    { id: 'sg_artillery', zh: '手推炮/抛石机系', core: true, unitIds: [36, 1709, 331, 1942, 1923] },
    { id: 'sg_unique', zh: '攻城独特单位', core: false, unitIds: [1001, 1003, 1120, 1122, 1704, 1706, 1962] },
  ],
};

export const SIEGE_TOP_TIER_IDS: ReadonlySet<number> = new Set([548, 1746, 588, 1907, 542, 36, 1709, 1923, 1003, 1122, 1706, 1962]);
export const SIEGE_MID_TIER_IDS: ReadonlySet<number> = new Set([422, 550, 1904, 1744, 1942]);
export const TREB_BOOST_UT_IDS: ReadonlySet<number> = new Set([461, 59, 688, 454, 1081]);
export const ROCKET_CART_IDS: ReadonlySet<number> = new Set([1904, 1907]);
/** Issue 1627: Semantic land military bonus matchers excluding cross-axis ship/building/villager leaks. */
export const AXIS_BONUS_RE: Readonly<Record<MilAxisKey, RegExp>> = {
  cavalry: /骑兵|骑乘|马厩|轻骑|骑士|游侠|骆驼|战象|草原|骑手|骑马/,
  ranged: /弓|(?<!发|近)射|火药|火枪|靶场|(?<!对)掷矛|散兵|投石手|亲兵|(?<!蝎式)弩(?!炮)/,
  infantry: /步兵(?!的?铁匠铺升级[^，。；]{0,6}村民)|兵营|剑士|民兵|长矛|长戟|鹰|军团|武士|步卒/,
  siege: /攻城|冲车|投石(?!手|战舰)|弩炮|蝎式弩|手推炮|火炮|抛石|火箭|弹道|攻城武器/,
};
