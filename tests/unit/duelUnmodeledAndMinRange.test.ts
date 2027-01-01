import { describe, expect, it } from 'vitest';
import { ARMY_COST_USAGE } from '../../src/data/armyCostUsage';
import { ARMY_RESEARCH } from '../../src/data/armyResearch';
import { CORE } from '../../src/data/core';
import { armyResearchChoices, emptyArmyCost, evaluateArmyCost } from '../../src/domain/armyCost';
import { breakEven } from '../../src/domain/breakEven';
import { contactFight, contactFighterError } from '../../src/domain/contactFight';
import { hasIgnoreArmor, hasResistIgnoreArmor } from '../../src/domain/damageCore';
import { applyBonusDamageResistanceEco, DAT, type DatEco } from '../../src/domain/datEffects';
import { fighterFrom, groupFight, oneVOneFight } from '../../src/domain/duel';
import {
  applicableUnmodeledTechIds,
  collectDuelUnmodeled,
  detectUnitUnmodeled,
  effectiveCombatAbility,
  hasPositiveDamageReflection,
  hasPositiveEcoAttr,
  isSingleShotChargeProjectileEco,
  normalizeCombatAbility,
  resolveTechChargeGrant,
  type UnmodeledKind,
} from '../../src/domain/duelUnmodeled';
import { partitionDuelSpecialMechanisms } from '../../src/domain/duelUnmodeledPartition';
import { allowsRangedChargeTarget } from '../../src/domain/duelUnmodeledEco';
import { SIM2D_SPECIAL_MECH_ORDER } from '../../src/domain/sim2d/types';
import { projectSubformUnit } from '../../src/domain/unitForm';
import { SCRIPTED_UNMODELED_DATA } from '../../src/domain/scriptedUnmodeled';
import { baseStats, presetUpTo, simTechs, simulate } from '../../src/domain/simulator';
import type { Unit } from '../../src/domain/types';
import { buildUnitCivRank } from '../../src/domain/unitCivRank';
import { resolveUnitForm } from '../../src/features/units/unitFormDetail';
import { ctx, techById, trees, units } from './helpers';

const byId = CORE.unitById;
const prodCtx = { core: CORE, trees };
const fighterFull = (uid: number, civ: string, age = 4) => {
  const u = byId[uid]!;
  const S = simulate(ctx, u, civ, age, presetUpTo(simTechs(ctx, u, civ), age, civ), new Set());
  return { u, S, F: fighterFrom(u, S) };
};

function expectedKindsForBase(u: Unit, civ: string, age: number): UnmodeledKind[] {
  const out: UnmodeledKind[] = [];
  const bonuses = (DAT.civs[civ]?.bonus ?? []).filter((b) => b.age <= age && b.req.length === 0);
  const civEco = bonuses.flatMap((b) => b.eco);
  const ct = u.chargeType ?? 0;
  const shipOrBldOnly = (ct === 6 || ct === 7) && typeof u.chargeTarget === 'number' && u.chargeTarget > 0 && (u.chargeTarget & 0xbf) === 0;
  if (ct > 0 && (!shipOrBldOnly || ((u.chargeTarget! & 0x40) !== 0 && u.cls.includes(16)))) out.push('charge');
  const fullMulti =
    (u.totalProjectiles ?? 1) > 1 &&
    !u.hasSecondaryProjectile &&
    u.acc === 100 &&
    !(u.accuracyDispersion && u.accuracyDispersion > 0) &&
    !(u.blast > 0) &&
    !(u.chargeType && u.chargeType > 0) &&
    !u.projectilePassThrough;
  if (((u.totalProjectiles ?? 0) > 1 && !fullMulti) || bonuses.some((b) => hasPositiveEcoAttr(b.eco, u.id, 102, 1) || hasPositiveEcoAttr(b.eco, u.id, 107, 1)))
    out.push('multi-projectile');
  if (u.blast > 0 || bonuses.some((b) => hasPositiveEcoAttr(b.eco, u.id, 22, 1e-9))) out.push('splash');
  if (u.form?.kind === 'dismount') out.push('dismount');
  if (u.form?.kind === 'barrage' || u.form?.kind === 'weapon') out.push('form-switch');
  const ca = effectiveCombatAbility(u.combatAbility, u.id, civ, age, []);
  if ((ca & 4) !== 0) out.push('armor-strip');
  if ((ca & (32 | 64)) !== 0) out.push('aura');
  if ((ca & 128) !== 0) out.push('on-hit');
  if (u.projectilePassThrough === true) out.push('pass-through');
  if (u.damagedTargetBonus === true) out.push('damaged-bonus');
  if (u.lowHpTransform === true) out.push('low-hp-transform');
  if (typeof u.regenRate === 'number' && Number.isFinite(u.regenRate) && u.regenRate > 1e-9) out.push('regen');
  if (hasPositiveEcoAttr(civEco, u.id, 109, 1e-9)) out.push('regen');
  if (u.deathHealAura === true) out.push('death-heal');
  for (const entry of SCRIPTED_UNMODELED_DATA.units) {
    if (!entry.requiresAllies && !entry.requiresRangedOpponent && entry.civs.includes(civ) && entry.units.includes(u.id)) out.push(entry.kind);
  }
  return out;
}

describe('minRange 2r+1 group depth & monotonicity (#1296)', () => {
  it('keeps back ranks firing in group fights and enforces monotonicity across all 29 minr>=1 units', () => {
    const slinger = fighterFull(185, 'Muisca').F;
    const champ = fighterFull(567, 'Japanese').F;
    const rSling = groupFight(slinger, 40, champ, 42);
    expect(rSling.status === 'win' && [rSling.winner, rSling.bAlive]).toEqual(['b', 21]);
    expect(breakEven(slinger, champ, 42).n).toBe(51);

    const r200 = groupFight(fighterFull(6, 'Mayans').F, 200, fighterFull(492, 'Mayans').F, 200);
    expect(r200.status === 'win' && [r200.winner, r200.aAlive]).toEqual(['a', 133]);
    const r1v1 = groupFight(fighterFull(36, 'Teutons').F, 1, fighterFull(546, 'Japanese').F, 1);
    expect(r1v1.status === 'win' && [r1v1.winner, r1v1.bAlive]).toEqual(['b', 1]);

    // All 29 minr >= 1 units: non-rebounding firing count at gap=0, monotone outcome & finite 200v200
    const minrUnits = units.filter((u) => u.minr >= 1 && u.civs.length > 0 && !contactFighterError(fighterFrom(u, baseStats(u))));
    expect(minrUnits).toHaveLength(29);
    for (const u of minrUnits) {
      const f = fighterFrom(u, baseStats(u));
      const d = 2 * f.contact!.radiusX!;
      const firing = (alive: number) => {
        let cnt = 0;
        for (let r = 0, p = 0; p < alive; r++) {
          const cap = Math.min(2 * r + 1, alive - p);
          if (r * d >= f.contact!.minRange - 1e-9) cnt += cap;
          p += cap;
        }
        return cnt;
      };
      for (let a = 2; a <= 60; a++) expect(firing(a - 1)).toBeLessThanOrEqual(firing(a));
      const r200u = contactFight([{ uid: u.id, count: 200, fighter: f }], [{ uid: 567, count: 200, fighter: champ }]);
      expect(r200u.status !== 'error' && r200u.status !== 'limit' && Number.isFinite(r200u.duration)).toBe(true);
    }
  });
});

describe('duelUnmodeled: 248-unit data-driven audit, charge, regen, pass-through, reflection & army_research (#1296/#1367/#1446/#1482)', () => {
  it('matches 248-unit base unmodeled detection 100%, zero internal field leaks & 24 chargeType units', () => {
    expect(units.filter((u) => (u.chargeType ?? 0) > 0)).toHaveLength(24);
    const forbidden = /a:24|a:109|rear_attack_modifier|regenRate|projectilePassThrough|hit_mode|vanish_mode|combatAbility|action_type/i;
    for (const u of units) {
      const civsToCheck = [...new Set([u.civs[0]!, ...(['Bengalis', 'Georgians', 'Wu', 'Poles'] as const).filter((c) => u.civs.includes(c))])];
      for (const civ of civsToCheck) {
        const list = detectUnitUnmodeled({ unit: u, civ, age: Math.max(u.age, 4), selectedTechs: [] });
        expect(
          list.map((m) => m.kind),
          `${u.id}:${civ}`,
        ).toEqual(expectedKindsForBase(u, civ, Math.max(u.age, 4)));
        for (const m of list) expect(forbidden.test(m.pill) || forbidden.test(m.detail)).toBe(false);
      }
    }

    // Representative pills across all categories
    const pillCases: [number, string, number, string[]][] = [
      [1751, 'Gurjaras', 4, ['充能投射物闪避']],
      [1908, 'Wei', 4, ['充能近战格挡']],
      [1655, 'Burgundians', 4, ['蓄力增伤攻击']],
      [291, 'Japanese', 4, ['充能特殊机制']],
      [1970, 'Wu', 4, ['充能多箭齐射', '固有溅射伤害']],
      [832, 'Koreans', 4, ['充能远程攻击', '多弹丸 / 副弹丸', '固有溅射伤害']],
      [1701, 'Poles', 4, ['撕裂护甲']],
      [1790, 'Romans', 4, ['光环 / 编队增益']],
      [1966, 'Shu', 4, ['光环 / 编队增益', '生命回复']],
      [1920, 'Khitans', 4, ['命中后持续伤害']],
      [1959, 'Shu', 4, ['命中减速']],
      [2586, 'Muisca', 4, ['越战越快']],
      [1962, 'Shu', 4, ['多弹丸 / 副弹丸', '可切换形态', '直线穿透']],
      [2566, 'Mapuche', 4, ['对伤员递增伤害']],
      [1974, 'Wu', 3, ['受伤后变形态', '生命回复']],
      [692, 'Vikings', 4, ['生命回复']],
      [569, 'Franks', 4, []],
    ];
    for (const [uid, civ, age, pills] of pillCases) {
      expect(
        detectUnitUnmodeled({ unit: byId[uid]!, civ, age, selectedTechs: [] }).map((m) => m.pill),
        `${uid}:${civ}`,
      ).toEqual(pills);
    }
    // #1522 Jomsviking chargeTarget=320 only against ships
    expect(detectUnitUnmodeled({ unit: byId[2711]!, civ: 'Danes', age: 4, selectedTechs: [], opponents: [byId[569]!] })).toEqual([]);
    expect(detectUnitUnmodeled({ unit: byId[2711]!, civ: 'Danes', age: 4, selectedTechs: [], opponents: [byId[442]!] }).map((m) => m.pill)).toEqual([
      '充能远程攻击',
    ]);

    // combatAbility guards, BDR eco fold, subform regenRate isolation & regen deduplication in civ rank
    expect([
      normalizeCombatAbility(-5),
      normalizeCombatAbility(Number.NaN),
      normalizeCombatAbility(132.9),
      hasIgnoreArmor(-1),
      hasResistIgnoreArmor(-2),
    ]).toEqual([0, 0, 132, false, false]);
    expect([
      applyBonusDamageResistanceEco(
        0,
        [
          { a: 24, op: 'set', v: 0.25 },
          { a: 24, op: 'mul', v: 0 },
        ],
        875,
      ),
      applyBonusDamageResistanceEco(0, [{ a: 24, op: 'set', v: Number.NaN }], 875),
    ]).toEqual([0, 0]);
    expect(
      resolveUnitForm({ ...CORE, units: CORE.units.map((u) => (u.id === 1962 ? { ...u, regenRate: 40 } : u)) }, 1980).rawTarget?.regenRate,
    ).toBeUndefined();
    expect(buildUnitCivRank(ctx, { ...byId[567]!, regenRate: 30 }, 4).commonMechanisms).toContain('生命回复');
  });

  it('locks tech pass-through (902/1379), reflection (1006), tech charge (884/909/1474) & armyCost quotes', () => {
    expect(Object.fromEntries(units.filter((u) => u.regenRate !== undefined).map((u) => [u.id, u.regenRate]))).toEqual({ 692: 40, 694: 40, 1966: 15 });
    expect(DAT.projectilePassThrough).toEqual({
      'Svan Towers': { units: [], buildings: [79, 234, 235], ratio: 1 },
      Malon: { units: [6, 7, 185, 2569, 2571], buildings: [], ratio: 0.3 },
      Pirotechnia: { units: [5], buildings: [], ratio: 0.15 },
    });
    expect(ARMY_RESEARCH.nodes['884']!.combatUnits).toEqual([38, 74, 75, 77, 283, 473, 567, 569, 1790, 1792, 1793, 1813]);
    expect(ARMY_RESEARCH.nodes['909']!.combatUnits).toEqual([529, 532, 1103, 1302]);
    expect(ARMY_RESEARCH.nodes['1474']!.combatUnits).toEqual([2703, 2704]);
    expect(ARMY_RESEARCH.nodes['997']!.combatUnits).toEqual([1948]);
    expect([ARMY_COST_USAGE.bonuses['Italians-2']!.tids.includes(909), ARMY_COST_USAGE.bonuses['Chinese-1']!.tids.includes(909)]).toEqual([true, true]);

    // Exhaustive scan: reflection = [1006], tech charge grant = [884, 909, 1474]
    const [refTechs, chgTechs] = [new Set<number>(), new Set<number>()];
    for (const t of CORE.techs) {
      const eco = DAT.techs[t.en]?.eco;
      for (const u of units) {
        if (hasPositiveDamageReflection(eco, u.id)) refTechs.add(t.id);
        if (resolveTechChargeGrant(eco, u.id, u.chargeType ?? 0) !== null) chgTechs.add(t.id);
      }
    }
    expect([...refTechs]).toEqual([1006]);
    expect([...chgTechs].sort((a, b) => a - b)).toEqual([884, 909, 1474]);

    // Pure boundary checks on reflection/charge/single-shot helpers
    const e = (a: number, op: string, v: number, t = [1922]): DatEco => ({ a, op, v, t });
    expect([hasPositiveDamageReflection([e(118, 'add', 0.25)], 1922), hasPositiveDamageReflection([e(118, 'set', 0.25), e(118, 'mul', 0)], 1922)]).toEqual([
      true,
      false,
    ]);
    expect(resolveTechChargeGrant([e(62, 'set', 6, [532]), e(61, 'set', 3, [532])], 532, 0)).toEqual({ chargeType: 6, chargeEvent: 3 });
    expect(resolveTechChargeGrant([e(62, 'set', 6, [532])], 532, 6)).toBeNull();
    expect([
      isSingleShotChargeProjectileEco([e(107, 'set', 1, [2704])], 2704, { chargeType: 6, chargeEvent: 3 }),
      isSingleShotChargeProjectileEco([e(107, 'set', 2, [2704])], 2704, { chargeType: 6, chargeEvent: 3 }),
    ]).toEqual([true, false]);

    // Gothikon 1474 merges single-shot charge, Druzhina 513 offsets 281, Pirotechnia 902 stays in preset, Lamellar 1006 manual-only
    expect(detectUnitUnmodeled({ unit: byId[2704]!, civ: 'Varangians', age: 4, selectedTechs: [techById[1474]!] }).map((m) => m.pill)).toEqual([
      '充能远程攻击 · 哥瑟砍',
    ]);
    expect(detectUnitUnmodeled({ unit: byId[281]!, civ: 'Slavs', age: 4, selectedTechs: [techById[513]!] })).toEqual([]);
    const itPreset = presetUpTo(simTechs(ctx, byId[5]!, 'Italians'), 4, 'Italians');
    expect(itPreset.has(902)).toBe(true);
    expect(simulate(ctx, byId[5]!, 'Italians', 4, itPreset, new Set()).acc).toBe(90);

    const liao = byId[1922]!;
    const khiAvail = simTechs(ctx, liao, 'Khitans');
    const khiPreset = presetUpTo(khiAvail, 4, 'Khitans');
    expect(applicableUnmodeledTechIds(khiAvail, 1922, liao.combatAbility ?? 0, liao.chargeType ?? 0).has(1006)).toBe(true);
    expect(khiPreset.has(1006)).toBe(false);
    const oppF = fighterFull(567, 'Japanese').F;
    expect(oneVOneFight(fighterFrom(liao, simulate(ctx, liao, 'Khitans', 4, new Set([...khiPreset, 1006]), new Set())), oppF)).toEqual(
      oneVOneFight(fighterFrom(liao, simulate(ctx, liao, 'Khitans', 4, khiPreset, new Set())), oppF),
    );

    // ArmyCost exact quotes for Romans 884, Khitans 1006, Byzantines 909 & negative rejection
    for (const [civ, uid, qty, tid, expTotal] of [
      ['Romans', 1793, '28', 884, { Food: 3150, Wood: 0, Gold: 1865, Stone: 0 }],
      ['Khitans', 1922, '30', 1006, { Food: 2450, Wood: 0, Gold: 2150, Stone: 0 }],
      ['Byzantines', 532, '10', 909, { Food: 100, Wood: 1300, Gold: 1040, Stone: 0 }],
    ] as const) {
      const cfg = { ...emptyArmyCost(civ, '4'), rows: [{ unit: uid, qty }], targets: [`t:${tid}`] };
      expect(armyResearchChoices(prodCtx, cfg, false, ARMY_RESEARCH)).toContain(tid);
      expect(evaluateArmyCost(prodCtx, cfg, ARMY_RESEARCH)).toMatchObject({ blocked: [], partial: false, total: expTotal });
    }
    expect(
      evaluateArmyCost(prodCtx, { ...emptyArmyCost('Khitans', '4'), rows: [{ unit: 1372, qty: '10' }], targets: ['t:1006'] }, ARMY_RESEARCH).ledger.find(
        (l) => l.id === 1006,
      )?.status,
    ).toBe('invalid');
  });

  it('issue 2017 partitionDuelSpecialMechanisms: 2D 实算分流、降级恢复与范围外机制守卫（零误伤跨页）', () => {
    const allActive = new Set(SIM2D_SPECIAL_MECH_ORDER);
    const runPart = (entries: Parameters<typeof collectDuelUnmodeled>[0], engineMode: 'sim2d' | 'analytic' | 'static') =>
      partitionDuelSpecialMechanisms(collectDuelUnmodeled(entries), { engineMode, activeSim2dMechs: allActive });

    // 1. 7 类代表项在 sim2d 下全部移入 modeled，降级 analytic 下全部恢复 unmodeled 且 hasRecoverable=true
    const cases: [number, string, number[], string][] = [
      [1655, 'Burgundians', [], 'charge-attack'],
      [38, 'Romans', [884], 'charge-attack'],
      [1225, 'Bulgarians', [], 'dismount'],
      [692, 'Vikings', [], 'regen'],
      [1372, 'Khitans', [1007], 'regen'],
      [1701, 'Poles', [], 'armor-strip'],
      [725, 'Aztecs', [], 'kill-scaling'],
      [1949, 'Wei', [], 'kill-scaling'],
      [1001, 'Portuguese', [], 'secondary-projectile'],
      [542, 'Khmer', [623], 'secondary-projectile'],
      [1751, 'Gurjaras', [], 'dodge-shield'],
      // issue 2045：编队与英雄光环、铁浮屠近战格挡盾、契丹札甲近战反伤
      [1803, 'Georgians', [], 'formation-aura'],
      [1805, 'Georgians', [], 'formation-aura'],
      [1790, 'Romans', [], 'unit-aura'],
      [1792, 'Romans', [], 'unit-aura'],
      [1954, 'Wei', [], 'unit-aura'],
      [1966, 'Shu', [], 'unit-aura'],
      [1978, 'Wu', [], 'unit-aura'],
      [1959, 'Shu', [1070], 'formation-aura'],
      [567, 'Saxons', [1464], 'formation-aura'],
      [1908, 'Jurchens', [], 'melee-shield'],
      [1910, 'Jurchens', [], 'melee-shield'],
      [6, 'Khitans', [1006], 'melee-reflection'],
      [1922, 'Khitans', [1006], 'melee-reflection'],
      // issue 2046：命中状态特效、伤员/低血/阵亡、陆战充能远程爆发与葡萄牙火绳枪
      [1920, 'Khitans', [], 'on-hit-dot'],
      [1922, 'Khitans', [], 'on-hit-dot'],
      [4, 'Tupi', [1393], 'on-hit-dot'],
      [2579, 'Tupi', [1393], 'on-hit-dot'],
      [1959, 'Shu', [1070], 'on-hit-slow'],
      [2586, 'Muisca', [], 'on-hit-attack-speed'],
      [2566, 'Mapuche', [], 'damaged-bonus'],
      [567, 'Danes', [1484], 'damaged-bonus'],
      [1974, 'Wu', [], 'low-hp-transform'],
      [2562, 'Muisca', [], 'death-heal'],
      [1952, 'Wei', [], 'ranged-charge'],
      [1901, 'Khitans', [], 'ranged-charge'],
      [1968, 'Wu', [], 'ranged-charge'],
      [2569, 'Mapuche', [], 'ranged-charge'],
      [2705, 'Saxons', [1464], 'ranged-charge'],
      [2703, 'Varangians', [1474], 'ranged-charge'],
      [5, 'Portuguese', [573], 'projectile-guidance'],
      [36, 'Portuguese', [573], 'projectile-guidance'],
      [420, 'Portuguese', [573], 'projectile-guidance'],
      [691, 'Portuguese', [573], 'projectile-guidance'],
      [1001, 'Portuguese', [573], 'projectile-guidance'],
      [1003, 'Portuguese', [573], 'projectile-guidance'],
    ];
    for (const [uid, civ, tids, expectedMech] of cases) {
      const entry = [{ side: 'a' as const, badge: 'A', unit: byId[uid]!, civ, age: 4, selectedTechs: tids.map((id) => techById[id]!) }];
      const simP = runPart(entry, 'sim2d');
      expect(
        simP.modeled.flatMap((e) => e.mechanisms).map((m) => m.sim2dMechId),
        `${uid}:${civ}`,
      ).toContain(expectedMech);
      expect(
        simP.unmodeled.flatMap((e) => e.mechanisms).filter((m) => m.sim2dMechId === expectedMech),
        `${uid}:${civ}`,
      ).toEqual([]);
      const fbP = runPart(entry, 'analytic');
      expect(fbP.modeled).toEqual([]);
      expect(fbP.hasRecoverable).toBe(true);
      expect(
        fbP.unmodeled.flatMap((e) => e.mechanisms).map((m) => m.sim2dMechId),
        `${uid}:${civ}`,
      ).toContain(expectedMech);
    }

    // issue 2726：非穿透独立副弹在快速解析/静态口径已计入单目标伤害，不再误报 2D 回落。
    for (const [uid, civ, tids] of [
      [73, 'Chinese', []],
      [7, 'Mayans', [485]],
      [539, 'Armenians', []],
    ] as const) {
      const entry = [{ side: 'a' as const, badge: 'A', unit: byId[uid]!, civ, age: 4, selectedTechs: tids.map((id) => techById[id]!) }];
      expect(runPart(entry, 'sim2d').modeled.flatMap((e) => e.mechanisms).map((m) => m.sim2dMechId)).toContain('secondary-projectile');
      for (const mode of ['analytic', 'static'] as const) {
        const part = runPart(entry, mode);
        expect(part.staticModeled.flatMap((e) => e.mechanisms).map((m) => m.sim2dMechId), `${uid}:${mode}`).toContain('secondary-projectile');
        expect(part.unmodeled.flatMap((e) => e.mechanisms).map((m) => m.sim2dMechId), `${uid}:${mode}`).not.toContain('secondary-projectile');
        expect(part.hasRecoverable, `${uid}:${mode}`).toBe(false);
      }
    }

    // issue 2726：高棉双箭弩单目标已计入、后排穿透仍仅 2D；风琴炮散射保持未计入。
    const khmerEntry = [{ side: 'a' as const, badge: 'A', unit: byId[542]!, civ: 'Khmer', age: 4, selectedTechs: [techById[623]!] }];
    const khmerFb = runPart(khmerEntry, 'analytic');
    expect(khmerFb.staticModeled.flatMap((e) => e.mechanisms).map((m) => m.staticModeled)).toContain('single-target-only');
    expect(khmerFb.unmodeled.flatMap((e) => e.mechanisms).map((m) => m.pill)).toContain('双箭弩 · 副弹穿透');
    expect(khmerFb.hasRecoverable).toBe(true);
    const organFb = runPart([{ side: 'a' as const, badge: 'A', unit: byId[1001]!, civ: 'Portuguese', age: 4, selectedTechs: [] }], 'analytic');
    expect(organFb.staticModeled).toEqual([]);
    expect(organFb.unmodeled.flatMap((e) => e.mechanisms).map((m) => m.sim2dMechId)).toContain('secondary-projectile');
    expect(organFb.hasRecoverable).toBe(true);

    // 2. 混编胡斯派战车 + 友军 + 敌方远程：hussite-cover + secondary-projectile 均入 modeled
    const hussiteMix = runPart(
      [
        { side: 'a', badge: 'A1', unit: byId[1704]!, civ: 'Bohemians', age: 4, selectedTechs: [] },
        { side: 'a', badge: 'A2', unit: byId[5]!, civ: 'Bohemians', age: 4, selectedTechs: [] },
        { side: 'b', badge: 'B1', unit: byId[492]!, civ: 'Britons', age: 4, selectedTechs: [] },
      ],
      'sim2d',
    );
    expect(hussiteMix.modeled.flatMap((e) => e.mechanisms).map((m) => m.sim2dMechId)).toEqual(
      expect.arrayContaining(['secondary-projectile', 'hussite-cover']),
    );

    // 3. 范围外机制严禁被误移（532+909 虹吸管、1904/1907 火箭推车、1252 单形态下马步兵、1962/1980 战车+1069、1911 掷弹兵、火焰弓固有溅射、海战龟船/楼船/燃烧弹/赤壁战术、约姆斯维京对船）
    // issue 2628：4+1069 蜀弓手系已迁入 2D secondary-projectile 分流
    const shuArcher1069 = runPart([{ side: 'a', badge: 'A', unit: byId[4]!, civ: 'Shu', age: 4, selectedTechs: [techById[1069]!] }], 'sim2d');
    expect(shuArcher1069.modeled.flatMap((e) => e.mechanisms).some((m) => m.kind === 'multi-projectile' && m.techId === 1069 && m.sim2dMechId === 'secondary-projectile')).toBe(true);
    const dismounted1252 = projectSubformUnit(byId[1225]!, byId[1225]!.form!);
    const barrage1980 = projectSubformUnit(byId[1962]!, byId[1962]!.form!);
    const outOfScope: [Unit, string, number[], string][] = [
      [byId[532]!, 'Byzantines', [909], 'charge'],
      [byId[1904]!, 'Chinese', [], 'multi-projectile'],
      [byId[1907]!, 'Koreans', [], 'multi-projectile'],
      [dismounted1252, 'Bulgarians', [], 'dismount'],
      [byId[1962]!, 'Shu', [], 'multi-projectile'],
      [byId[1962]!, 'Shu', [1069], 'multi-projectile'],
      [barrage1980, 'Shu', [], 'multi-projectile'],
      [barrage1980, 'Shu', [1069], 'multi-projectile'],
      [byId[1911]!, 'Jurchens', [], 'splash'],
      [byId[1970]!, 'Wu', [], 'splash'],
      [byId[831]!, 'Koreans', [], 'charge'],
      [byId[1948]!, 'Chinese', [], 'charge'],
      [byId[1948]!, 'Jurchens', [997], 'charge'],
      [byId[532]!, 'Persians', [910], 'death-explosion'],
    ];
    for (const [u, civ, tids, expectedKind] of outOfScope) {
      const p = runPart([{ side: 'a', badge: 'A', unit: u, civ, age: 4, selectedTechs: tids.map((id) => techById[id]!) }], 'sim2d');
      expect(
        p.unmodeled.flatMap((e) => e.mechanisms).some((m) => m.kind === expectedKind && m.sim2dMechId === undefined),
        `${u.id}:${civ}:${expectedKind}`,
      ).toBe(true);
    }
    // 吴国赤壁战术（1080）对船只保留在黄卡（sim2dMechId === undefined）
    const redCliffVsShip = runPart(
      [
        { side: 'a', badge: 'A', unit: byId[527]!, civ: 'Wu', age: 4, selectedTechs: [techById[1080]!] },
        { side: 'b', badge: 'B', unit: byId[539]!, civ: 'Britons', age: 4, selectedTechs: [] },
      ],
      'sim2d',
    );
    expect(redCliffVsShip.unmodeled.flatMap((e) => e.mechanisms).some((m) => m.kind === 'on-hit' && m.techId === 1080 && m.sim2dMechId === undefined)).toBe(true);
    // 约姆斯维京对船只保留充能远程在黄卡（sim2dMechId === undefined）
    const jomsVsShip = runPart(
      [
        { side: 'a', badge: 'A', unit: byId[2711]!, civ: 'Danes', age: 4, selectedTechs: [] },
        { side: 'b', badge: 'B', unit: byId[539]!, civ: 'Britons', age: 4, selectedTechs: [] },
      ],
      'sim2d',
    );
    expect(jomsVsShip.unmodeled.flatMap((e) => e.mechanisms).some((m) => m.kind === 'charge' && m.sim2dMechId === undefined)).toBe(true);
  });

  it('allowsRangedChargeTarget 与 collectDuelUnmodeled 7 态真值表及建筑+船只混编边界', () => {
    const torchDetail = '当前仅按基础主攻击逐击结算，未计入对建筑的 3 格远程充能攻击（火炬弹丸）；实战拆建输出或压制能力可能高于此处估算。';
    const buildingFallbackDetail = '当前仅按基础主攻击逐击结算，未计入对建筑的远程充能攻击；实战拆建输出或压制能力可能高于此处估算。';
    const genericDetail = '当前仅按基础主攻击逐击结算，未计入充能远程攻击；实战输出或压制能力可能高于此处估算。';
    const paladin = byId[569]!;
    const galleon = byId[442]!;
    const galley = byId[539]!;
    const fireShip = byId[532]!;
    const vg = byId[2704]!;
    const siphons = techById[909]!;
    const gothikon = techById[1474]!;

    for (const id of [2711, 2712] as const) {
      const u = byId[id]!;
      // 1. 纯防御建筑（opponents=[], opponentHasBuildings=true）
      expect(allowsRangedChargeTarget(u, [], true), `${id}:pure-bldg`).toBe(true);
      const pureBldg = collectDuelUnmodeled([{ side: 'a', badge: 'A1', unit: u, civ: 'Danes', age: 4, selectedTechs: [], opponentHasBuildings: true }]);
      expect(pureBldg).toHaveLength(1);
      expect(pureBldg[0]!.mechanisms).toEqual([
        { kind: 'charge', pill: '充能远程攻击', detail: torchDetail },
      ]);
      // 缺 chargeEvent 兜底文案
      const noEvt = collectDuelUnmodeled([{ side: 'a', badge: 'A1', unit: { ...u, chargeEvent: undefined }, civ: 'Danes', age: 4, selectedTechs: [], opponentHasBuildings: true }]);
      expect(noEvt[0]!.mechanisms[0]!.detail).toBe(buildingFallbackDetail);

      // 2. 陆军 + 防御建筑混编
      expect(allowsRangedChargeTarget(u, [paladin], true), `${id}:land+bldg`).toBe(true);
      const landAndBldg = collectDuelUnmodeled([
        { side: 'a', badge: 'A1', unit: u, civ: 'Danes', age: 4, selectedTechs: [], opponentHasBuildings: true },
        { side: 'b', badge: 'B1', unit: paladin, civ: 'Franks', age: 4, selectedTechs: [] },
      ]);
      expect(landAndBldg.find((e) => e.unit.id === id)?.mechanisms).toEqual([
        { kind: 'charge', pill: '充能远程攻击', detail: torchDetail },
      ]);

      // 3. 纯陆军（opponents=[569], opponentHasBuildings=false）
      expect(allowsRangedChargeTarget(u, [paladin], false), `${id}:pure-land`).toBe(false);
      expect(collectDuelUnmodeled([
        { side: 'a', badge: 'A1', unit: u, civ: 'Danes', age: 4, selectedTechs: [], opponentHasBuildings: false },
        { side: 'b', badge: 'B1', unit: paladin, civ: 'Franks', age: 4, selectedTechs: [] },
      ])).toEqual([]);

      // 4. 船只（opponents=[442/539], opponentHasBuildings=false）
      for (const ship of [galleon, galley]) {
        expect(allowsRangedChargeTarget(u, [ship], false), `${id}:ship-${ship.id}`).toBe(true);
        const vsShip = collectDuelUnmodeled([
          { side: 'a', badge: 'A1', unit: u, civ: 'Danes', age: 4, selectedTechs: [], opponentHasBuildings: false },
          { side: 'b', badge: 'B1', unit: ship, civ: 'Britons', age: 4, selectedTechs: [] },
        ]);
        expect(vsShip.find((e) => e.unit.id === id)?.mechanisms).toEqual([
          { kind: 'charge', pill: '充能远程攻击', detail: genericDetail },
        ]);
      }

      // 5. 无对手上下文（opponents=undefined, opponentHasBuildings=undefined）
      expect(allowsRangedChargeTarget(u, undefined, undefined), `${id}:no-opp`).toBe(false);
      expect(detectUnitUnmodeled({ unit: u, civ: 'Danes', age: 4, selectedTechs: [] })).toEqual([]);

      // 边缘情况：船只 + 建筑并存时不误用纯建筑火炬文案
      expect(allowsRangedChargeTarget(u, [galleon], true), `${id}:ship+bldg`).toBe(true);
      const shipAndBldg = collectDuelUnmodeled([
        { side: 'a', badge: 'A1', unit: u, civ: 'Danes', age: 4, selectedTechs: [], opponentHasBuildings: true },
        { side: 'b', badge: 'B1', unit: galleon, civ: 'Britons', age: 4, selectedTechs: [] },
      ]);
      expect(shipAndBldg.find((e) => e.unit.id === id)?.mechanisms).toEqual([
        { kind: 'charge', pill: '充能远程攻击', detail: genericDetail },
      ]);
    }

    // 6. 喷火船 532 + 虹吸管 909（chargeTarget=64）
    expect(allowsRangedChargeTarget(fireShip, undefined, undefined)).toBe(true);
    expect(allowsRangedChargeTarget(fireShip, [galleon], false)).toBe(true);
    expect(allowsRangedChargeTarget(fireShip, [], true)).toBe(false);
    expect(collectDuelUnmodeled([
      { side: 'a', badge: 'A1', unit: fireShip, civ: 'Byzantines', age: 4, selectedTechs: [siphons] },
    ])[0]!.mechanisms.some((m) => m.kind === 'charge')).toBe(true);
    expect(collectDuelUnmodeled([
      { side: 'a', badge: 'A1', unit: fireShip, civ: 'Byzantines', age: 4, selectedTechs: [siphons], opponentHasBuildings: false },
      { side: 'b', badge: 'B1', unit: galleon, civ: 'Britons', age: 4, selectedTechs: [] },
    ]).find((e) => e.unit.id === 532)?.mechanisms.some((m) => m.kind === 'charge')).toBe(true);
    expect(collectDuelUnmodeled([
      { side: 'a', badge: 'A1', unit: fireShip, civ: 'Byzantines', age: 4, selectedTechs: [siphons], opponentHasBuildings: true },
    ])).toEqual([]);

    // 7. 瓦兰吉卫队 2704 + 哥瑟砍 1474（chargeTarget=127）与龟甲船 831/832（chargeTarget=-1）保持不变
    for (const [opps, hasBldg] of [[undefined, undefined], [[paladin], false], [[], true], [[galleon], true]] as const) {
      expect(allowsRangedChargeTarget(vg, opps, hasBldg)).toBe(true);
      for (const tid of [831, 832] as const) {
        expect(allowsRangedChargeTarget(byId[tid]!, opps, hasBldg)).toBe(true);
      }
    }
    expect(collectDuelUnmodeled([
      { side: 'a', badge: 'A1', unit: vg, civ: 'Varangians', age: 4, selectedTechs: [gothikon], opponentHasBuildings: true },
    ])[0]!.mechanisms.map((m) => [m.pill, m.sim2dMechId])).toEqual([['充能远程攻击 · 哥瑟砍', 'ranged-charge']]);
    for (const tid of [831, 832] as const) {
      expect(collectDuelUnmodeled([
        { side: 'a', badge: 'A1', unit: byId[tid]!, civ: 'Koreans', age: 4, selectedTechs: [], opponentHasBuildings: true },
      ])[0]!.mechanisms.some((m) => m.kind === 'charge' && m.detail === genericDetail)).toBe(true);
    }
  });

  it('女真 T997 霹雳炸弹全链路未建模正反例与楼船三胶囊零重复（issue 2786）', () => {
    const t997 = techById[997]!;
    for (const id of [1904, 1907, 1911, 1948] as const) {
      const u = byId[id]!;
      expect(applicableUnmodeledTechIds(simTechs(ctx, u, 'Jurchens'), u.id, u.combatAbility, u.chargeType, u.cls).has(997), String(id)).toBe(true);
      const on = detectUnitUnmodeled({ unit: u, civ: 'Jurchens', age: 4, selectedTechs: [t997] });
      expect(on.filter((m) => m.kind === 'death-explosion' && m.techId === 997).map((m) => m.pill), String(id)).toEqual(['阵亡与延时爆炸 · 霹雳炸弹']);
      const off = detectUnitUnmodeled({ unit: u, civ: 'Jurchens', age: 4, selectedTechs: [] });
      expect(off.some((m) => m.kind === 'death-explosion' && m.techId === 997), String(id)).toBe(false);
    }
    const lc = byId[1948]!;
    expect(applicableUnmodeledTechIds(simTechs(ctx, lc, 'Chinese'), lc.id, lc.combatAbility, lc.chargeType, lc.cls).has(997)).toBe(false);
    expect(detectUnitUnmodeled({ unit: lc, civ: 'Chinese', age: 4, selectedTechs: [t997] }).some((m) => m.kind === 'death-explosion' && m.techId === 997)).toBe(false);
    expect(detectUnitUnmodeled({ unit: lc, civ: 'Jurchens', age: 4, selectedTechs: [t997] }).map((m) => m.pill)).toEqual([
      '充能多箭齐射', '额外弹矢 · 霹雳炸弹', '阵亡与延时爆炸 · 霹雳炸弹',
    ]);
  });
});
