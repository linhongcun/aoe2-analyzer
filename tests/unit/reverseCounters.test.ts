import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { civs } from '../../src/data';
import { CORE } from '../../src/data/core';
import { buildsPath } from '../../src/domain/buildRoute';
import { damageRows } from '../../src/domain/damageCore';
import { damageByClass, damagePerHit, fighterFrom } from '../../src/domain/duel';
import { buildReverseCounterCatalogMeta, reverseCounterDuelHref, reverseCounters } from '../../src/domain/reverseCounters';
import { presetUpTo, simTechs, simulate } from '../../src/domain/simulator';
import { TECH_AVAILABILITY } from '../../src/domain/techAvailability';
import type { Trees, Unit } from '../../src/domain/types';
import { buildCivRankSimHref } from '../../src/domain/unitCivRank';
import {
  NON_UNIT_BONUS_CLASSES,
  POSITIVE_BONUS_CLASS_ICONS,
  summarizePositiveBonuses,
  summarizeReverseThreats,
  upgradeLineRootId,
} from '../../src/domain/unitCounterSummary';
import { projectSubformUnit, resolveUnitOrForm } from '../../src/domain/unitForm';
import { selectPkSummaryMode } from '../../src/features/units/components/ReverseCounterPkSummary';
import {
  decodeReverseCounterSession,
  readReverseCounterSession,
  reverseCounterSessionKey,
  sessionWarrantsDetailsOpen,
  writeReverseCounterSession,
  type ReverseCounterSession,
} from '../../src/features/units/reverseCounterSession';
import { LAZY_COMPONENTS, PAGES, SEARCH_QUICK_KEYS, SECTION_GROUPS } from '../../src/shared/nav/pageRegistry';
import { HOME_GROUPS, navPlacement, QUICK_TOOL_KEYS } from '../../src/shared/nav/sections';
import { ctx, trees } from './helpers';

const civNames = civs.map((c) => c.en);
const catalogMeta = buildReverseCounterCatalogMeta(CORE.units, CORE.unitById);
const queryRc = (targetUnit: Unit, units: Unit[], filter = { civ: '', age: null as number | null }, t: Trees | null = null) =>
  reverseCounters(targetUnit, units, CORE, civNames, t, filter);
const mkTarget = (cat: string, armor = 0): Unit => ({ ...CORE.unitById[38]!, id: 900_000, armc: [[cat, armor]] });

describe('effective counter damage (#168) & reverseCounters core (#1053 / #1478)', () => {
  it('computes effective counter damage with negative attacks and floor-1 clamping', () => {
    const fighter = (id: number, civ: string) => {
      const u = CORE.unitById[id]!;
      return fighterFrom(u, simulate(ctx, u, civ, 4, presetUpTo(simTechs(ctx, u, civ), 4, civ), new Set()));
    };
    for (const civ of ['Vikings', 'Varangians'] as const) {
      const [a, b] = [fighter(567, 'Japanese'), fighter(2704, civ)];
      const rows = damageByClass(a, b);
      expect(rows.find((x) => x.category === '冲击步兵')?.damage).toBe(9);
      expect(damagePerHit(a, b)).toBe(
        Math.max(
          1,
          rows.reduce((s, x) => s + x.damage, 0),
        ),
      );
    }
    expect(damageByClass({ attack: { 近战: 5, 骑兵: 10, 步兵: 3 } }, { armor: { 近战: 2, 步兵: 4 } })).toEqual([
      { category: '近战', attack: 5, armor: 2, damage: 3 },
      { category: '步兵', attack: 3, armor: 4, damage: 0 },
    ]);
    expect(damagePerHit({ attack: { 近战: 2, 村民: -3 } }, { armor: { 近战: 0, 村民: 0 } })).toBe(1);
    expect(damageRows({ x: -3 }, { x: 1 }).rows[0]?.damage).toBe(-3);
  });

  it('computes reverseCounters groups, mirror contributions, multi-building merges, tree filtering & PK hrefs', () => {
    expect(queryRc(CORE.unitById[761]!, [CORE.unitById[279]!]).groups.find((g) => g.category === '步兵')?.rows[0]?.damage).toBe(1);
    expect(queryRc(CORE.unitById[40]!, [CORE.unitById[93]!]).groups.find((g) => g.category === '骑兵')?.rows[0]).toMatchObject({
      attack: 15,
      armor: 12,
      damage: 3,
    });
    expect(queryRc(CORE.unitById[1263]!, [CORE.unitById[38]!]).groups.find((g) => g.category === '骑乘减伤')?.rows).toEqual([]);

    const samurai = CORE.unitById[291]!;
    expect(queryRc(samurai, [samurai]).groups.find((g) => g.category === '独特单位')?.rows[0]?.damage).toBe(10);
    expect(reverseCounterDuelHref(samurai, samurai, CORE, trees, 'Japanese', 'Japanese', 3)).toBe('/duel?a=291.Japanese.3.&b=291.Japanese.3.&m=1');
    expect(queryRc(CORE.unitById[4]!, [CORE.unitById[4]!]).groups.flatMap((g) => g.rows)).toEqual([]);

    // Malformed pair / unknown category / duplicate armor / negative attack > negative armor
    expect(queryRc({ ...samurai, atks: [...samurai.atks, null] } as unknown as Unit, [samurai]).state).toBe('partial');
    expect(queryRc(mkTarget('类别17'), [CORE.unitById[1658]!]).state).toBe('partial');
    expect(
      queryRc(
        {
          ...mkTarget('冲击步兵'),
          armc: [
            ['冲击步兵', 0],
            ['冲击步兵', 0],
          ],
        } as Unit,
        [CORE.unitById[1658]!],
      ).state,
    ).toBe('unreadable');
    const negAtk = { ...CORE.unitById[1658]!, id: 3_000_002, atks: [['冲击步兵', -3]] } as Unit;
    expect(queryRc(mkTarget('冲击步兵', -5), [negAtk]).groups[0]?.rows[0]).toMatchObject({ attack: -3, armor: -5, damage: 2 });

    // Multi-building collapse (248 -> 237 canonical) & pre-filter before merge
    expect(catalogMeta.canonicalUnits).toHaveLength(237);
    const merged = queryRc(mkTarget('冲击步兵'), [CORE.unitById[1658]!, CORE.unitById[1660]!]);
    expect(merged.groups[0]?.rows[0]?.members.map((u) => u.id)).toEqual([1658, 1660]);
    const feudalSic = queryRc(mkTarget('冲击步兵'), [CORE.unitById[1658]!, CORE.unitById[1660]!], { civ: 'Sicilians', age: 2 }, trees);
    expect(feudalSic.groups[0]?.rows[0]?.members.map((u) => u.id)).toEqual([1660]);

    // Real tech-tree filter + availability-unknown fallback + PK href gating
    const earlyArm = queryRc(CORE.unitById[38]!, [CORE.unitById[93]!, CORE.unitById[359]!], { civ: 'Armenians', age: 1 }, trees);
    expect(earlyArm.groups.flatMap((g) => g.rows.map((r) => r.unit.id))).toEqual([93]);
    expect(
      queryRc(CORE.unitById[38]!, [CORE.unitById[93]!], { civ: 'Armenians', age: 1 }, { ...trees, t: { ...trees.t, Armenians: undefined } } as unknown as Trees)
        .state,
    ).toBe('availability-unknown');
    expect(reverseCounterDuelHref(CORE.unitById[93]!, CORE.unitById[5]!, CORE, trees, 'Franks', 'Bohemians', 3)).toBe(
      '/duel?a=93.Franks.3.&b=5.Bohemians.3.&m=1',
    );
    expect(reverseCounterDuelHref(CORE.unitById[38]!, CORE.unitById[93]!, CORE, trees, 'Armenians', 'Armenians', 1)).toBeNull();
  });

  it('validates reverseCounter session codec, PK summary mode & retired matchup routes (#1754)', () => {
    const loc = { pathname: '/unit/40', search: '?civ=Byzantines&tab=ov', hash: '' };
    const sess: ReverseCounterSession = {
      version: 1,
      location: loc,
      filters: { civ: 'Franks', age: 3 },
      collapsed: ['步兵'],
      expandedRows: ['骑兵'],
      openPk: { category: '骑兵', id: 93 },
      anchor: 'row:40:骑兵',
      fallbackAnchor: 'group:骑兵',
      offset: 84.5,
      focus: 'pk:骑兵:93',
      detailsExpanded: true,
    };
    const key = reverseCounterSessionKey(40, 'Byzantines', loc)!;
    expect(reverseCounterSessionKey(40, '', loc)).not.toBe(key);
    expect(reverseCounterSessionKey(0, 'Byzantines', loc)).toBeNull();
    expect(reverseCounterSessionKey(40, 'Byzantines', { pathname: '/unit/40?tab=ov', search: '&civ=Byzantines', hash: '' })).not.toBe(key);

    const store = new Map<string, string>();
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
    };
    expect(writeReverseCounterSession(key, sess, storage)).toBe(true);
    expect(readReverseCounterSession(key, loc, storage)).toEqual(sess);
    expect(decodeReverseCounterSession(JSON.stringify(sess), { ...loc, search: '?civ=Franks' })).toBeNull();
    expect(decodeReverseCounterSession('{bad', loc)).toBeNull();
    expect(sessionWarrantsDetailsOpen(sess)).toBe(true);

    expect([
      selectPkSummaryMode(true, 'partial', true, true),
      selectPkSummaryMode(true, 'ready', true, true),
      selectPkSummaryMode(true, 'ready', false, true),
      selectPkSummaryMode(true, 'partial', true, false),
    ]).toEqual(['retained', 'filtered', 'retained', null]);

    // Retired matchup paths (#1754) & derived metadata invariants
    const retired = ['/matchup', '/matchup/scouting', '/matchup/mixed-army', '/matchup/castle-defense', '/scouting', '/mixed-army', '/castle-defense'] as const;
    for (const p of retired) {
      expect(PAGES.find((x) => x.path === p)).toMatchObject({ kind: 'redirect', redirectTo: '/', entry: 'none' });
      expect(navPlacement(p)).toEqual({ type: 'none' });
    }
    expect(SECTION_GROUPS.map((g) => g.key)).toEqual(['combat', 'economy', 'reference']);
    expect(HOME_GROUPS.find((g) => g.key === 'reference')!.sections.map((s) => s.key)).toEqual([
      'dashboard',
      'civs',
      'units',
      'buildings',
      'techs',
      'maps',
      'bonuses',
    ]);
    expect([SEARCH_QUICK_KEYS.length, QUICK_TOOL_KEYS.length, LAZY_COMPONENTS.length]).toEqual([6, 4, 24]);
    expect([buildsPath(''), buildsPath(' Mongols ')]).toEqual(['/sandbox', '/sandbox?civ=Mongols']);
    expect(buildCivRankSimHref(5, { civ: 'Hindustanis', simTechIds: [211, 212, 219, 507] }, 4)).toBe('/unit/5/Hindustanis/4/211,212,219,507?tab=sim');
    expect(TECH_AVAILABILITY.techAvailable.consumer).toBe('tests/unit/earlyUnlockAges1325.test.ts');
    const pageMeta = JSON.parse(readFileSync('data/game/page-metadata.json', 'utf8')) as Record<string, unknown>;
    const searchPy = JSON.parse(readFileSync('data/game/search-py.json', 'utf8')) as Record<string, unknown>;
    expect([Object.keys(pageMeta).length, Object.keys(searchPy).length]).toEqual([847, 297]);
    expect(pageMeta['/compare']).toBeUndefined();
    expect(searchPy['文明对比']).toBeUndefined();
    for (const p of retired) expect(pageMeta[p]).toBeUndefined();
  });
});

describe('unitCounterSummary (#1827)', () => {
  it('maps all 25 bonus classes to disk assets, summarizes representative units, subforms & cycle-safe roots', () => {
    expect(Object.keys(POSITIVE_BONUS_CLASS_ICONS)).toHaveLength(25);
    expect(NON_UNIT_BONUS_CLASSES.size).toBe(6);
    const seen = new Set<string>();
    const scan = (u: Pick<Unit, 'atks'>) =>
      u.atks.forEach(([c, v]) => {
        if (c !== '近战' && c !== '穿刺' && v > 0) seen.add(c);
      });
    for (const u of CORE.units) {
      scan(u);
      if (u.form) scan(projectSubformUnit(u, u.form));
    }
    expect(seen.size).toBe(25);
    for (const [cat, spec] of Object.entries(POSITIVE_BONUS_CLASS_ICONS)) {
      if (spec.kind === 'unit') expect(existsSync(join(process.cwd(), 'public/img/units', `${CORE.unitById[spec.unitId]!.pic}.webp`)), cat).toBe(true);
      else if (spec.kind === 'building')
        expect(existsSync(join(process.cwd(), 'public/img/buildings', `${CORE.buildingById[spec.buildingId]!.pic}.webp`)), cat).toBe(true);
    }

    for (const [id, items, rem, hasNeg] of [
      [8, [['长矛兵', 2]], 0, false],
      [38, [], 0, true],
      [
        83,
        [
          ['重型攻城武器', 6],
          ['石质防御', 6],
          ['所有建筑', 3],
        ],
        0,
        false,
      ],
      [
        93,
        [
          ['骑兵', 15],
          ['战象', 15],
          ['骆驼', 12],
        ],
        3,
        false,
      ],
      [331, [['所有建筑', 250]], 0, false],
    ] as const) {
      const s = summarizePositiveBonuses(resolveUnitOrForm(CORE.units, CORE.unitById, id)!.unit);
      expect([s.items.map((i) => [i.category, i.amount]), s.remainingCount, s.hasNegative]).toEqual([items, rem, hasNeg]);
    }

    const revSummary = (id: number) => {
      const t = resolveUnitOrForm(CORE.units, CORE.unitById, id)!.unit;
      return summarizeReverseThreats(t, queryRc(t, CORE.units), CORE, catalogMeta);
    };
    for (const [id, exp, total] of [
      [
        38,
        [
          ['长枪兵', null, '骑兵', 22],
          ['骆驼兵', null, '骑兵', 9],
          ['火矛兵', null, '骑兵', 5],
        ],
        27,
      ],
      [
        125,
        [
          ['轻型骑兵', null, '僧侣', 10],
          ['鹰勇士', null, '僧侣', 8],
          ['投石手', null, '僧侣', 4],
        ],
        8,
      ],
      [83, [], 0],
      [
        331,
        [
          ['重型冲车', null, '攻城武器', 65],
          ['爆破兵', null, '攻城武器', 60],
          ['炮舰', null, '攻城武器', 25],
        ],
        36,
      ],
    ] as const) {
      const s = revSummary(id);
      expect(s.items.map((i) => [i.label, i.uniqueCivEn, i.category, i.damage])).toEqual(exp);
      expect(s.totalContributions).toBe(total);
    }

    for (const id of [1252, 1253, 1738, 1740, 1980] as const) expect(() => revSummary(id)).not.toThrow();
    const a: Unit = { ...CORE.unitById[4]!, id: 910001, from_: 910002 };
    const b: Unit = { ...CORE.unitById[4]!, id: 910002, from_: 910001 };
    expect([a.id, b.id]).toContain(upgradeLineRootId(a, { ...CORE.unitById, [a.id]: a, [b.id]: b }));
  });
});
