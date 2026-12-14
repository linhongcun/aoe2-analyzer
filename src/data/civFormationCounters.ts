import raw from '../../data/content/civ-formation-counters.json';
import type { CivFormationCountersData } from '../domain/formationCounters';

/** 阵容对敌对策内容唯一类型化入口；数据本身不落费用、名称或结果链接。 */
export const CIV_FORMATION_COUNTERS = raw as CivFormationCountersData;
