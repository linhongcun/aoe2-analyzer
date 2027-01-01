/** 步骤 01 轻量文明摘要；只读文明目录文本，不引入核心目录或经济数据。 */
import type { Civ } from '../../../domain/types';

const CURATED: Record<string, string[]> = {
  Bengalis: ['升时代时每座城镇中心赠送 2 名村民，城堡落地人口弹性更高。'],
  Khmer: ['升时代免建筑前置，可直接按目标建筑组织封建过渡。'],
  Huns: ['免建造房屋，开局木材压力更低；维护估算仅计农田续种。'],
  Armenians: ['强化教堂替代修道院；部分特殊经济机制按通用经济估算时会明确降级提示。'],
  Georgians: ['强化教堂替代修道院；部分特殊经济机制按通用经济估算时会明确降级提示。'],
  Bulgarians: ['可使用营垒作为城堡时代军事产地，落地建筑选择更灵活。'],
  Chinese: ['开局村民更多但初始资源更紧，规划器会按固定起始人口实算。'],
  Mayans: ['开局多 1 名村民，自然食物与采集持续时间在模拟中单独生效。'],
  Saracens: ['已启用萨拉森市场机制：开局自动生效 5% 市场手续费（常规 30%），建造市场减免 100 木（仅需 75 木）。'],
  Turks: ['已启用土耳其直帝机制：到达帝王时代自动免费完成化学（省 300 食 200 金 · 100 秒）；默认 1v1 不计团队火药加速 -20%。'],
  Bohemians: ['波希米亚城堡时代可研究化学并训练火枪手；手推炮与榴弹炮仍严格受帝王时代门槛约束。'],
  Hindustanis: ['研究城堡时代特色科技大干道后，市场手续费切换为 10%（与行会不叠乘）。'],
};

const HARD_NON_ECO_RE =
  /攻击|伤害|护甲|射程|狼群|窃取|抢掠|[击战]败|徒步士兵|敌方|驻扎容量|村民.*驻扎|铁匠铺|可以训练|(?:恢复|建筑).*生命值/;
const OPENING_ECO_RE =
  /初始|开局|开始游戏|经济升级|升级[到至]|进入下|[村农]民|伐木|猎人|羊倌|采果|矿工|捕鱼|牲畜|农田|磨坊|养鱼场|聚落|房屋|城镇中心|建筑[工的]|织布机|推车|建成后|靶场和马厩|科技后获得/;

export function customCivSummary(civ: Civ | null | undefined): string[] {
  if (!civ) return ['未选择文明时按通用文明计算；建筑、科技与兵种仍按通用科技树过滤。'];
  const curated = CURATED[civ.en];
  if (curated) return curated;
  const eco = civ.bon.filter((line) => !HARD_NON_ECO_RE.test(line) && OPENING_ECO_RE.test(line)).slice(0, 2);
  return eco.length ? eco : ['该文明通用经济机制已计入模拟；特殊机制缺口会在结果区明确提示。'];
}
