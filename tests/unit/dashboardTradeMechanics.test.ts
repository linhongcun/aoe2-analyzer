/** Unit tests for DE 188329 team trade mechanics & trees-null fallback (issue 2643). */
import { beforeAll, describe, expect, it } from 'vitest';
import { civs, loadCore, loadTrees, type Core } from '../../src/data';
import { buildTeamTradeMechanics } from '../../src/domain/dashboardTradeMechanics';
import type { Trees } from '../../src/domain/types';

let core: Core;
let trees: Trees;

beforeAll(async () => {
  [core, trees] = await Promise.all([loadCore(), loadTrees()]);
});

describe('buildTeamTradeMechanics DE 188329 (issue 2643)', () => {
  it('outputs 7 fixed mechanics with Caravan +20% (56/56 incl. Varangians) and Caravanserai from building catalog', () => {
    const rows = buildTeamTradeMechanics(civs, core, trees);
    expect(rows).toHaveLength(7);
    expect(rows.map((r) => r.id)).toEqual([
      'tb-spanish', 'tb-bengalis', 'tb-bohemians', 'tech-506', 'bldg-1754', 'tech-499', 'tech-48',
    ]);

    const caravan = rows.find((r) => r.id === 'tech-48')!;
    expect(caravan.effectText).toContain('+20%');
    expect(caravan.effectText).not.toContain('+50%');
    expect(caravan.availabilityNote).toBe('56/56 国可研究（含瓦兰吉人）');
    for (const token of ['瓦兰吉', '1490', '+50%', '1.0835', '+30.02%', '仅自身生效']) {
      expect(caravan.caveat, token).toContain(token);
    }
    expect(caravan.href).toBe('/tech/48');

    const caravanserai = rows.find((r) => r.id === 'bldg-1754')!;
    expect(caravanserai.ownersLabel).toBe('印度斯坦、波斯');
    expect(caravanserai.costLabel).toContain('175 木');
    expect(caravanserai.costLabel).toContain('50 石');
    expect(caravanserai.href).toBe('/building/1754');

    const gtr = rows.find((r) => r.id === 'tech-506')!;
    expect(gtr.caveat).toContain('不能据此断言每趟载金增加');
    expect(gtr.href).toBe('/tech/506');

    const silk = rows.find((r) => r.id === 'tech-499')!;
    expect(silk.effectText).toContain('-50%');
    expect(silk.href).toBe('/tech/499');
  });

  it('degrades Caravan availability safely when trees is null without claiming full coverage', () => {
    const rows = buildTeamTradeMechanics(civs, core, null);
    expect(rows).toHaveLength(7);
    const caravan = rows.find((r) => r.id === 'tech-48')!;
    expect(caravan.availabilityNote).toBe('可研究文明暂未核实');
    expect(caravan.availabilityNote).not.toContain('56/56');
    for (const token of ['瓦兰吉', '1490', '+50%', '1.0835', '+30.02%', '仅自身生效']) {
      expect(caravan.caveat, token).toContain(token);
    }
  });
});
