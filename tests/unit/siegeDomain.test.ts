import { describe, expect, it } from 'vitest';
import { civs } from '../../src/data';
import { UNIT_ALIASES } from '../../src/data/aliases';
import { CORE } from '../../src/data/core';
import { buildingBase, simulateBuilding } from '../../src/domain/buildingSim';
import { civStatus } from '../../src/domain/civStatus';
import { DAT } from '../../src/domain/datEffects';
import { ageAutoGenericFx } from '../../src/domain/genericEffects';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { score, search, SIEGE_SEARCH_RAM_UNIT_ID, TIER, type SearchItem } from '../../src/domain/search';
import {
  calculateSiege,
  classifySiegeUnit,
  decideSiegeCanonical,
  decodeSiege,
  decodeSiegeWithTrim,
  defaultSiegeTargetAge,
  encodeSiege,
  firstEffectiveSiegeTechAge,
  isSiegeCalculableUnit,
  isSiegeSelectableUnit,
  minSiegeAttackerAge,
  normalizeSiegeConfig,
  parseSiegeBudgetInput,
  SIEGE_DEFAULT_BUDGET,
  SIEGE_MANGONEL_IDS,
  SIEGE_MANGONEL_REASON,
  SIEGE_MAX_COUNT,
  SIEGE_TARGET_AGES,
  siegeArmorTechs,
  siegeAttackerTechs,
  siegeBuildingEntryVerified,
  siegeUnitCounter,
  siegeUnitEntryVerified,
  toggleSiegeTech,
  type SiegeTargetAge,
} from '../../src/domain/siege';
import { siegeBoundaryNotes } from '../../src/domain/siegeCatalog';
import { computeSiegeBudgetCompare, type SiegeBudgetCompareInput } from '../../src/domain/siegeBudgetCompare';
import { buildSiegeDuelHref, collectDefenseBuildingCombatTechIds } from '../../src/domain/siegeDuelLink';
import { SIM2D_DEFENSE_BUILDING_IDS } from '../../src/domain/sim2d/buildingTypes';
import { applyEffects, simulate } from '../../src/domain/simulator';
import type { Building } from '../../src/domain/types';
import { isUnitCostAttribute } from '../../src/domain/unitCostAttrs';
import { collectBuildingCombatTechs } from '../../src/features/duel/logic/mixedBuildings';
import { siegeArmorEmptyNote, siegeCivNote, siegeTargetAgeNote, tractionSiegeTechHint } from '../../src/features/siege/siegeDisplay';
import { tractionSiegeHref } from '../../src/features/units/components/TractionSiegeEntry';
import { buildUnitSiegeEntry, unitSiegeHref } from '../../src/features/units/siegeEntry';
import { PAGES } from '../../src/shared/nav/pageRegistry';
import { ctx as simCtx, trees, unit } from './helpers';

const catalog = { ...CORE, trees };
const gctx = { core: CORE, trees };
const castle = CORE.buildingById[82]!;
const wall = CORE.buildingById[117]!;
const tc = CORE.buildingById[109]!;
const palisade = CORE.buildingById[72]!;
const ram = CORE.unitById[1258]!;
const cannon = CORE.unitById[36]!;
const houfnice = CORE.unitById[1709]!;
const traction = CORE.unitById[1942]!;
const LEGACY_SIEGE_IDS = [1258, 422, 548, 1744, 1746, 331, 1942, 280, 550, 588, 36, 1709] as const;

describe('siege entry, search aliases, canonical URLs & strict decoder (issue 2613)', () => {
  it('validates entry verification (all 38 buildings / 211 units), ram search prefill & canonical URL decisions', () => {
    for (const en of ['Battering Ram', 'Capped Ram', 'Siege Ram', 'Trebuchet (Packed)', 'Bombard Cannon']) {
      expect(siegeUnitEntryVerified(unit(en), castle)).toBe(true);
    }
    for (const en of ['Mangonel', 'Onager', 'Siege Onager']) expect(siegeUnitEntryVerified(unit(en), castle)).toBe(false);
    // issue 2613：全部 38 座具备完整护甲表的建筑均开放详情与速览攻城入口
    for (const b of CORE.buildings) expect(siegeBuildingEntryVerified(b, ram), String(b.id)).toBe(true);
    expect(calculateSiege(unit('Mangonel'), castle, 1)).toEqual({ verified: false, reason: SIEGE_MANGONEL_REASON });
    expect(calculateSiege(ram, tc, 1)).toMatchObject({ verified: true, hits: 16, gameSeconds: 75 });

    const canon = '?unit=1258&n=4&bldg=82';
    expect([decideSiegeCanonical('#/siege', canon), decideSiegeCanonical(`#/siege${canon}`, canon), decideSiegeCanonical('#/unit/1258', canon)]).toEqual([
      { kind: 'replace' },
      { kind: 'keep' },
      { kind: 'ignore' },
    ]);

    expect(UNIT_ALIASES[1258]).toContain('冲车');
    expect(SIEGE_SEARCH_RAM_UNIT_ID).toBe(unit('Capped Ram').id);
    const siegePage = PAGES.find((p) => p.key === 'siege')!;
    const item: SearchItem = { kind: 'page', id: 'siege', zh: siegePage.label!, en: siegePage.en!, href: siegePage.path, sub: siegePage.desc!, aliases: [...siegePage.searchAliases!] };
    expect(score(item, '冲车')).toBe(TIER.alias);
    expect(search([item], '冲车')[0]?.href).toBe(`/siege?unit=${SIEGE_SEARCH_RAM_UNIT_ID}`);

    for (const id of [1795, 1904, 280, 1923, 440, 125, 1260]) {
      expect(unitSiegeHref(CORE.unitById[id]!, castle), String(id)).toBeNull();
    }
    const entries = CORE.units.filter((u) => unitSiegeHref(u, castle));
    expect(entries.length).toBe(211);
    for (const u of entries) expect(decodeSiege(unitSiegeHref(u, castle)!.slice(6), catalog).unit).toBe(u.id);
    expect(buildUnitSiegeEntry(CORE.unitById[4]!, castle, { context: { en: 'Saracens', zh: '萨拉森' } as never, canTrain: true, routeAge: 2 })?.href).toBe('/siege?unit=4&civ=Saracens&aage=2');
    expect(buildUnitSiegeEntry(CORE.unitById[24]!, castle, { context: { en: 'Spanish', zh: '西班牙' } as never, canTrain: false, routeAge: 3 })?.href).toBe('/siege?unit=24');
    expect([siegeUnitCounter(1942), tractionSiegeHref('Shu', [47, 377])]).toEqual(['台', '/siege?unit=1942&civ=Shu&techs=47%2C377']);
  });

  it('enforces strict URL decoding: retains all 248 IDs, flags bad unit/count without trim & infers firstEffectiveSiegeTechAge', () => {
    for (const u of CORE.units) {
      const d = decodeSiegeWithTrim(`?unit=${u.id}`, catalog);
      expect([d.unitIssue, d.config.unit], String(u.id)).toEqual(['ok', u.id]);
    }
    expect(decodeSiegeWithTrim('?bldg=82', catalog).unitIssue).toBe('omitted');
    expect(decodeSiegeWithTrim('?unit=abc', catalog)).toMatchObject({ unitIssue: 'invalid-format', config: { unit: 1258 } });
    expect(decodeSiegeWithTrim('?unit=04', catalog)).toMatchObject({ unitIssue: 'invalid-format', config: { unit: 1258 } });
    expect(decodeSiegeWithTrim('?unit=999999', catalog)).toMatchObject({ unitIssue: 'unknown-id', config: { unit: 1258 } });

    expect(decodeSiegeWithTrim('?unit=36&n=41&bldg=82', catalog).invalidCountRaw).toBe('41');
    expect(decodeSiegeWithTrim('?unit=36&n=%205%20&bldg=82', catalog).invalidCountRaw).toBe(' 5 ');
    expect(decodeSiegeWithTrim('?unit=36&n=&bldg=82', catalog).invalidCountRaw).toBe('');
    expect(decodeSiegeWithTrim('?unit=36&n=40&bldg=82', catalog).invalidCountRaw).toBeNull();
    expect(decodeSiegeWithTrim('?unit=36&bldg=82', catalog).invalidCountRaw).toBeNull();

    // 提前解锁夹紧 + 印加村民 83+67 缺省推断时代 3 与显式封建裁剪
    const cumanEarly = decodeSiegeWithTrim('?unit=1258&civ=Cumans&aage=1', catalog);
    expect([cumanEarly.config.aage, cumanEarly.aageAdjusted]).toEqual([2, { from: 1, to: 2 }]);
    expect(firstEffectiveSiegeTechAge(CORE.unitById[83]!, 'Incas', 67, catalog)).toBe(3);
    expect(firstEffectiveSiegeTechAge(CORE.unitById[83]!, 'Incas', 68, catalog)).toBe(3);
    expect(firstEffectiveSiegeTechAge(CORE.unitById[1258]!, 'Jurchens', 377, catalog)).toBe(3);
    expect(firstEffectiveSiegeTechAge(CORE.unitById[4]!, 'Bohemians', 47, catalog)).toBe(3);

    const incaAuto = decodeSiegeWithTrim('?unit=83&n=1&bldg=72&civ=Incas&techs=67&bage=2', catalog);
    expect(incaAuto.config).toMatchObject({ aage: 3, techs: [67] });
    const incaAutoRes = calculateSiege(CORE.unitById[83]!, palisade, 1, 'Incas', [], [67], catalog, 2);
    expect(incaAutoRes.verified && [incaAutoRes.damage, incaAutoRes.hits, incaAutoRes.gameSeconds]).toEqual([5, 50, 98]);

    const incaFeudalUrl = decodeSiegeWithTrim('?unit=83&n=1&bldg=72&civ=Incas&aage=2&techs=67&bage=2', catalog);
    expect([incaFeudalUrl.config.aage, incaFeudalUrl.config.techs, incaFeudalUrl.trimmedTechs]).toEqual([2, [], [67]]);
    expect(calculateSiege(CORE.unitById[83]!, palisade, 1, 'Incas', [], [67], catalog, 2, 2).verified).toBe(false);

    // 往返等价
    const cfg = decodeSiege('?unit=4&n=1&bldg=72&civ=Saracens&aage=2&bage=2', catalog);
    expect(decodeSiege('?' + encodeSiege(cfg, defaultSiegeTargetAge(CORE.unitById[4]!), minSiegeAttackerAge(CORE.unitById[4]!, 'Saracens')), catalog)).toEqual(cfg);
  });

  it('classifies all 248 units into exact mutually exclusive buckets & natural counters', () => {
    const counts: Record<string, number> = {};
    let selectable = 0;
    const counters: Record<string, number> = {};
    for (const u of CORE.units) {
      const cls = classifySiegeUnit(u);
      counts[cls.kind] = (counts[cls.kind] ?? 0) + 1;
      if (isSiegeSelectableUnit(u)) {
        selectable++;
        const c = siegeUnitCounter(u);
        counters[c] = (counters[c] ?? 0) + 1;
      }
      expect(cls.calculable).toBe(isSiegeCalculableUnit(u));
    }
    expect(CORE.units.length).toBe(248);
    expect(selectable).toBe(240);
    expect(counts.calculable).toBe(211);
    expect(counts.suicide).toBe(5);
    expect(counts['no-normal-attack']).toBe(7);
    expect(counts['zero-cost-summon']).toBe(1);
    const unverifiedMechanisms =
      (counts['burning-ground'] ?? 0) +
      (counts['scatter-dromon'] ?? 0) +
      (counts['mangonel-secondary'] ?? 0) +
      (counts['secondary-projectile'] ?? 0) +
      (counts['multi-projectile'] ?? 0);
    expect(unverifiedMechanisms).toBe(24);
    expect(counters).toEqual({ 头: 10, 艘: 25, 台: 20, 名: 185 });
  });

  it('computes Traction Trebuchet (1942), dirty param trimming & missing-stat fail-closed guards', () => {
    expect([siegeAttackerTechs(traction, 'Shu', catalog).map((t) => t.id), siegeAttackerTechs(traction, 'Wei', catalog).map((t) => t.id), siegeAttackerTechs(traction, 'Chinese', catalog)]).toEqual([
      [47, 377],
      [47],
      [],
    ]);
    expect(calculateSiege(traction, CORE.buildingById[79]!, 6, 'Shu', [50], [47], catalog, 3)).toMatchObject({ verified: true, damage: 276, hits: 1, gameSeconds: 0, realSeconds: 0, targetHp: 1122 });
    expect(calculateSiege(traction, castle, 4, 'Shu', [], [47, 377], catalog, 4)).toMatchObject({ verified: true, damage: 311, hits: 4, gameSeconds: 33 });
    expect(calculateSiege(traction, wall, 6, 'Wei', [], [47], catalog, 3)).toMatchObject({ verified: true, damage: 257, hits: 2, gameSeconds: 11 });
    expect(calculateSiege(traction, castle, 4, 'Chinese', [], [], catalog, 4)).toMatchObject({ verified: false, code: 'untrainable' });

    const dirty = decodeSiegeWithTrim('?unit=1942&n=6&bldg=79&civ=Wu&armor=50&techs=47%2C377%2C1081%2C99999&bage=3', catalog);
    expect(dirty.config).toMatchObject({ unit: 1942, civ: 'Wu', techs: [47], bage: 3 });
    expect(dirty.trimmedTechs).toEqual([377, 1081, 99999]);
    expect(calculateSiege(traction, { ...castle, hp: undefined } as unknown as Building, 4, 'Shu', [], [47], catalog, 4)).toMatchObject({ verified: false, code: 'missing-target-hp' });
    expect(calculateSiege(traction, { ...castle, barm: null } as unknown as Building, 4, 'Shu', [], [], catalog, 4)).toMatchObject({ verified: false, code: 'missing-target-armor', missingCategory: '所有建筑' });
    expect(siegeTargetAgeNote({ ...castle, hp: undefined } as unknown as Building)).toBeNull();
    expect(siegeCivNote(traction, 'Chinese', [], [])).toContain('中国无法训练');
    expect(tractionSiegeTechHint(siegeAttackerTechs(traction, 'Shu', catalog), [47, 377])).toContain('化学');
    expect(siegeArmorEmptyNote(traction, wall)).toContain('石墙不适用石工术');
  });
});

describe('unified simulate() engine, team bonuses, DAT.generic, CIV_TECH_EXTRAS & fractional floor (issue 2613)', () => {
  it('fixes Saracens/Hindustanis/Cumans team bonuses, DAT.generic auto-effects, CIV_TECH_EXTRAS & R2 P2 fractional floor', () => {
    // 萨拉森步弓手 4 拆木栅栏 72（含缺 techCtx 无科技仍生效）
    const sarNoCtx = calculateSiege(CORE.unitById[4]!, palisade, 1, 'Saracens', [], [], undefined, 2, 2);
    expect(sarNoCtx).toMatchObject({ verified: true, damage: 3, hits: 84, gameSeconds: 166, minimumDamageFloor: false, ownTeamBonusNotes: ['萨拉森本方常驻团队加成 · 对标准建筑 +3'] });
    expect(calculateSiege(CORE.unitById[4]!, palisade, 1, 'Saracens', [], [199], catalog, 2, 2)).toMatchObject({ verified: true, damage: 3, hits: 84, gameSeconds: 166 });
    expect(calculateSiege(CORE.unitById[4]!, palisade, 1, 'Saracens', [], [], catalog, 1, 2)).toMatchObject({ verified: true, damage: 3, hits: 50, gameSeconds: 98, targetHp: 150 });
    expect(calculateSiege(CORE.unitById[4]!, palisade, 1, '', [], [], catalog, 2, 2)).toMatchObject({ verified: true, damage: 1, hits: 250, gameSeconds: 498, minimumDamageFloor: true, ownTeamBonusNotes: [] });
    expect(calculateSiege(CORE.unitById[24]!, palisade, 1, 'Saracens', [], [199], catalog, 2, 3)).toMatchObject({ verified: true, damage: 4, hits: 63, gameSeconds: 124 });
    // 奇观 276 无标准建筑护甲类，不误报萨拉森团队加成
    const wonderRes = calculateSiege(CORE.unitById[4]!, CORE.buildingById[276]!, 1, 'Saracens', [], [], catalog, 4, 2);
    expect(wonderRes.verified && wonderRes.ownTeamBonusNotes).toEqual([]);
    // 库曼守方木栅栏 +33% HP = 333
    expect(calculateSiege(CORE.unitById[4]!, palisade, 1, 'Saracens', [], [], catalog, 2, 2, 'Cumans')).toMatchObject({
      verified: true,
      damage: 3,
      hits: 111,
      gameSeconds: 220,
      targetHp: 333,
      ownTeamBonusNotes: ['萨拉森本方常驻团队加成 · 对标准建筑 +3', '库曼本方常驻团队加成 · 木栅栏生命 +33%'],
    });
    // 印度斯坦本方团队加成
    expect(calculateSiege(CORE.unitById[448]!, palisade, 1, 'Hindustanis', [], [], catalog, 2, 2)).toMatchObject({ verified: true, damage: 5, hits: 50, gameSeconds: 98 });
    expect(calculateSiege(CORE.unitById[329]!, tc, 1, 'Hindustanis', [], [], catalog, 3, 3)).toMatchObject({ verified: true, damage: 5, hits: 480 });
    expect(calculateSiege(CORE.unitById[207]!, castle, 1, 'Hindustanis', [], [], catalog, 4, 4)).toMatchObject({ verified: true, damage: 2, hits: 2400 });
    // 契丹铁匠铺翻倍 + 印加村民 + 空文明通用科技
    expect(calculateSiege(CORE.unitById[567]!, castle, 1, 'Khitans', [], [67, 68], catalog, 4, 4)).toMatchObject({ verified: true, damage: 14, hits: 343, gameSeconds: 684 });
    expect(calculateSiege(CORE.unitById[83]!, palisade, 1, 'Incas', [], [67, 68], catalog, 2, 3)).toMatchObject({ verified: true, damage: 6, hits: 42, gameSeconds: 82 });
    expect(calculateSiege(CORE.unitById[83]!, castle, 1, '', [], [321], catalog, 4, 4)).toMatchObject({ verified: true, damage: 10, hits: 480, gameSeconds: 958 });
    expect(calculateSiege(CORE.unitById[567]!, castle, 1, '', [], [602], catalog, 4, 4)).toMatchObject({ verified: true, damage: 12, hits: 400, gameSeconds: 798 });
    // DAT.generic 时代自动强化
    expect(calculateSiege(CORE.unitById[1699]!, wall, 1, 'Burgundians', [], [], catalog, 3, 4)).toMatchObject({ verified: true, damage: 3, hits: 600, gameSeconds: 1198 });
    // 建筑不忽甲（立陶宛烈堤司 1234 / 亚美尼亚复合弓 1800）
    expect(calculateSiege(CORE.unitById[1234]!, castle, 1, 'Lithuanians', [], [], catalog, 3, 3)).toMatchObject({ verified: true, damage: 5, hits: 960, minimumDamageFloor: false });
    expect(calculateSiege(CORE.unitById[1800]!, castle, 1, 'Armenians', [], [], catalog, 3, 3)).toMatchObject({ verified: true, damage: 1, hits: 4800, minimumDamageFloor: true });
    expect(siegeAttackerTechs(CORE.unitById[567]!, 'Dravidians', catalog).some((t) => t.id === 832)).toBe(false);
    // R2 P2：图皮 2582 打波斯堡垒城堡，保底前合计 0.75 伤（非 0）
    const tupi = calculateSiege(CORE.unitById[2582]!, castle, 1, 'Tupi', [7], [], catalog, 4, 4, 'Persians');
    expect(tupi.verified).toBe(true);
    if (tupi.verified) {
      expect(tupi.minimumDamageFloor).toBe(true);
      expect(tupi.damage).toBe(1);
      expect(tupi.hits).toBe(4800);
      expect(tupi.damageBreakdown.reduce((s, r) => s + r.damage, 0)).toBeCloseTo(0.75, 10);
    }
  });

  it('unlocks Bombard Cannon (36) & Houfnice (1709) across all 38 buildings + 6 PRD samples', () => {
    for (const u of [cannon, houfnice]) {
      for (const b of CORE.buildings) {
        expect(calculateSiege(u, b, 1, '', [], [], catalog, 4, 4).verified, `${u.id}:${b.id}`).toBe(true);
      }
    }
    const samples: readonly [number, number, number, number, number][] = [
      [1665, 277, 9, 317, 397],
      [1251, 224, 12, 264, 334],
      [1806, 276, 9, 316, 396],
      [1189, 277, 8, 317, 397],
      [12, 240, 5, 280, 350],
      [72, 238, 2, 278, 348],
    ];
    for (const [bid, d36, h36, d36se, d1709se] of samples) {
      const b = CORE.buildingById[bid]!;
      expect(calculateSiege(cannon, b, 1, '', [], [], catalog, 4, 4)).toMatchObject({ verified: true, damage: d36, hits: h36 });
      expect(calculateSiege(cannon, b, 1, '', [], [377], catalog, 4, 4)).toMatchObject({ verified: true, damage: d36se });
      expect(calculateSiege(houfnice, b, 1, 'Bohemians', [], [377], catalog, 4, 4)).toMatchObject({ verified: true, damage: d1709se });
    }
  });

  it('syncs 38 buildings x 4 ages with simulateBuilding & audits 12 legacy siege units tech/armor matrix', () => {
    const growing: number[] = [];
    for (const b of CORE.buildings) {
      const snaps = SIEGE_TARGET_AGES.map((age) => {
        const sim = simulateBuilding(simCtx, b, 'Franks', age, new Set(), new Set());
        const st = buildingBase(b);
        for (let a = 1; a <= age; a++) applyEffects(st, ageAutoGenericFx(b, true, a));
        expect([Math.round(st.hp), st.ma, st.pa]).toEqual([Math.round(sim.hp), sim.ma, sim.pa]);
        const r = calculateSiege(ram, b, 1, '', [], [], catalog, age);
        expect(r.verified && r.targetHp).toBe(Math.round(sim.hp));
        return Math.round(sim.hp);
      });
      if (new Set(snaps).size > 1) growing.push(b.id);
    }
    expect(growing.sort((a, b) => a - b)).toEqual([49, 72, 79, 117, 487, 792, 1665]);
    for (const uid of LEGACY_SIEGE_IDS) expect(encodeSiege({ unit: uid, n: 4, bldg: 82, civ: '', armor: [], techs: [], bage: defaultSiegeTargetAge(CORE.unitById[uid]!) })).not.toContain('bage=');

    const atkStats = new Set(['atk', 'bonus', 'rof']);
    const obsAtk = new Set<number>();
    const obsArm = new Set<number>();
    for (const c of civs) {
      const tree = civStatus(trees, c.en);
      for (const uid of LEGACY_SIEGE_IDS) {
        const u = CORE.unitById[uid]!;
        const list = siegeAttackerTechs(u, c.en, catalog);
        if (SIEGE_MANGONEL_IDS.includes(uid) || !u.civs.includes(c.en)) {
          expect(list).toEqual([]);
          continue;
        }
        for (const t of list) {
          obsAtk.add(t.id);
          expect(Boolean(tree['t' + t.id])).toBe(true);
          const dat = DAT.techs[t.en];
          const allowedStats = uid === 1258 || uid === 422 || uid === 548 ? new Set([...atkStats, 'spd']) : atkStats;
          expect(Boolean(dat?.rules.some((r) => !r.b && r.t.includes(uid) && r.fx.some((f) => allowedStats.has(f.s))) || dat?.eco.some((e) => isUnitCostAttribute(e.a) && e.t?.includes(uid)))).toBe(true);
        }
      }
      for (const b of CORE.buildings) {
        const arm = siegeArmorTechs(b, c.en, catalog);
        for (const t of arm) obsArm.add(t.id);
        if (b.id === 117) expect(arm.some((t) => t.id === 379)).toBe(false);
      }
    }
    expect([...obsAtk].sort((a, b) => a - b)).toEqual([6, 47, 59, 67, 68, 75, 377, 454, 833, 835, 1483]);
    expect([...obsArm].sort((a, b) => a - b)).toEqual([7, 50, 51, 379, 462, 996]);

    // Prerequisite toggle chain & aage/bage decoupling
    const availBeng = siegeAttackerTechs(CORE.unitById[1746]!, 'Bengalis', catalog);
    expect(toggleSiegeTech(75, [], availBeng, CORE.techById)).toEqual([67, 68, 75]);
    expect(toggleSiegeTech(67, [67, 68, 75, 833], availBeng, CORE.techById)).toEqual([833]);
    const simImp1744 = simulate(simCtx, CORE.unitById[1744]!, 'Gurjaras', 4, new Set([67, 68]), new Set());
    const rImp1744 = calculateSiege(CORE.unitById[1744]!, castle, 1, 'Gurjaras', [], [67, 68], catalog, 3, 4);
    expect(rImp1744.verified && rImp1744.damage).toBeCloseTo(simImp1744.bonus['所有建筑']! - castle.barm, 5);
    expect(decodeSiegeWithTrim('?unit=1744&civ=Hindustanis&aage=3&techs=67%2C68%2C75%2C377', catalog).trimmedTechs).toEqual([75, 377]);
    expect(normalizeSiegeConfig({ unit: 1258, n: 4, bldg: 82, civ: 'Danes', dciv: '', armor: [], techs: [377, 1483], aage: 3, bage: 4, budget: 1600 }, catalog).trimmedTechs).toEqual([377, 1483]);
    expect(decodeSiegeWithTrim('?unit=1258&n=1&bldg=117&civ=Jurchens&aage=3&techs=377', catalog).config.techs).toEqual([377]);
  });

  it('computes siegeBudgetCompare folding (27/17/13), non-siege bonus armours & fail-closed guards', () => {
    expect([parseSiegeBudgetInput('200'), parseSiegeBudgetInput('10000'), parseSiegeBudgetInput('199'), parseSiegeBudgetInput('01600')]).toEqual([200, 10000, null, null]);
    const run = (over: Partial<SiegeBudgetCompareInput> = {}) =>
      computeSiegeBudgetCompare({ targetBuilding: castle, defenderCiv: '', targetAge: 4, armor: [50, 51], budget: SIEGE_DEFAULT_BUDGET, eraView: 'imperial', techPreset: 'full', onlyCurrentCiv: false, currentCiv: '', castleFreeOnly: false, catalog, ...over });
    const [impFull, impNone, casFull] = [run(), run({ techPreset: 'none' }), run({ eraView: 'castle' })];
    expect(impFull.status === 'ok' && impNone.status === 'ok' && casFull.status === 'ok').toBe(true);
    if (impFull.status !== 'ok' || impNone.status !== 'ok' || casFull.status !== 'ok') return;
    expect([impFull.totalCandidateGroups, impNone.totalCandidateGroups, casFull.totalCandidateGroups]).toEqual([27, 17, 13]);
    const barracksRes = run({ targetBuilding: CORE.buildingById[12]!, armor: [] });
    expect(barracksRes.status === 'ok' && barracksRes.breakable.some((r) => r.unitId === 36)).toBe(true);
    expect(barracksRes.status === 'ok' && barracksRes.breakable.some((r) => r.unitId === 1709)).toBe(true);
    const high = run({ budget: 10000 });
    expect(high.status === 'ok' && high.breakable.find((r) => r.unitId === 548 && r.repCiv === 'Slavs')).toMatchObject({ count: SIEGE_MAX_COUNT, cappedByMaxCount: true });
    expect(run({ targetBuilding: wall, defenderCiv: 'Cumans', armor: [] }).status).toBe('target-unbuildable');

    // 非攻城兵种全护甲 + 残缺数据 fail-closed
    const cases: readonly [number, string, SiegeTargetAge, number, readonly number[], SiegeTargetAge, number, number, number][] = [
      [755, 'Huns', 3, 117, [], 3, 20, 90, 169.1],
      [755, 'Huns', 3, 82, [], 3, 10, 480, 910.1],
      [757, 'Huns', 4, 82, [], 4, 15, 320, 606.1],
      [239, 'Persians', 3, 82, [], 3, 29, 166, 330.0],
      [239, 'Persians', 3, 117, [], 3, 51, 36, 70.0],
      [239, 'Persians', 3, 109, [], 3, 42, 58, 114.0],
    ];
    for (const [uid, civ, aage, bid, armor, bage, dmg, hits, sec] of cases) {
      const r = calculateSiege(CORE.unitById[uid]!, CORE.buildingById[bid]!, 1, civ, armor, [], catalog, bage, aage);
      expect(r.verified && [r.damage, r.hits, Number(r.gameSeconds.toFixed(1))], `${uid}:${civ}:${bid}`).toEqual([dmg, hits, sec]);
    }
    const nanCastle: Building = { ...castle, armours: castle.armours!.map((row) => (row.label === '城堡' ? { ...row, amount: Number.NaN } : row)) };
    expect(calculateSiege(CORE.unitById[755]!, nanCastle, 1, 'Huns', [], [], catalog, 3, 3)).toMatchObject({ verified: false, code: 'missing-target-armor', missingCategory: '城堡' });
  });

  it('locks 56x9=504 defense building combat tech parity & strict 4-gate 2D duel link', () => {
    for (const c of civs) {
      for (const bid of SIM2D_DEFENSE_BUILDING_IDS) {
        const b = CORE.buildingById[bid]!;
        const domainIds = collectDefenseBuildingCombatTechIds(simCtx, gctx, b, c.en);
        const duelIds = collectBuildingCombatTechs(simCtx, gctx, b, c.en).map((item) => item.t.id);
        expect(domainIds, `${c.en}:${bid}`).toEqual(duelIds);
      }
    }
    const bohRes = calculateSiege(cannon, castle, 4, 'Bohemians', [7], [], catalog, 4, 4, 'Persians');
    const href = buildSiegeDuelHref({
      result: bohRes,
      isCountInvalid: false,
      unit: cannon,
      building: castle,
      count: 4,
      attackerCiv: 'Bohemians',
      attackerAge: 4,
      attackerTechs: [],
      defenderCiv: 'Persians',
      defenderAge: 4,
      defenderArmorTechs: [7],
      gctx,
      trees,
    });
    expect(href).toBeTruthy();
    const decoded = decodeMixedDuel(new URLSearchParams(href!.slice('/duel?'.length)));
    expect(decoded.input?.a.rows[0]).toEqual({ uid: '36', qty: '4' });
    expect(decoded.input?.b.buildings?.[0]).toEqual({ bid: '82', pos: 'front' });
    expect(decoded.input?.b.techs).toEqual(['7']);

    // 负门控：坏数量、非防御建筑、海军、缺文明、女真 996 剔除
    expect(
      buildSiegeDuelHref({
        result: bohRes,
        isCountInvalid: true,
        unit: cannon,
        building: castle,
        count: 4,
        attackerCiv: 'Bohemians',
        attackerAge: 4,
        attackerTechs: [],
        defenderCiv: 'Persians',
        defenderAge: 4,
        defenderArmorTechs: [7],
        gctx,
        trees,
      }),
    ).toBeNull();
    expect(
      buildSiegeDuelHref({
        result: calculateSiege(cannon, palisade, 4, 'Bohemians', [], [], catalog, 4, 4, 'Persians'),
        isCountInvalid: false,
        unit: cannon,
        building: palisade,
        count: 4,
        attackerCiv: 'Bohemians',
        attackerAge: 4,
        attackerTechs: [],
        defenderCiv: 'Persians',
        defenderAge: 4,
        defenderArmorTechs: [],
        gctx,
        trees,
      }),
    ).toBeNull();
    expect(
      buildSiegeDuelHref({
        result: calculateSiege(CORE.unitById[420]!, castle, 2, 'Bohemians', [], [], catalog, 4, 4, 'Persians'),
        isCountInvalid: false,
        unit: CORE.unitById[420]!,
        building: castle,
        count: 2,
        attackerCiv: 'Bohemians',
        attackerAge: 4,
        attackerTechs: [],
        defenderCiv: 'Persians',
        defenderAge: 4,
        defenderArmorTechs: [],
        gctx,
        trees,
      }),
    ).toBeNull();
    const jurHref = buildSiegeDuelHref({
      result: calculateSiege(houfnice, castle, 1, 'Bohemians', [996], [], catalog, 4, 4, 'Jurchens'),
      isCountInvalid: false,
      unit: houfnice,
      building: castle,
      count: 1,
      attackerCiv: 'Bohemians',
      attackerAge: 4,
      attackerTechs: [],
      defenderCiv: 'Jurchens',
      defenderAge: 4,
      defenderArmorTechs: [996],
      gctx,
      trees,
    });
    expect(jurHref).toBeTruthy();
    expect(decodeMixedDuel(new URLSearchParams(jurHref!.slice('/duel?'.length))).input?.b.techs).toEqual([]);

    // 女真 82+996 自愈复算与 1 名通用步弓手持续打不掉单击拆解（issue 2613）
    const jur4 = calculateSiege(cannon, castle, 4, '', [996], [], catalog, 4, 4, 'Jurchens');
    expect(jur4.verified).toBe(true);
    if (jur4.verified) {
      expect(jur4.regen).toBeDefined();
      expect(jur4.hits).toBeGreaterThanOrEqual(jur4.regen!.withoutRegenHits);
      expect(4 * jur4.damage - jur4.regen!.regenPerInterval).toBeCloseTo(896 - (500 * 6.5) / 60, 8);
    }
    const jur1 = calculateSiege(cannon, castle, 1, '', [996], [], catalog, 4, 4, 'Jurchens');
    expect(jur1.verified).toBe(true);
    if (jur1.verified) {
      expect(jur1.hits).toBeGreaterThan(jur1.regen!.withoutRegenHits);
    }
    const jurUnb = calculateSiege(CORE.unitById[4]!, castle, 1, '', [996], [], catalog, 4, 4, 'Jurchens');
    expect(jurUnb.verified).toBe(false);
    if (!jurUnb.verified) {
      expect(jurUnb.code).toBe('unbreakable');
      expect(jurUnb.unbreakable?.minimumDamageFloor).toBe(true);
      expect(jurUnb.unbreakable?.damageBreakdown.length).toBeGreaterThan(0);
    }
  });

  it('siegeBoundaryNotes 仅对约姆斯维京等对建筑远程充能单位输出边界提示且不误伤龟甲船', () => {
    const torchNote = '未计入对建筑的 3 格远程充能攻击（火炬弹丸），当前仅按近战贴脸拆建口径估算。';
    const fallbackNote = '未计入对建筑的远程充能攻击，当前仅按基础主攻击拆建口径估算。';
    expect(siegeBoundaryNotes(CORE.unitById[2711]!, 'Danes')).toEqual([torchNote]);
    expect(siegeBoundaryNotes(CORE.unitById[2712]!, 'Danes')).toEqual([torchNote]);
    expect(siegeBoundaryNotes({ ...CORE.unitById[2711]!, chargeEvent: undefined }, 'Danes')).toEqual([fallbackNote]);
    expect(siegeBoundaryNotes({ ...CORE.unitById[2711]!, chargeEvent: 0 }, 'Danes')).toEqual([fallbackNote]);
    expect(siegeBoundaryNotes({ ...CORE.unitById[2711]!, rng: 2 }, 'Danes')).toEqual([fallbackNote]);

    const hits = CORE.units
      .filter((u) => siegeBoundaryNotes(u, 'Danes').some((n) => n.startsWith('未计入对建筑的')))
      .map((u) => u.id)
      .sort((a, b) => a - b);
    expect(hits).toEqual([2711, 2712]);
    for (const id of [831, 832]) {
      expect(siegeBoundaryNotes(CORE.unitById[id]!, 'Koreans').some((n) => n.startsWith('未计入对建筑的'))).toBe(false);
    }
    for (const u of CORE.units.filter((x) => x.chargeType === 6 && x.id !== 2711 && x.id !== 2712)) {
      expect(siegeBoundaryNotes(u, u.civs[0] ?? 'Danes').some((n) => n.startsWith('未计入对建筑的')), String(u.id)).toBe(false);
    }
  });

  it('siegeBoundaryNotes 对吴国卧虎与赤壁战术精确归属（issue 2762，不误标 1948）', () => {
    const tiger = '未计吴国卧虎副弹。';
    const redCliff = '未计吴国赤壁战术对建筑持续火伤。';
    expect(siegeBoundaryNotes(CORE.unitById[1942]!, 'Wu')).toContain(tiger);
    expect(siegeBoundaryNotes(CORE.unitById[1942]!, 'Wu')).not.toContain(redCliff);
    expect(siegeBoundaryNotes(CORE.unitById[1948]!, 'Wu')).toContain(tiger);
    expect(siegeBoundaryNotes(CORE.unitById[1948]!, 'Wu')).not.toContain(redCliff);
    expect(siegeBoundaryNotes(CORE.unitById[1968]!, 'Wu')).toContain(redCliff);
    expect(siegeBoundaryNotes(CORE.unitById[1970]!, 'Wu')).toContain(redCliff);
    expect(siegeBoundaryNotes(CORE.unitById[1968]!, 'Wu')).not.toContain(tiger);
    expect(siegeBoundaryNotes(CORE.unitById[1970]!, 'Wu')).not.toContain(tiger);
    for (const civ of ['Wei', 'Shu', 'Franks', '']) {
      for (const id of [1942, 1948, 1968, 1970]) {
        const notes = siegeBoundaryNotes(CORE.unitById[id]!, civ);
        expect(notes, `${civ}:${id}`).not.toContain(tiger);
        expect(notes, `${civ}:${id}`).not.toContain(redCliff);
      }
    }
  });

  it('siegeBoundaryNotes 仅对女真 1911/1948 提示霹雳炸弹且 1904/1907 维持停算（issue 2786）', () => {
    const note = '未计女真帝王独科「霹雳炸弹」的弹丸延时爆炸（对建筑附加伤害）与阵亡自爆。';
    for (const id of [1911, 1948] as const) expect(siegeBoundaryNotes(CORE.unitById[id]!, 'Jurchens')).toContain(note);
    for (const id of [1904, 1907] as const) {
      expect(classifySiegeUnit(CORE.unitById[id]!)).toMatchObject({ calculable: false, kind: 'multi-projectile' });
      expect(siegeBoundaryNotes(CORE.unitById[id]!, 'Jurchens')).not.toContain(note);
    }
    for (const civ of [...civs.map((c) => c.en).filter((en) => en !== 'Jurchens'), '']) {
      for (const id of [1904, 1907, 1911, 1948] as const) expect(siegeBoundaryNotes(CORE.unitById[id]!, civ), `${civ}:${id}`).not.toContain(note);
    }
  });
});
