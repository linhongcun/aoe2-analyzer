/** 文明加成卡片左侧对象图标映射：对象关键词优先，未命中按分类兜底（体验设计定稿 §五）。 */
import type { BonusCat } from '../../../domain/civBonus';
import type { IconName } from '../../../shared/ui/Icon';

// 先剥离「黑暗/封建/城堡/帝王(/)?时代」再匹配，避免 Castle Age 误命中城堡。
const ERA_RE = /(?:(?:黑暗|封建|城堡|帝王)\/?)+时代/g;

// 按优先序从上到下、每行从左到右，任一命中即停。
const KEYWORD_RULES: readonly (readonly [IconName, readonly (string | RegExp)[]])[] = [
  ['apple', ['采果', '果树']],
  ['shopping-cart', [/骡车(?!科技)/, '贸易', '商队', '市场']],
  ['wheat', ['磨坊', '农田', '农场', '牧场', '牲畜', '狩猎', '猎人', '牧羊']],
  ['church', ['教堂', '修道院', '僧侣', '圣物', '传教']],
  ['ship', ['船', '舰', '码头', '海军', '养鱼', '楼船']],
  ['chevrons-up', ['提前', '升级至', '下一个时代']],
  ['backpack', ['织布机', '携带', '村民', '人口']],
  ['castle', ['城堡', '堡垒']],
  ['chess-knight', ['骑', /马厩(?!科技)/, '骆驼', '象兵', '血统']],
  ['pickaxe', ['采矿', '矿工', '石料', '伐木']],
  ['bow-arrow', ['弓', '弩', '射手', '箭塔']],
  ['landmark', ['城镇中心', '建筑', '房屋', '塔', '城墙', '防御工事', '兵营']],
  ['flask-conical', ['科技', '研究', '升级', '化学', '战术']],
  ['shield', ['护甲', '伤害', '防御', '生命值', '抵抗']],
  ['swords', ['军', '兵', '单位', '攻击', '训练', '武器', '攻城', '卫队', '火药']],
  ['coins', ['费用', '花费', '黄金', '食物', '木材', '资源', '免费']],
];

// 未命中对象词时按分类兜底（仅用于选图，分类文字顺序不变）。
const CAT_FALLBACK: readonly (readonly [BonusCat, IconName])[] = [
  ['海军', 'ship'],
  ['僧侣', 'church'],
  ['科技', 'flask-conical'],
  ['军事', 'swords'],
  ['经济', 'wheat'],
  ['建筑', 'landmark'],
  ['费用', 'coins'],
];

export type CivBonusIconVia = 'team' | 'keyword' | 'category' | 'fallback';

export function civBonusIconMatch(b: { zh: string; cats: readonly BonusCat[]; team: boolean }): { icon: IconName; via: CivBonusIconVia } {
  if (b.team) return { icon: 'users', via: 'team' };
  const probe = b.zh.replace(ERA_RE, '');
  for (const [icon, words] of KEYWORD_RULES) {
    if (words.some((w) => (typeof w === 'string' ? probe.includes(w) : w.test(probe)))) return { icon, via: 'keyword' };
  }
  for (const [cat, icon] of CAT_FALLBACK) {
    if (b.cats.includes(cat)) return { icon, via: 'category' };
  }
  return { icon: 'sparkles', via: 'fallback' };
}

export function civBonusIcon(b: { zh: string; cats: readonly BonusCat[]; team: boolean }): IconName {
  return civBonusIconMatch(b).icon;
}
