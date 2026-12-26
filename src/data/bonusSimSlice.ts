import slice from 'virtual:bonus-sim-slice';
import type { BonusSimSlice } from '../domain/bonusSimEval';

/** 构建期由 bonusSimEval.ts 派生计算的加成模拟/施工判定切片（避免 bonusUsage 拉入 civ-effects/build-sim-coverage/construction，issue 2624）。 */
export const BONUS_SIM_SLICE: BonusSimSlice = slice as unknown as BonusSimSlice;
