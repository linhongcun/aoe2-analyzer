import { beforeAll, describe, expect, it } from 'vitest';
import { loadCore, loadTrees, type Core } from '../../src/data';
import {
  calculateSiege,
  decodeSiege,
  decodeSiegeWithTrim,
  defaultSiegeTargetAge,
  encodeSiege,
  siegeArmorTechs,
  siegeAttackerTechs,
  siegeUnitCounter,
  siegeUnitEntryVerified,
  SIEGE_UNIT_IDS,
} from '../../src/domain/siege';
import type { Building, Trees } from '../../src/domain/types';
import { siegeArmorEmptyNote, siegeCivNote, siegeTargetAgeNote, tractionSiegeTechHint } from '../../src/features/siege/siegeDisplay';
import { unitSiegeHref } from '../../src/features/units/siegeEntry';
import { tractionSiegeHref } from '../../src/features/units/components/TractionSiegeEntry';

let core: Core;
let trees: Trees;

beforeAll(async () => {
  [core, trees] = await Promise.all([loadCore(), loadTrees()]);
});

const catalog = () => ({ ...core, trees });
const traction = () => core.unitById[1942]!;
const castle = () => core.buildingById[82]!;

describe('Issue 1699: 三国牵引抛石机攻城拆建筑', () => {
  it('登记顺序、默认时代、量词、裸链接规范化与单位入口正确', () => {
    expect(SIEGE_UNIT_IDS).toEqual([1258, 422, 548, 1744, 1746, 331, 1942, 280, 550, 588, 36, 1709]);
    expect(defaultSiegeTargetAge(traction())).toBe(4);
    expect(siegeUnitCounter(1942)).toBe('台');
    const decoded = decodeSiege('?unit=1942', catalog());
    expect(decoded).toEqual({ unit: 1942, n: 4, bldg: 82, civ: '', dciv: '', armor: [], techs: [], aage: 4, bage: 4, budget: 1600 });
    expect(encodeSiege(decoded)).toBe('unit=1942&n=4&bldg=82');
    expect(unitSiegeHref(traction(), castle())).toBe('/siege?unit=1942');
    expect(siegeUnitEntryVerified(traction(), castle())).toBe(true);
    expect(tractionSiegeHref('')).toBe('/siege?unit=1942');
    expect(tractionSiegeHref('Shu')).toBe('/siege?unit=1942&civ=Shu');
    expect(tractionSiegeHref('Shu', [47, 377])).toBe('/siege?unit=1942&civ=Shu&techs=47%2C377');
  });

  it('科技交集严格为蜀 47/377、魏吴仅 47、不可训练文明为空，1081 不设开关', () => {
    const ctx = catalog();
    expect(siegeAttackerTechs(traction(), 'Shu', ctx).map((t) => t.id)).toEqual([47, 377]);
    expect(siegeAttackerTechs(traction(), 'Wei', ctx).map((t) => t.id)).toEqual([47]);
    expect(siegeAttackerTechs(traction(), 'Wu', ctx).map((t) => t.id)).toEqual([47]);
    expect(siegeAttackerTechs(traction(), 'Chinese', ctx)).toEqual([]);
    expect(siegeAttackerTechs(traction(), '', ctx).map((t) => t.id)).toEqual([47, 377]);
    for (const civ of ['Shu', 'Wei', 'Wu', '']) {
      expect(siegeAttackerTechs(traction(), civ, ctx).some((t) => t.id === 1081)).toBe(false);
    }
  });

  it('独立验收数值：分享样例、默认城堡四组合、魏石墙跨时代与中国 331 对照精确吻合', () => {
    const ctx = catalog();
    const u = traction();
    const sample = calculateSiege(u, core.buildingById[79]!, 6, 'Shu', [50], [47], ctx, 3);
    expect(sample).toEqual({ verified: true, damage: 276, hits: 1, gameSeconds: 0, realSeconds: 0, targetHp: 1122 });

    const both = calculateSiege(u, castle(), 4, 'Shu', [], [47, 377], ctx, 4);
    expect(both).toMatchObject({ verified: true, damage: 311, hits: 4, gameSeconds: 33, targetHp: 4800 });
    if (both.verified) {
      expect(both.damage * 4).toBe(1244);
      expect(both.realSeconds.toFixed(1)).toBe('19.4');
    }
    expect(calculateSiege(u, castle(), 4, 'Shu', [], [], ctx, 4)).toMatchObject({ verified: true, damage: 264, hits: 5, gameSeconds: 44 });
    expect(calculateSiege(u, castle(), 4, 'Shu', [], [47], ctx, 4)).toMatchObject({ verified: true, damage: 265, hits: 5, gameSeconds: 44 });

    for (const [age, hp, hits, seconds] of [
      [2, 1080, 1, 0],
      [3, 1800, 2, 11],
    ] as const) {
      const wall = calculateSiege(u, core.buildingById[117]!, 6, 'Wei', [], [47], ctx, age);
      expect(wall).toMatchObject({ verified: true, damage: 257, hits, gameSeconds: seconds, targetHp: hp });
      if (wall.verified) expect(wall.damage * 6).toBe(1542);
    }

    const control = calculateSiege(core.unitById[331]!, castle(), 4, 'Chinese', [], [], ctx, 4);
    expect(control).toMatchObject({ verified: true, damage: 431, hits: 3, gameSeconds: 20, targetHp: 4800 });
    if (control.verified) expect(control.realSeconds.toFixed(1)).toBe('11.8');
    for (const civ of ['Wei', 'Shu', 'Wu']) {
      expect(calculateSiege(core.unitById[331]!, castle(), 4, civ, [], [], ctx, 4).verified).toBe(false);
    }
  });

  it('脏攻方参数只裁不适用项，守方石工术、数量、目标与时代独立保留；全无效则省略 techs', () => {
    const ctx = catalog();
    const dirty = decodeSiegeWithTrim('?unit=1942&n=6&bldg=79&civ=Wu&armor=50&techs=47%2C377%2C1081%2C99999&bage=3', ctx);
    expect(dirty.config).toEqual({ unit: 1942, n: 6, bldg: 79, civ: 'Wu', dciv: '', armor: [50], techs: [47], aage: 4, bage: 3, budget: 1600 });
    expect(dirty.trimmedTechs).toEqual([377, 1081, 99999]);
    expect(encodeSiege(dirty.config)).toBe('unit=1942&n=6&bldg=79&civ=Wu&armor=50&techs=47&bage=3');

    const allBad = decodeSiegeWithTrim('?unit=1942&civ=Wei&techs=377%2C1081%2C99999', ctx);
    expect(allBad.config.techs).toEqual([]);
    expect(allBad.trimmedTechs).toEqual([377, 1081, 99999]);
    expect(encodeSiege(allBad.config)).not.toContain('techs=');

    const reordered = decodeSiegeWithTrim('?unit=1942&civ=Shu&techs=377%2C47', ctx);
    expect(reordered.config.techs).toEqual([47, 377]);
    expect(reordered.trimmedTechs).toEqual([]);
  });

  it('已知不可训练文明保留文明和单位并机器可判别停算，未知文明串只解码为不限文明', () => {
    const ctx = catalog();
    const known = decodeSiege('?unit=1942&civ=Chinese', ctx);
    expect(known).toMatchObject({ unit: 1942, civ: 'Chinese' });
    const stopped = calculateSiege(traction(), castle(), 4, 'Chinese', [], [], ctx, 4);
    expect(stopped).toMatchObject({ verified: false, code: 'untrainable' });
    const unknown = decodeSiege('?unit=1942&civ=NotACiv', ctx);
    expect(unknown).toMatchObject({ unit: 1942, civ: '' });
  });

  it('缺生命、null 生命与缺近战/所有建筑护甲机器可判别停算；显式零护甲仍有效', () => {
    const ctx = catalog();
    const u = traction();
    for (const hp of [undefined, null]) {
      const fixture = { ...castle(), hp } as unknown as Building;
      const res = calculateSiege(u, fixture, 4, 'Shu', [], [47, 377], ctx, 4);
      expect(res).toMatchObject({ verified: false, code: 'missing-target-hp' });
      expect(siegeTargetAgeNote(fixture)).toBeNull();
    }
    const noMelee = { ...castle(), ma: undefined } as unknown as Building;
    expect(calculateSiege(u, noMelee, 4, 'Shu', [], [], ctx, 4)).toMatchObject({ verified: false, code: 'missing-target-armor', missingCategory: '近战' });
    const noBuildingArmor = { ...castle(), barm: null } as unknown as Building;
    expect(calculateSiege(u, noBuildingArmor, 4, 'Shu', [], [], ctx, 4)).toMatchObject({
      verified: false,
      code: 'missing-target-armor',
      missingCategory: '所有建筑',
    });
    const explicitZero = { ...castle(), barm: 0 };
    expect(calculateSiege(u, explicitZero, 4, 'Shu', [], [], ctx, 4).verified).toBe(true);
  });

  it('1942 输入口径、已选科技说明与石墙守方空态事实符合验收文案', () => {
    const techs = siegeAttackerTechs(traction(), 'Shu', catalog());
    expect(siegeCivNote(traction(), '', techs, [])).toBe('不计文明加成；未勾选科技时使用目录基础值。');
    expect(siegeCivNote(traction(), 'Shu', techs, [])).toBe('只列蜀可用、且能计入主弹伤害的科技。');
    expect(siegeCivNote(traction(), 'Chinese', [], [])).toBe('中国无法训练牵引抛石机。');
    expect(tractionSiegeTechHint(techs, [47, 377])).toBe('化学：基础攻击 +1。 攻城技师：仅「所有建筑」加成 ×1.2，再分项扣甲。');
    expect(tractionSiegeTechHint(techs, [])).toBeNull();
    expect(siegeArmorTechs(core.buildingById[117]!)).toEqual([]);
    expect(core.techById[50]!.zh).toBe('石工术');
    expect(siegeArmorEmptyNote(traction(), core.buildingById[117]!)).toBe('石墙不适用石工术、建筑学，且「围墙」为城堡／城楼生命科技，不作用于石墙建筑。');
    expect(siegeArmorEmptyNote(traction(), core.buildingById[50]!)).toBe('当前建筑没有可核实的守方防御科技，未提供选项。');
    expect(siegeArmorEmptyNote(traction(), core.buildingById[487]!)).toBe('当前建筑没有可核实的守方防御科技，未提供选项。');
    expect(siegeArmorEmptyNote(core.unitById[331]!, core.buildingById[117]!)).toBe(
      '石墙不适用石工术、建筑学，且「围墙」为城堡／城楼生命科技，不作用于石墙建筑。',
    );
  });
});
