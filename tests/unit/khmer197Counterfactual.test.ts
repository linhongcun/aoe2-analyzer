/** Whole654 removal retains physical supply without advertising no-return-walk. */
import { describe, expect, it } from 'vitest';
import eco from '../../data/game/eco.json';
import units from '../../data/game/units.json';
import { buildOrders } from '../../src/data/buildOrders';
import { civSimNotes, simulateBuild, type EcoData, type UpgradeData } from '../../src/domain/buildSim';
const E = eco as unknown as EcoData;
const ups = Object.fromEntries(units.filter((u) => u.up).map((u) => [u.id, u.up])) as UpgradeData;
const PREREQ = '当前开局免建筑前置已计入，显式建筑照常付费建造';
const FARM = '农田按免回仓、田内走动折损与供给上限校准计入';
const DETAIL = '高棉农田免去回仓往返并直入库存，但仍计入田内走动折损与农田供给上限；经典模板不模拟食物池启动、耗尽与续种。';
const without654 = () => {
  const e = structuredClone(E);
  e.civEco.Khmer = e.civEco.Khmer!.filter((r) => r.tech !== 654);
  return e;
};
describe('Khmer whole654 counterfactual disclosure', () => {
  it('public notes retain638 but do not advertise no-return-walk after the whole654 group is removed', () => {
    expect(civSimNotes(without654(), 'Khmer', 'fast-castle-boom')).toEqual([PREREQ]);
  });
  it('the public real timeline assumptions omit the no-return-walk note and detail after whole654 removal', () => {
    const b = buildOrders.find((order) => order.id === 'fast-castle-boom')!;
    const assumptions = simulateBuild(b, 'Khmer', without654(), ups, { autoHouses: false }).model.assumptions;
    expect(assumptions).toContain(PREREQ);
    expect(assumptions).not.toContain(FARM);
    expect(assumptions).not.toContain(DETAIL);
  });
});
