export interface HeroCountInput {
  civs: number;
  units: number;
  techs: number;
  buildings: number;
}

export function heroStats(input: HeroCountInput) {
  return [
    { key: 'civs', label: '文明', value: input.civs },
    { key: 'units', label: '单位', value: input.units },
    { key: 'techs', label: '科技', value: input.techs },
    { key: 'buildings', label: '建筑', value: input.buildings },
  ] as const;
}
