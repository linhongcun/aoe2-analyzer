import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { validateDocument } from '../../scripts/content-schema.mjs';
import { CORE } from '../../src/data/core';
import { DAT, type DatProjectilePassThroughScope } from '../../src/domain/datEffects';
import { modeledFullProjectiles } from '../../src/domain/duelFighter';
import { detectUnitUnmodeled } from '../../src/domain/duelUnmodeled';
import { presetUpTo, simTechs, simulate } from '../../src/domain/simulator';
import { classifyTechDataConsumption } from '../../src/domain/techDetailCost';
import { techEffectEntries } from '../../src/domain/techDetailView';
import type { Unit, UnitForm } from '../../src/domain/types';
import { projectSubformUnit, resolveUnitOrForm } from '../../src/domain/unitForm';
import { ctx } from './helpers';

const byId = CORE.unitById;
const techById = CORE.techById;

describe('Issue 1919 直线穿透校准与 Rule 4 冻结 TS 契约', () => {
  it('1) units.json 目录固有穿透精确 9 顶层 / 0 子形态，仅 1741/1743 导出倍率 1，7 个 SmartMode=0 真例与全反例严格省略', () => {
    const passThroughIds = CORE.units
      .filter((u) => u.projectilePassThrough === true)
      .map((u) => u.id)
      .sort((a, b) => a - b);
    expect(passThroughIds).toEqual([279, 542, 1004, 1006, 1120, 1122, 1741, 1743, 1962]);

    const ratioEntries = CORE.units
      .filter((u) => u.projectilePassThroughRatio !== undefined)
      .map((u) => [u.id, u.projectilePassThroughRatio] as const)
      .sort((a, b) => a[0] - b[0]);
    expect(ratioEntries).toEqual([
      [1741, 1],
      [1743, 1],
    ]);
    for (const [, ratio] of ratioEntries) {
      expect(Number.isInteger(ratio)).toBe(true);
    }

    // 7 个 SmartMode=0 真例：绝不伪造引擎默认 0.5，也不误导未启用原值 1
    for (const uid of [279, 542, 1004, 1006, 1120, 1122, 1962]) {
      expect(byId[uid]!.projectilePassThrough, `unit ${uid}`).toBe(true);
      expect(byId[uid]!.projectilePassThroughRatio, `unit ${uid} ratio`).toBeUndefined();
      expect('projectilePassThroughRatio' in byId[uid]!).toBe(false);
    }

    // 反例（含 1948 楼船、2626/2627/2628 趸船、4/24/492 副弹丸及非穿透远程单位）均严格省略
    for (const uid of [4, 24, 492, 1948, 2626, 2627, 2628, 1001, 1003, 1126, 1128, 1968, 1970, 2633, 1942]) {
      expect(byId[uid]!.projectilePassThrough, `neg ${uid}`).toBeUndefined();
      expect(byId[uid]!.projectilePassThroughRatio, `neg ${uid} ratio`).toBeUndefined();
    }

    // 全部 7 组子形态（含 1980 蜀战车·掩护）均不含穿透与倍率字段
    const forms = CORE.units.flatMap((u) => (u.form ? [u.form] : []));
    expect(forms).toHaveLength(7);
    for (const form of forms) {
      expect(form.projectilePassThrough, `form ${form.id}`).toBeUndefined();
      expect(form.projectilePassThroughRatio, `form ${form.id} ratio`).toBeUndefined();
      expect('projectilePassThrough' in form).toBe(false);
      expect('projectilePassThroughRatio' in form).toBe(false);
    }
  });

  it('2) projectSubformUnit 对真实 1962->1980 与合成主/子形态均严格隔离 projectilePassThrough 与 projectilePassThroughRatio', () => {
    const owner1962 = byId[1962]!;
    const form1980 = owner1962.form!;
    const projected1980 = projectSubformUnit(owner1962, form1980);
    expect(owner1962.projectilePassThrough).toBe(true);
    expect(projected1980.id).toBe(1980);
    expect(projected1980.projectilePassThrough).toBeUndefined();
    expect(projected1980.projectilePassThroughRatio).toBeUndefined();

    // 合成：父单位带倍率 1、子形态不带 → 子形态投影必须为 undefined
    const ownerWithRatio: Unit = { ...owner1962, projectilePassThrough: true, projectilePassThroughRatio: 1 };
    const projCleared = projectSubformUnit(ownerWithRatio, form1980);
    expect(projCleared.projectilePassThrough).toBeUndefined();
    expect(projCleared.projectilePassThroughRatio).toBeUndefined();

    // 合成：父单位不带穿透、子形态带穿透与倍率 0.25 → 子形态完整透传
    const ownerNoPt: Unit = { ...owner1962, projectilePassThrough: undefined, projectilePassThroughRatio: undefined };
    const formWithRatio: UnitForm = { ...form1980, projectilePassThrough: true, projectilePassThroughRatio: 0.25 };
    const projFromForm = projectSubformUnit(ownerNoPt, formWithRatio);
    expect(projFromForm.projectilePassThrough).toBe(true);
    expect(projFromForm.projectilePassThroughRatio).toBe(0.25);

    // 合成：父子均带不同倍率 → 严格以子形态自身为准
    const projOverride = projectSubformUnit(ownerWithRatio, formWithRatio);
    expect(projOverride.projectilePassThrough).toBe(true);
    expect(projOverride.projectilePassThroughRatio).toBe(0.25);
  });

  it('3) DAT.projectilePassThrough 满足冻结 DatProjectilePassThroughScope 契约，相邻弹丸作用域零漂移', () => {
    const scopes: Record<string, DatProjectilePassThroughScope> | undefined = DAT.projectilePassThrough;
    expect(scopes).toEqual({
      Malon: { units: [6, 7, 185, 2569, 2571], buildings: [], ratio: 0.3 },
      Pirotechnia: { units: [5], buildings: [], ratio: 0.15 },
    });
    for (const [techEn, scope] of Object.entries(scopes ?? {})) {
      expect(typeof scope.ratio, techEn).toBe('number');
      expect(Number.isFinite(scope.ratio), techEn).toBe(true);
      expect(scope.ratio, techEn).toBeGreaterThan(0);
    }

    // 相邻作用域零漂移
    expect(DAT.projectilePoison).toEqual({
      Curare: { units: [4, 24, 492, 2579, 2581], buildings: [79, 82, 109, 234, 235] },
    });
    expect(DAT.projectileGuidance).toEqual({
      Arquebus: { units: [5, 36, 420, 691, 1001, 1003], buildings: [236], tracking: true, speed: true },
    });
    expect(DAT.ballistics).toBeDefined();
    expect(DAT.ballistics!.units).toHaveLength(67);
    expect(DAT.ballistics!.chargeOnly).toHaveLength(2);
    expect(DAT.ballistics!.buildings).toHaveLength(11);
  });

  it('4) data-units.json 与 data-effects.json Schema 严格放行合法值并拒收非法倍率、孤立字段与缺失 ratio', () => {
    const unitsRaw = JSON.parse(readFileSync('data/game/units.json', 'utf8')) as Record<string, unknown>[];
    expect(validateDocument('data/game/units.json', unitsRaw).valid).toBe(true);

    const idx1741 = unitsRaw.findIndex((u) => u.id === 1741);
    const idx1948 = unitsRaw.findIndex((u) => u.id === 1948);
    const idx1962 = unitsRaw.findIndex((u) => u.id === 1962);
    expect(idx1741).toBeGreaterThanOrEqual(0);
    expect(idx1948).toBeGreaterThanOrEqual(0);
    expect(idx1962).toBeGreaterThanOrEqual(0);

    // 顶层非法倍率拒收
    for (const badRatio of [0, -0.5, '1', true, null]) {
      const mutated = structuredClone(unitsRaw);
      mutated[idx1741]!.projectilePassThroughRatio = badRatio;
      expect(validateDocument('data/game/units.json', mutated).valid, `top badRatio=${String(badRatio)}`).toBe(false);
    }
    // 顶层孤立 dependentRequired 拒收（无 projectilePassThrough 却带 projectilePassThroughRatio）
    {
      const mutated = structuredClone(unitsRaw);
      mutated[idx1948]!.projectilePassThroughRatio = 0.5;
      expect(validateDocument('data/game/units.json', mutated).valid, 'top orphan ratio').toBe(false);
    }

    // 子形态孤立 dependentRequired 拒收、合法组合放行、非法倍率拒收
    {
      const orphanForm = structuredClone(unitsRaw);
      (orphanForm[idx1962]!.form as Record<string, unknown>).projectilePassThroughRatio = 0.5;
      expect(validateDocument('data/game/units.json', orphanForm).valid, 'form orphan ratio').toBe(false);

      const validForm = structuredClone(unitsRaw);
      const vf = validForm[idx1962]!.form as Record<string, unknown>;
      vf.projectilePassThrough = true;
      vf.projectilePassThroughRatio = 0.5;
      expect(validateDocument('data/game/units.json', validForm).valid, 'form valid pt+ratio').toBe(true);

      for (const badRatio of [0, -0.25, '0.5', false, null]) {
        const badForm = structuredClone(unitsRaw);
        const bf = badForm[idx1962]!.form as Record<string, unknown>;
        bf.projectilePassThrough = true;
        bf.projectilePassThroughRatio = badRatio;
        expect(validateDocument('data/game/units.json', badForm).valid, `form badRatio=${String(badRatio)}`).toBe(false);
      }
    }

    // data-effects.json：缺 ratio、非正/非数值 ratio、未知额外键均拒收
    const effectsRaw = JSON.parse(readFileSync('data/game/effects.json', 'utf8')) as {
      projectilePassThrough: Record<string, Record<string, unknown>>;
    };
    expect(validateDocument('data/game/effects.json', effectsRaw).valid).toBe(true);
    {
      const missingRatio = structuredClone(effectsRaw);
      delete missingRatio.projectilePassThrough.Pirotechnia!.ratio;
      expect(validateDocument('data/game/effects.json', missingRatio).valid, 'effects missing ratio').toBe(false);
    }
    for (const badRatio of [0, -0.15, '0.15', true, null]) {
      const badEffects = structuredClone(effectsRaw);
      badEffects.projectilePassThrough.Pirotechnia!.ratio = badRatio;
      expect(validateDocument('data/game/effects.json', badEffects).valid, `effects badRatio=${String(badRatio)}`).toBe(false);
    }
    {
      const extraKey = structuredClone(effectsRaw);
      extraKey.projectilePassThrough.Malon!.extra = 1;
      expect(validateDocument('data/game/effects.json', extraKey).valid, 'effects extra key').toBe(false);
    }
  });

  it('5) modeledFullProjectiles 对 1948 / 1962 / 1980 均仍返回 1，无多弹丸误放行', () => {
    expect(modeledFullProjectiles(byId[1948]!)).toBe(1);
    expect(modeledFullProjectiles(byId[1962]!)).toBe(1);
    const resolved1980 = resolveUnitOrForm(CORE.units, byId, 1980)!;
    expect(resolved1980.isSubform).toBe(true);
    expect(modeledFullProjectiles(resolved1980.unit)).toBe(1);
  });

  it('6) civ_evaluation_naval_a4.json 精确移除东亚 5 国楼船「直线穿透」且保留葡萄牙 1006 与达罗毗荼 1750', () => {
    const navalA4 = JSON.parse(readFileSync('data/game/civ_evaluation_naval_a4.json', 'utf8')) as {
      civs: Record<string, { axes: Record<string, { unmodeled: string[] }> }>;
    };
    const expectedEastAsia: Record<string, string[]> = {
      Chinese: ['楼船（东亚攻城舰）：充能多箭齐射'],
      Jurchens: ['楼船（东亚攻城舰）：充能多箭齐射、额外弹矢 · 霹雳炸弹'],
      Shu: ['楼船（东亚攻城舰）：充能多箭齐射、额外弹矢 · 弩箭匣'],
      Wei: ['楼船（东亚攻城舰）：充能多箭齐射'],
      Wu: ['楼船（东亚攻城舰）：充能多箭齐射、额外弹矢 · 卧虎'],
    };
    for (const [civ, expected] of Object.entries(expectedEastAsia)) {
      const unmodeled = navalA4.civs[civ]!.axes.siege_ship!.unmodeled;
      expect(unmodeled, `${civ} siege_ship.unmodeled`).toEqual(expected);
      expect(unmodeled.join(' '), `${civ} no pass-through`).not.toContain('直线穿透');
    }

    // 葡萄牙 1006 保留「直线穿透」，达罗毗荼 1750 独立归属 hulk 且不受东亚楼船影响
    expect(navalA4.civs.Portuguese!.axes.galley!.unmodeled).toContain('精锐卡拉维尔战舰：直线穿透');
    expect(navalA4.civs.Dravidians!.axes.hulk!.unmodeled).toEqual(['楼船（达罗毗荼重型独特战船）：多弹丸 / 副弹丸']);
  });

  it('7) classifyTechDataConsumption 199 科技四桶零变动，902 命中率收益（75%->90%）与非意大利隔离保护完整保留', () => {
    const counts = { simulated: 0, cost: 0, consumed: 0, unencoded: 0 };
    for (const tech of CORE.techs) {
      const entries = techEffectEntries(tech, CORE.units, CORE.buildings);
      const res = classifyTechDataConsumption(tech, entries.length > 0, {
        unitById: CORE.unitById,
        buildingById: CORE.buildingById,
      });
      counts[res.kind]++;
    }
    expect(counts).toEqual({ simulated: 110, cost: 10, consumed: 63, unencoded: 16 });

    // 意大利火枪手 5 + 烟火之术 902：75% → 90%，并保留直线穿透提示
    const hc = byId[5]!;
    const itAvail = simTechs(ctx, hc, 'Italians');
    const itPreset = presetUpTo(itAvail, 4, 'Italians');
    expect(itPreset.has(902)).toBe(true);
    const itWith902 = simulate(ctx, hc, 'Italians', 4, itPreset, new Set());
    const itWithout902 = simulate(ctx, hc, 'Italians', 4, new Set([...itPreset].filter((id) => id !== 902)), new Set());
    expect(itWithout902.acc).toBe(75);
    expect(itWith902.acc).toBe(90);

    // 非意大利（如西班牙）火枪手 5 不可研究 902：满科技预设不含 902、命中率保持 75%、不触发直线穿透提示
    const esAvail = simTechs(ctx, hc, 'Spanish');
    expect(esAvail.some((x) => x.t.id === 902)).toBe(false);
    const esPreset = presetUpTo(esAvail, 4, 'Spanish');
    expect(esPreset.has(902)).toBe(false);
    expect(simulate(ctx, hc, 'Spanish', 4, esPreset, new Set()).acc).toBe(75);
    const esNotes = detectUnitUnmodeled({ unit: hc, civ: 'Spanish', age: 4, selectedTechs: [...esPreset].map((id) => techById[id]!) });
    expect(esNotes.some((m) => m.kind === 'pass-through')).toBe(false);
  });
});
