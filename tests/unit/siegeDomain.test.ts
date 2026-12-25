import { describe, expect, it } from 'vitest';
import { civs } from '../../src/data';
import { UNIT_ALIASES } from '../../src/data/aliases';
import { CORE } from '../../src/data/core';
import { SIEGE_EVIDENCE } from '../../src/data/siege';
import { buildingBase, simulateBuilding } from '../../src/domain/buildingSim';
import { civStatus } from '../../src/domain/civStatus';
import { DAT } from '../../src/domain/datEffects';
import { ageAutoGenericFx } from '../../src/domain/genericEffects';
import { score, search, SIEGE_SEARCH_RAM_UNIT_ID, TIER, type SearchItem } from '../../src/domain/search';
import {
  calculateSiege,
  decideSiegeCanonical,
  decodeSiege,
  decodeSiegeWithTrim,
  defaultSiegeTargetAge,
  encodeSiege,
  isEvidenceSiegeUnit,
  isRegularSiegeUnit,
  normalizeSiegeConfig,
  parseSiegeBudgetInput,
  SIEGE_DEFAULT_BUDGET,
  SIEGE_DEFAULT_N,
  SIEGE_EVIDENCE_UNIT_ID,
  SIEGE_MANGONEL_IDS,
  SIEGE_MANGONEL_REASON,
  SIEGE_MAX_COUNT,
  SIEGE_TARGET_AGES,
  SIEGE_UNIT_IDS,
  siegeArmorTechs,
  siegeAttackerTechs,
  siegeBuildingEntryVerified,
  siegeUnitCounter,
  siegeUnitEntryVerified,
  toggleSiegeTech,
  type SiegeTargetAge,
} from '../../src/domain/siege';
import { computeSiegeBudgetCompare, type SiegeBudgetCompareInput } from '../../src/domain/siegeBudgetCompare';
import { siegeEvidenceDamage, verifiedSiegeInputs } from '../../src/domain/siegeEvidence';
import { applyEffects, simulate } from '../../src/domain/simulator';
import type { Building } from '../../src/domain/types';
import { isUnitCostAttribute } from '../../src/domain/unitCostAttrs';
import { siegeArmorEmptyNote, siegeCivNote, siegeTargetAgeNote, tractionSiegeTechHint } from '../../src/features/siege/siegeDisplay';
import { tractionSiegeHref } from '../../src/features/units/components/TractionSiegeEntry';
import { unitSiegeHref } from '../../src/features/units/siegeEntry';
import { PAGES } from '../../src/shared/nav/pageRegistry';
import { ctx as simCtx, trees, unit } from './helpers';

const catalog = { ...CORE, trees };
const castle = CORE.buildingById[82]!;
const wall = CORE.buildingById[117]!;
const tc = CORE.buildingById[109]!;
const ram = CORE.unitById[1258]!;
const cannon = CORE.unitById[36]!;
const traction = CORE.unitById[1942]!;

describe('siege entry, search aliases & canonical URLs (#533 / #554 / #631 / #1699)', () => {
  it('validates entry verification, ram search prefill & canonical URL decisions', () => {
    for (const en of ['Battering Ram', 'Capped Ram', 'Siege Ram', 'Trebuchet (Packed)', 'Bombard Cannon']) {
      expect(siegeUnitEntryVerified(unit(en), castle)).toBe(true);
    }
    for (const en of ['Mangonel', 'Onager', 'Siege Onager']) expect(siegeUnitEntryVerified(unit(en), castle)).toBe(false);
    expect([siegeBuildingEntryVerified(tc, ram), siegeBuildingEntryVerified(wall, ram), calculateSiege(ram, wall, SIEGE_DEFAULT_N).verified]).toEqual([true, false, true]);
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

    for (const id of [74, 1923]) expect(unitSiegeHref(CORE.unitById[id]!, castle)).toBeNull();
    const entries = CORE.units.filter((u) => unitSiegeHref(u, castle));
    for (const u of entries) expect(decodeSiege(unitSiegeHref(u, castle)!.slice(6), catalog).unit).toBe(u.id);
    expect([SIEGE_UNIT_IDS.length, siegeUnitCounter(1942), tractionSiegeHref('Shu', [47, 377])]).toEqual([12, '台', '/siege?unit=1942&civ=Shu&techs=47%2C377']);
  });

  it('computes Traction Trebuchet (1942), dirty param trimming & missing-stat fail-closed guards', () => {
    expect([siegeAttackerTechs(traction, 'Shu', catalog).map((t) => t.id), siegeAttackerTechs(traction, 'Wei', catalog).map((t) => t.id), siegeAttackerTechs(traction, 'Chinese', catalog)]).toEqual([
      [47, 377],
      [47],
      [],
    ]);
    expect(calculateSiege(traction, CORE.buildingById[79]!, 6, 'Shu', [50], [47], catalog, 3)).toEqual({ verified: true, damage: 276, hits: 1, gameSeconds: 0, realSeconds: 0, targetHp: 1122 });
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

describe('siege attacker/defender techs, 4-age growth, Persian Citadels & Jurchens 996 (#1469 / #1629 / #1873)', () => {
  it('syncs 38 buildings x 4 ages with simulateBuilding (7 growing) & verifies core PRD siege cases', () => {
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
    for (const uid of SIEGE_UNIT_IDS) expect(encodeSiege({ unit: uid, n: 4, bldg: 82, civ: '', armor: [], techs: [], bage: defaultSiegeTargetAge(CORE.unitById[uid]!) })).not.toContain('bage=');

    // Core siege calculation matrix (Cannon+377, South Asia Siege Elephants, Japanese/Saracens/Danes Treb/Ram, growing buildings)
    const cases: readonly [number, number, string, readonly number[], number, readonly number[], SiegeTargetAge, number, number, number][] = [
      [36, 4, 'Portuguese', [377], 82, [50, 51], 4, 256, 6, 32.5],
      [36, 1, 'Burgundians', [], 117, [], 4, 326, 6, 32.5],
      [1258, 1, '', [], 117, [], 2, 134, 9, 40],
      [1258, 1, '', [], 1665, [], 4, 150, 15, 70],
      [548, 1, 'Celts', [377], 117, [], 4, 224, 9, 32],
      [1746, 4, 'Bengalis', [67, 68, 75, 377, 833], 82, [], 4, 118, 11, 25],
      [1746, 4, 'Hindustanis', [67, 68, 75, 377], 82, [50, 51], 4, 112, 13, 36],
      [331, 4, 'Japanese', [47, 59, 377], 82, [], 4, 482, 3, 15],
      [331, 4, 'Saracens', [47, 377, 454], 82, [], 4, 557, 3, 20],
      [331, 4, 'Danes', [47, 377, 1483], 82, [], 4, 602, 2, 10],
    ];
    for (const [uid, n, civ, techs, bid, armor, bage, dmg, hits, sec] of cases) {
      const r = calculateSiege(CORE.unitById[uid]!, CORE.buildingById[bid]!, n, civ, armor, techs, catalog, bage);
      expect(r.verified && [r.damage, r.hits, Number(r.gameSeconds.toFixed(2))], `${uid}:${civ}`).toEqual([dmg, hits, sec]);
    }
    expect(calculateSiege(cannon, castle, 4, 'Turks', [], [377], catalog).verified).toBe(false);
    expect(calculateSiege(CORE.unitById[SIEGE_EVIDENCE_UNIT_ID]!, castle, 2, 'Turks', [], [377], catalog).verified).toBe(false);
    for (const id of SIEGE_MANGONEL_IDS) expect(calculateSiege(CORE.unitById[id]!, castle, 1, '', [], [377], catalog).verified).toBe(false);
  });

  it('audits 56 civs x 12 siege units (10 attacker techs, 6 armor techs), aage/bage decoupling & Persian Citadels BDR', () => {
    const atkStats = new Set(['atk', 'bonus', 'rof']);
    const obsAtk = new Set<number>();
    const obsArm = new Set<number>();
    for (const c of civs) {
      const tree = civStatus(trees, c.en);
      for (const uid of SIEGE_UNIT_IDS) {
        const u = CORE.unitById[uid]!;
        const list = siegeAttackerTechs(u, c.en, catalog);
        if ((!isRegularSiegeUnit(uid) && !isEvidenceSiegeUnit(uid)) || !u.civs.includes(c.en)) {
          expect(list).toEqual([]);
          continue;
        }
        for (const t of list) {
          obsAtk.add(t.id);
          expect(Boolean(tree['t' + t.id])).toBe(true);
          const dat = DAT.techs[t.en];
          expect(Boolean(dat?.rules.some((r) => !r.b && r.t.includes(uid) && r.fx.some((f) => atkStats.has(f.s))) || dat?.eco.some((e) => isUnitCostAttribute(e.a) && e.t?.includes(uid)))).toBe(true);
        }
      }
      for (const b of CORE.buildings) {
        const arm = siegeArmorTechs(b, c.en, catalog);
        for (const t of arm) obsArm.add(t.id);
        if (b.id === 117) expect(arm.some((t) => t.id === 379)).toBe(false);
      }
    }
    expect([...obsAtk].sort((a, b) => a - b)).toEqual([47, 59, 67, 68, 75, 377, 454, 833, 835, 1483]);
    expect([...obsArm].sort((a, b) => a - b)).toEqual([7, 50, 51, 379, 462, 996]);

    // Prerequisite toggle chain & aage/bage decoupling (Gurjaras 1744, Jurchens early 377, Danes back-to-castle)
    const availBeng = siegeAttackerTechs(CORE.unitById[1746]!, 'Bengalis', catalog);
    expect(toggleSiegeTech(75, [], availBeng, CORE.techById)).toEqual([67, 68, 75]);
    expect(toggleSiegeTech(67, [67, 68, 75, 833], availBeng, CORE.techById)).toEqual([833]);
    const simImp1744 = simulate(simCtx, CORE.unitById[1744]!, 'Gurjaras', 4, new Set([67, 68]), new Set());
    const rImp1744 = calculateSiege(CORE.unitById[1744]!, castle, 1, 'Gurjaras', [], [67, 68], catalog, 3, 4);
    expect(rImp1744.verified && rImp1744.damage).toBeCloseTo(simImp1744.bonus['所有建筑']! - castle.barm, 5);
    expect(decodeSiegeWithTrim('?unit=1744&civ=Hindustanis&aage=3&techs=67%2C68%2C75%2C377', catalog).trimmedTechs).toEqual([75, 377]);
    expect(normalizeSiegeConfig({ unit: 1258, n: 4, bldg: 82, civ: 'Danes', dciv: '', armor: [], techs: [377, 1483], aage: 3, bage: 4, budget: 1600 }, catalog).trimmedTechs).toEqual([377, 1483]);
    expect(decodeSiegeWithTrim('?unit=1258&n=1&bldg=117&civ=Jurchens&aage=3&techs=377', catalog).config.techs).toEqual([377]);

    // Defender civs: Byzantines, Chinese Great Wall 462, Persians Citadels 7 BDR, Jurchens 996 & Cumans unbuildable
    expect(calculateSiege(CORE.unitById[548]!, castle, 1, '', [379], [], catalog, 4, 4, 'Byzantines')).toMatchObject({ verified: true, targetHp: 8131 });
    expect(calculateSiege(CORE.unitById[548]!, wall, 1, '', [462], [], catalog, 4, 4, 'Chinese')).toMatchObject({ verified: true, targetHp: 2340 });
    expect(calculateSiege(cannon, castle, 1, '', [50, 51, 379, 7], [377], catalog, 4, 4, 'Persians')).toMatchObject({ verified: true, damage: 199.5, hits: 36, targetHp: 7028 });
    expect(calculateSiege(CORE.unitById[1709]!, castle, 1, 'Bohemians', [50, 51, 379, 996], [377], catalog, 4, 4, 'Jurchens')).toMatchObject({ verified: true, damage: 326, hits: 26 });
    expect(calculateSiege(CORE.unitById[548]!, wall, 1, '', [], [], catalog, 4, 4, 'Cumans')).toMatchObject({ verified: false, code: 'unbuildable' });
    expect(verifiedSiegeInputs(cannon, wall, 'Turks', [50])).toBeUndefined();
    expect([siegeEvidenceDamage(SIEGE_EVIDENCE.attackers['36']!, SIEGE_EVIDENCE.buildings['82']!), siegeEvidenceDamage(SIEGE_EVIDENCE.attackers['36']!, SIEGE_EVIDENCE.buildings['82']!, SIEGE_EVIDENCE.classes, 0.25)]).toEqual([224, 176]);
  });

  it('computes siegeBudgetCompare folding (27/17/13), float tie-order, breakpoints, caps & 5-zone partitioning', () => {
    expect([parseSiegeBudgetInput('200'), parseSiegeBudgetInput('10000'), parseSiegeBudgetInput('199'), parseSiegeBudgetInput('01600')]).toEqual([200, 10000, null, null]);
    const run = (over: Partial<SiegeBudgetCompareInput> = {}) =>
      computeSiegeBudgetCompare({ targetBuilding: castle, defenderCiv: '', targetAge: 4, armor: [50, 51], budget: SIEGE_DEFAULT_BUDGET, eraView: 'imperial', techPreset: 'full', onlyCurrentCiv: false, currentCiv: '', castleFreeOnly: false, catalog, ...over });
    const [impFull, impNone, casFull] = [run(), run({ techPreset: 'none' }), run({ eraView: 'castle' })];
    expect(impFull.status === 'ok' && impNone.status === 'ok' && casFull.status === 'ok').toBe(true);
    if (impFull.status !== 'ok' || impNone.status !== 'ok' || casFull.status !== 'ok') return;
    expect([impFull.totalCandidateGroups, impNone.totalCandidateGroups, casFull.totalCandidateGroups]).toEqual([27, 17, 13]);
    expect(casFull.breakable.slice(0, 4).map((r) => [r.rank, r.unitId, r.repCiv, r.hits])).toEqual([[1, 1744, 'Gurjaras', 7], [2, 1258, 'Jurchens', 6], [2, 1258, 'Slavs', 6], [4, 1744, 'Bengalis', 11]]);

    const find = (rows: typeof impFull.breakable, uid: number, civ: string) => rows.find((r) => r.unitId === uid && r.repCiv === civ)!;
    expect(find(impFull.breakable, 36, 'Italians')).toMatchObject({ count: 4, spent: 1440, hits: 7, gameSeconds: 39, tied: true });
    expect(find(impFull.breakable, 1709, 'Bohemians')).toMatchObject({ count: 3, gameSeconds: 32.5, requiresChemistryUnlock: true });
    expect(find(impFull.breakable, 1746, 'Gurjaras')).toMatchObject({ count: 8, gameSeconds: 15, requiresCastle: true });
    expect(find(impFull.breakable, 548, 'Slavs').rank).toBe(find(impFull.breakable, 548, 'Danes').rank);

    const low = run({ budget: 200 });
    const high = run({ budget: 10000 });
    const brit = run({ onlyCurrentCiv: true, currentCiv: 'Britons', castleFreeOnly: true });
    expect(low.status === 'ok' && low.insufficientBudget.some((r) => r.unitId === 36)).toBe(true);
    expect(high.status === 'ok' && find(high.breakable, 548, 'Slavs')).toMatchObject({ count: SIEGE_MAX_COUNT, cappedByMaxCount: true });
    expect(brit.status === 'ok' && brit.emptyByFilter && brit.untrainable.length === 5).toBe(true);
    expect(run({ targetBuilding: wall, defenderCiv: 'Cumans', armor: [] }).status).toBe('target-unbuildable');
  });
});

describe('full building.armours decoding & fail-closed guards (issue 2583)', () => {
  it('verifies all 12 siege units remain intact across 38 buildings and armor presets', () => {
    const armorPresets: readonly (readonly number[])[] = [[], [50], [51], [50, 51], [379]];
    let checked = 0;
    for (const uid of SIEGE_UNIT_IDS) {
      const u = CORE.unitById[uid]!;
      for (const b of CORE.buildings) {
        const avail = new Set(siegeArmorTechs(b, '', catalog).map((t) => t.id));
        for (const preset of armorPresets) {
          const armor = preset.filter((id) => avail.has(id));
          const r = calculateSiege(u, b, 1, '', armor, [], catalog);
          if (SIEGE_MANGONEL_IDS.includes(uid)) {
            expect(r.verified).toBe(false);
          } else if (isEvidenceSiegeUnit(uid)) {
            const hasEvidenceBldg = Object.hasOwn(SIEGE_EVIDENCE.buildings, String(b.id));
            expect(r.verified, `${uid}:${b.id}:${armor.join(',')}`).toBe(hasEvidenceBldg);
          } else {
            expect(r.verified, `${uid}:${b.id}:${armor.join(',')}`).toBe(true);
            checked += 1;
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(0);
  });

  it('computes non-siege bonus classes against full building armours (no team bonus)', () => {
    const palisade = CORE.buildingById[72]!;
    const cases: readonly [number, string, SiegeTargetAge, number, readonly number[], SiegeTargetAge, number, number, number][] = [
      [755, 'Huns', 3, 117, [], 3, 20, 90, 169.1],
      [755, 'Huns', 3, 82, [], 3, 10, 480, 910.1],
      [755, 'Huns', 3, 82, [50, 51], 4, 10, 581, 1102.0],
      [755, 'Huns', 4, 82, [50, 51], 4, 10, 581, 1102.0],
      [757, 'Huns', 4, 117, [], 4, 25, 72, 134.9],
      [757, 'Huns', 4, 82, [], 4, 15, 320, 606.1],
      [239, 'Persians', 3, 82, [], 3, 29, 166, 330.0],
      [239, 'Persians', 3, 117, [], 3, 51, 36, 70.0],
      [239, 'Persians', 3, 109, [], 3, 42, 58, 114.0],
      [4, 'Saracens', 2, 72, [], 2, 1, 250, 498.0],
    ];
    for (const [uid, civ, aage, bid, armor, bage, dmg, hits, sec] of cases) {
      const target = CORE.buildingById[bid] ?? palisade;
      const r = calculateSiege(CORE.unitById[uid]!, target, 1, civ, armor, [], catalog, bage, aage);
      expect(r.verified && [r.damage, r.hits, Number(r.gameSeconds.toFixed(1))], `${uid}:${civ}:${bid}:${bage}`).toEqual([dmg, hits, sec]);
    }
  });

  it('enforces fail-closed missing-target-armor guards on malformed building records', () => {
    expect(calculateSiege(CORE.unitById[1258]!, { ...castle, barm: null } as unknown as Building, 4, '', [], [], catalog)).toMatchObject({
      verified: false,
      code: 'missing-target-armor',
      missingCategory: '所有建筑',
    });
    for (const [uid, civ, age, bid] of [
      [755, 'Huns', 3, 82],
      [239, 'Persians', 3, 82],
      [4, 'Saracens', 2, 72],
    ] as const) {
      const b = CORE.buildingById[bid]!;
      expect(calculateSiege(CORE.unitById[uid]!, { ...b, armours: undefined }, 1, civ, [], [], catalog, age, age), `${uid}`).toMatchObject({
        verified: false,
        code: 'missing-target-armor',
      });
    }
    const nanCastle: Building = {
      ...castle,
      armours: castle.armours!.map((row) => (row.label === '城堡' ? { ...row, amount: Number.NaN } : row)),
    };
    expect(calculateSiege(CORE.unitById[755]!, nanCastle, 1, 'Huns', [], [], catalog, 3, 3)).toMatchObject({
      verified: false,
      code: 'missing-target-armor',
      missingCategory: '城堡',
    });
  });
});
