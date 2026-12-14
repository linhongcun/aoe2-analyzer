export interface HomeWikiCountInput {
  readonly civs: number;
  readonly units: number;
  readonly buildings: number;
  readonly techs: number;
  readonly maps: number;
  readonly bonuses: number;
}

export interface HomeWikiStatItem {
  readonly key: 'civs' | 'units' | 'buildings' | 'techs' | 'maps' | 'bonuses';
  readonly value: number;
  readonly unit: string;
}

export type HeroCountInput = HomeWikiCountInput;

export function homeWikiStats(input: HomeWikiCountInput): readonly HomeWikiStatItem[] {
  return [
    { key: 'civs', value: input.civs, unit: '个文明' },
    { key: 'units', value: input.units, unit: '个系列' },
    { key: 'buildings', value: input.buildings, unit: '种建筑' },
    { key: 'techs', value: input.techs, unit: '项科技' },
    { key: 'maps', value: input.maps, unit: '张标准随机地图' },
    { key: 'bonuses', value: input.bonuses, unit: '条（含团队）' },
  ] as const;
}

export function heroStats(input: HomeWikiCountInput): readonly HomeWikiStatItem[] {
  return homeWikiStats(input);
}
