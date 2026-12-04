/**
 * Issue 1811 单位同类对照归桶表。单位同类对照归桶表由游戏分析师实算闭合、维护者签字后更新。
 * 纯数据登记：生态位、显式排除、同英文重复本体、升级根映射、确定性参照规则与多形态固定列。
 * 本文件不读取运行时目录；闭合性由 tests/unit/unitPeers1811.test.ts 对真实数据全量断言。
 */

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

export const UNIT_PEER_ARCHETYPE_META: Readonly<Record<UnitPeerArchetype, UnitPeerArchetypeMeta>> = {
  inf_swordsman: { zh: '常规剑士线' },
  inf_anti_cav: { zh: '反骑长矛与半肉反骑' },
  inf_americas_scout: { zh: '美洲高远防机动步兵' },
  inf_anti_archer: { zh: '高远防反弓突击步兵' },
  inf_heavy_tank: { zh: '重甲抗线与破甲步兵' },
  inf_duelist: { zh: '高输出决斗与反步步兵' },
  inf_raider: { zh: '高机动突袭与反火药步兵' },
  inf_ranged_melee: { zh: '中距近战伤害投掷步兵' },
  cav_light_raider: { zh: '轻骑与极速突袭骑兵' },
  cav_heavy_main: { zh: '主力重骑兵' },
  cav_specialist: { zh: '特化功能重骑兵' },
  cav_camel: { zh: '骆驼反骑系' },
  cav_lancer: { zh: '长柄骑兵' },
  cav_elephant: { zh: '战象重型冲击系' },
  rng_foot_archer: { zh: '步弓与特色步弓' },
  rng_skirm_counter: { zh: '散兵与反弓反步远程' },
  rng_cavalry_archer: { zh: '机动骑射与骑马弩' },
  rng_tank_mounted: { zh: '重甲远程骑乘与战车' },
  rng_gunpowder: { zh: '火药远程系' },
  sg_ram: { zh: '冲车与攻城象' },
  sg_mangonel: { zh: '投石车与火箭推车' },
  sg_anti_mass: { zh: '弩炮与反群移动炮台' },
  sg_artillery: { zh: '超远距重炮与抛石机' },
  sg_suicide: { zh: '自爆攻城单位' },
  nv_galley: { zh: '箭船与远程主力战舰' },
  nv_fire: { zh: '喷火战舰系' },
  nv_hulk_heavy: { zh: '重甲撞击与重型战船' },
  nv_demo: { zh: '自爆战船系' },
  nv_siege: { zh: '帝王攻城战舰' },
  religious: { zh: '修道院宗教单位' },
  hero_3k: { zh: '三国英雄' },
};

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

/** 升级线根单位到 31 个实战生态位的完整静态映射。 */
export const SERIES_BASE_ARCHETYPE: Readonly<Record<number, UnitPeerArchetype>> = {
  74: 'inf_swordsman',93: 'inf_anti_cav',1699: 'inf_anti_cav',
  1901: 'inf_anti_cav',879: 'inf_anti_cav',1959: 'inf_anti_cav',
  2711: 'inf_anti_cav',2586: 'inf_anti_cav',751: 'inf_americas_scout',
  2550: 'inf_americas_scout',41: 'inf_anti_archer',1747: 'inf_anti_archer',
  1974: 'inf_anti_archer',2705: 'inf_anti_archer',25: 'inf_heavy_tank',
  1660: 'inf_heavy_tank',1701: 'inf_heavy_tank',1920: 'inf_heavy_tank',
  2582: 'inf_heavy_tank',725: 'inf_duelist',291: 'inf_duelist',
  692: 'inf_duelist',2703: 'inf_duelist',1735: 'inf_duelist',
  232: 'inf_raider',1016: 'inf_raider',1123: 'inf_raider',
  882: 'inf_raider',281: 'inf_ranged_melee',1013: 'inf_ranged_melee',
  1741: 'inf_ranged_melee',448: 'cav_light_raider',869: 'cav_light_raider',
  1751: 'cav_light_raider',2566: 'cav_light_raider',38: 'cav_heavy_main',
  1944: 'cav_heavy_main',876: 'cav_heavy_main',1225: 'cav_heavy_main',
  1228: 'cav_heavy_main',1234: 'cav_heavy_main',1655: 'cav_heavy_main',
  1790: 'cav_heavy_main',1803: 'cav_heavy_main',1908: 'cav_heavy_main',
  40: 'cav_specialist',1949: 'cav_specialist',755: 'cav_specialist',
  2708: 'cav_specialist',1755: 'cav_camel',329: 'cav_camel',
  282: 'cav_camel',1370: 'cav_lancer',1132: 'cav_elephant',
  239: 'cav_elephant',4: 'rng_foot_archer',8: 'rng_foot_archer',
  73: 'rng_foot_archer',763: 'rng_foot_archer',866: 'rng_foot_archer',
  1129: 'rng_foot_archer',1800: 'rng_foot_archer',1968: 'rng_foot_archer',
  2579: 'rng_foot_archer',7: 'rng_skirm_counter',1010: 'rng_skirm_counter',
  2562: 'rng_skirm_counter',185: 'rng_skirm_counter',39: 'rng_cavalry_archer',
  2700: 'rng_cavalry_archer',11: 'rng_cavalry_archer',1007: 'rng_cavalry_archer',
  1231: 'rng_cavalry_archer',1126: 'rng_cavalry_archer',1952: 'rng_cavalry_archer',
  2569: 'rng_cavalry_archer',873: 'rng_tank_mounted',827: 'rng_tank_mounted',
  1759: 'rng_tank_mounted',5: 'rng_gunpowder',46: 'rng_gunpowder',
  771: 'rng_gunpowder',1911: 'rng_gunpowder',1258: 'sg_ram',
  1744: 'sg_ram',280: 'sg_mangonel',1904: 'sg_mangonel',
  279: 'sg_anti_mass',1001: 'sg_anti_mass',1120: 'sg_anti_mass',
  1704: 'sg_anti_mass',1962: 'sg_anti_mass',331: 'sg_artillery',
  36: 'sg_artillery',1942: 'sg_artillery',1923: 'sg_artillery',
  440: 'sg_suicide',1263: 'sg_suicide',539: 'nv_galley',
  250: 'nv_galley',1004: 'nv_galley',1103: 'nv_fire',
  2626: 'nv_hulk_heavy',831: 'nv_hulk_heavy',1750: 'nv_hulk_heavy',
  1104: 'nv_demo',420: 'nv_siege',1795: 'nv_siege',
  1948: 'nv_siege',2633: 'nv_siege',125: 'religious',
  775: 'religious',1811: 'religious',1954: 'hero_3k',
  1966: 'hero_3k',1978: 'hero_3k',
};

/** 显式参照规则：通用升级线、直接替换对、超列强制互参桶、天然三列桶与命名特例。 */
export const EXPLICIT_PEERS: Readonly<Record<number, readonly (readonly [number, PeerColumnRole])[]>> = {
  74: [[75, 'next'],[2550, 'peer'],],
  75: [[77, 'next'],[93, 'peer'],[751, 'peer'],],
  77: [[473, 'next'],[358, 'peer'],[291, 'peer'],],
  473: [[567, 'next'],[1793, 'replace'],[359, 'peer'],],
  567: [[1793, 'replace'],[359, 'peer'],[560, 'peer'],],
  1793: [[567, 'replace'],[473, 'replace'],[560, 'peer'],],
  93: [[358, 'next'],[75, 'peer'],[1699, 'peer'],],
  358: [[359, 'next'],[1901, 'peer'],[879, 'peer'],],
  359: [[1903, 'peer'],[881, 'peer'],[567, 'peer'],],
  1699: [[93, 'anchor'],[75, 'peer'],[358, 'peer'],],
  2550: [[74, 'anchor'],[2588, 'next'],[751, 'peer'],],
  751: [[2588, 'replace'],[448, 'anchor'],[753, 'next'],],
  2588: [[751, 'replace'],[448, 'anchor'],[2552, 'next'],],
  753: [[2552, 'replace'],[546, 'anchor'],[752, 'elite'],],
  2552: [[753, 'replace'],[546, 'anchor'],[2554, 'elite'],],
  752: [[2554, 'replace'],[441, 'anchor'],[567, 'peer'],],
  2554: [[752, 'replace'],[441, 'anchor'],[567, 'peer'],],
  281: [[77, 'anchor'],[1013, 'peer'],[1741, 'peer'],],
  1013: [[77, 'anchor'],[281, 'peer'],[1741, 'peer'],],
  1741: [[77, 'anchor'],[281, 'peer'],[1013, 'peer'],],
  531: [[567, 'anchor'],[1015, 'peer'],[1743, 'peer'],],
  1015: [[567, 'anchor'],[531, 'peer'],[1743, 'peer'],],
  1743: [[567, 'anchor'],[531, 'peer'],[1015, 'peer'],],
  448: [[546, 'next'],[1755, 'peer'],[751, 'peer'],],
  546: [[441, 'next'],[869, 'peer'],[1751, 'peer'],],
  441: [[1707, 'replace'],[871, 'peer'],[1753, 'peer'],],
  1707: [[441, 'replace'],[871, 'peer'],[1753, 'peer'],],
  38: [[283, 'next'],[1944, 'replace'],[1234, 'peer'],],
  283: [[569, 'next'],[1813, 'replace'],[1946, 'replace'],],
  569: [[1813, 'replace'],[283, 'peer'],[878, 'peer'],],
  1813: [[569, 'replace'],[283, 'anchor'],[878, 'peer'],],
  1944: [[38, 'replace'],[1946, 'next'],[1234, 'peer'],],
  1946: [[283, 'replace'],[569, 'anchor'],[878, 'peer'],],
  2708: [[38, 'anchor'],[282, 'peer'],[40, 'peer'],],
  2709: [[569, 'anchor'],[556, 'peer'],[553, 'peer'],],
  1755: [[448, 'anchor'],[329, 'next'],[93, 'peer'],],
  329: [[38, 'anchor'],[330, 'next'],[282, 'peer'],],
  330: [[283, 'anchor'],[207, 'next'],[556, 'peer'],],
  207: [[569, 'anchor'],[330, 'peer'],[556, 'peer'],],
  282: [[329, 'anchor'],[556, 'elite'],[38, 'peer'],],
  556: [[330, 'anchor'],[207, 'peer'],[569, 'peer'],],
  1370: [[38, 'anchor'],[1372, 'elite'],[546, 'peer'],],
  1372: [[283, 'anchor'],[569, 'peer'],[441, 'peer'],],
  1132: [[38, 'anchor'],[1134, 'elite'],[239, 'peer'],],
  239: [[38, 'anchor'],[558, 'elite'],[1132, 'peer'],],
  1134: [[569, 'anchor'],[558, 'peer'],[283, 'peer'],],
  558: [[569, 'anchor'],[1134, 'peer'],[283, 'peer'],],
  4: [[24, 'next'],[7, 'peer'],],
  24: [[492, 'next'],[8, 'peer'],[73, 'peer'],],
  492: [[530, 'peer'],[559, 'peer'],[765, 'peer'],],
  7: [[6, 'next'],[4, 'peer'],],
  6: [[1155, 'next'],[1010, 'peer'],[2562, 'peer'],],
  1155: [[6, 'peer'],[1012, 'peer'],[2564, 'peer'],],
  185: [[6, 'anchor'],[24, 'peer'],[5, 'peer'],],
  1012: [[1155, 'anchor'],[6, 'peer'],[2564, 'peer'],],
  2564: [[1155, 'anchor'],[6, 'peer'],[1012, 'peer'],],
  39: [[474, 'next'],[2700, 'peer'],[11, 'peer'],],
  474: [[2701, 'peer'],[561, 'peer'],[1009, 'peer'],],
  2700: [[39, 'anchor'],[2701, 'next'],[11, 'peer'],],
  2701: [[474, 'anchor'],[561, 'peer'],[1009, 'peer'],],
  873: [[39, 'anchor'],[827, 'peer'],[1759, 'peer'],],
  827: [[39, 'anchor'],[873, 'peer'],[1759, 'peer'],],
  875: [[474, 'anchor'],[829, 'peer'],[1761, 'peer'],],
  829: [[474, 'anchor'],[875, 'peer'],[1761, 'peer'],],
  46: [[5, 'anchor'],[771, 'peer'],[1911, 'peer'],],
  771: [[5, 'anchor'],[46, 'peer'],[1911, 'peer'],],
  1911: [[5, 'anchor'],[46, 'peer'],[771, 'peer'],],
  5: [[557, 'peer'],[773, 'peer'],[1911, 'peer'],],
  557: [[5, 'anchor'],[773, 'peer'],[1911, 'peer'],],
  773: [[5, 'anchor'],[557, 'peer'],[1911, 'peer'],],
  1258: [[1744, 'replace'],[422, 'next'],],
  1744: [[1258, 'replace'],[1746, 'next'],],
  422: [[548, 'next'],[1746, 'replace'],],
  548: [[1746, 'replace'],[422, 'peer'],],
  1746: [[548, 'replace'],[422, 'replace'],],
  280: [[1904, 'replace'],[550, 'next'],],
  1904: [[280, 'replace'],[1907, 'next'],],
  550: [[588, 'next'],[1907, 'replace'],],
  588: [[1907, 'replace'],[550, 'peer'],],
  1907: [[550, 'replace'],[588, 'replace'],],
  279: [[542, 'next'],[1001, 'peer'],[1704, 'peer'],],
  542: [[1003, 'peer'],[1122, 'peer'],[1706, 'peer'],],
  331: [[1942, 'replace'],[36, 'peer'],[1923, 'peer'],],
  1942: [[331, 'replace'],[36, 'peer'],[1923, 'peer'],],
  36: [[1709, 'replace'],[331, 'peer'],[1923, 'peer'],],
  1709: [[36, 'replace'],[331, 'peer'],[1923, 'peer'],],
  1923: [[331, 'anchor'],[36, 'peer'],[1942, 'peer'],],
  440: [[1263, 'peer'],[1258, 'anchor'],],
  1263: [[440, 'peer'],[1258, 'peer'],],
  539: [[21, 'next'],[1103, 'peer'],[2626, 'peer'],],
  21: [[442, 'next'],[250, 'peer'],[1004, 'peer'],],
  442: [[533, 'peer'],[1006, 'peer'],[2628, 'peer'],],
  533: [[442, 'anchor'],[1006, 'peer'],[2628, 'peer'],],
  1006: [[442, 'anchor'],[533, 'peer'],[2628, 'peer'],],
  1103: [[529, 'next'],[539, 'peer'],[2626, 'peer'],],
  529: [[532, 'next'],[21, 'peer'],[2627, 'peer'],],
  532: [[1302, 'replace'],[2628, 'peer'],[442, 'peer'],],
  1302: [[532, 'replace'],[2628, 'peer'],[442, 'peer'],],
  2626: [[2627, 'next'],[539, 'peer'],[1103, 'peer'],],
  2627: [[2628, 'next'],[831, 'peer'],[21, 'peer'],],
  2628: [[832, 'peer'],[1750, 'peer'],[442, 'peer'],],
  831: [[2627, 'anchor'],[832, 'elite'],[21, 'peer'],],
  832: [[2628, 'anchor'],[1750, 'peer'],[442, 'peer'],],
  1750: [[832, 'peer'],[2628, 'anchor'],[442, 'peer'],],
  1104: [[527, 'next'],[1103, 'peer'],[539, 'peer'],],
  527: [[528, 'next'],[529, 'peer'],[21, 'peer'],],
  528: [[532, 'peer'],[442, 'peer'],[2628, 'peer'],],
  420: [[691, 'elite'],[1795, 'replace'],[2633, 'replace'],],
  691: [[1795, 'replace'],[1948, 'replace'],[2633, 'replace'],],
  1795: [[691, 'anchor'],[1948, 'peer'],[2633, 'peer'],],
  1948: [[691, 'anchor'],[1795, 'peer'],[2633, 'peer'],],
  2633: [[691, 'anchor'],[1795, 'peer'],[1948, 'peer'],],
  125: [[775, 'peer'],[1811, 'peer'],],
  775: [[125, 'anchor'],[1811, 'peer'],],
  1811: [[125, 'anchor'],[775, 'peer'],],
  1954: [[1966, 'peer'],[1978, 'peer'],],
  1966: [[1954, 'peer'],[1978, 'peer'],],
  1978: [[1954, 'peer'],[1966, 'peer'],],
};

export interface MultiformPeerSpec {
  readonly archetype: UnitPeerArchetype;
  readonly siblingFormId: number;
  readonly anchorId: number;
  readonly peerId: number;
}

/** 多形态单位按当前形态规范 ID 独立登记的固定四列：生态位、另一形态、同龄通用标杆、同龄同类竞品。 */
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

/** 常规特色与区域单位三槽位公式池；候选项按确定性顺序补齐。 */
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
