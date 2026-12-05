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
};

export function customCivSummary(civ: Civ | null | undefined): string[] {
  if (!civ) return ['未选择文明时按通用文明计算；建筑、科技与兵种仍按通用科技树过滤。'];
  const curated = CURATED[civ.en];
  if (curated) return curated;
  const eco = civ.bon.filter((line) => /食物|木材|黄金|石料|村民|农田|采集|房屋|建筑|科技|时代/.test(line)).slice(0, 2);
  return eco.length ? eco : ['该文明通用经济机制已计入模拟；特殊机制缺口会在结果区明确提示。'];
}
