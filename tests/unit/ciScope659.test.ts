import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
// @ts-expect-error CI scripts are plain Node modules.
import { PROFILES, applyBrowserPolicy, planChanges, prCappedExcludes } from '../../scripts/ci-scope.mjs';
import baseline from '../../data/fixtures/unit/fixtures/ci-scope-659-baseline.json';

const pr = { GITHUB_EVENT_NAME: 'pull_request', CI_E2E_FULL: 'false' };
const main = { GITHUB_EVENT_NAME: 'push', CI_E2E_FULL: 'true' };
const change = (path: string, before: string | null = '', after: string | null = 'changed') => ({ path, before, after });
const browser = (changes: unknown, env = pr) => applyBrowserPolicy(planChanges(changes), env);

const RETIRED_E2E = new Set(['tests/e2e/civ603.spec.ts']);

describe('#659 frozen coverage and actual v1 to v2 shadow comparison', () => {
  it('BuildingDetail.tsx retains entity timeline regressions', () => {
    const selected = browser([change('src/features/buildings/components/BuildingDetail.tsx')]);
    expect(selected.unit).toContain('tests/unit/timelineText1643.test.ts');
    expect(selected.unit).toContain('tests/unit/entityTimeline1643.test.ts');
    expect(selected.e2e).toContain('tests/e2e/entityTimeline1643.spec.ts');
  });
  it('Patches.tsx retains entity timeline and legacy bookmark regressions', () => {
    const selected = browser([change('src/features/patches/Patches.tsx')]);
    expect(selected.unit).toContain('tests/unit/entityTimeline1643.test.ts');
    expect(selected.e2e).toContain('tests/e2e/entityTimeline1643.spec.ts');
  });
  it('retains the exact audited source identity for the v1 snapshot', () => {
    expect(baseline.sourceCommit).toBe('407b1ea5a54c098dd6e6fd5a6bfcb60ed4cd125d');
    expect(baseline.scopeSha256).toBe('6ad39a970a1b2e9b683a8144a77750b07484ec235bd90857684ea9e00b99ec92');
    expect(baseline.cases.length).toBeGreaterThanOrEqual(10);
  });

  it.each(baseline.cases)('$name: freezes the new risk/data contract for PR and main', (row) => {
    for (const env of [pr, main]) {
      const selected = browser(row.changes, env);
      expect(selected).toMatchObject(row.expected);
      expect(selected.browser).toBe(row.expected.full ? 'full' : 'capped');
      if (!row.expected.full) expect(selected.e2e).toContain('tests/e2e/smoke.spec.ts');
    }
    // Every bounded v1 assertion remains, except unrelated tours explicitly assigned to nightly.
    // A broad v2 browser plan resolves the entire suite rather than claiming its empty list is coverage.
    const selected = browser(row.changes);
    for (const old of [row.old.pr, row.old.main]) {
      expect(selected.data).toBe(old.data);
      if (!selected.full) {
        expect(selected.unit).toEqual(expect.arrayContaining(old.unit));
        expect(selected.e2e).toEqual(expect.arrayContaining(old.e2e.filter((path) => !RETIRED_E2E.has(path) && !prCappedExcludes(path, selected.paths))));
      }
    }
  });

  it('all six incompletely bounded shared helper changes stay broad until separately audited', () => {
    for (const name of ['formatTime', 'dupNames', 'glossary', 'linker', 'sharePage', 'simRoute'])
      expect(browser([change('src/domain/' + name + '.ts')])).toMatchObject({ full: true, data: false, browser: 'full' });
  });

  it('PageMeta has application-wide consumers despite living inside a feature directory', () => {
    expect(browser([change('src/features/share/PageMeta.tsx')])).toMatchObject({ full: true, data: false, browser: 'full' });
  });

  it('a civ source edit retains actual history/background regressions, not only the initial importing diff', () => {
    const selected = browser([change('src/features/civs/components/CivDetail.tsx')]);
    for (const name of ['civHistory', 'civBackgrounds']) {
      expect(PROFILES.civs.unit).toContain('tests/unit/' + name + '.test.ts');
      expect(PROFILES.civs.e2e).toContain('tests/e2e/' + name + '.spec.ts');
      expect(selected.e2e).toContain('tests/e2e/' + name + '.spec.ts');
    }
    expect(selected.e2e).toContain('tests/e2e/civDlcFilters.spec.ts');
  });

  it.each([
    ['src/features/buildings/components/BuildingList.tsx', ['ageBuildings704', 'automaticAge705']],
    ['src/features/buildings/components/BuildingDetail.tsx', ['ageBuildings704', 'automaticAge705']],
    ['src/features/units/components/UnitDetail.tsx', ['automaticAge705', 'armorValues706', 'negativeBonus707']],
    ['src/features/duel/components/DuelSelection.tsx', ['armorValues706', 'negativeBonus707']],
    ['src/shared/ui/sim/SimPanel.tsx', ['ageBuildings704', 'automaticAge705', 'armorValues706', 'negativeBonus707']],
  ] as const)('%s alone retains the mechanics regressions without test-file changes', (path, names) => {
    for (const env of [pr, main]) {
      const selected = browser([change(path)], env);
      expect(selected).toMatchObject({ full: false, data: false });
      for (const name of names) {
        expect(selected.unit).toContain(`tests/unit/${name}.test.ts`);
        expect(selected.e2e).toContain(`tests/e2e/${name}.spec.ts`);
      }
    }
  });

  it('building simulation alone does not select an armor display it never passes', () => {
    const selected = browser([change('src/features/buildings/components/BuildingSimulator.tsx')]);
    expect(selected.unit).not.toContain('tests/unit/armorValues706.test.ts');
    expect(selected.e2e).not.toContain('tests/e2e/armorValues706.spec.ts');
  });

  it.each([
    'src/features/techs/components/TechDetail.tsx',
    'src/features/techs/components/TechAffects.tsx',
    'src/features/techs/components/ThumbRingEffectText.tsx',
    'src/features/units/components/UnitDetail.tsx',
    'src/features/duel/components/DuelSelection.tsx',
    'src/shared/ui/sim/SimPanel.tsx',
  ])('%s alone retains the Thumb Ring display regression', (path) => {
    const selected = browser([change(path)]);
    expect(selected).toMatchObject({ full: false, data: false });
    expect(selected.unit).toContain('tests/unit/thumbRing709.test.ts');
    expect(selected.e2e).toContain('tests/e2e/thumbRing709.spec.ts');
  });

  it.each(['src/features/units/components/UnitDetail.tsx', 'src/features/units/components/TrebuchetStates.tsx', 'src/features/siege/Siege.tsx'])(
    '%s alone retains the Trebuchet state regression',
    (path) => {
      for (const env of [pr, main]) {
        const selected = browser([change(path)], env);
        expect(selected).toMatchObject({ full: false, data: false });
        expect(selected.unit).toContain('tests/unit/trebuchet711.test.ts');
        expect(selected.e2e).toContain('tests/e2e/trebuchet711.spec.ts');
      }
    },
  );

  it.each(['src/features/units/components/UnitDetail.tsx', 'src/features/units/components/AgeCounterBonuses.tsx'])(
    '%s alone retains the age counter display regression',
    (path) => {
      for (const env of [pr, main]) {
        const selected = browser([change(path)], env);
        expect(selected).toMatchObject({ full: false, data: false });
        expect(selected.unit).toContain('tests/unit/ageCounter708.test.ts');
        expect(selected.e2e).toContain('tests/e2e/ageCounter708.spec.ts');
      }
    },
  );

  it.each([
    'src/features/buildings/repairCost.ts',
    'src/features/buildings/components/BuildingDetail.tsx',
    'src/features/buildings/components/RepairCosts.tsx',
    'src/features/units/components/VillagerGather.tsx',
    'src/features/civs/components/BonusRows.tsx',
  ])('%s alone retains the repair cost regression', (path) => {
    for (const env of [pr, main]) {
      const selected = browser([change(path)], env);
      expect(selected).toMatchObject({ full: false, data: false });
      expect(selected.unit).toContain('tests/unit/repairCost744.test.ts');
      expect(selected.e2e).toContain('tests/e2e/repairCost744.spec.ts');
    }
  });

  it.each([
    'src/features/buildings/components/BuildingDetail.tsx',
    'src/features/buildings/components/MarketFees.tsx',
    'src/features/buildings/marketFees.ts',
    'src/features/techs/components/TechDetail.tsx',
    'src/features/techs/components/MarketFeeTechLinks.tsx',
  ])('%s alone retains the market fee regression', (path) => {
    for (const env of [pr, main]) {
      const selected = browser([change(path)], env);
      expect(selected).toMatchObject({ full: false, data: false });
      expect(selected.unit).toContain('tests/unit/marketFees745.test.ts');
      expect(selected.e2e).toContain('tests/e2e/marketFees745.spec.ts');
    }
  });

  it.each(['src/features/buildings/components/BuildingDetail.tsx', 'src/features/buildings/components/FoodAmount.tsx', 'src/features/buildings/foodAmount.ts'])(
    '%s alone retains the farm and fish trap food amount regression',
    (path) => {
      for (const env of [pr, main]) {
        const selected = browser([change(path)], env);
        expect(selected).toMatchObject({ full: false, data: false });
        expect(selected.unit).toContain('tests/unit/foodAmount736.test.ts');
        expect(selected.e2e).toContain('tests/e2e/foodAmount736.spec.ts');
      }
    },
  );

  it.each(['src/features/units/components/UnitDetail.tsx', 'src/features/units/components/FishingGather.tsx', 'src/features/units/fishingGather.ts'])(
    '%s alone retains the fishing ship gather display regression',
    (path) => {
      for (const env of [pr, main]) {
        const selected = browser([change(path)], env);
        expect(selected).toMatchObject({ full: false, data: false });
        expect(selected.unit).toContain('tests/unit/fishingGather735.test.ts');
        expect(selected.e2e).toContain('tests/e2e/fishingGather735.spec.ts');
      }
    },
  );

  it.each(['src/features/units/components/UnitDetail.tsx', 'src/features/units/components/VillagerGather.tsx', 'src/features/units/villagerGather.ts'])(
    '%s alone retains the villager gather display regression',
    (path) => {
      for (const env of [pr, main]) {
        const selected = browser([change(path)], env);
        expect(selected).toMatchObject({ full: false, data: false });
        expect(selected.unit).toContain('tests/unit/villagerGather730.test.ts');
        expect(selected.e2e).toContain('tests/e2e/villagerGather730.spec.ts');
      }
    },
  );

  it.each(['src/features/units/components/UnitDetail.tsx', 'src/features/units/components/AccuracyBoundaryNote.tsx'])(
    '%s alone retains the accuracy and ballistics boundary',
    (path) => {
      for (const env of [pr, main]) {
        const selected = browser([change(path)], env);
        expect(selected).toMatchObject({ full: false, data: false });
        expect(selected.unit).toContain('tests/unit/accuracy746.test.ts');
        expect(selected.e2e).toContain('tests/e2e/accuracy746.spec.ts');
      }
    },
  );

  it.each(['src/features/techs/components/TechDetail.tsx', 'src/features/techs/components/BallisticsBoundaryNote.tsx'])(
    '%s alone retains the ballistics boundary on the tech page',
    (path) => {
      for (const env of [pr, main]) {
        const selected = browser([change(path)], env);
        expect(selected).toMatchObject({ full: false, data: false });
        expect(selected.unit).toContain('tests/unit/accuracy746.test.ts');
        expect(selected.e2e).toContain('tests/e2e/accuracy746.spec.ts');
      }
    },
  );

  it('the duel page keeps the model-note anchor used by the accuracy boundary', () => {
    for (const env of [pr, main]) {
      const selected = browser([change('src/features/duel/components/Duel.tsx')], env);
      expect(selected).toMatchObject({ full: false, data: false });
      expect(selected.unit).toContain('tests/unit/accuracy746.test.ts');
      expect(selected.e2e).toContain('tests/e2e/accuracy746.spec.ts');
    }
  });

  it('accuracy boundary facts stay on the broad plan until separately audited', () => {
    expect(browser([change('src/domain/accuracyBoundary.ts')])).toMatchObject({ full: true, data: false, browser: 'full' });
  });

  it.each(['src/features/units/components/UnitDetail.tsx', 'src/features/units/components/SplashMechanics.tsx'])(
    '%s alone retains the splash explanation regression',
    (path) => {
      for (const env of [pr, main]) {
        const selected = browser([change(path)], env);
        expect(selected).toMatchObject({ full: false, data: false });
        expect(selected.unit).toContain('tests/unit/splash712.test.ts');
        expect(selected.e2e).toContain('tests/e2e/splash712.spec.ts');
      }
    },
  );

  it.each(['src/features/techs/components/TechDetail.tsx', 'src/features/techs/components/AgeBuildingRequirements.tsx'])(
    '%s alone retains the relocated age-building checklist',
    (path) => {
      for (const env of [pr, main]) {
        const selected = browser([change(path)], env);
        expect(selected).toMatchObject({ full: false, data: false });
        expect(selected.unit).toContain('tests/unit/ageBuildings704.test.ts');
        expect(selected.e2e).toContain('tests/e2e/ageBuildings704.spec.ts');
      }
    },
  );

  it.each([
    'src/features/techs/components/TechDetail.tsx',
    'src/features/techs/components/TechAffects.tsx',
    'src/features/techs/components/ChargeAttack710.tsx',
    'src/features/techs/chargeAttack710.ts',
    'src/domain/chargeAttack.ts',
    'src/features/techs/techEffectText.ts',
  ])('%s alone retains the Roman charge display regression', (path) => {
    for (const env of [pr, main]) {
      const selected = browser([change(path)], env);
      expect(selected).toMatchObject({ full: false, data: false });
      expect(selected.unit).toContain('tests/unit/romanCharge710.test.ts');
      expect(selected.e2e).toContain('tests/e2e/romanCharge710.spec.ts');
    }
  });
  it.each(['src/domain/conversion.ts'])('%s alone retains the conversion display regression', (path) => {
    for (const env of [pr, main]) {
      const selected = browser([change(path)], env);
      expect(selected).toMatchObject({ full: false, data: false });
      expect(selected.unit).toContain('tests/unit/conversion731.test.ts');
      expect(selected.e2e).toContain('tests/e2e/conversion731.spec.ts');
    }
  });
  it.each(['src/features/bonuses/components/BonusDetail.tsx', 'src/domain/civBonus.ts', 'src/domain/civBonusTechFx.ts', 'src/shared/ui/BonusBody.tsx'])(
    '%s keeps the full bonus coverage',
    (path) => {
      for (const env of [pr, main]) expect(browser([change(path)], env)).toMatchObject({ full: true, data: false, browser: 'full' });
    },
  );
  it.each([
    'src/features/units/components/UnitDetail.tsx',
    'src/features/duel/components/DuelSelection.tsx',
    'src/features/civs/components/CivDetail.tsx',
    'src/features/civs/components/BonusRows.tsx',
  ])('%s is not a new Roman charge consumer', (path) => {
    for (const env of [pr, main]) {
      const selected = browser([change(path)], env);
      expect(selected.full).toBe(false);
      expect(selected.unit).not.toContain('tests/unit/romanCharge710.test.ts');
      expect(selected.e2e).not.toContain('tests/e2e/romanCharge710.spec.ts');
    }
  });
  it.each(['data/game/charge_attack.json', 'scripts/charge_attack_build.py'])('%s keeps real data reproduction', (path) => {
    for (const env of [pr, main]) expect(browser([change(path)], env)).toMatchObject({ full: true, data: true, browser: 'full' });
  });

  it.each([
    'src/features/gameGuide/GameGuide.tsx',
    'src/features/gameGuide/elevationCard.tsx',
    'src/features/gameGuide/elevation.ts',
    'src/domain/elevation.ts',
    'src/features/gameGuide/standardVictoryCard.tsx',
    'src/features/gameGuide/standardVictory.ts',
    'src/domain/standardVictory.ts',
  ])('%s alone retains the game-guide mechanism regressions', (path) => {
    for (const env of [pr, main]) {
      const selected = browser([change(path)], env);
      expect(selected).toMatchObject({ full: false, data: false });
      expect(selected.unit).toContain('tests/unit/elevation734.test.ts');
      expect(selected.e2e).toContain('tests/e2e/elevation734.spec.ts');
      expect(selected.unit).toContain('tests/unit/standardVictory747.test.ts');
      expect(selected.e2e).toContain('tests/e2e/standardVictory747.spec.ts');
      expect(selected.e2e).toContain('tests/e2e/gameGuide256.spec.ts');
    }
  });

  it.each([
    'src/features/gameGuide/GameGuide.tsx',
    'src/features/gameGuide/housingCard.tsx',
    'src/features/gameGuide/housing.ts',
    'src/features/buildings/components/BuildingDetail.tsx',
    'src/features/buildings/components/HousingGuideLink.tsx',
  ])('%s alone retains the housing population regression', (path) => {
    for (const env of [pr, main]) {
      const selected = browser([change(path)], env);
      expect(selected).toMatchObject({ full: false, data: false });
      expect(selected.unit).toContain('tests/unit/housing743.test.ts');
      expect(selected.e2e).toContain('tests/e2e/housing743.spec.ts');
    }
  });

  it('the affected home and ladder keep their exact important negative paths', () => {
    const home = browser([change('src/domain/startGame.ts')]);
    for (const name of ['startGame592', 'startGame632', 'mechanism652', 'routes652']) expect(home.e2e).toContain('tests/e2e/' + name + '.spec.ts');
    expect(browser([change('src/domain/ladderQuery.ts')]).e2e).toContain('tests/e2e/ladder625.spec.ts');
  });

  it.each([
    'data/reference/civs/backgrounds.source.json',
    'data/reference/civs/backgrounds.json',
    'scripts/import_backgrounds.py',
    'src/shared/assets/civ-backgrounds/chinese.webp',
  ])('%s requires actual generation verification', (path) => {
    expect(planChanges([change(path)])).toMatchObject({ full: true, data: true });
  });

  it.each([
    'data/game/effects.json',
    'data/content/game-guide.json',
    'data/schemas/content-game-guide.json',
    'data/reference/domain/routeReview.json',
    'data/evidence/bengalis197-source.json',
    'data/sources/data_sources.json',
    'data/fixtures/unit/fixtures/ci-scope-659-baseline.json',
    'data/reports/eco-data.json',
    'data/patch-notes/185872.json',
    'docs/reports/ECO-DATA.md',
    'docs/patch-notes/185872.md',
  ])('%s selects the full data validation phase', (path) => {
    expect(browser([change(path)])).toMatchObject({ full: true, data: true });
  });

  it('keeps specialized and historical paths covered', () => {
    expect(browser([change('data/game/page-metadata.json')])).toMatchObject({ full: true, data: false });
    expect(browser([change('src/data/index.ts')])).toMatchObject({ full: true, data: false });
    expect(browser([change('data/game/units.json')])).toMatchObject({ full: true, data: true });
    expect(browser([change('docs/PATCH-NOTES/185872.md')])).toMatchObject({ full: true, data: true });
  });
});

describe('#659 source-evidenced CSS ownership, not directory-name guessing', () => {
  it.each([
    'src/features/civs/components/civ-background.css',
    'src/features/civs/components/civ-history.css',
    'src/features/civs/components/civRelatedTools.css',
    'src/features/civs/components/civ-list-links.css',
    'src/features/civs/components/civ-browse.css',
    'src/features/civs/components/civ-not-found.css',
    'src/features/civs/components/civ-regional-units.css',
    'src/features/civs/components/civ-regional-buildings.css',
    'src/features/civs/components/civ-unique-buildings.css',
    'src/features/ladder/ladder.css',
    'src/features/ladder/ladderMeta.css',
    'src/features/ladder/stat-methods.css',
  ])('%s keeps only its actually audited local selector space', (path) => {
    const before = readFileSync(path, 'utf8');
    expect(planChanges([change(path, before, before + '\n/* unchanged declarations */')]).full).toBe(false);
    expect(planChanges([change(path, before, before + '\nbody { display: none; }')]).full).toBe(true);
    expect(planChanges([change(path, before + '\nbody { display: none; }', before)]).full).toBe(true);
  });

  it.each(['src/features/civs/components/civOverview.css', 'src/features/home/home.css', 'src/features/home/start-game.css'])(
    '%s has outgrown its original local selector audit and stays conservative',
    (path) => {
      const source = readFileSync(path, 'utf8');
      expect(planChanges([change(path, source, source + '\n/* unchanged declarations */')]).full).toBe(true);
      expect(planChanges([change(path, source, source + '\nbody { display: none; }')]).full).toBe(true);
    },
  );

  it.each([
    'body { display:none }',
    '.civ-detail-background, body { display:none }',
    '.civ-detail-background + body { display:none }',
    '.civ-detail-background ~ footer { display:none }',
    '@import "global.css";',
    '@font-face { font-family: global; src: url(font.woff2); }',
    '@page { margin:0; }',
    '.civ-detail-background {',
  ])('global, escaping, unknown-at-rule or malformed CSS stays broad: %s', (addition) => {
    const path = 'src/features/civs/components/civ-background.css';
    const before = readFileSync(path, 'utf8');
    expect(planChanges([change(path, before, before + '\n' + addition)])).toMatchObject({ full: true, data: false });
  });

  it('unknown feature CSS does not inherit a private-looking class namespace', () => {
    expect(planChanges([change('src/features/civs/components/not-audited.css', null, '.civ-detail-background { padding:1px }')])).toMatchObject({ full: true });
    const hotkeys = 'src/features/hotkeys/hotkeys.css';
    const source = readFileSync(hotkeys, 'utf8');
    expect(planChanges([change(hotkeys, source, source)])).toMatchObject({ full: true, data: false });
  });
});
