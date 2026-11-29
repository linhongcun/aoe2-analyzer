/** Issue 1681：阿拉伯与第二批游牧通用文明专属机制卡数据（固定机制事实，纯 TypeScript、无 eco.json 依赖）。 */
export interface MapCivMechanicCardData {
  readonly civ: string;
  readonly title: string;
  readonly summary: string;
  readonly entries: readonly { readonly heading: string; readonly text: string }[];
  readonly note: string;
  readonly civHref: string;
  readonly sourceHref: string;
}

const OFFICIAL_UPDATE = 'https://www.ageofempires.com/news/age-of-empires-ii-definitive-edition-update-81058/';
const card = (
  civ: string,
  title: string,
  summary: string,
  firstHeading: string,
  first: string,
  secondHeading: string,
  second: string,
  note: string,
): MapCivMechanicCardData => ({
  civ,
  title,
  summary,
  entries: [
    { heading: firstHeading, text: first },
    { heading: secondHeading, text: second },
  ],
  note,
  civHref: `/civ/${civ}`,
  sourceHref: OFFICIAL_UPDATE,
});

export const ARABIA_MECHANIC_CARDS: readonly MapCivMechanicCardData[] = Object.freeze([
  card('Khmer', '高棉 · 升时代与建筑前置', '升时代与解锁建筑可跳过建筑前置。', '农田交付', '农田食物免交付。', '村民避袭', '村民可以进房屋避袭。', 'DE 188329 · 标准阿拉伯开局仍需支付升级所需资源。'),
  card('Mongols', '蒙古 · 猎人工作效率', '猎人采集猎物的工作速度提高 40%。', '适用对象', '狩猎食物，含鹿与野猪。', '开局节奏', '猎物位置与推鹿条件影响升封时机。', 'DE 188329 · 采集效率不对应固定的升封分钟数。'),
  card('Chinese', '中国 · 标准开局的村民与资源', '标准开局多 3 农，共 6 农。', '初始资源', '食物 −200、木材 −50。', '城镇中心', '视野 +7，人口空间 +15。', 'DE 188329 · 适用于标准随机地图开局。游牧与帝国战争需另核出生条件。'),
  card('Lithuanians', '立陶宛 · 每座城镇中心的食物', '每座城镇中心提供 100 肉。', '开局', '初始城镇中心提供食物缓冲。', '扩张', '城堡时代增建城镇中心同样获得食物。', 'DE 188329 · 按每座城镇中心计入。'),
]);

export const NOMAD_MECHANIC_CARDS: readonly MapCivMechanicCardData[] = Object.freeze([
  card('Persians', '波斯 · 首座城镇中心完工', '首座城镇中心完工后，获得 50 肉、50 木。', '完工前', '这笔资源尚未到账。', '码头与城镇中心', '生命值 +100%，从黑暗时代起工作提速。', 'DE 188329 · 游牧无初始城镇中心。规划首码头时先核对现有木材。'),
  card('Malians', '马里 · 建筑木材折扣', '船坞及后续建筑的木材费用降低 15%。', '首座城镇中心', '按原木材费用建造。', '首座船坞', '标准费用 150 木，建造时享受木费折扣。', 'DE 188329 · 此优势体现为建造折价，开局木材库存照常计算。'),
  card('Spanish', '西班牙 · 首座城镇中心的例外', '建筑工建造速度提高 30%，游牧首座城镇中心除外。', '首座城镇中心', '按常规建造速度完工。', '船坞与城堡', '首座船坞及后续城堡、军事建筑可享受建造提速。', 'DE 188329 · 工时还取决于参与建造的村民数。'),
  card('Sicilians', '西西里 · 首座城镇中心与石料', '首座城镇中心完工后获得 100 石。', '首座城镇中心', '完工前无法使用这笔石料。', '后续建设', '后续城镇中心建造速度 +100%，防御工事 +50%。', 'DE 188329 · 区分游牧首座城镇中心与后续城镇中心。'),
  card('Huns', '匈奴 · 首座城镇中心与侦察马', '游牧首座城镇中心可产生一匹侦察马。', '房屋', '免建房屋，初始木材 −100。', '首码头预算', '先扣除首座城镇中心所需木材，再判断能否开码头。', 'DE 188329 · 按本局地图脚本核对初始库存。'),
]);

export function findMapCivMechanicCard(cards: readonly MapCivMechanicCardData[], civ: string): MapCivMechanicCardData | null {
  return cards.find((item) => item.civ === civ) ?? null;
}
