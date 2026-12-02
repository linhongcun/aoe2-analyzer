export interface HeroCountInput {
  civs: number;
  units: number;
  techs: number;
  buildings: number;
}

export function heroStats(input: HeroCountInput) {
  return [
    { key: 'civs', label: '决定版文明', value: input.civs },
    { key: 'units', label: '作战单位家族', value: input.units },
    { key: 'techs', label: '可研科技项', value: input.techs },
    { key: 'buildings', label: '游戏建筑', value: input.buildings },
  ] as const;
}
