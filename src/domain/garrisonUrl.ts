/** 驻军预览 URL 序列化与默认驻军行（零 JSON 依赖）。 */
import { TC_BY_AGE, VILLAGER_UNIT_ID } from './gameIds';

export type GarrisonEntry = 'enter' | 'created' | 'deposit';
export interface GeneralGarrisonRow { unitId: number; count: string; entry: GarrisonEntry; }
export interface GeneralGarrisonConfig { civ: string; age: number; techs: number[]; rows: GeneralGarrisonRow[]; }

const DEFAULT_VILLAGER_GARRISON_HOSTS = new Set<number>([TC_BY_AGE[0]!, 79, 234, 235]);

export const defaultGarrisonRows = (buildingId: number): GeneralGarrisonRow[] =>
  DEFAULT_VILLAGER_GARRISON_HOSTS.has(buildingId) ? [{ unitId: VILLAGER_UNIT_ID, count: '0', entry: 'enter' }] : [];

export function writeGeneralGarrison(config: GeneralGarrisonConfig): URLSearchParams {
  return new URLSearchParams({
    tab: 'garrison', gv: '2', civ: config.civ, age: String(config.age),
    gtechs: [...new Set(config.techs)].sort((a, b) => a - b).join(','),
    army: config.rows.map((r) => `${r.unitId}:${r.count}:${r.entry === 'enter' ? 'e' : r.entry === 'deposit' ? 'd' : 'c'}`).join(','),
  });
}
