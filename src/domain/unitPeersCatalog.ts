/** 单位同类对照归桶表由游戏分析师实算闭合、维护者签字后更新。（纯数据登记：生态位、显式排除、同英文重复本体、升级根映射、确定性参照规则与多形态固定列。） */

export type UnitPeerArchetype =
  | 'inf_swordsman'
  | 'inf_anti_cav'
  | 'inf_americas_scout'
  | 'inf_anti_archer'
  | 'inf_heavy_tank'
  | 'inf_duelist'
  | 'inf_raider'
  | 'inf_ranged_melee'
  | 'cav_light_raider'
  | 'cav_heavy_main'
  | 'cav_specialist'
  | 'cav_camel'
  | 'cav_lancer'
  | 'cav_elephant'
  | 'rng_foot_archer'
  | 'rng_skirm_counter'
  | 'rng_cavalry_archer'
  | 'rng_tank_mounted'
  | 'rng_gunpowder'
  | 'sg_ram'
  | 'sg_mangonel'
  | 'sg_anti_mass'
  | 'sg_artillery'
  | 'sg_suicide'
  | 'nv_galley'
  | 'nv_fire'
  | 'nv_hulk_heavy'
  | 'nv_demo'
  | 'nv_siege'
  | 'religious'
  | 'hero_3k';

export type PeerColumnRole = 'current' | 'form' | 'anchor' | 'next' | 'elite' | 'replace' | 'peer';
export interface UnitPeerArchetypeMeta {
  readonly zh: string;
}

const ARCHETYPE_TABLE: readonly (readonly [UnitPeerArchetype, string, readonly number[]])[] = [
  ['inf_swordsman', '常规剑士线', [74]],
  ['inf_anti_cav', '反骑长矛与半肉反骑', [93, 1699, 1901, 879, 1959, 2711, 2586]],
  ['inf_americas_scout', '美洲高远防机动步兵', [751, 2550]],
  ['inf_anti_archer', '高远防反弓突击步兵', [41, 1747, 1974, 2705]],
  ['inf_heavy_tank', '重甲抗线与破甲步兵', [25, 1660, 1701, 1920, 2582]],
  ['inf_duelist', '高输出决斗与反步步兵', [725, 291, 692, 2703, 1735]],
  ['inf_raider', '高机动突袭与反火药步兵', [232, 1016, 1123, 882]],
  ['inf_ranged_melee', '中距近战伤害投掷步兵', [281, 1013, 1741]],
  ['cav_light_raider', '轻骑与极速突袭骑兵', [448, 869, 1751, 2566]],
  ['cav_heavy_main', '主力重骑兵', [38, 1944, 876, 1225, 1228, 1234, 1655, 1790, 1803, 1908]],
  ['cav_specialist', '特化功能重骑兵', [40, 1949, 755, 2708]],
  ['cav_camel', '骆驼反骑系', [1755, 329, 282]],
  ['cav_lancer', '长柄骑兵', [1370]],
  ['cav_elephant', '战象重型冲击系', [1132, 239]],
  ['rng_foot_archer', '步弓与特色步弓', [4, 8, 73, 763, 866, 1129, 1800, 1968, 2579]],
  ['rng_skirm_counter', '散兵与反弓反步远程', [7, 1010, 2562, 185]],
  ['rng_cavalry_archer', '机动骑射与骑马弩', [39, 2700, 11, 1007, 1231, 1126, 1952, 2569]],
  ['rng_tank_mounted', '重甲远程骑乘与战车', [873, 827, 1759]],
  ['rng_gunpowder', '火药远程系', [5, 46, 771, 1911]],
  ['sg_ram', '冲车与攻城象', [1258, 1744]],
  ['sg_mangonel', '投石车与火箭推车', [280, 1904]],
  ['sg_anti_mass', '弩炮与反群移动炮台', [279, 1001, 1120, 1704, 1962]],
  ['sg_artillery', '超远距重炮与抛石机', [331, 36, 1942, 1923]],
  ['sg_suicide', '自爆攻城单位', [440, 1263]],
  ['nv_galley', '箭船与远程主力战舰', [539, 250, 1004]],
  ['nv_fire', '喷火战舰系', [1103]],
  ['nv_hulk_heavy', '重甲撞击与重型战船', [2626, 831, 1750]],
  ['nv_demo', '自爆战船系', [1104]],
  ['nv_siege', '帝王攻城战舰', [420, 1795, 1948, 2633]],
  ['religious', '修道院宗教单位', [125, 775, 1811]],
  ['hero_3k', '三国英雄', [1954, 1966, 1978]],
];

export const UNIT_PEER_ARCHETYPE_META: Readonly<Record<UnitPeerArchetype, UnitPeerArchetypeMeta>> = Object.fromEntries(
  ARCHETYPE_TABLE.map(([k, zh]) => [k, { zh }]),
) as Record<UnitPeerArchetype, UnitPeerArchetypeMeta>;

export const SERIES_BASE_ARCHETYPE: Readonly<Record<number, UnitPeerArchetype>> = Object.fromEntries(
  ARCHETYPE_TABLE.flatMap(([k, , ids]) => ids.map((id) => [id, k] as const)),
);

/** 纯非战斗或运输专门单位，明确不为它们拼对照表。 */
export const EXCLUDED_PEER_UNIT_IDS: ReadonlySet<number> = new Set([13, 17, 83, 128, 545, 1105]);

/** 同英文重复记录归约到本体；主列仍展示当前目录记录自身。 */
export const DUPLICATE_TO_CANONICAL: Readonly<Record<number, number>> = {
  759: 41,
  761: 555,
  886: 755,
  887: 757,
  1254: 1225,
  1255: 1227,
  1658: 1660,
  1661: 1659,
  1786: 93,
  1787: 358,
  1788: 359,
  1260: 1233,
};

const ROLE_SHORT: Record<string, PeerColumnRole> = { a: 'anchor', n: 'next', e: 'elite', r: 'replace', p: 'peer' };
const parsePeers = (rows: readonly (readonly [number, string])[]): Readonly<Record<number, readonly (readonly [number, PeerColumnRole])[]>> =>
  Object.fromEntries(rows.map(([id, spec]) => [id, spec.split(' ').map((tok) => [Number(tok.slice(0, -1)), ROLE_SHORT[tok.slice(-1)]!] as const)]));

/** 显式参照规则：通用升级线、直接替换对、超列强制互参桶、天然三列桶与命名特例。 */
export const EXPLICIT_PEERS = parsePeers([
  [74, '75n 2550p'],
  [75, '77n 93p 751p'],
  [77, '473n 358p 291p'],
  [473, '567n 1793r 359p'],
  [567, '1793r 359p 560p'],
  [1793, '567r 473r 560p'],
  [93, '358n 75p 1699p'],
  [358, '359n 1901p 879p'],
  [359, '1903p 881p 567p'],
  [1699, '93a 75p 358p'],
  [2550, '74a 2588n 751p'],
  [751, '2588r 448a 753n'],
  [2588, '751r 448a 2552n'],
  [753, '2552r 546a 752e'],
  [2552, '753r 546a 2554e'],
  [752, '2554r 441a 567p'],
  [2554, '752r 441a 567p'],
  [281, '77a 1013p 1741p'],
  [1013, '77a 281p 1741p'],
  [1741, '77a 281p 1013p'],
  [531, '567a 1015p 1743p'],
  [1015, '567a 531p 1743p'],
  [1743, '567a 531p 1015p'],
  [448, '546n 1755p 751p'],
  [546, '441n 869p 1751p'],
  [441, '1707r 871p 1753p'],
  [1707, '441r 871p 1753p'],
  [38, '283n 1944r 1234p'],
  [283, '569n 1813r 1946r'],
  [569, '1813r 283p 878p'],
  [1813, '569r 283a 878p'],
  [1944, '38r 1946n 1234p'],
  [1946, '283r 569a 878p'],
  [2708, '38a 282p 40p'],
  [2709, '569a 556p 553p'],
  [1755, '448a 329n 93p'],
  [329, '38a 330n 282p'],
  [330, '283a 207n 556p'],
  [207, '569a 330p 556p'],
  [282, '329a 556e 38p'],
  [556, '330a 207p 569p'],
  [1370, '38a 1372e 546p'],
  [1372, '283a 569p 441p'],
  [1132, '38a 1134e 239p'],
  [239, '38a 558e 1132p'],
  [1134, '569a 558p 283p'],
  [558, '569a 1134p 283p'],
  [4, '24n 7p'],
  [24, '492n 8p 73p'],
  [492, '530p 559p 765p'],
  [7, '6n 4p'],
  [6, '1155n 1010p 2562p'],
  [1155, '6p 1012p 2564p'],
  [185, '6a 24p 5p'],
  [1012, '1155a 6p 2564p'],
  [2564, '1155a 6p 1012p'],
  [39, '474n 2700p 11p'],
  [474, '2701p 561p 1009p'],
  [2700, '39a 2701n 11p'],
  [2701, '474a 561p 1009p'],
  [873, '39a 827p 1759p'],
  [827, '39a 873p 1759p'],
  [875, '474a 829p 1761p'],
  [829, '474a 875p 1761p'],
  [46, '5a 771p 1911p'],
  [771, '5a 46p 1911p'],
  [1911, '5a 46p 771p'],
  [5, '557p 773p 1911p'],
  [557, '5a 773p 1911p'],
  [773, '5a 557p 1911p'],
  [1258, '1744r 422n'],
  [1744, '1258r 1746n'],
  [422, '548n 1746r'],
  [548, '1746r 422p'],
  [1746, '548r 422r'],
  [280, '1904r 550n'],
  [1904, '280r 1907n'],
  [550, '588n 1907r'],
  [588, '1907r 550p'],
  [1907, '550r 588r'],
  [279, '542n 1001p 1704p'],
  [542, '1003p 1122p 1706p'],
  [331, '1942r 36p 1923p'],
  [1942, '331r 36p 1923p'],
  [36, '1709r 331p 1923p'],
  [1709, '36r 331p 1923p'],
  [1923, '331a 36p 1942p'],
  [440, '1263p 1258a'],
  [1263, '440p 1258p'],
  [539, '21n 1103p 2626p'],
  [21, '442n 250p 1004p'],
  [442, '533p 1006p 2628p'],
  [533, '442a 1006p 2628p'],
  [1006, '442a 533p 2628p'],
  [1103, '529n 539p 2626p'],
  [529, '532n 21p 2627p'],
  [532, '1302r 2628p 442p'],
  [1302, '532r 2628p 442p'],
  [2626, '2627n 539p 1103p'],
  [2627, '2628n 831p 21p'],
  [2628, '832p 1750p 442p'],
  [831, '2627a 832e 21p'],
  [832, '2628a 1750p 442p'],
  [1750, '832p 2628a 442p'],
  [1104, '527n 1103p 539p'],
  [527, '528n 529p 21p'],
  [528, '532p 442p 2628p'],
  [420, '691e 1795r 2633r'],
  [691, '1795r 1948r 2633r'],
  [1795, '691a 1948p 2633p'],
  [1948, '691a 1795p 2633p'],
  [2633, '691a 1795p 1948p'],
  [125, '775p 1811p'],
  [775, '125a 1811p'],
  [1811, '125a 775p'],
  [1954, '1966p 1978p'],
  [1966, '1954p 1978p'],
  [1978, '1954p 1966p'],
]);

export interface MultiformPeerSpec {
  readonly archetype: UnitPeerArchetype;
  readonly siblingFormId: number;
  readonly anchorId: number;
  readonly peerId: number;
}

export const MULTIFORM_PEERS: Readonly<Record<number, MultiformPeerSpec>> = {
  1759: { archetype: 'rng_tank_mounted', siblingFormId: 1738, anchorId: 39, peerId: 873 },
  1738: { archetype: 'cav_heavy_main', siblingFormId: 1759, anchorId: 38, peerId: 1944 },
  1761: { archetype: 'rng_tank_mounted', siblingFormId: 1740, anchorId: 474, peerId: 875 },
  1740: { archetype: 'cav_heavy_main', siblingFormId: 1761, anchorId: 569, peerId: 1946 },
  1225: { archetype: 'cav_heavy_main', siblingFormId: 1252, anchorId: 38, peerId: 1234 },
  1252: { archetype: 'inf_swordsman', siblingFormId: 1225, anchorId: 77, peerId: 1701 },
  1227: { archetype: 'cav_heavy_main', siblingFormId: 1253, anchorId: 569, peerId: 1236 },
  1253: { archetype: 'inf_swordsman', siblingFormId: 1227, anchorId: 567, peerId: 1793 },
  1962: { archetype: 'sg_anti_mass', siblingFormId: 1980, anchorId: 279, peerId: 1704 },
  1980: { archetype: 'sg_anti_mass', siblingFormId: 1962, anchorId: 279, peerId: 1704 },
};

export interface UnitPeerArchetypePool {
  readonly anchor3: number;
  readonly anchor4: number;
  readonly pool3: readonly number[];
  readonly pool4: readonly number[];
}

export const ARCHETYPE_POOLS: Readonly<Partial<Record<UnitPeerArchetype, UnitPeerArchetypePool>>> = {
  inf_anti_cav: { anchor3: 358, anchor4: 359, pool3: [1901, 879, 1959, 2711, 2586], pool4: [1903, 881, 1961, 2712, 2587] },
  inf_anti_archer: { anchor3: 77, anchor4: 567, pool3: [41, 1747, 1974, 2705], pool4: [555, 1749, 2706] },
  inf_heavy_tank: { anchor3: 77, anchor4: 567, pool3: [25, 1701, 1660, 1920, 2582], pool4: [554, 1703, 1659, 1922, 2584] },
  inf_duelist: { anchor3: 77, anchor4: 567, pool3: [291, 725, 692, 2703, 1735], pool4: [560, 726, 694, 2704, 1737] },
  inf_raider: { anchor3: 77, anchor4: 567, pool3: [232, 1016, 1123], pool4: [534, 1018, 1125, 882] },
  cav_light_raider: { anchor3: 546, anchor4: 441, pool3: [869, 1751, 2566], pool4: [1707, 871, 1753, 2568] },
  cav_heavy_main: { anchor3: 38, anchor4: 569, pool3: [1234, 876, 1228, 1655, 1790, 1803, 1908], pool4: [878, 1236, 1230, 1657, 1792, 1805, 1910] },
  cav_specialist: { anchor3: 38, anchor4: 569, pool3: [40, 1949, 755, 2708], pool4: [553, 1951, 757, 2709] },
  rng_foot_archer: { anchor3: 24, anchor4: 492, pool3: [73, 8, 763, 866, 1129, 1800, 1968, 2579], pool4: [559, 530, 765, 868, 1131, 1802, 1970, 2581] },
  rng_skirm_counter: { anchor3: 6, anchor4: 1155, pool3: [1010, 2562], pool4: [1012, 2564] },
  rng_cavalry_archer: { anchor3: 39, anchor4: 474, pool3: [11, 1007, 1231, 1126, 1952, 2569], pool4: [561, 1009, 1233, 1128, 2571] },
  sg_anti_mass: { anchor3: 279, anchor4: 542, pool3: [1001, 1704, 1120, 1962], pool4: [1003, 1706, 1122] },
  nv_galley: { anchor3: 21, anchor4: 442, pool3: [250, 1004], pool4: [533, 1006] },
};

export const PEER_CONFUSABLE_REASON = '通用单位 Hussar 的官方名就叫「翼骑兵」，和波兰翼骑兵只差两个字';
export const PEER_CONFUSABLE_IDS = [441, 1707] as const;
